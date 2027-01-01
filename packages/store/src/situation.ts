import type {
  ConductorContext,
  ConductorContextBlocker,
  ConductorContextCheck,
  ConductorContextOmission,
  ConductorContextSession,
  ConductorContextSpec,
  ConductorContextWork,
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
    checkCount: count(row.check_count, "check_count"),
    workCount: count(row.work_count, "work_count"),
    blockerCount: count(row.blocker_count, "blocker_count"),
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

function checkOf(row: Row): ConductorContextCheck {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    eventKey: text(row.event_key, "event_key"),
    status: text(row.status, "status"),
    observedAt: text(row.observed_at, "observed_at"),
    digest: text(row.digest, "digest"),
  });
}

/** A stored JSON array of strings, or a hard error. Never a silent empty. */
function paths(value: SQLOutputValue, field: string): readonly string[] {
  const parsed: unknown = JSON.parse(text(value, field));
  if (
    !Array.isArray(parsed) ||
    parsed.some((entry) => typeof entry !== "string")
  ) {
    throw new Error(`Conductor context has an invalid ${field}`);
  }
  return Object.freeze(parsed as string[]);
}

function workOf(row: Row): ConductorContextWork {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    leaseId: text(row.lease_id, "lease_id"),
    seshId: text(row.sesh_id, "sesh_id"),
    taskId: text(row.task_id, "task_id"),
    owner: text(row.owner, "owner"),
    writePaths: paths(row.write_paths, "write_paths"),
    readPaths: paths(row.read_paths, "read_paths"),
    branch: text(row.branch, "branch"),
    expiresAt: text(row.expires_at, "expires_at"),
  });
}

function blockerOf(row: Row): ConductorContextBlocker {
  const kind = text(row.kind, "kind");
  if (kind !== "approval" && kind !== "run") {
    throw new Error(`Conductor context has an invalid blocker kind: ${kind}`);
  }
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    kind,
    reference: text(row.reference, "reference"),
    seshId: text(row.sesh_id, "sesh_id"),
    taskId: text(row.task_id, "task_id"),
    summary: text(row.summary, "summary"),
    since: text(row.since, "since"),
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
  // The latest check outcome per thing checked. A superseded receipt
  // describes a candidate that no longer exists, so only the head of each
  // event_key is projected; the full history stays in verification_events.
  // `status` lives inside the receipt payload, and a payload that does not
  // carry one yields the text 'unknown' rather than an assumed pass.
  const checks = db.prepare(`
    SELECT v.event_key,
           coalesce(json_extract(v.payload, '$.status'), 'unknown') AS status,
           v.observed_at, v.digest
    FROM verification_events v
    WHERE v.project_id = ? AND v.kind = 'receipt'
      AND v.sequence = (
        SELECT max(w.sequence) FROM verification_events w
        WHERE w.project_id = v.project_id AND w.kind = 'receipt'
          AND w.event_key = v.event_key
      )
    ORDER BY v.observed_at DESC, v.event_key
    LIMIT ?
  `);
  // Leases held right now, across every Session of the project. An expired
  // lease is excluded: it authorizes nothing, and listing it as work in
  // flight would have the Conductor plan around a writer that has stopped.
  const leases = db.prepare(`
    SELECT lease_id, sesh_id, task_id, owner, scope, branch, expires_at
    FROM workspace_leases
    WHERE project_id = ? AND released_at IS NULL AND expires_at > ?
    ORDER BY acquired_at, lease_id
    LIMIT ?
  `);
  // Two things that stop work and need someone: a decision nobody has made,
  // and a run that stopped on its own. Reported together because the
  // Conductor's next move is the same either way — find out why, or ask.
  const blockers = db.prepare(`
    SELECT 'approval' AS kind, request_id AS reference, sesh_id, task_id,
           summary, created_at AS since
    FROM approval_requests
    WHERE project_id = ? AND state = 'pending'
    UNION ALL
    SELECT 'run' AS kind, run_id AS reference, sesh_id, task_id,
           'Run ' || stage || ' at step ' || coalesce(step, 'unknown') AS summary,
           updated_at AS since
    FROM runs
    WHERE project_id = ? AND stage IN ('failed', 'waiting')
    ORDER BY since, reference
    LIMIT ?
  `);
  const insertContext = db.prepare(`
    INSERT INTO conductor_contexts (
      id, project_id, schema_version, at, assembled_by, knowledge_pack_id,
      knowledge_pack_digest, knowledge_item_count, knowledge_omission_count,
      session_count, spec_count, check_count, work_count, blocker_count,
      omission_count, digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertCheck = db.prepare(
    "INSERT INTO conductor_context_checks VALUES (?,?,?,?,?,?)",
  );
  const insertWork = db.prepare(
    "INSERT INTO conductor_context_work VALUES (?,?,?,?,?,?,?,?,?,?)",
  );
  const insertBlocker = db.prepare(
    "INSERT INTO conductor_context_blockers VALUES (?,?,?,?,?,?,?,?)",
  );
  const contextChecks = db.prepare(
    "SELECT * FROM conductor_context_checks WHERE context_id = ? ORDER BY ordinal",
  );
  const contextWork = db.prepare(
    "SELECT * FROM conductor_context_work WHERE context_id = ? ORDER BY ordinal",
  );
  const contextBlockers = db.prepare(
    "SELECT * FROM conductor_context_blockers WHERE context_id = ? ORDER BY ordinal",
  );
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
    latestChecks(projectId: string, limit: number) {
      return checks.all(projectId, limit).map((row) => {
        const { ordinal: _ordinal, ...rest } = checkOf({ ...row, ordinal: 0 });
        return rest;
      });
    },
    heldLeases(projectId: string, limit: number, at: string) {
      return leases.all(projectId, at, limit).map((row) => {
        // A lease stores one scope array; the snapshot splits it by access so
        // a reader can see at a glance who is *writing* where. A collision is
        // about writes; two readers of one path are not in each other's way.
        const scope: unknown = JSON.parse(text(row.scope, "scope"));
        if (!Array.isArray(scope)) {
          throw new Error("Conductor context has an invalid lease scope");
        }
        const of = (access: string) =>
          JSON.stringify(
            scope
              .filter(
                (entry: { access?: unknown; path?: unknown }) =>
                  entry?.access === access && typeof entry.path === "string",
              )
              .map((entry: { path: string }) => entry.path),
          );
        const { ordinal: _ordinal, ...rest } = workOf({
          ...row,
          ordinal: 0,
          write_paths: of("write"),
          read_paths: of("read"),
        });
        return rest;
      });
    },
    openBlockers(projectId: string, limit: number) {
      return blockers.all(projectId, projectId, limit).map((row) => {
        const { ordinal: _ordinal, ...rest } = blockerOf({
          ...row,
          ordinal: 0,
        });
        return rest;
      });
    },
    insertContext(
      context,
      sessions,
      specRows,
      checkRows,
      workRows,
      blockerRows,
      omissions,
    ) {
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
        context.checkCount,
        context.workCount,
        context.blockerCount,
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
      for (const check of checkRows) {
        insertCheck.run(
          context.contextId,
          check.ordinal,
          check.eventKey,
          check.status,
          check.observedAt,
          check.digest,
        );
      }
      for (const item of workRows) {
        insertWork.run(
          context.contextId,
          item.ordinal,
          item.leaseId,
          item.seshId,
          item.taskId,
          item.owner,
          JSON.stringify(item.writePaths),
          JSON.stringify(item.readPaths),
          item.branch,
          item.expiresAt,
        );
      }
      for (const blocker of blockerRows) {
        insertBlocker.run(
          context.contextId,
          blocker.ordinal,
          blocker.kind,
          blocker.reference,
          blocker.seshId,
          blocker.taskId,
          blocker.summary,
          blocker.since,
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
    contextChecks(contextId: string) {
      return contextChecks.all(contextId).map(checkOf);
    },
    contextWork(contextId: string) {
      return contextWork.all(contextId).map(workOf);
    },
    contextBlockers(contextId: string) {
      return contextBlockers.all(contextId).map(blockerOf);
    },
    contextOmissions(contextId: string) {
      return contextOmissions.all(contextId).map(omissionOf);
    },
  };
}
