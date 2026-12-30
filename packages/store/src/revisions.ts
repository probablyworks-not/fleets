/**
 * B5-04 — SQLite storage for goal-revision invalidation assessments.
 *
 * Every column is write-once: the table has no update path at all, because an
 * assessment is a finding about a moment and a revised finding would be a
 * second finding. The unique index on the revision step is what makes "one
 * answer per revision" a property of the store.
 */

import type { Invalidation, InvalidationStore } from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalidation has an invalid ${field}`);
  }
  return value;
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Invalidation has an invalid ${field}`);
  }
  return value;
}

function ids(value: SQLOutputValue, field: string): readonly string[] {
  const parsed: unknown = JSON.parse(text(value, field));
  if (
    !Array.isArray(parsed) ||
    parsed.some((item) => typeof item !== "string")
  ) {
    throw new Error(`Invalidation has an invalid ${field}`);
  }
  return Object.freeze(parsed as string[]);
}

function invalidationOf(row: Row): Invalidation {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    invalidationId: text(row.invalidation_id, "invalidation_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    goalId: text(row.goal_id, "goal_id"),
    fromRevision: count(row.from_revision, "from_revision"),
    toRevision: count(row.to_revision, "to_revision"),
    planRevision: count(row.plan_revision, "plan_revision"),
    staleTasks: ids(row.stale_tasks, "stale_tasks"),
    affectedTasks: ids(row.affected_tasks, "affected_tasks"),
    inFlightTasks: ids(row.in_flight_tasks, "in_flight_tasks"),
    mergedTasks: ids(row.merged_tasks, "merged_tasks"),
    voidedApprovals: ids(row.voided_approvals, "voided_approvals"),
    needsReplan: count(row.needs_replan, "needs_replan") === 1,
    digest: text(row.digest, "digest"),
    assessedAt: text(row.assessed_at, "assessed_at"),
  });
}

export function sqliteRevisions(db: DatabaseSync): InvalidationStore {
  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },

    findStep(projectId, seshId, goalId, toRevision) {
      const row = db
        .prepare(
          `SELECT * FROM goal_invalidations
            WHERE project_id = ? AND sesh_id = ? AND goal_id = ?
              AND to_revision = ?`,
        )
        .get(projectId, seshId, goalId, toRevision);
      return row === undefined ? undefined : invalidationOf(row as Row);
    },

    insertInvalidation(record) {
      db.prepare(
        `INSERT INTO goal_invalidations (
           project_id, invalidation_id, sesh_id, goal_id, from_revision,
           to_revision, plan_revision, stale_tasks, affected_tasks,
           in_flight_tasks, merged_tasks, voided_approvals, needs_replan,
           digest, assessed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.projectId,
        record.invalidationId,
        record.seshId,
        record.goalId,
        record.fromRevision,
        record.toRevision,
        record.planRevision,
        JSON.stringify([...record.staleTasks]),
        JSON.stringify([...record.affectedTasks]),
        JSON.stringify([...record.inFlightTasks]),
        JSON.stringify([...record.mergedTasks]),
        JSON.stringify([...record.voidedApprovals]),
        record.needsReplan ? 1 : 0,
        record.digest,
        record.assessedAt,
      );
    },

    listInvalidations(projectId, seshId) {
      return Object.freeze(
        db
          .prepare(
            `SELECT * FROM goal_invalidations
              WHERE project_id = ? AND sesh_id = ?
              ORDER BY goal_id, to_revision`,
          )
          .all(projectId, seshId)
          .map((row) => invalidationOf(row as Row)),
      );
    },
  };
}
