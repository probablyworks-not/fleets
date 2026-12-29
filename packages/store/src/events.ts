import { createHash } from "node:crypto";
import {
  eventPage,
  JournalError,
  normalizeSeshCommand,
  seshService,
} from "@flock/domain";
import type { SeshCommand, SeshEvent, SeshProjection } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { sqliteSeshes } from "./seshes.ts";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function projection(row: Row): SeshProjection {
  const { project_id, sesh_id, sesh_version, status, seq, created_at } = row;
  if (
    typeof project_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof sesh_version !== "number" ||
    !Number.isSafeInteger(sesh_version) ||
    (status !== "draft" && status !== "canceled") ||
    typeof seq !== "number" ||
    !Number.isSafeInteger(seq) ||
    typeof created_at !== "string"
  )
    throw new Error("Invalid stored Sesh projection");
  return {
    projectId: project_id,
    seshId: sesh_id,
    seshVersion: sesh_version,
    status,
    sequence: seq,
    createdAt: created_at,
  };
}

function event(row: Row): SeshEvent {
  const { id, schema_version, type, actor, correlation_id, command_key } = row;
  if (
    typeof id !== "string" ||
    schema_version !== 1 ||
    (type !== "sesh.registered" &&
      type !== "sesh.canceled" &&
      type !== "sesh.reopened") ||
    typeof actor !== "string" ||
    typeof correlation_id !== "string" ||
    typeof command_key !== "string"
  )
    throw new Error("Invalid stored Sesh event");
  return {
    ...projection(row),
    id,
    schemaVersion: schema_version,
    type,
    actor,
    correlationId: correlation_id,
    causationKey: command_key,
  };
}

export function sqliteCommandJournal(
  db: DatabaseSync,
  clock: () => Date,
  createId: () => string,
  /**
   * True when the caller already holds a write transaction, as the Conductor
   * intake store does: command execution then joins that transaction instead
   * of opening a second one, which SQLite would refuse.
   */
  inTransaction = false,
) {
  const atomically = <T>(work: () => T): T =>
    inTransaction ? work() : immediateTransaction(db, work);
  const records = sqliteSeshes(db);
  // execute() owns the outer transaction; the participating Sesh service shares it.
  const seshes = seshService(
    { ...records, transaction: (work) => work() },
    createId,
    clock,
  );
  const findCommand = db.prepare(`
    SELECT j.fingerprint, e.* FROM command_journal j
    JOIN domain_events e USING (project_id, command_key)
    WHERE j.project_id = ? AND j.command_key = ?
  `);
  const insertCommand = db.prepare(
    "INSERT INTO command_journal VALUES (?, ?, ?)",
  );
  const insertEvent = db.prepare(`
    INSERT INTO domain_events (
      id, schema_version, type, project_id, sesh_id, sesh_version, status, actor,
      correlation_id, command_key, created_at
    ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
  `);
  const enqueue = db.prepare("INSERT INTO event_outbox (seq) VALUES (?)");
  const poll = db.prepare(`
    SELECT e.* FROM event_outbox o JOIN domain_events e USING (seq)
    WHERE e.project_id = ? AND o.acknowledged_at IS NULL ORDER BY e.seq LIMIT ?
  `);
  const events = db.prepare(
    "SELECT * FROM domain_events WHERE project_id = ? AND seq > ? ORDER BY seq LIMIT ?",
  );
  const findEvent = db.prepare(
    "SELECT * FROM domain_events WHERE project_id = ? AND id = ?",
  );
  const acknowledge = db.prepare(`
    UPDATE event_outbox SET acknowledged_at = ?
    WHERE seq = ? AND acknowledged_at IS NULL
  `);
  const upsert = db.prepare(`
    INSERT INTO sesh_status_projection VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (project_id, sesh_id) DO UPDATE SET
      sesh_version = excluded.sesh_version, status = excluded.status,
      seq = excluded.seq, created_at = excluded.created_at
    WHERE excluded.sesh_version > sesh_status_projection.sesh_version
  `);
  const getProjection = db.prepare(
    "SELECT * FROM sesh_status_projection WHERE project_id = ? AND sesh_id = ?",
  );

  function scopedEvent(projectId: string, id: string): SeshEvent {
    const row = findEvent.get(projectId, id);
    if (!row) throw new JournalError("not_found", "Event not found in project");
    return event(row);
  }

  return {
    execute(
      input: SeshCommand,
    ): Readonly<{ event: SeshEvent; replayed: boolean }> {
      const command = normalizeSeshCommand(input);
      const { projectId, idempotencyKey, actor, correlationId } = command;
      const fingerprint = createHash("sha256")
        .update(JSON.stringify(command))
        .digest("hex");
      return atomically(() => {
        const previous = findCommand.get(projectId, idempotencyKey);
        if (previous) {
          if (previous.fingerprint !== fingerprint) {
            throw new JournalError(
              "idempotency_conflict",
              "Command key was used for a different request",
            );
          }
          return { event: event(previous), replayed: true };
        }

        const change =
          command.type === "sesh.register"
            ? seshes.register(projectId, command.title)
            : command.type === "sesh.cancel"
              ? seshes.cancel(
                  projectId,
                  command.seshId,
                  command.expectedVersion,
                )
              : seshes.reopen(
                  projectId,
                  command.seshId,
                  command.expectedVersion,
                );
        const type =
          command.type === "sesh.register"
            ? "sesh.registered"
            : command.type === "sesh.cancel"
              ? "sesh.canceled"
              : "sesh.reopened";
        insertCommand.run(projectId, idempotencyKey, fingerprint);
        const row = insertEvent.get(
          createId(),
          type,
          projectId,
          change.id,
          change.version,
          change.status,
          actor,
          correlationId,
          idempotencyKey,
          change.changedAt,
        );
        if (!row) throw new Error("Event insertion returned no row");
        const committed = event(row);
        enqueue.run(committed.sequence);
        return { event: committed, replayed: false };
      });
    },
    eventsSince(projectId: string, afterSequence = 0, limit = 50): SeshEvent[] {
      eventPage(afterSequence, limit);
      return events.all(projectId, afterSequence, limit).map(event);
    },
    pending(projectId: string, limit = 50): SeshEvent[] {
      eventPage(0, limit);
      return poll.all(projectId, limit).map(event);
    },
    acknowledge(projectId: string, eventId: string): boolean {
      const item = scopedEvent(projectId, eventId);
      return (
        acknowledge.run(clock().toISOString(), item.sequence).changes === 1
      );
    },
    project(projectId: string, eventId: string): boolean {
      const item = scopedEvent(projectId, eventId);
      return (
        upsert.run(
          projectId,
          item.seshId,
          item.seshVersion,
          item.status,
          item.sequence,
          item.createdAt,
        ).changes === 1
      );
    },
    getProjection(
      projectId: string,
      seshId: string,
    ): SeshProjection | undefined {
      const row = getProjection.get(projectId, seshId);
      return row && projection(row);
    },
  };
}
