/**
 * B5-22 and B5-23 (ADR-017, completing the deterministic half of B5-02 and
 * B5-03) — staffing a plan into task briefs, each holding its context by
 * reference, and refusing two briefs that cannot be held at once.
 *
 * This is the row that closes the gap B5-17 and B5-18 left open and named:
 * the role catalogue had no consumer, and no path handed anybody a pack. A
 * brief is what a role selection becomes once it is a real plan — one record
 * per task, carrying the role, its required check ids, its scope, what it
 * waits on, and the id and digest of the context pack assembled for it.
 *
 * What it deliberately is not: **a brief is not an assignment and does not
 * dispatch anything**. An assignment carries a lease, a fencing token and a
 * process identity, which are what authorize a process to act; inventing those
 * for work nobody is doing would be a fake lease, which is worse than an
 * honest second record. A brief is staffing. `claim` is the seam where a real
 * assignment, once dispatch exists, binds to one — and until then nothing
 * calls it in production, which is stated here rather than implied.
 *
 * Two guarantees are enforced here rather than described:
 *
 *  - **Context by reference.** A brief stores a pack id and a body digest. It
 *    has no column for knowledge text and no field for one, so forgetting a
 *    memory cannot leave a stale copy inside a brief. The pack is assembled
 *    through the injected assembler, never from a memory repository, so the
 *    single door B5-12 enforces stays the only door.
 *  - **Two conflicting briefs are never held at once.** `validatePlan` already
 *    refuses a plan whose *unordered* tasks overlap on write scope. That is a
 *    property of the plan; this adds the property of the moment, checking the
 *    scope actually held by briefs claimed and not yet released. The plan rule
 *    makes a conflict unlikely; this one makes it impossible to act on.
 */

import { createHash } from "node:crypto";
import { ConductorError } from "./contract.ts";
import { planFromSelection, type StaffingRequest } from "./staffing.ts";
import type { TemplateId } from "./roles.ts";
import {
  scopesConflict,
  type PlanContract,
  type PlanRevision,
  type Risk,
  type Scope,
} from "@flock/domain";

export const briefSchemaVersion = 1;

export type TaskBrief = Readonly<{
  projectId: string;
  briefId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  role: string;
  template: TemplateId | null;
  risk: Risk;
  /** The context pack assembled for this brief. An id, never its contents. */
  contextId: string;
  contextDigest: string;
  requiredCheckIds: readonly string[];
  dependsOn: readonly string[];
  scope: readonly Scope[];
  digest: string;
  createdAt: string;
  /** The assignment that claimed this brief, once one exists. */
  assignmentId: string | null;
}>;

/**
 * How a brief obtains its context. A function, not a repository: the runtime
 * receives the *reference* to a pack somebody else assembled through
 * `context.assemble`, and never holds the means to read memory itself.
 */
export type BriefPackAssembler = (
  brief: Readonly<{
    briefId: string;
    projectId: string;
    seshId: string;
    role: string;
    taskId: string;
    expectedResult: string;
  }>,
) => Readonly<{ contextId: string; contextDigest: string }>;

export interface BriefStore {
  transaction<T>(work: () => T): T;
  appendPlan(
    projectId: string,
    seshId: string,
    expectedRevision: number,
    contract: PlanContract,
  ): PlanRevision;
  insertBrief(brief: TaskBrief): void;
  listBriefs(
    projectId: string,
    seshId: string,
    planRevision: number,
  ): TaskBrief[];
  /**
   * Every brief of a Sesh, across all plan revisions. Conflict is a property
   * of the Sesh and not of one revision of its plan: a brief claimed under
   * revision 1 is still outstanding when revision 2 is staffed (BUG-043).
   */
  listSeshBriefs(projectId: string, seshId: string): TaskBrief[];
  getBrief(projectId: string, briefId: string): TaskBrief | undefined;
  claimBrief(projectId: string, briefId: string, assignmentId: string): boolean;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(",")}}`;
}

/**
 * The preimage a brief's digest is taken over. It covers the context pack's
 * digest rather than any knowledge, so two briefs with the same digest were
 * staffed from the same plan against the same context — and a brief whose
 * context was swapped underneath it does not verify.
 */
export function briefPreimage(brief: TaskBrief): string {
  return canonical({
    schemaVersion: briefSchemaVersion,
    projectId: brief.projectId,
    seshId: brief.seshId,
    planRevision: brief.planRevision,
    taskId: brief.taskId,
    role: brief.role,
    template: brief.template,
    risk: brief.risk,
    contextId: brief.contextId,
    contextDigest: brief.contextDigest,
    requiredCheckIds: [...brief.requiredCheckIds],
    dependsOn: [...brief.dependsOn],
    scope: brief.scope.map((entry) => [entry.path, entry.access]),
  });
}

export function conductorBriefs(
  store: BriefStore,
  createId: () => string,
  now: () => string,
  assemblePack: BriefPackAssembler,
) {
  function requireBrief(projectId: string, briefId: string): TaskBrief {
    const brief = store.getBrief(projectId, briefId);
    if (!brief) {
      // A brief in another project is refused exactly as one that does not
      // exist, so a refusal is never an existence oracle.
      throw new ConductorError(
        "not_found",
        "Task brief not found in project",
        "unknown_brief",
      );
    }
    return brief;
  }

  return {
    /**
     * Turns a validated role selection into a plan revision and one brief per
     * task. Creates no assignment, acquires no lease and dispatches nothing.
     */
    staff(
      projectId: string,
      seshId: string,
      /**
       * The plan revision the caller believes is current. Staffing against a
       * plan that has since moved is refused rather than appended on top, so
       * two Conductors cannot both staff what they each think is revision 1.
       */
      expectedRevision: number,
      request: StaffingRequest,
    ): Readonly<{ plan: PlanRevision; briefs: readonly TaskBrief[] }> {
      // The plan is built and validated before anything is written, so a
      // selection that cannot become a sound plan leaves no partial staffing.
      const contract = planFromSelection(request);
      const checksByRole = new Map(
        request.selection.assignments.map((entry) => [
          entry.role.id as string,
          entry.requiredCheckIds,
        ]),
      );
      const template = request.selection.template?.id ?? null;

      return store.transaction(() => {
        const plan = store.appendPlan(
          projectId,
          seshId,
          expectedRevision,
          contract,
        );
        const at = now();
        const briefs = contract.tasks.map((task) => {
          const briefId = createId();
          // The pack's consumer id is the brief's own id, so a brief and the
          // context it was staffed with are traceable in both directions.
          const pack = assemblePack({
            briefId,
            projectId,
            seshId,
            role: task.role,
            taskId: task.id,
            expectedResult: task.expectedResult,
          });
          const partial: TaskBrief = {
            projectId,
            briefId,
            seshId,
            planRevision: plan.revision,
            taskId: task.id,
            role: task.role,
            template,
            risk: task.risk,
            contextId: pack.contextId,
            contextDigest: pack.contextDigest,
            requiredCheckIds: checksByRole.get(task.role) ?? [],
            dependsOn: task.dependsOn,
            scope: task.scope,
            digest: "",
            createdAt: at,
            assignmentId: null,
          };
          const brief: TaskBrief = Object.freeze({
            ...partial,
            digest: createHash("sha256")
              .update(briefPreimage(partial))
              .digest("hex"),
          });
          store.insertBrief(brief);
          return brief;
        });
        return Object.freeze({ plan, briefs: Object.freeze(briefs) });
      });
    },

    get(projectId: string, briefId: string): TaskBrief {
      return requireBrief(projectId, briefId);
    },

    list(
      projectId: string,
      seshId: string,
      planRevision: number,
    ): readonly TaskBrief[] {
      return Object.freeze(store.listBriefs(projectId, seshId, planRevision));
    },

    /**
     * The briefs that could be worked right now: unclaimed, with every brief
     * they depend on already claimed.
     *
     * Because `validatePlan` refuses a plan whose unordered tasks overlap on
     * write scope, a ready set is conflict-free by construction rather than by
     * filtering — which is asserted as a property in the tests rather than
     * assumed here.
     */
    ready(
      projectId: string,
      seshId: string,
      planRevision: number,
    ): readonly TaskBrief[] {
      const briefs = store.listBriefs(projectId, seshId, planRevision);
      const claimedTasks = new Set(
        briefs
          .filter((brief) => brief.assignmentId !== null)
          .map((brief) => brief.taskId),
      );
      return Object.freeze(
        briefs.filter(
          (brief) =>
            brief.assignmentId === null &&
            brief.dependsOn.every((taskId) => claimedTasks.has(taskId)),
        ),
      );
    },

    /**
     * Binds a brief to the assignment that will carry it out. This is the seam
     * dispatch plugs into; it creates no assignment itself and contacts no
     * provider, scheduler or workspace.
     */
    claim(projectId: string, briefId: string, assignmentId: string): TaskBrief {
      if (typeof assignmentId !== "string" || assignmentId.trim() === "") {
        throw new ConductorError(
          "invalid_proposal",
          "Expected the assignment claiming this brief",
          "invalid_assignment",
        );
      }
      return store.transaction(() => {
        const brief = requireBrief(projectId, briefId);
        if (brief.assignmentId !== null) {
          // Replaying the same claim is the same claim, not a second one.
          if (brief.assignmentId === assignmentId) return brief;
          throw new ConductorError(
            "already_decided",
            `Brief ${briefId} is already claimed by assignment ${brief.assignmentId}`,
            "already_claimed",
          );
        }
        // Dependencies are read within the brief's own revision, because
        // `dependsOn` names task ids of that plan.
        const byTask = new Map(
          store
            .listBriefs(projectId, brief.seshId, brief.planRevision)
            .map((entry) => [entry.taskId, entry] as const),
        );
        // Conflict, by contrast, spans every revision of the Sesh. Scoping it
        // to one revision was BUG-043: a brief claimed under an earlier plan
        // stayed outstanding and invisible, so two workers could hold the same
        // write path with nothing concurrent and nothing tampered with.
        const outstanding = store.listSeshBriefs(projectId, brief.seshId);
        for (const taskId of brief.dependsOn) {
          const dependency = byTask.get(taskId);
          if (!dependency || dependency.assignmentId === null) {
            throw new ConductorError(
              "stale_revision",
              `Brief ${briefId} waits on task ${taskId}, which is not claimed yet`,
              "dependency_not_ready",
            );
          }
        }
        // The property of the moment rather than of the plan: whatever the
        // plan says, two briefs whose scopes cannot be held at once are never
        // both outstanding.
        for (const sibling of outstanding) {
          if (sibling.briefId === brief.briefId) continue;
          if (sibling.assignmentId === null) continue;
          if (scopesConflict(sibling.scope, brief.scope)) {
            throw new ConductorError(
              "unauthorized",
              `Brief ${briefId} overlaps the write scope held by ${sibling.briefId}`,
              "scope_conflict",
            );
          }
        }
        if (!store.claimBrief(projectId, briefId, assignmentId)) {
          throw new ConductorError(
            "already_decided",
            `Brief ${briefId} was claimed concurrently`,
            "already_claimed",
          );
        }
        return Object.freeze({ ...brief, assignmentId });
      });
    },

    /** Recomputes a brief's digest, so a swapped context does not verify. */
    verify(projectId: string, briefId: string): boolean {
      const brief = requireBrief(projectId, briefId);
      return (
        createHash("sha256").update(briefPreimage(brief)).digest("hex") ===
        brief.digest
      );
    },
  };
}
