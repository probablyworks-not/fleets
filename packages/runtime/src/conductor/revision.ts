/**
 * B5-04 — dynamic goal revisions, and what they invalidate.
 *
 * A goal changing mid-flight is the normal case, not the exception: somebody
 * reads the first result and realises what they actually wanted. The hard part
 * is not recording the new wording — `reviseGoal` already does that — it is
 * being honest afterwards about which work was done against the old wording.
 *
 * Three rules, and the third is the one that matters:
 *
 *  - **Staleness is transitive.** A task built against the old goal is stale,
 *    and so is everything that depends on it, however current its own
 *    `goalRevision` looks. A task whose input is stale has a stale output; a
 *    review of a stale implementation is a stale review.
 *  - **Work in flight is named, not cancelled.** A claimed brief for a stale
 *    task is reported as in flight. Cancelling it is a decision with an
 *    external effect, so the assessment reports and a person decides.
 *  - **An old approval does not carry.** An approval was given for a specific
 *    goal revision. After a revision it authorizes nothing, and `authorizes`
 *    is how any caller checks that rather than each one remembering to. This
 *    is the "no bypass" half: the refusal lives in one place, and the
 *    assessment that caused it is persisted so it cannot be re-derived away
 *    once the plan has moved on.
 *
 * The assessment is pure and deterministic. The service around it writes the
 * finding down once, because "what did revision 2 invalidate" recomputed
 * against a tree now at revision 4 answers a different question.
 */

import { createHash } from "node:crypto";
import { ConductorError } from "./contract.ts";

export const invalidationSchemaVersion = 1;

/** One task as the assessment reads it. */
export type RevisedTask = Readonly<{
  taskId: string;
  goalId: string;
  goalRevision: number;
  dependsOn: readonly string[];
  /** True when a brief for this task is claimed: work is under way now. */
  inFlight: boolean;
  /** True when this task's work has already landed on the integration head. */
  merged: boolean;
  /**
   * The goal revision an approval for this task was given against, when one
   * was given. Null when nothing was approved.
   */
  approvedGoalRevision: number | null;
}>;

export type InvalidationInput = Readonly<{
  projectId: string;
  seshId: string;
  goalId: string;
  fromRevision: number;
  toRevision: number;
  planRevision: number;
  tasks: readonly RevisedTask[];
}>;

/** What a goal revision invalidated, as assessed at one moment. */
export type Invalidation = Readonly<{
  projectId: string;
  invalidationId: string;
  seshId: string;
  goalId: string;
  fromRevision: number;
  toRevision: number;
  planRevision: number;
  /** Tasks built directly against the superseded goal revision. */
  staleTasks: readonly string[];
  /** Stale tasks plus everything that transitively depends on one. */
  affectedTasks: readonly string[];
  /** Affected tasks whose brief is claimed: somebody is working on it now. */
  inFlightTasks: readonly string[];
  /** Affected tasks whose work has already landed and cannot be unlanded. */
  mergedTasks: readonly string[];
  /** Affected tasks whose approval no longer authorizes anything. */
  voidedApprovals: readonly string[];
  needsReplan: boolean;
  digest: string;
  assessedAt: string;
}>;

export interface InvalidationStore {
  transaction<T>(work: () => T): T;
  findStep(
    projectId: string,
    seshId: string,
    goalId: string,
    toRevision: number,
  ): Invalidation | undefined;
  insertInvalidation(record: Invalidation): void;
  listInvalidations(projectId: string, seshId: string): readonly Invalidation[];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => compare(a, b))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(",")}}`;
}

export function invalidationPreimage(
  record: Omit<Invalidation, "digest" | "invalidationId" | "assessedAt">,
): string {
  return canonical({
    schemaVersion: invalidationSchemaVersion,
    projectId: record.projectId,
    seshId: record.seshId,
    goalId: record.goalId,
    fromRevision: record.fromRevision,
    toRevision: record.toRevision,
    planRevision: record.planRevision,
    staleTasks: [...record.staleTasks],
    affectedTasks: [...record.affectedTasks],
    inFlightTasks: [...record.inFlightTasks],
    mergedTasks: [...record.mergedTasks],
    voidedApprovals: [...record.voidedApprovals],
    needsReplan: record.needsReplan,
  });
}

/**
 * Decides what a goal revision invalidated. Pure: the same tasks and the same
 * revision always give the same answer, independent of input order.
 *
 * Only tasks on the revised goal can be stale. A Session may carry work for
 * more than one goal, and revising one of them says nothing about the others —
 * widening the blast radius to the whole plan would make every revision look
 * catastrophic and teach everyone to ignore the report.
 */
export function assessInvalidation(
  input: InvalidationInput,
): Omit<Invalidation, "invalidationId" | "assessedAt" | "digest"> {
  if (!input || typeof input !== "object" || !Array.isArray(input.tasks)) {
    throw new ConductorError(
      "invalid_input",
      "Expected a revision and the plan's tasks",
      "not_an_assessment",
    );
  }
  for (const [field, value] of [
    ["fromRevision", input.fromRevision],
    ["toRevision", input.toRevision],
    ["planRevision", input.planRevision],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new ConductorError(
        "invalid_input",
        `Expected ${field} as a revision of at least one`,
        `invalid_${field}`,
      );
    }
  }
  if (input.toRevision <= input.fromRevision) {
    throw new ConductorError(
      "invalid_input",
      "A revision must move the goal forward",
      "revision_not_forward",
    );
  }

  const byId = new Map<string, RevisedTask>();
  for (const task of input.tasks) {
    if (
      !task ||
      typeof task !== "object" ||
      typeof task.taskId !== "string" ||
      task.taskId.trim() === "" ||
      byId.has(task.taskId) ||
      !Number.isSafeInteger(task.goalRevision) ||
      task.goalRevision < 1 ||
      !Array.isArray(task.dependsOn)
    ) {
      throw new ConductorError(
        "invalid_input",
        "Invalid or duplicate task in the assessment",
        "invalid_task",
      );
    }
    byId.set(task.taskId, task);
  }

  // Directly stale: on the revised goal, and built against a wording that has
  // been superseded.
  const stale = new Set<string>();
  for (const task of byId.values()) {
    if (task.goalId === input.goalId && task.goalRevision < input.toRevision) {
      stale.add(task.taskId);
    }
  }

  // Transitively affected. A task whose input is stale has a stale output, so
  // this walks forward from the stale set until it stops growing. A dependency
  // outside the plan cannot be judged and is ignored rather than assumed fresh.
  const affected = new Set(stale);
  let growing = true;
  while (growing) {
    growing = false;
    for (const task of byId.values()) {
      if (affected.has(task.taskId)) continue;
      if (task.dependsOn.some((id) => affected.has(id))) {
        affected.add(task.taskId);
        growing = true;
      }
    }
  }

  const sorted = (values: Iterable<string>) =>
    Object.freeze([...values].sort(compare));
  const affectedTasks = sorted(affected);

  return Object.freeze({
    projectId: input.projectId,
    seshId: input.seshId,
    goalId: input.goalId,
    fromRevision: input.fromRevision,
    toRevision: input.toRevision,
    planRevision: input.planRevision,
    staleTasks: sorted(stale),
    affectedTasks,
    // Named, never cancelled here: stopping live work is an external effect
    // and a person's call.
    inFlightTasks: sorted(
      affectedTasks.filter((id) => byId.get(id)?.inFlight === true),
    ),
    // Already landed. These cannot be unlanded by an assessment; they are
    // surfaced so the replan accounts for work that is already in the tree.
    mergedTasks: sorted(
      affectedTasks.filter((id) => byId.get(id)?.merged === true),
    ),
    // An approval was given against a specific goal revision, so anything
    // approved before this one authorizes nothing now.
    voidedApprovals: sorted(
      affectedTasks.filter((id) => {
        const approved = byId.get(id)?.approvedGoalRevision;
        return approved !== null && approved !== undefined
          ? approved < input.toRevision
          : false;
      }),
    ),
    // Replanning is needed exactly when something was affected. An unaffected
    // plan does not need rebuilding, and saying it does would make the signal
    // meaningless.
    needsReplan: affectedTasks.length > 0,
  });
}

/**
 * Whether an approval still authorizes work on a task.
 *
 * The single place that question is answered. An approval carries the goal
 * revision it was given against; once the goal moves past it, it authorizes
 * nothing, and no amount of it being a real approval by a real person changes
 * that — it approved different words.
 */
export function authorizes(
  approval: Readonly<{ goalRevision: number | null }>,
  currentGoalRevision: number,
): boolean {
  if (
    !Number.isSafeInteger(currentGoalRevision) ||
    currentGoalRevision < 1 ||
    approval.goalRevision === null ||
    approval.goalRevision === undefined
  ) {
    return false;
  }
  return approval.goalRevision >= currentGoalRevision;
}

export function conductorRevisions(
  store: InvalidationStore,
  createId: () => string,
  clock: () => Date,
) {
  return {
    /**
     * Assess a goal revision and record the finding once.
     *
     * Records nothing else: it does not revise the goal (the Session service
     * owns that), replan (the Conductor owns that), cancel live work or move
     * any gate. It says what became untrue.
     */
    assess(input: InvalidationInput): Invalidation {
      const assessed = assessInvalidation(input);
      return store.transaction(() => {
        const previous = store.findStep(
          input.projectId,
          input.seshId,
          input.goalId,
          input.toRevision,
        );
        if (previous) {
          // One answer per revision step. A replay of the same assessment is
          // the same assessment; a different one is a contradiction, not an
          // update, because the first is what the plan was replanned against.
          const digest = createHash("sha256")
            .update(invalidationPreimage(assessed))
            .digest("hex");
          if (previous.digest !== digest) {
            throw new ConductorError(
              "already_decided",
              `Revision ${input.toRevision} of goal ${input.goalId} was already assessed differently`,
              "assessment_conflict",
            );
          }
          return previous;
        }
        const record: Invalidation = Object.freeze({
          ...assessed,
          invalidationId: createId(),
          assessedAt: clock().toISOString(),
          digest: createHash("sha256")
            .update(invalidationPreimage(assessed))
            .digest("hex"),
        });
        store.insertInvalidation(record);
        return record;
      });
    },

    get(
      projectId: string,
      seshId: string,
      goalId: string,
      toRevision: number,
    ): Invalidation {
      const found = store.findStep(projectId, seshId, goalId, toRevision);
      if (!found) {
        throw new ConductorError(
          "not_found",
          "No assessment for that revision",
          "unknown_invalidation",
        );
      }
      return found;
    },

    list(projectId: string, seshId: string): readonly Invalidation[] {
      return Object.freeze(store.listInvalidations(projectId, seshId));
    },

    /**
     * The guard every authorized step calls: refuses work on a task whose
     * approval predates the current goal revision.
     *
     * Throwing rather than returning false is deliberate. A boolean is easy to
     * forget to check, and the thing being checked is whether a person agreed
     * to this work — so the default when nobody looks is a refusal.
     */
    requireCurrentApproval(
      taskId: string,
      approval: Readonly<{ goalRevision: number | null }>,
      currentGoalRevision: number,
    ): void {
      if (!authorizes(approval, currentGoalRevision)) {
        throw new ConductorError(
          "stale_revision",
          `Approval for task ${taskId} was given for goal revision ${approval.goalRevision ?? "(none)"}, and the goal is at ${currentGoalRevision}`,
          "approval_superseded",
        );
      }
    },

    /** Recomputes an assessment's digest, so a tampered record does not verify. */
    verify(record: Invalidation): boolean {
      return (
        createHash("sha256")
          .update(invalidationPreimage(record))
          .digest("hex") === record.digest
      );
    },
  };
}
