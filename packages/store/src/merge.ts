/**
 * B5-03 — SQLite storage for the integration head and the merge queue.
 *
 * Two of the service's rules are enforced here a second time, in the WHERE
 * clauses rather than only above them: a candidate moves to `merging` only
 * from `queued`, and settles only from `merging`. A concurrent writer that
 * passed the service's checks still cannot take a slot twice or settle a
 * landed merge.
 */

import type {
  IntegrationHead,
  MergeCandidate,
  MergeStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Merge record has an invalid ${field}`);
  }
  return value;
}

function nullableText(value: SQLOutputValue, field: string): string | null {
  return value === null ? null : text(value, field);
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Merge record has an invalid ${field}`);
  }
  return value;
}

function headOf(row: Row): IntegrationHead {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    headDigest: text(row.head_digest, "head_digest"),
    mergedCount: count(row.merged_count, "merged_count"),
    updatedAt: text(row.updated_at, "updated_at"),
  });
}

function candidateOf(row: Row): MergeCandidate {
  const state = text(row.state, "state");
  if (!["queued", "merging", "merged", "rejected"].includes(state)) {
    throw new Error("Merge record has an invalid state");
  }
  const scope: unknown = JSON.parse(text(row.scope, "scope"));
  if (!Array.isArray(scope)) throw new Error("Merge record has invalid scope");
  const dependsOn: unknown = JSON.parse(text(row.depends_on, "depends_on"));
  if (
    !Array.isArray(dependsOn) ||
    dependsOn.some((item) => typeof item !== "string")
  ) {
    throw new Error("Merge record has invalid depends_on");
  }
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    mergeId: text(row.merge_id, "merge_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    planRevision: count(row.plan_revision, "plan_revision"),
    briefId: text(row.brief_id, "brief_id"),
    taskId: text(row.task_id, "task_id"),
    candidateDigest: text(row.candidate_digest, "candidate_digest"),
    baseDigest: text(row.base_digest, "base_digest"),
    scope: Object.freeze(scope as MergeCandidate["scope"]),
    dependsOn: Object.freeze(dependsOn as string[]),
    state: state as MergeCandidate["state"],
    mergeOrdinal:
      row.merge_ordinal === null
        ? null
        : count(row.merge_ordinal, "merge_ordinal"),
    integrationDigest: nullableText(
      row.integration_digest,
      "integration_digest",
    ),
    recheckCandidateDigest: nullableText(
      row.recheck_candidate_digest,
      "recheck_candidate_digest",
    ),
    recheckReceiptId: nullableText(
      row.recheck_receipt_id,
      "recheck_receipt_id",
    ),
    rejectedReason: nullableText(row.rejected_reason, "rejected_reason"),
    queuedAt: text(row.queued_at, "queued_at"),
    settledAt: nullableText(row.settled_at, "settled_at"),
  });
}

export function sqliteMerge(db: DatabaseSync): MergeStore {
  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },

    getHead(projectId, seshId) {
      const row = db
        .prepare(
          `SELECT * FROM sesh_integration WHERE project_id = ? AND sesh_id = ?`,
        )
        .get(projectId, seshId);
      return row === undefined ? undefined : headOf(row as Row);
    },

    setHead(head) {
      db.prepare(
        `INSERT INTO sesh_integration
           (project_id, sesh_id, head_digest, merged_count, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (project_id, sesh_id) DO UPDATE SET
           head_digest = excluded.head_digest,
           merged_count = excluded.merged_count,
           updated_at = excluded.updated_at`,
      ).run(
        head.projectId,
        head.seshId,
        head.headDigest,
        head.mergedCount,
        head.updatedAt,
      );
    },

    findByTask(projectId, seshId, planRevision, taskId) {
      const row = db
        .prepare(
          `SELECT * FROM merge_queue
            WHERE project_id = ? AND sesh_id = ? AND plan_revision = ?
              AND task_id = ?`,
        )
        .get(projectId, seshId, planRevision, taskId);
      return row === undefined ? undefined : candidateOf(row as Row);
    },

    getCandidate(projectId, mergeId) {
      const row = db
        .prepare(
          `SELECT * FROM merge_queue WHERE project_id = ? AND merge_id = ?`,
        )
        .get(projectId, mergeId);
      return row === undefined ? undefined : candidateOf(row as Row);
    },

    insertCandidate(candidate) {
      db.prepare(
        `INSERT INTO merge_queue (
           project_id, merge_id, sesh_id, plan_revision, brief_id, task_id,
           candidate_digest, base_digest, scope, depends_on, state,
           merge_ordinal, integration_digest, recheck_candidate_digest,
           recheck_receipt_id, rejected_reason, queued_at, settled_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                   NULL, NULL, NULL, NULL, NULL, ?, NULL)`,
      ).run(
        candidate.projectId,
        candidate.mergeId,
        candidate.seshId,
        candidate.planRevision,
        candidate.briefId,
        candidate.taskId,
        candidate.candidateDigest,
        candidate.baseDigest,
        JSON.stringify(candidate.scope.map((entry) => ({ ...entry }))),
        JSON.stringify([...candidate.dependsOn]),
        candidate.state,
        candidate.queuedAt,
      );
    },

    listCandidates(projectId, seshId) {
      return Object.freeze(
        db
          .prepare(
            `SELECT * FROM merge_queue
              WHERE project_id = ? AND sesh_id = ?
              ORDER BY queued_at, task_id`,
          )
          .all(projectId, seshId)
          .map((row) => candidateOf(row as Row)),
      );
    },

    beginMerge(projectId, mergeId) {
      // `state = 'queued'` is the slot: a candidate already merging, merged or
      // rejected changes nothing, and the partial unique index refuses a
      // second merging row for the Session even if this one matched.
      try {
        const result = db
          .prepare(
            `UPDATE merge_queue SET state = 'merging'
              WHERE project_id = ? AND merge_id = ? AND state = 'queued'`,
          )
          .run(projectId, mergeId);
        return result.changes === 1;
      } catch (error) {
        // The partial unique index is the real guarantee that one candidate of
        // a Session is mid-merge at a time. It reports as a constraint
        // violation, and the interface here promises false, so the backstop is
        // translated rather than leaked as a raw SQLite error.
        if (/UNIQUE constraint failed: merge_queue/.test(String(error))) {
          return false;
        }
        throw error;
      }
    },

    settleMerge(
      projectId,
      mergeId,
      state,
      mergeOrdinal,
      integrationDigest,
      recheckReceiptId,
      recheckCandidateDigest,
      rejectedReason,
      settledAt,
    ) {
      const result = db
        .prepare(
          `UPDATE merge_queue
              SET state = ?, merge_ordinal = ?, integration_digest = ?,
                  recheck_receipt_id = ?, recheck_candidate_digest = ?,
                  rejected_reason = ?, settled_at = ?
            WHERE project_id = ? AND merge_id = ?
              AND state IN ('queued', 'merging')`,
        )
        .run(
          state,
          mergeOrdinal,
          integrationDigest,
          recheckReceiptId,
          recheckCandidateDigest,
          rejectedReason,
          settledAt,
          projectId,
          mergeId,
        );
      return result.changes === 1;
    },
  };
}
