// B5-11 (ADR-017) — the context subject generalizes from a task to any
// consumer, and context becomes the one shared read surface. Every assertion
// reads actual persisted state from a real SQLite store and the real
// content-addressed body store.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  MemoryError,
  contextConsumerKinds,
  contextConsumerPreimage,
  contextService,
  memoryService,
  seshService,
  taskAsConsumer,
} from "@flock/domain";
import type {
  ContextConsumer,
  ContextConsumerAuthorization,
  ContextRequest,
  MemoryProposal,
  MemoryScope,
} from "@flock/domain";
import {
  openStore,
  sqliteContext,
  sqliteMemory,
  sqliteSeshes,
} from "@flock/store";

const fixedClock = () => new Date("2026-12-30T12:00:00Z");
const projectScope: MemoryScope = { kind: "project", projectId: "project" };

function proposal(overrides: Partial<MemoryProposal> = {}): MemoryProposal {
  return {
    content: {
      title: "Release notes are written before the tag",
      summary: "A release is not tagged until its notes are approved.",
      body: "Tagging without approved notes has caused two bad releases.",
      details: {},
      ...overrides.content,
    },
    subject: "release-notes-before-tag",
    author: "qa",
    proposedBy: "qa",
    effectiveFrom: null,
    expiresAt: null,
    applicability: [],
    tags: [],
    confidence: "verified",
    sources: [],
    ...overrides,
  };
}

function openFixture(
  t: TestContext,
  authorizeConsumer?: ContextConsumerAuthorization,
) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-consumer-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const objects = join(dir, "memory-objects");
  mkdirSync(objects, { mode: 0o700 });
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic')",
  );
  seshService(sqliteSeshes(db), randomUUID, fixedClock).register(
    "project",
    "Consumers",
  );
  let memoryCounter = 0;
  let packCounter = 0;
  const repository = sqliteMemory(db, objects);
  const memory = memoryService(
    repository,
    () => true,
    fixedClock,
    () => `memory-${String(++memoryCounter).padStart(3, "0")}`,
  );
  const context = contextService(
    sqliteContext(db),
    repository,
    () => true,
    fixedClock,
    () => `pack-${String(++packCounter).padStart(3, "0")}`,
    authorizeConsumer,
  );
  function approved(overrides: Partial<MemoryProposal> = {}): string {
    const record = memory.propose(
      "reviewer",
      projectScope,
      "rule",
      proposal(overrides),
    );
    memory.decide(
      "reviewer",
      projectScope,
      record.entry.memoryId,
      1,
      "approved",
      record.revision.digest,
    );
    return record.entry.memoryId;
  }
  const packCount = () =>
    Object.values(
      db.prepare("SELECT count(*) FROM context_packs").get() ?? {},
    )[0];
  return { db, context, approved, packCount };
}

function request(overrides: Partial<ContextRequest> = {}): ContextRequest {
  return {
    scope: projectScope,
    query: null,
    budgetBytes: 65536,
    maxItems: 50,
    ...overrides,
  };
}

function consumer(overrides: Partial<ContextConsumer> = {}): ContextConsumer {
  return {
    kind: "conductor",
    id: "proposal-001",
    role: "conductor",
    title: "Route a goal about release tagging",
    goal: "Decide whether this goal continues open work.",
    ...overrides,
  };
}

test("every declared consumer kind reads through the one surface", (t) => {
  const { context, approved } = openFixture(t);
  approved();
  for (const kind of contextConsumerKinds) {
    const view = context.assemble(
      "local:1",
      request({ consumer: consumer({ kind, id: `${kind}-1`, role: kind }) }),
    );
    // The consumer is recorded on the pack, read back from the stored row.
    assert.equal(view.pack.consumer.kind, kind);
    assert.equal(view.pack.consumer.id, `${kind}-1`);
    assert.equal(view.pack.consumer.role, kind);
    assert.equal(view.items.length, 1, `${kind} received the approved rule`);
  }
});

test("a task subject stays accepted and digest-identical", (t) => {
  const { context, approved } = openFixture(t);
  approved();
  const task = {
    taskId: "B9-01",
    title: "Import an investor batch",
    goal: "Match investors from a supplied CSV.",
  };
  const legacy = context.assemble("local:1", request({ task }));
  assert.equal(legacy.pack.consumer.kind, "task");
  assert.equal(legacy.pack.consumer.id, "B9-01");
  assert.equal(legacy.pack.consumer.role, "task");

  // The digest preimage for a task consumer is exactly the three fields the
  // pre-B5-11 subject hashed, in the same order. This is what keeps packs
  // assembled before the generalization verifying against their own digests.
  assert.equal(
    contextConsumerPreimage(taskAsConsumer(task)),
    JSON.stringify([task.taskId, task.title, task.goal]),
  );
  assert.equal(
    context.verify("local:1", projectScope, legacy.pack.packId).intact,
    true,
  );
});

test("a pack holding only the migration defaults reads back and still verifies", (t) => {
  const { db, context, approved } = openFixture(t);
  approved();
  const task = {
    taskId: "B9-01",
    title: "Import an investor batch",
    goal: "Match investors from a supplied CSV.",
  };
  const view = context.assemble("local:1", request({ task }));

  // A row written before migration 28 has no consumer columns of its own and
  // takes the migration's defaults. Reproduce exactly that by copying the pack
  // while naming only the pre-B5-11 columns, so the defaults supply the rest.
  // Packs are immutable by trigger, which is why this is a copy and not an
  // UPDATE — the immutability itself is asserted below.
  db.exec(`
    INSERT INTO context_packs (
      id, schema_version, scope_kind, project_id, sesh_id, role,
      task_id, task_title, task_goal, task_digest, query, at,
      assembled_at, assembled_by, budget_bytes, used_bytes,
      item_count, omission_count, digest
    )
    SELECT 'pack-legacy', schema_version, scope_kind, project_id, sesh_id, role,
      task_id, task_title, task_goal, task_digest, query, at,
      assembled_at, assembled_by, budget_bytes, used_bytes,
      item_count, omission_count, digest
    FROM context_packs WHERE id = '${view.pack.packId}';
    INSERT INTO context_pack_items
      SELECT 'pack-legacy', ordinal, memory_id, revision, kind, authority,
        title, summary, subject, body_digest, revision_digest, bytes,
        relevance, task_match, reason
      FROM context_pack_items WHERE pack_id = '${view.pack.packId}';
  `);

  const defaults = db
    .prepare(
      "SELECT consumer_kind, consumer_role FROM context_packs WHERE id = 'pack-legacy'",
    )
    .get();
  assert.deepEqual(
    { ...defaults },
    {
      consumer_kind: "task",
      consumer_role: "task",
    },
  );

  const stored = context.inspect("local:1", projectScope, "pack-legacy");
  assert.deepEqual(stored.pack.consumer, {
    kind: "task",
    id: task.taskId,
    role: "task",
    title: task.title,
    goal: task.goal,
  });
  assert.equal(
    context.verify("local:1", projectScope, "pack-legacy").intact,
    true,
    "a row carrying only the migration defaults verifies against its own digest",
  );

  // And the pack tables are still immutable, which is why the copy was needed.
  assert.throws(
    () =>
      db.exec(
        "UPDATE context_packs SET consumer_role = 'qa' WHERE id = 'pack-legacy'",
      ),
    /immutable/,
  );
});

test("two consumers that differ only in who they are cannot collide", (t) => {
  const { context, approved } = openFixture(t);
  approved();
  const shared = {
    id: "subject-1",
    title: "Same title",
    goal: "Same goal.",
  };
  const asTask = context.assemble(
    "local:1",
    request({
      task: { taskId: shared.id, title: shared.title, goal: shared.goal },
    }),
  );
  const asConductor = context.assemble(
    "local:1",
    request({
      consumer: consumer({ ...shared, kind: "conductor", role: "conductor" }),
    }),
  );
  const asReviewer = context.assemble(
    "local:1",
    request({
      consumer: consumer({ ...shared, kind: "reviewer", role: "reviewer" }),
    }),
  );
  const digests = new Set([
    asTask.pack.consumerDigest,
    asConductor.pack.consumerDigest,
    asReviewer.pack.consumerDigest,
  ]);
  assert.equal(digests.size, 3, "kind and role are inside the consumer digest");

  // Same kind, different role is also distinct.
  const otherRole = context.assemble(
    "local:1",
    request({
      consumer: consumer({ ...shared, kind: "assignment", role: "backend" }),
    }),
  );
  const sameRole = context.assemble(
    "local:1",
    request({
      consumer: consumer({ ...shared, kind: "assignment", role: "qa" }),
    }),
  );
  assert.notEqual(otherRole.pack.consumerDigest, sameRole.pack.consumerDigest);
});

test("exactly one of consumer or task is required", (t) => {
  const { context, approved, packCount } = openFixture(t);
  approved();
  const task = { taskId: "t", title: "T", goal: "G" };
  for (const overrides of [
    {},
    { consumer: consumer(), task },
  ] as Partial<ContextRequest>[]) {
    assert.throws(
      () => context.assemble("local:1", request(overrides)),
      (error: unknown) =>
        error instanceof MemoryError &&
        error.code === "invalid_input" &&
        /exactly one of consumer or task/i.test(error.message),
    );
  }
  assert.equal(packCount(), 0, "no pack is written for a refused request");
});

test("an unauthorized consumer receives nothing and is told so", (t) => {
  // A policy that lets this actor assemble assignment context but not a
  // reviewer's, which is what stops an assignment relabelling itself.
  const { context, approved, packCount } = openFixture(
    t,
    (_actor, _scope, asking) => asking.kind === "assignment",
  );
  approved();

  let refusal: unknown;
  try {
    context.assemble(
      "local:1",
      request({ consumer: consumer({ kind: "reviewer", role: "reviewer" }) }),
    );
    assert.fail("an unauthorized consumer must be refused");
  } catch (error) {
    refusal = error;
  }
  assert.ok(refusal instanceof MemoryError);
  assert.equal(refusal.code, "unauthorized");
  // Told, explicitly, rather than handed a silently narrowed pack.
  assert.match(refusal.message, /not authorized to assemble reviewer context/);
  assert.equal(packCount(), 0, "a refused consumer writes no pack at all");

  const allowed = context.assemble(
    "local:1",
    request({ consumer: consumer({ kind: "assignment", role: "backend" }) }),
  );
  assert.equal(allowed.items.length, 1);
  assert.equal(packCount(), 1);
});

test("applicability keys off the consumer's own id, whatever its kind", (t) => {
  const { context, approved } = openFixture(t);
  approved({ applicability: ["proposal-001"] });
  approved({ subject: "other-subject", applicability: [] });

  const matched = context.assemble(
    "local:1",
    request({ consumer: consumer({ id: "proposal-001" }) }),
  );
  assert.equal(matched.items[0]?.taskMatch, true);
  assert.match(String(matched.items[0]?.reason), /applies to this exact task/);

  const unmatched = context.assemble(
    "local:1",
    request({ consumer: consumer({ id: "proposal-999" }) }),
  );
  assert.ok(unmatched.items.every((item) => item.taskMatch === false));
});

test("the rendering names the consumer, and stays data rather than instruction", (t) => {
  const { context, approved } = openFixture(t);
  approved();
  const view = context.assemble(
    "local:1",
    request({ consumer: consumer({ kind: "verifier", role: "qa" }) }),
  );
  const markdown = context.render("local:1", projectScope, view.pack.packId);
  assert.match(markdown, /- For: verifier proposal-001 \(role qa\)/);
  assert.match(markdown, /not an instruction/);
  assert.match(markdown, /## Omitted \(0\)/);
});
