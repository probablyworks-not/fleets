import type {
  ActionReceipt,
  ActionRecord,
  ActionState,
  ActionStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

const states: readonly ActionState[] = [
  "denied",
  "intended",
  "completed",
  "uncertain",
];

function receiptOf(value: SQLOutputValue): ActionReceipt | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new Error("Invalid stored receipt");
  const parsed: unknown = JSON.parse(value);
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof (parsed as ActionReceipt).ok !== "boolean" ||
    typeof (parsed as ActionReceipt).detail !== "string" ||
    typeof (parsed as ActionReceipt).observedAt !== "string"
  ) {
    throw new Error("Invalid stored receipt");
  }
  const { ok, detail, observedAt } = parsed as ActionReceipt;
  return { ok, detail, observedAt };
}

export function decodeAction(row: Row): ActionRecord {
  const {
    project_id,
    action_id,
    idempotency_key,
    sesh_id,
    plan_revision,
    task_id,
    contract_revision,
    contract_digest,
    operation,
    actor,
    target_digest,
    summary,
    state,
    decision_reason,
    receipt,
    created_at,
    updated_at,
    retry_epoch,
    retry_claim,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof action_id !== "string" ||
    typeof idempotency_key !== "string" ||
    typeof sesh_id !== "string" ||
    typeof plan_revision !== "number" ||
    !Number.isSafeInteger(plan_revision) ||
    typeof task_id !== "string" ||
    typeof contract_revision !== "number" ||
    !Number.isSafeInteger(contract_revision) ||
    typeof contract_digest !== "string" ||
    typeof operation !== "string" ||
    typeof actor !== "string" ||
    typeof target_digest !== "string" ||
    typeof summary !== "string" ||
    !states.includes(state as ActionState) ||
    typeof decision_reason !== "string" ||
    typeof created_at !== "string" ||
    typeof updated_at !== "string" ||
    typeof retry_epoch !== "number" ||
    !Number.isSafeInteger(retry_epoch) ||
    retry_epoch < 0 ||
    (retry_claim !== null && typeof retry_claim !== "string")
  ) {
    throw new Error("Invalid stored external action");
  }
  return {
    projectId: project_id,
    actionId: action_id,
    idempotencyKey: idempotency_key,
    scope: {
      projectId: project_id,
      seshId: sesh_id,
      planRevision: plan_revision,
      taskId: task_id,
    },
    contract: { revision: contract_revision, digest: contract_digest },
    operation,
    actor,
    targetDigest: target_digest,
    summary,
    state: state as ActionState,
    retryEpoch: retry_epoch,
    retryClaim: retry_claim,
    decisionReason: decision_reason,
    receipt: receiptOf(receipt),
    createdAt: created_at,
    updatedAt: updated_at,
  };
}

export function sqliteExternalActions(db: DatabaseSync): ActionStore {
  const insert = db.prepare(`
    INSERT INTO external_actions (
      project_id, action_id, idempotency_key, sesh_id, plan_revision, task_id,
      contract_revision, contract_digest, operation, actor, target_digest,
      summary, state, decision_reason, receipt, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const byKey = db.prepare(
    "SELECT * FROM external_actions WHERE project_id = ? AND idempotency_key = ?",
  );
  const update = db.prepare(`
    UPDATE external_actions SET state = ?, receipt = ?, updated_at = ?,
      retry_claim = NULL, retry_epoch = retry_epoch + 1
    WHERE project_id = ? AND action_id = ?
      AND state IN ('intended', 'uncertain') AND receipt IS NULL
  `);
  const claim = db.prepare(`
    UPDATE external_actions SET retry_claim = ?, retry_epoch = retry_epoch + 1
    WHERE project_id = ? AND action_id = ? AND retry_epoch = ?
      AND retry_claim IS NULL AND state = 'uncertain' AND receipt IS NULL
  `);
  const release = db.prepare(`
    UPDATE external_actions SET retry_claim = NULL, retry_epoch = retry_epoch + 1
    WHERE project_id = ? AND action_id = ? AND retry_claim = ?
  `);
  const page = db.prepare(
    "SELECT * FROM external_actions WHERE project_id = ? ORDER BY created_at, action_id LIMIT ?",
  );

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    find(projectId, idempotencyKey) {
      const row = byKey.get(projectId, idempotencyKey);
      return row && decodeAction(row);
    },
    insert(entry) {
      insert.run(
        entry.projectId,
        entry.actionId,
        entry.idempotencyKey,
        entry.scope.seshId,
        entry.scope.planRevision,
        entry.scope.taskId,
        entry.contract.revision,
        entry.contract.digest,
        entry.operation,
        entry.actor,
        entry.targetDigest,
        entry.summary,
        entry.state,
        entry.decisionReason,
        entry.receipt && JSON.stringify(entry.receipt),
        entry.createdAt,
        entry.updatedAt,
      );
    },
    claimRetry(projectId, actionId, expectedEpoch, claimId) {
      return (
        claim.run(claimId, projectId, actionId, expectedEpoch).changes === 1
      );
    },
    releaseRetry(projectId, actionId, claimId) {
      release.run(projectId, actionId, claimId);
    },
    settle(projectId, actionId, state, receipt, updatedAt) {
      update.run(
        state,
        receipt && JSON.stringify(receipt),
        updatedAt,
        projectId,
        actionId,
      );
    },
    list(projectId, limit) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
        throw new Error("Expected a page limit between 1 and 500");
      }
      return page.all(projectId, limit).map(decodeAction);
    },
  };
}
