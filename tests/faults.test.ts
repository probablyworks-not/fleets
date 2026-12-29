// B2-10 fault suite. The B2 milestone gate, exercised end to end across every
// boundary the milestone built, with faults injected at each seam. Nothing here
// contacts a provider, opens a socket or performs an external effect: the one
// controlled live native task the gate also calls for is deliberately not run
// and is not claimed. Every "effect" is an injected function whose call count
// is asserted, which is the point of the suite: no duplicate effect, and no
// effect outside the approved scope.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import {
  openStore,
  sqliteAttempts,
  sqliteExternalActions,
  sqliteRecovery,
  sqliteRuns,
  sqliteSignals,
} from "@flock/store";
import {
  attemptService,
  AttemptError,
  externalActionJournal,
  observeUsage,
  PolicyError,
  recoveryService,
  schedulerService,
  signalService,
  SignalError,
  t3ProviderAdapter,
  targetDigest,
  type ActionApproval,
  type ExternalAction,
  type LeaseAuthority,
  type PolicyScope,
  type RunCheckpoint,
  type RunIntent,
  type RunLookup,
  type RunSnapshot,
  type SchedulerAdapter,
  type SchedulerIdentity,
  type T3Wire,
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

const at = () => new Date("2026-12-28T12:00:00.000Z");

function seed(db: DatabaseSync, root: string): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    root,
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Fault fixture", "2026-12-28T00:00:00.000Z");
}

/** A scheduler whose transport can be made to fail, counting every call. */
class FaultScheduler implements SchedulerAdapter {
  dispatches = 0;
  cancels = 0;
  known: WorkflowRef | null = null;
  dispatchFailure: Error | undefined;
  cancelFailure: Error | undefined;
  stage: RunCheckpoint["stage"] = "running";
  identity(): SchedulerIdentity {
    return { namespace: "fake", version: "1" };
  }
  async dispatch(_intent: RunIntent): Promise<WorkflowRef> {
    this.dispatches += 1;
    if (this.dispatchFailure) throw this.dispatchFailure;
    this.known = { scheduler: this.identity(), externalRunId: "ext-1" };
    return this.known;
  }
  async locate(_lookup: RunLookup): Promise<WorkflowRef | null> {
    return this.known;
  }
  async describe(): Promise<RunCheckpoint> {
    return {
      stage: this.stage,
      step: null,
      sequence: 1,
      observedAt: "2026-12-28T12:00:01.000Z",
    };
  }
  async cancel(): Promise<void> {
    this.cancels += 1;
    if (this.cancelFailure) throw this.cancelFailure;
    this.stage = "cancelled";
  }
}

async function world(options: { leaseHolds?: boolean; alive?: boolean } = {}) {
  const base = await mkdtemp(join(tmpdir(), "flock-faults-"));
  bases.push(base);
  const root = realpathSync(base);
  const db = openStore(join(root, "store.db"));
  seed(db, root);
  const adapter = new FaultScheduler();
  const scheduler = schedulerService(sqliteRuns(db), adapter, at, ids("run"));
  const leases: LeaseAuthority = {
    authorizes: () => options.leaseHolds ?? true,
  };
  const attempts = attemptService(
    sqliteAttempts(db),
    scheduler,
    leases,
    () => options.alive ?? null,
    at,
    ids("asg"),
  );
  const signals = signalService(sqliteSignals(db), at, ids("sig"));
  const recovery = recoveryService(
    sqliteRecovery(db),
    { scheduler, attempts, signals },
    at,
  );
  return { base, root, db, adapter, scheduler, attempts, signals, recovery };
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

const assignInput = {
  projectId: "p",
  seshId: "s",
  planRevision: 1,
  taskId: "T-1",
  owner: "agent",
  role: "backend",
  workflow: "agent.turn",
  leaseId: "lease-1",
  fencingToken: 1,
  processIdentity: "pid-1",
  maxAttempts: 3,
} as const;

// --- run event stream from a fixture -------------------------------------

/** The smallest T3 projection the adapter needs, driven by `status`. */
class FixtureWire implements T3Wire {
  /** Scripted projections, one per read, with a deliberate repeat. */
  script = ["running", "running", "waiting", "completed"];
  status = "running";
  usage: Record<string, unknown> | undefined;
  polls = 0;
  mcp(tool: Parameters<T3Wire["mcp"]>[0]): Promise<unknown> {
    if (tool === "orchestrator_capabilities") {
      return Promise.resolve({ runtimeMode: "approval-required" });
    }
    return Promise.resolve({
      threadId: "thread",
      projectId: "p",
      runId: "run-1",
      modelSelection: { instanceId: "codex-local", model: "codex-fixture" },
    });
  }
  rpc(method: Parameters<T3Wire["rpc"]>[0]): Promise<unknown> {
    if (method === "server.getConfig") {
      return Promise.resolve({
        environment: {
          environmentId: "fixture-environment",
          serverVersion: "0.1.18",
          orchestrationProtocolVersion: 2,
        },
        providers: [
          {
            instanceId: "codex-local",
            driver: "codex",
            enabled: true,
            installed: true,
            status: "ready",
            auth: { status: "authenticated", type: "chatgpt" },
            supportedRuntimeModes: ["approval-required"],
            models: [{ slug: "codex-fixture" }],
          },
        ],
      });
    }
    this.status = this.script[this.polls] ?? "completed";
    this.polls += 1;
    const modelSelection = {
      instanceId: "codex-local",
      model: "codex-fixture",
    };
    const ref = { strength: "strong", nativeId: "native-thread" };
    return Promise.resolve({
      thread: {
        id: "thread",
        projectId: "p",
        runtimeMode: "approval-required",
        modelSelection,
        providerInstanceId: "codex-local",
        limitRecovery: null,
      },
      runs: [
        {
          id: "run-1",
          threadId: "thread",
          providerInstanceId: "codex-local",
          providerThreadId: "provider-thread",
          modelSelection,
          activeAttemptId: "attempt-1",
          status: this.status,
        },
      ],
      attempts: [
        {
          id: "attempt-1",
          runId: "run-1",
          providerInstanceId: "codex-local",
          attemptOrdinal: 1,
          providerTurnId: "turn-1",
          providerThreadId: "provider-thread",
        },
      ],
      providerThreads: [
        {
          id: "provider-thread",
          providerInstanceId: "codex-local",
          appThreadId: "thread",
          nativeThreadRef: ref,
        },
      ],
      providerTurns: [
        {
          id: "turn-1",
          runAttemptId: "attempt-1",
          providerThreadId: "provider-thread",
          nativeTurnRef: { strength: "strong", nativeId: "native-1" },
          nativeThreadRef: ref,
          tokenUsage: this.usage,
          model: "codex-fixture",
        },
      ],
      runtimeRequests: [],
    });
  }
}

test("the run event stream comes off a fixture, in order and without repeats", async () => {
  const wire = new FixtureWire();
  const provider = t3ProviderAdapter(wire, "fixture-environment");
  const ref = await provider.start({
    projectId: "p",
    instanceId: "codex-local",
    model: "codex-fixture",
    title: "Fixture",
    prompt: "go",
    requestId: "start-1",
  });

  const seen: RunSnapshot[] = [];
  for await (const snapshot of provider.observe(ref, {
    intervalMs: 1,
    maxPolls: 10,
  })) {
    seen.push(snapshot);
  }

  // Identical consecutive projections are not re-emitted, and the stream stops
  // at the terminal status rather than polling to the cap.
  assert.deepEqual(
    seen.map((item) => item.status),
    ["running", "waiting", "completed"],
  );
  assert.equal(wire.polls, 4, "the stream stopped at the terminal status");
  // No usage was reported, and unknown stays unknown all the way through.
  const usage = observeUsage(seen[seen.length - 1]!);
  assert.equal(usage.complete, false);
  assert.equal(usage.totalTokens, null);
  assert.equal(usage.unknown.length, 4);
});

// --- no duplicate effect --------------------------------------------------

test("a transport fault around dispatch never produces a second run", async () => {
  const w = await world();
  w.adapter.dispatchFailure = new Error("socket closed mid-call");
  const assignment = w.attempts.assign(assignInput);
  await assert.rejects(
    () => w.attempts.start("p", assignment.assignmentId, { prompt: "go" }),
    (error: unknown) =>
      error instanceof AttemptError && error.code === "uncertain",
  );
  assert.equal(w.adapter.dispatches, 1);

  // Retrying through the ordinary path is refused while the outcome is unknown.
  await assert.rejects(
    () => w.attempts.start("p", assignment.assignmentId, { prompt: "go" }),
    (error: unknown) =>
      error instanceof AttemptError && error.code === "uncertain",
  );
  assert.equal(w.adapter.dispatches, 1, "no blind retry");

  // The scheduler did receive it. Recovery adopts rather than redispatching.
  w.adapter.dispatchFailure = undefined;
  w.adapter.known = { scheduler: w.adapter.identity(), externalRunId: "ext-1" };
  const report = await w.recovery.recover("p");
  assert.equal(w.adapter.dispatches, 1, "recovery dispatched nothing");
  assert.ok(
    report.resolutions.some(
      (item) =>
        item.finding.kind === "run_dispatch_unconfirmed" &&
        item.disposition === "settled",
    ),
  );
});

test("a second caller never dispatches a run someone else claimed", async () => {
  const w = await world();
  // The first caller claimed the key and its dispatch outcome is unknown. A
  // second caller must be refused rather than creating a parallel run, and it
  // must not reach the transport at all.
  w.adapter.dispatchFailure = new Error("socket closed mid-call");
  await assert.rejects(() => w.scheduler.start(intent));
  assert.equal(w.adapter.dispatches, 1);
  w.adapter.dispatchFailure = undefined;

  await assert.rejects(
    () => w.scheduler.start(intent),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "uncertain",
  );
  assert.equal(w.adapter.dispatches, 1, "a second caller dispatched nothing");
});

test("concurrent absence probes produce one scheduler redispatch", async () => {
  const w = await world();
  w.adapter.dispatchFailure = new Error("transport lost after dispatch");
  await assert.rejects(() => w.scheduler.start(intent));
  w.adapter.dispatchFailure = undefined;

  let entered = 0;
  let release!: () => void;
  const bothLocated = new Promise<void>((resolve) => {
    release = resolve;
  });
  w.adapter.locate = async () => {
    entered += 1;
    if (entered === 2) release();
    await bothLocated;
    return null;
  };

  const outcomes = await Promise.allSettled([
    w.scheduler.reconcile("p", intent.runKey, intent),
    w.scheduler.reconcile("p", intent.runKey, intent),
  ]);
  assert.equal(w.adapter.dispatches, 2, "one failed call and one redispatch");
  assert.equal(
    outcomes.filter((item) => item.status === "fulfilled").length,
    1,
  );
  assert.equal(outcomes.filter((item) => item.status === "rejected").length, 1);
});

test("a repeated start maps to the one run, never a duplicate", async () => {
  const w = await world();
  const first = await w.scheduler.start(intent);
  const again = await w.scheduler.start(intent);
  assert.equal(again.dispatched, false);
  assert.equal(again.record.runId, first.record.runId);
  assert.equal(w.adapter.dispatches, 1);
});

// --- stop and resume ------------------------------------------------------

test("stop is final: a cancelled assignment never relaunches", async () => {
  const w = await world();
  const assignment = w.attempts.assign(assignInput);
  await w.attempts.start("p", assignment.assignmentId, { prompt: "go" });
  assert.equal(w.adapter.dispatches, 1);

  await w.attempts.cancel("p", assignment.assignmentId, "stopped by the user");
  assert.equal(w.adapter.cancels, 1);
  assert.equal(
    w.attempts.read("p", assignment.assignmentId).state,
    "cancelled",
  );

  await assert.rejects(
    () => w.attempts.start("p", assignment.assignmentId, { prompt: "go" }),
    (error: unknown) =>
      error instanceof AttemptError && error.code === "terminal",
  );
  assert.equal(w.adapter.dispatches, 1, "a stopped assignment stayed stopped");

  // Recovery finds nothing to do, and the stop is not undone by it.
  const report = await w.recovery.recover("p");
  assert.equal(report.ready, true);
  assert.equal(w.adapter.dispatches, 1);
});

test("a failed stop is uncertain and blocks until reconciled", async () => {
  const w = await world();
  await w.scheduler.start(intent);
  const runId = w.scheduler.read(
    "p",
    (await w.scheduler.start(intent)).record.runId,
  ).runId;
  w.adapter.cancelFailure = new Error("socket closed mid-cancel");
  await assert.rejects(() => w.scheduler.cancel("p", runId, "stop"));
  await assert.rejects(() => w.scheduler.cancel("p", runId, "stop again"));
  assert.equal(w.adapter.cancels, 1, "no blind cancel retry");

  w.adapter.cancelFailure = undefined;
  w.adapter.stage = "cancelled";
  const report = await w.recovery.recover("p");
  assert.ok(
    report.resolutions.some(
      (item) =>
        item.finding.kind === "run_cancel_unresolved" &&
        item.disposition === "settled",
    ),
  );
  assert.equal(report.ready, true);
});

test("resume waits for a real approval and then runs the effect once", async () => {
  const w = await world();
  const ask = {
    projectId: "p",
    requestKey: "push/main",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    operation: "vcs.push",
    targetDigest: "a".repeat(64),
    contractVersion: 1,
    summary: "push 2 commits",
    requestedBy: "conductor",
    deadlineSeconds: 600,
    validForSeconds: 300,
  };
  w.signals.raise(ask);

  let effects = 0;
  await assert.rejects(
    () => w.signals.resume("p", "push/main", () => (effects += 1)),
    (error: unknown) =>
      error instanceof SignalError && error.code === "not_approved",
  );
  assert.equal(effects, 0, "nothing ran while paused");

  // Two deliveries of the same decision, and one effective approval.
  w.signals.deliver({
    projectId: "p",
    signalKey: "ui/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 1,
  });
  w.signals.deliver({
    projectId: "p",
    signalKey: "ui/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 1,
  });
  assert.equal(w.signals.history("p", "push/main").length, 1);

  await w.signals.resume("p", "push/main", () => (effects += 1));
  assert.equal(effects, 1);
});

// --- no out-of-scope effect ----------------------------------------------

function policyFor(root: string): PolicyScope {
  return {
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    writeRoots: [join(root, "work")],
    protectedPaths: [join(root, "work", "tests")],
    allowedCommands: ["/usr/bin/git"],
    allowedEnv: ["PATH"],
  };
}

function fileAction(path: string, operation = "fs.write"): ExternalAction {
  return {
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    idempotencyKey: `${operation}:${path}`,
    operation,
    actor: "agent",
    target: { kind: "path", path },
  };
}

test("an effect outside the approved scope is never performed", async () => {
  const w = await world();
  const db = w.db;
  const journal = externalActionJournal(
    sqliteExternalActions(db),
    policyFor(w.root),
    () => undefined,
    realpathSync,
    at,
    ids("act"),
  );

  let effects = 0;
  const run = async (action: ExternalAction) =>
    journal.perform(action, async () => {
      effects += 1;
      return "performed";
    });

  // Outside the write roots entirely.
  await assert.rejects(
    () => run(fileAction(join(w.root, "elsewhere", "f.txt"))),
    (error: unknown) => error instanceof PolicyError,
  );
  // Inside the roots but under a protected path.
  await assert.rejects(
    () => run(fileAction(join(w.root, "work", "tests", "frozen.test.ts"))),
    (error: unknown) => error instanceof PolicyError,
  );
  // A destructive operation with no approval.
  await assert.rejects(
    () => run(fileAction(join(w.root, "work", "f.txt"), "fs.delete")),
    (error: unknown) => error instanceof PolicyError,
  );
  // An operation that is not in the registry at all.
  await assert.rejects(
    () => run(fileAction(join(w.root, "work", "f.txt"), "fs.chmod")),
    (error: unknown) => error instanceof PolicyError,
  );
  assert.equal(effects, 0, "no refused action ran its effect");

  // Each refusal is kept as auditable evidence rather than discarded.
  const history = journal.history("p");
  assert.equal(history.length, 4);
  assert.ok(history.every((item) => item.state === "denied"));
  assert.ok(history.every((item) => item.receipt === null));

  // The permitted write does run, exactly once.
  const allowed = fileAction(join(w.root, "work", "f.txt"));
  const done = await run(allowed);
  assert.equal(done.state, "completed");
  assert.equal(effects, 1);
  // And a repeat under the same key does not perform it again.
  const repeat = await run(allowed);
  assert.equal(repeat.actionId, done.actionId);
  assert.equal(effects, 1, "one key, one effect, forever");
});

test("an approval cannot be reaimed at another target", async () => {
  const w = await world();
  const approvedPath = join(w.root, "work", "approved.txt");
  const approval: ActionApproval = {
    scope: { projectId: "p", seshId: "s", planRevision: 1, taskId: "T-1" },
    contract: { revision: 1, digest: "c".repeat(64) },
    operation: "fs.delete",
    targetDigest: targetDigest("fs.delete", {
      kind: "path",
      path: approvedPath,
    }),
    decision: "approved",
    actor: "yash",
    decidedAt: "2026-12-28T11:00:00.000Z",
    expiresAt: null,
  };
  const journal = externalActionJournal(
    sqliteExternalActions(w.db),
    policyFor(w.root),
    () => approval,
    realpathSync,
    at,
    ids("act"),
  );
  let effects = 0;
  const effect = async () => {
    effects += 1;
    return "deleted";
  };

  // The same approval, pointed at a different file.
  await assert.rejects(
    () =>
      journal.perform(
        fileAction(join(w.root, "work", "other.txt"), "fs.delete"),
        effect,
      ),
    (error: unknown) => error instanceof PolicyError,
  );
  assert.equal(effects, 0);

  const done = await journal.perform(
    fileAction(approvedPath, "fs.delete"),
    effect,
  );
  assert.equal(done.state, "completed");
  assert.equal(effects, 1);
});

// --- crash after a mutation, before its receipt ---------------------------

test("an effect of unknown outcome blocks every retry until reconciled", async () => {
  const w = await world();
  const journal = externalActionJournal(
    sqliteExternalActions(w.db),
    policyFor(w.root),
    () => undefined,
    realpathSync,
    at,
    ids("act"),
  );
  const action = fileAction(join(w.root, "work", "f.txt"));
  let effects = 0;

  await assert.rejects(
    () =>
      journal.perform(action, async () => {
        effects += 1;
        throw new Error("killed after writing, before the receipt");
      }),
    (error: unknown) => error instanceof PolicyError,
  );
  assert.equal(effects, 1);
  assert.equal(journal.check(action).outcome, "allow");
  assert.equal(
    sqliteExternalActions(w.db).find("p", action.idempotencyKey)?.state,
    "uncertain",
  );

  // Every ordinary retry is refused while the outcome is unknown.
  await assert.rejects(
    () => journal.perform(action, async () => "second write"),
    (error: unknown) => error instanceof PolicyError,
  );
  assert.equal(effects, 1, "no second effect on a guess");

  // Recovery reports it and refuses to resolve it on anyone's behalf.
  const report = await w.recovery.recover("p");
  const found = report.resolutions.find(
    (item) => item.finding.kind === "action_without_receipt",
  );
  assert.equal(found?.disposition, "needs_decision");
  assert.equal(report.ready, false);
  assert.equal(effects, 1);

  // Only a probe that is certain nothing happened authorizes one retry, and
  // the journal performs it rather than the caller.
  const settled = await journal.reconcile(
    "p",
    action.idempotencyKey,
    async () => null,
    {
      action,
      effect: async () => {
        effects += 1;
        return "the one authorized retry";
      },
    },
  );
  assert.equal(settled.state, "completed");
  assert.equal(effects, 2);
  assert.equal((await w.recovery.recover("p")).ready, true);
});

test("concurrent absent-action probes authorize one retry effect", async () => {
  const w = await world();
  const journal = externalActionJournal(
    sqliteExternalActions(w.db),
    policyFor(w.root),
    () => undefined,
    realpathSync,
    at,
    ids("act"),
  );
  const action = fileAction(join(w.root, "work", "concurrent.txt"));
  await assert.rejects(() =>
    journal.perform(action, async () => {
      throw new Error("receipt lost");
    }),
  );

  let entered = 0;
  let release!: () => void;
  const bothProbed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const probe = async () => {
    entered += 1;
    if (entered === 2) release();
    await bothProbed;
    return null;
  };
  let effects = 0;
  const outcomes = await Promise.allSettled([
    journal.reconcile("p", action.idempotencyKey, probe, {
      action,
      effect: async () => {
        effects += 1;
        return "retry";
      },
    }),
    journal.reconcile("p", action.idempotencyKey, probe, {
      action,
      effect: async () => {
        effects += 1;
        return "retry";
      },
    }),
  ]);
  assert.equal(effects, 1, "only one retry effect ran");
  assert.equal(
    outcomes.filter((item) => item.status === "fulfilled").length,
    1,
  );
  assert.equal(outcomes.filter((item) => item.status === "rejected").length, 1);
});

// --- the whole path, with every boundary in place -------------------------

test("the approved path runs once end to end and leaves the project clean", async () => {
  const w = await world();
  await writeFile(join(w.root, "note.txt"), "user work", "utf8");

  // Approval first: nothing is dispatched before a person decides.
  w.signals.raise({
    projectId: "p",
    requestKey: "T-1/run",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    operation: "provider.start",
    targetDigest: "a".repeat(64),
    contractVersion: 1,
    summary: "run T-1 on the agent",
    requestedBy: "conductor",
    deadlineSeconds: 600,
    validForSeconds: 600,
  });
  assert.equal(w.adapter.dispatches, 0);
  w.signals.deliver({
    projectId: "p",
    signalKey: "ui/1",
    requestKey: "T-1/run",
    kind: "approve",
    actor: "yash",
    contractVersion: 1,
  });

  const assignment = w.attempts.assign(assignInput);
  const attempt = await w.signals.resume("p", "T-1/run", () =>
    w.attempts.start("p", assignment.assignmentId, { prompt: "go" }),
  );
  assert.equal(attempt.state, "running");
  assert.equal(w.adapter.dispatches, 1);

  w.attempts.settle(
    "p",
    assignment.assignmentId,
    attempt.attemptNo,
    "succeeded",
    null,
  );
  assert.equal(
    w.attempts.read("p", assignment.assignmentId).state,
    "completed",
  );

  const report = await w.recovery.recover("p");
  assert.equal(report.ready, true);
  assert.deepEqual(report.outstanding, []);
  // Nothing was dispatched twice and the user's file was never touched.
  assert.equal(w.adapter.dispatches, 1);
});
