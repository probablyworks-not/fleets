/**
 * B5-07 — SQLite persistence for context packs.
 *
 * Packs are generated snapshots, so every row here is written once and never
 * updated: the schema's immutability triggers enforce that, and regenerating a
 * pack produces a new pack id rather than editing an old one. Items hold a
 * reference and a body digest, never body text, so forgetting a memory still
 * removes its content from disk.
 */

import { contextConsumerKinds, MemoryError } from "@flock/domain";
import type {
  ContextPack,
  ContextPackItem,
  ContextPackOmission,
  ContextOmissionReason,
  ContextRepository,
  ContextConsumer,
  ContextConsumerKind,
  MemoryKind,
  MemoryScope,
} from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Context pack row has an invalid ${field}`);
  }
  return value;
}

function optionalText(value: SQLOutputValue, field: string): string | null {
  if (value === null) return null;
  return text(value, field);
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Context pack row has an invalid ${field}`);
  }
  return value;
}

function optionalCount(value: SQLOutputValue, field: string): number | null {
  if (value === null) return null;
  return count(value, field);
}

function real(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Context pack row has an invalid ${field}`);
  }
  return value;
}

const memoryKinds: readonly MemoryKind[] = [
  "observed_fact",
  "user_decision",
  "agent_observation",
  "inference",
  "learning",
  "rule",
  "skill",
  "historical_record",
];

const omissionReasons: readonly ContextOmissionReason[] = [
  "budget_exhausted",
  "unresolved_conflict",
  "body_unreadable",
  "limit_reached",
];

function kindOf(value: SQLOutputValue): MemoryKind {
  const kind = text(value, "kind");
  if (!memoryKinds.includes(kind as MemoryKind)) {
    throw new Error(`Context pack item has an unknown kind: ${kind}`);
  }
  return kind as MemoryKind;
}

function reasonOf(value: SQLOutputValue): ContextOmissionReason {
  const reason = text(value, "reason");
  if (!omissionReasons.includes(reason as ContextOmissionReason)) {
    throw new Error(`Context pack omission has an unknown reason: ${reason}`);
  }
  return reason as ContextOmissionReason;
}

function scopeOf(row: Row): MemoryScope {
  const kind = text(row.scope_kind, "scope_kind");
  switch (kind) {
    case "global":
      return { kind: "global" };
    case "project":
      return { kind: "project", projectId: text(row.project_id, "project_id") };
    case "sesh":
      return {
        kind: "sesh",
        projectId: text(row.project_id, "project_id"),
        seshId: text(row.sesh_id, "sesh_id"),
      };
    case "agent":
      return {
        kind: "agent",
        projectId: text(row.project_id, "project_id"),
        role: text(row.role, "role"),
      };
    default:
      throw new Error(`Context pack has an unknown scope kind: ${kind}`);
  }
}

function consumerOf(row: Row): ContextConsumer {
  const kind = text(row.consumer_kind, "consumer_kind");
  if (!contextConsumerKinds.includes(kind as ContextConsumerKind)) {
    throw new Error(`Context pack has an unknown consumer kind: ${kind}`);
  }
  // The subject columns predate B5-11 and are reused as the consumer's
  // identity; a row written before that migration reads back as kind `task`
  // and role `task`, which is exactly what it was.
  return Object.freeze({
    kind: kind as ContextConsumerKind,
    id: text(row.task_id, "task_id"),
    role: text(row.consumer_role, "consumer_role"),
    title: text(row.task_title, "task_title"),
    goal: text(row.task_goal, "task_goal"),
  });
}

function packOf(row: Row): ContextPack {
  return Object.freeze({
    packId: text(row.id, "id"),
    schemaVersion: count(row.schema_version, "schema_version"),
    scope: scopeOf(row),
    consumer: consumerOf(row),
    consumerDigest: text(row.task_digest, "task_digest"),
    query: optionalText(row.query, "query"),
    at: text(row.at, "at"),
    assembledAt: text(row.assembled_at, "assembled_at"),
    assembledBy: text(row.assembled_by, "assembled_by"),
    budgetBytes: count(row.budget_bytes, "budget_bytes"),
    usedBytes: count(row.used_bytes, "used_bytes"),
    itemCount: count(row.item_count, "item_count"),
    omissionCount: count(row.omission_count, "omission_count"),
    digest: text(row.digest, "digest"),
    ...(row.layers === null || row.layers === undefined
      ? {}
      : { layers: JSON.parse(text(row.layers, "layers")) as MemoryScope[] }),
  });
}

function itemOf(row: Row): ContextPackItem {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    memoryId: text(row.memory_id, "memory_id"),
    revision: count(row.revision, "revision"),
    kind: kindOf(row.kind),
    authority: count(row.authority, "authority"),
    title: text(row.title, "title"),
    summary: text(row.summary, "summary"),
    subject: text(row.subject, "subject"),
    bodyDigest: text(row.body_digest, "body_digest"),
    revisionDigest: text(row.revision_digest, "revision_digest"),
    bytes: count(row.bytes, "bytes"),
    relevance: real(row.relevance, "relevance"),
    taskMatch: count(row.task_match, "task_match") === 1,
    reason: text(row.reason, "reason"),
  });
}

function omissionOf(row: Row): ContextPackOmission {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    memoryId: optionalText(row.memory_id, "memory_id"),
    revision: optionalCount(row.revision, "revision"),
    reason: reasonOf(row.reason),
    detail: text(row.detail, "detail"),
  });
}

export function sqliteContext(db: DatabaseSync): ContextRepository {
  const insertPack = db.prepare(`
    INSERT INTO context_packs (
      id, schema_version, scope_kind, project_id, sesh_id, role,
      task_id, task_title, task_goal, task_digest, query, at,
      assembled_at, assembled_by, budget_bytes, used_bytes,
      item_count, omission_count, digest, consumer_kind, consumer_role, layers
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO context_pack_items (
      pack_id, ordinal, memory_id, revision, kind, authority, title, summary,
      subject, body_digest, revision_digest, bytes, relevance, task_match, reason
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertOmission = db.prepare(`
    INSERT INTO context_pack_omissions (
      pack_id, ordinal, memory_id, revision, reason, detail
    ) VALUES (?,?,?,?,?,?)
  `);
  const findPack = db.prepare("SELECT * FROM context_packs WHERE id = ?");
  const findItems = db.prepare(
    "SELECT * FROM context_pack_items WHERE pack_id = ? ORDER BY ordinal",
  );
  const findOmissions = db.prepare(
    "SELECT * FROM context_pack_omissions WHERE pack_id = ? ORDER BY ordinal",
  );
  // Scope coordinates compare with IS so NULL columns match, which keeps one
  // scope's listing from reaching into another project's packs.
  const listScoped = db.prepare(`
    SELECT * FROM context_packs
    WHERE scope_kind = ? AND project_id IS ? AND sesh_id IS ? AND role IS ?
      AND id > ?
    ORDER BY id LIMIT ?
  `);

  function coordinates(scope: MemoryScope) {
    return [
      scope.kind,
      scope.kind === "global" ? null : scope.projectId,
      scope.kind === "sesh" ? scope.seshId : null,
      scope.kind === "agent" ? scope.role : null,
    ] as const;
  }

  function readConsistent<T>(work: () => T): T {
    return db.isTransaction ? work() : immediateTransaction(db, work);
  }

  return {
    transaction: readConsistent,
    createPack(pack, items, omissions) {
      if (!db.isTransaction) {
        throw new Error("Context packs must be written inside a transaction");
      }
      if (
        pack.itemCount !== items.length ||
        pack.omissionCount !== omissions.length
      ) {
        throw new MemoryError(
          "invalid_state",
          "Context pack counts disagree with its rows",
        );
      }
      const [scopeKind, projectId, seshId, role] = coordinates(pack.scope);
      insertPack.run(
        pack.packId,
        pack.schemaVersion,
        scopeKind,
        projectId,
        seshId,
        role,
        pack.consumer.id,
        pack.consumer.title,
        pack.consumer.goal,
        pack.consumerDigest,
        pack.query,
        pack.at,
        pack.assembledAt,
        pack.assembledBy,
        pack.budgetBytes,
        pack.usedBytes,
        pack.itemCount,
        pack.omissionCount,
        pack.digest,
        pack.consumer.kind,
        pack.consumer.role,
        pack.layers ? JSON.stringify(pack.layers) : null,
      );
      for (const item of items) {
        insertItem.run(
          pack.packId,
          item.ordinal,
          item.memoryId,
          item.revision,
          item.kind,
          item.authority,
          item.title,
          item.summary,
          item.subject,
          item.bodyDigest,
          item.revisionDigest,
          item.bytes,
          item.relevance,
          item.taskMatch ? 1 : 0,
          item.reason,
        );
      }
      for (const omission of omissions) {
        insertOmission.run(
          pack.packId,
          omission.ordinal,
          omission.memoryId,
          omission.revision,
          omission.reason,
          omission.detail,
        );
      }
    },
    pack(packId) {
      const row = findPack.get(packId);
      return row ? packOf(row) : undefined;
    },
    items(packId) {
      return Object.freeze(findItems.all(packId).map(itemOf));
    },
    omissions(packId) {
      return Object.freeze(findOmissions.all(packId).map(omissionOf));
    },
    listPacks(scope, afterId, limit) {
      return Object.freeze(
        listScoped.all(...coordinates(scope), afterId, limit).map(packOf),
      );
    },
  };
}
