import type { RunIntent, RunRecord } from "../scheduler/contract.ts";
import type { StartOutcome } from "../scheduler/service.ts";

export type AttemptErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "lease_lost"
  | "retry_exhausted"
  | "terminal"
  | "uncertain";

export class AttemptError extends Error {
  readonly code: AttemptErrorCode;
  constructor(code: AttemptErrorCode, message: string) {
    super(message);
    this.name = "AttemptError";
    this.code = code;
  }
}

/** An assignment is one owner working one task under one lease. */
export type AssignmentState =
  | "open"
  | "completed"
  | "failed"
  | "cancelled"
  | "abandoned";

export type AttemptState =
  | "starting"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "uncertain";

export const terminalAssignmentStates: readonly AssignmentState[] = [
  "completed",
  "failed",
  "cancelled",
  "abandoned",
];

export const terminalAttemptStates: readonly AttemptState[] = [
  "succeeded",
  "failed",
  "cancelled",
];

export type Assignment = Readonly<{
  projectId: string;
  assignmentId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  owner: string;
  role: string;
  workflow: string;
  leaseId: string;
  fencingToken: number;
  processIdentity: string;
  /** Hard cap on attempts. Reaching it stops automatic retry. */
  maxAttempts: number;
  /** Cancellation is pending while a start is still resolving its run ID. */
  cancelRequested: boolean;
  state: AssignmentState;
  stateReason: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type Attempt = Readonly<{
  projectId: string;
  assignmentId: string;
  attemptNo: number;
  runId: string | null;
  runKey: string;
  state: AttemptState;
  stateReason: string | null;
  startedAt: string;
  endedAt: string | null;
}>;

export interface AttemptStore {
  transaction<T>(work: () => T): T;
  getAssignment(
    projectId: string,
    assignmentId: string,
  ): Assignment | undefined;
  findAssignmentByTask(
    projectId: string,
    seshId: string,
    planRevision: number,
    taskId: string,
  ): Assignment | undefined;
  insertAssignment(assignment: Assignment): void;
  setAssignmentState(
    projectId: string,
    assignmentId: string,
    state: AssignmentState,
    reason: string | null,
    updatedAt: string,
  ): void;
  requestCancellation(
    projectId: string,
    assignmentId: string,
    updatedAt: string,
  ): boolean;
  attempts(projectId: string, assignmentId: string): Attempt[];
  getAttempt(
    projectId: string,
    assignmentId: string,
    attemptNo: number,
  ): Attempt | undefined;
  insertAttempt(attempt: Attempt): void;
  bindAttemptRun(
    projectId: string,
    assignmentId: string,
    attemptNo: number,
    runId: string,
  ): void;
  setAttemptState(
    projectId: string,
    assignmentId: string,
    attemptNo: number,
    state: AttemptState,
    reason: string | null,
    endedAt: string | null,
  ): void;
}

/** The scheduler boundary this task dispatches through. One owner, no second. */
export interface AttemptScheduler {
  start(intent: RunIntent): Promise<StartOutcome>;
  cancel(projectId: string, runId: string, reason: string): Promise<RunRecord>;
  read(projectId: string, runId: string): RunRecord;
}

/** The lease authority from the workspace boundary. */
export interface LeaseAuthority {
  authorizes(
    projectId: string,
    leaseId: string,
    fencingToken: number,
    processIdentity: string,
  ): boolean;
}

/**
 * Observes whether a recorded process is still running. `null` means unknown,
 * which must never be read as gone: an expired lease plus an unknown process
 * is not evidence that work has stopped.
 */
export type ProcessProbe = (processIdentity: string) => boolean | null;
