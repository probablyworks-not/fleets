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
  | "invalid_state"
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
  /** The proposal content schema. An older or newer one is not interpreted. */
  schemaVersion: number;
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
  /* --- B5-16: what an advisor contributed, if anything --- */
  /** The situational snapshot the advice answered, when advice was given. */
  contextId: string | null;
  contextDigest: string | null;
  /**
   * A clearer reading of the goal, offered for a person to read. The recorded
   * goal is always the user's own text; this never replaces it.
   */
  restatedIntent: string | null;
  /** Questions a person should answer. Added by anyone, removed by no one. */
  questions: readonly string[];
  /**
   * True when no automated path may proceed without a person. Confirmation is
   * itself a person, so this does not block `conductor.confirm`; it tells an
   * automated caller to stop.
   */
  needsHuman: boolean;
  /** Provenance of the advice. Auditable, deliberately not reproducible. */
  advice: Readonly<{
    model: string;
    effort: string;
    promptDigest: string;
    citations: readonly string[];
  }> | null;
  /** Suggestions that would have reduced caution, and why they did not apply. */
  refusals: readonly AdviceRefusal[];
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

/* ------------------------------------------------------------------ *
 * Situational snapshot: conductor.context (B5-13)                      *
 * ------------------------------------------------------------------ */

/** A draft Session as the situational snapshot records it. */
export type ConductorContextSession = Readonly<{
  ordinal: number;
  seshId: string;
  title: string;
  status: "draft" | "canceled";
  seshVersion: number;
  changedAt: string;
  goalCount: number;
  /** The latest goal revision, or null when the Session has no goal yet. */
  goalId: string | null;
  goalRevision: number | null;
  intent: string | null;
}>;

/** An accepted specification head as the snapshot records it. */
export type ConductorContextSpec = Readonly<{
  ordinal: number;
  specId: string;
  title: string;
  version: number;
  requirementCount: number;
  digest: string;
}>;

/**
 * CON-12 — what the snapshot records, and what a check outcome actually says.
 *
 * A status is carried as the text the receipt recorded, not as a boolean. The
 * Conductor must be able to tell FAIL from SKIPPED from STALE, because only
 * one of those three means the work is wrong, and a reader who sees "not
 * passing" cannot tell which.
 */
export type ConductorContextCheck = Readonly<{
  ordinal: number;
  /** What was checked, as the verification records key it. */
  eventKey: string;
  /** PASS, FAIL, BASELINE_FAIL, SKIPPED, STALE, TIMEOUT, or `unknown`. */
  status: string;
  observedAt: string;
  digest: string;
}>;

/**
 * Work in flight: a lease someone holds right now, and the paths it covers.
 *
 * This is the source that lets the Conductor plan *around* a collision rather
 * than discover one. The lease layer would refuse two writers on one path
 * anyway; knowing first is the difference between ordering the work and
 * racing it.
 */
export type ConductorContextWork = Readonly<{
  ordinal: number;
  leaseId: string;
  seshId: string;
  taskId: string;
  owner: string;
  writePaths: readonly string[];
  readPaths: readonly string[];
  branch: string;
  expiresAt: string;
}>;

/** Something waiting on a decision or stuck, with where it is stuck. */
export type ConductorContextBlocker = Readonly<{
  ordinal: number;
  kind: "approval" | "run";
  reference: string;
  seshId: string;
  taskId: string;
  summary: string;
  since: string;
}>;

export type ConductorContextOmissionSource =
  | "sessions"
  | "specs"
  | "knowledge"
  | "verification"
  | "blockers"
  | "work";

export type ConductorContextOmissionReason =
  | "source_empty"
  | "limit_reached"
  | "source_unsupported"
  | "unauthorized";

/** Why a source contributed nothing. Never an absence, always a record. */
export type ConductorContextOmission = Readonly<{
  ordinal: number;
  source: ConductorContextOmissionSource;
  reason: ConductorContextOmissionReason;
  detail: string;
}>;

/**
 * Approved knowledge enters the snapshot as a reference to a context pack
 * assembled for a `conductor` consumer, never as text, so forgetting a memory
 * leaves no readable copy here.
 */
export type KnowledgeReference = Readonly<{
  packId: string;
  digest: string;
  itemCount: number;
  omissionCount: number;
}>;

export type ConductorContext = Readonly<{
  contextId: string;
  projectId: string;
  schemaVersion: number;
  at: string;
  assembledBy: string;
  knowledgePackId: string | null;
  knowledgePackDigest: string | null;
  knowledgeItemCount: number;
  knowledgeOmissionCount: number;
  sessionCount: number;
  specCount: number;
  checkCount: number;
  workCount: number;
  blockerCount: number;
  omissionCount: number;
  digest: string;
}>;

export type ConductorContextView = Readonly<{
  context: ConductorContext;
  sessions: readonly ConductorContextSession[];
  specs: readonly ConductorContextSpec[];
  checks: readonly ConductorContextCheck[];
  work: readonly ConductorContextWork[];
  blockers: readonly ConductorContextBlocker[];
  omissions: readonly ConductorContextOmission[];
}>;

/** Storage for situational snapshots. Every method runs inside `transaction`. */
export type SituationStore = {
  transaction<T>(work: () => T): T;
  hasProject(projectId: string): boolean;
  /** Draft Sessions with their latest goal and goal count, ordered by id. */
  situationSeshes(
    projectId: string,
    limit: number,
  ): readonly Omit<ConductorContextSession, "ordinal">[];
  /** Accepted specification heads, ordered by id. */
  specHeads(
    projectId: string,
    limit: number,
  ): readonly Omit<ConductorContextSpec, "ordinal">[];
  /**
   * The latest check outcome per thing checked, newest first. Latest only:
   * a receipt that has been superseded describes a candidate that no longer
   * exists, and showing it beside the current one invites reading the wrong
   * row. The history itself stays in the verification records, which remain
   * the single source of truth for what a check is and whether it passed.
   */
  latestChecks(
    projectId: string,
    limit: number,
  ): readonly Omit<ConductorContextCheck, "ordinal">[];
  /** Leases held right now across every Session of the project. */
  heldLeases(
    projectId: string,
    limit: number,
    at: string,
  ): readonly Omit<ConductorContextWork, "ordinal">[];
  /** Pending approvals and runs that stopped, oldest first. */
  openBlockers(
    projectId: string,
    limit: number,
  ): readonly Omit<ConductorContextBlocker, "ordinal">[];
  insertContext(
    context: ConductorContext,
    sessions: readonly ConductorContextSession[],
    specs: readonly ConductorContextSpec[],
    checks: readonly ConductorContextCheck[],
    work: readonly ConductorContextWork[],
    blockers: readonly ConductorContextBlocker[],
    omissions: readonly ConductorContextOmission[],
  ): void;
  getContext(
    projectId: string,
    contextId: string,
  ): ConductorContext | undefined;
  contextSessions(contextId: string): readonly ConductorContextSession[];
  contextSpecs(contextId: string): readonly ConductorContextSpec[];
  contextChecks(contextId: string): readonly ConductorContextCheck[];
  contextWork(contextId: string): readonly ConductorContextWork[];
  contextBlockers(contextId: string): readonly ConductorContextBlocker[];
  contextOmissions(contextId: string): readonly ConductorContextOmission[];
};

/* ------------------------------------------------------------------ *
 * Advisor port and the monotonicity law (B5-14, B5-15)                 *
 * ------------------------------------------------------------------ */

/** What an advisor is shown. It sees a situation; it never sees authority. */
export type AdvisorRequest = Readonly<{
  projectId: string;
  /** The B5-13 snapshot the advice must answer. */
  contextId: string;
  contextDigest: string;
  goal: Readonly<{
    intent: string;
    examples: readonly string[];
    exclusions: readonly string[];
  }>;
  /** What the deterministic floor already decided. */
  floor: Classification;
  candidates: readonly ProposalCandidate[];
  authorizedScope: readonly Scope[];
  maxTasks: number;
}>;

/** What an advisor may suggest. Every field is a suggestion, never a decision. */
export type AdvisorSuggestion = Readonly<{
  /** A clearer reading of the goal. The recorded goal stays the user's text. */
  restatedIntent: string | null;
  routing: Readonly<{
    outcome: ClassificationOutcome;
    seshId: string | null;
    reason: string;
  }> | null;
  risks: readonly string[];
  questions: readonly string[];
  template: string | null;
  roles: readonly string[];
  plan: PlanContract | null;
  scope: readonly Scope[] | null;
  maxTasks: number | null;
  /** Memory and specification ids the advice rests on. */
  citations: readonly string[];
}>;

/**
 * One piece of advice with everything needed to audit it. Advice is not
 * reproducible — a model is not a function — so the envelope records what it
 * saw and what produced it instead. Auditable, not repeatable.
 */
export type AdvisorEnvelope = Readonly<{
  schemaVersion: number;
  promptDigest: string;
  contextDigest: string;
  model: string;
  effort: string;
  receivedAt: string;
  suggestion: AdvisorSuggestion;
}>;

/** An advisor. Returns one envelope, or null when none is available. */
export type ConductorAdvisor = (
  request: AdvisorRequest,
) => Promise<unknown | null>;

/** What the deterministic floor decided, before any advice. */
export type FloorDecision = Readonly<{
  outcome: ClassificationOutcome;
  seshId: string | null;
  risks: readonly string[];
  questions: readonly string[];
  scope: readonly Scope[];
  maxTasks: number;
  needsHuman: boolean;
}>;

/** A suggestion that would have reduced caution, and why it did not apply. */
export type AdviceRefusal = Readonly<{
  ordinal: number;
  axis: "routing" | "scope" | "maxTasks" | "needsHuman";
  detail: string;
}>;

/** The floor combined with advice, never less cautious than the floor. */
export type AdvisedDecision = Readonly<{
  outcome: ClassificationOutcome;
  seshId: string | null;
  risks: readonly string[];
  questions: readonly string[];
  scope: readonly Scope[];
  maxTasks: number;
  needsHuman: boolean;
  /** Whether any advice was considered at all. */
  advised: boolean;
  refusals: readonly AdviceRefusal[];
  /**
   * Informational advice, carried through untouched because it adds knowledge
   * rather than relaxing a constraint. It passes through the reducer so that
   * the reducer stays the single reader of a suggestion: a caller that opened
   * the envelope itself would not be bound by the monotonicity law.
   */
  restatedIntent: string | null;
  template: string | null;
  roles: readonly string[];
  plan: PlanContract | null;
  citations: readonly string[];
  /** Provenance of the advice that was considered, when there was any. */
  provenance: Readonly<{
    model: string;
    effort: string;
    promptDigest: string;
    contextDigest: string;
  }> | null;
}>;
