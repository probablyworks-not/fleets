// Native dispatch composition over a fake T3. The real commands, store, git
// worktrees and provider adapter run; no provider, socket or T3 server does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  codexConfigToml,
  flockTaskWorkflowDigest,
  t3ProviderAdapter,
  nativeServerSettings,
} from "@flock/runtime";
import { openStore, sqliteRecovery } from "@flock/store";
import { agentDispatch } from "../apps/cli/src/agents.ts";
import { dispatch } from "../apps/cli/src/commands.ts";
import { fakeT3 } from "./fake-t3.ts";
import {
  codexHomeDirectory,
  codexIsolationConfigured,
  isolationConfigured,
  t3Environment,
  type NativeHost,
} from "../apps/cli/src/native-host.ts";
import {
  nativeRunDispatch,
  type NativeRunCommand,
} from "../apps/cli/src/native-run.ts";

type Json = Record<string, any>;

async function setup(
  t: TestContext,
  options: { write?: boolean; approve?: boolean; marker?: string } = {},
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-native-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const dir = join(root, "state");
  mkdirSync(repo);
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  const git = (...args: string[]) =>
    assert.equal(
      spawnSync("/usr/bin/git", args, {
        cwd: repo,
        env: {
          PATH: "/usr/bin:/bin",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_AUTHOR_NAME: "Fixture",
          GIT_AUTHOR_EMAIL: "fixture@example.invalid",
          GIT_COMMITTER_NAME: "Fixture",
          GIT_COMMITTER_EMAIL: "fixture@example.invalid",
        },
      }).status,
      0,
    );
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(repo, "notes.txt"), "MARKER-123\n");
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
      command as never,
      input,
    );
  const project = await call("project.register", { root: repo });
  const { event } = await call("sesh.register", {
    projectId: project.id,
    title: "Native",
    idempotencyKey: "native",
  });
  const sesh = { projectId: project.id, seshId: event.seshId };
  const goal = await call("goal.add", { ...sesh, intent: "Report the marker" });
  const scope = [
    { path: "notes.txt", access: options.write ? "write" : "read" },
  ];
  const plan = await call("plan.propose", {
    ...sesh,
    expectedRevision: 0,
    contract: {
      scope,
      tasks: [
        {
          id: "T",
          role: "backend",
          goalId: goal.goalId,
          goalRevision: goal.revision,
          expectedResult: "The marker is reported",
          risk: "low",
          scope,
          dependsOn: [],
        },
      ],
    },
  });
  const task = { ...sesh, planRevision: plan.revision, taskId: "T" };
  const stored = { ...task, artifactId: "check", expectedRevision: 0 };
  let definition: Json;
  if (options.marker === undefined) {
    definition = await call("artifact.put", {
      ...stored,
      kind: "verification.check",
      text: "{}",
    });
  } else {
    // A protected check outside both the repository and the worktrees.
    const verifierRoot = join(root, "verifier");
    mkdirSync(verifierRoot, { mode: 0o700 });
    writeFileSync(
      join(verifierRoot, "check.test.ts"),
      [
        'import assert from "node:assert/strict";',
        'import { readFileSync } from "node:fs";',
        'import test from "node:test";',
        'test("notes hold the marker", () => {',
        '  const notes = process.env.FLOCK_CANDIDATE_ROOT + "/notes.txt";',
        `  assert.equal(readFileSync(notes, "utf8"), ${JSON.stringify(options.marker)});`,
        "});",
      ].join("\n"),
    );
    definition = await call("check.freeze", {
      ...stored,
      trustedFixture: true,
      verifierRoot,
      entry: "check.test.ts",
      paths: ["check.test.ts"],
      expectedTests: ["notes hold the marker"],
      timeoutMs: 20000,
    });
  }
  const contract = await call("acceptance.propose", {
    ...task,
    expectedRevision: 0,
    criteria: [
      {
        id: "marker",
        required: true,
        weightBps: 10000,
        expected: "Marker reported",
        check: { id: "node", version: 1, definition },
      },
    ],
  });
  if (options.approve !== false)
    await call("acceptance.decide", {
      ...task,
      revision: contract.revision,
      digest: contract.digest,
      decision: "approved",
    });

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const launch = {
    ...task,
    runKey: "run-1",
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
  };
  const time = { skewMs: 0 };
  const native = async (
    command: NativeRunCommand,
    input: Json,
    used: NativeHost = host,
  ): Promise<any> =>
    nativeRunDispatch(
      db,
      dir,
      "local:test",
      command,
      input,
      async () => used,
      () => new Date(Date.now() + time.skewMs),
    );
  const ref = { projectId: project.id, runKey: "run-1" };
  const start = async (input: Json = launch) => {
    const { digest } = await native("run.prepare", input);
    return native("run.start", { ...input, approvedDigest: digest });
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start");
  const uncertainty = () => {
    const recovery = sqliteRecovery(db);
    return (
      recovery.unsettledRuns(project.id).length +
      recovery.unsettledActions(project.id).length +
      recovery.liveAttempts(project.id).length
    );
  };
  const touched = () =>
    fake.state.calls.length + (existsSync(join(dir, "worktrees")) ? 1 : 0);
  return {
    ...fake,
    db,
    repo,
    git,
    dir,
    call,
    native,
    host,
    launch,
    ref,
    start,
    starts,
    uncertainty,
    touched,
    time,
    sesh,
    project,
    task,
  };
}

test("one consented start dispatches once and completes with observed ids", async (t) => {
  const s = await setup(t);
  const prepared = await s.native("run.prepare", s.launch);
  assert.equal(s.touched(), 0, "prepare creates and dispatches nothing");
  assert.match(prepared.launch.prompt, /read-only/);
  const input = { ...s.launch, approvedDigest: prepared.digest };
  const started = await s.native("run.start", input);
  assert.equal(started.dispatched, true);
  assert.equal(s.state.input.project, prepared.launch.worktreePath);
  assert.equal(s.state.input.effortOption, "effort");
  assert.equal((await s.native("run.start", input)).dispatched, false);
  assert.equal(s.starts().length, 1);

  const running = await s.native("run.status", s.ref);
  assert.equal(running.stage, "running");
  assert.equal(running.thread.nativeThreadId, "native-t");
  assert.equal(running.thread.nativeTurnId, "native-u");

  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.equal(done.stage, "completed");
  assert.equal(done.attempt, "succeeded");
  assert.equal(done.reply, "MARKER-123");
  assert.equal(done.verified, false);
  assert.deepEqual(done.changed, []);
  assert.equal(done.repositoryUnchanged, true);
  assert.equal(s.uncertainty(), 0);
  const types = (await s.native("run.events", s.ref)).map((e: Json) => e.type);
  assert.deepEqual(
    [
      "launch.intended",
      "launch.confirmed",
      "run.finished",
      "lease.released",
    ].filter((type) => types.includes(type)).length,
    4,
  );
  await s.native("run.status", s.ref);
  assert.equal(
    (await s.native("run.events", s.ref)).length,
    types.length,
    "re-reading adds no duplicate events",
  );
});

test("nothing is created without exact, current consent", async (t) => {
  const s = await setup(t);
  await assert.rejects(s.native("run.start", s.launch), {
    code: "needs_approval",
  });
  await assert.rejects(
    s.native("run.start", { ...s.launch, approvedDigest: "0".repeat(64) }),
    { code: "stale_revision" },
  );
  const { digest } = await s.native("run.prepare", s.launch);
  await assert.rejects(
    s.native("run.start", {
      ...s.launch,
      effort: "high",
      approvedDigest: digest,
    }),
    { code: "stale_revision" },
  );
  writeFileSync(join(s.repo, "dirty.txt"), "x");
  await assert.rejects(s.native("run.prepare", s.launch), {
    code: "invalid_state",
  });
  assert.equal(s.touched(), 0);
});

test("unapproved contract, unfit provider and edited workflow are refused", async (t) => {
  const unapproved = await setup(t, { approve: false });
  await assert.rejects(unapproved.start(), { code: "needs_approval" });

  const s = await setup(t);
  const refused = async (change: () => void, restore: () => void) => {
    change();
    await assert.rejects(s.start(), { code: "invalid_state" });
    restore();
  };
  const auth = s.state.auth;
  await refused(
    () => (s.state.auth = { status: "unauthenticated" }),
    () => (s.state.auth = auth),
  );
  await refused(
    () => (s.state.auth = { status: "authenticated", type: "apiKey" }),
    () => (s.state.auth = auth),
  );
  await refused(
    () => (s.state.modes = ["full-access"]),
    () => (s.state.modes = undefined),
  );
  await assert.rejects(
    s.native("run.prepare", { ...s.launch, model: "claude-other" }),
    { code: "invalid_state" },
  );
  await assert.rejects(
    s.native("run.prepare", s.launch, {
      ...s.host,
      workflowDigest: "0".repeat(64),
    }),
    { code: "invalid_state" },
  );
  assert.equal(s.touched(), 0);
});

test("an out-of-scope write fails the attempt and keeps the work", async (t) => {
  const s = await setup(t, { write: true });
  const { worktreePath } = await s.start();
  writeFileSync(join(worktreePath, "notes.txt"), "changed\n");
  writeFileSync(join(worktreePath, "extra.txt"), "outside\n");
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.deepEqual(done.changed, ["extra.txt", "notes.txt"]);
  assert.deepEqual(done.outOfScope, ["extra.txt"]);
  assert.equal(done.attempt, "failed");
  assert.ok(existsSync(join(worktreePath, "extra.txt")));
  assert.equal(done.repositoryUnchanged, true);
});

test("a permission request is shown, decided once and delivered once", async (t) => {
  const s = await setup(t);
  await s.start();
  s.state.status = "waiting";
  s.state.approvals = [
    {
      id: "req-1",
      providerTurnId: "turn-1",
      status: "pending",
      kind: "command",
      responseCapability: { type: "live" },
      nativeRequestRef: null,
    },
  ];
  const paused = await s.native("run.status", s.ref);
  assert.equal(paused.approvals[0].detail, "rg marker notes.txt");
  assert.equal(s.state.dispatched.length, 0, "status never answers");
  await assert.rejects(
    s.native("run.respond", {
      ...s.ref,
      requestId: "req-other",
      decision: "accept",
    }),
    { code: "invalid_state" },
  );
  const answer = { ...s.ref, requestId: "req-1", decision: "decline" };
  await s.native("run.respond", answer);
  assert.equal(s.state.dispatched.length, 1);
  assert.equal(s.state.dispatched[0]!.decision, "decline");
  await assert.rejects(s.native("run.respond", answer), {
    code: "invalid_state",
  });
  assert.equal(s.state.dispatched.length, 1);
});

test("stop cancels, preserves the worktree and frees the task", async (t) => {
  const s = await setup(t);
  const { worktreePath } = await s.start();
  const stopped = await s.native("run.stop", { ...s.ref, reason: "enough" });
  assert.equal(stopped.stage, "cancelled");
  assert.equal(stopped.attempt, "cancelled");
  assert.ok(existsSync(worktreePath));
  assert.equal(s.uncertainty(), 0);
  s.state.status = "running";
  assert.equal(
    (await s.start({ ...s.launch, runKey: "run-2" })).dispatched,
    true,
  );
});

test("a lost dispatch that did start is reconciled without redispatch", async (t) => {
  const s = await setup(t);
  s.state.start = "lost-after";
  await assert.rejects(s.start(), { code: "invalid_state" });
  assert.ok(s.uncertainty() > 0);
  await assert.rejects(s.start({ ...s.launch, runKey: "run-2" }), {
    code: "invalid_state",
  });
  const found = await s.native("run.reconcile", s.ref);
  assert.equal(found.stage, "running");
  assert.equal(found.schedulerRunId, "wf-1");
  assert.equal(s.starts().length, 1);
});

test("a lost dispatch that never started settles and unblocks", async (t) => {
  const s = await setup(t);
  s.state.start = "lost-before";
  await assert.rejects(s.start(), { code: "invalid_state" });
  const settled = await s.native("run.reconcile", s.ref);
  assert.equal(settled.state, "never_dispatched");
  assert.equal(s.uncertainty(), 0);
  s.state.start = "ok";
  assert.equal(
    (await s.start({ ...s.launch, runKey: "run-2" })).dispatched,
    true,
  );
});

test("a thread that is not the consented one is stopped", async (t) => {
  for (const change of [
    { model: "claude-opus-5-6" },
    { mode: "full-access" },
  ]) {
    const s = await setup(t);
    await s.start();
    Object.assign(s.state, change);
    const seen = await s.native("run.status", s.ref);
    assert.equal(seen.stage, "cancelled");
    assert.equal(seen.attempt, "cancelled");
    const types = (await s.native("run.events", s.ref)).map(
      (e: Json) => e.type,
    );
    assert.ok(types.includes("run.refused"));
  }
});

test("a mismatch found after completion still fails the attempt", async (t) => {
  const s = await setup(t);
  await s.start();
  Object.assign(s.state, { status: "completed", model: "claude-opus-5-6" });
  const done = await s.native("run.status", s.ref);
  assert.equal(done.stage, "completed");
  assert.equal(done.attempt, "failed");
});

test("a turn T3 links only from the turn side is still observed", async (t) => {
  const s = await setup(t);
  s.state.link = "turn-only";
  await s.start();
  s.state.status = "waiting";
  s.state.approvals = [
    {
      id: "req-1",
      providerTurnId: "turn-1",
      status: "pending",
      kind: "command",
      responseCapability: { type: "live" },
      nativeRequestRef: null,
    },
  ];
  const paused = await s.native("run.status", s.ref);
  assert.equal(paused.thread.model, "claude-sonnet-5-6");
  assert.equal(paused.approvals.length, 1, "the request is not hidden");
  assert.equal(paused.thread.nativeTurnId, null, "a weak id stays unknown");
  s.state.approvals = [];
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.equal(done.attempt, "succeeded");
  assert.equal(done.thread.model, "claude-sonnet-5-6");
});

test("a finished run whose model was never seen is not a success", async (t) => {
  const s = await setup(t);
  s.state.link = "no-turn";
  await s.start();
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.equal(done.thread.model, null);
  assert.equal(done.attempt, "failed");
});

test("an agent that could inherit personal permissions is not started", async (t) => {
  const s = await setup(t);
  await assert.rejects(
    s.native("run.prepare", s.launch, { ...s.host, isolated: false }),
    { code: "invalid_state", message: /does not isolate/ },
  );
  await assert.rejects(
    s.native("run.prepare", {
      ...s.launch,
      instanceId: "codex",
      model: "gpt-6.2-sol",
    }),
    { code: "invalid_state", message: /Codex is not isolated/ },
  );
  assert.equal(s.touched(), 0);
  const { launch } = await s.native("run.prepare", s.launch);
  assert.equal(launch.agentSettings, "isolated");
  assert.equal(launch.timeoutMinutes, 30);
});

const codexLaunch = { instanceId: "codex", model: "gpt-6.2-sol" };

test("an isolated Codex runs a task with its own identity", async (t) => {
  const s = await setup(t);
  const host = { ...s.host, codexIsolated: true };
  s.state.instanceId = "codex";
  s.state.model = "gpt-6.2-sol";
  const launch = { ...s.launch, ...codexLaunch };
  const prepared = await s.native("run.prepare", launch, host);
  assert.equal(prepared.launch.driver, "codex");
  await s.native(
    "run.start",
    { ...launch, approvedDigest: prepared.digest },
    host,
  );
  assert.equal(s.starts().length, 1);
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref, host);
  assert.equal(done.thread.model, "gpt-6.2-sol");
  assert.equal(done.attempt, "succeeded");
});

test("Codex is not started over a repository's own Codex settings", async (t) => {
  const s = await setup(t);
  mkdirSync(join(s.repo, ".codex"));
  writeFileSync(join(s.repo, ".codex", "config.toml"), "");
  s.git("add", ".");
  s.git("commit", "--quiet", "-m", "codex settings");
  const host = { ...s.host, codexIsolated: true };
  await assert.rejects(
    s.native("run.prepare", { ...s.launch, ...codexLaunch }, host),
    { code: "invalid_state", message: /\.codex folder/ },
  );
  assert.equal(s.touched(), 0);
});

test("Codex isolation is read back and anything extra breaks it", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "flock-codex-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = codexHomeDirectory(base);
  const none = join(base, "no-system-config");
  const check = () => codexIsolationConfigured(base, none);
  assert.equal(check(), false);
  mkdirSync(join(base, "userdata"));
  mkdirSync(home);
  const settings = (value: unknown) =>
    writeFileSync(
      join(base, "userdata", "settings.json"),
      JSON.stringify(value),
    );
  const config = join(home, "config.toml");
  settings(nativeServerSettings(home));
  writeFileSync(config, codexConfigToml);
  assert.equal(check(), true);
  assert.equal(isolationConfigured(base), true);

  writeFileSync(config, `${codexConfigToml}\n[mcp_servers.x]\n`);
  assert.equal(check(), false, "an added server");
  writeFileSync(config, codexConfigToml);

  for (const name of ["AGENTS.md", "AGENTS.override.md", "hooks.json"]) {
    writeFileSync(join(home, name), "x");
    assert.equal(check(), false, name);
    rmSync(join(home, name));
  }
  mkdirSync(join(home, "rules"));
  assert.equal(check(), true, "an empty rules folder");
  writeFileSync(join(home, "rules", "default.rules"), "x");
  assert.equal(check(), false, "an allow rule");
  rmSync(join(home, "rules"), { recursive: true });

  mkdirSync(none);
  assert.equal(check(), false, "system configuration");
  rmSync(none, { recursive: true });

  settings(nativeServerSettings(join(base, "elsewhere")));
  assert.equal(check(), false, "another home");
  settings({
    providerInstances: {
      codex: { config: { homePath: home, shadowHomePath: home } },
    },
  });
  assert.equal(check(), false, "a shadow home");
  settings(nativeServerSettings());
  assert.equal(check(), false, "no Codex settings");
});

test("isolation is read back from the server's own settings", (t) => {
  const base = mkdtempSync(join(tmpdir(), "flock-settings-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.equal(isolationConfigured(base), false, "no file is not isolated");
  mkdirSync(join(base, "userdata"));
  const write = (value: unknown) =>
    writeFileSync(
      join(base, "userdata", "settings.json"),
      JSON.stringify(value),
    );
  write(nativeServerSettings());
  assert.equal(isolationConfigured(base), true);
  write({ providerInstances: { claudeAgent: { config: { launchArgs: "" } } } });
  assert.equal(isolationConfigured(base), false);
});

// ---- a named agent and the knowledge it is sent -------------------------

async function withAgent(t: TestContext) {
  const s = await setup(t);
  const projectId = s.project.id as string;
  const agents = (command: string, input: Json): Promise<any> =>
    agentDispatch(
      s.db,
      s.dir,
      "local:test",
      command as never,
      input,
      async () => s.host,
    );
  const agent = await agents("agent.create", {
    projectId,
    idempotencyKey: "ada",
    name: "Ada",
    role: "backend",
    provider: "claude",
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
    permission: "read",
  });
  const member = { ...s.sesh, agentId: agent.agentId };
  await agents("session.member.add", { ...member, idempotencyKey: "join" });
  const assign = () =>
    agents("task.assign", {
      ...member,
      planRevision: s.launch.planRevision,
      taskId: "T",
      idempotencyKey: "assign",
    });
  const remember = async (scope: Json, subject: string, body: string) => {
    const record = await s.call("memory.propose", {
      scope,
      kind: "rule",
      proposal: {
        content: { title: subject, summary: subject, body },
        subject,
        author: "user",
        confidence: "verified",
      },
    });
    const id = record.entry.memoryId as string;
    await s.call("memory.decide", {
      scope,
      memoryId: id,
      revision: 1,
      decision: "approved",
      digest: record.revision.digest,
    });
    return id;
  };
  const launch = {
    ...s.sesh,
    planRevision: s.launch.planRevision,
    taskId: "T",
    runKey: "run-1",
    agentId: agent.agentId,
  };
  const deliveries = (): Promise<any> =>
    s.call("context.delivery.list", { projectId, runKey: "run-1" });
  return {
    ...s,
    agent,
    agents,
    assign,
    remember,
    agentLaunch: launch,
    deliveries,
    projectId,
  };
}

test("an agent is sent its authorized knowledge and only that", async (t) => {
  const s = await withAgent(t);
  const project = { kind: "project", projectId: s.projectId };
  const rule = await s.remember(project, "markers", "Quote the marker line.");
  const own = await s.remember(
    { kind: "agent", projectId: s.projectId, role: s.agent.agentId },
    "habit",
    "Ada reads the file twice.",
  );
  await s.remember(
    { kind: "agent", projectId: s.projectId, role: "someone-else" },
    "private",
    "PRIVATE-TO-ANOTHER-AGENT",
  );
  await assert.rejects(s.native("run.prepare", s.agentLaunch), {
    message: /Assign this Session member/,
  });
  await s.assign();
  await assert.rejects(
    s.native("run.prepare", { ...s.agentLaunch, model: "claude-other" }),
    { message: /differs from the agent/ },
  );

  const prepared = await s.native("run.prepare", s.agentLaunch);
  assert.equal(prepared.launch.version, 2);
  assert.equal(prepared.launch.agent.name, "Ada");
  assert.equal(prepared.launch.model, "claude-sonnet-5-6");
  assert.deepEqual(
    prepared.launch.knowledge.items.map((item: Json) => item.memoryId).sort(),
    [rule, own].sort(),
  );
  // The consent record names the knowledge; it does not copy it.
  assert.ok(!JSON.stringify(prepared.launch).includes("Quote the marker"));
  assert.match(prepared.knowledge.section, /Quote the marker line/);
  assert.equal((await s.deliveries()).deliveries.length, 0);

  await s.native("run.start", {
    ...s.agentLaunch,
    approvedDigest: prepared.digest,
  });
  const brief = s.state.input.brief as string;
  assert.equal(
    brief,
    `${prepared.launch.prompt}\n\n${prepared.knowledge.section}`,
  );
  assert.ok(!brief.includes("PRIVATE-TO-ANOTHER-AGENT"));
  let [delivery] = (await s.deliveries()).deliveries;
  assert.equal(delivery.state, "sent");
  assert.equal(delivery.acknowledged, null);
  assert.equal(delivery.payloadDigest, prepared.launch.knowledge.payloadDigest);

  s.state.status = "completed";
  s.state.reply = `done\nKNOWLEDGE-USED: ${rule}, not-delivered`;
  const done = await s.native("run.status", s.ref);
  await s.native("run.status", s.ref);
  assert.equal(done.agent.name, "Ada");
  [delivery] = (await s.deliveries()).deliveries;
  assert.deepEqual(delivery.acknowledged, {
    used: [rule],
    basis: "agent_statement",
  });
  assert.equal(
    delivery.events.filter((e: Json) => e.type === "acknowledged").length,
    1,
  );
});

test("what one run learned reaches the next only after a person approves it", async (t) => {
  const s = await withAgent(t);
  await s.assign();
  const prepared = await s.native("run.prepare", s.agentLaunch);
  assert.match(prepared.knowledge.section, /FINDING <file>#<name>/);
  await s.native("run.start", {
    ...s.agentLaunch,
    approvedDigest: prepared.digest,
  });
  s.state.status = "completed";
  s.state.reply = "done\nFINDING notes.txt: the marker is on the first line";
  await s.native("run.status", s.ref);
  await s.native("run.status", s.ref);

  const found = await s.call("atlas.search", {
    projectId: s.projectId,
    lens: "findings",
    status: "candidate",
  });
  assert.equal(found.results.length, 1);
  const [finding] = found.results;
  assert.equal(finding.author, s.agent.agentId);
  const next = { ...s.agentLaunch, runKey: "run-2" };
  const before = await s.native("run.prepare", next);
  assert.doesNotMatch(before.knowledge.section, /first line/);

  await s.call("memory.decide", {
    scope: { kind: "project", projectId: s.projectId },
    memoryId: finding.memoryId,
    revision: 1,
    decision: "approved",
    digest: finding.digest,
  });
  const after = await s.native("run.prepare", next);
  assert.match(after.knowledge.section, /the marker is on the first line/);
  assert.notEqual(after.digest, before.digest);
});

test("knowledge about the task's goal is taken before newer unrelated knowledge", async (t) => {
  const s = await withAgent(t);
  const project = { kind: "project", projectId: s.projectId };
  const relevant = await s.remember(project, "a", "The marker lives in notes");
  const unrelated = await s.remember(project, "b", "Deploys happen on Fridays");
  await s.assign();
  const prepared = await s.native("run.prepare", s.agentLaunch);
  assert.deepEqual(
    prepared.launch.knowledge.items.map((item: Json) => item.memoryId),
    [relevant, unrelated],
  );
});

test("revoked or forgotten knowledge is not sent, even after consent", async (t) => {
  const s = await withAgent(t);
  const project = { kind: "project", projectId: s.projectId };
  const revoked = await s.remember(project, "old", "OLD-ADVICE");
  const forgotten = await s.remember(project, "gone", "FORGOTTEN-BODY");
  await s.assign();
  const prepared = await s.native("run.prepare", s.agentLaunch);
  assert.equal(prepared.launch.knowledge.items.length, 2);

  await s.call("memory.revoke", {
    scope: project,
    memoryId: revoked,
    expectedRevision: 1,
    reason: "wrong",
  });
  await assert.rejects(
    s.native("run.start", {
      ...s.agentLaunch,
      approvedDigest: prepared.digest,
    }),
    { code: "stale_revision" },
  );
  assert.equal(s.starts().length, 0);

  await s.call("memory.forget", {
    scope: project,
    memoryId: forgotten,
    reason: "asked",
  });
  const again = await s.native("run.prepare", s.agentLaunch);
  assert.doesNotMatch(again.knowledge.section, /OLD-ADVICE|FORGOTTEN-BODY/);
  assert.deepEqual(again.launch.knowledge.items, []);
});

test("a changed or disabled agent invalidates the launch", async (t) => {
  const s = await withAgent(t);
  await s.assign();
  const prepared = await s.native("run.prepare", s.agentLaunch);
  await s.agents("agent.disable", {
    projectId: s.projectId,
    agentId: s.agent.agentId,
    expectedRevision: 1,
    idempotencyKey: "off",
  });
  await assert.rejects(
    s.native("run.start", {
      ...s.agentLaunch,
      approvedDigest: prepared.digest,
    }),
    { code: "invalid_state" },
  );
  assert.equal(s.starts().length, 0);
});

// ---- verification of what the agent actually produced ---------------------

async function produced(t: TestContext) {
  const s = await setup(t, { write: true, marker: "DONE MARKER-123\n" });
  const { digest, launch } = await s.native("run.prepare", s.launch);
  await s.native("run.start", { ...s.launch, approvedDigest: digest });
  const capture = (revision = 0): Promise<any> =>
    s.call("candidate.capture", {
      ...s.task,
      runKey: "run-1",
      artifactId: "candidate",
      expectedRevision: revision,
    });
  const verify = (candidate: Json): Promise<any> =>
    s.call("verification.run", {
      ...s.task,
      candidate,
      criterionId: "marker",
      trustedFixture: true,
    });
  const gate = (candidate: Json): Promise<any> =>
    s.call("verification.gate", { ...s.task, candidate });
  const notes = join(launch.worktreePath, "notes.txt");
  const finish = async (content: string) => {
    writeFileSync(notes, content);
    s.state.status = "completed";
    return s.native("run.status", s.ref);
  };
  return {
    ...s,
    worktree: launch.worktreePath as string,
    notes,
    capture,
    verify,
    gate,
    finish,
  };
}

test("a protected check runs on the agent's own produced candidate", async (t) => {
  const s = await produced(t);
  await assert.rejects(s.capture(), { code: "invalid_state" });
  assert.equal((await s.finish("DONE MARKER-123\n")).attempt, "succeeded");

  const candidate = await s.capture();
  const receipt = await s.verify(candidate);
  assert.equal(receipt.status, "PASS");
  assert.equal((await s.gate(candidate)).ready, true);
  // The person's checkout still holds the base content.
  assert.equal(readFileSync(join(s.repo, "notes.txt"), "utf8"), "MARKER-123\n");

  writeFileSync(s.notes, "changed afterwards\n");
  await assert.rejects(s.gate(candidate), { code: "stale_revision" });
});

test("a produced candidate that fails its check does not pass the gate", async (t) => {
  const s = await produced(t);
  await s.finish("not the marker\n");
  const candidate = await s.capture();
  assert.equal((await s.verify(candidate)).status, "FAIL");
  assert.equal((await s.gate(candidate)).ready, false);
});

test("a worktree is captured only whole and only inside its scope", async (t) => {
  const s = await produced(t);
  await s.finish("DONE MARKER-123\n");

  writeFileSync(join(s.worktree, "extra.txt"), "x");
  await assert.rejects(s.capture(), { message: /outside the approved scope/ });
  rmSync(join(s.worktree, "extra.txt"));

  // The worktree no longer points at the project's repository.
  const pointer = readFileSync(join(s.worktree, ".git"), "utf8");
  const other = join(dirname(s.repo), "other");
  mkdirSync(other);
  spawnSync("/usr/bin/git", ["init", "--quiet", other]);
  writeFileSync(join(s.worktree, ".git"), `gitdir: ${join(other, ".git")}\n`);
  await assert.rejects(s.capture(), { name: /WorktreeError|CliError/ });
  writeFileSync(join(s.worktree, ".git"), pointer);

  assert.equal((await s.capture()).revision, 1);
});

// ---- self-review: each case was written against a suspected defect --------

const pending = [
  {
    id: "req-1",
    providerTurnId: "turn-1",
    status: "pending",
    kind: "command",
    responseCapability: { type: "live" },
    nativeRequestRef: null,
  },
];

async function asked(t: TestContext) {
  const s = await setup(t);
  await s.start();
  s.state.status = "waiting";
  s.state.approvals = pending.map((a) => ({ ...a }));
  return s;
}

test("a decision whose delivery failed can be sent again, not changed", async (t) => {
  const s = await asked(t);
  const accept = { ...s.ref, requestId: "req-1", decision: "accept" };
  s.state.failRespond = true;
  await assert.rejects(s.native("run.respond", accept));
  await assert.rejects(
    s.native("run.respond", { ...accept, decision: "decline" }),
    { code: "invalid_state" },
  );
  await s.native("run.respond", accept);
  assert.equal(s.state.dispatched.length, 1);
});

test("what cannot be shown in full cannot be accepted", async (t) => {
  for (const prompt of ["", "x".repeat(70_000)]) {
    const s = await asked(t);
    s.state.prompt = prompt;
    const request = { ...s.ref, requestId: "req-1" };
    await assert.rejects(
      s.native("run.respond", { ...request, decision: "accept" }),
      { code: "invalid_state" },
    );
    await s.native("run.respond", { ...request, decision: "decline" });
    assert.equal(s.state.dispatched.length, 1);
  }
});

test("a permission past the run deadline may only be declined", async (t) => {
  const s = await asked(t);
  const fresh = await s.native("run.status", s.ref);
  assert.equal(fresh.approvals[0].acceptable, true);
  assert.equal(fresh.approvals[0].blockedReason, null);
  assert.equal(fresh.approvals[0].detailTruncated, false);
  assert.equal(fresh.approvals[0].expiresAt, fresh.deadlineAt);
  assert.equal(fresh.deadline.exceeded, false);
  s.time.skewMs = 31 * 60_000;
  const late = await s.native("run.status", s.ref);
  assert.equal(late.deadline.exceeded, true);
  assert.equal(late.approvals[0].acceptable, false);
  assert.equal(late.approvals[0].blockedReason, "expired");
  const request = { ...s.ref, requestId: "req-1" };
  await assert.rejects(
    s.native("run.respond", { ...request, decision: "accept" }),
    { code: "invalid_state", message: /deadline has passed/ },
  );
  assert.equal(s.state.dispatched.length, 0);
  await s.native("run.respond", { ...request, decision: "decline" });
  assert.equal(s.state.dispatched.length, 1);
});

test("a blank or truncated permission says why it cannot be accepted", async (t) => {
  for (const [prompt, reason] of [
    ["   ", "no_detail"],
    ["x".repeat(70_000), "truncated"],
  ] as const) {
    const s = await asked(t);
    s.state.prompt = prompt;
    const status = await s.native("run.status", s.ref);
    assert.equal(status.approvals[0].blockedReason, reason);
    assert.equal(status.approvals[0].acceptable, false);
    await assert.rejects(
      s.native("run.respond", {
        ...s.ref,
        requestId: "req-1",
        decision: "accept",
      }),
      { code: "invalid_state" },
    );
    assert.equal(s.state.dispatched.length, 0);
  }
});

test("runs are listed for a project after reopening, newest first", async (t) => {
  const s = await setup(t);
  assert.deepEqual(await s.native("run.list", { projectId: s.project.id }), []);
  await s.start();
  const [run] = await s.native("run.list", { projectId: s.project.id });
  assert.equal(run.runKey, "run-1");
  assert.equal(run.driver, "claude");
  assert.equal(run.attempt, "running");
});

test("a repository that moved during the run is not a success", async (t) => {
  const s = await setup(t);
  await s.start();
  writeFileSync(join(s.repo, "notes.txt"), "edited elsewhere\n");
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.equal(done.repositoryUnchanged, false);
  assert.equal(done.attempt, "failed");
});

test("a change hidden from git's index is still reported", async (t) => {
  const s = await setup(t);
  const { worktreePath } = await s.start();
  spawnSync(
    "/usr/bin/git",
    ["update-index", "--assume-unchanged", "notes.txt"],
    { cwd: worktreePath },
  );
  writeFileSync(join(worktreePath, "notes.txt"), "hidden\n");
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.deepEqual(done.changed, ["notes.txt"]);
  assert.equal(done.attempt, "failed");
});

test("a removed worktree fails the run and does not block the project", async (t) => {
  const s = await setup(t);
  const { worktreePath } = await s.start();
  rmSync(worktreePath, { recursive: true, force: true });
  s.state.status = "completed";
  const done = await s.native("run.status", s.ref);
  assert.equal(done.attempt, "failed");
  s.state.status = "running";
  const next = await s.start({ ...s.launch, runKey: "run-2" });
  assert.equal(next.dispatched, true);
});

test("reconciling a run that never started is repeatable", async (t) => {
  const s = await setup(t);
  s.state.start = "lost-before";
  await assert.rejects(s.start(), { code: "invalid_state" });
  await s.native("run.reconcile", s.ref);
  const again = await s.native("run.reconcile", s.ref);
  assert.equal(again.state, "never_dispatched");
  assert.equal((await s.native("run.status", s.ref)).state, "never_dispatched");
});

test("a launch that fails after assigning leaves the task free", async (t) => {
  const s = await setup(t);
  s.db.exec(
    "CREATE TEMP TRIGGER refuse BEFORE INSERT ON native_runs BEGIN SELECT RAISE(ABORT, 'refused'); END",
  );
  await assert.rejects(s.start());
  assert.equal(s.starts().length, 0);
  s.db.exec("DROP TRIGGER refuse");
  const next = await s.start({ ...s.launch, runKey: "run-2" });
  assert.equal(next.dispatched, true);
});

// BUG-054: without USER the provider cannot read its native login, and a
// desktop host may start the server with a minimal environment.
test("the server environment names the user even when the caller did not", (t) => {
  const saved = process.env.USER;
  t.after(() => {
    if (saved === undefined) delete process.env.USER;
    else process.env.USER = saved;
  });
  delete process.env.USER;
  assert.equal(t3Environment("/tmp/unused").USER, userInfo().username);
  process.env.USER = "somebody-else";
  assert.equal(t3Environment("/tmp/unused").USER, userInfo().username);
});
