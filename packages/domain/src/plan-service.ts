import { PlanError, readyTasks, validatePlan } from "./plan.ts";
import type { PlanContract, PlanProgress, PlanRevision } from "./plan.ts";
import type { GoalRevision, Sesh } from "./sesh.ts";

export type PlanRepository = {
  transaction<T>(work: () => T): T;
  getSesh(projectId: string, seshId: string): Sesh | undefined;
  latestGoal(seshId: string, goalId: string): GoalRevision | undefined;
  latest(seshId: string): PlanRevision | undefined;
  get(seshId: string, revision: number): PlanRevision | undefined;
  append(plan: Omit<PlanRevision, "digest">): PlanRevision;
};

export function planService(records: PlanRepository, now: () => Date) {
  function scopedSesh(projectId: string, seshId: string): Sesh {
    const sesh = records.getSesh(projectId, seshId);
    if (!sesh) throw new PlanError("not_found", "Sesh not found in project");
    return sesh;
  }

  function requireDraft(sesh: Sesh) {
    if (sesh.status !== "draft")
      throw new PlanError("invalid_state", "Sesh is canceled");
  }

  function checkGoals(seshId: string, contract: PlanContract) {
    const latest = new Map<string, number>();
    for (const task of contract.tasks) {
      let revision = latest.get(task.goalId);
      if (revision === undefined) {
        const goal = records.latestGoal(seshId, task.goalId);
        if (!goal)
          throw new PlanError("not_found", "Task goal not found in Sesh");
        revision = goal.revision;
        latest.set(task.goalId, revision);
      }
      if (revision !== task.goalRevision) {
        throw new PlanError(
          "stale_revision",
          "Task refers to an obsolete goal revision",
        );
      }
    }
  }

  return {
    propose(
      projectId: string,
      seshId: string,
      expectedRevision: number,
      input: PlanContract,
    ): PlanRevision {
      return records.transaction(() => {
        requireDraft(scopedSesh(projectId, seshId));
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
          throw new PlanError(
            "invalid_input",
            "Invalid expected plan revision",
          );
        }
        const current = records.latest(seshId)?.revision ?? 0;
        if (current !== expectedRevision)
          throw new PlanError("stale_revision", "Plan revision changed");
        const contract = validatePlan(input);
        checkGoals(seshId, contract);
        return records.append({
          seshId,
          revision: current + 1,
          createdAt: now().toISOString(),
          contract,
        });
      });
    },
    get(projectId: string, seshId: string, revision: number): PlanRevision {
      scopedSesh(projectId, seshId);
      const plan = records.get(seshId, revision);
      if (!plan) throw new PlanError("not_found", "Plan revision not found");
      return plan;
    },
    ready(projectId: string, seshId: string, progress: PlanProgress) {
      return records.transaction(() => {
        requireDraft(scopedSesh(projectId, seshId));
        const plan = records.latest(seshId);
        if (!plan) throw new PlanError("not_found", "Sesh has no plan");
        checkGoals(seshId, plan.contract);
        return readyTasks(plan, progress);
      });
    },
  };
}
