import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type {
  AcceptanceContract,
  ArtifactRevision,
  CheckReceipt,
  Gate,
  GoalRevision,
  PlanRevision,
  Project,
  SeshEvent,
} from "@flock/domain";
import {
  backupStore,
  openStore,
  restoreStore,
  sqliteExternalActions,
} from "@flock/store";

test("B4 local CLI feature and regression pilot across fresh processes: reject missing approval, verify real repair, review and retain docs draft", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-b4-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state"),
    repo = join(root, "repo"),
    verifier = join(root, "verifier");
  for (const path of [state, repo, verifier]) mkdirSync(path, { mode: 0o700 });
  const cli = fileURLToPath(
    new URL("../apps/cli/src/main.ts", import.meta.url),
  );
  function call<T>(command: string, input: object = {}, dir = state): T {
    const result = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        cli,
        dir,
        command,
        JSON.stringify(input),
      ],
      { env: { TZ: "UTC" }, encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 0, command + ": " + result.stderr);
    return JSON.parse(result.stdout).result as T;
  }
  function reject(command: string, input: object, code: string, dir = state) {
    const result = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        cli,
        dir,
        command,
        JSON.stringify(input),
      ],
      { env: { TZ: "UTC" }, encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 2, command + ": " + result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(JSON.parse(result.stderr).error.code, code);
  }
  function git(...args: string[]) {
    const outcome = spawnSync("/usr/bin/git", args, {
      cwd: repo,
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      },
    });
    assert.equal(outcome.status, 0, outcome.stderr);
  }
  git("init", "--quiet", "--initial-branch=main");
  const modulePath = join(repo, "investors.mjs");
  writeFileSync(
    modulePath,
    "export function normalize(names) { return names.map(n=>n.trim()).filter(n=>n && !/^\\d/.test(n)); }\n",
  );
  const originalDoc = "# Project docs\n";
  writeFileSync(join(repo, "README.md"), originalDoc);
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
  const testSource = `import {test} from 'node:test';
import assert from 'node:assert/strict';
const {normalize} = await import(process.env.FLOCK_CANDIDATE_ROOT + '/investors.mjs');
test('keep numeric investor',()=>assert.deepEqual(normalize(['360 ONE Asset']),['360 ONE Asset']));
test('dedup case insensitive',()=>assert.deepEqual(normalize([' Fund A ','fund a','']),['Fund A']));
test('preserve order',()=>assert.deepEqual(normalize(['A','B']),['A','B']));
`;
  writeFileSync(join(verifier, "checks.mjs"), testSource);
  call("init");
  const project = call<Project>("project.register", { root: repo });
  const { event } = call<{ event: SeshEvent }>("sesh.register", {
    projectId: project.id,
    title: "Feature and defect pilot",
    idempotencyKey: "pilot",
  });
  const scope = { projectId: project.id, seshId: event.seshId };
  const goal = call<GoalRevision>("goal.add", {
    ...scope,
    intent:
      "Preserve numeric investor names and deduplicate case-insensitively",
  });
  const plan = call<PlanRevision>("plan.propose", {
    ...scope,
    expectedRevision: 0,
    contract: {
      scope: [{ path: "investors.mjs", access: "write" }],
      tasks: [
        {
          id: "T",
          role: "backend",
          goalId: goal.goalId,
          goalRevision: goal.revision,
          expectedResult: "Named checks pass",
          risk: "low",
          scope: [{ path: "investors.mjs", access: "write" }],
          dependsOn: [],
        },
      ],
    },
  });
  const task = { ...scope, planRevision: plan.revision, taskId: "T" };
  const artifact = (artifactId: string) => ({
    artifactId,
    expectedRevision: 0,
  });
  const base = call<ArtifactRevision>("candidate.capture", {
    ...task,
    ...artifact("baseline"),
  });
  const definitionInput = {
    ...task,
    ...artifact("checks"),
    verifierRoot: verifier,
    entry: "checks.mjs",
    paths: ["checks.mjs"],
    timeoutMs: 5000,
    expectedTests: [
      "keep numeric investor",
      "dedup case insensitive",
      "preserve order",
    ],
    baseline: {
      candidate: base,
      failures: ["keep numeric investor", "dedup case insensitive"],
    },
  };
  reject("check.freeze", definitionInput, "needs_approval");
  reject(
    "check.freeze",
    {
      ...definitionInput,
      trustedFixture: true,
      paths: ["../repo/investors.mjs"],
    },
    "invalid_input",
  );
  const check = call<ArtifactRevision>("check.freeze", {
    ...definitionInput,
    trustedFixture: true,
  });
  const contract = call<AcceptanceContract>("acceptance.propose", {
    ...task,
    expectedRevision: 0,
    criteria: [
      {
        id: "checks",
        required: true,
        weightBps: 10000,
        expected: "All three tests pass",
        check: { id: "node", version: 1, definition: check },
      },
    ],
  });
  const baselineRun = {
    ...task,
    candidate: base,
    criterionId: "checks",
    trustedFixture: true,
  };
  reject("verification.run", baselineRun, "needs_approval");
  call("acceptance.decide", {
    ...task,
    revision: contract.revision,
    digest: contract.digest,
    decision: "approved",
  });
  reject(
    "verification.run",
    { ...baselineRun, trustedFixture: false },
    "needs_approval",
  );
  const failure = call<CheckReceipt>("verification.run", baselineRun);
  assert.equal(failure.status, "BASELINE_FAIL", failure.actual);
  assert.deepEqual(failure.failed, [
    "keep numeric investor",
    "dedup case insensitive",
  ]);
  const issue = call<{ id: string; owner: string }>("feedback.open", {
    ...task,
    failureReceipt: failure.id,
    expected: "Keep numeric names",
    actual: "Numeric names dropped",
    reproduction: "keep numeric investor",
  });
  assert.equal(issue.owner, "backend");
  const repair = call<{ attempt: number; owner: string }>("repair.request", {
    ...task,
    failureReceipt: failure.id,
  });
  assert.equal(repair.attempt, 1);
  assert.equal(repair.owner, "backend");
  const blocked = call<Gate & { releaseReady: boolean }>("verification.gate", {
    ...task,
    candidate: base,
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.releaseReady, false);
  writeFileSync(
    modulePath,
    "export function normalize(names) { const seen=new Set(); return names.map(n=>n.trim()).filter(n=>{const key=n.toLowerCase(); if(!n||seen.has(key))return false; seen.add(key);return true;}); }\n",
  );
  git("add", "investors.mjs");
  git("commit", "--quiet", "-m", "feature and regression repair");
  reject("verification.gate", { ...task, candidate: base }, "stale_revision");
  const candidate = call<ArtifactRevision>("candidate.capture", {
    ...task,
    ...artifact("repaired"),
  });
  const run = { ...baselineRun, candidate };
  writeFileSync(join(verifier, "checks.mjs"), testSource + "// altered\n");
  assert.equal(call<CheckReceipt>("verification.run", run).status, "TAMPERED");
  reject("verification.gate", { ...task, candidate }, "needs_approval");
  writeFileSync(join(verifier, "checks.mjs"), testSource);
  const pass = call<CheckReceipt>("verification.run", run);
  assert.equal(pass.status, "PASS", pass.actual);
  call("feedback.close", {
    ...task,
    issueId: issue.id,
    passingReceipt: pass.id,
  });
  const ready = call<Gate & { releaseReady: boolean }>("verification.gate", {
    ...task,
    candidate,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.scoreBps, 10000);
  assert.equal(ready.releaseReady, false);
  reject(
    "release.decide",
    { ...task, candidate, gateDigest: blocked.digest, decision: "approved" },
    "stale_revision",
  );
  const review = call<{ releaseReady: boolean }>("release.decide", {
    ...task,
    candidate,
    gateDigest: ready.digest,
    decision: "approved",
  });
  assert.equal(review.releaseReady, true);
  const draft = call<ArtifactRevision>("docs.propose", {
    ...task,
    candidate,
    ...artifact("docs-draft"),
  });
  const stored = call<{ bytesBase64: string }>("artifact.open", {
    ...scope,
    artifactId: draft.artifactId,
    revision: draft.revision,
  });
  const doc = JSON.parse(Buffer.from(stored.bytesBase64, "base64").toString());
  assert.equal(doc.state, "draft");
  assert.equal(doc.releaseReady, true);
  assert.equal(doc.evidence.length, 3);
  assert.equal(doc.issues.length, 1);
  assert.equal(doc.issues[0].state, "closed");
  assert.equal(doc.issues[0].regression.passingId, pass.id);
  reject(
    "release.decide",
    { ...task, candidate, gateDigest: ready.digest, decision: "approved" },
    "invalid_state",
  );
  reject("run.start", task, "invalid_state");
  let sequence = 0;
  const kinds: string[] = [];
  for (let pageNo = 0; pageNo < 10; pageNo++) {
    const page = call<{
      events: { kind: string; sequence: number }[];
      nextSequence: number;
      hasMore: boolean;
    }>("verification.events", { ...task, afterSequence: sequence, limit: 2 });
    for (const evt of page.events) {
      assert.ok(evt.sequence > sequence);
      kinds.push(evt.kind);
    }
    sequence = page.nextSequence;
    if (!page.hasMore) break;
  }
  assert.deepEqual(kinds, [
    "receipt",
    "issue_open",
    "repair",
    "receipt",
    "receipt",
    "issue_close",
    "release_decision",
  ]);
  assert.equal(readFileSync(join(repo, "README.md"), "utf8"), originalDoc);
  assert.equal(call<CheckReceipt[]>("verification.history", task).length, 3);
  const status = call<{ nativeDispatch: string; ready: boolean }>(
    "runtime.status",
    { projectId: project.id },
  );
  reject(
    "runtime.capabilities",
    {
      projectId: project.id,
      origin: "http://127.0.0.1:1",
      environmentId: "fixture",
    },
    "needs_approval",
  );
  assert.equal(status.nativeDispatch, "unavailable");
  assert.equal(status.ready, false);
  // Simulate an unsettled durable action; no external effect or actual secret.
  const sentinel = "synthetic-do-not-expose";
  const backupPath = join(root, "backup.sqlite");
  let checksum: string;
  {
    using db = openStore(join(state, "store.sqlite"));
    const ts = new Date().toISOString();
    sqliteExternalActions(db).insert({
      projectId: project.id,
      actionId: "uncertain",
      idempotencyKey: "uncertain",
      scope: task,
      contract: { revision: contract.revision, digest: contract.digest },
      actor: "fixture",
      operation: "net.send",
      targetDigest: "a".repeat(64),
      summary: sentinel,
      state: "uncertain",
      retryEpoch: 0,
      retryClaim: null,
      decisionReason: sentinel,
      receipt: null,
      createdAt: ts,
      updatedAt: ts,
    });
    const snapshot = await backupStore(db, backupPath);
    checksum = snapshot.sha256;
  }
  const diagnostics = call<{ unresolved: { actions: number }; ready: boolean }>(
    "runtime.status",
    { projectId: project.id },
  );
  assert.equal(diagnostics.unresolved.actions, 1);
  assert.equal(diagnostics.ready, false);
  assert.ok(!JSON.stringify(diagnostics).includes(sentinel));
  const restoredState = join(root, "restored");
  mkdirSync(restoredState, { mode: 0o700 });
  cpSync(join(state, "objects"), join(restoredState, "objects"), {
    recursive: true,
  });
  chmodSync(join(restoredState, "objects"), 0o700);
  await assert.rejects(
    restoreStore(
      backupPath,
      join(restoredState, "store.sqlite"),
      "b".repeat(64),
    ),
    /checksum/,
  );
  await restoreStore(backupPath, join(restoredState, "store.sqlite"), checksum);
  assert.equal(
    call<CheckReceipt[]>("verification.history", task, restoredState).length,
    3,
  );
  reject(
    "verification.gate",
    { ...task, candidate },
    "invalid_state",
    restoredState,
  );
  reject("verification.run", run, "invalid_state");
  const restoredDoc = call<{ bytesBase64: string }>(
    "artifact.open",
    { ...scope, artifactId: draft.artifactId, revision: draft.revision },
    restoredState,
  );
  assert.deepEqual(
    JSON.parse(Buffer.from(restoredDoc.bytesBase64, "base64").toString()),
    doc,
  );
  assert.equal(
    call<{ unresolved: { actions: number } }>(
      "runtime.status",
      { projectId: project.id },
      restoredState,
    ).unresolved.actions,
    1,
  );
  reject("run.get", { projectId: project.id, runId: "unseen" }, "not_found");
  const events = call<SeshEvent[]>("event.list", {
    projectId: project.id,
    afterSequence: 0,
  });
  assert.equal(events[0]?.id, event.id);
  assert.deepEqual(
    call("event.list", {
      projectId: project.id,
      afterSequence: event.sequence,
    }),
    [],
  );
  reject(
    "candidate.capture",
    { ...task, projectId: "other", ...artifact("other") },
    "not_found",
  );
  writeFileSync(modulePath, "// dirty\n");
  reject("verification.gate", { ...task, candidate }, "stale_revision");
  const staleDraft = call<ArtifactRevision>("docs.propose", {
    ...task,
    candidate,
    ...artifact("blocked-docs"),
  });
  const blockedDoc = call<{ bytesBase64: string }>("artifact.open", {
    ...scope,
    artifactId: staleDraft.artifactId,
    revision: staleDraft.revision,
  });
  const blockedContents = JSON.parse(
    Buffer.from(blockedDoc.bytesBase64, "base64").toString(),
  );
  assert.equal(blockedContents.releaseReady, false);
  assert.equal(blockedContents.gate, null);
  assert.match(blockedContents.blocker, /current clean candidate/);
  call("goal.revise", {
    ...scope,
    goalId: goal.goalId,
    expectedRevision: goal.revision,
    intent: "Updated goal",
  });
  assert.equal(call<CheckReceipt[]>("verification.history", task).length, 3);
  reject("verification.run", run, "stale_revision");
});
