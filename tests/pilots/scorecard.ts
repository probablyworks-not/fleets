/**
 * B5-10 — the pilot scorecard.
 *
 * What this measures, and what it deliberately does not:
 *
 * **Measured.** Whether the context assembled for a task carries the approved
 * knowledge that would have prevented the recorded failure, and whether it keeps
 * out everything that must not reach a task — candidate, rejected, superseded,
 * revoked, expired, another project's, and both sides of an unresolved
 * equal-authority conflict. Also the budget actually consumed and every omission
 * with its reason.
 *
 * **Not measured, and reported as missing rather than estimated.** Task pass
 * rate, number of user corrections, wall-clock time and model usage. Each needs
 * live agent execution through B5-01..B5-04 and usage metrics from B5-09, none
 * of which exist; provider dispatch is gated behind B4. No figure for any of
 * them is produced here, and none is inferred from the figures that are.
 *
 * The control arm is a pack assembled with memory withheld, which is what a
 * cold Sesh gets today. The comparison is therefore between "the knowledge
 * reaches the task" and "it does not" — a selection result, not an outcome
 * result. Calling it a productivity saving would be inventing one.
 */

import type { ContextPackView } from "@flock/domain";

export type ArmScore = Readonly<{
  arm: "memory" | "cold";
  items: number;
  requiredPresent: readonly string[];
  requiredMissing: readonly string[];
  leaked: readonly string[];
  withheldConflicts: readonly string[];
  usedBytes: number;
  budgetBytes: number;
  omissionsByReason: Readonly<Record<string, number>>;
}>;

export type PilotScore = Readonly<{
  pilotId: string;
  label: string;
  failureClass: string;
  memory: ArmScore;
  cold: ArmScore;
  /** True when every required item arrived and nothing excluded leaked. */
  selectionCorrect: boolean;
}>;

/** Metrics this harness cannot produce, named so a reader cannot mistake them. */
export const missingMetrics: readonly Readonly<{
  metric: string;
  blockedBy: string;
}>[] = Object.freeze([
  Object.freeze({
    metric: "task pass rate",
    blockedBy:
      "needs live agent execution (B5-01..B5-04, provider dispatch gated behind B4)",
  }),
  Object.freeze({
    metric: "user corrections per task",
    blockedBy: "needs a real session with a human in the loop",
  }),
  Object.freeze({
    metric: "wall-clock time per task",
    blockedBy: "needs live agent execution",
  }),
  Object.freeze({
    metric: "model/token usage",
    blockedBy:
      "needs B5-09 provider usage metrics, which is TODO and depends on B4-07",
  }),
]);

/**
 * Scores one arm. `handleOf` maps a persisted memory id back to its fixture
 * handle; an item whose id is unknown to the fixture is a leak by definition,
 * because a pilot seeds nothing it does not declare.
 */
export function scoreArm(
  arm: "memory" | "cold",
  view: ContextPackView,
  handleOf: ReadonlyMap<string, string>,
  required: readonly string[],
  excluded: readonly string[],
): ArmScore {
  const present = new Set<string>();
  for (const item of view.items) {
    const handle = handleOf.get(item.memoryId);
    if (handle) present.add(handle);
  }
  const withheld = view.omissions
    .filter((omission) => omission.reason === "unresolved_conflict")
    .map((omission) => handleOf.get(omission.memoryId ?? "") ?? "unknown");
  const omissionsByReason: Record<string, number> = {};
  for (const omission of view.omissions) {
    omissionsByReason[omission.reason] =
      (omissionsByReason[omission.reason] ?? 0) + 1;
  }
  return Object.freeze({
    arm,
    items: view.items.length,
    requiredPresent: Object.freeze(required.filter((h) => present.has(h))),
    requiredMissing: Object.freeze(required.filter((h) => !present.has(h))),
    leaked: Object.freeze(excluded.filter((h) => present.has(h))),
    withheldConflicts: Object.freeze([...withheld].sort()),
    usedBytes: view.pack.usedBytes,
    budgetBytes: view.pack.budgetBytes,
    omissionsByReason: Object.freeze(omissionsByReason),
  });
}

/** A fixed-width scorecard for the receipt. No derived savings, by design. */
export function renderScorecard(scores: readonly PilotScore[]): string {
  const lines: string[] = [];
  lines.push(
    "| Pilot | Required knowledge reached (memory arm) | Reached (cold arm) | Leaked | Conflicts withheld | Budget used |",
  );
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const score of scores) {
    const reached = `${score.memory.requiredPresent.length}/${score.memory.requiredPresent.length + score.memory.requiredMissing.length}`;
    const cold = `${score.cold.requiredPresent.length}/${score.cold.requiredPresent.length + score.cold.requiredMissing.length}`;
    lines.push(
      `| ${score.pilotId} | ${reached} | ${cold} | ${score.memory.leaked.length === 0 ? "none" : score.memory.leaked.join(", ")} | ${score.memory.withheldConflicts.length} | ${score.memory.usedBytes} of ${score.memory.budgetBytes} B |`,
    );
  }
  lines.push("");
  lines.push("Metrics this harness cannot measure, and does not estimate:");
  lines.push("");
  for (const missing of missingMetrics) {
    lines.push(`- **${missing.metric}** — ${missing.blockedBy}`);
  }
  return lines.join("\n");
}
