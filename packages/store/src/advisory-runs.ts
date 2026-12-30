import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

export type AdvisoryRun = Readonly<{
  projectId: string;
  adviceKey: string;
  launchDigest: string;
  launch: unknown;
  createdAt: string;
}>;

export type AdvisoryEvent = Readonly<{ type: string; payload: unknown }>;

function text(value: SQLOutputValue | undefined): string {
  if (typeof value !== "string") throw new Error("Invalid advice row");
  return value;
}

export function sqliteAdvisoryRuns(db: DatabaseSync) {
  return {
    insert(run: AdvisoryRun): void {
      db.prepare(
        "INSERT INTO advisory_runs (project_id,advice_key,launch_digest,launch,created_at) VALUES (?,?,?,?,?)",
      ).run(
        run.projectId,
        run.adviceKey,
        run.launchDigest,
        JSON.stringify(run.launch),
        run.createdAt,
      );
    },
    get(projectId: string, adviceKey: string): AdvisoryRun | undefined {
      const row = db
        .prepare(
          "SELECT * FROM advisory_runs WHERE project_id=? AND advice_key=?",
        )
        .get(projectId, adviceKey);
      if (!row) return undefined;
      return {
        projectId,
        adviceKey,
        launchDigest: text(row.launch_digest),
        launch: JSON.parse(text(row.launch)),
        createdAt: text(row.created_at),
      };
    },
    /** Advice not yet ready or refused, across projects. */
    unsettled(): { projectId: string; adviceKey: string }[] {
      return db
        .prepare(
          `SELECT project_id, advice_key FROM advisory_runs a WHERE NOT EXISTS (
             SELECT 1 FROM advisory_run_events e
             WHERE e.project_id = a.project_id AND e.advice_key = a.advice_key
               AND e.type IN ('advice.ready', 'advice.refused'))
           ORDER BY a.created_at, a.advice_key`,
        )
        .all()
        .map((row) => ({
          projectId: text(row.project_id),
          adviceKey: text(row.advice_key),
        }));
    },
    append(
      projectId: string,
      adviceKey: string,
      type: string,
      payload: unknown,
      observedAt: string,
    ): void {
      db.prepare(
        "INSERT INTO advisory_run_events (project_id,advice_key,type,payload,observed_at) VALUES (?,?,?,?,?)",
      ).run(projectId, adviceKey, type, JSON.stringify(payload), observedAt);
    },
    events(projectId: string, adviceKey: string): AdvisoryEvent[] {
      return db
        .prepare(
          "SELECT type,payload FROM advisory_run_events WHERE project_id=? AND advice_key=? ORDER BY seq",
        )
        .all(projectId, adviceKey)
        .map((row) => ({
          type: text(row.type),
          payload: JSON.parse(text(row.payload)),
        }));
    },
  };
}
