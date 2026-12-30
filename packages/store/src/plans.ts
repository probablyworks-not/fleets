import { createHash } from "node:crypto";
import { validatePlan } from "@flock/domain";
import type { PlanRepository, PlanRevision } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { sqliteSeshes } from "./seshes.ts";

function fingerprint(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

function decode(row: Record<string, SQLOutputValue>): PlanRevision {
  const { sesh_id, revision, created_at, contract, digest } = row;
  if (
    typeof sesh_id !== "string" ||
    typeof revision !== "number" ||
    typeof created_at !== "string" ||
    typeof contract !== "string" ||
    fingerprint(contract) !== digest
  )
    throw new Error("Invalid stored plan snapshot");
  return {
    seshId: sesh_id,
    revision,
    createdAt: created_at,
    contract: validatePlan(JSON.parse(contract)),
    digest,
  };
}

export function sqlitePlans(
  db: DatabaseSync,
  /**
   * Set when the caller already holds a write transaction, as B5-22's staffing
   * does: `immediateTransaction` is not reentrant, so a composed service joins
   * the transaction it is called inside instead of opening a second one. The
   * same flag `sqliteCommandJournal` takes, for the same reason; the default
   * leaves behaviour exactly as it was.
   */
  inTransaction = false,
): PlanRepository {
  const seshes = sqliteSeshes(db);
  const latest = db.prepare(
    "SELECT * FROM plan_revisions WHERE sesh_id = ? ORDER BY revision DESC LIMIT 1",
  );
  const get = db.prepare(
    "SELECT * FROM plan_revisions WHERE sesh_id = ? AND revision = ?",
  );
  const append = db.prepare(
    "INSERT INTO plan_revisions (sesh_id, revision, created_at, contract, digest) VALUES (?, ?, ?, ?, ?)",
  );
  return {
    transaction: inTransaction
      ? <T>(work: () => T): T => work()
      : seshes.transaction,
    getSesh: seshes.getSesh,
    latestGoal: seshes.latestRevision,
    latest: (seshId) => {
      const row = latest.get(seshId);
      return row && decode(row);
    },
    get: (seshId, revision) => {
      const row = get.get(seshId, revision);
      return row && decode(row);
    },
    append: (plan) => {
      const payload = JSON.stringify(plan.contract);
      const digest = fingerprint(payload);
      append.run(plan.seshId, plan.revision, plan.createdAt, payload, digest);
      return { ...plan, digest };
    },
  };
}
