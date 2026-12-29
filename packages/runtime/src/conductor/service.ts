import type { Scope } from "@flock/domain";
import { classifyGoal } from "./classify.ts";
import { validateProposal } from "./proposal.ts";
import {
  ConductorError,
  type Classification,
  type GoalSubmission,
  type OpenSesh,
  type ValidatedProposal,
} from "./contract.ts";

/** Supplies the Seshes classification may consider, scoped to one project. */
export type SeshDirectory = (projectId: string) => readonly OpenSesh[];

/** Dispatches validated work. Only ever called with a validated proposal. */
export type Dispatcher = (
  proposal: ValidatedProposal,
  submission: GoalSubmission,
) => Promise<void>;

export function conductorService(
  directory: SeshDirectory,
  dispatch: Dispatcher,
) {
  return {
    /**
     * The deterministic first pass. It reads only the intent, never the
     * examples or exclusions, and consults no model. Its result is reproducible
     * and auditable before anything else happens.
     */
    classify(submission: GoalSubmission): Classification {
      if (
        !submission ||
        typeof submission.projectId !== "string" ||
        !submission.projectId
      ) {
        throw new ConductorError("invalid_input", "A goal needs a project");
      }
      return classifyGoal(
        submission.content?.intent,
        directory(submission.projectId),
      );
    },

    /**
     * Validate a model's proposal and dispatch it. Every refusal happens before
     * dispatch, so invalid model output never reaches the scheduler. A
     * classification conflict is a decision for a person and is not resolved
     * by asking a model again.
     */
    async act(
      submission: GoalSubmission,
      classification: Classification,
      raw: unknown,
      authorizedScope: readonly Scope[],
    ): Promise<ValidatedProposal> {
      if (classification.outcome === "conflict") {
        throw new ConductorError(
          "needs_decision",
          `Ambiguous goal: ${classification.reason}`,
          "classification_conflict",
        );
      }
      const seshes = directory(submission.projectId);
      const proposal = validateProposal(raw, { seshes, authorizedScope });

      // The model may not overturn the deterministic classification: it fills
      // in a plan for the decision already made, it does not remake it.
      if (proposal.action !== classification.outcome) {
        throw new ConductorError(
          "invalid_proposal",
          `Proposal action ${proposal.action} contradicts classification ${classification.outcome}`,
          "contradicts_classification",
        );
      }
      if (
        classification.outcome === "attach" &&
        proposal.seshId !== classification.seshId
      ) {
        throw new ConductorError(
          "invalid_proposal",
          "Proposal attaches to a different Sesh than the classification chose",
          "attaches_elsewhere",
        );
      }

      await dispatch(proposal, submission);
      return proposal;
    },
  };
}
