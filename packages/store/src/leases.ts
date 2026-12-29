import type { LeaseStore, WorkspaceLease } from "@flock/integrations";
import type { Scope } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function scopeOf(value: SQLOutputValue): Scope[] {
  if (typeof value !== "string") throw new Error("Invalid stored lease scope");
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("Invalid stored lease scope");
  return parsed.map((entry) => {
    const item = entry as Scope;
    if (
      !item ||
      typeof item.path !== "string" ||
      (item.access !== "read" && item.access !== "write")
    ) {
      throw new Error("Invalid stored lease scope");
    }
    return { path: item.path, access: item.access };
  });
}

export function decodeLease(row: Row): WorkspaceLease {
  const {
    project_id,
    lease_id,
    sesh_id,
    task_id,
    owner,
    scope,
    worktree_path,
    branch,
    base_commit,
    fencing_token,
    process_identity,
    acquired_at,
    expires_at,
    released_at,
    release_reason,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof lease_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof task_id !== "string" ||
    typeof owner !== "string" ||
    typeof worktree_path !== "string" ||
    typeof branch !== "string" ||
    typeof base_commit !== "string" ||
    typeof fencing_token !== "number" ||
    !Number.isSafeInteger(fencing_token) ||
    typeof process_identity !== "string" ||
    typeof acquired_at !== "string" ||
    typeof expires_at !== "string" ||
    (released_at !== null && typeof released_at !== "string") ||
    (release_reason !== null && typeof release_reason !== "string")
  ) {
    throw new Error("Invalid stored workspace lease");
  }
  return {
    projectId: project_id,
    leaseId: lease_id,
    seshId: sesh_id,
    taskId: task_id,
    owner,
    scope: scopeOf(scope),
    worktreePath: worktree_path,
    branch,
    baseCommit: base_commit,
    fencingToken: fencing_token,
    processIdentity: process_identity,
    acquiredAt: acquired_at,
    expiresAt: expires_at,
    releasedAt: released_at,
    releaseReason: release_reason,
  };
}

export function sqliteLeases(db: DatabaseSync): LeaseStore {
  const insert = db.prepare(`
    INSERT INTO workspace_leases (
      project_id, lease_id, sesh_id, task_id, owner, scope, worktree_path,
      branch, base_commit, fencing_token, process_identity, acquired_at,
      expires_at, released_at, release_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
  `);
  const activeRows = db.prepare(
    "SELECT * FROM workspace_leases WHERE project_id = ? AND released_at IS NULL ORDER BY fencing_token",
  );
  const byId = db.prepare(
    "SELECT * FROM workspace_leases WHERE project_id = ? AND lease_id = ?",
  );
  const maxToken = db.prepare(
    "SELECT COALESCE(MAX(fencing_token), 0) AS token FROM workspace_leases WHERE project_id = ?",
  );
  const releaseRow = db.prepare(`
    UPDATE workspace_leases SET released_at = ?, release_reason = ?
    WHERE project_id = ? AND lease_id = ? AND released_at IS NULL
  `);

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    active(projectId) {
      return activeRows.all(projectId).map(decodeLease);
    },
    get(projectId, leaseId) {
      const row = byId.get(projectId, leaseId);
      return row && decodeLease(row);
    },
    nextToken(projectId) {
      // Monotonic per project and never reused, including after release, so a
      // superseded holder's token can never become valid again.
      const row = maxToken.get(projectId);
      const token = row?.token;
      if (typeof token !== "number" || !Number.isSafeInteger(token)) {
        throw new Error("Invalid stored fencing token");
      }
      return token + 1;
    },
    insert(entry) {
      insert.run(
        entry.projectId,
        entry.leaseId,
        entry.seshId,
        entry.taskId,
        entry.owner,
        JSON.stringify(entry.scope),
        entry.worktreePath,
        entry.branch,
        entry.baseCommit,
        entry.fencingToken,
        entry.processIdentity,
        entry.acquiredAt,
        entry.expiresAt,
      );
    },
    release(projectId, leaseId, releasedAt, reason) {
      releaseRow.run(releasedAt, reason, projectId, leaseId);
    },
  };
}
