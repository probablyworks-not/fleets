import type { DatabaseSync } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

const kept = 5;

export type AtlasSnapshot<Body> = Readonly<{
  projectId: string;
  snapshotId: string;
  head: string;
  manifestDigest: string;
  roots: readonly string[];
  body: Body;
  createdAt: string;
}>;

/** Derived data: rows may be dropped and rebuilt at any time. */
export function sqliteAtlas<Body>(db: DatabaseSync) {
  return {
    insert(snapshot: AtlasSnapshot<Body>): void {
      immediateTransaction(db, () => {
        db.prepare(
          "INSERT INTO atlas_snapshots VALUES (?, ?, ?, ?, ?, ?, ?)",
        ).run(
          snapshot.projectId,
          snapshot.snapshotId,
          snapshot.head,
          snapshot.manifestDigest,
          JSON.stringify(snapshot.roots),
          JSON.stringify(snapshot.body),
          snapshot.createdAt,
        );
        db.prepare(
          `DELETE FROM atlas_snapshots WHERE project_id = ? AND rowid NOT IN (
             SELECT rowid FROM atlas_snapshots WHERE project_id = ?
             ORDER BY rowid DESC LIMIT ${kept})`,
        ).run(snapshot.projectId, snapshot.projectId);
      });
    },
    latest(projectId: string): AtlasSnapshot<Body> | undefined {
      const row = db
        .prepare(
          "SELECT * FROM atlas_snapshots WHERE project_id = ? ORDER BY rowid DESC LIMIT 1",
        )
        .get(projectId);
      return row
        ? {
            projectId: String(row.project_id),
            snapshotId: String(row.snapshot_id),
            head: String(row.head),
            manifestDigest: String(row.manifest_digest),
            roots: JSON.parse(String(row.roots)) as string[],
            body: JSON.parse(String(row.body)) as Body,
            createdAt: String(row.created_at),
          }
        : undefined;
    },
  };
}
