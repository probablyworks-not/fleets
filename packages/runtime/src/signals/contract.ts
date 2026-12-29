// Approval signals for work that must pause until a person decides. A request
// is raised before any gated effect is performed, and the effect runs only
// while the request is approved and that approval is still valid. Signals are
// recorded whatever their disposition, so a refused, duplicated or early
// delivery is visible afterwards rather than silently discarded.

export type SignalErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "stale"
  | "not_approved"
  | "expired";

export class SignalError extends Error {
  readonly code: SignalErrorCode;
  readonly reason: string;
  constructor(code: SignalErrorCode, message: string, reason: string = code) {
    super(message);
    this.name = "SignalError";
    this.code = code;
    this.reason = reason;
  }
}

export type RequestState =
  | "pending"
  | "approved"
  | "declined"
  | "timed_out"
  | "cancelled";

export const terminalRequestStates: readonly RequestState[] = [
  "approved",
  "declined",
  "timed_out",
  "cancelled",
];

/**
 * One pending decision. `requestKey` is the caller's idempotency key: raising
 * the same request twice returns the first record instead of asking a person
 * the same question again.
 *
 * `contractVersion` pins the plan revision the question was asked about. A
 * signal carrying a different version is stale: the work changed after the
 * person was asked, so their answer is not an answer to this question.
 */
export type ApprovalRequest = Readonly<{
  projectId: string;
  requestId: string;
  requestKey: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  assignmentId: string | null;
  operation: string;
  /** Digest of the canonical target, so an approval cannot be reaimed. */
  targetDigest: string;
  contractVersion: number;
  summary: string;
  requestedBy: string;
  createdAt: string;
  /** Deadline for a decision. Past it the request times out, still unapproved. */
  expiresAt: string;
  /** How long an approval authorizes the effect once it is given. */
  validForSeconds: number;
  state: RequestState;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
  /** Set when approved: after this the approval no longer authorizes anything. */
  validUntil: string | null;
}>;

export type SignalKind = "approve" | "decline" | "cancel";

/**
 * What happened to a delivered signal.
 * - applied: it decided the request.
 * - duplicate: the same signal key was already recorded; no second effect.
 * - early: no request existed yet. Retained for the record, never applied.
 * - stale: the contract version did not match the question that was asked.
 * - refused: the request was already decided, or the deadline had passed.
 */
export type SignalDisposition =
  | "applied"
  | "duplicate"
  | "early"
  | "stale"
  | "refused";

export type Signal = Readonly<{
  projectId: string;
  signalId: string;
  /** Dedup key. One effective delivery per key, forever. */
  signalKey: string;
  requestKey: string;
  requestId: string | null;
  kind: SignalKind;
  actor: string;
  contractVersion: number;
  receivedAt: string;
  disposition: SignalDisposition;
  note: string | null;
}>;

export interface SignalStore {
  transaction<T>(work: () => T): T;
  getRequest(projectId: string, requestId: string): ApprovalRequest | undefined;
  findRequestByKey(
    projectId: string,
    requestKey: string,
  ): ApprovalRequest | undefined;
  insertRequest(request: ApprovalRequest): void;
  settleRequest(
    projectId: string,
    requestId: string,
    state: RequestState,
    decidedBy: string | null,
    reason: string | null,
    decidedAt: string,
    validUntil: string | null,
  ): void;
  /** Pending requests whose deadline is at or before `dueBy`. */
  dueRequests(projectId: string, dueBy: string): ApprovalRequest[];
  getSignalByKey(projectId: string, signalKey: string): Signal | undefined;
  insertSignal(signal: Signal): void;
  signals(projectId: string, requestKey: string): Signal[];
}
