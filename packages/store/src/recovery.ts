import type { LeaseSummary, RecoveryStore } from "@flock/runtime";
import type { DatabaseSync } from "node:sqlite";
import { decodeRun } from "./runs.ts";
import { decodeAction } from "./external-actions.ts";
import { decodeAssignment, decodeAttempt } from "./attempts.ts";
import { decodeRequest } from "./signals.ts";

/**
 * Read-only scans across the durable boundaries. Rows are decoded by the same
 * functions the owning stores use, so recovery cannot read a row more loosely
 * than the boundary that wrote it. Nothing here writes: recovery changes state
 * only through the services that own each boundary.
 */
export function sqliteRecovery(db: DatabaseSync): RecoveryStore {
  const runs = db.prepare(`
    SELECT * FROM runs
    WHERE project_id = ?
      AND (dispatch_state <> 'confirmed' OR cancel_uncertain = 1)
      -- An intent confirmed never to have dispatched is recorded as ended.
      AND NOT (dispatch_state = 'intended'
               AND stage IN ('completed', 'failed', 'cancelled'))
    ORDER BY created_at, run_id
  `);
  const actions = db.prepare(`
    SELECT * FROM external_actions
    WHERE project_id = ? AND receipt IS NULL AND state IN ('intended', 'uncertain')
    ORDER BY created_at, action_id
  `);
  const attempts = db.prepare(`
    SELECT a.*, t.attempt_no AS t_attempt_no, t.run_id AS t_run_id,
           t.run_key AS t_run_key, t.state AS t_state,
           t.state_reason AS t_state_reason, t.started_at AS t_started_at,
           t.ended_at AS t_ended_at
    FROM attempts t
    JOIN assignments a
      ON a.project_id = t.project_id AND a.assignment_id = t.assignment_id
    WHERE t.project_id = ?
      AND t.state NOT IN ('succeeded', 'failed', 'cancelled')
    ORDER BY t.started_at, t.assignment_id, t.attempt_no
  `);
  const approvals = db.prepare(`
    SELECT * FROM approval_requests
    WHERE project_id = ? AND state = 'pending' AND expires_at <= ?
    ORDER BY expires_at, request_id
  `);
  const leases = db.prepare(`
    SELECT project_id, lease_id, sesh_id, task_id, owner, worktree_path,
           process_identity, expires_at
    FROM workspace_leases
    WHERE project_id = ? AND released_at IS NULL AND expires_at <= ?
    ORDER BY expires_at, lease_id
  `);

  return {
    unsettledRuns(projectId) {
      return runs.all(projectId).map(decodeRun);
    },
    unsettledActions(projectId) {
      return actions.all(projectId).map(decodeAction);
    },
    liveAttempts(projectId) {
      return attempts.all(projectId).map((row) => ({
        assignment: decodeAssignment(row),
        attempt: decodeAttempt({
          project_id: row["project_id"] ?? null,
          assignment_id: row["assignment_id"] ?? null,
          attempt_no: row["t_attempt_no"] ?? null,
          run_id: row["t_run_id"] ?? null,
          run_key: row["t_run_key"] ?? null,
          state: row["t_state"] ?? null,
          state_reason: row["t_state_reason"] ?? null,
          started_at: row["t_started_at"] ?? null,
          ended_at: row["t_ended_at"] ?? null,
        }),
      }));
    },
    overdueApprovals(projectId, nowIso) {
      return approvals.all(projectId, nowIso).map(decodeRequest);
    },
    expiredLeases(projectId, nowIso) {
      return leases.all(projectId, nowIso).map((row) => {
        const {
          project_id,
          lease_id,
          sesh_id,
          task_id,
          owner,
          worktree_path,
          process_identity,
          expires_at,
        } = row;
        if (
          typeof project_id !== "string" ||
          typeof lease_id !== "string" ||
          typeof sesh_id !== "string" ||
          typeof task_id !== "string" ||
          typeof owner !== "string" ||
          typeof worktree_path !== "string" ||
          typeof process_identity !== "string" ||
          typeof expires_at !== "string"
        ) {
          throw new Error("Invalid stored lease");
        }
        return {
          projectId: project_id,
          leaseId: lease_id,
          seshId: sesh_id,
          taskId: task_id,
          owner,
          worktreePath: worktree_path,
          processIdentity: process_identity,
          expiresAt: expires_at,
        } satisfies LeaseSummary;
      });
    },
  };
}
