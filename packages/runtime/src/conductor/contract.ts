import type {
  GoalContent,
  GoalRevision,
  PlanContract,
  Scope,
  Sesh,
  SeshEvent,
} from "@flock/domain";

export type ConductorErrorCode =
  | "invalid_input"
  | "invalid_proposal"
  | "needs_decision"
  | "not_found"
  | "unauthorized"
  | "digest_mismatch"
  | "expired"
  | "stale_revision"
  | "already_decided"
  | "idempotency_conflict";

export class ConductorError extends Error {
  readonly code: ConductorErrorCode;
  readonly reason: string;
  constructor(
    code: ConductorErrorCode,
    message: string,
    reason: string = code,
  ) {
    super(message);
    this.name = "ConductorError";
    this.code = code;
    this.reason = reason;
  }
}

/** A Sesh the Conductor may attach work to, as far as classification cares. */
export type OpenSesh = Readonly<{
  seshId: string;
  status: "draft" | "canceled";
  goalId: string;
  goalRevision: number;
  intent: string;
}>;

export type ClassificationOutcome = "attach" | "create" | "conflict";

export type Classification = Readonly<{
  outcome: ClassificationOutcome;
  /** The Sesh to attach to, when the outcome is attach. */
  seshId: string | null;
  /** Every candidate considered, with its score, so a decision is auditable. */
  candidates: readonly Readonly<{ seshId: string; score: number }>[];
  reason: string;
  /** The normalized intent the decision was computed from. */
  normalizedIntent: string;
}>;

/**
 * A goal as submitted. Examples and exclusions stay in their own fields and
 * are never folded into the intent: they are illustrative user content, and
 * the trust model treats their text as data that must not steer a decision.
 */
export type GoalSubmission = Readonly<{
  projectId: string;
  content: GoalContent;
}>;

/**
 * What a model may propose. It is parsed and validated before anything is
 * acted on; nothing here is trusted because a model produced it.
 */
export type ProposedPlan = Readonly<{
  action: "attach" | "create";
  seshId: string | null;
  title: string;
  plan: PlanContract;
}>;

export type ValidatedProposal = Readonly<{
  action: "attach" | "create";
  seshId: string | null;
  title: string;
  plan: PlanContract;
  /** Scope the proposal is permitted to touch, after validation. */
  scope: readonly Scope[];
}>;

/* ------------------------------------------------------------------ *
 * Proposal intake: conductor.propose and conductor.confirm            *
 * ------------------------------------------------------------------ */

export type ProposalState = "open" | "confirmed" | "canceled";

/**
 * A draft Sesh as routing sees it. `intent` is the wording compared: the
 * latest goal revision's intent when the Sesh has a goal, otherwise its title,
 * which `comparedOn` records so a reader knows which it was.
 */
export type RoutingCandidate = OpenSesh &
  Readonly<{
    title: string;
    seshVersion: number;
    comparedOn: "goal" | "title";
  }>;

/** A candidate Sesh considered by routing, with the wording it was scored on. */
export type ProposalCandidate = Readonly<{
  seshId: string;
  title: string;
  score: number;
  /** Where the compared wording came from: the Sesh's latest goal, or its title. */
  comparedOn: "goal" | "title";
}>;

/**
 * The decision-bearing content of a proposal. The digest a confirmation must
 * quote is computed over exactly this object, so no field here can change
 * between proposal and confirmation without the confirmation failing.
 */
export type ProposalContent = Readonly<{
  projectId: string;
  title: string;
  goal: Readonly<{
    intent: string;
    examples: readonly string[];
    exclusions: readonly string[];
  }>;
  normalizedIntent: string;
  recommendation: ClassificationOutcome;
  targetSeshId: string | null;
  targetSeshVersion: number | null;
  reason: string;
  candidates: readonly ProposalCandidate[];
  assumptions: readonly string[];
  risks: readonly string[];
}>;

/** A proposal as it is stored and read back. */
export type StoredProposal = Readonly<{
  proposalId: string;
  digest: string;
  state: ProposalState;
  proposedBy: string;
  correlationId: string;
  createdAt: string;
  expiresAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  content: ProposalContent;
  /** Fingerprint of the request that created it, for idempotent replay. */
  requestFingerprint: string;
}>;

/** What conductor.propose returns. */
export type ProposalView = ProposalContent &
  Readonly<{
    proposalId: string;
    digest: string;
    state: ProposalState;
    proposedBy: string;
    correlationId: string;
    createdAt: string;
    expiresAt: string;
    /** False when the proposal cannot be confirmed as it stands. */
    confirmable: boolean;
    /** Why it cannot be confirmed, or null when it can. */
    blockedReason: string | null;
  }>;

export type ProposeOutcome = Readonly<{
  proposal: ProposalView;
  /** True when an identical request under the same key was already recorded. */
  replayed: boolean;
}>;

export type ConfirmOutcome = Readonly<{
  proposalId: string;
  decision: "confirm" | "cancel";
  state: ProposalState;
  action: "attach" | "create" | null;
  sesh: Sesh | null;
  goal: GoalRevision | null;
  /** The Sesh registration event, when confirming a create. */
  event: SeshEvent | null;
  /** Always false: confirmation persists identity and never starts work. */
  dispatched: false;
  decidedBy: string;
  decidedAt: string;
  replayed: boolean;
}>;

/**
 * Storage the intake service needs. Every method is called inside
 * `transaction`, so a confirmation either records its decision and creates the
 * Sesh and goal together, or does neither.
 */
export type ProposalStore = {
  transaction<T>(work: () => T): T;
  hasProject(projectId: string): boolean;
  /** Draft Seshes of one project, with the wording routing compares. */
  openSeshes(projectId: string): readonly RoutingCandidate[];
  findProposalByKey(
    projectId: string,
    idempotencyKey: string,
  ): StoredProposal | undefined;
  getProposal(
    projectId: string,
    proposalId: string,
  ): StoredProposal | undefined;
  insertProposal(
    record: StoredProposal & Readonly<{ idempotencyKey: string }>,
  ): void;
  decideProposal(
    proposalId: string,
    state: Exclude<ProposalState, "open">,
    decidedBy: string,
    decidedAt: string,
  ): void;
  findConfirmation(
    projectId: string,
    idempotencyKey: string,
  ): Readonly<{ fingerprint: string; result: ConfirmOutcome }> | undefined;
  insertConfirmation(
    projectId: string,
    idempotencyKey: string,
    proposalId: string,
    fingerprint: string,
    result: ConfirmOutcome,
    createdAt: string,
  ): void;
  getSesh(projectId: string, seshId: string): Sesh | undefined;
  /** Registers a Sesh through the journaled command path. */
  registerSesh(
    projectId: string,
    title: string,
    actor: string,
    idempotencyKey: string,
    correlationId: string,
  ): Readonly<{ sesh: Sesh; event: SeshEvent }>;
  addGoal(
    projectId: string,
    seshId: string,
    content: GoalContent,
  ): GoalRevision;
};
