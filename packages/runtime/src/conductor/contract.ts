import type { GoalContent, PlanContract, Scope } from "@flock/domain";

export type ConductorErrorCode =
  | "invalid_input"
  | "invalid_proposal"
  | "needs_decision"
  | "not_found"
  | "unauthorized";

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
