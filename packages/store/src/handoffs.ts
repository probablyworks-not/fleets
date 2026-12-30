/**
 * B5-02 — SQLite storage for bounded ask/handoff.
 *
 * The brief a handoff is asked from is read through the existing `task_briefs`
 * table rather than a second copy of staffing, so a handoff can only ever name
 * a brief that was really staffed, and reads the same context reference the
 * brief holds.
 */

import type { HandoffBrief, HandoffStore, TaskHandoff } from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Handoff has an invalid ${field}`);
  }
  return value;
}

function nullableText(value: SQLOutputValue, field: string): string | null {
  return value === null ? null : text(value, field);
}

function handoffOf(row: Row): TaskHandoff {
  const state = text(row.state, "state");
  if (!["open", "answered", "expired", "canceled"].includes(state)) {
    throw new Error("Handoff has an invalid state");
  }
  const depth = row.depth;
  if (typeof depth !== "number" || !Number.isSafeInteger(depth) || depth < 0) {
    throw new Error("Handoff has an invalid depth");
  }
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    handoffId: text(row.handoff_id, "handoff_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    chainId: text(row.chain_id, "chain_id"),
    depth,
    parentHandoffId: nullableText(row.parent_handoff_id, "parent_handoff_id"),
    fromBriefId: text(row.from_brief_id, "from_brief_id"),
    fromRole: text(row.from_role, "from_role"),
    toRole: text(row.to_role, "to_role"),
    kind: text(row.kind, "kind") as TaskHandoff["kind"],
    question: text(row.question, "question"),
    contextId: text(row.context_id, "context_id"),
    contextDigest: text(row.context_digest, "context_digest"),
    correlationId: text(row.correlation_id, "correlation_id"),
    state: state as TaskHandoff["state"],
    askedAt: text(row.asked_at, "asked_at"),
    expiresAt: text(row.expires_at, "expires_at"),
    answeredAt: nullableText(row.answered_at, "answered_at"),
    answeredBy: nullableText(row.answered_by, "answered_by"),
    answer: nullableText(row.answer, "answer"),
    requestFingerprint: text(row.request_fingerprint, "request_fingerprint"),
  });
}

export function sqliteHandoffs(db: DatabaseSync): HandoffStore {
  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },

    getBrief(projectId, briefId): HandoffBrief | undefined {
      const row = db
        .prepare(
          `SELECT brief_id, sesh_id, role, context_id, context_digest
             FROM task_briefs WHERE project_id = ? AND brief_id = ?`,
        )
        .get(projectId, briefId) as Row | undefined;
      if (row === undefined) return undefined;
      return Object.freeze({
        briefId: text(row.brief_id, "brief_id"),
        seshId: text(row.sesh_id, "sesh_id"),
        role: text(row.role, "role"),
        contextId: text(row.context_id, "context_id"),
        contextDigest: text(row.context_digest, "context_digest"),
      });
    },

    findByKey(projectId, idempotencyKey) {
      const row = db
        .prepare(
          `SELECT * FROM task_handoffs
            WHERE project_id = ? AND idempotency_key = ?`,
        )
        .get(projectId, idempotencyKey);
      return row === undefined ? undefined : handoffOf(row as Row);
    },

    getHandoff(projectId, handoffId) {
      const row = db
        .prepare(
          `SELECT * FROM task_handoffs WHERE project_id = ? AND handoff_id = ?`,
        )
        .get(projectId, handoffId);
      return row === undefined ? undefined : handoffOf(row as Row);
    },

    chain(projectId, chainId) {
      return Object.freeze(
        db
          .prepare(
            `SELECT * FROM task_handoffs
              WHERE project_id = ? AND chain_id = ?
              ORDER BY depth, asked_at, handoff_id`,
          )
          .all(projectId, chainId)
          .map((row) => handoffOf(row as Row)),
      );
    },

    insertHandoff(handoff) {
      db.prepare(
        `INSERT INTO task_handoffs (
           project_id, handoff_id, sesh_id, chain_id, depth, parent_handoff_id,
           from_brief_id, from_role, to_role, kind, question, context_id,
           context_digest, correlation_id, idempotency_key, request_fingerprint,
           state, asked_at, expires_at, answered_at, answered_by, answer
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                   NULL, NULL, NULL)`,
      ).run(
        handoff.projectId,
        handoff.handoffId,
        handoff.seshId,
        handoff.chainId,
        handoff.depth,
        handoff.parentHandoffId,
        handoff.fromBriefId,
        handoff.fromRole,
        handoff.toRole,
        handoff.kind,
        handoff.question,
        handoff.contextId,
        handoff.contextDigest,
        handoff.correlationId,
        // The service holds the key; the row carries it so a replay is found
        // by the same unique index that refuses a second ask under it.
        handoff.idempotencyKey,
        handoff.requestFingerprint,
        handoff.state,
        handoff.askedAt,
        handoff.expiresAt,
      );
    },

    settle(projectId, handoffId, state, answeredAt, answeredBy, answer) {
      // `state = 'open'` in the WHERE clause enforces one-reply a second time,
      // so a concurrent writer that passed the service's check cannot settle
      // an already settled handoff.
      const result = db
        .prepare(
          `UPDATE task_handoffs
              SET state = ?, answered_at = ?, answered_by = ?, answer = ?
            WHERE project_id = ? AND handoff_id = ? AND state = 'open'`,
        )
        .run(state, answeredAt, answeredBy, answer, projectId, handoffId);
      return result.changes === 1;
    },

    inbox(projectId, toRole) {
      return Object.freeze(
        db
          .prepare(
            `SELECT * FROM task_handoffs
              WHERE project_id = ? AND to_role = ? AND state = 'open'
              ORDER BY asked_at, handoff_id`,
          )
          .all(projectId, toRole)
          .map((row) => handoffOf(row as Row)),
      );
    },
  };
}
