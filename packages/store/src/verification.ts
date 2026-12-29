import type { DatabaseSync } from "node:sqlite";
import {
  evidenceDigest,
  type VerificationLedger,
  type VerificationEvent,
} from "@flock/domain";
import { immediateTransaction } from "./transaction.ts";

export function sqliteVerification(db: DatabaseSync): VerificationLedger {
  const insert = db.prepare(
    "INSERT INTO verification_events (id,project_id,kind,event_key,observed_at,payload,digest) VALUES (?,?,?,?,?,?,?)",
  );
  const read = db.prepare(
    "SELECT id,project_id,kind,event_key,observed_at,payload,digest FROM verification_events WHERE project_id=? AND kind=? AND event_key=? ORDER BY sequence",
  );
  return {
    transaction: (work) => immediateTransaction(db, work),
    append(event) {
      const payload = JSON.stringify(event.payload);
      if (
        !event.id ||
        !event.key ||
        !event.projectId ||
        payload === undefined ||
        payload.length > 256 * 1024
      )
        throw new Error("Invalid verification event");
      insert.run(
        event.id,
        event.projectId,
        event.kind,
        event.key,
        event.at,
        payload,
        evidenceDigest(event),
      );
    },
    history(projectId, kind, key) {
      return read.all(projectId, kind, key).map((row) => {
        if (
          typeof row.id !== "string" ||
          typeof row.observed_at !== "string" ||
          typeof row.payload !== "string"
        )
          throw new Error("Invalid verification row");
        const event: VerificationEvent = {
          id: row.id,
          projectId,
          kind,
          key,
          at: row.observed_at,
          payload: JSON.parse(row.payload),
        };
        if (evidenceDigest(event) !== row.digest)
          throw new Error("Verification history digest mismatch");
        return event;
      });
    },
  };
}
