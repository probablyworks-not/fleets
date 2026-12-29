import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { openStore, sqliteRuns } from "@flock/store";
import {
  schedulerService,
  SchedulerError,
  t3WorkflowScheduler,
  t3WorkflowIdentity,
  t3WorkflowKey,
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
  const path = await mkdtemp(join(tmpdir(), "flock-scheduler-"));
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

/** Seeds the project and Sesh rows the run's foreign keys require. */
function seed(db: DatabaseSync, projectId: string, seshId: string): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    projectId,
    `/tmp/${projectId}`,
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?, ?, ?, 'draft', 1, ?)",
  ).run(seshId, projectId, "Scheduler fixture", "2026-12-28T00:00:00.000Z");
}

const intent: RunIntent = {
  projectId: "project-a",
  seshId: "sesh-a",
  planRevision: 1,
  taskId: "task-a",
  runKey: "task-a/attempt-1",
  workflow: "foundation",
  input: { candidate: "fixture", depth: 2 },
};

/** A fake scheduler. It records every call, so a second dispatch is visible. */
class FakeScheduler implements SchedulerAdapter {
  calls: string[] = [];
  runs = new Map<string, string>();
  next = 0;
  state: RunCheckpoint = {
    stage: "running",
    step: "candidate",
    sequence: 1,
    observedAt: "2026-12-28T00:00:05.000Z",
  };
  dispatchFailure: Error | undefined;
  located: WorkflowRef | null = null;
  id: SchedulerIdentity;
  constructor(id: SchedulerIdentity = { namespace: "fake", version: "1" }) {
    this.id = id;
  }
  identity(): SchedulerIdentity {
    return this.id;
  }
  async dispatch(input: RunIntent): Promise<WorkflowRef> {
    this.calls.push("dispatch");
    if (this.dispatchFailure) throw this.dispatchFailure;
    const externalRunId = `ext-${++this.next}`;
    this.runs.set(input.runKey, externalRunId);
    return { scheduler: this.id, externalRunId };
  }
  async locate(lookup: RunLookup): Promise<WorkflowRef | null> {
    this.calls.push("locate");
    if (this.located) return this.located;
    const found = this.runs.get(lookup.runKey);
    return found ? { scheduler: this.id, externalRunId: found } : null;
  }
  async describe(): Promise<RunCheckpoint> {
    this.calls.push("describe");
    return this.state;
  }
  async cancel(): Promise<void> {
    this.calls.push("cancel");
  }
}

async function harness(adapter: SchedulerAdapter = new FakeScheduler()) {
  const path = join(await base(), "store.db");
  const db = openStore(path);
  seed(db, intent.projectId, intent.seshId);
  const service = schedulerService(
    sqliteRuns(db),
    adapter,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("run"),
  );
  return { db, path, service, adapter };
}

test("one run key dispatches once and replays to the same run", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);

  const first = await service.start(intent);
  assert.equal(first.dispatched, true);
  assert.equal(first.record.dispatchState, "confirmed");
  assert.equal(first.record.externalRunId, "ext-1");

  // A repeat of the same intent must not reach the scheduler again.
  const second = await service.start(intent);
  assert.equal(second.dispatched, false);
  assert.equal(second.record.runId, first.record.runId);
  assert.equal(second.record.externalRunId, "ext-1");
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);

  // Key order inside the payload is not a different intent.
  const reordered = await service.start({
    ...intent,
    input: { depth: 2, candidate: "fixture" },
  });
  assert.equal(reordered.dispatched, false);
  assert.equal(reordered.record.runId, first.record.runId);
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);

  // The same key with genuinely different content is a conflict, not a run.
  await assert.rejects(
    () => service.start({ ...intent, input: { candidate: "other" } }),
    (error: SchedulerError) =>
      error.code === "conflict" && error.name === "SchedulerError",
  );
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);
});

test("an uncertain dispatch blocks retry until it is reconciled", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  fake.dispatchFailure = new Error("socket hung up");

  await assert.rejects(
    () => service.start(intent),
    (error: SchedulerError) => error.code === "uncertain",
  );
  const stored = service.read(intent.projectId, "run-1");
  assert.equal(stored.dispatchState, "uncertain");
  assert.equal(stored.externalRunId, null);

  // No blind retry: start() refuses while the outcome is unknown.
  fake.dispatchFailure = undefined;
  await assert.rejects(
    () => service.start(intent),
    (error: SchedulerError) => error.code === "uncertain",
  );
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);

  // The effect did land, so reconcile adopts it instead of dispatching again.
  fake.located = { scheduler: fake.id, externalRunId: "ext-recovered" };
  const settled = await service.reconcile(intent.projectId, intent.runKey);
  assert.equal(settled.dispatchState, "confirmed");
  assert.equal(settled.externalRunId, "ext-recovered");
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);
});

test("a reconciled absence allows exactly one fresh dispatch", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  fake.dispatchFailure = new Error("connection refused");
  await assert.rejects(() => service.start(intent));

  // The scheduler is certain nothing exists, so reconcile owns the one safe
  // redispatch. start() still refuses, because it never dispatches a claim it
  // did not create.
  fake.located = null;
  fake.runs.clear();
  fake.dispatchFailure = undefined;
  await assert.rejects(
    () => service.start(intent),
    (error: SchedulerError) => error.code === "uncertain",
  );
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);

  const restarted = await service.reconcile(
    intent.projectId,
    intent.runKey,
    intent,
  );
  assert.equal(restarted.dispatchState, "confirmed");
  assert.equal(restarted.runId, "run-1");
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 2);

  // Once confirmed, reconcile is a read and never dispatches again.
  const settled = await service.reconcile(
    intent.projectId,
    intent.runKey,
    intent,
  );
  assert.equal(settled.externalRunId, restarted.externalRunId);
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 2);
});

test("concurrent reconciliations share one safe redispatch claim (BUG-016)", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  fake.dispatchFailure = new Error("connection refused");
  await assert.rejects(() => service.start(intent));
  fake.dispatchFailure = undefined;

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let lookups = 0;
  fake.locate = async () => {
    lookups += 1;
    if (lookups === 2) release();
    await gate;
    return null;
  };

  const results = await Promise.allSettled([
    service.reconcile(intent.projectId, intent.runKey, intent),
    service.reconcile(intent.projectId, intent.runKey, intent),
  ]);
  assert.equal(lookups, 2);
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 2);
  assert.equal(fake.next, 1, "only one reconcile dispatch may succeed");
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const refused = results.find((result) => result.status === "rejected");
  assert.ok(refused && refused.status === "rejected");
  assert.equal((refused.reason as SchedulerError).code, "uncertain");
  assert.equal(
    service.read(intent.projectId, "run-1").dispatchState,
    "confirmed",
  );
});

test("reconcile cannot redispatch while the original start owns dispatch", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  let entered: () => void = () => {};
  let release: () => void = () => {};
  const enteredDispatch = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const dispatchGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const dispatch = fake.dispatch.bind(fake);
  fake.dispatch = async (request) => {
    entered();
    await dispatchGate;
    return dispatch(request);
  };

  const starting = service.start(intent);
  await enteredDispatch;
  await assert.rejects(
    () => service.reconcile(intent.projectId, intent.runKey, intent),
    (error: SchedulerError) => error.code === "uncertain",
  );
  release();
  await starting;
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);
});

test("a concurrent caller never creates a second dispatch", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = fake.dispatch.bind(fake);
  fake.dispatch = async (input) => {
    await gate;
    return slow(input);
  };

  // Both callers race on the same run key while the first dispatch is in
  // flight. The claim is committed before the await, so the second is refused.
  const first = service.start(intent);
  const second = service.start(intent);
  release();
  const [winner, loser] = await Promise.allSettled([first, second]);

  assert.equal(winner.status, "fulfilled");
  assert.equal(loser.status, "rejected");
  assert.equal(
    loser.status === "rejected" && (loser.reason as SchedulerError).code,
    "uncertain",
  );
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);
  assert.equal(service.read(intent.projectId, "run-1").externalRunId, "ext-1");
});

test("checkpoints advance monotonically and survive a restart", async () => {
  const fake = new FakeScheduler();
  const { service, path, db } = await harness(fake);
  const started = await service.start(intent);
  assert.equal(started.record.checkpoint.stage, "pending");

  fake.state = {
    stage: "running",
    step: "candidate",
    sequence: 4,
    observedAt: "2026-12-28T00:10:00.000Z",
  };
  const advanced = await service.refresh(
    intent.projectId,
    started.record.runId,
  );
  assert.equal(advanced.checkpoint.stage, "running");
  assert.equal(advanced.checkpoint.sequence, 4);

  // A late or duplicated observation must not rewind the run.
  fake.state = {
    stage: "pending",
    step: null,
    sequence: 2,
    observedAt: "2026-12-28T00:05:00.000Z",
  };
  const unchanged = await service.refresh(
    intent.projectId,
    started.record.runId,
  );
  assert.equal(unchanged.checkpoint.stage, "running");
  assert.equal(unchanged.checkpoint.sequence, 4);
  db.close();

  // Reopen the same file in a fresh service: the checkpoint is durable.
  const reopened = openStore(path);
  const recovered = schedulerService(
    sqliteRuns(reopened),
    fake,
    clockFrom(Date.UTC(2026, 11, 29)),
    ids("other"),
  ).read(intent.projectId, started.record.runId);
  assert.equal(recovered.checkpoint.sequence, 4);
  assert.equal(recovered.checkpoint.stage, "running");
  assert.equal(recovered.externalRunId, "ext-1");
  assert.equal(recovered.scheduler.namespace, "fake");
  reopened.close();
});

test("no second scheduler can adopt, advance or cancel a bound run", async () => {
  const fake = new FakeScheduler();
  const { service, path, db } = await harness(fake);
  const started = await service.start(intent);
  db.close();

  const reopened = openStore(path);
  const store = sqliteRuns(reopened);
  const other = new FakeScheduler({ namespace: "other", version: "1" });
  const rival = schedulerService(
    store,
    other,
    clockFrom(Date.UTC(2026, 11, 29)),
    ids("rival"),
  );

  for (const attempt of [
    () => rival.start(intent),
    () => rival.refresh(intent.projectId, started.record.runId),
    () => rival.cancel(intent.projectId, started.record.runId, "takeover"),
    () => rival.reconcile(intent.projectId, intent.runKey),
  ]) {
    await assert.rejects(
      attempt,
      (error: SchedulerError) => error.code === "foreign_scheduler",
    );
  }
  assert.equal(other.calls.length, 0);

  // The database refuses a rebinding even if a caller bypasses the service.
  assert.throws(
    () =>
      reopened
        .prepare(
          "UPDATE runs SET scheduler_namespace = 'other' WHERE run_id = ?",
        )
        .run(started.record.runId),
    /one scheduler/,
  );
  assert.throws(
    () =>
      reopened
        .prepare("UPDATE runs SET external_run_id = 'ext-9' WHERE run_id = ?")
        .run(started.record.runId),
    /cannot be rebound/,
  );
  assert.throws(
    () =>
      reopened
        .prepare("DELETE FROM runs WHERE run_id = ?")
        .run(started.record.runId),
    /retained/,
  );
  reopened.close();
});

test("cancel is terminal, idempotent and keeps the record", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  const started = await service.start(intent);

  const cancelled = await service.cancel(
    intent.projectId,
    started.record.runId,
    "operator stopped the run",
  );
  assert.equal(cancelled.checkpoint.stage, "cancelled");

  // A terminal run is not cancelled twice and is never reopened by a late read.
  const again = await service.cancel(
    intent.projectId,
    started.record.runId,
    "operator stopped the run",
  );
  assert.equal(again.checkpoint.stage, "cancelled");
  assert.equal(fake.calls.filter((call) => call === "cancel").length, 1);

  fake.state = {
    stage: "running",
    step: "candidate",
    sequence: 99,
    observedAt: "2026-12-28T01:00:00.000Z",
  };
  const refreshed = await service.refresh(
    intent.projectId,
    started.record.runId,
  );
  assert.equal(refreshed.checkpoint.stage, "cancelled");
  assert.equal(fake.calls.filter((call) => call === "describe").length, 0);
});

const nativeRun = {
  runId: "wf-1",
  workflow: intent.workflow,
  title: intent.workflow + " " + t3WorkflowKey(intent),
  status: "running",
  updatedAt: "2026-12-28T00:00:01.000Z",
};
test("BUG-023 T3 v0.1.18 real wire shape, commands and scoped key", async () => {
  const argv: string[][] = [];
  const adapter = t3WorkflowScheduler(async (command) => {
    argv.push([...command]);
    const action = command[1];
    const payload =
      action === "list"
        ? command.includes("skipped")
          ? []
          : [nativeRun]
        : {
            run: {
              ...nativeRun,
              status: action === "cancel" ? "cancelled" : "running",
            },
            steps: [{ name: "candidate", status: "running" }],
          };
    return { exitCode: 0, stdout: JSON.stringify(payload), stderr: "" };
  }, clockFrom(0));
  const ref = await adapter.dispatch(intent);
  assert.equal(ref.externalRunId, "wf-1");
  assert.deepEqual(argv[0], [
    "workflow",
    "start",
    "foundation",
    "--key",
    t3WorkflowKey(intent),
    "--input",
    JSON.stringify(intent.input),
    "--json",
  ]);
  assert.notEqual(
    t3WorkflowKey(intent),
    t3WorkflowKey({ ...intent, projectId: "another" }),
  );
  assert.deepEqual(await adapter.describe(ref), {
    stage: "running",
    step: "candidate",
    sequence: Date.parse(nativeRun.updatedAt) * 2,
    observedAt: nativeRun.updatedAt,
  });
  assert.equal(argv[1]?.[1], "show");
  assert.equal((await adapter.locate(intent))?.externalRunId, "wf-1");
  assert.equal(await adapter.locate({ ...intent, projectId: "another" }), null);
  await adapter.cancel(ref, "stopped");
  assert.equal(argv.at(-1)?.[1], "cancel");
});

test("BUG-023 T3 rejects unknown states, legacy titles, ambiguous keys and unconfirmed cancellation", async () => {
  function peer(payload: unknown, exitCode = 0) {
    return t3WorkflowScheduler(
      async () => ({
        exitCode,
        stdout: JSON.stringify(payload),
        stderr: "synthetic",
      }),
      clockFrom(0),
    );
  }
  const ref = { scheduler: t3WorkflowIdentity, externalRunId: "wf-1" };
  await assert.rejects(
    () =>
      peer({
        run: { ...nativeRun, status: "reticulating" },
        steps: [],
      }).describe(ref),
    (e: SchedulerError) => e.code === "unavailable",
  );
  await assert.rejects(
    () =>
      peer({ run: { ...nativeRun, updatedAt: "1" }, steps: [] }).describe(ref),
    (e: SchedulerError) => e.code === "protocol",
  );
  await assert.rejects(
    () => peer({}, 1).describe(ref),
    (e: SchedulerError) => e.code === "unavailable",
  );
  await assert.rejects(
    () => peer([{ ...nativeRun, title: "legacy title" }]).locate(intent),
    (e: SchedulerError) => e.code === "uncertain",
  );
  await assert.rejects(
    () => peer([nativeRun, { ...nativeRun, runId: "wf-2" }]).locate(intent),
    (e: SchedulerError) => e.code === "conflict",
  );
  await assert.rejects(
    () => peer({ run: nativeRun, steps: [] }).cancel(ref, "stop"),
    (e: SchedulerError) => e.code === "uncertain",
  );
  await assert.rejects(
    () =>
      peer({ run: { ...nativeRun, title: "wrong scope" }, steps: [] }).dispatch(
        intent,
      ),
    (e: SchedulerError) => e.code === "uncertain",
  );
  await assert.rejects(
    () =>
      t3WorkflowScheduler(async () => {
        throw new Error("spawn failed");
      }, clockFrom(0)).dispatch(intent),
    (e: SchedulerError) => e.code === "transport",
  );
});

test("run intents are validated before any scheduler call", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  for (const bad of [
    { ...intent, runKey: "" },
    { ...intent, runKey: "nonascii-\u00e9" },
    { ...intent, planRevision: 0 },
    { ...intent, workflow: "" },
  ]) {
    await assert.rejects(
      () => service.start(bad),
      (error: SchedulerError) => error.code === "invalid_input",
    );
  }
  assert.equal(fake.calls.length, 0);
});

// BUG-008 regression. A redispatch must run the intent the run key already
// represents, or be refused; it must never carry a substituted payload.
test("reconcile refuses an intent that does not match the record", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  fake.dispatchFailure = new Error("socket hung up");
  await assert.rejects(() => service.start(intent));
  fake.dispatchFailure = undefined;
  fake.located = null;
  fake.runs.clear();

  for (const substituted of [
    { ...intent, input: { candidate: "substituted" } },
    { ...intent, workflow: "other-workflow" },
    { ...intent, taskId: "task-b" },
    { ...intent, planRevision: 2 },
  ]) {
    await assert.rejects(
      () => service.reconcile(intent.projectId, intent.runKey, substituted),
      (error: SchedulerError) => error.code === "conflict",
    );
  }
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 1);

  // A malformed intent is refused before the scheduler is reached.
  await assert.rejects(
    () =>
      service.reconcile(intent.projectId, intent.runKey, {
        ...intent,
        runKey: "",
      }),
    (error: SchedulerError) => error.code === "invalid_input",
  );

  // The matching intent still reconciles, so the guard is not blanket refusal.
  const settled = await service.reconcile(
    intent.projectId,
    intent.runKey,
    intent,
  );
  assert.equal(settled.dispatchState, "confirmed");
  assert.equal(fake.calls.filter((call) => call === "dispatch").length, 2);
});

// BUG-010 regression. A cancel whose outcome is unknown must be recorded and
// must block further cancels until it is reconciled.
test("a failed cancel is recorded uncertain and blocks until reconciled", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  const started = await service.start(intent);
  const runId = started.record.runId;
  fake.cancel = async () => {
    fake.calls.push("cancel");
    throw new Error("transport reset");
  };

  await assert.rejects(
    () => service.cancel(intent.projectId, runId, "stop"),
    (error: SchedulerError) => error.code === "uncertain",
  );
  assert.equal(service.read(intent.projectId, runId).cancelUncertain, true);
  // The run is not silently treated as cancelled.
  assert.equal(
    service.read(intent.projectId, runId).checkpoint.stage,
    "pending",
  );

  // No blind second cancel while the first outcome is unknown.
  let cancels = fake.calls.filter((call) => call === "cancel").length;
  await assert.rejects(
    () => service.cancel(intent.projectId, runId, "stop"),
    (error: SchedulerError) => error.code === "uncertain",
  );
  assert.equal(fake.calls.filter((call) => call === "cancel").length, cancels);

  // The cancel had in fact landed, so reconciling adopts the terminal stage.
  fake.state = {
    stage: "cancelled",
    step: null,
    sequence: 7,
    observedAt: "2026-12-28T00:20:00.000Z",
  };
  const settled = await service.reconcileCancel(intent.projectId, runId);
  assert.equal(settled.checkpoint.stage, "cancelled");
  assert.equal(settled.cancelUncertain, false);
});

// BUG-010 regression, the other branch: a cancel that did not take effect
// clears the flag and leaves the run cancellable again.
test("reconciling a cancel that never landed allows another cancel", async () => {
  const fake = new FakeScheduler();
  const { service } = await harness(fake);
  const started = await service.start(intent);
  const runId = started.record.runId;
  const realCancel = fake.cancel.bind(fake);
  fake.cancel = async () => {
    fake.calls.push("cancel");
    throw new Error("transport reset");
  };
  await assert.rejects(() => service.cancel(intent.projectId, runId, "stop"));

  fake.state = {
    stage: "running",
    step: "candidate",
    sequence: 3,
    observedAt: "2026-12-28T00:20:00.000Z",
  };
  const cleared = await service.reconcileCancel(intent.projectId, runId);
  assert.equal(cleared.cancelUncertain, false);
  assert.notEqual(cleared.checkpoint.stage, "cancelled");

  fake.cancel = realCancel;
  const cancelled = await service.cancel(intent.projectId, runId, "stop");
  assert.equal(cancelled.checkpoint.stage, "cancelled");
});
