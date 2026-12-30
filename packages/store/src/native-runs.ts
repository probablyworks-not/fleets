import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

/** The launch a person consented to, bound before any external effect. */
export type NativeRun = Readonly<{
  projectId: string;
  runKey: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  launchDigest: string;
  launch: unknown;
  leaseId: string;
  assignmentId: string;
  createdAt: string;
}>;

export type NativeRunEvent = Readonly<{
  sequence: number;
  type: string;
  payload: unknown;
  observedAt: string;
}>;

function text(value: SQLOutputValue | undefined): string {
  if (typeof value !== "string") throw new Error("Invalid native run row");
  return value;
}

export function sqliteNativeRuns(db: DatabaseSync) {
  return {
    insert(run: NativeRun): void {
      db.prepare(
        "INSERT INTO native_runs (project_id,run_key,sesh_id,plan_revision,task_id,launch_digest,launch,lease_id,assignment_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      ).run(
        run.projectId,
        run.runKey,
        run.seshId,
        run.planRevision,
        run.taskId,
        run.launchDigest,
        JSON.stringify(run.launch),
        run.leaseId,
        run.assignmentId,
        run.createdAt,
      );
    },
    get(projectId: string, runKey: string): NativeRun | undefined {
      const row = db
        .prepare("SELECT * FROM native_runs WHERE project_id=? AND run_key=?")
        .get(projectId, runKey);
      if (!row) return undefined;
      return {
        projectId,
        runKey,
        seshId: text(row.sesh_id),
        planRevision: Number(row.plan_revision),
        taskId: text(row.task_id),
        launchDigest: text(row.launch_digest),
        launch: JSON.parse(text(row.launch)),
        leaseId: text(row.lease_id),
        assignmentId: text(row.assignment_id),
        createdAt: text(row.created_at),
      };
    },
    append(
      projectId: string,
      runKey: string,
      type: string,
      payload: unknown,
      observedAt: string,
    ): void {
      db.prepare(
        "INSERT INTO native_run_events (project_id,run_key,type,payload,observed_at) VALUES (?,?,?,?,?)",
      ).run(projectId, runKey, type, JSON.stringify(payload), observedAt);
    },
    events(
      projectId: string,
      runKey: string,
      afterSequence = 0,
      limit = 1000,
    ): NativeRunEvent[] {
      return db
        .prepare(
          "SELECT seq,type,payload,observed_at FROM native_run_events WHERE project_id=? AND run_key=? AND seq>? ORDER BY seq LIMIT ?",
        )
        .all(projectId, runKey, afterSequence, limit)
        .map((row) => ({
          sequence: Number(row.seq),
          type: text(row.type),
          payload: JSON.parse(text(row.payload)),
          observedAt: text(row.observed_at),
        }));
    },
  };
}
