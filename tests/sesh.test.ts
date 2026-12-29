import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";
import { seshService } from "@flock/domain";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqliteSeshes,
} from "@flock/store";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "flock-sesh-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return (name: string) => join(root, name);
}

function projects(db: DatabaseSync) {
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('p1', '/synthetic/p1'), ('p2', '/synthetic/p2')",
  );
}

function service(db: DatabaseSync, createId = randomUUID) {
  return seshService(
    sqliteSeshes(db),
    createId,
    () => new Date("2026-12-28T08:00:00Z"),
  );
}

test("registers, lists and reopens a Sesh with immutable goal content across restart", (t) => {
  const file = fixture(t)("local.sqlite");
  let seshId: string;
  let goalId: string;
  {
    using db = openStore(file);
    projects(db);
    const seshes = service(db);
    const sesh = seshes.register("p1", "Synthetic goal");
    seshId = sesh.id;
    assert.equal(sesh.version, 1);
    assert.equal(sesh.status, "draft");
    assert.deepEqual(seshes.list("p1"), [sesh]);
    const first = seshes.addGoal("p1", seshId, {
      intent: "Keep the baseline predictable",
      examples: ["A synthetic record"],
      exclusions: ["Production input"],
    });
    goalId = first.goalId;
    const second = seshes.reviseGoal("p1", seshId, goalId, 1, {
      intent: "Revise synthetic scope",
    });
    assert.deepEqual(seshes.listGoals("p1", seshId), [second]);
    assert.deepEqual(seshes.listRevisions("p1", seshId, goalId), [
      first,
      second,
    ]);
    assert.equal(seshes.cancel("p1", seshId, 3).status, "canceled");
    assert.throws(() => seshes.addGoal("p1", seshId, { intent: "Blocked" }), {
      code: "invalid_state",
    });
    assert.throws(
      () => seshes.reviseGoal("p1", seshId, goalId, 2, { intent: "Blocked" }),
      { code: "invalid_state" },
    );
  }
  using db = openStore(file);
  const seshes = service(db);
  assert.equal(seshes.get("p1", seshId).status, "canceled");
  assert.equal(seshes.reopen("p1", seshId, 4).version, 5);
  assert.throws(() => seshes.cancel("p1", seshId, 4), {
    code: "stale_revision",
  });
  assert.throws(() => seshes.reopen("p1", seshId, 5), {
    code: "invalid_state",
  });
  const history = seshes.listRevisions("p1", seshId, goalId);
  assert.deepEqual(
    history.map((r) => r.revision),
    [1, 2],
  );
  assert.deepEqual(history[0].examples, ["A synthetic record"]);
  assert.deepEqual(history[0].exclusions, ["Production input"]);
  assert.deepEqual(history[1].examples, []);
});

test("rejects cross-project, cross-Sesh, stale and invalid requests", (t) => {
  const file = fixture(t)("local.sqlite");
  using db = openStore(file);
  using other = openStore(file);
  projects(db);
  const seshes = service(db);
  const a = seshes.register("p1", "A");
  const b = seshes.register("p2", "B");
  const otherSesh = seshes.register("p1", "Sibling");
  const goal = seshes.addGoal("p1", a.id, { intent: "A goal" });
  assert.throws(() => seshes.register("missing", "Missing"), {
    code: "not_found",
  });
  assert.throws(() => seshes.get("p2", a.id), { code: "not_found" });
  assert.throws(() => seshes.addGoal("p2", a.id, { intent: "Wrong project" }), {
    code: "not_found",
  });
  assert.throws(
    () =>
      seshes.reviseGoal("p2", b.id, goal.goalId, 1, { intent: "Wrong goal" }),
    { code: "not_found" },
  );
  assert.throws(() => seshes.listRevisions("p1", otherSesh.id, goal.goalId), {
    code: "not_found",
  });
  assert.throws(() => seshes.cancel("p2", a.id, 2), { code: "not_found" });
  assert.throws(() => seshes.register("p1", " "), { code: "invalid_input" });
  assert.throws(() => seshes.addGoal("p1", a.id, { intent: " " }), {
    code: "invalid_input",
  });
  assert.throws(() => seshes.list("p1", "", 101), { code: "invalid_input" });

  const otherClient = service(other);
  seshes.reviseGoal("p1", a.id, goal.goalId, 1, { intent: "Winner" });
  assert.throws(
    () =>
      otherClient.reviseGoal("p1", a.id, goal.goalId, 1, { intent: "Stale" }),
    { code: "stale_revision" },
  );
  assert.equal(otherClient.listGoals("p1", a.id)[0].intent, "Winner");
  assert.equal(otherClient.get("p1", a.id).version, 3);
});

test("supports bounded ordered paging for Seshes, goals and history", () => {
  using db = openStore(":memory:");
  projects(db);
  let next = 0;
  const seshes = seshService(
    sqliteSeshes(db),
    () => String(++next),
    () => new Date(0),
  );
  const a = seshes.register("p1", "A");
  const b = seshes.register("p1", "B");
  seshes.register("p2", "Other project");
  assert.deepEqual(
    seshes.list("p1", "", 1).map((item) => item.id),
    [a.id],
  );
  assert.deepEqual(
    seshes.list("p1", a.id, 1).map((item) => item.id),
    [b.id],
  );
  const first = seshes.addGoal("p1", a.id, { intent: "First goal" });
  const second = seshes.addGoal("p1", a.id, { intent: "Second goal" });
  const revised = seshes.reviseGoal("p1", a.id, first.goalId, 1, {
    intent: "First revised",
  });
  assert.deepEqual(seshes.listGoals("p1", a.id, "", 1), [revised]);
  assert.deepEqual(seshes.listGoals("p1", a.id, first.goalId, 1), [second]);
  assert.deepEqual(seshes.listRevisions("p1", a.id, first.goalId, 1, 1), [
    revised,
  ]);
});

test("SQL rejects wrong ownership and edits to any stored goal revision", () => {
  using db = openStore(":memory:");
  projects(db);
  const seshes = service(db);
  const a = seshes.register("p1", "A");
  const b = seshes.register("p2", "B");
  const goal = seshes.addGoal("p1", a.id, { intent: "Original" });
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE goal_revisions SET intent = 'changed' WHERE goal_id = ?",
        )
        .run(goal.goalId),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM goal_revisions WHERE goal_id = ?")
        .run(goal.goalId),
    /immutable/,
  );
  const replace = db.prepare(
    "INSERT OR REPLACE INTO goal_revisions SELECT goal_id, sesh_id, revision, 'changed', examples, exclusions, created_at FROM goal_revisions WHERE goal_id = ?",
  );
  assert.throws(() => replace.run(goal.goalId), /immutable/);
  const wrongScope = db.prepare(
    "INSERT INTO goal_revisions VALUES (?, ?, 2, 'wrong', '[]', '[]', 'time')",
  );
  assert.throws(() => wrongScope.run(goal.goalId, b.id), /FOREIGN KEY/);
  assert.deepEqual(seshes.listRevisions("p1", a.id, goal.goalId), [goal]);
});

test("failed Sesh update rolls back the inserted goal and revision", () => {
  using db = openStore(":memory:");
  projects(db);
  const seshes = service(db);
  const item = seshes.register("p1", "Rollback");
  db.exec(
    "CREATE TEMP TRIGGER synthetic_fault BEFORE UPDATE ON seshes BEGIN SELECT RAISE(ABORT, 'fixture rejection'); END",
  );
  assert.throws(
    () => seshes.addGoal("p1", item.id, { intent: "Should roll back" }),
    /fixture rejection/,
  );
  assert.deepEqual(seshes.get("p1", item.id), item);
  assert.equal(db.prepare("SELECT count(*) AS n FROM goals").get()?.n, 0);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM goal_revisions").get()?.n,
    0,
  );
});

test("version three projects migrate and Sesh history survives backup restore", async (t) => {
  const path = fixture(t);
  const file = path("prior.sqlite");
  {
    using prior = new DatabaseSync(file);
    prior.exec(`
      PRAGMA application_id = 1179406147;
      PRAGMA user_version = 3;
      CREATE TABLE projects (
        id TEXT PRIMARY KEY NOT NULL, canonical_root TEXT NOT NULL,
        repository_identity TEXT, origin TEXT, dirty INTEGER CHECK (dirty IN (0, 1))
      ) STRICT;
      CREATE UNIQUE INDEX projects_canonical_root ON projects(canonical_root);
    `);
    projects(prior);
  }
  using db = openStore(file);
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  const seshes = service(db);
  const item = seshes.register("p1", "Already known project");
  const original = seshes.addGoal("p1", item.id, { intent: "First" });
  const revised = seshes.reviseGoal("p1", item.id, original.goalId, 1, {
    intent: "Second",
  });
  const snapshot = path("snapshot.sqlite");
  const receipt = await backupStore(db, snapshot);
  const restored = path("restored.sqlite");
  assert.deepEqual(
    await restoreStore(snapshot, restored, receipt.sha256),
    receipt,
  );
  using recovered = openStore(restored);
  assert.deepEqual(
    service(recovered).listRevisions("p1", item.id, original.goalId),
    [original, revised],
  );
});
