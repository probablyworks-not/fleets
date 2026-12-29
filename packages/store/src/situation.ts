import type {
  ConductorContext,
  ConductorContextOmission,
  ConductorContextSession,
  ConductorContextSpec,
  SituationStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Conductor context has an invalid ${field}`);
  }
  return value;
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Conductor context has an invalid ${field}`);
  }
  return value;
}

function optionalText(value: SQLOutputValue, field: string): string | null {
  return value === null ? null : text(value, field);
}

function optionalCount(value: SQLOutputValue, field: string): number | null {
  return value === null ? null : count(value, field);
}

function contextOf(row: Row): ConductorContext {
  return Object.freeze({
    contextId: text(row.id, "id"),
    projectId: text(row.project_id, "project_id"),
    schemaVersion: count(row.schema_version, "schema_version"),
    at: text(row.at, "at"),
    assembledBy: text(row.assembled_by, "assembled_by"),
    knowledgePackId: optionalText(row.knowledge_pack_id, "knowledge_pack_id"),
    knowledgePackDigest: optionalText(
      row.knowledge_pack_digest,
      "knowledge_pack_digest",
    ),
    knowledgeItemCount: count(row.knowledge_item_count, "knowledge_item_count"),
    knowledgeOmissionCount: count(
      row.knowledge_omission_count,
      "knowledge_omission_count",
    ),
    sessionCount: count(row.session_count, "session_count"),
    specCount: count(row.spec_count, "spec_count"),
    omissionCount: count(row.omission_count, "omission_count"),
    digest: text(row.digest, "digest"),
  });
}

function sessionOf(row: Row): ConductorContextSession {
  const status = text(row.status, "status");
  if (status !== "draft" && status !== "canceled") {
    throw new Error(`Conductor context has an invalid status: ${status}`);
  }
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    seshId: text(row.sesh_id, "sesh_id"),
    title: text(row.title, "title"),
    status,
    seshVersion: count(row.sesh_version, "sesh_version"),
    changedAt: text(row.changed_at, "changed_at"),
    goalCount: count(row.goal_count, "goal_count"),
    goalId: optionalText(row.goal_id, "goal_id"),
    goalRevision: optionalCount(row.goal_revision, "goal_revision"),
    intent: optionalText(row.intent, "intent"),
  });
}

function specOf(row: Row): ConductorContextSpec {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    specId: text(row.spec_id, "spec_id"),
    title: text(row.title, "title"),
    version: count(row.version, "version"),
    requirementCount: count(row.requirement_count, "requirement_count"),
    digest: text(row.digest, "digest"),
  });
}

function omissionOf(row: Row): ConductorContextOmission {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    source: text(row.source, "source") as ConductorContextOmission["source"],
    reason: text(row.reason, "reason") as ConductorContextOmission["reason"],
    detail: text(row.detail, "detail"),
  });
}

export function sqliteSituation(db: DatabaseSync): SituationStore {
  const hasProject = db.prepare("SELECT 1 FROM projects WHERE id = ?");
  // Draft Sessions with their goal count and latest goal revision. A Session
  // with no goal yet is included with nulls rather than filtered out: the
  // Conductor needs to know it exists.
  const seshes = db.prepare(`
    SELECT s.id AS sesh_id, s.title, s.status, s.version AS sesh_version,
           s.changed_at,
           (SELECT count(*) FROM goals g WHERE g.sesh_id = s.id) AS goal_count,
           r.goal_id, r.revision AS goal_revision, r.intent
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
    LIMIT ?
  `);
  // One row per spec at its current head version.
  const specs = db.prepare(`
    SELECT s.id AS spec_id, s.title, v.version, v.requirement_count, v.digest
    FROM specs s
    JOIN spec_versions v ON v.project_id = s.project_id AND v.spec_id = s.id
    WHERE s.project_id = ?
      AND v.version = (
        SELECT max(version) FROM spec_versions w
        WHERE w.project_id = s.project_id AND w.spec_id = s.id
      )
    ORDER BY s.id
    LIMIT ?
  `);
  const insertContext = db.prepare(`
    INSERT INTO conductor_contexts (
      id, project_id, schema_version, at, assembled_by, knowledge_pack_id,
      knowledge_pack_digest, knowledge_item_count, knowledge_omission_count,
      session_count, spec_count, omission_count, digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertSession = db.prepare(
    "INSERT INTO conductor_context_sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  );
  const insertSpec = db.prepare(
    "INSERT INTO conductor_context_specs VALUES (?,?,?,?,?,?,?)",
  );
  const insertOmission = db.prepare(
    "INSERT INTO conductor_context_omissions VALUES (?,?,?,?,?)",
  );
  const findContext = db.prepare(
    "SELECT * FROM conductor_contexts WHERE project_id = ? AND id = ?",
  );
  const contextSessions = db.prepare(
    "SELECT * FROM conductor_context_sessions WHERE context_id = ? ORDER BY ordinal",
  );
  const contextSpecs = db.prepare(
    "SELECT * FROM conductor_context_specs WHERE context_id = ? ORDER BY ordinal",
  );
  const contextOmissions = db.prepare(
    "SELECT * FROM conductor_context_omissions WHERE context_id = ? ORDER BY ordinal",
  );

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    hasProject(projectId: string): boolean {
      return hasProject.get(projectId) !== undefined;
    },
    situationSeshes(projectId: string, limit: number) {
      return seshes.all(projectId, limit).map((row) => {
        const { ordinal: _ordinal, ...rest } = sessionOf({
          ...row,
          ordinal: 0,
        });
        return rest;
      });
    },
    specHeads(projectId: string, limit: number) {
      return specs.all(projectId, limit).map((row) => {
        const { ordinal: _ordinal, ...rest } = specOf({ ...row, ordinal: 0 });
        return rest;
      });
    },
    insertContext(context, sessions, specRows, omissions) {
      insertContext.run(
        context.contextId,
        context.projectId,
        context.schemaVersion,
        context.at,
        context.assembledBy,
        context.knowledgePackId,
        context.knowledgePackDigest,
        context.knowledgeItemCount,
        context.knowledgeOmissionCount,
        context.sessionCount,
        context.specCount,
        context.omissionCount,
        context.digest,
      );
      for (const session of sessions) {
        insertSession.run(
          context.contextId,
          session.ordinal,
          session.seshId,
          session.title,
          session.status,
          session.seshVersion,
          session.changedAt,
          session.goalCount,
          session.goalId,
          session.goalRevision,
          session.intent,
        );
      }
      for (const spec of specRows) {
        insertSpec.run(
          context.contextId,
          spec.ordinal,
          spec.specId,
          spec.title,
          spec.version,
          spec.requirementCount,
          spec.digest,
        );
      }
      for (const omission of omissions) {
        insertOmission.run(
          context.contextId,
          omission.ordinal,
          omission.source,
          omission.reason,
          omission.detail,
        );
      }
    },
    getContext(projectId: string, contextId: string) {
      const row = findContext.get(projectId, contextId);
      return row && contextOf(row);
    },
    contextSessions(contextId: string) {
      return contextSessions.all(contextId).map(sessionOf);
    },
    contextSpecs(contextId: string) {
      return contextSpecs.all(contextId).map(specOf);
    },
    contextOmissions(contextId: string) {
      return contextOmissions.all(contextId).map(omissionOf);
    },
  };
}
