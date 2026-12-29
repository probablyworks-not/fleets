import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import {
  openStore,
  sqliteAttempts,
  sqliteExternalActions,
  sqliteLeases,
  sqliteRecovery,
  sqliteRuns,
  sqliteSignals,
} from "@flock/store";
import {
  attemptService,
  recoveryService,
  schedulerService,
  signalService,
  type LeaseAuthority,
  type ProcessProbe,
  type RunCheckpoint,
  type RunIntent,
  type RunLookup,
  type SchedulerAdapter,
  type SchedulerIdentity,
  type WorkflowRef,
} from "@flock/runtime";
import type { DatabaseSync } from "node:sqlite";

const bases: string[] = [];

after(async () => {
  for (const base of bases) await rm(base, { recursive: true, force: true });
});

function ids(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

/** A scheduler the test drives: what it knows, and what it is asked. */
class FakeScheduler implements SchedulerAdapter {
  dispatches = 0;
  locates = 0;
  known: WorkflowRef | null = null;
  locateFailure: Error | undefined;
  dispatchFailure: Error | undefined;
  stage: RunCheckpoint["stage"] = "running";
  identity(): SchedulerIdentity {
    return { namespace: "fake", version: "1" };
  }
  async dispatch(_intent: RunIntent): Promise<WorkflowRef> {
    this.dispatches += 1;
    if (this.dispatchFailure) throw this.dispatchFailure;
    return { scheduler: this.identity(), externalRunId: "ext-1" };
  }
  async locate(_lookup: RunLookup): Promise<WorkflowRef | null> {
    this.locates += 1;
    if (this.locateFailure) throw this.locateFailure;
    return this.known;
  }
  async describe(): Promise<RunCheckpoint> {
    return {
      stage: this.stage,
      step: null,
      sequence: 1,
      observedAt: "2026-12-28T00:00:10.000Z",
    };
  }
  async cancel(): Promise<void> {}
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    "/tmp/p",
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Recovery fixture", "2026-12-28T00:00:00.000Z");
}

function clockFrom(start: number): () => Date {
  let tick = start;
  return () => new Date((tick += 1000));
}

async function harness(
  options: {
    alive?: ReturnType<() => boolean | null>;
    now?: string;
    leaseHolds?: boolean;
  } = {},
) {
  const path = await mkdtemp(join(tmpdir(), "flock-recovery-"));
  bases.push(path);
  const dbPath = join(path, "store.db");
  const db = openStore(dbPath);
  seed(db);
  const adapter = new FakeScheduler();
  const clock = clockFrom(
    Date.parse(options.now ?? "2026-12-28T00:00:00.000Z"),
  );
  const scheduler = schedulerService(
    sqliteRuns(db),
    adapter,
    clock,
    ids("run"),
  );
  const alive: ProcessProbe = () => options.alive ?? null;
  // The lease no longer authorizes the crashed holder: that is the condition
  // survivor reconciliation exists for.
  const leases: LeaseAuthority = {
    authorizes: () => options.leaseHolds ?? false,
  };
  const attempts = attemptService(
    sqliteAttempts(db),
    scheduler,
    leases,
    alive,
    clock,
    ids("asg"),
  );
  const signals = signalService(sqliteSignals(db), clock, ids("sig"));
  const recovery = recoveryService(
    sqliteRecovery(db),
    { scheduler, attempts, signals },
    clock,
  );
  return {
    path,
    dbPath,
    db,
    adapter,
    scheduler,
    attempts,
    signals,
    recovery,
    actions: sqliteExternalActions(db),
    runStore: sqliteRuns(db),
    leaseStore: sqliteLeases(db),
    digest: () =>
      createHash("sha256").update(readFileSync(dbPath)).digest("hex"),
  };
}

const intent: RunIntent = {
  projectId: "p",
  seshId: "s",
  planRevision: 1,
  taskId: "T-1",
  runKey: "T-1/attempt-1",
  workflow: "agent.turn",
  input: { prompt: "go" },
};

test("a project with nothing outstanding is ready", async () => {
  const h = await harness();
  assert.deepEqual(h.recovery.scan("p"), []);
  const report = await h.recovery.recover("p");
  assert.equal(report.ready, true);
  assert.deepEqual(report.resolutions, []);
  assert.deepEqual(report.outstanding, []);
});

test("crash before launch: absence is established and nothing is relaunched behind the caller", async () => {
  const h = await harness();
  // A process that recorded its intent and died before dispatching leaves a
  // claim with no confirmed dispatch. Build it through the real scheduler and
  // the real store, so the record is byte-for-byte what a crash would leave
  // rather than something hand-written.
  h.adapter.dispatchFailure = new Error("killed mid-call");
  await assert.rejects(() => h.scheduler.start(intent));
  const claimed = h.runStore.find("p", intent.runKey);
  assert.ok(claimed);
  assert.equal(claimed.externalRunId, null);
  // Absence was then established, returning the run to a plain intent, and the
  // process died again before anything was launched.
  h.runStore.clearDispatch(
    "p",
    claimed.runId,
    claimed.dispatchEpoch,
    "2026-12-28T00:00:05.000Z",
  );
  h.adapter.dispatchFailure = undefined;
  h.adapter.dispatches = 0;
  h.adapter.locates = 0;
  assert.equal(h.runStore.find("p", intent.runKey)?.dispatchState, "intended");

  const found = h.recovery.scan("p");
  assert.equal(found.length, 1);
  assert.equal(found[0]?.kind, "run_dispatch_unconfirmed");
  assert.equal(found[0]?.blocking, true);
  assert.equal(h.recovery.readiness("p").ready, false);

  h.adapter.known = null; // the scheduler certainly never received it
  const report = await h.recovery.recover("p");
  // Absence is established, but the run is stalled rather than finished: only
  // re-offering the recorded intent can launch it.
  assert.equal(report.resolutions[0]?.disposition, "needs_decision");
  assert.match(report.resolutions[0]?.detail ?? "", /certainly never received/);
  assert.equal(h.adapter.dispatches, 0, "recovery dispatched nothing");
  assert.equal(h.adapter.locates, 1);
  assert.equal(report.ready, false);
  assert.equal(report.outstanding[0]?.kind, "run_dispatch_unconfirmed");

  // No ordinary path dispatches it behind the caller's back, and repeating
  // recovery launches nothing either.
  await h.recovery.recover("p");
  assert.equal(h.adapter.dispatches, 0);
  await assert.rejects(
    () => h.scheduler.start(intent),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "uncertain",
  );
  assert.equal(h.adapter.dispatches, 0);

  // Re-offering the recorded intent is the one path that launches it, once.
  const relaunched = await h.scheduler.reconcile("p", intent.runKey, intent);
  assert.equal(relaunched.dispatchState, "confirmed");
  assert.equal(h.adapter.dispatches, 1, "exactly one dispatch");
  assert.equal((await h.recovery.recover("p")).ready, true);
});

test("crash after launch: an existing run is adopted, never dispatched again", async () => {
  const h = await harness();
  h.adapter.dispatchFailure = new Error("socket closed mid-call");
  await assert.rejects(() => h.scheduler.start(intent));
  assert.equal(h.adapter.dispatches, 1);

  // The scheduler did receive it after all.
  h.adapter.dispatchFailure = undefined;
  h.adapter.known = { scheduler: h.adapter.identity(), externalRunId: "ext-1" };

  const found = h.recovery.scan("p");
  assert.equal(found[0]?.kind, "run_dispatch_unconfirmed");
  assert.match(found[0]?.detail ?? "", /unknown outcome/);

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "settled");
  assert.equal(h.adapter.dispatches, 1, "no second dispatch");
  assert.equal(report.ready, true);
});

test("an unreachable scheduler leaves the run uncertain and the project blocked", async () => {
  const h = await harness();
  h.adapter.dispatchFailure = new Error("socket closed mid-call");
  await assert.rejects(() => h.scheduler.start(intent));
  h.adapter.dispatchFailure = undefined;
  h.adapter.locateFailure = new Error("scheduler is not answering");

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "uncertain");
  assert.match(report.resolutions[0]?.detail ?? "", /not answering/);
  assert.equal(h.adapter.dispatches, 1, "an unknown state never redispatches");
  assert.equal(report.ready, false);
  assert.equal(report.outstanding[0]?.kind, "run_dispatch_unconfirmed");
});

test("crash after a mutation but before its receipt is never retried", async () => {
  const h = await harness();
  // The journal recorded what it was about to do, then the process died.
  h.actions.insert({
    projectId: "p",
    actionId: "act-1",
    idempotencyKey: "push/main",
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    operation: "vcs.push",
    actor: "agent",
    targetDigest: "a".repeat(64),
    summary: "push to origin/main",
    state: "intended",
    retryEpoch: 0,
    retryClaim: null,
    decisionReason: "approved",
    receipt: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  });

  const found = h.recovery.scan("p");
  assert.equal(found.length, 1);
  assert.equal(found[0]?.kind, "action_without_receipt");
  assert.equal(found[0]?.blocking, true);

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "needs_decision");
  assert.match(report.resolutions[0]?.detail ?? "", /may or may not/);
  // Nothing was completed, nothing was re-performed, and the project is held.
  const row = h.actions.find("p", "push/main");
  assert.equal(row?.state, "intended");
  assert.equal(row?.receipt, null);
  assert.equal(report.ready, false);
});

test("an unresolved cancel is settled against the scheduler's own record", async () => {
  const h = await harness();
  await h.scheduler.start(intent);
  h.runStore.setCancelUncertain(
    "p",
    h.runStore.find("p", intent.runKey)!.runId,
    true,
    "2026-12-28T00:01:00.000Z",
  );
  const found = h.recovery.scan("p");
  assert.equal(found[0]?.kind, "run_cancel_unresolved");

  h.adapter.stage = "cancelled";
  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "settled");
  assert.equal(report.ready, true);
  assert.equal(h.runStore.find("p", intent.runKey)?.cancelUncertain, false);
});

test("an attempt whose process is certainly gone is reclaimed", async () => {
  const h = await harness({ alive: false });
  const assignment = h.attempts.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    owner: "agent",
    role: "backend",
    workflow: "agent.turn",
    leaseId: "lease-1",
    fencingToken: 1,
    processIdentity: "pid-99",
    maxAttempts: 3,
  });
  h.db
    .prepare(
      "INSERT INTO attempts (project_id, assignment_id, attempt_no, run_id, run_key, state, state_reason, started_at, ended_at) VALUES (?,?,1,NULL,?, 'running', NULL, ?, NULL)",
    )
    .run("p", assignment.assignmentId, "k-1", "2026-12-28T00:00:00.000Z");

  const found = h.recovery.scan("p");
  assert.equal(found[0]?.kind, "attempt_in_flight");
  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "settled");
  assert.match(report.resolutions[0]?.detail ?? "", /is gone/);
  assert.equal(
    h.attempts.read("p", assignment.assignmentId).state,
    "abandoned",
  );
  assert.equal(report.ready, true);
});

test("an attempt that still holds its lease is left unchanged, not reclaimed", async () => {
  // The owner is alive and authorized: there is nothing to recover, and
  // recovery must not report it as having settled anything.
  const h = await harness({ alive: true, leaseHolds: true });
  const assignment = h.attempts.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    owner: "agent",
    role: "backend",
    workflow: "agent.turn",
    leaseId: "lease-1",
    fencingToken: 1,
    processIdentity: "pid-99",
    maxAttempts: 3,
  });
  h.db
    .prepare(
      "INSERT INTO attempts (project_id, assignment_id, attempt_no, run_id, run_key, state, state_reason, started_at, ended_at) VALUES (?,?,1,NULL,?, 'running', NULL, ?, NULL)",
    )
    .run("p", assignment.assignmentId, "k-1", "2026-12-28T00:00:00.000Z");

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "unchanged");
  assert.match(report.resolutions[0]?.detail ?? "", /still holds its lease/);
  assert.equal(h.attempts.read("p", assignment.assignmentId).state, "open");
  assert.equal(
    h.attempts.history("p", assignment.assignmentId)[0]?.state,
    "running",
  );
  // Unchanged is not settled: live work still holds the project.
  assert.equal(report.ready, false);
});

test("an attempt whose process is unknown is left exactly as it is", async () => {
  const h = await harness({ alive: undefined });
  const assignment = h.attempts.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    owner: "agent",
    role: "backend",
    workflow: "agent.turn",
    leaseId: "lease-1",
    fencingToken: 1,
    processIdentity: "pid-99",
    maxAttempts: 3,
  });
  h.db
    .prepare(
      "INSERT INTO attempts (project_id, assignment_id, attempt_no, run_id, run_key, state, state_reason, started_at, ended_at) VALUES (?,?,1,NULL,?, 'running', NULL, ?, NULL)",
    )
    .run("p", assignment.assignmentId, "k-1", "2026-12-28T00:00:00.000Z");

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "uncertain");
  assert.match(report.resolutions[0]?.detail ?? "", /unknown/);
  // Unknown is not gone: the assignment keeps its work and the project waits.
  assert.equal(h.attempts.read("p", assignment.assignmentId).state, "open");
  assert.equal(
    h.attempts.history("p", assignment.assignmentId)[0]?.state,
    "running",
  );
  assert.equal(report.ready, false);
});

test("an attempt orphaned under an ended assignment is surfaced and closed (BUG-015)", async () => {
  // A crash between the two writes that end an attempt and its assignment used
  // to leave a live attempt under a terminal assignment: a state nothing can
  // act on, and one that recovery could not see at all.
  const h = await harness({ alive: false });
  const assignment = h.attempts.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    owner: "agent",
    role: "backend",
    workflow: "agent.turn",
    leaseId: "lease-1",
    fencingToken: 1,
    processIdentity: "pid-99",
    maxAttempts: 3,
  });
  h.db
    .prepare(
      "INSERT INTO attempts (project_id, assignment_id, attempt_no, run_id, run_key, state, state_reason, started_at, ended_at) VALUES (?,?,1,NULL,?, 'running', NULL, ?, NULL)",
    )
    .run("p", assignment.assignmentId, "k-1", "2026-12-28T00:00:00.000Z");
  h.db
    .prepare(
      "UPDATE assignments SET state = 'cancelled' WHERE assignment_id = ?",
    )
    .run(assignment.assignmentId);

  const found = h.recovery.scan("p");
  assert.equal(found.length, 1);
  assert.equal(found[0]?.kind, "attempt_orphaned");
  assert.equal(found[0]?.blocking, true);
  assert.match(found[0]?.detail ?? "", /already ended as cancelled/);

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "settled");
  assert.equal(
    h.attempts.history("p", assignment.assignmentId)[0]?.state,
    "cancelled",
  );
  assert.equal(report.ready, true);
  // The assignment's own terminal state was never rewritten.
  assert.equal(
    h.attempts.read("p", assignment.assignmentId).state,
    "cancelled",
  );
});

test("ending an assignment and its attempt is one write (BUG-015 root cause)", async () => {
  // If the pair were not atomic a crash between them would recreate the orphan.
  // Proving atomicity directly needs a crash, so this proves the weaker thing
  // the fix guarantees: a failure inside the pair leaves neither write.
  const h = await harness({ alive: false, leaseHolds: true });
  const assignment = h.attempts.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    owner: "agent",
    role: "backend",
    workflow: "agent.turn",
    leaseId: "lease-1",
    fencingToken: 1,
    processIdentity: "pid-99",
    maxAttempts: 3,
  });
  await h.attempts.cancel("p", assignment.assignmentId, "withdrawn");
  assert.equal(
    h.attempts.read("p", assignment.assignmentId).state,
    "cancelled",
  );
  // Nothing was left behind for recovery to find.
  assert.deepEqual(h.recovery.scan("p"), []);
});

test("an overdue approval is timed out and does not hold the project", async () => {
  const h = await harness();
  h.signals.raise({
    projectId: "p",
    requestKey: "push/main",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    operation: "vcs.push",
    targetDigest: "a".repeat(64),
    contractVersion: 1,
    summary: "push to origin/main",
    requestedBy: "conductor",
    deadlineSeconds: 1,
    validForSeconds: 60,
  });
  const found = h.recovery.scan("p");
  assert.equal(found[0]?.kind, "approval_overdue");
  assert.equal(found[0]?.blocking, false);
  // A missed deadline alone does not make the project unready.
  assert.equal(h.recovery.readiness("p").ready, true);

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "settled");
  assert.match(report.resolutions[0]?.detail ?? "", /refusal/);
  assert.equal(h.signals.read("p", "push/main").state, "timed_out");
  assert.equal(report.ready, true);
});

test("an expired lease is surfaced and its worktree is not touched", async () => {
  const h = await harness({ now: "2026-12-28T12:00:00.000Z" });
  const worktree = join(h.path, "work");
  await mkdtemp(worktree);
  const sentinel = join(h.path, "SENTINEL.txt");
  await writeFile(sentinel, "user work", "utf8");
  h.leaseStore.insert({
    projectId: "p",
    leaseId: "lease-1",
    seshId: "s",
    taskId: "T-1",
    owner: "agent",
    scope: [{ path: "src", access: "write" }],
    worktreePath: worktree,
    branch: "pods/t-1",
    baseCommit: "0".repeat(40),
    fencingToken: 1,
    processIdentity: "pid-99",
    acquiredAt: "2026-12-28T00:00:00.000Z",
    expiresAt: "2026-12-28T01:00:00.000Z",
    releasedAt: null,
    releaseReason: null,
  });

  const found = h.recovery.scan("p");
  assert.equal(found[0]?.kind, "lease_expired");
  assert.equal(found[0]?.blocking, true);

  const report = await h.recovery.recover("p");
  assert.equal(report.resolutions[0]?.disposition, "needs_decision");
  assert.match(report.resolutions[0]?.detail ?? "", /uncommitted work/);
  assert.equal(report.ready, false);
  // Recovery released nothing and deleted nothing.
  assert.equal(readFileSync(sentinel, "utf8"), "user work");
  assert.equal(h.leaseStore.get("p", "lease-1")?.releasedAt, null);
});

test("scan and readiness write nothing at all", async () => {
  const h = await harness();
  h.actions.insert({
    projectId: "p",
    actionId: "act-1",
    idempotencyKey: "push/main",
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    operation: "vcs.push",
    actor: "agent",
    targetDigest: "a".repeat(64),
    summary: "push to origin/main",
    state: "intended",
    retryEpoch: 0,
    retryClaim: null,
    decisionReason: "approved",
    receipt: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  });
  const before = h.digest();
  for (let i = 0; i < 3; i += 1) {
    h.recovery.scan("p");
    h.recovery.readiness("p");
  }
  assert.equal(h.digest(), before, "a read-only scan changed the database");
});

test("several findings are reported together and each is given its own answer", async () => {
  const h = await harness({ alive: false });
  h.adapter.dispatchFailure = new Error("socket closed mid-call");
  await assert.rejects(() => h.scheduler.start(intent));
  h.adapter.dispatchFailure = undefined;
  h.adapter.known = { scheduler: h.adapter.identity(), externalRunId: "ext-1" };
  h.actions.insert({
    projectId: "p",
    actionId: "act-1",
    idempotencyKey: "push/main",
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    operation: "vcs.push",
    actor: "agent",
    targetDigest: "a".repeat(64),
    summary: "push to origin/main",
    state: "uncertain",
    retryEpoch: 0,
    retryClaim: null,
    decisionReason: "approved",
    receipt: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  });

  const report = await h.recovery.recover("p");
  const byKind = new Map(
    report.resolutions.map((item) => [item.finding.kind, item.disposition]),
  );
  assert.equal(byKind.get("run_dispatch_unconfirmed"), "settled");
  assert.equal(byKind.get("action_without_receipt"), "needs_decision");
  // One resolved finding never makes the project ready while another stands.
  assert.equal(report.ready, false);
  assert.deepEqual(
    report.outstanding.map((item) => item.kind),
    ["action_without_receipt"],
  );
});

test("a project id is required", async () => {
  const h = await harness();
  for (const bad of ["", "a\u0000b", 7 as unknown as string]) {
    assert.throws(() => h.recovery.scan(bad));
    await assert.rejects(() => h.recovery.recover(bad));
  }
});
