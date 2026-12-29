import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { promisify } from "node:util";
import type { SeshCommand } from "@flock/domain";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqliteCommandJournal,
  sqliteSeshes,
} from "@flock/store";
import { DatabaseSync } from "node:sqlite";

const clock = () => new Date("2026-12-28T12:00:00Z");
const register = {
  projectId: "p1",
  idempotencyKey: "create",
  actor: "operator",
  correlationId: "fixture",
  type: "sesh.register",
  title: "Synthetic Sesh",
} as const satisfies SeshCommand;

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "flock-journal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name: string) => join(dir, name);
}

function projects(db: DatabaseSync) {
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('p1', '/synthetic/one'), ('p2', '/synthetic/two')",
  );
}

const counts = (db: DatabaseSync) =>
  db
    .prepare(
      `
  SELECT (SELECT count(*) FROM seshes) AS seshes,
         (SELECT count(*) FROM command_journal) AS commands,
         (SELECT count(*) FROM domain_events) AS events,
         (SELECT count(*) FROM event_outbox) AS outbox
`,
    )
    .get();

test("atomically commits a Sesh, journal, event and outbox and replays after restart", (t) => {
  const path = fixture(t)("store");
  let original;
  {
    using db = openStore(path);
    projects(db);
    const journal = sqliteCommandJournal(db, clock, randomUUID);
    original = journal.execute(register);
    assert.equal(original.replayed, false);
    assert.equal(original.event.type, "sesh.registered");
    assert.equal(original.event.schemaVersion, 1);
    assert.equal(original.event.createdAt, clock().toISOString());
    assert.equal(original.event.actor, register.actor);
    assert.equal(original.event.correlationId, register.correlationId);
    assert.equal(original.event.causationKey, register.idempotencyKey);
    assert.equal(
      sqliteSeshes(db).getSesh("p1", original.event.seshId)?.title,
      register.title,
    );
    assert.deepEqual(
      { ...counts(db) },
      { seshes: 1, commands: 1, events: 1, outbox: 1 },
    );
    assert.deepEqual(journal.pending("p1"), [original.event]);
    assert.equal(journal.getProjection("p1", original.event.seshId), undefined);
  }
  using reopened = openStore(path);
  const journal = sqliteCommandJournal(reopened, clock, randomUUID);
  const { title, ...metadata } = register;
  assert.deepEqual(journal.execute({ title, ...metadata }), {
    event: original.event,
    replayed: true,
  });
  assert.throws(() => journal.execute({ ...register, title: "Different" }), {
    code: "idempotency_conflict",
  });
  assert.deepEqual(journal.pending("p1"), [original.event]);
  assert.deepEqual(
    { ...counts(reopened) },
    { seshes: 1, commands: 1, events: 1, outbox: 1 },
  );
  assert.equal(
    journal.execute({ ...register, projectId: "p2" }).replayed,
    false,
  );
  assert.deepEqual(journal.eventsSince("p1"), [original.event]);
});

test("delivery is retried before acknowledgement and event reads remain cursor based", (t) => {
  const path = fixture(t)("store");
  let eventId: string;
  {
    using db = openStore(path);
    projects(db);
    const journal = sqliteCommandJournal(db, clock, randomUUID);
    const first = journal.execute(register).event;
    const next = journal.execute({
      ...register,
      idempotencyKey: "cancel",
      type: "sesh.cancel",
      seshId: first.seshId,
      expectedVersion: 1,
    }).event;
    eventId = next.id;
    assert.ok(first.sequence < next.sequence);
    assert.deepEqual(journal.eventsSince("p1", 0, 1), [first]);
    assert.deepEqual(journal.eventsSince("p1", first.sequence), [next]);
    assert.deepEqual(journal.pending("p1"), [first, next]);
    assert.throws(() => journal.acknowledge("p2", first.id), {
      code: "not_found",
    });
    assert.equal(journal.acknowledge("p1", first.id), true);
    assert.equal(journal.acknowledge("p1", first.id), false);
  }
  using reopened = openStore(path);
  const journal = sqliteCommandJournal(reopened, clock, randomUUID);
  assert.deepEqual(
    journal.pending("p1").map((item) => item.id),
    [eventId],
  );
  assert.equal(journal.acknowledge("p1", eventId), true);
  assert.deepEqual(journal.pending("p1"), []);
  assert.equal(journal.eventsSince("p1").length, 2);
  assert.throws(() => journal.eventsSince("p1", -1), { code: "invalid_input" });
  assert.throws(() => journal.pending("p1", 101), { code: "invalid_input" });
});

test("projection ignores duplicate and out-of-order events and rebuilds deterministically", () => {
  using db = openStore(":memory:");
  projects(db);
  const journal = sqliteCommandJournal(db, clock, randomUUID);
  const first = journal.execute(register).event;
  const cancel = journal.execute({
    ...register,
    idempotencyKey: "cancel",
    type: "sesh.cancel",
    seshId: first.seshId,
    expectedVersion: 1,
  }).event;
  const reopen = journal.execute({
    ...register,
    idempotencyKey: "reopen",
    type: "sesh.reopen",
    seshId: first.seshId,
    expectedVersion: 2,
  }).event;
  assert.throws(() => journal.project("p2", reopen.id), { code: "not_found" });
  assert.equal(journal.project("p1", reopen.id), true);
  assert.equal(journal.project("p1", reopen.id), false);
  assert.equal(journal.project("p1", cancel.id), false);
  assert.equal(journal.project("p1", first.id), false);
  const expected = journal.getProjection("p1", first.seshId);
  assert.deepEqual(expected, {
    projectId: "p1",
    seshId: first.seshId,
    seshVersion: 3,
    status: "draft",
    sequence: reopen.sequence,
    createdAt: reopen.createdAt,
  });
  db.exec("DELETE FROM sesh_status_projection");
  for (const item of journal.eventsSince("p1"))
    assert.equal(journal.project("p1", item.id), true);
  assert.deepEqual(journal.getProjection("p1", first.seshId), expected);
  assert.equal(journal.getProjection("p2", first.seshId), undefined);
  assert.throws(
    () =>
      journal.execute({
        ...register,
        idempotencyKey: "stale",
        type: "sesh.cancel",
        seshId: first.seshId,
        expectedVersion: 1,
      }),
    { code: "stale_revision" },
  );
  assert.deepEqual(
    { ...counts(db) },
    { seshes: 1, commands: 3, events: 3, outbox: 3 },
  );
});

const worker = `
  import { randomUUID } from "node:crypto";
  import { openStore, sqliteCommandJournal } from "@flock/store";
  const db = openStore(process.argv[1]);
  if (process.argv[3] === "crash") {
    db.function("crash_now", () => process.exit(77));
    db.exec("CREATE TEMP TRIGGER synthetic_crash AFTER INSERT ON event_outbox BEGIN SELECT crash_now(); END");
  }
  const result = sqliteCommandJournal(db, () => new Date(0), randomUUID).execute(JSON.parse(process.argv[2]));
  console.log(JSON.stringify(result));
  db.close();
`;

test("real process exit before commit leaves no partial state and the same key can retry", (t) => {
  const path = fixture(t)("crash.sqlite");
  {
    using db = openStore(path);
    projects(db);
  }
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      worker,
      path,
      JSON.stringify(register),
      "crash",
    ],
    { encoding: "utf8", env: { TZ: "UTC" }, timeout: 15_000 },
  );
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.status, 77, child.stderr);
  assert.equal(child.stdout, "");
  using db = openStore(path);
  assert.deepEqual(
    { ...counts(db) },
    { seshes: 0, commands: 0, events: 0, outbox: 0 },
  );
  const journal = sqliteCommandJournal(db, clock, randomUUID);
  const committed = journal.execute(register);
  assert.equal(committed.replayed, false);
  assert.deepEqual(journal.pending("p1"), [committed.event]);
});

test("competing processes with identical commands commit only one event", async (t) => {
  const path = fixture(t)("race.sqlite");
  {
    using db = openStore(path);
    projects(db);
  }
  const run = () =>
    promisify(execFile)(
      process.execPath,
      ["--input-type=module", "-e", worker, path, JSON.stringify(register)],
      { env: { TZ: "UTC" }, timeout: 15_000 },
    );
  const [left, right] = (await Promise.all([run(), run()])).map(({ stdout }) =>
    JSON.parse(stdout),
  );
  assert.equal(left.replayed !== right.replayed, true);
  assert.deepEqual(left.event, right.event);
  using db = openStore(path);
  assert.deepEqual(
    { ...counts(db) },
    { seshes: 1, commands: 1, events: 1, outbox: 1 },
  );
});

test("v5 upgrade and checksum restore preserve journal, outbox and projection", async (t) => {
  const path = fixture(t);
  {
    using prior = new DatabaseSync(path("prior"));
    for (const version of [4, 5]) {
      prior.exec(
        readFileSync(
          new URL(`./fixtures/store-v${version}.sql`, import.meta.url),
          "utf8",
        ),
      );
    }
    projects(prior);
  }
  using db = openStore(path("prior"));
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  const journal = sqliteCommandJournal(db, clock, randomUUID);
  const committed = journal.execute(register).event;
  journal.project("p1", committed.id);
  const receipt = await backupStore(db, path("snapshot"));
  await restoreStore(path("snapshot"), path("restored"), receipt.sha256);
  using restored = openStore(path("restored"));
  const recovered = sqliteCommandJournal(restored, clock, randomUUID);
  assert.deepEqual(recovered.execute(register), {
    event: committed,
    replayed: true,
  });
  assert.deepEqual(recovered.pending("p1"), [committed]);
  assert.deepEqual(
    recovered.getProjection("p1", committed.seshId),
    journal.getProjection("p1", committed.seshId),
  );
  assert.throws(
    () => restored.exec("UPDATE domain_events SET actor = 'changed'"),
    /immutable/,
  );
  assert.throws(
    () => restored.exec("DELETE FROM command_journal"),
    /immutable/,
  );
  assert.throws(
    () =>
      restored.exec(
        "INSERT OR REPLACE INTO domain_events SELECT * FROM domain_events",
      ),
    /immutable/,
  );
});
