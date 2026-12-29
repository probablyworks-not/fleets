import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";
import { inspectRepository } from "@flock/integrations";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqliteArtifacts,
  sqliteProjects,
} from "@flock/store";

const scope = { projectId: "project", seshId: "sesh" };
const sibling = { projectId: "project", seshId: "sibling" };
const other = { projectId: "other", seshId: "foreign" };
const write = {
  artifactId: "artifact",
  expectedRevision: 0,
  kind: "fixture",
  author: "test",
};
const clock = () => new Date(0);
function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-artifacts-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "objects"), { mode: 0o700 });
  return (name: string) => join(dir, name);
}

function seed(db: DatabaseSync) {
  db.exec(`
    INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('other', '/foreign');
    INSERT INTO seshes VALUES ('sesh', 'project', 'fixture', 'draft', 1, 'time'),
      ('sibling', 'project', 'sibling', 'draft', 1, 'time'),
      ('foreign', 'other', 'foreign', 'draft', 1, 'time');
  `);
}

test("deduplicates immutable bytes, keeps history, and enforces project and Sesh scope", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  seed(db);
  const artifacts = sqliteArtifacts(
    db,
    path("objects"),
    clock,
    inspectRepository,
  );
  const original = artifacts.put(scope, write, Buffer.from("first"));
  const reissued = artifacts.put(
    other,
    { ...write, artifactId: "another" },
    Buffer.from("first"),
  );
  assert.equal(
    original.digest,
    createHash("sha256").update("first").digest("hex"),
  );
  assert.equal(reissued.digest, original.digest);
  assert.deepEqual(readdirSync(path("objects")), [original.digest]);
  const next = artifacts.put(
    scope,
    { ...write, expectedRevision: 1 },
    Buffer.from("second"),
  );
  assert.equal(next.revision, 2);
  assert.equal(next.parentDigest, original.digest);
  assert.equal(
    artifacts.open(scope, write.artifactId, 1).bytes.toString(),
    "first",
  );
  assert.equal(
    artifacts.open(scope, write.artifactId, 2).bytes.toString(),
    "second",
  );
  assert.deepEqual(artifacts.list(scope), [next]);
  assert.deepEqual(artifacts.list(scope, write.artifactId), []);
  assert.deepEqual(artifacts.list(sibling), []);
  for (const wrong of [
    other,
    sibling,
    { projectId: "other", seshId: "sesh" },
  ]) {
    assert.throws(() => artifacts.open(wrong, write.artifactId, 1), {
      code: "not_found",
    });
    assert.throws(() => artifacts.put(wrong, write, Buffer.from("forbidden")), {
      code: "not_found",
    });
  }
  assert.throws(
    () =>
      artifacts.put(
        scope,
        { ...write, expectedRevision: 1 },
        Buffer.from("stale"),
      ),
    { code: "stale_revision" },
  );
  assert.throws(
    () =>
      artifacts.put(
        scope,
        { ...write, expectedRevision: 2 },
        new Uint8Array(16 * 1024 * 1024 + 1),
      ),
    { code: "too_large" },
  );
  assert.equal(readdirSync(path("objects")).length, 2);
  assert.throws(
    () => db.exec("UPDATE artifact_revisions SET digest = 'changed'"),
    /immutable/,
  );
  assert.throws(() => db.exec("DELETE FROM artifact_revisions"), /immutable/);
  assert.throws(
    () =>
      db.exec(
        "INSERT OR REPLACE INTO artifact_revisions SELECT * FROM artifact_revisions",
      ),
    /immutable/,
  );
});

test("file import checks the registered checkout, path traversal, symlinks and hard links", (t) => {
  const path = fixture(t);
  const root = path("repo");
  mkdirSync(root);
  execFileSync("/usr/bin/git", ["init", "--quiet", "--template="], {
    cwd: root,
    env: {
      PATH: "/usr/bin:/bin",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    },
  });
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs", "report"), "approved synthetic input");
  writeFileSync(path("outside"), "out-of-scope sentinel");
  symlinkSync(path("outside"), join(root, "leaf"));
  symlinkSync(path("."), join(root, "linked-dir"));
  linkSync(path("outside"), join(root, "hardlink"));
  using db = openStore(path("store"));
  sqliteProjects(db).insert({
    id: scope.projectId,
    ...inspectRepository(root),
  });
  db.exec(
    "INSERT INTO seshes VALUES ('sesh', 'project', 'fixture', 'draft', 1, 'time')",
  );
  const artifacts = sqliteArtifacts(
    db,
    path("objects"),
    clock,
    inspectRepository,
  );
  for (const unsafe of [
    "../outside",
    "/outside",
    ".git/config",
    "docs/../leaf",
    "leaf",
    "linked-dir/outside",
    "hardlink",
  ]) {
    assert.throws(() => artifacts.putFile(scope, write, unsafe), {
      code: "invalid_path",
    });
  }
  const item = artifacts.putFile(scope, write, "docs/report");
  assert.equal(
    artifacts.open(scope, item.artifactId, item.revision).bytes.toString(),
    "approved synthetic input",
  );
  renameSync(root, path("preserved"));
  mkdirSync(root);
  execFileSync("/usr/bin/git", ["init", "--quiet", "--template="], {
    cwd: root,
  });
  assert.throws(
    () =>
      artifacts.putFile(
        scope,
        { ...write, expectedRevision: 1 },
        "docs/report",
      ),
    { code: "invalid_path" },
  );
  assert.equal(readFileSync(path("outside"), "utf8"), "out-of-scope sentinel");
});

test("rejects symlinked roots and objects and detects corrupted or missing bytes", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  seed(db);
  symlinkSync(path("objects"), path("root-alias"));
  assert.throws(
    () => sqliteArtifacts(db, path("root-alias"), clock, inspectRepository),
    { code: "invalid_path" },
  );
  const artifacts = sqliteArtifacts(
    db,
    path("objects"),
    clock,
    inspectRepository,
  );
  const item = artifacts.put(scope, write, Buffer.from("immutable"));
  const destination = path("objects/" + item.digest);
  chmodSync(destination, 0o600);
  writeFileSync(destination, "corrupted");
  assert.throws(() => artifacts.open(scope, item.artifactId, 1), {
    code: "integrity_error",
  });
  assert.throws(
    () =>
      artifacts.put(
        scope,
        { ...write, expectedRevision: 1 },
        Buffer.from("immutable"),
      ),
    { code: "integrity_error" },
  );
  rmSync(destination);
  assert.throws(() => artifacts.open(scope, item.artifactId, 1), {
    code: "integrity_error",
  });
  writeFileSync(path("sentinel"), "immutable");
  symlinkSync(path("sentinel"), destination);
  assert.throws(() => artifacts.open(scope, item.artifactId, 1), {
    code: "invalid_path",
  });
  assert.equal(readFileSync(path("sentinel"), "utf8"), "immutable");
});

test("process exit after object publication leaves no revision and a retry reuses the object", (t) => {
  const path = fixture(t);
  {
    using db = openStore(path("store"));
    seed(db);
  }
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
      import { openStore, sqliteArtifacts } from "@flock/store";
      const db = openStore(process.argv[1]);
      db.function("crash_now", () => process.exit(78));
      db.exec("CREATE TEMP TRIGGER synthetic_crash AFTER INSERT ON artifact_revisions BEGIN SELECT crash_now(); END");
      sqliteArtifacts(db, process.argv[2], () => new Date(0), () => { throw Error("no import"); })
        .put(${JSON.stringify(scope)}, ${JSON.stringify(write)}, Buffer.from("crash fixture"));
    `,
      path("store"),
      path("objects"),
    ],
    { encoding: "utf8", timeout: 15_000, env: { TZ: "UTC" } },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 78, child.stderr);
  using db = openStore(path("store"));
  const artifacts = sqliteArtifacts(
    db,
    path("objects"),
    clock,
    inspectRepository,
  );
  assert.deepEqual(artifacts.list(scope), []);
  assert.equal(
    db.prepare("SELECT count(*) AS total FROM artifacts").get()?.total,
    0,
  );
  assert.throws(() => artifacts.open(scope, write.artifactId, 1), {
    code: "not_found",
  });
  const [orphan] = readdirSync(path("objects"));
  const inode = statSync(path("objects/" + orphan)).ino;
  mkdirSync(path("objects/.pending-fixture"));
  writeFileSync(path("objects/.pending-fixture/object"), "partial");
  const recovered = artifacts.put(scope, write, Buffer.from("crash fixture"));
  assert.equal(recovered.digest, orphan);
  assert.equal(statSync(path("objects/" + orphan)).ino, inode);
  assert.equal(
    artifacts.open(scope, recovered.artifactId, 1).bytes.toString(),
    "crash fixture",
  );
});

test("v6 migration and checksum restore preserve links to independently retained objects", async (t) => {
  const path = fixture(t);
  {
    using prior = new DatabaseSync(path("prior"));
    for (const version of [4, 5, 6]) {
      prior.exec(
        readFileSync(
          new URL(`./fixtures/store-v${version}.sql`, import.meta.url),
          "utf8",
        ),
      );
    }
    seed(prior);
  }
  using db = openStore(path("prior"));
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  const item = sqliteArtifacts(
    db,
    path("objects"),
    clock,
    inspectRepository,
  ).put(scope, write, Buffer.from("restore fixture"));
  const receipt = await backupStore(db, path("snapshot"));
  await restoreStore(path("snapshot"), path("restored"), receipt.sha256);
  using restored = openStore(path("restored"));
  assert.deepEqual(
    sqliteArtifacts(restored, path("objects"), clock, inspectRepository).open(
      scope,
      item.artifactId,
      1,
    ),
    {
      revision: item,
      bytes: Buffer.from("restore fixture"),
    },
  );
});
