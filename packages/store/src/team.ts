/**
 * Team execution records: what one person approved, what then happened, and the
 * messages agents and the person exchanged. Append-only except the lock, which
 * only stops two callers advancing one Session at once.
 */
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

export type MessageKind = "question" | "answer" | "handoff" | "review" | "note";
export type PartyKind = "user" | "conductor" | "agent";

export type TeamMessage = Readonly<{
  projectId: string;
  messageId: string;
  seshId: string;
  threadId: string;
  replyTo: string | null;
  depth: number;
  kind: MessageKind;
  senderKind: PartyKind;
  senderId: string;
  recipientKind: PartyKind;
  recipientId: string;
  taskId: string | null;
  sourceRunKey: string | null;
  body: string;
  createdAt: string;
  expiresAt: string;
}>;
export type NumberedMessage = TeamMessage & Readonly<{ sequence: number }>;

export type TeamGrant = Readonly<{
  projectId: string;
  grantId: string;
  seshId: string;
  digest: string;
  body: unknown;
  approvedBy: string;
  approvedAt: string;
  expiresAt: string;
}>;

export type TeamEvent = Readonly<{
  sequence: number;
  grantId: string | null;
  taskId: string | null;
  runKey: string | null;
  type: string;
  payload: Record<string, unknown>;
  at: string;
}>;

type Row = Record<string, SQLOutputValue>;
const nullable = (value: SQLOutputValue | undefined) =>
  typeof value === "string" ? value : null;

function messageOf(row: Row): NumberedMessage {
  return Object.freeze({
    sequence: Number(row.seq),
    projectId: String(row.project_id),
    messageId: String(row.message_id),
    seshId: String(row.sesh_id),
    threadId: String(row.thread_id),
    replyTo: nullable(row.reply_to),
    depth: Number(row.depth),
    kind: String(row.kind) as MessageKind,
    senderKind: String(row.sender_kind) as PartyKind,
    senderId: String(row.sender_id),
    recipientKind: String(row.recipient_kind) as PartyKind,
    recipientId: String(row.recipient_id),
    taskId: nullable(row.task_id),
    sourceRunKey: nullable(row.source_run_key),
    body: String(row.body),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  });
}

function grantOf(row: Row): TeamGrant {
  return Object.freeze({
    projectId: String(row.project_id),
    grantId: String(row.grant_id),
    seshId: String(row.sesh_id),
    digest: String(row.digest),
    body: JSON.parse(String(row.body)) as unknown,
    approvedBy: String(row.approved_by),
    approvedAt: String(row.approved_at),
    expiresAt: String(row.expires_at),
  });
}

export function sqliteTeam(db: DatabaseSync) {
  const messageByKey = (projectId: string, dedupeKey: string) => {
    const row = db
      .prepare(
        "SELECT * FROM team_messages WHERE project_id=? AND dedupe_key=?",
      )
      .get(projectId, dedupeKey);
    return row && messageOf(row);
  };
  return {
    transaction: <T>(work: () => T): T =>
      db.isTransaction ? work() : immediateTransaction(db, work),

    // -- messages ----------------------------------------------------------
    /** The same dedupe key returns the first message; nothing is rewritten. */
    addMessage(message: TeamMessage, dedupeKey: string): NumberedMessage {
      const earlier = messageByKey(message.projectId, dedupeKey);
      if (earlier) return earlier;
      db.prepare(
        "INSERT INTO team_messages (project_id,message_id,sesh_id,thread_id,reply_to,depth,kind,sender_kind,sender_id,recipient_kind,recipient_id,task_id,source_run_key,body,dedupe_key,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        message.projectId,
        message.messageId,
        message.seshId,
        message.threadId,
        message.replyTo,
        message.depth,
        message.kind,
        message.senderKind,
        message.senderId,
        message.recipientKind,
        message.recipientId,
        message.taskId,
        message.sourceRunKey,
        message.body,
        dedupeKey,
        message.createdAt,
        message.expiresAt,
      );
      return messageByKey(message.projectId, dedupeKey)!;
    },
    messageByKey,
    message(projectId: string, messageId: string): NumberedMessage | undefined {
      const row = db
        .prepare(
          "SELECT * FROM team_messages WHERE project_id=? AND message_id=?",
        )
        .get(projectId, messageId);
      return row && messageOf(row);
    },
    messages(
      projectId: string,
      seshId: string,
      afterSequence: number,
      limit: number,
    ): readonly NumberedMessage[] {
      return db
        .prepare(
          "SELECT * FROM team_messages WHERE project_id=? AND sesh_id=? AND seq>? ORDER BY seq LIMIT ?",
        )
        .all(projectId, seshId, afterSequence, limit)
        .map(messageOf);
    },
    /** Unexpired messages to this agent that no run has carried yet. */
    pending(
      projectId: string,
      seshId: string,
      agentId: string,
      now: string,
      limit: number,
    ): readonly NumberedMessage[] {
      return db
        .prepare(
          `SELECT * FROM team_messages m WHERE project_id=? AND sesh_id=?
             AND recipient_kind='agent' AND recipient_id=? AND expires_at>?
             AND NOT EXISTS (SELECT 1 FROM team_message_deliveries d
               WHERE d.project_id=m.project_id AND d.message_id=m.message_id)
           ORDER BY seq LIMIT ?`,
        )
        .all(projectId, seshId, agentId, now, limit)
        .map(messageOf);
    },
    delivered(
      projectId: string,
      messageId: string,
      runKey: string,
      at: string,
    ): void {
      db.prepare(
        "INSERT INTO team_message_deliveries (project_id,message_id,run_key,delivered_at) VALUES (?,?,?,?)",
      ).run(projectId, messageId, runKey, at);
    },
    deliveries(projectId: string, messageId: string) {
      return db
        .prepare(
          "SELECT run_key, delivered_at FROM team_message_deliveries WHERE project_id=? AND message_id=? ORDER BY delivered_at",
        )
        .all(projectId, messageId)
        .map((row) => ({
          runKey: String(row.run_key),
          deliveredAt: String(row.delivered_at),
        }));
    },

    // -- grants and events -------------------------------------------------
    insertGrant(grant: TeamGrant): void {
      db.prepare(
        "INSERT INTO team_grants (project_id,grant_id,sesh_id,digest,body,approved_by,approved_at,expires_at) VALUES (?,?,?,?,?,?,?,?)",
      ).run(
        grant.projectId,
        grant.grantId,
        grant.seshId,
        grant.digest,
        JSON.stringify(grant.body),
        grant.approvedBy,
        grant.approvedAt,
        grant.expiresAt,
      );
    },
    grant(projectId: string, grantId: string): TeamGrant | undefined {
      const row = db
        .prepare("SELECT * FROM team_grants WHERE project_id=? AND grant_id=?")
        .get(projectId, grantId);
      return row && grantOf(row);
    },
    latestGrant(projectId: string, seshId: string): TeamGrant | undefined {
      const row = db
        .prepare(
          "SELECT * FROM team_grants WHERE project_id=? AND sesh_id=? ORDER BY rowid DESC LIMIT 1",
        )
        .get(projectId, seshId);
      return row && grantOf(row);
    },
    /**
     * CON-16 — every grant that is still live, across every project.
     *
     * The host driver needs this because it is not looking at one Session: it
     * drains the work that exists. The three conditions are the same ones
     * `liveGrant` applies to a single Session, written once in SQL so the
     * driver and the per-Session check cannot disagree about what "live"
     * means — unexpired, not ended, and the newest grant for its Session, so
     * a superseded grant is never advanced again.
     */
    liveGrants(at: string, limit: number): readonly TeamGrant[] {
      return db
        .prepare(
          `SELECT g.* FROM team_grants g
           WHERE g.expires_at > ?
             AND g.rowid = (
               SELECT max(x.rowid) FROM team_grants x
               WHERE x.project_id = g.project_id AND x.sesh_id = g.sesh_id
             )
             AND NOT EXISTS (
               SELECT 1 FROM team_events e
               WHERE e.project_id = g.project_id
                 AND e.grant_id = g.grant_id
                 AND e.type IN ('grant.stopped','grant.blocked','grant.completed')
             )
           ORDER BY g.rowid LIMIT ?`,
        )
        .all(at, limit)
        .map(grantOf);
    },
    append(
      projectId: string,
      seshId: string,
      event: Omit<TeamEvent, "sequence" | "payload"> & { payload?: object },
    ): void {
      db.prepare(
        "INSERT INTO team_events (project_id,sesh_id,grant_id,task_id,run_key,type,payload,at) VALUES (?,?,?,?,?,?,?,?)",
      ).run(
        projectId,
        seshId,
        event.grantId,
        event.taskId,
        event.runKey,
        event.type,
        JSON.stringify(event.payload ?? {}),
        event.at,
      );
    },
    events(projectId: string, grantId: string): readonly TeamEvent[] {
      return db
        .prepare(
          "SELECT * FROM team_events WHERE project_id=? AND grant_id=? ORDER BY seq",
        )
        .all(projectId, grantId)
        .map((row) =>
          Object.freeze({
            sequence: Number(row.seq),
            grantId: nullable(row.grant_id),
            taskId: nullable(row.task_id),
            runKey: nullable(row.run_key),
            type: String(row.type),
            payload: JSON.parse(String(row.payload)) as Record<string, unknown>,
            at: String(row.at),
          }),
        );
    },

    // -- the advance lock --------------------------------------------------
    /** False while another holder's lock is unexpired. */
    lock(
      projectId: string,
      seshId: string,
      holder: string,
      now: string,
      expiresAt: string,
    ): boolean {
      db.prepare(
        "DELETE FROM team_locks WHERE project_id=? AND sesh_id=? AND expires_at<=?",
      ).run(projectId, seshId, now);
      return (
        db
          .prepare(
            "INSERT OR IGNORE INTO team_locks (project_id,sesh_id,holder,expires_at) VALUES (?,?,?,?)",
          )
          .run(projectId, seshId, holder, expiresAt).changes === 1
      );
    },
    unlock(projectId: string, seshId: string, holder: string): void {
      db.prepare(
        "DELETE FROM team_locks WHERE project_id=? AND sesh_id=? AND holder=?",
      ).run(projectId, seshId, holder);
    },
  };
}
