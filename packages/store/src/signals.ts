import type {
  ApprovalRequest,
  RequestState,
  Signal,
  SignalDisposition,
  SignalKind,
  SignalStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

const requestStates: readonly RequestState[] = [
  "pending",
  "approved",
  "declined",
  "timed_out",
  "cancelled",
];

const dispositions: readonly SignalDisposition[] = [
  "applied",
  "duplicate",
  "early",
  "stale",
  "refused",
];

const kinds: readonly SignalKind[] = ["approve", "decline", "cancel"];

export function decodeRequest(row: Row): ApprovalRequest {
  const {
    project_id,
    request_id,
    request_key,
    sesh_id,
    plan_revision,
    task_id,
    assignment_id,
    operation,
    target_digest,
    contract_version,
    summary,
    requested_by,
    created_at,
    expires_at,
    valid_for_seconds,
    state,
    decided_at,
    decided_by,
    decision_reason,
    valid_until,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof request_id !== "string" ||
    typeof request_key !== "string" ||
    typeof sesh_id !== "string" ||
    typeof plan_revision !== "number" ||
    typeof task_id !== "string" ||
    (assignment_id !== null && typeof assignment_id !== "string") ||
    typeof operation !== "string" ||
    typeof target_digest !== "string" ||
    typeof contract_version !== "number" ||
    typeof summary !== "string" ||
    typeof requested_by !== "string" ||
    typeof created_at !== "string" ||
    typeof expires_at !== "string" ||
    typeof valid_for_seconds !== "number" ||
    !requestStates.includes(state as RequestState) ||
    (decided_at !== null && typeof decided_at !== "string") ||
    (decided_by !== null && typeof decided_by !== "string") ||
    (decision_reason !== null && typeof decision_reason !== "string") ||
    (valid_until !== null && typeof valid_until !== "string")
  ) {
    throw new Error("Invalid stored approval request");
  }
  return {
    projectId: project_id,
    requestId: request_id,
    requestKey: request_key,
    seshId: sesh_id,
    planRevision: plan_revision,
    taskId: task_id,
    assignmentId: assignment_id,
    operation,
    targetDigest: target_digest,
    contractVersion: contract_version,
    summary,
    requestedBy: requested_by,
    createdAt: created_at,
    expiresAt: expires_at,
    validForSeconds: valid_for_seconds,
    state: state as RequestState,
    decidedAt: decided_at,
    decidedBy: decided_by,
    decisionReason: decision_reason,
    validUntil: valid_until,
  };
}

function signal(row: Row): Signal {
  const {
    project_id,
    signal_id,
    signal_key,
    request_key,
    request_id,
    kind,
    actor,
    contract_version,
    received_at,
    disposition,
    note,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof signal_id !== "string" ||
    typeof signal_key !== "string" ||
    typeof request_key !== "string" ||
    (request_id !== null && typeof request_id !== "string") ||
    !kinds.includes(kind as SignalKind) ||
    typeof actor !== "string" ||
    typeof contract_version !== "number" ||
    typeof received_at !== "string" ||
    !dispositions.includes(disposition as SignalDisposition) ||
    (note !== null && typeof note !== "string")
  ) {
    throw new Error("Invalid stored approval signal");
  }
  return {
    projectId: project_id,
    signalId: signal_id,
    signalKey: signal_key,
    requestKey: request_key,
    requestId: request_id,
    kind: kind as SignalKind,
    actor,
    contractVersion: contract_version,
    receivedAt: received_at,
    disposition: disposition as SignalDisposition,
    note,
  };
}

export function sqliteSignals(db: DatabaseSync): SignalStore {
  const insertRequest = db.prepare(`
    INSERT INTO approval_requests (
      project_id, request_id, request_key, sesh_id, plan_revision, task_id,
      assignment_id, operation, target_digest, contract_version, summary,
      requested_by, created_at, expires_at, valid_for_seconds, state,
      decided_at, decided_by, decision_reason, valid_until
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)
  `);
  const byId = db.prepare(
    "SELECT * FROM approval_requests WHERE project_id = ? AND request_id = ?",
  );
  const byKey = db.prepare(
    "SELECT * FROM approval_requests WHERE project_id = ? AND request_key = ?",
  );
  const settle = db.prepare(`
    UPDATE approval_requests
    SET state = ?, decided_by = ?, decision_reason = ?, decided_at = ?,
        valid_until = ?
    WHERE project_id = ? AND request_id = ?
  `);
  const due = db.prepare(`
    SELECT * FROM approval_requests
    WHERE project_id = ? AND state = 'pending' AND expires_at <= ?
    ORDER BY expires_at, request_id
  `);
  const insertSignal = db.prepare(`
    INSERT INTO approval_signals (
      project_id, signal_id, signal_key, request_key, request_id, kind, actor,
      contract_version, received_at, disposition, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const signalByKey = db.prepare(
    "SELECT * FROM approval_signals WHERE project_id = ? AND signal_key = ?",
  );
  const signalRows = db.prepare(`
    SELECT * FROM approval_signals
    WHERE project_id = ? AND request_key = ?
    ORDER BY received_at, signal_id
  `);

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    getRequest(projectId, requestId) {
      const row = byId.get(projectId, requestId);
      return row && decodeRequest(row);
    },
    findRequestByKey(projectId, requestKey) {
      const row = byKey.get(projectId, requestKey);
      return row && decodeRequest(row);
    },
    insertRequest(record) {
      insertRequest.run(
        record.projectId,
        record.requestId,
        record.requestKey,
        record.seshId,
        record.planRevision,
        record.taskId,
        record.assignmentId,
        record.operation,
        record.targetDigest,
        record.contractVersion,
        record.summary,
        record.requestedBy,
        record.createdAt,
        record.expiresAt,
        record.validForSeconds,
        record.state,
      );
    },
    settleRequest(
      projectId,
      requestId,
      state,
      decidedBy,
      reason,
      decidedAt,
      validUntil,
    ) {
      settle.run(
        state,
        decidedBy,
        reason,
        decidedAt,
        validUntil,
        projectId,
        requestId,
      );
    },
    dueRequests(projectId, dueBy) {
      return due.all(projectId, dueBy).map(decodeRequest);
    },
    getSignalByKey(projectId, signalKey) {
      const row = signalByKey.get(projectId, signalKey);
      return row && signal(row);
    },
    insertSignal(record) {
      insertSignal.run(
        record.projectId,
        record.signalId,
        record.signalKey,
        record.requestKey,
        record.requestId,
        record.kind,
        record.actor,
        record.contractVersion,
        record.receivedAt,
        record.disposition,
        record.note,
      );
    },
    signals(projectId, requestKey) {
      return signalRows.all(projectId, requestKey).map(signal);
    },
  };
}
