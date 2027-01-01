/**
 * CON-10 — where a run's stage and its history live.
 *
 * The row is the present tense and is mutable, because a run progresses and
 * the driver must read where it is without replaying anything. The events
 * beside it are the past tense and are immutable, so how a run reached its
 * stage — including every refusal on the way — is never rewritten by a retry.
 *
 * Nothing here decides anything. Stage transitions are the run machine's
 * business; this module stores what it decided and hands it back.
 */

import type { DatabaseSync } from "node:sqlite";

export const runStages = Object.freeze([
  "sizing",
  "specifying",
  "deriving",
  "staffing",
  "awaiting_approval",
  "running",
  "complete",
  "stopped",
  "failed",
] as const);
export type RunStage = (typeof runStages)[number];

/** A stage a run will never leave. */
export const settledStages: readonly RunStage[] = Object.freeze([
  "complete",
  "stopped",
  "failed",
]);

export type ConductorRun = Readonly<{
  projectId: string;
  runKey: string;
  ask: string;
  stage: RunStage;
  /** The sized envelope, once the Conductor has judged the work. */
  envelope: unknown;
  /** Where the specification belongs, once a size called for one. */
  prdPath: string | null;
  /** The Session the product manager writes it in. */
  prdSeshId: string | null;
  /** What one approval covers, once everything is assembled. */
  digest: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  /** Why it stopped or failed, in the person's terms. */
  reason: string | null;
  startedAt: string;
  changedAt: string;
}>;

export type ConductorRunEvent = Readonly<{
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
  at: string;
}>;

type Row = Record<string, unknown>;

const text = (value: unknown) => String(value);
const nullable = (value: unknown) =>
  value === null || value === undefined ? null : String(value);

function runOf(row: Row): ConductorRun {
  return Object.freeze({
    projectId: text(row.project_id),
    runKey: text(row.run_key),
    ask: text(row.ask),
    stage: text(row.stage) as RunStage,
    envelope:
      row.envelope === null || row.envelope === undefined
        ? null
        : (JSON.parse(String(row.envelope)) as unknown),
    prdPath: nullable(row.prd_path),
    prdSeshId: nullable(row.prd_sesh_id),
    digest: nullable(row.digest),
    approvedAt: nullable(row.approved_at),
    approvedBy: nullable(row.approved_by),
    reason: nullable(row.reason),
    startedAt: text(row.started_at),
    changedAt: text(row.changed_at),
  });
}

/** What may be written when a run moves on. Absent fields are left as they are. */
export type RunPatch = Readonly<{
  stage?: RunStage;
  envelope?: unknown;
  prdPath?: string | null;
  prdSeshId?: string | null;
  digest?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  reason?: string | null;
}>;

export function sqliteConductorRuns(db: DatabaseSync) {
  return {
    start(run: {
      projectId: string;
      runKey: string;
      ask: string;
      at: string;
    }): void {
      db.prepare(
        `INSERT INTO conductor_runs
         (project_id, run_key, ask, stage, started_at, changed_at)
         VALUES (?,?,?,'sizing',?,?)`,
      ).run(run.projectId, run.runKey, run.ask, run.at, run.at);
    },
    get(projectId: string, runKey: string): ConductorRun | undefined {
      const row = db
        .prepare(
          "SELECT * FROM conductor_runs WHERE project_id=? AND run_key=?",
        )
        .get(projectId, runKey);
      return row && runOf(row as Row);
    },
    /** Every run of a project, newest first. */
    list(projectId: string, limit: number): readonly ConductorRun[] {
      return db
        .prepare(
          `SELECT * FROM conductor_runs WHERE project_id=?
           ORDER BY started_at DESC, rowid DESC LIMIT ?`,
        )
        .all(projectId, limit)
        .map((row) => runOf(row as Row));
    },
    /**
     * Runs that have not settled, across every project.
     *
     * The host driver's entry point, and the reason the stage is a column
     * rather than something replayed: a pass reads one indexed row per run.
     */
    unsettled(limit: number): readonly ConductorRun[] {
      return db
        .prepare(
          `SELECT * FROM conductor_runs
           WHERE stage NOT IN ('complete','stopped','failed')
           ORDER BY changed_at LIMIT ?`,
        )
        .all(limit)
        .map((row) => runOf(row as Row));
    },
    /** Moves a run on. Only the fields given are written. */
    patch(
      projectId: string,
      runKey: string,
      patch: RunPatch,
      at: string,
    ): void {
      const columns: Record<keyof RunPatch, string> = {
        stage: "stage",
        envelope: "envelope",
        prdPath: "prd_path",
        prdSeshId: "prd_sesh_id",
        digest: "digest",
        approvedAt: "approved_at",
        approvedBy: "approved_by",
        reason: "reason",
      };
      const sets: string[] = [];
      const values: (string | null)[] = [];
      for (const [field, column] of Object.entries(columns) as [
        keyof RunPatch,
        string,
      ][]) {
        if (!Object.hasOwn(patch, field)) continue;
        const value = patch[field];
        sets.push(`${column}=?`);
        values.push(
          value === null || value === undefined
            ? null
            : field === "envelope"
              ? JSON.stringify(value)
              : String(value),
        );
      }
      if (sets.length === 0) return;
      db.prepare(
        `UPDATE conductor_runs SET ${sets.join(",")}, changed_at=?
         WHERE project_id=? AND run_key=?`,
      ).run(...values, at, projectId, runKey);
    },
    append(
      projectId: string,
      runKey: string,
      type: string,
      payload: unknown,
      at: string,
    ): void {
      db.prepare(
        `INSERT INTO conductor_run_events (project_id, run_key, type, payload, at)
         VALUES (?,?,?,?,?)`,
      ).run(projectId, runKey, type, JSON.stringify(payload ?? {}), at);
    },
    events(projectId: string, runKey: string): readonly ConductorRunEvent[] {
      return db
        .prepare(
          `SELECT seq, type, payload, at FROM conductor_run_events
           WHERE project_id=? AND run_key=? ORDER BY seq`,
        )
        .all(projectId, runKey)
        .map((row) =>
          Object.freeze({
            sequence: Number((row as Row).seq),
            type: text((row as Row).type),
            payload: JSON.parse(String((row as Row).payload)) as Record<
              string,
              unknown
            >,
            at: text((row as Row).at),
          }),
        );
    },
  };
}
