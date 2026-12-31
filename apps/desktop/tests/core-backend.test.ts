import {
  coreBackendCommit,
  coreBackendRoot,
} from "../scripts/core-candidate.mjs";
// Real committed CLI/store on disposable repositories. No host/provider is started.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { prepareTestWorkspace } from "../scripts/test-workspace.mjs";
import { createProjectsFixture } from "../src/host/projects-fixture.mts";
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const backend = coreBackendRoot(desktop);
const commit = coreBackendCommit;
const profile = prepareTestWorkspace(desktop, backend, commit);
const cwd = profile.backend,
  cli = join(cwd, "apps/cli/src/main.ts"),
  node = realpathSync(process.execPath);
const obj = (v: unknown) => v as Record<string, any>;
test("core desktop talks to pinned revision 6: scoped heads, executable check freeze, atlas lifecycle and forget", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-"))),
    verifier = realpathSync(mkdtempSync(join(tmpdir(), "pods-core-check-")));
  t.after(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(verifier, { recursive: true, force: true });
  });
  const run = (operation: string, input: object = {}) => {
    const r = spawnSync(
      node,
      [
        "--disable-warning=ExperimentalWarning",
        cli,
        state,
        operation,
        JSON.stringify(input),
      ],
      {
        cwd,
        env: { TZ: "UTC", TMPDIR: realpathSync(tmpdir()) },
        encoding: "utf8",
        timeout: 20000,
      },
    );
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).result;
  };
  const repo = join(state, "repositories/Captions");
  mkdirSync(repo, { recursive: true });
  mkdirSync(join(repo, "src"));
  writeFileSync(
    join(repo, "src/select.ts"),
    "export function select(items: string[]) { return items; }\n",
  );
  writeFileSync(
    join(repo, "src/brief.ts"),
    'import { select } from "./select.ts";\nexport const brief = select([]);\n',
  );
  const env = {
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@invalid",
  };
  for (const args of [
    ["init", "-q", "--template=", repo],
    ["-C", repo, "add", "."],
    ["-C", repo, "commit", "-qm", "fixture baseline"],
  ]) {
    const r = spawnSync("/usr/bin/git", args, { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  run("init");
  const host = createProjectsFixture(state, node, cli, cwd, false, {
    persistent: true,
    commit,
    snapshot: profile.snapshot,
  });
  const chosen = await host.choose(async () => repo);
  assert.ok(chosen.ok && chosen.result);
  const project = await host.register(chosen.result.token);
  assert.ok(project.ok);
  const projectId = project.result.id;
  const proposed = await host.propose(
    projectId,
    "Inspect the selection path",
    randomUUID(),
  );
  assert.ok(proposed.ok);
  const confirmed = await host.decideProposal(
    projectId,
    proposed.result.proposalId,
    proposed.result.digest,
    "confirm",
    randomUUID(),
  );
  assert.ok(confirmed.ok && confirmed.result.session && confirmed.result.goal);
  const sessionId = confirmed.result.session.id;
  const plan = await host.draftPlan(
    projectId,
    sessionId,
    confirmed.result.goal.goalId,
    confirmed.result.goal.revision,
    "src/brief.ts",
    "Describe selection",
  );
  assert.ok(plan.ok);
  const heads = await host.currentPlan(projectId, sessionId);
  assert.ok(heads.ok && heads.result.plan?.revision === plan.result.revision);
  assert.equal(heads.result.tasks[0].goalCurrent, true);
  const core = async (operation: string, input: object = {}, session = true) =>
    host.core({
      projectId,
      ...(session ? { sessionId } : {}),
      operation,
      input,
    } as never);
  const emptyMessages = await core("message.list", { limit: 200 });
  assert.ok(emptyMessages.ok, JSON.stringify(emptyMessages));
  assert.deepEqual(obj(emptyMessages.result).messages, []);
  const emptyTeam = await core("team.status");
  assert.ok(emptyTeam.ok, JSON.stringify(emptyTeam));
  assert.equal(obj(emptyTeam.result).state, "none");
  const capabilities = await core("agent.capabilities", {}, false);
  assert.ok(capabilities.ok);
  assert.equal(obj(capabilities.result).host, "unavailable");
  const unavailable = await core(
    "agent.create",
    {
      name: "Ada",
      role: "backend",
      provider: "claude",
      instanceId: "unknown",
      model: "unknown",
      effort: "low",
      permission: "read",
      idempotencyKey: "create",
    },
    false,
  );
  assert.equal(unavailable.ok, false);
  writeFileSync(
    join(verifier, "check.test.ts"),
    'import { test } from "node:test"; test("source exists", () => {});\n',
  );
  const frozen = await host.freezeCheck(
    {
      projectId,
      sessionId,
      planRevision: plan.result.revision,
      taskId: plan.result.tasks[0].id,
      artifactId: "protected-check",
      entry: "check.test.ts",
      paths: ["check.test.ts"],
      expectedTests: ["source exists"],
      timeoutMs: 20000,
      consent: true,
    },
    verifier,
  );
  assert.ok(frozen.ok, JSON.stringify(frozen));
  assert.equal(frozen.result.kind, "verification.check");
  const built = await core("atlas.build", {}, false);
  assert.ok(built.ok, JSON.stringify(built));
  const neighbourhood = await core(
    "atlas.neighbourhood",
    { path: "src/brief.ts", limit: 40 },
    false,
  );
  assert.ok(neighbourhood.ok);
  assert.equal(obj(neighbourhood.result).edges[0].predicate, "imports");
  const route = await core(
    "atlas.propose",
    {
      idempotencyKey: "route",
      entry: {
        type: "route",
        title: "Change selection",
        summary: "Inspect selection before changing briefs",
        anchors: [{ path: "src/select.ts", symbol: "select" }],
      },
    },
    false,
  );
  assert.ok(route.ok, JSON.stringify(route));
  const r = obj(route.result),
    scope = { kind: "project", projectId };
  const approved = await core(
    "memory.decide",
    {
      scope,
      memoryId: r.memoryId,
      revision: r.revision,
      digest: r.digest,
      decision: "approved",
    },
    false,
  );
  assert.ok(approved.ok, JSON.stringify(approved));
  const details = await core("atlas.entry", { memoryId: r.memoryId }, false);
  assert.ok(details.ok);
  assert.equal(obj(details.result).freshness.status, "current");
  writeFileSync(
    join(repo, "src/select.ts"),
    "export function select(items: string[]) { return items.filter(Boolean); }\n",
  );
  const changed = await core("atlas.entry", { memoryId: r.memoryId }, false);
  assert.ok(changed.ok);
  assert.equal(obj(changed.result).freshness.status, "needs_rechecking");
  const forgotten = await core(
    "memory.forget",
    { scope, memoryId: r.memoryId, reason: "fixture deletion" },
    false,
  );
  assert.ok(forgotten.ok);
  const stale = await core("atlas.entry", { memoryId: r.memoryId }, false);
  assert.equal(stale.ok, false);
  const foreign = await host.core({
    projectId,
    sessionId: randomUUID(),
    operation: "team.status",
    input: {},
  });
  assert.equal(foreign.ok, false);
  assert.equal(run("host.status").state, "not_configured");
});
