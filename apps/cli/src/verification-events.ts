import type { DatabaseSync } from "node:sqlite";
import {
  evidenceDigest,
  type CheckReceipt,
  type TaskScope,
  type VerificationEvent,
} from "@flock/domain";
import { sqliteVerification } from "@flock/store";

export function verificationTimeline(
  db: DatabaseSync,
  scope: TaskScope,
  afterSequence: number,
  scanLimit: number,
) {
  const ledger = sqliteVerification(db);
  const taskKey = evidenceDigest(scope);
  const repairs = new Set(
    ledger.history(scope.projectId, "receipt", taskKey).map((event) => {
      const receipt = event.payload as CheckReceipt;
      return evidenceDigest({
        scope,
        contract: receipt.binding.contract,
        criterionId: receipt.binding.criterionId,
      });
    }),
  );
  // Issue keys are scope+goal+criterion+reproduction hashes, and closure carries the same key.
  const issueKeys = new Set(
    db
      .prepare(
        `
    SELECT event_key FROM verification_events WHERE project_id=? AND kind='issue_open'
      AND json_extract(payload,'$.scope.projectId')=? AND json_extract(payload,'$.scope.seshId')=?
      AND json_extract(payload,'$.scope.planRevision')=? AND json_extract(payload,'$.scope.taskId')=?
  `,
      )
      .all(
        scope.projectId,
        scope.projectId,
        scope.seshId,
        scope.planRevision,
        scope.taskId,
      )
      .map((row) => row.event_key),
  );
  const rows = db
    .prepare(
      `
    SELECT sequence,id,kind,event_key,observed_at,payload,digest FROM verification_events
    WHERE project_id=? AND sequence>? ORDER BY sequence LIMIT ?
  `,
    )
    .all(scope.projectId, afterSequence, scanLimit);
  const events: (VerificationEvent & { sequence: number })[] = [];
  for (const row of rows) {
    if (
      typeof row.sequence !== "number" ||
      typeof row.id !== "string" ||
      typeof row.event_key !== "string" ||
      typeof row.observed_at !== "string" ||
      typeof row.payload !== "string"
    )
      throw new Error("Invalid verification history");
    const event: VerificationEvent = {
      id: row.id,
      projectId: scope.projectId,
      kind: row.kind as VerificationEvent["kind"],
      key: row.event_key,
      at: row.observed_at,
      payload: JSON.parse(row.payload),
    };
    if (evidenceDigest(event) !== row.digest)
      throw new Error("Verification history digest mismatch");
    const belongs =
      event.kind === "receipt"
        ? event.key === taskKey
        : event.kind === "repair"
          ? repairs.has(event.key)
          : event.kind === "issue_open" || event.kind === "issue_close"
            ? issueKeys.has(event.key)
            : event.kind === "release_decision" &&
              event.key ===
                evidenceDigest({
                  scope,
                  gate: (event.payload as { gateDigest: string }).gateDigest,
                });
    if (belongs) events.push({ ...event, sequence: row.sequence });
  }
  return {
    events,
    nextSequence: rows.length ? Number(rows.at(-1)?.sequence) : afterSequence,
    hasMore: rows.length === scanLimit,
  };
}

export function verificationIssueSummary(db: DatabaseSync, scope: TaskScope) {
  const ledger = sqliteVerification(db);
  return db
    .prepare(
      `
    SELECT event_key FROM verification_events WHERE project_id=? AND kind='issue_open'
      AND json_extract(payload,'$.scope.projectId')=? AND json_extract(payload,'$.scope.seshId')=?
      AND json_extract(payload,'$.scope.planRevision')=? AND json_extract(payload,'$.scope.taskId')=?
    ORDER BY sequence LIMIT 1001
  `,
    )
    .all(
      scope.projectId,
      scope.projectId,
      scope.seshId,
      scope.planRevision,
      scope.taskId,
    )
    .map((row) => {
      const key = String(row.event_key);
      const opened = ledger.history(scope.projectId, "issue_open", key)[0];
      const closed = ledger.history(scope.projectId, "issue_close", key)[0];
      if (!opened) throw new Error("Issue history missing");
      return {
        issue: opened.payload,
        state: closed ? "closed" : "open",
        openEvent: opened.id,
        closeEvent: closed?.id ?? null,
        regression: closed?.payload ?? null,
      };
    });
}
