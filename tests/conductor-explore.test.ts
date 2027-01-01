// CON-13 — the exploration pass, over a fake T3. The real command, store,
// brief, parser, anchor resolution and memory writes run; no model does, so
// nothing here is evidence that a real Conductor explores a project well. What
// it does establish is the part that must not depend on the model: what the
// model says it found never decides what is stored as fact.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  flockTaskWorkflowDigest,
  maxExploreAnchors,
  maxExploreFindings,
  parseExploreReply,
  resolveFindings,
  storageFor,
  t3ProviderAdapter,
  type ExploreFinding,
  type ResolvedAnchor,
} from "@flock/runtime";
import { openStore, sqliteConductorLog } from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "../apps/cli/src/conductor-chat.ts";
import { projectMemory } from "../apps/cli/src/memory.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, unknown>;

const claim = (
  overrides: Partial<ExploreFinding> = {},
): Record<string, unknown> => ({
  kind: "finding",
  title: "Subtitles are timed in milliseconds",
  summary: "Every timestamp in the project is an integer of milliseconds",
  body: "The marker constant fixes the unit for the whole pipeline.",
  anchors: [{ path: "src/math.ts", symbol: "marker" }],
  openQuestions: [],
  ...overrides,
});

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-explore-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "captions");
  const dir = join(root, "state");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  const git = (...args: string[]) =>
    spawnSync("/usr/bin/git", args, { cwd: repo });
  git("init", "--quiet");
  writeFileSync(join(repo, "README.md"), "Captions makes subtitles.\n");
  writeFileSync(join(repo, "src/math.ts"), "export const marker = 41;\n");
  writeFileSync(join(repo, ".env"), "TOKEN=do-not-send\n");
  git("add", "README.md", "src/math.ts", ".env");
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => db.close());
  const call = async (command: string, input: Json): Promise<any> =>
    dispatch(
      db,
      join(dir, "objects"),
      join(dir, "memory-objects"),
      "local:test",
      command as Parameters<typeof dispatch>[4],
      input,
    );
  const project = await call("project.register", { root: repo });

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const chat = async (
    command: ConductorChatCommand,
    body: Json = {},
  ): Promise<any> =>
    conductorChatDispatch(
      db,
      dir,
      "local:test",
      command,
      { projectId: project.id, ...body },
      async () => host,
    );
  const explore = (idempotencyKey = "x1") =>
    chat("conductor.explore", {
      idempotencyKey,
      instanceId: "claudeAgent",
      model: "claude-sonnet-5-6",
      effort: "low",
    });
  const answer = async (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
    const seen = await chat("conductor.chat.status");
    fake.state.status = "running";
    fake.state.exists = false;
    return seen;
  };
  const mine = () =>
    projectMemory(
      db,
      join(dir, "memory-objects"),
      "local:test",
      project.id,
      null,
    );
  const stored = () => mine().records();
  return {
    chat,
    explore,
    answer,
    stored,
    body: (digest: string) => String(mine().body(digest)),
    project,
    db,
    brief: () => String(fake.state.input.brief),
    starts: () =>
      fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start"),
  };
}

test("CON-13: exploring is its own brief, and never carries a withheld file", async (t) => {
  const s = await setup(t);
  const sent = await s.explore();
  assert.equal(sent.messages[0].state, "waiting");
  assert.match(
    s.brief(),
    /looking at it for the first time so you can help with it later/,
  );
  // Not the conversation brief: the exploration pass asks no question and is
  // given no ticket list to suggest from.
  assert.ok(!s.brief().includes("<<<MESSAGE>>>"));
  assert.match(s.brief(), /Captions makes subtitles/);
  assert.match(s.brief(), /src\/math\.ts/);
  for (const hidden of ["do-not-send", ".env"])
    assert.ok(!s.brief().includes(hidden), hidden);
});

test("CON-13: a finding whose places exist is a checked fact; a guess is not", async (t) => {
  const s = await setup(t);
  await s.explore();
  const seen = await s.answer({
    reply: "It is a subtitle tool with one timing constant.",
    findings: [
      claim(),
      claim({
        title: "Rendering goes through a worker",
        anchors: [{ path: "src/render/worker.ts", symbol: "run" }] as never,
      }),
      claim({ title: "It is written in TypeScript", anchors: [] as never }),
    ],
  });
  assert.equal(seen.messages[0].state, "answered");

  const records = s.stored();
  assert.equal(records.length, 3);
  const byTitle = new Map(
    records.map((r: any) => [r.revision.title, r] as const),
  );

  const fact = byTitle.get("Subtitles are timed in milliseconds")!;
  assert.equal(fact.entry.kind, "observed_fact");
  assert.equal(fact.state.status, "approved");
  const anchors = (fact.revision.details as any).atlas.anchors;
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].path, "src/math.ts");
  assert.equal(anchors[0].symbol, "marker");
  // The digest is the one code computed from the file, not a value the model
  // was able to supply — there is no route for it to assert freshness.
  assert.match(String(anchors[0].digest), /^[0-9a-f]{64}$/);

  for (const title of [
    "Rendering goes through a worker",
    "It is written in TypeScript",
  ]) {
    const guess = byTitle.get(title)!;
    assert.equal(guess.entry.kind, "inference", title);
    assert.equal(guess.state.status, "candidate", title);
    assert.deepEqual((guess.revision.details as any).atlas.anchors, []);
  }
  // Never silently dropped: the place that was not found stays in the body,
  // because it is the reason the finding is unverified.
  const worker = byTitle.get("Rendering goes through a worker")!;
  assert.match(
    s.body(String(worker.revision.bodyDigest)),
    /Not found when this was written[^]*src\/render\/worker\.ts#run/,
  );

  assert.match(seen.messages[0].reply, /1 as checked facts/);
  assert.match(seen.messages[0].reply, /2 as unverified notes/);
  assert.match(seen.messages[0].reply, /never promoted by being used/);
});

test("CON-13: a withheld file named as a place proves nothing", async (t) => {
  const s = await setup(t);
  await s.explore();
  await s.answer({
    reply: "Here is what I found.",
    findings: [claim({ anchors: [{ path: ".env", symbol: null }] as never })],
  });
  const [only] = s.stored();
  assert.equal(only.entry.kind, "inference");
  assert.equal(only.state.status, "candidate");
  const stored = JSON.stringify(only.revision.details);
  assert.ok(!stored.includes("do-not-send"));
});

test("CON-13: a crash after storing does not write the map twice", async (t) => {
  const s = await setup(t);
  const sent = await s.explore();
  const { turnKey } = sent.messages[0];
  // The state a crash between storing the findings and recording the reply
  // leaves behind: the turn is still unanswered, so it settles again. The
  // receipt is written before the memory it describes for exactly this
  // reason — a half-written map is a smaller harm than a doubled one.
  sqliteConductorLog(s.db).append(
    s.project.id,
    turnKey,
    "turn.explored",
    { findings: 1, observed: 1, inferred: 0, dropped: 0 },
    "2027-01-01T00:00:00.000Z",
  );
  const seen = await s.answer({ reply: "Found it.", findings: [claim()] });
  assert.equal(s.stored().length, 0, "the second pass stores nothing");
  assert.equal(seen.messages[0].state, "answered");
  assert.match(seen.messages[0].reply, /already written this pass down/);
  assert.match(seen.messages[0].reply, /Nothing was stored twice/);
});

test("CON-13: a turn that has answered is not explored again", async (t) => {
  const s = await setup(t);
  await s.explore();
  await s.answer({ reply: "Found it.", findings: [claim()] });
  assert.equal(s.stored().length, 1);
  const again = await s.chat("conductor.chat.status");
  assert.equal(s.stored().length, 1);
  assert.equal(again.messages[0].state, "answered");
});

test("CON-13: nothing to say is said, not invented", async (t) => {
  const s = await setup(t);
  await s.explore();
  const seen = await s.answer({ reply: "I could not make sense of it." });
  assert.equal(s.stored().length, 0);
  assert.match(seen.messages[0].reply, /I have stored nothing/);
});

test("CON-13: the parser keeps shape and counts what it refused", () => {
  const parsed = parseExploreReply(
    JSON.stringify({
      reply: "Two of these are usable.",
      findings: [
        claim(),
        { kind: "trap", title: "no body", summary: "", anchors: [] },
        claim({ kind: "nonsense" as never, title: "kind is repaired" }),
      ],
    }),
  );
  assert.equal(parsed.findings.length, 2);
  assert.equal(parsed.dropped, 1);
  assert.equal(parsed.findings[1].kind, "finding");
  // A reply that is not the agreed shape is still shown, never guessed at.
  const plain = parseExploreReply("I had a look and it seems fine.");
  assert.equal(plain.findings.length, 0);
  assert.match(plain.reply, /I had a look/);
});

test("CON-13: the parser caps findings and places per finding", () => {
  const many = parseExploreReply(
    JSON.stringify({
      reply: "lots",
      findings: Array.from({ length: maxExploreFindings + 5 }, (_, i) =>
        claim({
          title: `finding ${i}`,
          anchors: Array.from({ length: maxExploreAnchors + 3 }, (_, j) => ({
            path: `src/f${j}.ts`,
            symbol: null,
          })) as never,
        }),
      ),
    }),
  );
  assert.equal(many.findings.length, maxExploreFindings);
  for (const found of many.findings)
    assert.equal(found.anchors.length, maxExploreAnchors);
});

test("CON-13: evidence is decided by what resolved, not by what was claimed", () => {
  const found: ResolvedAnchor = {
    path: "src/math.ts",
    symbol: "marker",
    line: 1,
    digest: "d".repeat(64),
  };
  const locate = (path: string) => (path === "src/math.ts" ? found : null);
  const [both, partly, none, empty] = resolveFindings(
    [
      claim() as unknown as ExploreFinding,
      claim({
        anchors: [
          { path: "src/math.ts", symbol: "marker" },
          { path: "src/gone.ts", symbol: null },
        ],
      }) as unknown as ExploreFinding,
      claim({
        anchors: [{ path: "src/gone.ts", symbol: null }],
      }) as unknown as ExploreFinding,
      claim({ anchors: [] }) as unknown as ExploreFinding,
    ],
    locate,
  );
  assert.equal(both.evidence, "observed");
  assert.equal(partly.evidence, "inferred", "one bad place spoils the finding");
  assert.equal(partly.anchors.length, 1);
  assert.deepEqual(partly.unresolved, [{ path: "src/gone.ts", symbol: null }]);
  assert.equal(none.evidence, "inferred");
  assert.equal(empty.evidence, "inferred", "nothing to check is not checked");

  assert.deepEqual(storageFor(both), { kind: "observed_fact", approve: true });
  for (const item of [partly, none, empty])
    assert.deepEqual(storageFor(item), { kind: "inference", approve: false });
});
