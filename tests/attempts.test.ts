import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import {
  openStore,
  sqliteAttempts,
  sqliteLeases,
  sqliteRuns,
} from "@flock/store";
import { workspaceService } from "@flock/integrations";
import {
  attemptService,
  AttemptError,
  schedulerService,
  type LeaseAuthority,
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

async function base(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "flock-attempt-"));
  bases.push(path);
  return path;
}

function clockFrom(start: number): () => Date {
  let tick = start;
  return () => new Date((tick += 1000));
}

function ids(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    "/tmp/p",
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Attempts fixture", "2026-12-28T00:00:00.000Z");
}

class FakeScheduler implements SchedulerAdapter {
  calls: string[] = [];
  next = 0;
  dispatchFailure: Error | undefined;
  identity(): SchedulerIdentity {
    return { namespace: "fake", version: "1" };
  }
  async dispatch(_intent: RunIntent): Promise<WorkflowRef> {
    this.calls.push("dispatch");
    if (this.dispatchFailure) throw this.dispatchFailure;
    return {
      scheduler: this.identity(),
      externalRunId: `ext-${++this.next}`,
    };
  }
  async locate(_lookup: RunLookup): Promise<WorkflowRef | null> {
    this.calls.push("locate");
    return null;
  }
  async describe(): Promise<RunCheckpoint> {
    return {
      stage: "running",
      step: null,
      sequence: 1,
      observedAt: "2026-12-28T00:00:05.000Z",
    };
  }
  async cancel(): Promise<void> {
    this.calls.push("cancel");
  }
}

/** A lease authority whose answer the test controls. */
class Leases implements LeaseAuthority {
  granted = true;
  authorizes(
    _projectId: string,
    _leaseId: string,
    fencingToken: number,
    processIdentity: string,
  ): boolean {
    return (
      this.granted && fencingToken === 7 && processIdentity === "pid-1:start"
    );
  }
}

async function harness(maxAttempts = 2) {
  const db = openStore(join(await base(), "store.db"));
  seed(db);
  const fake = new FakeScheduler();
  const scheduler = schedulerService(
    sqliteRuns(db),
    fake,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("run"),
  );
  const leases = new Leases();
  let alive: boolean | null = true;
  const service = attemptService(
    sqliteAttempts(db),
    scheduler,
    leases,
    () => alive,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("assign"),
  );
  const assignment = service.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "task-a",
    owner: "writer",
    role: "backend",
    workflow: "foundation",
    leaseId: "lease-1",
    fencingToken: 7,
    processIdentity: "pid-1:start",
    maxAttempts,
  });
  return {
    db,
    fake,
    scheduler,
    leases,
    service,
    assignment,
    setAlive(value: boolean | null) {
      alive = value;
    },
  };
}

const input = { candidate: "fixture" };

test("one task has one open owner and attempts map to scheduler runs", async () => {
  const h = await harness();
  const attempt = await h.service.start("p", h.assignment.assignmentId, input);
  assert.equal(attempt.attemptNo, 1);
  assert.equal(attempt.state, "running");
  assert.equal(attempt.runKey, `${h.assignment.assignmentId}/attempt-1`);
  assert.ok(attempt.runId);
  assert.equal(h.scheduler.read("p", attempt.runId).runKey, attempt.runKey);

  // A second owner cannot take the task while this assignment is open.
  assert.throws(
    () =>
      h.service.assign({
        projectId: "p",
        seshId: "s",
        planRevision: 1,
        taskId: "task-a",
        owner: "other",
        role: "backend",
        workflow: "foundation",
        leaseId: "lease-2",
        fencingToken: 8,
        processIdentity: "pid-2:start",
        maxAttempts: 2,
      }),
    (error: AttemptError) => error.code === "conflict",
  );
});

test("a repeated start never dispatches a duplicate", async () => {
  const h = await harness();
  const first = await h.service.start("p", h.assignment.assignmentId, input);
  const second = await h.service.start("p", h.assignment.assignmentId, input);
  const third = await h.service.start("p", h.assignment.assignmentId, input);

  assert.equal(second.attemptNo, first.attemptNo);
  assert.equal(third.runId, first.runId);
  assert.equal(h.fake.calls.filter((call) => call === "dispatch").length, 1);
  assert.equal(h.service.history("p", h.assignment.assignmentId).length, 1);
});

test("retries are bounded and the cap closes the assignment", async () => {
  const h = await harness(2);
  const first = await h.service.start("p", h.assignment.assignmentId, input);
  h.service.settle(
    "p",
    h.assignment.assignmentId,
    first.attemptNo,
    "failed",
    "check failed",
  );
  assert.equal(h.service.read("p", h.assignment.assignmentId).state, "open");

  const second = await h.service.start("p", h.assignment.assignmentId, input);
  assert.equal(second.attemptNo, 2);
  h.service.settle(
    "p",
    h.assignment.assignmentId,
    second.attemptNo,
    "failed",
    "check failed again",
  );

  // The cap is reached, so the assignment closes and a human decides next.
  const closed = h.service.read("p", h.assignment.assignmentId);
  assert.equal(closed.state, "failed");
  assert.match(closed.stateReason ?? "", /cap of 2/);
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "terminal",
  );
  assert.equal(h.fake.calls.filter((call) => call === "dispatch").length, 2);
});

test("the cap is enforced even when the assignment stays open", async () => {
  const h = await harness(1);
  const first = await h.service.start("p", h.assignment.assignmentId, input);
  // Cancelling the attempt alone leaves the assignment open, but the cap still
  // bounds how many times work may be launched.
  h.service.settle(
    "p",
    h.assignment.assignmentId,
    first.attemptNo,
    "cancelled",
    "operator stopped it",
  );
  assert.equal(h.service.read("p", h.assignment.assignmentId).state, "open");
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "retry_exhausted",
  );
  assert.equal(h.fake.calls.filter((call) => call === "dispatch").length, 1);
});

test("a terminal assignment cannot relaunch after cancellation", async () => {
  const h = await harness();
  const attempt = await h.service.start("p", h.assignment.assignmentId, input);
  const cancelled = await h.service.cancel(
    "p",
    h.assignment.assignmentId,
    "operator stopped the task",
  );
  assert.equal(cancelled.state, "cancelled");
  assert.equal(h.fake.calls.filter((call) => call === "cancel").length, 1);
  assert.equal(
    h.service.history("p", h.assignment.assignmentId)[0]?.state,
    "cancelled",
  );
  assert.equal(
    h.scheduler.read("p", attempt.runId!).checkpoint.stage,
    "cancelled",
  );

  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "terminal",
  );
  // Cancelling again is idempotent and does not reach the scheduler twice.
  const again = await h.service.cancel("p", h.assignment.assignmentId, "again");
  assert.equal(again.state, "cancelled");
  assert.equal(h.fake.calls.filter((call) => call === "cancel").length, 1);

  // A settled attempt is never rewritten.
  assert.throws(
    () =>
      h.service.settle(
        "p",
        h.assignment.assignmentId,
        attempt.attemptNo,
        "succeeded",
        "late success",
      ),
    (error: AttemptError) => error.code === "terminal",
  );
});

test("cancelling an in-flight start waits for its run ID before stopping it (BUG-020)", async () => {
  const h = await harness();
  let dispatchEntered!: () => void;
  let finishDispatch!: (ref: WorkflowRef) => void;
  const entered = new Promise<void>((resolve) => {
    dispatchEntered = resolve;
  });
  const pending = new Promise<WorkflowRef>((resolve) => {
    finishDispatch = resolve;
  });
  h.fake.dispatch = async () => {
    h.fake.calls.push("dispatch");
    dispatchEntered();
    return pending;
  };

  const starting = h.service.start("p", h.assignment.assignmentId, input);
  await entered;
  await assert.rejects(
    () =>
      h.service.cancel("p", h.assignment.assignmentId, "operator stopped it"),
    (error: AttemptError) => error.code === "uncertain",
  );
  assert.equal(h.service.read("p", h.assignment.assignmentId).state, "open");
  assert.equal(
    h.service.read("p", h.assignment.assignmentId).cancelRequested,
    true,
  );
  assert.equal(h.fake.calls.filter((call) => call === "cancel").length, 0);

  finishDispatch({
    scheduler: h.fake.identity(),
    externalRunId: "late-dispatch-run",
  });
  const attempt = await starting;
  assert.equal(attempt.state, "cancelled");
  assert.ok(attempt.runId);
  assert.equal(
    h.service.read("p", h.assignment.assignmentId).state,
    "cancelled",
  );
  assert.equal(h.fake.calls.filter((call) => call === "cancel").length, 1);
});

test("work stops when the lease no longer authorizes the holder", async () => {
  const h = await harness();
  h.leases.granted = false;
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "lease_lost",
  );
  assert.equal(h.fake.calls.length, 0);
});

test("an uncertain dispatch leaves the attempt unresolved and blocks retry", async () => {
  const h = await harness();
  h.fake.dispatchFailure = new Error("socket hung up");
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "uncertain",
  );
  const [attempt] = h.service.history("p", h.assignment.assignmentId);
  assert.equal(attempt?.state, "uncertain");
  assert.equal(attempt?.runId, null);

  // No blind relaunch while the first outcome is unknown.
  h.fake.dispatchFailure = undefined;
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "uncertain",
  );
  assert.equal(h.fake.calls.filter((call) => call === "dispatch").length, 1);
});

test("a surviving process keeps its assignment when the lease lapses", async () => {
  const h = await harness();
  await h.service.start("p", h.assignment.assignmentId, input);
  h.leases.granted = false;

  // Still running: the work is not reclaimed.
  h.setAlive(true);
  assert.throws(
    () => h.service.reconcileSurvivor("p", h.assignment.assignmentId),
    (error: AttemptError) => error.code === "uncertain",
  );
  assert.equal(h.service.read("p", h.assignment.assignmentId).state, "open");

  // Unknown is not gone either; an expired lease alone proves nothing.
  h.setAlive(null);
  assert.throws(
    () => h.service.reconcileSurvivor("p", h.assignment.assignmentId),
    (error: AttemptError) => error.code === "uncertain",
  );
  assert.equal(h.service.read("p", h.assignment.assignmentId).state, "open");

  // Certainly gone: the assignment is abandoned and its attempt closed.
  h.setAlive(false);
  const outcome = h.service.reconcileSurvivor("p", h.assignment.assignmentId);
  assert.equal(outcome.reclaimed, true);
  assert.equal(outcome.assignment.state, "abandoned");
  assert.equal(
    h.service.history("p", h.assignment.assignmentId)[0]?.state,
    "cancelled",
  );
  await assert.rejects(
    () => h.service.start("p", h.assignment.assignmentId, input),
    (error: AttemptError) => error.code === "terminal",
  );
});

test("assignment and attempt history survive a restart and are retained", async () => {
  const h = await harness();
  const attempt = await h.service.start("p", h.assignment.assignmentId, input);
  h.service.settle(
    "p",
    h.assignment.assignmentId,
    attempt.attemptNo,
    "succeeded",
    "verified",
  );
  const path = h.db.prepare("PRAGMA database_list").get()?.file as string;
  h.db.close();

  const reopened = openStore(path);
  const store = sqliteAttempts(reopened);
  const recovered = store.getAssignment("p", h.assignment.assignmentId);
  assert.equal(recovered?.state, "completed");
  assert.equal(
    store.attempts("p", h.assignment.assignmentId)[0]?.state,
    "succeeded",
  );

  assert.throws(
    () => reopened.prepare("DELETE FROM attempts").run(),
    /retained/,
  );
  assert.throws(
    () => reopened.prepare("DELETE FROM assignments").run(),
    /retained/,
  );
  assert.throws(
    () => reopened.prepare("UPDATE attempts SET state = 'running'").run(),
    /terminal attempt/,
  );
  assert.throws(
    () => reopened.prepare("UPDATE assignments SET state = 'open'").run(),
    /terminal assignment/,
  );
  assert.throws(
    () => reopened.prepare("UPDATE attempts SET run_key = 'other'").run(),
    /immutable/,
  );
  reopened.close();
});

// The seam with B2-04: the real workspace service, not a stand-in, so the
// lease authority this task depends on is the one that actually ships.
test("a real workspace lease governs a real assignment end to end", async () => {
  const root = realpathSync(await base());
  const repo = join(root, "repo");
  const trees = join(root, "trees");
  await mkdir(repo, { recursive: true });
  await mkdir(trees, { recursive: true });
  const env = {
    PATH: "/usr/bin:/bin",
    LC_ALL: "C",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const run = (args: string[]) => {
    const out = spawnSync("/usr/bin/git", args, {
      cwd: repo,
      env,
      encoding: "utf8",
    });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout;
  };
  run(["init", "--quiet", "--initial-branch=main"]);
  await writeFile(join(repo, "app.ts"), "export const a = 1;\n");
  run(["add", "."]);
  run(["commit", "--quiet", "-m", "base"]);
  const head = run(["rev-parse", "HEAD"]).trim();

  const db = openStore(join(root, "store.db"));
  seed(db);
  const workspace = workspaceService(
    sqliteLeases(db),
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("lease"),
  );
  const lease = workspace.acquire({
    projectId: "p",
    seshId: "s",
    taskId: "task-a",
    owner: "writer",
    scope: [{ path: "app.ts", access: "write" }],
    repoRoot: repo,
    worktreePath: join(trees, "alpha"),
    branch: "pods/alpha",
    baseCommit: head,
    processIdentity: "pid-real:start",
    ttlSeconds: 600,
  });

  const fake = new FakeScheduler();
  const service = attemptService(
    sqliteAttempts(db),
    schedulerService(
      sqliteRuns(db),
      fake,
      clockFrom(Date.UTC(2026, 11, 28)),
      ids("run"),
    ),
    workspace,
    () => false,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("assign"),
  );
  const assignment = service.assign({
    projectId: "p",
    seshId: "s",
    planRevision: 1,
    taskId: "task-a",
    owner: "writer",
    role: "backend",
    workflow: "foundation",
    leaseId: lease.leaseId,
    fencingToken: lease.fencingToken,
    processIdentity: lease.processIdentity,
    maxAttempts: 2,
  });

  const attempt = await service.start("p", assignment.assignmentId, input);
  assert.equal(attempt.state, "running");

  // Releasing the lease removes the holder's authority, so no further attempt
  // may start even though the assignment itself is still open.
  workspace.abandon("p", lease.leaseId, lease.fencingToken, "handover");
  service.settle(
    "p",
    assignment.assignmentId,
    attempt.attemptNo,
    "failed",
    "x",
  );
  await assert.rejects(
    () => service.start("p", assignment.assignmentId, input),
    (error: AttemptError) => error.code === "lease_lost",
  );

  // With the lease gone and the process certainly gone, the task is reclaimed.
  const outcome = service.reconcileSurvivor("p", assignment.assignmentId);
  assert.equal(outcome.reclaimed, true);
  assert.equal(outcome.assignment.state, "abandoned");
  db.close();
});
