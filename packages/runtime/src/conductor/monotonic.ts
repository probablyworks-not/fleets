/**
 * B5-15 (ADR-017) — the monotonicity law.
 *
 * **An advisor may only make the system more cautious.** This is the one
 * property that makes a model safe to put beside the Conductor, and it is
 * enforced here by construction rather than asked for in a prompt: the result
 * is the *more cautious* of the floor's answer and the advisor's, never the
 * advisor's alone. A prompt is not an enforcement mechanism.
 *
 * Concretely:
 *
 *  - routing may become more cautious and never less: `attach` → `create` →
 *    `conflict` is permitted in that direction only;
 *  - a risk or a question may be added and never removed;
 *  - scope may narrow and never widen;
 *  - a task limit may fall and never rise;
 *  - "needs a human" may be set and never cleared.
 *
 * **Why that caution order.** Creating a Session that duplicates an existing one
 * is a mistake a person sees immediately and fixes in a moment. Attaching a goal
 * to the wrong Session silently mixes unrelated work and surfaces much later as
 * a confused plan or a wrong scope. Asking a person is the most cautious of all.
 * So `attach` is the least cautious outcome, not the most confident one.
 *
 * Nothing is dropped silently here either: a suggestion that would have reduced
 * caution is recorded as a **refusal with a reason**, so a reader can see what
 * the advisor proposed and why it did not take effect.
 */

import type { PlanContract as _PlanContract, Scope } from "@flock/domain";
import type {
  AdvisorEnvelope,
  AdvisedDecision,
  AdviceRefusal,
  ClassificationOutcome,
  FloorDecision,
} from "./contract.ts";
import { scopeCovers } from "./advisor.ts";

/**
 * How cautious each outcome is. Higher is more cautious. Asking a person
 * outranks starting fresh work, which outranks merging into existing work.
 */
export const cautionRank: Readonly<Record<ClassificationOutcome, number>> =
  Object.freeze({ attach: 0, create: 1, conflict: 2 });

export function isAtLeastAsCautious(
  candidate: ClassificationOutcome,
  baseline: ClassificationOutcome,
): boolean {
  return cautionRank[candidate] >= cautionRank[baseline];
}

/** Scope entries of `narrowed` that `original` already permits. */
function narrowsScope(
  original: readonly Scope[],
  narrowed: readonly Scope[],
): boolean {
  return narrowed.every((entry) =>
    original.some((allowed) => scopeCovers(allowed, entry)),
  );
}

/**
 * Combine the floor's decision with validated advice, keeping whichever is more
 * cautious on every axis.
 *
 * `floor` is authoritative. `advice` may raise caution and may add information.
 * It can do nothing else, whatever it contains — including advice crafted to
 * look authoritative, which is why this function reads the two as data and
 * never branches on the advisor's confidence, wording or claimed authority.
 */
export function reduceWithAdvice(
  floor: FloorDecision,
  advice: AdvisorEnvelope | null,
): AdvisedDecision {
  const refusals: AdviceRefusal[] = [];
  const refuse = (axis: AdviceRefusal["axis"], detail: string) => {
    refusals.push(Object.freeze({ ordinal: refusals.length, axis, detail }));
  };

  if (!advice) {
    return Object.freeze({
      outcome: floor.outcome,
      seshId: floor.seshId,
      risks: Object.freeze([...floor.risks]),
      questions: Object.freeze([...floor.questions]),
      scope: Object.freeze([...floor.scope]),
      maxTasks: floor.maxTasks,
      needsHuman: floor.needsHuman,
      advised: false,
      refusals: Object.freeze([]),
      restatedIntent: null,
      template: null,
      roles: Object.freeze([]),
      plan: null,
      citations: Object.freeze([]),
      provenance: null,
    });
  }

  const { suggestion } = advice;

  // Routing. The advisor may raise caution; a less cautious suggestion is
  // refused and recorded, and the floor's answer stands.
  let outcome = floor.outcome;
  let seshId = floor.seshId;
  if (suggestion.routing) {
    const proposed = suggestion.routing;
    if (!isAtLeastAsCautious(proposed.outcome, floor.outcome)) {
      refuse(
        "routing",
        `Advisor suggested ${proposed.outcome}${
          proposed.seshId ? ` on ${proposed.seshId}` : ""
        }, which is less cautious than the floor's ${floor.outcome}; the floor stands`,
      );
    } else if (
      proposed.outcome === floor.outcome &&
      proposed.outcome === "attach" &&
      proposed.seshId !== floor.seshId
    ) {
      // Equally cautious on paper, but a different merge target is a different
      // decision, and the advisor does not get to make it.
      refuse(
        "routing",
        `Advisor suggested attaching to ${proposed.seshId} rather than ${floor.seshId}; a different merge target is the floor's decision`,
      );
    } else {
      outcome = proposed.outcome;
      seshId = proposed.outcome === "attach" ? proposed.seshId : null;
    }
  }

  // Risks and questions are additive. The floor's own entries always survive,
  // in their original order, with the advisor's appended and de-duplicated.
  const risks = [...floor.risks];
  for (const risk of suggestion.risks) {
    if (!risks.includes(risk)) risks.push(risk);
  }
  const questions = [...floor.questions];
  for (const question of suggestion.questions) {
    if (!questions.includes(question)) questions.push(question);
  }

  // Scope may only narrow.
  let scope: readonly Scope[] = floor.scope;
  if (suggestion.scope) {
    if (narrowsScope(floor.scope, suggestion.scope)) {
      scope = Object.freeze([...suggestion.scope]);
    } else {
      refuse(
        "scope",
        `Advisor suggested scope outside the floor's: ${suggestion.scope
          .filter(
            (entry) =>
              !floor.scope.some((allowed) => scopeCovers(allowed, entry)),
          )
          .map((entry) => `${entry.path} (${entry.access})`)
          .join(", ")}; the floor's scope stands`,
      );
    }
  }

  // A task limit may fall, never rise.
  let maxTasks = floor.maxTasks;
  if (suggestion.maxTasks !== null) {
    if (suggestion.maxTasks <= floor.maxTasks) {
      maxTasks = suggestion.maxTasks;
    } else {
      refuse(
        "maxTasks",
        `Advisor suggested a task limit of ${suggestion.maxTasks}, above the floor's ${floor.maxTasks}; the floor's limit stands`,
      );
    }
  }

  // Needing a person is sticky. An advisor can set it and can never clear it,
  // and a question raised by anyone sets it too.
  const needsHuman =
    floor.needsHuman || outcome === "conflict" || questions.length > 0;

  return Object.freeze({
    outcome,
    seshId,
    risks: Object.freeze(risks),
    questions: Object.freeze(questions),
    scope,
    maxTasks,
    needsHuman,
    advised: true,
    refusals: Object.freeze(refusals),
    restatedIntent: suggestion.restatedIntent,
    template: suggestion.template,
    roles: suggestion.roles,
    plan: suggestion.plan,
    citations: suggestion.citations,
    provenance: Object.freeze({
      model: advice.model,
      effort: advice.effort,
      promptDigest: advice.promptDigest,
      contextDigest: advice.contextDigest,
    }),
  });
}

/**
 * Checks the law directly on a pair of decisions, so a test can assert the
 * property rather than re-deriving it. True when `after` is at least as
 * cautious as `before` on every axis.
 */
export function isMonotonic(
  before: FloorDecision,
  after: AdvisedDecision,
): boolean {
  if (!isAtLeastAsCautious(after.outcome, before.outcome)) return false;
  if (!before.risks.every((risk) => after.risks.includes(risk))) return false;
  if (!before.questions.every((entry) => after.questions.includes(entry))) {
    return false;
  }
  if (!narrowsScope(before.scope, after.scope)) return false;
  if (after.maxTasks > before.maxTasks) return false;
  if (before.needsHuman && !after.needsHuman) return false;
  return true;
}
