import type {
  Assignment,
  AssignmentState,
  Attempt,
  AttemptState,
  AttemptStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

const assignmentStates: readonly AssignmentState[] = [
  "open",
  "completed",
  "failed",
  "cancelled",
  "abandoned",
];

const attemptStates: readonly AttemptState[] = [
  "starting",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "uncertain",
];

export function decodeAssignment(row: Row): Assignment {
  const {
    project_id,
    assignment_id,
    sesh_id,
    plan_revision,
    task_id,
    owner,
    role,
    workflow,
    lease_id,
    fencing_token,
    process_identity,
    max_attempts,
    state,
    state_reason,
    created_at,
    updated_at,
    cancel_requested,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof assignment_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof plan_revision !== "number" ||
    typeof task_id !== "string" ||
    typeof owner !== "string" ||
    typeof role !== "string" ||
    typeof workflow !== "string" ||
    typeof lease_id !== "string" ||
    typeof fencing_token !== "number" ||
    typeof process_identity !== "string" ||
    typeof max_attempts !== "number" ||
    !assignmentStates.includes(state as AssignmentState) ||
    (state_reason !== null && typeof state_reason !== "string") ||
    typeof created_at !== "string" ||
    typeof updated_at !== "string" ||
    (cancel_requested !== 0 && cancel_requested !== 1)
  ) {
    throw new Error("Invalid stored assignment");
  }
  return {
    projectId: project_id,
    assignmentId: assignment_id,
    seshId: sesh_id,
    planRevision: plan_revision,
    taskId: task_id,
    owner,
    role,
    workflow,
    leaseId: lease_id,
    fencingToken: fencing_token,
    processIdentity: process_identity,
    maxAttempts: max_attempts,
    cancelRequested: cancel_requested === 1,
    state: state as AssignmentState,
    stateReason: state_reason,
    createdAt: created_at,
    updatedAt: updated_at,
  };
}

export function decodeAttempt(row: Row): Attempt {
  const {
    project_id,
    assignment_id,
    attempt_no,
    run_id,
    run_key,
    state,
    state_reason,
    started_at,
    ended_at,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof assignment_id !== "string" ||
    typeof attempt_no !== "number" ||
    (run_id !== null && typeof run_id !== "string") ||
    typeof run_key !== "string" ||
    !attemptStates.includes(state as AttemptState) ||
    (state_reason !== null && typeof state_reason !== "string") ||
    typeof started_at !== "string" ||
    (ended_at !== null && typeof ended_at !== "string")
  ) {
    throw new Error("Invalid stored attempt");
  }
  return {
    projectId: project_id,
    assignmentId: assignment_id,
    attemptNo: attempt_no,
    runId: run_id,
    runKey: run_key,
    state: state as AttemptState,
    stateReason: state_reason,
    startedAt: started_at,
    endedAt: ended_at,
  };
}

export function sqliteAttempts(db: DatabaseSync): AttemptStore {
  const insertAssignment = db.prepare(`
    INSERT INTO assignments (
      project_id, assignment_id, sesh_id, plan_revision, task_id, owner, role,
      workflow, lease_id, fencing_token, process_identity, max_attempts,
      state, state_reason, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `);
  const assignmentById = db.prepare(
    "SELECT * FROM assignments WHERE project_id = ? AND assignment_id = ?",
  );
  const assignmentByTask = db.prepare(`
    SELECT * FROM assignments
    WHERE project_id = ? AND sesh_id = ? AND plan_revision = ? AND task_id = ?
    ORDER BY created_at DESC, assignment_id DESC LIMIT 1
  `);
  const updateAssignment = db.prepare(`
    UPDATE assignments SET state = ?, state_reason = ?, updated_at = ?
    WHERE project_id = ? AND assignment_id = ?
  `);
  const requestCancellation = db.prepare(`
    UPDATE assignments SET cancel_requested = 1, updated_at = ?
    WHERE project_id = ? AND assignment_id = ? AND state = 'open'
      AND cancel_requested = 0
  `);
  const insertAttempt = db.prepare(`
    INSERT INTO attempts (
      project_id, assignment_id, attempt_no, run_id, run_key, state,
      state_reason, started_at, ended_at
    ) VALUES (?, ?, ?, NULL, ?, ?, NULL, ?, NULL)
  `);
  const attemptRows = db.prepare(
    "SELECT * FROM attempts WHERE project_id = ? AND assignment_id = ? ORDER BY attempt_no",
  );
  const attemptRow = db.prepare(
    "SELECT * FROM attempts WHERE project_id = ? AND assignment_id = ? AND attempt_no = ?",
  );
  const bindRun = db.prepare(`
    UPDATE attempts SET run_id = ?
    WHERE project_id = ? AND assignment_id = ? AND attempt_no = ?
  `);
  const updateAttempt = db.prepare(`
    UPDATE attempts SET state = ?, state_reason = ?, ended_at = ?
    WHERE project_id = ? AND assignment_id = ? AND attempt_no = ?
  `);

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    getAssignment(projectId, assignmentId) {
      const row = assignmentById.get(projectId, assignmentId);
      return row && decodeAssignment(row);
    },
    findAssignmentByTask(projectId, seshId, planRevision, taskId) {
      const row = assignmentByTask.get(projectId, seshId, planRevision, taskId);
      return row && decodeAssignment(row);
    },
    insertAssignment(record) {
      insertAssignment.run(
        record.projectId,
        record.assignmentId,
        record.seshId,
        record.planRevision,
        record.taskId,
        record.owner,
        record.role,
        record.workflow,
        record.leaseId,
        record.fencingToken,
        record.processIdentity,
        record.maxAttempts,
        record.state,
        record.createdAt,
        record.updatedAt,
      );
    },
    setAssignmentState(projectId, assignmentId, state, reason, updatedAt) {
      updateAssignment.run(state, reason, updatedAt, projectId, assignmentId);
    },
    requestCancellation(projectId, assignmentId, updatedAt) {
      return (
        requestCancellation.run(updatedAt, projectId, assignmentId).changes ===
        1
      );
    },
    attempts(projectId, assignmentId) {
      return attemptRows.all(projectId, assignmentId).map(decodeAttempt);
    },
    getAttempt(projectId, assignmentId, attemptNo) {
      const row = attemptRow.get(projectId, assignmentId, attemptNo);
      return row && decodeAttempt(row);
    },
    insertAttempt(record) {
      insertAttempt.run(
        record.projectId,
        record.assignmentId,
        record.attemptNo,
        record.runKey,
        record.state,
        record.startedAt,
      );
    },
    bindAttemptRun(projectId, assignmentId, attemptNo, runId) {
      bindRun.run(runId, projectId, assignmentId, attemptNo);
    },
    setAttemptState(
      projectId,
      assignmentId,
      attemptNo,
      state,
      reason,
      endedAt,
    ) {
      updateAttempt.run(
        state,
        reason,
        endedAt,
        projectId,
        assignmentId,
        attemptNo,
      );
    },
  };
}
