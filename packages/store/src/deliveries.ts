/**
 * What recorded knowledge was sent where. References and digests only: a body
 * is never copied here, so forgetting a memory still removes it.
 */
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { MemoryScope } from "@flock/domain";

export type DeliveredItem = Readonly<{
  memoryId: string;
  revision: number;
  revisionDigest: string;
  bodyDigest: string;
  kind: string;
  scope: MemoryScope;
}>;

export type ContextDelivery = Readonly<{
  projectId: string;
  deliveryId: string;
  consumerKind: "run" | "advice";
  consumerKey: string;
  seshId: string | null;
  agentId: string | null;
  packId: string;
  packDigest: string;
  sectionDigest: string;
  payloadDigest: string;
  items: readonly DeliveredItem[];
  omissions: readonly Readonly<{
    memoryId: string | null;
    revision: number | null;
    reason: string;
  }>[];
  createdAt: string;
}>;

/** `acknowledged` is what the agent said it used, not proof that it helped. */
export type DeliveryEventType = "sent" | "uncertain" | "acknowledged";
export type DeliveryEvent = Readonly<{
  type: DeliveryEventType;
  payload: unknown;
  at: string;
}>;

type Row = Record<string, SQLOutputValue>;
const nullable = (value: SQLOutputValue | undefined) =>
  typeof value === "string" ? value : null;

function deliveryOf(row: Row): ContextDelivery {
  return Object.freeze({
    projectId: String(row.project_id),
    deliveryId: String(row.delivery_id),
    consumerKind: String(row.consumer_kind) as "run" | "advice",
    consumerKey: String(row.consumer_key),
    seshId: nullable(row.sesh_id),
    agentId: nullable(row.agent_id),
    packId: String(row.pack_id),
    packDigest: String(row.pack_digest),
    sectionDigest: String(row.section_digest),
    payloadDigest: String(row.payload_digest),
    items: JSON.parse(String(row.items)) as DeliveredItem[],
    omissions: JSON.parse(String(row.omissions)),
    createdAt: String(row.created_at),
  });
}

export function sqliteDeliveries(db: DatabaseSync) {
  return {
    insert(delivery: ContextDelivery): void {
      db.prepare(
        "INSERT INTO context_deliveries (project_id,delivery_id,consumer_kind,consumer_key,sesh_id,agent_id,pack_id,pack_digest,section_digest,payload_digest,items,omissions,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        delivery.projectId,
        delivery.deliveryId,
        delivery.consumerKind,
        delivery.consumerKey,
        delivery.seshId,
        delivery.agentId,
        delivery.packId,
        delivery.packDigest,
        delivery.sectionDigest,
        delivery.payloadDigest,
        JSON.stringify(delivery.items),
        JSON.stringify(delivery.omissions),
        delivery.createdAt,
      );
    },
    find(
      projectId: string,
      kind: "run" | "advice",
      key: string,
    ): ContextDelivery | undefined {
      const row = db
        .prepare(
          "SELECT * FROM context_deliveries WHERE project_id=? AND consumer_kind=? AND consumer_key=?",
        )
        .get(projectId, kind, key);
      return row && deliveryOf(row);
    },
    /** Newest first. A null Session means every Session of the project. */
    list(
      projectId: string,
      seshId: string | null,
      limit: number,
    ): readonly ContextDelivery[] {
      return db
        .prepare(
          "SELECT * FROM context_deliveries WHERE project_id=? AND (? IS NULL OR sesh_id=?) ORDER BY rowid DESC LIMIT ?",
        )
        .all(projectId, seshId, seshId, limit)
        .map(deliveryOf);
    },
    append(
      projectId: string,
      deliveryId: string,
      type: DeliveryEventType,
      payload: unknown,
      at: string,
    ): void {
      db.prepare(
        "INSERT INTO context_delivery_events (project_id,delivery_id,type,payload,at) VALUES (?,?,?,?,?)",
      ).run(projectId, deliveryId, type, JSON.stringify(payload), at);
    },
    events(projectId: string, deliveryId: string): readonly DeliveryEvent[] {
      return db
        .prepare(
          "SELECT type,payload,at FROM context_delivery_events WHERE project_id=? AND delivery_id=? ORDER BY seq",
        )
        .all(projectId, deliveryId)
        .map((row) =>
          Object.freeze({
            type: String(row.type) as DeliveryEventType,
            payload: JSON.parse(String(row.payload)) as unknown,
            at: String(row.at),
          }),
        );
    },
  };
}
