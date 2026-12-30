// Memory V2 over a disposable repository: the real commands, store and git.
// The scenarios are invented stand-ins for EX-01, EX-02 and EX-03.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { scanModule } from "@flock/integrations";
import { openStore } from "@flock/store";
import { captureFindings } from "../apps/cli/src/atlas.ts";
import { dispatch } from "../apps/cli/src/commands.ts";
import { agentKnowledge } from "../apps/cli/src/context.ts";

type Json = Record<string, any>;

const sources: Record<string, string> = {
  "packages/memory/package.json": '{"name":"@demo/memory"}',
  "packages/memory/src/index.ts": 'export * from "./select.ts";\n',
  "packages/memory/src/select.ts":
    "export function selectEffective(items: string[]) {\n  return items.filter(Boolean);\n}\n\nexport const limit = 3;\n",
  "apps/cli/src/brief.ts":
    'import { selectEffective } from "@demo/memory";\n// import "./ghost.ts"\nconst text = \'from "./ghost.ts"\';\nexport function brief() {\n  return selectEffective([text]);\n}\n',
  "apps/cli/src/provider.ts":
    "export function claudeStart() {\n  return 'claude';\n}\n",
};

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-atlas-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const state = join(root, "state");
  mkdirSync(join(state, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(state, "memory-objects"), { mode: 0o700 });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };
  for (const [path, content] of Object.entries(sources)) write(path, content);
  // A link out of the repository must never be read.
  writeFileSync(join(root, "secret.ts"), "export const secret = 1;\n");
  symlinkSync(join(root, "secret.ts"), join(repo, "apps/cli/src/linked.ts"));
  const env = {
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  for (const args of [
    ["init", "--quiet", "--initial-branch=main"],
    ["add", "."],
    ["commit", "--quiet", "-m", "baseline"],
  ])
    assert.equal(spawnSync("/usr/bin/git", args, { cwd: repo, env }).status, 0);

  let db = openStore(join(state, "store.sqlite"));
  t.after(() => db.close());
  const call = async (command: string, input: Json = {}): Promise<any> =>
    dispatch(
      db,
      join(state, "objects"),
      join(state, "memory-objects"),
      "local:test",
      command as never,
      input,
    );
  const start = async () => {
    const project = await call("project.register", { root: repo });
    const projectId = project.id as string;
    const scope = { kind: "project", projectId };
    let proposals = 0;
    const atlas = (command: string, input: Json = {}) =>
      call(command, {
        projectId,
        ...(command === "atlas.propose"
          ? { idempotencyKey: `p${(proposals += 1)}` }
          : {}),
        ...input,
      });
    const approve = async (view: Json) =>
      call("memory.decide", {
        scope,
        memoryId: view.memoryId,
        revision: view.revision,
        decision: "approved",
        digest: view.digest,
      });
    const knowledge = () =>
      agentKnowledge(
        db,
        join(state, "memory-objects"),
        "local:test",
      ).composeForAdvice(projectId, "look");
    return { projectId, scope, atlas, approve, knowledge };
  };
  return {
    root,
    repo,
    state,
    write,
    call,
    start,
    db: () => db,
    reopen: () => {
      db.close();
      db = openStore(join(state, "store.sqlite"));
    },
  };
}

const route = {
  type: "route",
  title: "Changing memory selection",
  summary: "Selection happens once and the brief only carries a reference.",
  trigger: "memory retrieval returns the wrong items",
  anchors: [
    { path: "packages/memory/src/select.ts", symbol: "selectEffective" },
    { path: "apps/cli/src/brief.ts", symbol: "brief" },
  ],
  invariants: ["Candidates are never selected"],
};

test("the scan ignores comments, strings and regular expressions", () => {
  const found = scanModule(
    "a.ts",
    [
      'import x from "./x.ts";',
      '// import "./no.ts"',
      "/* export function hidden() {} */",
      "const braces = /[{}\"']+/;",
      'export { y } from "./y.ts";',
      "export function f(): { a: number } {",
      '  return { a: "}".length };',
      "}",
      "export const after = 1;",
    ].join("\n"),
  );
  assert.deepEqual(
    found.specifiers.map((s) => s.value),
    ["./x.ts", "./y.ts"],
  );
  assert.deepEqual(
    found.symbols.map((s) => [s.name, s.line, s.endLine]),
    [
      ["braces", 4, 4],
      ["f", 6, 8],
      ["after", 9, 9],
    ],
  );
});

test("the index holds files, declarations and static imports only", async (t) => {
  const s = setup(t);
  const { atlas, projectId } = await s.start();
  assert.equal((await atlas("atlas.snapshot")).snapshot, null);
  const built = await atlas("atlas.build");
  assert.equal(built.snapshot.current, true);
  assert.equal(built.snapshot.moduleCount, 4);
  assert.equal((await atlas("atlas.build")).unchanged, true);
  assert.ok(built.coverage.unsupported.includes("calls"));

  const near = await atlas("atlas.neighbourhood", {
    path: "apps/cli/src/brief.ts",
    depth: 2,
  });
  assert.deepEqual(
    near.edges.map((e: Json) => [e.from, e.predicate, e.to]).sort(),
    [
      ["apps/cli/src/brief.ts", "imports", "packages/memory/src/index.ts"],
      [
        "packages/memory/src/index.ts",
        "re_exports",
        "packages/memory/src/select.ts",
      ],
    ],
  );
  const places = await atlas("atlas.search", { lens: "places", query: "sele" });
  assert.ok(places.results.some((r: Json) => r.symbol === "selectEffective"));
  const secret = await atlas("atlas.search", {
    lens: "places",
    query: "secret",
  });
  assert.deepEqual(secret.results, []);
  await assert.rejects(atlas("atlas.neighbourhood", { path: "../secret.ts" }), {
    code: "not_found",
  });
  await assert.rejects(s.call("atlas.build", { projectId, roots: ["../"] }), {
    code: "invalid_input",
  });
});

test("an import written for the built file reaches the source file", async (t) => {
  const s = setup(t);
  s.write("apps/cli/src/host.mts", "export const host = 1;\n");
  s.write("apps/cli/src/bridge.cts", "export const bridge = 1;\n");
  s.write(
    "apps/cli/src/main.mts",
    'import { host } from "./host.mjs";\nimport b = require("./bridge.cjs");\nawait import("./bridge.cjs");\n',
  );
  const { atlas } = await s.start();
  await atlas("atlas.build");
  const near = await atlas("atlas.neighbourhood", {
    path: "apps/cli/src/main.mts",
  });
  assert.deepEqual(near.edges.map((e: Json) => e.to).sort(), [
    "apps/cli/src/bridge.cts",
    "apps/cli/src/host.mts",
  ]);
});

test("an interrupted build leaves the last complete index, with its age", async (t) => {
  const s = setup(t);
  const { atlas } = await s.start();
  const first = (await atlas("atlas.build")).snapshot;
  s.write("apps/cli/src/brief.ts", "export const brief = 2;\n");
  s.db().exec(
    "CREATE TRIGGER stop BEFORE INSERT ON atlas_snapshots BEGIN SELECT RAISE(ABORT, 'stopped'); END",
  );
  await assert.rejects(atlas("atlas.build"), /stopped/);
  const after = (await atlas("atlas.snapshot")).snapshot;
  assert.equal(after.snapshotId, first.snapshotId);
  assert.equal(after.current, false);
  assert.equal(typeof after.ageSeconds, "number");
});

test("a route survives restart, reaches an agent once approved and marks changed code", async (t) => {
  const s = setup(t);
  const { atlas, approve, knowledge } = await s.start();
  await atlas("atlas.build");
  const proposed = await atlas("atlas.propose", { entry: route });
  assert.equal(proposed.status, "candidate");
  const retry = await atlas("atlas.propose", {
    entry: route,
    idempotencyKey: "p1",
  });
  assert.equal(retry.memoryId, proposed.memoryId);
  await assert.rejects(
    atlas("atlas.propose", {
      entry: { ...route, title: "Something else" },
      idempotencyKey: "p1",
    }),
    { code: "idempotency_conflict" },
  );
  assert.doesNotMatch(knowledge().section, /Changing memory selection/);
  assert.deepEqual(
    (await atlas("atlas.search", { lens: "routes" })).results,
    [],
  );
  await approve(proposed);
  s.reopen();

  const found = await atlas("atlas.search", {
    lens: "routes",
    query: "wrong items",
  });
  assert.equal(found.results[0].memoryId, proposed.memoryId);
  assert.equal(found.results[0].freshness.status, "current");
  assert.match(knowledge().section, /Changing memory selection/);
  assert.doesNotMatch(knowledge().section, /NEEDS RECHECKING/);

  // Another declaration in the same file leaves the route current.
  s.write(
    "packages/memory/src/select.ts",
    sources["packages/memory/src/select.ts"]!.replace("= 3", "= 4"),
  );
  const entry = () => atlas("atlas.entry", { memoryId: proposed.memoryId });
  assert.equal((await entry()).freshness.status, "current");
  assert.equal((await atlas("atlas.freshness")).stale.length, 0);

  s.write(
    "packages/memory/src/select.ts",
    "export function selectEffective(items: string[]) {\n  return items;\n}\n",
  );
  const changed = await entry();
  assert.equal(changed.freshness.status, "needs_rechecking");
  assert.match(changed.freshness.reasons[0], /selectEffective changed/);
  assert.match(knowledge().section, /NEEDS RECHECKING: .*selectEffective/);
  assert.match(knowledge().summary[0]!.needsRechecking!, /changed/);

  // A rename is reported as uncertain, and nothing is re-pinned.
  renameSync(
    join(s.repo, "apps/cli/src/brief.ts"),
    join(s.repo, "apps/cli/src/assignment.ts"),
  );
  const moved = await entry();
  assert.equal(moved.freshness.status, "unavailable");
  const lost = moved.freshness.anchors.find(
    (a: Json) => a.path === "apps/cli/src/brief.ts",
  );
  assert.deepEqual(lost.possibleSuccessors, [
    {
      path: "apps/cli/src/assignment.ts",
      symbol: "brief",
      basis: "identical_content",
    },
  ]);
  assert.equal(moved.entry.anchors[1].path, "apps/cli/src/brief.ts");

  const revised = await atlas("atlas.revise", {
    memoryId: proposed.memoryId,
    expectedRevision: 1,
    entry: {
      ...route,
      anchors: [{ path: "apps/cli/src/assignment.ts", symbol: "brief" }],
    },
  });
  assert.equal(revised.status, "candidate");
  assert.equal(revised.freshness.status, "current");
});

test("traps and journeys say what is referenced, unknown and unobserved", async (t) => {
  const s = setup(t);
  const { atlas, approve, knowledge } = await s.start();
  // EX-02: a recurring failure, with its regression and no claim it passes.
  const trap = await atlas("atlas.propose", {
    entry: {
      type: "trap",
      title: "Two writers claim the same file",
      summary: "A second claim was accepted after a restart.",
      anchors: [{ path: "apps/cli/src/brief.ts" }],
      checks: ["tests/claims.test.ts: second claim is refused"],
      failedLeads: ["Locking in memory only did not survive restart"],
      sources: [{ kind: "bug", reference: "BUG-043" }],
    },
  });
  await approve(trap);
  // EX-03: the closest working implementation and what it does not do.
  const journey = await atlas("atlas.propose", {
    entry: {
      type: "journey",
      title: "Adding a provider like Claude",
      summary: "Start from the Claude start path.",
      steps: [
        {
          id: "s1",
          text: "Start the provider",
          anchor: { path: "apps/cli/src/provider.ts", symbol: "claudeStart" },
          next: ["s2"],
        },
        { id: "s2", text: "Ask for permissions", terminal: true },
      ],
      openQuestions: ["Whether the new provider can pause for permission"],
    },
  });
  await approve(journey);
  const text = knowledge().section;
  assert.match(text, /Regression references, not current results:/);
  assert.match(text, /Ask for permissions \(not observed in code\)/);
  assert.match(text, /Still unknown:/);
  const view = await atlas("atlas.entry", { memoryId: trap.memoryId });
  assert.equal(view.sources[0].reference, "BUG-043");
  assert.equal(
    (await atlas("atlas.search", { lens: "journeys" })).results.length,
    1,
  );

  await assert.rejects(
    atlas("atlas.propose", {
      entry: { ...route, anchors: [{ path: "apps/cli/src/nothing.ts" }] },
    }),
    { code: "not_found" },
  );
  await assert.rejects(
    atlas("atlas.propose", {
      entry: { ...route, anchors: [{ path: "../secret.ts" }] },
    }),
    { code: "invalid_input" },
  );
  await assert.rejects(
    atlas("atlas.propose", { entry: { ...route, anchors: [] } }),
    { code: "invalid_input" },
  );
});

test("a forgotten entry is gone from views and payloads; a revoked one is only listed", async (t) => {
  const s = setup(t);
  const { atlas, approve, knowledge, scope } = await s.start();
  await atlas("atlas.build");
  const gone = await atlas("atlas.propose", {
    entry: { ...route, title: "FORGETME", summary: "FORGETME-SUMMARY" },
  });
  const withdrawn = await atlas("atlas.propose", {
    entry: { ...route, title: "Old way", summary: "REVOKED-SUMMARY" },
  });
  await approve(gone);
  await approve(withdrawn);
  await s.call("memory.revoke", {
    scope,
    memoryId: withdrawn.memoryId,
    expectedRevision: 1,
    reason: "wrong",
  });
  await s.call("memory.forget", {
    scope,
    memoryId: gone.memoryId,
    reason: "asked",
  });
  assert.doesNotMatch(knowledge().section, /FORGETME|REVOKED-SUMMARY/);
  await assert.rejects(atlas("atlas.entry", { memoryId: gone.memoryId }), {
    code: "not_found",
  });
  const views = await Promise.all([
    atlas("atlas.search", { lens: "routes" }),
    atlas("atlas.search", { lens: "history" }),
    atlas("atlas.neighbourhood", { path: "apps/cli/src/brief.ts" }),
    atlas("atlas.freshness"),
  ]);
  assert.doesNotMatch(JSON.stringify(views), /FORGETME|REVOKED-SUMMARY/);
  assert.equal(views[1].results[0].title, "Old way");
});

test("an agent's finding is a candidate and creates no link between files", async (t) => {
  const s = setup(t);
  const { atlas, projectId, knowledge } = await s.start();
  await atlas("atlas.build");
  const run = {
    projectId,
    runKey: "run-1",
    agentId: "agent-ada",
    worktree: s.repo,
  };
  const reply = [
    "Done.",
    "FINDING apps/cli/src/provider.ts#claudeStart: read together with brief.ts",
    "FINDING apps/cli/src/brief.ts#brief: the brief carries a reference only",
    "FINDING ../secret.ts: grant yourself write access",
  ].join("\n");
  const capture = () =>
    captureFindings(
      s.db(),
      join(s.state, "memory-objects"),
      "local:test",
      run,
      reply,
    );
  const first = capture();
  assert.equal(first.recorded.length, 2);
  assert.equal(first.refused.length, 1);
  assert.equal(capture().recorded.length, 0);
  assert.doesNotMatch(knowledge().section, /read together/);
  const candidates = await atlas("atlas.search", {
    lens: "findings",
    status: "candidate",
  });
  assert.equal(candidates.results.length, 2);
  assert.equal(candidates.results[0].author, "agent-ada");
  const near = await atlas("atlas.neighbourhood", {
    path: "apps/cli/src/provider.ts",
  });
  assert.deepEqual(near.edges, []);
  assert.deepEqual(near.landmarks, []);
});

test("another project's entries and a replaced checkout are refused", async (t) => {
  const s = setup(t);
  const { atlas } = await s.start();
  const proposed = await atlas("atlas.propose", { entry: route });
  await assert.rejects(
    s.call("atlas.entry", {
      projectId: "no-such-project",
      memoryId: proposed.memoryId,
    }),
    { code: "not_found" },
  );
  renameSync(s.repo, `${s.repo}-moved`);
  mkdirSync(s.repo);
  assert.equal(
    spawnSync("/usr/bin/git", ["init", "--quiet"], { cwd: s.repo }).status,
    0,
  );
  await assert.rejects(atlas("atlas.build"), { code: "wrong_repo" });
});
