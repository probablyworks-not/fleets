// Named agents over the real store and commands, with a stand-in native host.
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
import { openStore } from "@flock/store";
import { agentDispatch, type AgentCommand } from "../apps/cli/src/agents.ts";
import { dispatch } from "../apps/cli/src/commands.ts";
import { CliError } from "../apps/cli/src/inputs.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, any>;

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-agents-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "state");
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => db.close());
  const call = async (command: string, input: Json): Promise<any> =>
    dispatch(
      db,
      join(dir, "objects"),
      join(dir, "objects"),
      "local:test",
      command as never,
      input,
    );
  const project = async (name: string) => {
    const repo = join(root, name);
    mkdirSync(repo);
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
      assert.equal(
        spawnSync("/usr/bin/git", args, { cwd: repo, env }).status,
        0,
      );
    git("init", "--quiet", "--initial-branch=main");
    writeFileSync(join(repo, "notes.txt"), `${name}\n`);
    git("add", ".");
    git("commit", "--quiet", "-m", "baseline");
    const { id } = await call("project.register", { root: repo });
    const { event } = await call("sesh.register", {
      projectId: id,
      title: name,
      idempotencyKey: name,
    });
    return { projectId: id as string, seshId: event.seshId as string };
  };
  const sesh = await project("repo");
  const goal = await call("goal.add", { ...sesh, intent: "Change the notes" });
  const scope = [{ path: "notes.txt", access: "write" }];
  const task = (id: string, role: string) => ({
    id,
    role,
    goalId: goal.goalId,
    goalRevision: goal.revision,
    expectedResult: "Changed",
    risk: "low",
    scope,
    dependsOn: [],
  });
  const plan = await call("plan.propose", {
    ...sesh,
    expectedRevision: 0,
    contract: { scope, tasks: [task("build", "backend")] },
  });

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    codexHome: "/flock state/codex-home",
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const running = { up: true };
  const agent = async (command: AgentCommand, input: Json): Promise<any> =>
    agentDispatch(db, dir, "local:test", command, input, async () => {
      if (!running.up)
        throw new CliError("invalid_state", "The native host is not running");
      return host;
    });
  const backend = {
    projectId: sesh.projectId,
    idempotencyKey: "create-ada",
    name: "Ada",
    role: "backend",
    provider: "claude",
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
    permission: "write",
  };
  return {
    ...fake,
    db,
    dir,
    call,
    agent,
    project,
    sesh,
    plan,
    backend,
    running,
  };
}

test("capabilities say what can launch and why not, without starting anything", async (t) => {
  const s = await setup(t);
  const ready = await s.agent("agent.capabilities", {
    projectId: s.sesh.projectId,
  });
  assert.equal(ready.host, "ready");
  const [claude, codex] = ready.providers;
  assert.deepEqual(
    [claude.provider, claude.launchable, claude.reason],
    ["claude", true, null],
  );
  assert.equal(codex.launchable, false);
  assert.match(codex.reason, /Codex is not isolated/);
  assert.deepEqual(ready.codexSignIn, {
    codexHome: "/flock state/codex-home",
    argv: ["codex", "login"],
  });
  assert.equal(
    ready.roles.find((role: Json) => role.id === "backend").mayWrite,
    true,
  );

  s.running.up = false;
  const down = await s.agent("agent.capabilities", {
    projectId: s.sesh.projectId,
  });
  assert.equal(down.host, "unavailable");
  assert.deepEqual(down.providers, []);
  assert.equal(s.state.calls.length, 0);
});

test("only what the host reports can be saved as an agent", async (t) => {
  const s = await setup(t);
  for (const change of [
    { instanceId: "nope" },
    { provider: "codex" },
    { model: "claude-unknown" },
  ])
    await assert.rejects(
      s.agent("agent.create", { ...s.backend, ...change }),
      { code: "invalid_state" },
      JSON.stringify(change),
    );
  for (const change of [
    { role: "wizard" },
    { role: "constructor" },
    { effort: "maximum" },
    { permission: "admin" },
  ])
    await assert.rejects(
      s.agent("agent.create", { ...s.backend, ...change }),
      { code: "invalid_input" },
      JSON.stringify(change),
    );
  s.running.up = false;
  await assert.rejects(s.agent("agent.create", s.backend), {
    code: "invalid_state",
  });
  assert.deepEqual(
    (await s.agent("agent.list", { projectId: s.sesh.projectId })).agents,
    [],
  );
});

test("agents are versioned, replayed by key and never silently overwritten", async (t) => {
  const s = await setup(t);
  const made = await s.agent("agent.create", s.backend);
  assert.equal(made.revision, 1);
  assert.equal(made.updatedBy, "local:test");
  assert.deepEqual(await s.agent("agent.create", s.backend), made);
  await assert.rejects(
    s.agent("agent.create", { ...s.backend, name: "Other" }),
    { code: "idempotency_conflict" },
  );
  await assert.rejects(
    s.agent("agent.create", {
      ...s.backend,
      name: "ADA",
      idempotencyKey: "again",
    }),
    { code: "invalid_state", message: /already has that name/ },
  );
  const edit = {
    ...s.backend,
    agentId: made.agentId,
    expectedRevision: 1,
    effort: "high",
    idempotencyKey: "edit",
  };
  assert.equal((await s.agent("agent.update", edit)).revision, 2);
  await assert.rejects(
    s.agent("agent.update", { ...edit, idempotencyKey: "stale" }),
    { code: "stale_revision" },
  );
  // Disabling does not need the host that configured it.
  s.running.up = false;
  const off = await s.agent("agent.disable", {
    projectId: s.sesh.projectId,
    agentId: made.agentId,
    expectedRevision: 2,
    idempotencyKey: "off",
  });
  assert.deepEqual(
    [off.revision, off.status, off.effort],
    [3, "disabled", "high"],
  );
  assert.equal(s.state.calls.length, 0);
});

test("assignment needs a current task, membership, role and permission", async (t) => {
  const s = await setup(t);
  const ada = await s.agent("agent.create", s.backend);
  const rex = await s.agent("agent.create", {
    ...s.backend,
    idempotencyKey: "rex",
    name: "Rex",
    permission: "read",
  });
  const member = (agentId: string, idempotencyKey: string) =>
    s.agent("session.member.add", { ...s.sesh, agentId, idempotencyKey });
  const assign = (agentId: string, extra: Json = {}) =>
    s.agent("task.assign", {
      ...s.sesh,
      planRevision: s.plan.revision,
      taskId: "build",
      agentId,
      idempotencyKey: `assign-${agentId}`,
      ...extra,
    });

  await assert.rejects(assign(ada.agentId), { message: /Add the agent/ });
  await member(ada.agentId, "m1");
  await member(rex.agentId, "m2");
  await assert.rejects(assign(rex.agentId), { message: /read-only/ });
  await assert.rejects(
    assign(ada.agentId, { planRevision: 9, idempotencyKey: "old" }),
    { code: "stale_revision" },
  );
  assert.equal((await assign(ada.agentId)).agentId, ada.agentId);
  const listed = await s.agent("task.assignments", s.sesh);
  assert.equal(listed.current, true);
  assert.deepEqual(
    listed.assignments.map((entry: Json) => [entry.taskId, entry.agentId]),
    [["build", ada.agentId]],
  );
  const members = await s.agent("session.member.list", s.sesh);
  assert.deepEqual(members.members.map((entry: Json) => entry.name).sort(), [
    "Ada",
    "Rex",
  ]);
  await s.agent("session.member.remove", {
    ...s.sesh,
    agentId: rex.agentId,
    idempotencyKey: "m3",
  });
  assert.equal(
    (await s.agent("session.member.list", s.sesh)).members.length,
    1,
  );
});

test("another project's agents and Sessions are not reachable", async (t) => {
  const s = await setup(t);
  const other = await s.project("other");
  const ada = await s.agent("agent.create", s.backend);
  await assert.rejects(
    s.agent("agent.get", {
      projectId: other.projectId,
      agentId: ada.agentId,
    }),
    { code: "not_found" },
  );
  await assert.rejects(
    s.agent("session.member.add", {
      projectId: other.projectId,
      seshId: other.seshId,
      agentId: ada.agentId,
      idempotencyKey: "foreign",
    }),
    { code: "not_found" },
  );
  await assert.rejects(
    s.agent("session.member.add", {
      projectId: s.sesh.projectId,
      seshId: other.seshId,
      agentId: ada.agentId,
      idempotencyKey: "crossed",
    }),
    { code: "not_found" },
  );
});
