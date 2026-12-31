import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

export type ConductorEvent = Readonly<{
  turnKey: string;
  type: string;
  payload: unknown;
  at: string;
}>;

function text(value: SQLOutputValue | undefined): string {
  if (typeof value !== "string") throw new Error("Invalid conversation row");
  return value;
}

const event = (row: Record<string, SQLOutputValue>): ConductorEvent => ({
  turnKey: text(row.turn_key),
  type: text(row.type),
  payload: JSON.parse(text(row.payload)),
  at: text(row.at),
});

export function sqliteConductorLog(db: DatabaseSync) {
  return {
    append(
      projectId: string,
      turnKey: string,
      type: string,
      payload: unknown,
      at: string,
    ): void {
      db.prepare(
        "INSERT INTO conductor_log (project_id,turn_key,type,payload,at) VALUES (?,?,?,?,?)",
      ).run(projectId, turnKey, type, JSON.stringify(payload), at);
    },
    /** Every event of the last `turns` messages, oldest first. */
    recent(projectId: string, turns: number): ConductorEvent[] {
      return db
        .prepare(
          `SELECT turn_key,type,payload,at FROM conductor_log
           WHERE project_id=? AND turn_key IN (
             SELECT turn_key FROM conductor_log
             WHERE project_id=? AND type='turn.started'
             ORDER BY seq DESC LIMIT ?)
           ORDER BY seq`,
        )
        .all(projectId, projectId, turns)
        .map(event);
    },
    /** The latest thing a team run recorded for a Session, if anything. */
    lastTeamEvent(projectId: string, seshId: string): string | null {
      const row = db
        .prepare(
          "SELECT type FROM team_events WHERE project_id=? AND sesh_id=? ORDER BY seq DESC LIMIT 1",
        )
        .get(projectId, seshId);
      return row ? text(row.type) : null;
    },
    turn(projectId: string, turnKey: string): ConductorEvent[] {
      return db
        .prepare(
          "SELECT turn_key,type,payload,at FROM conductor_log WHERE project_id=? AND turn_key=? ORDER BY seq",
        )
        .all(projectId, turnKey)
        .map(event);
    },
    /** Messages with neither a reply nor a failure, across projects. */
    unsettled(): { projectId: string; turnKey: string }[] {
      return db
        .prepare(
          `SELECT project_id, turn_key FROM conductor_log a
           WHERE type='turn.started' AND NOT EXISTS (
             SELECT 1 FROM conductor_log e
             WHERE e.project_id = a.project_id AND e.turn_key = a.turn_key
               AND e.type IN ('turn.reply', 'turn.failed'))
           ORDER BY a.seq`,
        )
        .all()
        .map((row) => ({
          projectId: text(row.project_id),
          turnKey: text(row.turn_key),
        }));
    },
  };
}
