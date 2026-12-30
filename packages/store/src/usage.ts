/**
 * B5-09 — SQLite storage for observed provider usage.
 *
 * Nulls are carried through in both directions without substitution: a column
 * that is NULL reads back as null and is never turned into zero on the way.
 * That is the whole point of the table, so it is enforced here rather than
 * trusted to each reader.
 */

import type { UsageEvent, UsageStore } from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Usage event has an invalid ${field}`);
  }
  return value;
}

function nullableText(value: SQLOutputValue, field: string): string | null {
  return value === null ? null : text(value, field);
}

function nullableCount(value: SQLOutputValue, field: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Usage event has an invalid ${field}`);
  }
  return value;
}

function eventOf(row: Row): UsageEvent {
  const provider = text(row.provider, "provider");
  if (provider !== "claude" && provider !== "codex") {
    throw new Error("Usage event has an invalid provider");
  }
  const attempt = nullableCount(row.attempt, "attempt");
  if (attempt === null || attempt < 1) {
    throw new Error("Usage event has an invalid attempt");
  }
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    usageId: text(row.usage_id, "usage_id"),
    runId: text(row.run_id, "run_id"),
    taskId: nullableText(row.task_id, "task_id"),
    attempt,
    provider,
    nativeThreadId: nullableText(row.native_thread_id, "native_thread_id"),
    nativeTurnId: text(row.native_turn_id, "native_turn_id"),
    // Unreported is null, here as in the column. No defaulting anywhere.
    model: nullableText(row.model, "model"),
    effort: nullableText(row.effort, "effort"),
    inputTokens: nullableCount(row.input_tokens, "input_tokens"),
    cachedInputTokens: nullableCount(
      row.cached_input_tokens,
      "cached_input_tokens",
    ),
    outputTokens: nullableCount(row.output_tokens, "output_tokens"),
    reasoningOutputTokens: nullableCount(
      row.reasoning_output_tokens,
      "reasoning_output_tokens",
    ),
    startedAt: nullableText(row.started_at, "started_at"),
    endedAt: nullableText(row.ended_at, "ended_at"),
    observedAt: text(row.observed_at, "observed_at"),
    reportDigest: text(row.report_digest, "report_digest"),
    supersededBy: nullableText(row.superseded_by, "superseded_by"),
  });
}

export function sqliteUsage(db: DatabaseSync): UsageStore {
  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },

    findByDigest(projectId, runId, nativeTurnId, reportDigest) {
      const row = db
        .prepare(
          `SELECT * FROM provider_usage_events
            WHERE project_id = ? AND run_id = ? AND native_turn_id = ?
              AND report_digest = ?`,
        )
        .get(projectId, runId, nativeTurnId, reportDigest);
      return row === undefined ? undefined : eventOf(row as Row);
    },

    currentForTurn(projectId, runId, nativeTurnId) {
      const row = db
        .prepare(
          `SELECT * FROM provider_usage_events
            WHERE project_id = ? AND run_id = ? AND native_turn_id = ?
              AND superseded_by IS NULL
            ORDER BY observed_at DESC, usage_id DESC LIMIT 1`,
        )
        .get(projectId, runId, nativeTurnId);
      return row === undefined ? undefined : eventOf(row as Row);
    },

    insertEvent(event) {
      db.prepare(
        `INSERT INTO provider_usage_events (
           project_id, usage_id, run_id, task_id, attempt, provider,
           native_thread_id, native_turn_id, model, effort, input_tokens,
           cached_input_tokens, output_tokens, reasoning_output_tokens,
           started_at, ended_at, observed_at, report_digest, superseded_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        event.projectId,
        event.usageId,
        event.runId,
        event.taskId,
        event.attempt,
        event.provider,
        event.nativeThreadId,
        event.nativeTurnId,
        event.model,
        event.effort,
        event.inputTokens,
        event.cachedInputTokens,
        event.outputTokens,
        event.reasoningOutputTokens,
        event.startedAt,
        event.endedAt,
        event.observedAt,
        event.reportDigest,
      );
    },

    supersede(projectId, usageId, bySupersedingId) {
      // `superseded_by IS NULL` makes the correction link write-once in the
      // WHERE clause as well as in the trigger, so a concurrent corrector
      // cannot relink an event that was already replaced.
      const result = db
        .prepare(
          `UPDATE provider_usage_events SET superseded_by = ?
            WHERE project_id = ? AND usage_id = ? AND superseded_by IS NULL`,
        )
        .run(bySupersedingId, projectId, usageId);
      return result.changes === 1;
    },

    listForRun(projectId, runId) {
      return Object.freeze(
        db
          .prepare(
            `SELECT * FROM provider_usage_events
              WHERE project_id = ? AND run_id = ?
              ORDER BY observed_at, usage_id`,
          )
          .all(projectId, runId)
          .map((row) => eventOf(row as Row)),
      );
    },
  };
}
