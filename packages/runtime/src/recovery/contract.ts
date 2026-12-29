import type { ActionRecord } from "../policy/contract.ts";
import type { RunRecord } from "../scheduler/contract.ts";
import type { ApprovalRequest } from "../signals/contract.ts";
import type { Assignment, Attempt } from "../attempts/contract.ts";

// Startup reconciliation. A crash leaves durable state that no longer matches
// the world: a run whose dispatch was never confirmed, an external action with
// an intent but no receipt, an attempt whose owner is gone, an approval whose
// deadline passed while nothing was running. Recovery settles only what can be
// observed and turns everything else into an explicit, blocking uncertainty.
// It never performs an external effect and never completes anything itself.

export type RecoveryErrorCode = "invalid_input" | "not_found" | "uncertain";

export class RecoveryError extends Error {
  readonly code: RecoveryErrorCode;
  readonly reason: string;
  constructor(code: RecoveryErrorCode, message: string, reason: string = code) {
    super(message);
    this.name = "RecoveryError";
    this.code = code;
    this.reason = reason;
  }
}

/**
 * What kind of unfinished business was found.
 * - run_dispatch_unconfirmed: a crash around launch. Whether the scheduler
 *   ever received the run is unknown until it is asked.
 * - run_cancel_unresolved: a cancel whose outcome was never established.
 * - action_without_receipt: a crash after the intent was recorded. The effect
 *   may or may not have happened; only the caller can retry it.
 * - attempt_in_flight: an attempt recorded as live by a process that is no
 *   longer this one.
 * - attempt_orphaned: an attempt still recorded as live under an assignment
 *   that has already ended. A state nothing can act on, left by a crash
 *   between the two writes that end them.
 * - approval_overdue: a decision deadline that passed while nothing ran.
 * - lease_expired: a write lease past its expiry, possibly with work in it.
 */
export type FindingKind =
  | "run_dispatch_unconfirmed"
  | "run_cancel_unresolved"
  | "action_without_receipt"
  | "attempt_in_flight"
  | "attempt_orphaned"
  | "approval_overdue"
  | "lease_expired";

/** How a finding was left. Nothing is ever reported as settled on a guess. */
export type Disposition =
  | "settled"
  | "uncertain"
  | "needs_decision"
  | "unchanged";

export type Finding = Readonly<{
  kind: FindingKind;
  /** The durable row this concerns, for an operator to look up. */
  subject: string;
  detail: string;
  /**
   * True when work in this project must not start until a person or a further
   * observation resolves it.
   */
  blocking: boolean;
}>;

export type Resolution = Readonly<{
  finding: Finding;
  disposition: Disposition;
  detail: string;
}>;

export type RecoveryReport = Readonly<{
  projectId: string;
  observedAt: string;
  resolutions: readonly Resolution[];
  /** Findings still blocking after recovery ran. */
  outstanding: readonly Finding[];
  ready: boolean;
}>;

/** A lease as recovery needs to see it, without the worktree boundary. */
export type LeaseSummary = Readonly<{
  projectId: string;
  leaseId: string;
  seshId: string;
  taskId: string;
  owner: string;
  worktreePath: string;
  processIdentity: string;
  expiresAt: string;
}>;

/**
 * Read-only scans across the durable boundaries. Recovery writes only through
 * the services that own each boundary, never directly.
 */
export interface RecoveryStore {
  /** Runs that are neither confirmed-and-terminal nor cleanly at rest. */
  unsettledRuns(projectId: string): RunRecord[];
  /** Actions with an intent recorded and no receipt written. */
  unsettledActions(projectId: string): ActionRecord[];
  /** Attempts recorded as live, with the assignment that owns them. */
  liveAttempts(
    projectId: string,
  ): Readonly<{ assignment: Assignment; attempt: Attempt }>[];
  /** Pending approval requests whose deadline is at or before `nowIso`. */
  overdueApprovals(projectId: string, nowIso: string): ApprovalRequest[];
  /** Unreleased leases whose expiry is at or before `nowIso`. */
  expiredLeases(projectId: string, nowIso: string): LeaseSummary[];
}

/** The scheduler boundary's reconcile entry points. */
export interface SchedulerRecovery {
  reconcile(projectId: string, runKey: string): Promise<RunRecord>;
  reconcileCancel(projectId: string, runId: string): Promise<RunRecord>;
}

/** The attempt boundary's survivor reconciliation. */
export interface AttemptRecovery {
  settle(
    projectId: string,
    assignmentId: string,
    attemptNo: number,
    state: "succeeded" | "failed" | "cancelled",
    reason: string | null,
  ): Attempt;
  reconcileSurvivor(
    projectId: string,
    assignmentId: string,
  ): Readonly<{ assignment: Assignment; reclaimed: boolean }>;
}

/** The approval boundary's deadline sweep. */
export interface SignalRecovery {
  expire(projectId: string): ApprovalRequest[];
}
