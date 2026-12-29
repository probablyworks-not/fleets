import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
} from "@flock/store";

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "flock-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return (name: string) => join(directory, name);
}

// Frozen prior schema, intentionally independent of the migration implementation.
function versionOne(path: string) {
  using db = new DatabaseSync(path);
  db.exec(`
    PRAGMA application_id = 1179406147;
    PRAGMA user_version = 1;
    CREATE TABLE projects (
      id TEXT PRIMARY KEY NOT NULL,
      canonical_root TEXT NOT NULL
    ) STRICT;
    INSERT INTO projects VALUES ('first', '/synthetic/first');
  `);
}

function sha256(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

test("empty store migrates, reopens and enforces foreign keys", (t) => {
  const path = fixture(t)("store.sqlite");
  {
    using db = openStore(path);
    assert.equal(
      db.prepare("PRAGMA user_version").get()?.user_version,
      schemaVersion,
    );
    assert.equal(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    db.exec(`
      CREATE TEMP TABLE parent (id TEXT PRIMARY KEY);
      CREATE TEMP TABLE child (parent_id TEXT REFERENCES parent(id));
    `);
    assert.throws(
      () => db.exec("INSERT INTO child VALUES ('missing')"),
      /FOREIGN KEY/,
    );
    db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
      "first",
      "/synthetic/first",
    );
  }
  using reopened = openStore(path);
  assert.equal(reopened.prepare("SELECT id FROM projects").get()?.id, "first");
});

test("version one upgrades without losing data; uniqueness is enforced", (t) => {
  const path = fixture(t)("prior.sqlite");
  versionOne(path);
  using db = openStore(path);
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  assert.equal(db.prepare("SELECT id FROM projects").get()?.id, "first");
  assert.throws(
    () =>
      db.exec(
        "INSERT INTO projects (id, canonical_root) VALUES ('duplicate', '/synthetic/first')",
      ),
    /UNIQUE/,
  );
});

test("failed migration rolls back the schema version and preserves rows", (t) => {
  const path = fixture(t)("duplicates.sqlite");
  versionOne(path);
  {
    using db = new DatabaseSync(path);
    db.exec(
      "INSERT INTO projects (id, canonical_root) VALUES ('duplicate', '/synthetic/first')",
    );
  }
  assert.throws(() => openStore(path), /UNIQUE/);
  using db = new DatabaseSync(path);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 1);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM projects").get()?.count,
    2,
  );
  assert.equal(
    db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE name = 'projects_canonical_root'",
      )
      .get(),
    undefined,
  );
});

test("newer versions and unrelated databases fail closed", (t) => {
  const path = fixture(t);
  versionOne(path("newer"));
  {
    using db = new DatabaseSync(path("newer"));
    db.exec("PRAGMA user_version = 99");
  }
  {
    using db = new DatabaseSync(path("foreign"));
    db.exec("CREATE TABLE unrelated (id TEXT)");
  }
  assert.throws(
    () => openStore(path("newer")),
    /Unsupported Flock schema version/,
  );
  assert.throws(() => openStore(path("foreign")), /not a Flock store/);
});

test("online backup captures WAL data and restore verifies exact bytes", async (t) => {
  const path = fixture(t);
  using source = openStore(path("live.sqlite"));
  source.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
  source
    .prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)")
    .run("first", "/synthetic/first");
  const snapshot = path("snapshot.sqlite");
  const receipt = await backupStore(source, snapshot);
  assert.equal(receipt.sha256, sha256(snapshot));
  assert.equal(receipt.version, schemaVersion);
  source.exec("DELETE FROM projects");
  const restored = path("restored.sqlite");
  assert.deepEqual(
    await restoreStore(snapshot, restored, receipt.sha256),
    receipt,
  );
  assert.equal(sha256(restored), receipt.sha256);
  using recovered = openStore(restored);
  assert.equal(
    recovered.prepare("PRAGMA journal_mode").get()?.journal_mode,
    "delete",
  );
  assert.equal(recovered.prepare("SELECT id FROM projects").get()?.id, "first");
  await assert.rejects(backupStore(source, snapshot), { code: "EEXIST" });
  await assert.rejects(restoreStore(snapshot, restored, receipt.sha256), {
    code: "EEXIST",
  });
  assert.equal(sha256(snapshot), receipt.sha256);
});

test("restore rejects tampered bytes and stale sidecars without publishing", async (t) => {
  const path = fixture(t);
  using source = openStore(path("live.sqlite"));
  const receipt = await backupStore(source, path("snapshot.sqlite"));
  writeFileSync(path("restored.sqlite-wal"), "sentinel");
  await assert.rejects(
    restoreStore(
      path("snapshot.sqlite"),
      path("restored.sqlite"),
      receipt.sha256,
    ),
    /sidecar/,
  );
  writeFileSync(path("snapshot.sqlite"), "tampered");
  await assert.rejects(
    restoreStore(
      path("snapshot.sqlite"),
      path("restored.sqlite"),
      receipt.sha256,
    ),
    /checksum mismatch/,
  );
  assert.equal(readFileSync(path("restored.sqlite-wal"), "utf8"), "sentinel");
  assert.deepEqual(readdirSync(path(".")).sort(), [
    "live.sqlite",
    "restored.sqlite-wal",
    "snapshot.sqlite",
  ]);
});

test("competing restores publish one verified copy", async (t) => {
  const path = fixture(t);
  using source = openStore(path("live.sqlite"));
  const receipt = await backupStore(source, path("snapshot.sqlite"));
  const destination = path("restored.sqlite");
  const results = await Promise.allSettled([
    restoreStore(path("snapshot.sqlite"), destination, receipt.sha256),
    restoreStore(path("snapshot.sqlite"), destination, receipt.sha256),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const rejected = results.find((result) => result.status === "rejected");
  assert.equal(rejected?.reason.code, "EEXIST");
  assert.equal(sha256(destination), receipt.sha256);
});

test("restore rejects a matching digest for a non-Flock database", async (t) => {
  const path = fixture(t);
  {
    using foreign = new DatabaseSync(path("foreign.sqlite"));
    foreign.exec("CREATE TABLE unrelated (id TEXT)");
  }
  await assert.rejects(
    restoreStore(
      path("foreign.sqlite"),
      path("restored.sqlite"),
      sha256(path("foreign.sqlite")),
    ),
    /not a Flock store/,
  );
  assert.deepEqual(readdirSync(path(".")), ["foreign.sqlite"]);
});
