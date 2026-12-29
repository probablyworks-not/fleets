import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  acceptanceService,
  assessEvidence,
  evidenceDigest,
  evidenceJson,
  planService,
  seshService,
  verificationService,
  type ArtifactRef,
  type ProofBinding,
  type Criterion,
  type CheckReceipt,
} from "@flock/domain";
import {
  assertWriterScope,
  captureCandidateIdentity,
  classifyTap,
  executableDigest,
  inspectRepository,
  integrateSerial,
  protectedFile,
  runFrozenCheck,
  type FrozenCheck,
} from "@flock/integrations";
import {
  openStore,
  sqliteAcceptance,
  sqliteArtifacts,
  sqlitePlans,
  sqliteSeshes,
  sqliteVerification,
  backupStore,
  restoreStore,
} from "@flock/store";

const clock = () => new Date();
const fixtureSource = readFileSync(
  resolve("spike/fixtures/foundation/target/src/investors.ts"),
  "utf8",
);
const testSource = readFileSync(
  resolve("spike/fixtures/foundation/protected/investors.test.ts"),
  "utf8",
).replace(
  "import { collectInvestors } from '../target/src/investors.ts';",
  "const { collectInvestors } = await import(process.env.FLOCK_CANDIDATE_ROOT + '/investors.ts');",
);
const expectedTests = [
  "FIX-01 trims, discards blanks and deduplicates in first-seen order",
  "FIX-02 preserves numeric-prefix investor names",
  "FIX-03 returns an empty list for absent investors",
];

test("B3 milestone: baseline failure, immutable receipt, bounded owner repair, serial integration, stale proof, explicit release and reopen", async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "flock-b3-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "candidate"),
    verifierRoot = join(base, "verifier"),
    objects = join(base, "objects");
  for (const path of [root, verifierRoot, objects])
    mkdirSync(path, { mode: 0o700 });
  const git = (args: string[]) => {
    const p = spawnSync("/usr/bin/git", args, {
      cwd: root,
      env: {
        PATH: "/usr/bin:/bin",
        LC_ALL: "C",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      },
      encoding: "utf8",
    });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  };
  git(["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(join(root, "investors.ts"), fixtureSource);
  git(["add", "investors.ts"]);
  git(["commit", "--quiet", "-m", "baseline"]);
  const inspect = (projectId: string, path: string) =>
    captureCandidateIdentity(projectId, path, inspectRepository);
  const baseline = inspect("p", root);
  writeFileSync(join(verifierRoot, "check.test.ts"), testSource);
  const executable = realpathSync(process.execPath);
  const check: FrozenCheck = {
    version: 1,
    executionMode: "trusted_fixture",
    verifierRoot,
    entry: "check.test.ts",
    files: [protectedFile(verifierRoot, "check.test.ts")],
    executable,
    executableDigest: executableDigest(executable),
    timeoutMs: 5000,
    expectedTests,
    baseline: {
      candidateDigest: evidenceDigest(baseline),
      failures: [expectedTests[1]!],
    },
  };
  assertWriterScope(root, ["investors.ts"], check);
  assert.throws(() =>
    assertWriterScope(root, ["../verifier/check.test.ts"], check),
  );
  const dbPath = join(base, "store.db");
  const db = openStore(dbPath);
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.prepare("INSERT INTO projects(id,canonical_root) VALUES (?,?)").run(
    "p",
    root,
  );
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const sesh = seshes.register("p", "B3 fixture");
  const goal = seshes.addGoal("p", sesh.id, {
    intent: "Preserve numeric investors",
  });
  const plan = planService(sqlitePlans(db), clock).propose("p", sesh.id, 0, {
    scope: [],
    tasks: [
      {
        id: "T",
        role: "backend",
        goalId: goal.goalId,
        goalRevision: 1,
        expectedResult: "Preserve investor names",
        risk: "low",
        scope: [],
        dependsOn: [],
      },
    ],
  });
  const scope = {
    projectId: "p",
    seshId: sesh.id,
    planRevision: plan.revision,
    taskId: "T",
  };
  const artifacts = sqliteArtifacts(db, objects, clock, inspectRepository);
  const put = (id: string, value: unknown): ArtifactRef => {
    const { artifactId, revision, digest } = artifacts.put(
      scope,
      {
        artifactId: id,
        expectedRevision: 0,
        kind: "fixture",
        author: "reviewer",
      },
      Buffer.from(evidenceJson(value)),
    );
    return { artifactId, revision, digest };
  };
  const definition = put("check", check);
  const criteria: Criterion[] = [
    {
      id: "investors",
      expected: "All named fixture checks pass",
      required: true,
      weightBps: 10000,
      check: { id: "investors", version: 1, definition },
    },
  ];
  const acceptance = acceptanceService(
    sqliteAcceptance(db),
    (actor, _, op) =>
      op === "propose" ? actor === "writer" : actor === "reviewer",
    clock,
  );
  const contract = acceptance.propose(scope, "writer", 0, criteria);
  const contractRef = { revision: contract.revision, digest: contract.digest };
  acceptance.decide(scope, contractRef, "reviewer", "approved");
  const matches = (binding: ProofBinding) =>
    acceptance.matchesProof(
      binding.scope,
      binding.contract,
      binding.candidate,
      binding,
    );
  const records = sqliteAcceptance(db);
  const matchesGoal = (
    s: ProofBinding["scope"],
    id: string,
    revision: number,
  ) => {
    const current = records.latestPlan(s.seshId);
    return (
      records.sesh(s)?.projectId === s.projectId &&
      current?.revision === s.planRevision &&
      current.contract.tasks.some(
        (task) =>
          task.id === s.taskId &&
          task.goalId === id &&
          task.goalRevision === revision,
      ) &&
      records.latestGoal(s.seshId, id)?.revision === revision
    );
  };
  const service = verificationService(
    sqliteVerification(db),
    randomUUID,
    clock,
    (actor, _, op) =>
      op === "release" ? actor === "owner" : actor === "reviewer",
    matches,
    matchesGoal,
  );
  const bind = (candidate: ArtifactRef): ProofBinding => ({
    scope,
    contract: contractRef,
    candidate,
    criterionId: "investors",
    check: criteria[0]!.check,
  });
  const execute = (candidate: typeof baseline, binding: ProofBinding) =>
    runFrozenCheck({
      check,
      binding,
      candidate,
      verifier: "reviewer",
      inspect,
      authorize: matches,
    });
  const firstRef = put("baseline", baseline),
    firstBinding = bind(firstRef);
  const failure = execute(baseline, firstBinding);
  assert.equal(failure.status, "BASELINE_FAIL", failure.actual);
  assert.deepEqual(failure.failed, [expectedTests[1]]);
  service.recordReceipt(failure);
  assert.throws(
    () =>
      service.recordReceipt({
        ...failure,
        id: randomUUID(),
        status: "PASS",
        exitCode: 0,
      }),
    /provenance/,
  );
  assert.throws(() => service.recordReceipt(failure), /UNIQUE/);
  assert.throws(
    () => db.exec("UPDATE verification_events SET payload='{}'"),
    /immutable/,
  );
  const gate = () =>
    service.assess(contract, firstRef, evidenceDigest(baseline), () => true);
  assert.equal(gate().ready, false);
  assert.equal(gate().scoreBps, 0);
  const issue = service.openIssue(
    {
      scope,
      goalId: goal.goalId,
      goalRevision: 1,
      owner: "writer",
      expected: "numeric names preserved",
      actual: "numeric names dropped",
      reproduction: "FIX-02",
      failureReceipt: failure.id,
    },
    "reviewer",
  );
  assert.equal(
    service.openIssue(
      {
        scope,
        goalId: goal.goalId,
        goalRevision: 1,
        owner: "writer",
        expected: "numeric names preserved",
        actual: "numeric names dropped",
        reproduction: "FIX-02",
        failureReceipt: failure.id,
      },
      "reviewer",
    ).id,
    issue.id,
  );
  assert.equal(
    service.requestRepair(scope, failure.id, "writer", "reviewer").attempt,
    1,
  );
  assert.equal(
    service.requestRepair(scope, failure.id, "writer", "reviewer").attempt,
    1,
  );
  writeFileSync(
    join(root, "investors.ts"),
    fixtureSource + "\n// failed repair one\n",
  );
  const failedCandidate2 = inspect("p", root);
  const secondFailure = execute(
    failedCandidate2,
    bind(put("failed-repair-1", failedCandidate2)),
  );
  service.recordReceipt(secondFailure);
  assert.equal(
    service.requestRepair(scope, secondFailure.id, "writer", "reviewer")
      .attempt,
    2,
  );
  writeFileSync(
    join(root, "investors.ts"),
    fixtureSource + "\n// failed repair two\n",
  );
  const failedCandidate3 = inspect("p", root);
  const thirdFailure = execute(
    failedCandidate3,
    bind(put("failed-repair-2", failedCandidate3)),
  );
  service.recordReceipt(thirdFailure);
  assert.equal(
    service.requestRepair(scope, thirdFailure.id, "writer", "reviewer").status,
    "escalate",
  );
  assert.throws(() =>
    service.closeIssue(scope, issue.id, failure.id, "reviewer"),
  );
  // Commit the writer's repair on a branch; integrate only the approved fast-forward.
  writeFileSync(join(root, "investors.ts"), fixtureSource);
  git(["switch", "-c", "writer"]);
  writeFileSync(
    join(root, "investors.ts"),
    fixtureSource.replace(" && !/^\\d/.test(name)", ""),
  );
  git(["add", "investors.ts"]);
  git(["commit", "--quiet", "-m", "repair fixture"]);
  const repairedHead = git(["rev-parse", "HEAD"]);
  git(["switch", "main"]);
  const integration = {
    projectId: "p",
    canonicalRoot: root,
    repositoryIdentity: baseline.repositoryIdentity,
    baseHead: baseline.head,
    commits: [repairedHead],
  };
  assert.throws(() =>
    integrateSerial(integration, inspectRepository, () => false),
  );
  const merged = integrateSerial(
    integration,
    inspectRepository,
    (digest) => digest === evidenceDigest(integration),
  );
  assert.equal(merged.head, repairedHead);
  const finalRef = put("repaired", merged),
    finalBinding = bind(finalRef);
  assert.equal(execute(baseline, firstBinding).status, "STALE");
  assert.equal(
    service.assess(contract, finalRef, evidenceDigest(merged), () => true)
      .ready,
    false,
  );
  writeFileSync(
    join(verifierRoot, "check.test.ts"),
    testSource + "\n// tampered\n",
  );
  assert.equal(execute(merged, finalBinding).status, "TAMPERED");
  writeFileSync(join(verifierRoot, "check.test.ts"), testSource);
  const pass = execute(merged, finalBinding);
  assert.equal(pass.status, "PASS", pass.actual);
  service.recordReceipt(pass);
  service.closeIssue(scope, issue.id, pass.id, "reviewer");
  const finalGate = () =>
    service.assess(contract, finalRef, evidenceDigest(merged), () => true);
  const ready = finalGate();
  assert.equal(ready.scoreBps, 10000);
  assert.equal(ready.ready, true);
  assert.equal(service.releaseReady(scope, ready), false);
  assert.throws(() =>
    service.decideRelease(scope, ready, "writer", "approved", finalGate),
  );
  service.decideRelease(scope, ready, "owner", "approved", finalGate);
  assert.equal(service.releaseReady(scope, ready), true);
  assert.equal(service.releaseReady(scope, gate()), false);
  const newer = execute(merged, finalBinding);
  service.recordReceipt(newer);
  assert.equal(service.releaseReady(scope, finalGate()), false);
  const snapshot = await backupStore(db, join(base, "backup.db"));
  await restoreStore(
    join(base, "backup.db"),
    join(base, "restored.db"),
    snapshot.sha256,
  );
  using restored = openStore(join(base, "restored.db"));
  const recovered = verificationService(
    sqliteVerification(restored),
    randomUUID,
    clock,
    () => true,
    () => true,
    () => true,
  );
  assert.equal(recovered.receipts(scope).length, 5);
  assert.equal(recovered.receipts(scope).at(-1)?.id, newer.id);
});

test("TAP partial, skipped, timeout-like and setup output cannot pass", () => {
  const valid =
    "TAP version 13\nok 1 - a\n1..1\n# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n";
  assert.equal(classifyTap(valid, 0, ["a"]).status, "PASS");
  assert.equal(classifyTap(valid, 0, ["a", "b"]).status, "SETUP_ERROR");
  assert.equal(
    classifyTap(valid.replace("ok 1 - a", "ok 1 - a # SKIP"), 0, ["a"]).status,
    "SKIPPED",
  );
  assert.equal(classifyTap("", 0, ["a"]).status, "SETUP_ERROR");
  assert.equal(classifyTap(valid, null, ["a"]).status, "SETUP_ERROR");
});

test("high coverage cannot override a missing mandatory criterion; no rubric is unmeasured", () => {
  const scope = { projectId: "p", seshId: "s", planRevision: 1, taskId: "t" };
  const candidate = { artifactId: "c", revision: 1, digest: "a".repeat(64) };
  const definition = {
    artifactId: "check",
    revision: 1,
    digest: "b".repeat(64),
  };
  const criteria: Criterion[] = [
    {
      id: "mandatory",
      expected: "critical",
      required: true,
      weightBps: 100,
      check: { id: "critical", version: 1, definition },
    },
    {
      id: "optional",
      expected: "optional",
      required: false,
      weightBps: 9900,
      check: { id: "optional", version: 1, definition },
    },
  ];
  const contract = {
    ...scope,
    revision: 1,
    digest: "c".repeat(64),
    criteria,
    author: "writer",
    createdAt: clock().toISOString(),
  };
  const r: CheckReceipt = {
    id: "r",
    binding: {
      scope,
      contract: { revision: 1, digest: contract.digest },
      candidate,
      criterionId: "optional",
      check: criteria[1]!.check,
    },
    candidateDigest: candidate.digest,
    checkDigest: definition.digest,
    verifier: "reviewer",
    startedAt: clock().toISOString(),
    endedAt: clock().toISOString(),
    status: "PASS",
    expected: ["a"],
    passed: ["a"],
    failed: [],
    exitCode: 0,
    outputDigest: "d".repeat(64),
    actual: "pass",
  };
  const gate = assessEvidence(
    contract,
    candidate,
    candidate.digest,
    [r],
    () => true,
  );
  assert.equal(gate.scoreBps, 9900);
  assert.equal(gate.ready, false);
  assert.equal(
    assessEvidence(null, candidate, candidate.digest, [], () => false).scoreBps,
    null,
  );
});

test("real runner distinguishes timeout, skipped test, malformed setup and protected alias", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "flock-b3-fault-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "candidate"),
    verifierRoot = join(base, "verifier");
  mkdirSync(root);
  mkdirSync(verifierRoot);
  const candidate = {
    projectId: "p",
    canonicalRoot: root,
    repositoryIdentity: "fixture",
    head: "a".repeat(40),
    treeDigest: "b".repeat(64),
    dirty: false,
  };
  const executable = realpathSync(process.execPath);
  const run = (source: string, timeoutMs: number) => {
    writeFileSync(join(verifierRoot, "check.mjs"), source);
    const check: FrozenCheck = {
      version: 1,
      executionMode: "trusted_fixture",
      verifierRoot,
      entry: "check.mjs",
      files: [protectedFile(verifierRoot, "check.mjs")],
      executable,
      executableDigest: executableDigest(executable),
      timeoutMs,
      expectedTests: ["named"],
    };
    const binding: ProofBinding = {
      scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "t" },
      contract: { revision: 1, digest: "e".repeat(64) },
      candidate: {
        artifactId: "candidate",
        revision: 1,
        digest: evidenceDigest(candidate),
      },
      criterionId: "check",
      check: {
        id: "check",
        version: 1,
        definition: {
          artifactId: "check",
          revision: 1,
          digest: evidenceDigest(check),
        },
      },
    };
    return runFrozenCheck({
      check,
      binding,
      candidate,
      verifier: "reviewer",
      inspect: () => candidate,
      authorize: () => true,
    });
  };
  assert.equal(
    run(
      "import {test} from 'node:test'; test('named',()=>new Promise(r=>setTimeout(r,10000)));",
      100,
    ).status,
    "TIMEOUT",
  );
  assert.equal(
    run(
      "import {test} from 'node:test'; test('named',{skip:true},()=>{});",
      5000,
    ).status,
    "SKIPPED",
  );
  assert.equal(run("this is not valid javascript", 5000).status, "SETUP_ERROR");
  symlinkSync(join(verifierRoot, "check.mjs"), join(verifierRoot, "alias.mjs"));
  assert.throws(() => protectedFile(verifierRoot, "alias.mjs"), /aliases/);
});
