/**
 * B5-22 — SQLite storage for task briefs.
 *
 * The plan is appended through the existing `planService`, not a second copy
 * of plan writing, so a staffed plan is an ordinary plan revision and shows up
 * everywhere plans already do.
 */

import type { BriefStore, TaskBrief } from "@flock/runtime";
import type { PlanContract, PlanRevision } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Task brief has an invalid ${field}`);
  }
  return value;
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Task brief has an invalid ${field}`);
  }
  return value;
}

function list(value: SQLOutputValue, field: string): string[] {
  const parsed: unknown = JSON.parse(text(value, field));
  if (!Array.isArray(parsed) || parsed.some((it) => typeof it !== "string")) {
    throw new Error(`Task brief has an invalid ${field}`);
  }
  return parsed as string[];
}

function briefOf(row: Row): TaskBrief {
  const risk = text(row.risk, "risk");
  if (risk !== "low" && risk !== "medium" && risk !== "high") {
    throw new Error("Task brief has an invalid risk");
  }
  const scope: unknown = JSON.parse(text(row.scope, "scope"));
  if (!Array.isArray(scope)) throw new Error("Task brief has an invalid scope");
  const template =
    row.template === null ? null : text(row.template, "template");
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    briefId: text(row.brief_id, "brief_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    planRevision: count(row.plan_revision, "plan_revision"),
    taskId: text(row.task_id, "task_id"),
    role: text(row.role, "role"),
    template: template as TaskBrief["template"],
    risk,
    contextId: text(row.context_id, "context_id"),
    contextDigest: text(row.context_digest, "context_digest"),
    requiredCheckIds: Object.freeze(
      list(row.required_check_ids, "required_check_ids"),
    ),
    dependsOn: Object.freeze(list(row.depends_on, "depends_on")),
    scope: Object.freeze(scope as TaskBrief["scope"]),
    digest: text(row.digest, "digest"),
    createdAt: text(row.created_at, "created_at"),
    assignmentId:
      row.assignment_id === null
        ? null
        : text(row.assignment_id, "assignment_id"),
  });
}

export function sqliteBriefs(
  db: DatabaseSync,
  appendPlan: (
    projectId: string,
    seshId: string,
    expectedRevision: number,
    contract: PlanContract,
  ) => PlanRevision,
): BriefStore {
  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },

    appendPlan(projectId, seshId, expectedRevision, contract) {
      return appendPlan(projectId, seshId, expectedRevision, contract);
    },

    insertBrief(brief) {
      db.prepare(
        `INSERT INTO task_briefs (
           project_id, brief_id, sesh_id, plan_revision, task_id, role,
           template, risk, context_id, context_digest, required_check_ids,
           depends_on, scope, digest, created_at, assignment_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        brief.projectId,
        brief.briefId,
        brief.seshId,
        brief.planRevision,
        brief.taskId,
        brief.role,
        brief.template,
        brief.risk,
        brief.contextId,
        brief.contextDigest,
        JSON.stringify([...brief.requiredCheckIds]),
        JSON.stringify([...brief.dependsOn]),
        JSON.stringify(brief.scope.map((entry) => ({ ...entry }))),
        brief.digest,
        brief.createdAt,
      );
    },

    listBriefs(projectId, seshId, planRevision) {
      return db
        .prepare(
          `SELECT * FROM task_briefs
            WHERE project_id = ? AND sesh_id = ? AND plan_revision = ?
            ORDER BY task_id`,
        )
        .all(projectId, seshId, planRevision)
        .map((row) => briefOf(row as Row));
    },

    listSeshBriefs(projectId, seshId) {
      return db
        .prepare(
          `SELECT * FROM task_briefs
            WHERE project_id = ? AND sesh_id = ?
            ORDER BY plan_revision, task_id`,
        )
        .all(projectId, seshId)
        .map((row) => briefOf(row as Row));
    },

    getBrief(projectId, briefId) {
      const row = db
        .prepare(
          `SELECT * FROM task_briefs WHERE project_id = ? AND brief_id = ?`,
        )
        .get(projectId, briefId);
      return row === undefined ? undefined : briefOf(row as Row);
    },

    claimBrief(projectId, briefId, assignmentId) {
      // The WHERE clause enforces single-claim a second time, so a concurrent
      // writer that passed the service's check still cannot claim twice.
      const result = db
        .prepare(
          `UPDATE task_briefs SET assignment_id = ?
            WHERE project_id = ? AND brief_id = ? AND assignment_id IS NULL`,
        )
        .run(assignmentId, projectId, briefId);
      return result.changes === 1;
    },
  };
}
