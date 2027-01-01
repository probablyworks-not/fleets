import { createHash } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import { copyFile, link, mkdtemp, open, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { migrate, readStoreVersion } from "./migrations/index.ts";

export { schemaVersion } from "./migrations/index.ts";

export function openStore(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export type BackupReceipt = Readonly<{ sha256: string; version: number }>;

async function checksum(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function validateSnapshot(path: string): number {
  const db = new DatabaseSync(path, {
    readOnly: true,
    enableForeignKeyConstraints: true,
  });
  try {
    const version = readStoreVersion(db);
    if (version === 0) throw new Error("Snapshot has no Flock schema");
    if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") {
      throw new Error(
        "Expected a standalone SQLite snapshot in DELETE journal mode",
      );
    }
    if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") {
      throw new Error("SQLite snapshot failed integrity check");
    }
    if (db.prepare("PRAGMA foreign_key_check").get()) {
      throw new Error("SQLite snapshot failed foreign-key check");
    }
    return version;
  } finally {
    db.close();
  }
}

async function stageSnapshot(
  destination: string,
  populate: (stage: string) => Promise<BackupReceipt>,
): Promise<BackupReceipt> {
  const target = resolve(destination);
  const directory = await mkdtemp(join(dirname(target), ".flock-snapshot-"));
  const stage = join(directory, "store.sqlite");
  try {
    const receipt = await populate(stage);
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      const sidecar = lstatSync(target + suffix, { throwIfNoEntry: false });
      if (sidecar)
        throw new Error(`Destination has a SQLite sidecar: ${suffix}`);
    }
    const file = await open(stage, "r+");
    try {
      await file.chmod(0o600);
      await file.sync();
    } finally {
      await file.close();
    }
    // The destination must be new. A competing publisher cannot overwrite it.
    await link(stage, target);
    return receipt;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function backupStore(
  db: DatabaseSync,
  destination: string,
): Promise<BackupReceipt> {
  if (db.isTransaction)
    throw new Error("Cannot back up during an open transaction");
  if (readStoreVersion(db) === 0) throw new Error("Source has no Flock schema");
  return stageSnapshot(destination, async (stage) => {
    await backup(db, stage);
    {
      using staged = new DatabaseSync(stage);
      const result = staged.prepare("PRAGMA journal_mode = DELETE").get();
      if (result?.journal_mode !== "delete") {
        throw new Error("Could not make a standalone SQLite snapshot");
      }
    }
    const version = validateSnapshot(stage);
    return { version, sha256: await checksum(stage) };
  });
}

export async function restoreStore(
  snapshot: string,
  destination: string,
  expectedSha256: string,
): Promise<BackupReceipt> {
  if (!/^[0-9a-f]{64}$/.test(expectedSha256))
    throw new Error("Invalid SHA-256 receipt");
  return stageSnapshot(destination, async (stage) => {
    await copyFile(snapshot, stage);
    const sha256 = await checksum(stage);
    if (sha256 !== expectedSha256) throw new Error("Backup checksum mismatch");
    const version = validateSnapshot(stage);
    return { version, sha256 };
  });
}

export { sqliteProjects } from "./projects.ts";
export { sqliteAgents } from "./agents.ts";
export { sqliteSeshes } from "./seshes.ts";
export { sqlitePlans } from "./plans.ts";
export { sqliteCommandJournal } from "./events.ts";
export { sqliteArtifacts } from "./artifacts.ts";
export { sqliteAcceptance } from "./acceptance.ts";
export { sqliteRuns } from "./runs.ts";
export { sqliteExternalActions } from "./external-actions.ts";
export { sqliteLeases } from "./leases.ts";
export { sqliteAttempts } from "./attempts.ts";
export { sqliteSignals } from "./signals.ts";
export { sqliteRouting } from "./routing.ts";
export { sqliteRecovery } from "./recovery.ts";
export { sqliteVerification } from "./verification.ts";
export {
  backupMemoryBodies,
  restoreMemoryBodies,
  sqliteMemory,
} from "./memory.ts";
export { sqliteContext } from "./context.ts";
export { sqliteSpecs } from "./specs.ts";
export { sqliteConductor } from "./conductor.ts";
export { sqliteSituation } from "./situation.ts";
export { sqliteBriefs } from "./briefs.ts";
export { sqliteHandoffs } from "./handoffs.ts";
export { sqliteMerge } from "./merge.ts";
export { sqliteRevisions } from "./revisions.ts";
export { sqliteUsage } from "./usage.ts";
export { sqliteNativeRuns } from "./native-runs.ts";
export type { NativeRun, NativeRunEvent } from "./native-runs.ts";
export { sqliteConductorLog } from "./conductor-log.ts";
export type { ConductorEvent } from "./conductor-log.ts";
export {
  sqliteConductorRuns,
  runStages,
  settledStages,
} from "./conductor-run.ts";
export type {
  ConductorRun,
  ConductorRunEvent,
  RunPatch,
  RunStage,
} from "./conductor-run.ts";
export { sqliteAdvisoryRuns } from "./advisory-runs.ts";
export type { AdvisoryRun, AdvisoryEvent } from "./advisory-runs.ts";
export { immediateTransaction } from "./transaction.ts";
export * from "./deliveries.ts";
export * from "./team.ts";
export * from "./atlas.ts";
