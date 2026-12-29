import { createHash } from "node:crypto";
import {
  isTerminal,
  SchedulerError,
  type RunIntent,
  type RunRecord,
  type RunStore,
  type SchedulerAdapter,
  type SchedulerIdentity,
  type WorkflowRef,
} from "./contract.ts";

const runKeyPattern = /^[\x20-\x7e]{1,200}$/;

function fingerprint(intent: RunIntent): string {
  // Stable field order; the input object is serialized by sorted key so an
  // equivalent request replays rather than conflicting.
  const canonical = JSON.stringify([
    intent.projectId,
    intent.seshId,
    intent.planRevision,
    intent.taskId,
    intent.runKey,
    intent.workflow,
    sortedEntries(intent.input),
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

function sortedEntries(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedEntries);
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, sortedEntries(item)]);
  }
  return value;
}

function validate(intent: RunIntent): void {
  for (const [field, value] of [
    ["projectId", intent.projectId],
    ["seshId", intent.seshId],
    ["taskId", intent.taskId],
    ["workflow", intent.workflow],
  ] as const) {
    if (typeof value !== "string" || value.length === 0) {
      throw new SchedulerError("invalid_input", `Run intent needs ${field}`);
    }
  }
  if (!runKeyPattern.test(intent.runKey)) {
    throw new SchedulerError(
      "invalid_input",
      "Run key must be 1 to 200 printable ASCII characters",
    );
  }
  if (!Number.isSafeInteger(intent.planRevision) || intent.planRevision < 1) {
    throw new SchedulerError(
      "invalid_input",
      "Run intent needs a plan revision of at least one",
    );
  }
}

function sameScheduler(a: SchedulerIdentity, b: SchedulerIdentity): boolean {
  return a.namespace === b.namespace && a.version === b.version;
}

/** A run already bound to another scheduler is never adopted or advanced. */
function requireOwned(record: RunRecord, adapter: SchedulerAdapter): void {
  if (!sameScheduler(record.scheduler, adapter.identity())) {
    throw new SchedulerError(
      "foreign_scheduler",
      `Run ${record.runId} belongs to scheduler ${record.scheduler.namespace}@${record.scheduler.version}`,
    );
  }
}

function refOf(record: RunRecord): WorkflowRef {
  if (!record.externalRunId) {
    throw new SchedulerError(
      "invalid_state",
      `Run ${record.runId} has no confirmed external run yet`,
    );
  }
  return { scheduler: record.scheduler, externalRunId: record.externalRunId };
}

export type StartOutcome = Readonly<{
  record: RunRecord;
  dispatched: boolean;
}>;

export function schedulerService(
  store: RunStore,
  adapter: SchedulerAdapter,
  clock: () => Date,
  createId: () => string,
) {
  const identity = adapter.identity();

  function reread(projectId: string, runId: string): RunRecord {
    const current = store.get(projectId, runId);
    if (!current) {
      throw new SchedulerError("not_found", "Run disappeared from the store");
    }
    return current;
  }

  async function confirm(
    record: RunRecord,
    ref: WorkflowRef,
  ): Promise<RunRecord> {
    if (!sameScheduler(ref.scheduler, identity)) {
      throw new SchedulerError(
        "foreign_scheduler",
        "Scheduler returned a reference from another namespace",
      );
    }
    store.bind(
      record.projectId,
      record.runId,
      ref.externalRunId,
      "confirmed",
      clock().toISOString(),
    );
    return reread(record.projectId, record.runId);
  }

  return {
    identity(): SchedulerIdentity {
      return identity;
    },

    /**
     * Record intent, then dispatch once. A repeat of the same run key returns
     * the existing run and never dispatches a second time. A transport failure
     * after the call leaves the run uncertain for reconcile() to settle, so no
     * caller can blindly retry an effect that may already exist.
     */
    async start(intent: RunIntent): Promise<StartOutcome> {
      validate(intent);
      const print = fingerprint(intent);
      const now = clock().toISOString();

      // Claiming the run key and dispatching are separate steps, so only the
      // caller that created the record may dispatch it. A concurrent caller
      // finds the claim and is refused rather than dispatching a second time.
      const claim = store.transaction(
        (): { record: RunRecord; mine: boolean } => {
          const previous = store.find(intent.projectId, intent.runKey);
          if (previous) {
            if (previous.intentFingerprint !== print) {
              throw new SchedulerError(
                "conflict",
                "Run key was already used for a different intent",
              );
            }
            return { record: previous, mine: false };
          }
          const record: RunRecord = {
            projectId: intent.projectId,
            seshId: intent.seshId,
            planRevision: intent.planRevision,
            taskId: intent.taskId,
            runId: createId(),
            runKey: intent.runKey,
            workflow: intent.workflow,
            intentFingerprint: print,
            scheduler: identity,
            externalRunId: null,
            dispatchState: "intended",
            dispatchEpoch: 1,
            dispatchClaim: createId(),
            cancelUncertain: false,
            checkpoint: {
              stage: "pending",
              step: null,
              sequence: 0,
              observedAt: now,
            },
            createdAt: now,
            updatedAt: now,
          };
          store.insertIntent(record);
          return { record, mine: true };
        },
      );

      const prepared = claim.record;
      requireOwned(prepared, adapter);
      if (prepared.dispatchState === "confirmed") {
        return { record: prepared, dispatched: false };
      }
      if (!claim.mine) {
        // Someone else claimed this key and has not confirmed it yet. Only
        // reconcile() may settle that, so this caller never dispatches.
        throw new SchedulerError(
          "uncertain",
          `Run ${prepared.runId} has an unconfirmed dispatch; reconcile before retrying`,
        );
      }

      let ref: WorkflowRef;
      try {
        ref = await adapter.dispatch(intent);
      } catch (error) {
        // The call may have taken effect before failing. Never retry blindly.
        store.markUncertain(
          prepared.projectId,
          prepared.runId,
          clock().toISOString(),
        );
        if (prepared.dispatchClaim) {
          store.releaseDispatchClaim(
            prepared.projectId,
            prepared.runId,
            prepared.dispatchClaim,
            clock().toISOString(),
          );
        }
        if (error instanceof SchedulerError && error.code === "invalid_input") {
          throw error;
        }
        throw new SchedulerError(
          "uncertain",
          `Dispatch outcome for run ${prepared.runId} is unknown: ${(error as Error).message}`,
        );
      }
      return { record: await confirm(prepared, ref), dispatched: true };
    },

    /**
     * Settle an intended or uncertain dispatch against the scheduler's own
     * records. Only a definite absence allows a fresh dispatch.
     */
    async reconcile(
      projectId: string,
      runKey: string,
      intent?: RunIntent,
    ): Promise<RunRecord> {
      const record = store.find(projectId, runKey);
      if (!record) {
        throw new SchedulerError("not_found", "No run for that key");
      }
      requireOwned(record, adapter);
      // A redispatch must run the intent this run key already represents.
      // Without this check a caller could substitute a different payload under
      // an existing record whose fingerprint still describes the original.
      if (intent) {
        validate(intent);
        if (fingerprint(intent) !== record.intentFingerprint) {
          throw new SchedulerError(
            "conflict",
            "Reconcile intent does not match the recorded run intent",
          );
        }
        if (
          intent.projectId !== record.projectId ||
          intent.runKey !== record.runKey
        ) {
          throw new SchedulerError(
            "conflict",
            "Reconcile intent targets another run",
          );
        }
      }
      if (record.dispatchState === "confirmed") return record;

      const found = await adapter.locate({
        projectId: record.projectId,
        runKey: record.runKey,
        workflow: record.workflow,
      });
      if (found) return confirm(record, found);

      // The scheduler is certain no such run exists, so reconcile owns the one
      // safe redispatch. start() never dispatches an existing claim, which is
      // what keeps a concurrent caller from creating a second run.
      if (!intent) {
        if (
          !store.clearDispatch(
            projectId,
            record.runId,
            record.dispatchEpoch,
            clock().toISOString(),
          )
        ) {
          throw new SchedulerError(
            "uncertain",
            `Run ${record.runId} changed during reconciliation; retry the lookup`,
          );
        }
        return reread(projectId, record.runId);
      }
      const claimId = createId();
      if (
        !store.claimDispatch(
          projectId,
          record.runId,
          record.dispatchEpoch,
          claimId,
          clock().toISOString(),
        )
      ) {
        throw new SchedulerError(
          "uncertain",
          `Another dispatch or reconciliation owns run ${record.runId}`,
        );
      }
      let ref: WorkflowRef;
      try {
        ref = await adapter.dispatch(intent);
      } catch (error) {
        store.markUncertain(projectId, record.runId, clock().toISOString());
        store.releaseDispatchClaim(
          projectId,
          record.runId,
          claimId,
          clock().toISOString(),
        );
        throw new SchedulerError(
          "uncertain",
          `Redispatch outcome for run ${record.runId} is unknown: ${(error as Error).message}`,
        );
      }
      return confirm(record, ref);
    },

    /**
     * Pull the scheduler's current checkpoint and persist it. Observations that
     * do not advance the sequence are ignored, so duplicate or late reads can
     * never rewind a run.
     */
    async refresh(projectId: string, runId: string): Promise<RunRecord> {
      const record = store.get(projectId, runId);
      if (!record) throw new SchedulerError("not_found", "No such run");
      requireOwned(record, adapter);
      if (isTerminal(record.checkpoint.stage)) return record;

      const checkpoint = await adapter.describe(refOf(record));
      store.advance(projectId, runId, checkpoint, clock().toISOString());
      return reread(projectId, runId);
    },

    /** Read the durable record. Survives restart because it is the store's. */
    read(projectId: string, runId: string): RunRecord {
      const record = store.get(projectId, runId);
      if (!record) throw new SchedulerError("not_found", "No such run");
      return record;
    },

    async cancel(
      projectId: string,
      runId: string,
      reason: string,
    ): Promise<RunRecord> {
      const record = store.get(projectId, runId);
      if (!record) throw new SchedulerError("not_found", "No such run");
      requireOwned(record, adapter);
      if (isTerminal(record.checkpoint.stage)) return record;
      if (record.dispatchState !== "confirmed") {
        throw new SchedulerError(
          "uncertain",
          "Cancel needs a confirmed dispatch; reconcile first",
        );
      }
      if (record.cancelUncertain) {
        throw new SchedulerError(
          "uncertain",
          `Cancel of run ${runId} is unresolved; reconcile the cancel first`,
        );
      }
      try {
        await adapter.cancel(refOf(record), reason);
      } catch (error) {
        // The cancel may already have taken effect, exactly like a dispatch.
        // Record that and refuse further cancels until it is reconciled.
        store.setCancelUncertain(projectId, runId, true, clock().toISOString());
        throw new SchedulerError(
          "uncertain",
          `Cancel outcome for run ${runId} is unknown: ${(error as Error).message}`,
        );
      }
      const now = clock().toISOString();
      store.advance(
        projectId,
        runId,
        {
          stage: "cancelled",
          step: record.checkpoint.step,
          sequence: record.checkpoint.sequence + 1,
          observedAt: now,
        },
        now,
      );
      return reread(projectId, runId);
    },

    /**
     * Settle an unresolved cancel against the scheduler's own view. A run the
     * scheduler reports terminal is recorded as such; one still active means
     * the cancel did not take effect and may be issued again.
     */
    async reconcileCancel(
      projectId: string,
      runId: string,
    ): Promise<RunRecord> {
      const record = store.get(projectId, runId);
      if (!record) throw new SchedulerError("not_found", "No such run");
      requireOwned(record, adapter);
      if (!record.cancelUncertain) return record;

      const checkpoint = await adapter.describe(refOf(record));
      const now = clock().toISOString();
      if (isTerminal(checkpoint.stage)) {
        store.advance(projectId, runId, checkpoint, now);
      }
      store.setCancelUncertain(projectId, runId, false, now);
      return reread(projectId, runId);
    },
  };
}

export { fingerprint as runIntentFingerprint };
