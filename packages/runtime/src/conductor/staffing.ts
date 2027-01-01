/**
 * B5-21 (ADR-017, completing B5-01's graph half) — a role selection becomes an
 * ordered task graph.
 *
 * B5-17 left a catalogue nothing read: a validated selection was a list of
 * roles, not a plan. This turns one into a `PlanContract` and then hands it to
 * the domain's own `validatePlan`, which already refuses cycles, dangling
 * dependencies and **unordered tasks with overlapping write scope**. That
 * reuse is the point: the rule about two agents writing the same path at once
 * is enforced in exactly one place, by code B2 already tested, rather than
 * reimplemented here where it could drift.
 *
 * Two orderings in here carry meaning rather than taste:
 *
 *  - **Stages, not a chain.** Roles sit in stages and a task depends on every
 *    task in the nearest preceding occupied stage. A chain would order
 *    everything and make the scope-conflict rule vacuous — nothing would ever
 *    be unordered, so nothing could ever conflict. Same-stage roles stay
 *    genuinely parallel, which is what makes a real overlap detectable.
 *  - **The reviewer goes last, after the verifier.** A reviewer reads the diff
 *    *and the evidence*, so it depends on the checks having run. Ordering it
 *    beside QA would let a review land before the evidence it is supposed to
 *    weigh.
 *
 * Nothing here consults a model, and nothing here dispatches: the output is a
 * plan, and a plan is not work.
 */

import { ConductorError } from "./contract.ts";
import type { RoleId, ValidatedSelection } from "./roles.ts";
import {
  validatePlan,
  type PlanContract,
  type Risk,
  type Scope,
  type TaskContract,
} from "@flock/domain";

/**
 * Where each role sits in the order of work. A task depends on every task in
 * the nearest preceding **occupied** stage, so absent roles close the gap
 * instead of stranding later ones with no dependency.
 *
 * `backend` and `design` deliberately share a stage: they are the pair most
 * often worked at once, and keeping them parallel is what gives the scope
 * rule something real to refuse.
 *
 * CON-06 puts `frontend` in a stage of its own, **after** `backend` and
 * `design`, and this is a correctness fix rather than a preference. Two
 * engineering roles both default to writing `src`, so staffing them in one
 * stage produces unordered tasks with overlapping write scope, which
 * `validatePlan` refuses outright — the feature template at high risk could
 * not be staffed at all. Ordering them is also what the work looks like: the
 * designer hands screens to the frontend, and the backend hands it an
 * interface. Sequential collaboration first is the project's stated starting
 * point; disjoint parallel writers need narrower declared scopes than a
 * default can know.
 *
 * `fullstack` shares the implementation stage with `backend` because no
 * template staffs both, and a plan that somehow did would be refused by the
 * same scope rule rather than quietly allowed.
 */
const stageOf: Readonly<Record<RoleId, number>> = Object.freeze({
  pm: 0,
  "tech-lead": 1,
  backend: 2,
  fullstack: 2,
  design: 2,
  frontend: 3,
  docs: 4,
  qa: 5,
  reviewer: 6,
});

/** Read-only roles carry the lower risk label; writers carry the higher. */
function riskOf(mayWrite: boolean): Risk {
  return mayWrite ? "medium" : "low";
}

export type StaffingItem = Readonly<{
  /** Stable identifier for the item, used in task ids. */
  id: string;
  /** The item's own scope. Items that overlap cannot run in parallel. */
  scope: readonly Scope[];
}>;

export type StaffingRequest = Readonly<{
  goalId: string;
  goalRevision: number;
  /** The user's own goal text. Used to describe the expected result. */
  intent: string;
  selection: ValidatedSelection;
  /**
   * Work items, for a template that fans out. Omitted or a single item means
   * one pass. More than one is refused unless the template permits fan-out.
   */
  items?: readonly StaffingItem[];
}>;

function label(value: unknown, max: number): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= max
  );
}

/**
 * Union of every task scope, with write beating read on the same path, so the
 * plan grant covers exactly what its tasks ask for and no more. Computing it
 * rather than accepting one means a caller cannot widen the plan's authority
 * past the roles it actually staffed.
 */
function planScope(tasks: readonly TaskContract[]): Scope[] {
  const byPath = new Map<string, Scope>();
  for (const task of tasks) {
    for (const entry of task.scope) {
      const held = byPath.get(entry.path);
      if (!held || (held.access === "read" && entry.access === "write")) {
        byPath.set(entry.path, { path: entry.path, access: entry.access });
      }
    }
  }
  return [...byPath.values()];
}

/**
 * Builds the plan a selection implies.
 *
 * Refuses rather than repairs, on the same principle as the catalogue: a
 * selection that cannot become a sound plan is reported with the reason, not
 * quietly reshaped into one that validates.
 */
export function planFromSelection(request: StaffingRequest): PlanContract {
  if (!request || typeof request !== "object" || !request.selection) {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a staffing request with a validated selection",
      "not_a_request",
    );
  }
  if (!label(request.goalId, 256) || !label(request.intent, 4096)) {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a goal id and the goal's own text",
      "invalid_goal",
    );
  }
  if (!Number.isSafeInteger(request.goalRevision) || request.goalRevision < 1) {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a goal revision of at least 1",
      "invalid_goal",
    );
  }

  const selection = request.selection;
  const items: readonly StaffingItem[] =
    request.items === undefined || request.items.length === 0
      ? [Object.freeze({ id: "item-1", scope: Object.freeze([]) })]
      : request.items;

  if (items.length > 1 && !selection.oneBeforeMany) {
    // Fan-out is a property of the template, not of the caller's wishes.
    throw new ConductorError(
      "invalid_proposal",
      `Template ${selection.template?.id ?? "(none)"} does not permit fan-out across ${items.length} items`,
      "fanout_not_permitted",
    );
  }
  const itemIds = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object" || !label(item.id, 256)) {
      throw new ConductorError(
        "invalid_proposal",
        "Expected a work item with an id",
        "invalid_item",
      );
    }
    if (itemIds.has(item.id)) {
      throw new ConductorError(
        "invalid_proposal",
        `Work item ${item.id} appears twice`,
        "duplicate_item",
      );
    }
    itemIds.add(item.id);
  }

  // Stage the selected roles, keeping only stages that are actually occupied
  // so an absent role never strands the ones after it.
  const occupied = [
    ...new Set(selection.assignments.map((entry) => stageOf[entry.role.id])),
  ].sort((a, b) => a - b);

  const tasks: TaskContract[] = [];
  const lastOfFirstItem: string[] = [];

  items.forEach((item, index) => {
    const idsByStage = new Map<number, string[]>();
    for (const entry of selection.assignments) {
      const stage = stageOf[entry.role.id];
      const taskId =
        items.length === 1 ? entry.role.id : `${entry.role.id}@${item.id}`;
      const position = occupied.indexOf(stage);
      const previous =
        position > 0 ? (idsByStage.get(occupied[position - 1]!) ?? []) : [];
      // One item before many: every task of a later item waits on the first
      // item finishing, so a first result is seen before the same mistake is
      // repeated in parallel across the rest.
      const dependsOn =
        index === 0 ? [...previous] : [...previous, ...lastOfFirstItem];
      // The item's scope narrows the role's: a fan-out worker touches its own
      // item, not every item the role could in principle touch.
      const scope: readonly Scope[] =
        item.scope.length === 0
          ? entry.scope
          : entry.scope.flatMap((grant) =>
              item.scope
                .filter(
                  (narrow) =>
                    narrow.path === grant.path ||
                    narrow.path.startsWith(grant.path + "/"),
                )
                .map((narrow) => ({
                  path: narrow.path,
                  // A read-only role stays read-only however the item is
                  // written, which is the catalogue's boundary holding here too.
                  access: entry.role.mayWrite ? narrow.access : "read",
                })),
            );
      tasks.push({
        id: taskId,
        role: entry.role.id,
        goalId: request.goalId,
        goalRevision: request.goalRevision,
        expectedResult: `${entry.role.title}: ${entry.role.summary} Goal: ${request.intent}`,
        risk: riskOf(entry.role.mayWrite),
        scope,
        dependsOn,
      });
      const bucket = idsByStage.get(stage);
      if (bucket) bucket.push(taskId);
      else idsByStage.set(stage, [taskId]);
    }
    if (index === 0) {
      const last = occupied[occupied.length - 1];
      if (last !== undefined) {
        lastOfFirstItem.push(...(idsByStage.get(last) ?? []));
      }
    }
  });

  // The domain decides whether this is a sound plan. Cycles, dangling
  // dependencies and unordered overlapping write scope are its rules, not a
  // second copy of them.
  return validatePlan({ scope: planScope(tasks), tasks });
}
