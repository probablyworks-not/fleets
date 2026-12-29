import { seshService } from "@flock/domain";
import type { GoalContent, GoalRevision, Sesh } from "@flock/domain";
import type {
  ConfirmOutcome,
  ProposalContent,
  ProposalState,
  ProposalStore,
  RoutingCandidate,
  StoredProposal,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { sqliteCommandJournal } from "./events.ts";
import { sqliteSeshes } from "./seshes.ts";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function decode(row: Row): StoredProposal {
  const {
    id,
    digest,
    state,
    proposed_by,
    correlation_id,
    created_at,
    expires_at,
    decided_by,
    decided_at,
    content,
    request_fingerprint,
  } = row;
  if (
    typeof id !== "string" ||
    typeof digest !== "string" ||
    (state !== "open" && state !== "confirmed" && state !== "canceled") ||
    typeof proposed_by !== "string" ||
    typeof correlation_id !== "string" ||
    typeof created_at !== "string" ||
    typeof expires_at !== "string" ||
    (decided_by !== null && typeof decided_by !== "string") ||
    (decided_at !== null && typeof decided_at !== "string") ||
    typeof content !== "string" ||
    typeof request_fingerprint !== "string"
  ) {
    throw new Error("Invalid stored Conductor proposal");
  }
  return {
    proposalId: id,
    digest,
    state,
    proposedBy: proposed_by,
    correlationId: correlation_id,
    createdAt: created_at,
    expiresAt: expires_at,
    decidedBy: decided_by,
    decidedAt: decided_at,
    content: JSON.parse(content) as ProposalContent,
    requestFingerprint: request_fingerprint,
  };
}

/**
 * Storage for Conductor proposals and their confirmation receipts. The whole
 * of one intake command runs inside `transaction`, so a confirmation records
 * its decision and creates the Session and goal together or does neither.
 */
export function sqliteConductor(
  db: DatabaseSync,
  clock: () => Date,
  createId: () => string,
): ProposalStore {
  const records = sqliteSeshes(db);
  // This store owns the outer transaction; participants share it.
  const seshes = seshService(
    { ...records, transaction: (work) => work() },
    createId,
    clock,
  );
  const journal = sqliteCommandJournal(db, clock, createId, true);

  const hasProject = db.prepare("SELECT 1 FROM projects WHERE id = ?");
  const draftSeshes = db.prepare(`
    SELECT s.id AS sesh_id, s.title, s.version,
           r.goal_id, r.revision, r.intent
    FROM seshes s
    LEFT JOIN (
      SELECT sesh_id, goal_id, revision, intent,
             ROW_NUMBER() OVER (
               PARTITION BY sesh_id
               ORDER BY created_at DESC, revision DESC, goal_id DESC
             ) AS rank
      FROM goal_revisions
    ) r ON r.sesh_id = s.id AND r.rank = 1
    WHERE s.project_id = ? AND s.status = 'draft'
    ORDER BY s.id
  `);
  const byKey = db.prepare(
    "SELECT * FROM conductor_proposals WHERE project_id = ? AND idempotency_key = ?",
  );
  const byId = db.prepare(
    "SELECT * FROM conductor_proposals WHERE project_id = ? AND id = ?",
  );
  const insert = db.prepare(`
    INSERT INTO conductor_proposals (
      id, project_id, idempotency_key, request_fingerprint, digest, proposed_by,
      correlation_id, created_at, expires_at, recommendation, target_sesh_id,
      target_sesh_version, content, state, decided_by, decided_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL)
  `);
  const decide = db.prepare(`
    UPDATE conductor_proposals SET state = ?, decided_by = ?, decided_at = ?
    WHERE id = ? AND state = 'open'
  `);
  const findReceipt = db.prepare(
    "SELECT fingerprint, result FROM conductor_confirmations WHERE project_id = ? AND idempotency_key = ?",
  );
  const insertReceipt = db.prepare(
    "INSERT INTO conductor_confirmations VALUES (?, ?, ?, ?, ?, ?)",
  );

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    hasProject(projectId: string): boolean {
      return hasProject.get(projectId) !== undefined;
    },
    openSeshes(projectId: string): readonly RoutingCandidate[] {
      return draftSeshes.all(projectId).map((row): RoutingCandidate => {
        const { sesh_id, title, version, goal_id, revision, intent } = row;
        if (
          typeof sesh_id !== "string" ||
          typeof title !== "string" ||
          typeof version !== "number"
        ) {
          throw new Error("Invalid stored Sesh row");
        }
        const hasGoal =
          typeof goal_id === "string" && typeof intent === "string";
        return {
          seshId: sesh_id,
          status: "draft",
          title,
          seshVersion: version,
          // A Session with no goal yet is matched on its title, which the
          // caller is told, rather than being silently excluded.
          intent: hasGoal ? (intent as string) : title,
          comparedOn: hasGoal ? "goal" : "title",
          goalId: hasGoal ? (goal_id as string) : "",
          goalRevision: typeof revision === "number" ? revision : 0,
        };
      });
    },
    findProposalByKey(projectId, idempotencyKey) {
      const row = byKey.get(projectId, idempotencyKey);
      return row && decode(row);
    },
    getProposal(projectId, proposalId) {
      const row = byId.get(projectId, proposalId);
      return row && decode(row);
    },
    insertProposal(record) {
      insert.run(
        record.proposalId,
        record.content.projectId,
        record.idempotencyKey,
        record.requestFingerprint,
        record.digest,
        record.proposedBy,
        record.correlationId,
        record.createdAt,
        record.expiresAt,
        record.content.recommendation,
        record.content.targetSeshId,
        record.content.targetSeshVersion,
        JSON.stringify(record.content),
      );
    },
    decideProposal(
      proposalId: string,
      state: Exclude<ProposalState, "open">,
      decidedBy: string,
      decidedAt: string,
    ): void {
      // The guarded update is the second barrier against a double decision;
      // the service checks first, and storage refuses regardless.
      if (decide.run(state, decidedBy, decidedAt, proposalId).changes !== 1) {
        throw new Error("Proposal was already decided");
      }
    },
    findConfirmation(projectId, idempotencyKey) {
      const row = findReceipt.get(projectId, idempotencyKey);
      if (!row) return undefined;
      const { fingerprint, result } = row;
      if (typeof fingerprint !== "string" || typeof result !== "string") {
        throw new Error("Invalid stored confirmation receipt");
      }
      return { fingerprint, result: JSON.parse(result) as ConfirmOutcome };
    },
    insertConfirmation(
      projectId: string,
      idempotencyKey: string,
      proposalId: string,
      fingerprint: string,
      result: ConfirmOutcome,
      createdAt: string,
    ): void {
      insertReceipt.run(
        projectId,
        idempotencyKey,
        proposalId,
        fingerprint,
        JSON.stringify(result),
        createdAt,
      );
    },
    getSesh(projectId: string, seshId: string): Sesh | undefined {
      return records.getSesh(projectId, seshId);
    },
    registerSesh(projectId, title, actor, idempotencyKey, correlationId) {
      const outcome = journal.execute({
        type: "sesh.register",
        projectId,
        title,
        actor,
        idempotencyKey,
        correlationId,
      });
      const sesh = records.getSesh(projectId, outcome.event.seshId);
      if (!sesh) throw new Error("Registered Sesh could not be read back");
      return { sesh, event: outcome.event };
    },
    addGoal(
      projectId: string,
      seshId: string,
      content: GoalContent,
    ): GoalRevision {
      return seshes.addGoal(projectId, seshId, content);
    },
  };
}
