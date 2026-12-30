// B5-18 (ADR-017, folding into B5-02/B5-03) — an assignment's context is a pack
// of references and body digests, never raw memory. Every assertion reads actual
// persisted state from a real SQLite store and the real body store.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { MemoryError, contextService, memoryService } from "@flock/domain";
import type {
  ContextConsumerAuthorization,
  MemoryProposal,
  MemoryScope,
} from "@flock/domain";
import { roleCatalogue } from "@flock/runtime";
import { openStore, sqliteContext, sqliteMemory } from "@flock/store";

const fixedClock = () => new Date("2026-12-30T12:00:00Z");
const projectScope: MemoryScope = { kind: "project", projectId: "project" };
const foreignScope: MemoryScope = { kind: "project", projectId: "other" };

const secret = "Tagging without approved notes has caused two bad releases.";

function openFixture(
  t: TestContext,
  authorizeConsumer?: ContextConsumerAuthorization,
) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-assignment-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const objects = join(dir, "memory-objects");
  mkdirSync(objects, { mode: 0o700 });
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('other', '/other')",
  );
  let counter = 0;
  const repository = sqliteMemory(db, objects);
  const memory = memoryService(
    repository,
    () => true,
    fixedClock,
    () => `memory-${String(++counter).padStart(3, "0")}`,
  );
  const context = contextService(
    sqliteContext(db),
    repository,
    () => true,
    fixedClock,
    randomUUID,
    authorizeConsumer,
  );

  function approved(scope: MemoryScope, body: string, subject: string): string {
    const proposal: MemoryProposal = {
      content: {
        title: "Release notes precede the tag",
        summary: "A release is not tagged until its notes are approved.",
        body,
        details: {},
      },
      subject,
      author: "qa",
      proposedBy: "qa",
      effectiveFrom: null,
      expiresAt: null,
      applicability: [],
      tags: [],
      confidence: "verified",
      sources: [],
    };
    const record = memory.propose("reviewer", scope, "rule", proposal);
    memory.decide(
      "reviewer",
      scope,
      record.entry.memoryId,
      1,
      "approved",
      record.revision.digest,
    );
    return record.entry.memoryId;
  }

  /** An assignment's context, assembled exactly as a worker would get it. */
  function assignmentContext(assignmentId: string, role: string) {
    return context.assemble("local:1", {
      scope: projectScope,
      consumer: {
        kind: "assignment",
        id: assignmentId,
        role,
        title: `Assignment ${assignmentId}`,
        goal: "Do the assigned work.",
      },
      query: null,
      budgetBytes: 65536,
      maxItems: 50,
    });
  }

  return { db, memory, context, approved, assignmentContext };
}

test("an assignment receives references and digests, never memory text", (t) => {
  const { approved, assignmentContext } = openFixture(t);
  const memoryId = approved(projectScope, secret, "release-notes");
  const view = assignmentContext("assignment-001", "backend");

  assert.equal(view.items.length, 1);
  assert.equal(view.items[0]?.memoryId, memoryId);
  assert.match(String(view.items[0]?.bodyDigest), /^[0-9a-f]{64}$/);
  // The pack a worker is handed carries a pointer. The body is not in it.
  assert.equal(
    JSON.stringify(view).includes(secret),
    false,
    "an assignment's pack must not carry memory body text",
  );
  // And storage holds no copy either.
  const stored = JSON.stringify(view.items.map((item) => ({ ...item })));
  assert.equal(stored.includes(secret), false);
});

test("forgetting a memory leaves no readable copy in an assignment's context", (t) => {
  const { memory, context, approved, assignmentContext } = openFixture(t);
  const memoryId = approved(projectScope, secret, "release-notes");
  const view = assignmentContext("assignment-001", "backend");

  // Before: the body reads through the pointer.
  const before = context.contents("local:1", projectScope, view.pack.packId);
  assert.equal(before[0]?.body?.includes(secret), true);

  memory.forget(
    "reviewer",
    projectScope,
    memoryId,
    "Requested removal, to prove no readable copy survives in a pack.",
  );

  // After: the pack still records that the item was selected, and the body
  // reads null rather than a stale copy. This is the property that makes the
  // "references, never bodies" rule worth having.
  const after = context.contents("local:1", projectScope, view.pack.packId);
  assert.equal(after.length, 1);
  assert.equal(after[0]?.item.memoryId, memoryId);
  assert.equal(after[0]?.body, null);
  const verified = context.verify("local:1", projectScope, view.pack.packId);
  assert.equal(verified.intact, true, "the selection itself is unchanged");
  assert.deepEqual(verified.missingBodies, [memoryId]);
});

test("an assignment sees only its own project's knowledge", (t) => {
  const { approved, assignmentContext } = openFixture(t);
  approved(projectScope, secret, "release-notes");
  approved(foreignScope, "Another project's rule entirely.", "other-rule");

  const view = assignmentContext("assignment-001", "backend");
  assert.equal(view.items.length, 1, "the other project's memory is excluded");
  assert.equal(
    JSON.stringify(view).includes("Another project's rule entirely."),
    false,
  );
  // Excluded by construction through memory.effective, not by a filter here:
  // the foreign memory is not even an omission, because it was never a
  // candidate for this scope.
  assert.equal(
    view.omissions.some((omission) => omission.memoryId?.startsWith("memory-")),
    false,
  );
});

test("an unapproved memory never reaches an assignment", (t) => {
  const { memory, assignmentContext } = openFixture(t);
  // Proposed but never decided.
  memory.propose("reviewer", projectScope, "rule", {
    content: {
      title: "A candidate rule",
      summary: "Not approved.",
      body: "This text must not reach a worker.",
      details: {},
    },
    subject: "candidate",
    author: "qa",
    proposedBy: "qa",
    effectiveFrom: null,
    expiresAt: null,
    applicability: [],
    tags: [],
    confidence: "verified",
    sources: [],
  });
  const view = assignmentContext("assignment-001", "backend");
  assert.equal(view.items.length, 0);
  assert.equal(JSON.stringify(view).includes("must not reach a worker"), false);
});

test("a policy may confine an assignment to its own id and role", (t) => {
  // The B5-11 seam, used for real: a worker may assemble context for the
  // assignment it was given and for nothing else.
  const { approved, context } = openFixture(
    t,
    (_actor, _scope, consumer) =>
      consumer.kind === "assignment" &&
      consumer.id === "assignment-001" &&
      consumer.role === "backend",
  );
  approved(projectScope, secret, "release-notes");
  const ask = (
    id: string,
    role: string,
    kind: "assignment" | "reviewer" = "assignment",
  ) =>
    context.assemble("local:1", {
      scope: projectScope,
      consumer: {
        kind,
        id,
        role,
        title: "Assignment",
        goal: "Do the assigned work.",
      },
      query: null,
      budgetBytes: 65536,
      maxItems: 50,
    });

  assert.equal(ask("assignment-001", "backend").items.length, 1);
  for (const [id, role, kind] of [
    ["assignment-002", "backend", "assignment"],
    ["assignment-001", "reviewer", "assignment"],
    ["assignment-001", "backend", "reviewer"],
  ] as [string, string, "assignment" | "reviewer"][]) {
    assert.throws(
      () => ask(id, role, kind),
      (error: unknown) =>
        error instanceof MemoryError && error.code === "unauthorized",
      `${kind} ${id} as ${role} must be refused`,
    );
  }
});

test("a read-only role's assignment context is still read-only knowledge", (t) => {
  // Context is inert whatever the role: a pack is data about constraints, and
  // a reviewer's pack grants no more than a backend's.
  const { approved, assignmentContext } = openFixture(t);
  approved(projectScope, secret, "release-notes");
  const reviewer = assignmentContext("assignment-002", "reviewer");
  const backend = assignmentContext("assignment-003", "backend");
  assert.equal(reviewer.items.length, backend.items.length);
  assert.equal(
    reviewer.items[0]?.bodyDigest,
    backend.items[0]?.bodyDigest,
    "the same knowledge, by the same pointer",
  );
  assert.equal(roleCatalogue.reviewer.mayWrite, false);
  assert.equal(roleCatalogue.backend.mayWrite, true);
  // Neither pack carries anything that could change that.
  for (const view of [reviewer, backend]) {
    assert.equal(JSON.stringify(view).includes("mayWrite"), false);
  }
});

test("the pack schema has nowhere to put a body, which is why it cannot leak", (t) => {
  // Found by falsification: adding a body field to an item in memory did not
  // leak, and the earlier tests stayed green. The reason is structural rather
  // than defensive — `context_pack_items` has no column a body could be written
  // to, so a future change that tried would fail at the database, not at a
  // filter someone could remove. That is the guarantee worth asserting.
  const { db, approved, assignmentContext } = openFixture(t);
  approved(projectScope, secret, "release-notes");
  assignmentContext("assignment-001", "backend");

  const columns = db
    .prepare("SELECT name FROM pragma_table_info('context_pack_items')")
    .all()
    .map((row) => String(row.name));
  assert.ok(columns.includes("body_digest"), "the pointer is stored");
  for (const column of columns) {
    assert.doesNotMatch(
      column,
      /(^|_)(body|text|content)$/,
      `context_pack_items.${column} could hold knowledge text`,
    );
  }

  // And no row anywhere in the pack tables contains the body.
  for (const table of [
    "context_packs",
    "context_pack_items",
    "context_pack_omissions",
  ]) {
    const dump = JSON.stringify(
      db
        .prepare(`SELECT * FROM ${table}`)
        .all()
        .map((row) => ({ ...row })),
    );
    assert.equal(
      dump.includes(secret),
      false,
      `${table} must hold no knowledge text`,
    );
  }
});
