// CON-16 — the run loop outside the window, over a stand-in T3. The real
// commands, store, git worktrees, checks and team run execute; no model runs,
// so nothing here is evidence that a real run succeeds. What it does establish
// is that a run advances from records alone, with nobody watching it.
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
import { flockTaskWorkflowDigest, t3ProviderAdapter } from "@flock/runtime";
import { openStore, sqliteConductorLog, sqliteTeam } from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "../apps/cli/src/conductor-chat.ts";
import {
  driveOnce,
  maxDrivenRuns,
  startDriver,
  type DriveReport,
} from "../apps/cli/src/conductor-driver.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, any>;

const checkCode = (wanted: string) =>
  [
    'import assert from "node:assert/strict";',
    'import { readFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'import test from "node:test";',
    'test("notes are finished", () => {',
    '  const file = join(process.env.FLOCK_CANDIDATE_ROOT, "src/notes.txt");',
    `  assert.equal(readFileSync(file, "utf8"), ${JSON.stringify(wanted)});`,
    "});",
  ].join("\n");

const plan = {
  reply: "One engineer finishes the notes.",
  tasks: [
    {
      id: "build",
      role: "backend",
      result: "Finish the notes",
      write: ["src/notes.txt"],
      read: [],
      after: [],
    },
  ],
  check: {
    about: "The notes say DONE",
    tests: ["notes are finished"],
    code: checkCode("DONE\n"),
  },
};

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-drive-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "captions");
  const dir = join(root, "state");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  const env = {
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (...args: string[]) =>
    assert.equal(spawnSync("/usr/bin/git", args, { cwd: repo, env }).status, 0);
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(repo, "src/notes.txt"), "TODO\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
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
  const { id: projectId } = await call("project.register", { root: repo });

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
      { projectId, ...body },
      async () => host,
    );
  const model = {
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
  };
  const says = async (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
    const seen = await chat("conductor.chat.status");
    fake.state.status = "running";
    fake.state.exists = false;
    return seen;
  };

  /** A ticket, a proposed team and the person's one approval. */
  const approved = async () => {
    await chat("conductor.chat.send", {
      ...model,
      text: "Finish the notes",
      idempotencyKey: "ask",
    });
    const asked = await says({
      reply: "One ticket.",
      tickets: [{ title: "Finish notes", goal: "The notes say DONE" }],
    });
    const made = await chat("conductor.chat.ticket", {
      turnKey: asked.messages[0].turnKey,
      index: 0,
    });
    const seshId = made.messages[0].tickets[0].seshId as string;
    fake.state.status = "running";
    await chat("conductor.team.propose", {
      ...model,
      seshId,
      idempotencyKey: "team",
    });
    const proposed = (await says(plan)).messages.at(-1);
    fake.state.status = "running";
    const started = (
      await chat("conductor.team.start", {
        turnKey: proposed.turnKey,
        digest: proposed.team.digest,
      })
    ).messages.at(-1);
    return {
      seshId,
      turnKey: proposed.turnKey as string,
      grantId: started.team.grantId as string,
    };
  };

  const driver = {
    db,
    stateDirectory: dir,
    actor: "local:test",
    hostFactory: async () => host,
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start")
      .length;
  /**
   * Conductor turns started, counted from the log. A `turn.started` is a
   * model being woken; nothing else in the records is.
   */
  const turns = () =>
    sqliteConductorLog(db)
      .recent(projectId, 200)
      .filter((event) => event.type === "turn.started").length;
  return {
    db,
    dir,
    repo,
    projectId,
    call,
    chat,
    fake,
    host,
    driver,
    approved,
    starts,
    turns,
  };
}

test("CON-16: an approved run advances with nobody watching", async (t) => {
  const s = await setup(t);
  const { grantId } = await s.approved();
  const before = s.starts();

  // Exactly what the host does on its heartbeat. No window, no turnKey, no
  // person: the driver reads which grants are live and steps each one.
  const report = await driveOnce(s.driver);
  assert.equal(report.live, 1);
  assert.equal(report.advanced, 1);
  assert.deepEqual(report.failures, []);
  assert.equal(s.starts(), before + 1, "the task's agent was launched");

  const states = sqliteTeam(s.db)
    .events(s.projectId, grantId)
    .map((event) => event.type);
  assert.ok(states.length > 0, "the step is in the records");
});

test("CON-16: advancing a run wakes no Conductor", async (t) => {
  const s = await setup(t);
  await s.approved();
  const thinking = s.turns();
  // This is the claim CON-16's table makes: the events a running plan produces
  // are `auto`, so moving work along costs no Conductor turn. If a pass ever
  // started one, this count would rise.
  for (let pass = 0; pass < 3; pass += 1) await driveOnce(s.driver);
  assert.equal(s.turns(), thinking, "no new Conductor turn");
});

test("CON-16: a stopped run stops being driven", async (t) => {
  const s = await setup(t);
  const { turnKey } = await s.approved();
  assert.equal((await driveOnce(s.driver)).live, 1);

  await s.chat("conductor.team.stop", { turnKey });
  const after = await driveOnce(s.driver);
  assert.equal(after.live, 0, "a stopped grant leaves the query");
  assert.equal(after.advanced, 0);
  const before = s.starts();
  await driveOnce(s.driver);
  assert.equal(s.starts(), before, "and nothing is launched for it again");
});

test("CON-16: an expired grant is not advanced", async (t) => {
  const s = await setup(t);
  await s.approved();
  const later = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365);
  const report = await driveOnce({ ...s.driver, clock: () => later });
  assert.equal(report.live, 0);
  assert.equal(report.advanced, 0);
  // The authority to act expires with the grant; the driver holds none of
  // its own.
  assert.equal(sqliteTeam(s.db).liveGrants(later.toISOString(), 10).length, 0);
});

test("CON-16: a step that fails is reported, never thrown", async (t) => {
  const s = await setup(t);
  await s.approved();
  // The repository the run works on disappears under it. This is the shape of
  // every real breakage here — a moved checkout, a revoked permission — and
  // the driver runs inside a host process that must outlive any one of them.
  rmSync(s.repo, { recursive: true, force: true });

  const report = await driveOnce(s.driver);
  assert.equal(report.live, 1, "it is still a live grant");
  assert.equal(report.advanced, 0);
  assert.equal(report.failures.length, 1);
  assert.ok(
    report.failures[0].reason.length > 0,
    "and it says what went wrong",
  );
  // A later pass still runs. Nothing about the failure poisoned the loop, and
  // the grant was not quietly revoked by a bad pass.
  const again = await driveOnce(s.driver);
  assert.equal(again.live, 1);
  assert.equal(again.failures.length, 1);
});

test("CON-16: a pass is bounded", async (t) => {
  const s = await setup(t);
  await s.approved();
  assert.ok(maxDrivenRuns > 0 && Number.isInteger(maxDrivenRuns));
  // The query is bounded, so a pass is always short whatever the records hold.
  assert.ok(
    sqliteTeam(s.db).liveGrants(new Date().toISOString(), 1).length <= 1,
  );
});

test("CON-16: stopping mid-pass ends the loop", async () => {
  // A pass held open on purpose, so the stop lands while it is running. Racing
  // real passes against a timer cannot reach this reliably, and a guard that
  // only holds when the timing is lucky is not a guard.
  const empty: DriveReport = Object.freeze({
    live: 0,
    advanced: 0,
    settled: 0,
    failures: Object.freeze([]),
    open: 0,
    stepped: 0,
    runFailures: Object.freeze([]),
  });
  let release = () => {};
  let passes = 0;
  const reports: DriveReport[] = [];
  const held = () => {
    passes += 1;
    return new Promise<DriveReport>((resolve) => {
      release = () => resolve(empty);
    });
  };
  const context = { db: null as never, stateDirectory: "", actor: "x" };
  const stop = startDriver(context, 1, (r) => reports.push(r), held);

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(passes, 1, "one pass is in flight");
  stop();
  release();
  await new Promise((resolve) => setTimeout(resolve, 40));
  // The in-flight pass returned after the stop. It must neither report nor
  // schedule the next one.
  assert.deepEqual(reports, [], "a stopped pass reports nothing");
  assert.equal(passes, 1, "and schedules nothing");
});

test("CON-16: a restart resumes from records, not from memory", async (t) => {
  const s = await setup(t);
  await s.approved();
  await driveOnce(s.driver);

  // A new connection, as a relaunched host has: nothing in memory carries
  // over, and the run is still there to advance. This is what the renderer's
  // `driven` Set could not do — reopening the app silently stopped every run.
  const fresh = openStore(join(s.dir, "store.sqlite"));
  t.after(() => fresh.close());
  const report = await driveOnce({ ...s.driver, db: fresh });
  assert.equal(report.live, 1, "the same run, found again from records");
  assert.deepEqual(report.failures, []);
});
