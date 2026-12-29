// The scheduler boundary. Pods owns versioned run intent and durable run
// records; the selected scheduler owns execution and checkpoints. One scheduler
// owns a run for its whole life, and no second dispatcher may adopt it.

export type SchedulerErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "foreign_scheduler"
  | "invalid_state"
  | "unavailable"
  | "transport"
  | "protocol"
  | "uncertain";

export class SchedulerError extends Error {
  readonly code: SchedulerErrorCode;
  constructor(code: SchedulerErrorCode, message: string) {
    super(message);
    this.name = "SchedulerError";
    this.code = code;
  }
}

/** Namespace and protocol version of the one scheduler that owns a run. */
export type SchedulerIdentity = Readonly<{
  namespace: string;
  version: string;
}>;

/**
 * A caller's request to run work. `runKey` is the idempotency key inside the
 * project: the same key must never produce a second dispatch, and the same key
 * with different content is a conflict rather than a new run.
 */
export type RunIntent = Readonly<{
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  runKey: string;
  workflow: string;
  input: Readonly<Record<string, unknown>>;
}>;

export type RunStage =
  | "pending"
  | "dispatched"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled";

export const terminalStages: readonly RunStage[] = [
  "completed",
  "failed",
  "cancelled",
];

export function isTerminal(stage: RunStage): boolean {
  return terminalStages.includes(stage);
}

/** How far Pods has confirmed the external effect of a dispatch. */
export type DispatchState = "intended" | "confirmed" | "uncertain";

export type WorkflowRef = Readonly<{
  scheduler: SchedulerIdentity;
  externalRunId: string;
}>;

/**
 * One observation of a run. `sequence` is monotonic per run, so a late or
 * duplicated observation can be discarded rather than rewinding the record.
 */
export type RunCheckpoint = Readonly<{
  stage: RunStage;
  step: string | null;
  sequence: number;
  observedAt: string;
}>;

/** The durable record Pods keeps, independent of scheduler-side state. */
export type RunRecord = Readonly<{
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  runId: string;
  runKey: string;
  workflow: string;
  intentFingerprint: string;
  scheduler: SchedulerIdentity;
  externalRunId: string | null;
  dispatchState: DispatchState;
  /** CAS epoch for safe redispatch after certain absence. */
  dispatchEpoch: number;
  /** Non-null while a start or reconcile owns a dispatch call. */
  dispatchClaim: string | null;
  /** True when a cancel call's outcome is unknown and must be reconciled. */
  cancelUncertain: boolean;
  checkpoint: RunCheckpoint;
  createdAt: string;
  updatedAt: string;
}>;

/** Identity fields a scheduler can look a run up by, without its payload. */
export type RunLookup = Readonly<{
  projectId: string;
  runKey: string;
  workflow: string;
}>;

/**
 * The selected scheduler, behind a port. `locate` exists so an uncertain
 * dispatch can be reconciled against the scheduler's own records before any
 * retry; it answers from the run key the caller supplied. It must return null
 * only when the scheduler is certain no such run exists.
 */
export interface SchedulerAdapter {
  identity(): SchedulerIdentity;
  dispatch(intent: RunIntent): Promise<WorkflowRef>;
  locate(lookup: RunLookup): Promise<WorkflowRef | null>;
  describe(ref: WorkflowRef): Promise<RunCheckpoint>;
  cancel(ref: WorkflowRef, reason: string): Promise<void>;
}

/** The durable side of the boundary, implemented by the store. */
export interface RunStore {
  transaction<T>(work: () => T): T;
  find(projectId: string, runKey: string): RunRecord | undefined;
  get(projectId: string, runId: string): RunRecord | undefined;
  insertIntent(record: RunRecord): void;
  bind(
    projectId: string,
    runId: string,
    externalRunId: string,
    dispatchState: DispatchState,
    updatedAt: string,
  ): void;
  markUncertain(projectId: string, runId: string, updatedAt: string): void;
  /** Claim a safe dispatch only if no caller changed the reconciliation epoch. */
  claimDispatch(
    projectId: string,
    runId: string,
    expectedEpoch: number,
    claimId: string,
    updatedAt: string,
  ): boolean;
  /** Release a claim after the dispatch call settled; advances the epoch. */
  releaseDispatchClaim(
    projectId: string,
    runId: string,
    claimId: string,
    updatedAt: string,
  ): void;
  /** Return an unconfirmed run to plain intent once absence is established. */
  clearDispatch(
    projectId: string,
    runId: string,
    expectedEpoch: number,
    updatedAt: string,
  ): boolean;
  /** Record or clear an unresolved cancel outcome. */
  setCancelUncertain(
    projectId: string,
    runId: string,
    uncertain: boolean,
    updatedAt: string,
  ): void;
  advance(
    projectId: string,
    runId: string,
    checkpoint: RunCheckpoint,
    updatedAt: string,
  ): boolean;
}
