import type {
  EffortLevel,
  ProviderBinding,
  RoutingStore,
} from "@flock/runtime";
import type { ProviderDriver } from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

const drivers: readonly ProviderDriver[] = ["claude", "codex"];
const efforts: readonly EffortLevel[] = ["low", "medium", "high"];

function binding(row: Row): ProviderBinding {
  const {
    project_id,
    sesh_id,
    seq,
    instance_id,
    account_id,
    driver,
    model,
    effort,
    reason,
    bound_at,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof seq !== "number" ||
    typeof instance_id !== "string" ||
    typeof account_id !== "string" ||
    !drivers.includes(driver as ProviderDriver) ||
    typeof model !== "string" ||
    !efforts.includes(effort as EffortLevel) ||
    typeof reason !== "string" ||
    typeof bound_at !== "string"
  ) {
    throw new Error("Invalid stored provider binding");
  }
  return {
    projectId: project_id,
    seshId: sesh_id,
    seq,
    instanceId: instance_id,
    accountId: account_id,
    driver: driver as ProviderDriver,
    model,
    effort: effort as EffortLevel,
    reason,
    boundAt: bound_at,
  };
}

export function sqliteRouting(db: DatabaseSync): RoutingStore {
  const insert = db.prepare(`
    INSERT INTO provider_bindings (
      project_id, sesh_id, seq, instance_id, account_id, driver, model,
      effort, reason, bound_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const current = db.prepare(`
    SELECT * FROM provider_bindings
    WHERE project_id = ? AND sesh_id = ?
    ORDER BY seq DESC LIMIT 1
  `);
  const all = db.prepare(`
    SELECT * FROM provider_bindings
    WHERE project_id = ? AND sesh_id = ? ORDER BY seq
  `);

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    currentBinding(projectId, seshId) {
      const row = current.get(projectId, seshId);
      return row && binding(row);
    },
    insertBinding(record) {
      insert.run(
        record.projectId,
        record.seshId,
        record.seq,
        record.instanceId,
        record.accountId,
        record.driver,
        record.model,
        record.effort,
        record.reason,
        record.boundAt,
      );
    },
    bindings(projectId, seshId) {
      return all.all(projectId, seshId).map(binding);
    },
  };
}
