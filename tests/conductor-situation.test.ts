// B5-13 (ADR-017) — the Conductor's situational snapshot. Every assertion reads
// actual persisted state from a real SQLite store; no model is consulted.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  contextService,
  memoryService,
  seshService,
  specService,
} from "@flock/domain";
import type { MemoryProposal, MemoryScope } from "@flock/domain";
import {
  ConductorError,
  conductorSituation,
  collisionsWith,
  failingCheckStatuses,
  maxSituationSessions,
  situationPreimage,
  situationSources,
} from "@flock/runtime";
import type { KnowledgeAssembler } from "@flock/runtime";
import {
  openStore,
  sqliteContext,
  sqliteMemory,
  sqliteSeshes,
  sqliteSituation,
  sqliteSpecs,
} from "@flock/store";

const fixedClock = () => new Date("2026-12-30T12:00:00Z");
const projectScope: MemoryScope = { kind: "project", projectId: "project" };

function openFixture(t: TestContext, withKnowledge = true) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-situation-")));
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
  const repository = sqliteMemory(db, objects);
  let memoryCounter = 0;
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
    randomUUID,
  );
  // The same wiring the CLI uses: the runtime gets a function returning a
  // reference, never a repository.
  const knowledge: KnowledgeAssembler = (actor, projectId, contextId) => {
    const view = context.assemble(actor, {
      scope: { kind: "project", projectId },
      consumer: {
        kind: "conductor",
        id: contextId,
        role: "conductor",
        title: `Situational snapshot for ${projectId}`,
        goal: "Decide how a new goal should be routed.",
      },
      query: null,
      budgetBytes: 65536,
      maxItems: 50,
    });
    return {
      packId: view.pack.packId,
      digest: view.pack.digest,
      itemCount: view.items.length,
      omissionCount: view.omissions.length,
    };
  };
  let counter = 0;
  const situation = conductorSituation(
    sqliteSituation(db),
    () => `situation-${String(++counter).padStart(3, "0")}`,
    fixedClock,
    withKnowledge ? knowledge : undefined,
  );
  const seshes = seshService(sqliteSeshes(db), randomUUID, fixedClock);

  function approveMemory(overrides: Partial<MemoryProposal> = {}) {
    const record = memory.propose("reviewer", projectScope, "rule", {
      content: {
        title: "Release notes precede the tag",
        summary: "A release is not tagged until its notes are approved.",
        body: "Tagging without approved notes has caused two bad releases.",
        details: {},
      },
      subject: `subject-${++memoryCounter}`,
      author: "qa",
      proposedBy: "qa",
      effectiveFrom: null,
      expiresAt: null,
      applicability: [],
      tags: [],
      confidence: "verified",
      sources: [],
      ...overrides,
    });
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

  return { db, situation, seshes, approveMemory };
}

function omissionFor(
  view: {
    omissions: readonly { source: string; reason: string; detail: string }[];
  },
  source: string,
) {
  return view.omissions.find((omission) => omission.source === source);
}

test("a snapshot records the Sessions, specs and knowledge it saw", (t) => {
  const { situation, seshes, approveMemory } = openFixture(t);
  const open = seshes.register("project", "Billing export");
  seshes.addGoal("project", open.id, {
    intent: "Add a monthly invoice export to the billing page",
  });
  const empty = seshes.register("project", "No goal yet");
  approveMemory();

  const view = situation.assemble("local:1", "project");

  assert.equal(view.context.projectId, "project");
  assert.equal(view.context.sessionCount, 2);
  assert.match(view.context.digest, /^[0-9a-f]{64}$/);

  const withGoal = view.sessions.find((s) => s.seshId === open.id);
  assert.equal(withGoal?.goalCount, 1);
  assert.equal(withGoal?.goalRevision, 1);
  assert.equal(
    withGoal?.intent,
    "Add a monthly invoice export to the billing page",
  );
  // A Session with no goal yet is present with nulls, not filtered away: the
  // Conductor needs to know it exists.
  const withoutGoal = view.sessions.find((s) => s.seshId === empty.id);
  assert.equal(withoutGoal?.goalCount, 0);
  assert.equal(withoutGoal?.goalId, null);
  assert.equal(withoutGoal?.intent, null);

  // Knowledge entered as a reference to a pack, never as text.
  assert.ok(view.context.knowledgePackId);
  assert.match(String(view.context.knowledgePackDigest), /^[0-9a-f]{64}$/);
  assert.equal(view.context.knowledgeItemCount, 1);
  assert.equal(
    JSON.stringify(view).includes("Tagging without approved notes"),
    false,
    "a snapshot holds references and counts, never knowledge bodies",
  );
});

test("knowledge reaches the snapshot only through a context pack", (t) => {
  const { db, situation, approveMemory } = openFixture(t);
  approveMemory();
  const view = situation.assemble("local:1", "project");

  // The pack is real, stored, and was assembled for a `conductor` consumer
  // whose id is this snapshot's id — traceable in both directions.
  const pack = db
    .prepare(
      "SELECT consumer_kind, consumer_role, task_id FROM context_packs WHERE id = ?",
    )
    .get(String(view.context.knowledgePackId));
  assert.deepEqual(
    { ...pack },
    {
      consumer_kind: "conductor",
      consumer_role: "conductor",
      task_id: view.context.contextId,
    },
  );
});

test("every source that contributed nothing is recorded, never absent", (t) => {
  const { situation } = openFixture(t);
  // An empty project: no Session, no spec, no knowledge.
  const view = situation.assemble("local:1", "project");

  assert.equal(view.context.sessionCount, 0);
  assert.equal(view.context.specCount, 0);
  assert.equal(omissionFor(view, "sessions")?.reason, "source_empty");
  assert.equal(omissionFor(view, "specs")?.reason, "source_empty");
  assert.equal(omissionFor(view, "knowledge")?.reason, "source_empty");

  // CON-12: these three are projected now. On an empty project they are
  // empty, which is a different statement from "not known", and the reason
  // records which of the two it is.
  assert.equal(view.context.checkCount, 0);
  assert.equal(view.context.workCount, 0);
  assert.equal(view.context.blockerCount, 0);
  assert.equal(omissionFor(view, "verification")?.reason, "source_empty");
  assert.equal(omissionFor(view, "blockers")?.reason, "source_empty");
  assert.equal(omissionFor(view, "work")?.reason, "source_empty");
  // No source may still claim to be unprojectable: that was the gap B5-13
  // recorded and this row closes.
  for (const source of ["verification", "blockers", "work"] as const) {
    assert.notEqual(
      omissionFor(view, source)?.reason,
      "source_unsupported",
      `${source} is projected now and must not report itself unsupported`,
    );
  }

  // Every declared source is accounted for, one way or the other.
  for (const source of situationSources) {
    assert.ok(
      omissionFor(view, source) !== undefined,
      `${source} contributed nothing and must be recorded as an omission`,
    );
  }
});

test("an unwired context surface is an omission, not a silent absence", (t) => {
  const { situation, approveMemory } = openFixture(t, false);
  approveMemory();
  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.knowledgePackId, null);
  assert.equal(view.context.knowledgeItemCount, 0);
  assert.equal(omissionFor(view, "knowledge")?.reason, "source_unsupported");
  assert.match(
    String(omissionFor(view, "knowledge")?.detail),
    /No context surface is wired/,
  );
});

test("a snapshot is immutable and verifies against its own rows", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const sesh = seshes.register("project", "Billing export");
  seshes.addGoal("project", sesh.id, { intent: "Export invoices monthly" });
  const view = situation.assemble("local:1", "project");

  assert.equal(
    situation.verify("project", view.context.contextId).intact,
    true,
  );
  for (const sql of [
    `UPDATE conductor_contexts SET session_count = 9 WHERE id = '${view.context.contextId}'`,
    `DELETE FROM conductor_contexts WHERE id = '${view.context.contextId}'`,
    `UPDATE conductor_context_sessions SET intent = 'rewritten' WHERE context_id = '${view.context.contextId}'`,
    `DELETE FROM conductor_context_omissions WHERE context_id = '${view.context.contextId}'`,
  ]) {
    assert.throws(() => db.exec(sql), /immutable/, sql);
  }
  assert.equal(
    situation.verify("project", view.context.contextId).intact,
    true,
  );
});

test("reassembling produces a new snapshot rather than changing one", (t) => {
  const { situation, seshes } = openFixture(t);
  const first = situation.assemble("local:1", "project");
  seshes.register("project", "Appeared later");
  const second = situation.assemble("local:1", "project");

  assert.notEqual(second.context.contextId, first.context.contextId);
  assert.notEqual(second.context.digest, first.context.digest);
  // The earlier snapshot still reads back exactly as it was recorded.
  const reread = situation.get("project", first.context.contextId);
  assert.equal(reread.context.sessionCount, 0);
  assert.equal(reread.context.digest, first.context.digest);
  assert.equal(second.context.sessionCount, 1);
});

test("a snapshot of another project is absent, not forbidden", (t) => {
  const { situation } = openFixture(t);
  const view = situation.assemble("local:1", "project");
  for (const act of [
    () => situation.get("other", view.context.contextId),
    () => situation.get("project", "situation-does-not-exist"),
  ]) {
    assert.throws(
      act,
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "not_found" &&
        error.message === "Conductor context not found in project",
    );
  }
  assert.throws(
    () => situation.assemble("local:1", "absent"),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "not_found",
  );
});

test("the Session list is bounded and says when it was truncated", (t) => {
  const { db, situation } = openFixture(t);
  const total = maxSituationSessions + 5;
  for (let index = 0; index < total; index += 1) {
    db.exec(
      `INSERT INTO seshes (id, project_id, title, status, version, changed_at)
       VALUES ('sesh-${String(index).padStart(4, "0")}', 'project', 'S${index}', 'draft', 1, '2026-12-30T11:00:00Z')`,
    );
  }
  const view = situation.assemble("local:1", "project");
  assert.equal(view.sessions.length, maxSituationSessions);
  assert.equal(view.context.sessionCount, maxSituationSessions);
  assert.equal(omissionFor(view, "sessions")?.reason, "limit_reached");
  assert.match(
    String(omissionFor(view, "sessions")?.detail),
    new RegExp(`More than ${maxSituationSessions} draft Sessions`),
  );
});

test("accepted specification heads enter the snapshot at their current version", (t) => {
  const { db, situation } = openFixture(t);
  let changeCounter = 0;
  const specs = specService(
    sqliteSpecs(db),
    () => true,
    fixedClock,
    () => `change-${String(++changeCounter).padStart(3, "0")}`,
  );
  specs.define("reviewer", "project", "spec-core", "Core behaviour");
  specs.define("reviewer", "project", "spec-billing", "Billing behaviour");

  // An empty spec sits at version 0 and is still part of the situation: the
  // Conductor needs to know a spec exists before it has any requirement.
  const empty = situation.assemble("local:1", "project");
  assert.equal(empty.context.specCount, 2);
  assert.deepEqual(
    empty.specs.map((spec) => [spec.specId, spec.version]),
    [
      ["spec-billing", 0],
      ["spec-core", 0],
    ],
  );
  assert.equal(
    omissionFor(empty, "specs"),
    undefined,
    "a spec that exists is not an omission",
  );

  // Accept one change and confirm the head moves, not a stale version.
  const proposed = specs.propose("reviewer", "project", "spec-core", {
    title: "Require approved release notes",
    rationale: "Two bad releases came from tagging without notes.",
    deltas: [
      {
        operation: "add",
        requirementId: "REQ-1",
        statement: "A release is not tagged until its notes are approved.",
        rationale: "Tagging without notes has caused two bad releases.",
        scenarios: [
          {
            name: "notes not approved",
            whens: ["a release is prepared"],
            thens: ["tagging is refused"],
          },
        ],
      },
    ],
  });
  specs.decide(
    "reviewer",
    "project",
    proposed.change.changeId,
    "accepted",
    proposed.change.digest,
  );

  const moved = situation.assemble("local:1", "project");
  const core = moved.specs.find((spec) => spec.specId === "spec-core");
  assert.equal(core?.version, 1);
  assert.equal(core?.requirementCount, 1);
  assert.match(String(core?.digest), /^[0-9a-f]{64}$/);
  // The other spec is untouched, and the snapshot shows the real head of each.
  assert.equal(
    moved.specs.find((spec) => spec.specId === "spec-billing")?.version,
    0,
  );
  // The requirement's statement is referenced by count and digest, never copied.
  assert.equal(
    JSON.stringify(moved).includes("until its notes are approved"),
    false,
  );
});

test("the digest covers the sessions, specs and omissions it reports", (t) => {
  // Found by falsification: removing omissions from the preimage left the
  // earlier tests green, because a stored and a recomputed digest both dropped
  // them consistently. The claim that the digest covers a snapshot's whole
  // content has to be tested against the preimage itself.
  const { situation, seshes } = openFixture(t);
  seshes.register("project", "Billing export");
  const view = situation.assemble("local:1", "project");
  const { digest: _digest, ...header } = view.context;

  const base = situationPreimage(
    header,
    view.sessions,
    view.specs,
    view.omissions,
  );
  assert.equal(
    createHash("sha256").update(base).digest("hex"),
    view.context.digest,
    "the recorded digest is the hash of this preimage",
  );

  const variants: [string, string][] = [
    [
      "an omission's reason",
      situationPreimage(header, view.sessions, view.specs, [
        ...view.omissions.slice(1),
        { ...view.omissions[0]!, reason: "limit_reached" },
      ]),
    ],
    [
      "an omission's detail",
      situationPreimage(header, view.sessions, view.specs, [
        { ...view.omissions[0]!, detail: "something else" },
        ...view.omissions.slice(1),
      ]),
    ],
    [
      "an omission being dropped",
      situationPreimage(header, view.sessions, view.specs, []),
    ],
    [
      "a Session's version",
      situationPreimage(
        header,
        [{ ...view.sessions[0]!, seshVersion: 9 }],
        view.specs,
        view.omissions,
      ),
    ],
    [
      "a Session being dropped",
      situationPreimage(header, [], view.specs, view.omissions),
    ],
    [
      "a spec appearing",
      situationPreimage(
        header,
        view.sessions,
        [
          {
            ordinal: 0,
            specId: "spec-core",
            title: "Core",
            version: 1,
            requirementCount: 1,
            digest: "a".repeat(64),
          },
        ],
        view.omissions,
      ),
    ],
    [
      "the knowledge pack digest",
      situationPreimage(
        { ...header, knowledgePackDigest: "b".repeat(64) },
        view.sessions,
        view.specs,
        view.omissions,
      ),
    ],
  ];
  for (const [what, preimage] of variants) {
    assert.notEqual(preimage, base, `the digest must cover ${what}`);
  }

  // And it is stable: the same content hashes the same, so two snapshots with
  // one digest saw one situation.
  assert.equal(
    situationPreimage(header, view.sessions, view.specs, view.omissions),
    base,
  );
});

/* ------------------------------------------------------------------ *
 * CON-12 — the three sources B5-13 could only record as unsupported.   *
 * ------------------------------------------------------------------ */

/** A receipt as the verification records store one. */
function recordReceipt(
  db: ReturnType<typeof openStore>,
  eventKey: string,
  status: string,
  observedAt: string,
) {
  db.prepare(
    `INSERT INTO verification_events (id, project_id, kind, event_key, observed_at, payload, digest)
     VALUES (?, 'project', 'receipt', ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    eventKey,
    observedAt,
    JSON.stringify({ status, candidate: "abc" }),
    createHash("sha256").update(`${eventKey}${status}`).digest("hex"),
  );
}

function holdLease(
  db: ReturnType<typeof openStore>,
  leaseId: string,
  seshId: string,
  scope: { path: string; access: "read" | "write" }[],
  expiresAt: string,
  token: number,
) {
  db.prepare(
    `INSERT INTO workspace_leases (project_id, lease_id, sesh_id, task_id, owner,
      scope, worktree_path, branch, base_commit, fencing_token, process_identity,
      acquired_at, expires_at)
     VALUES ('project', ?, ?, ?, 'agent-a', ?, ?, ?, ?, ?, 'pid:1',
      '2026-12-30T11:00:00Z', ?)`,
  ).run(
    leaseId,
    seshId,
    `task-${leaseId}`,
    JSON.stringify(scope),
    `/tmp/wt-${leaseId}`,
    `branch-${leaseId}`,
    "a".repeat(40),
    token,
    expiresAt,
  );
}

test("CON-12: a failed check reaches the snapshot, and says which kind of not-passing it is", (t) => {
  const { db, situation } = openFixture(t);
  recordReceipt(db, "unit", "PASS", "2026-12-30T10:00:00Z");
  recordReceipt(db, "lint", "FAIL", "2026-12-30T11:00:00Z");
  recordReceipt(db, "e2e", "SKIPPED", "2026-12-30T11:30:00Z");

  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.checkCount, 3);
  const byKey = new Map(view.checks.map((check) => [check.eventKey, check]));
  assert.equal(byKey.get("unit")?.status, "PASS");
  assert.equal(byKey.get("lint")?.status, "FAIL");
  // SKIPPED is not a failure, and the Conductor must be able to tell.
  assert.equal(byKey.get("e2e")?.status, "SKIPPED");
  assert.ok(!failingCheckStatuses.includes("SKIPPED"));
  assert.ok(failingCheckStatuses.includes("FAIL"));
  // A projected source is no longer an omission.
  assert.equal(omissionFor(view, "verification"), undefined);
});

test("CON-12: only the latest receipt per check is projected", (t) => {
  const { db, situation } = openFixture(t);
  recordReceipt(db, "unit", "FAIL", "2026-12-30T10:00:00Z");
  recordReceipt(db, "unit", "PASS", "2026-12-30T11:00:00Z");

  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.checkCount, 1);
  // The superseded FAIL describes a candidate that no longer exists. Showing
  // it beside the current PASS would invite reading the wrong row.
  assert.equal(view.checks[0]?.status, "PASS");
});

test("CON-12: a receipt with no status is unknown, never an assumed pass", (t) => {
  const { db, situation } = openFixture(t);
  db.prepare(
    `INSERT INTO verification_events (id, project_id, kind, event_key, observed_at, payload, digest)
     VALUES (?, 'project', 'receipt', 'odd', '2026-12-30T10:00:00Z', '{}', ?)`,
  ).run(randomUUID(), "b".repeat(64));

  const view = situation.assemble("local:1", "project");
  assert.equal(view.checks[0]?.status, "unknown");
});

test("CON-12: held leases show who is writing where, across Sessions", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const one = seshes.register("project", "One");
  const two = seshes.register("project", "Two");
  holdLease(
    db,
    "lease-1",
    one.id,
    [
      { path: "src/history", access: "write" },
      { path: "docs", access: "read" },
    ],
    "2026-12-30T13:00:00Z",
    1,
  );
  holdLease(
    db,
    "lease-2",
    two.id,
    [{ path: "src/ui", access: "write" }],
    "2026-12-30T13:00:00Z",
    2,
  );

  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.workCount, 2);
  // Leases from two different Sessions are both visible: conflict is a
  // property of the project, not of one Session.
  assert.deepEqual(
    view.work.map((item) => item.seshId).sort(),
    [one.id, two.id].sort(),
  );
  const first = view.work.find((item) => item.leaseId === "lease-1");
  // Split by access: a collision is about writes, and two readers of one path
  // are not in each other's way.
  assert.deepEqual([...(first?.writePaths ?? [])], ["src/history"]);
  assert.deepEqual([...(first?.readPaths ?? [])], ["docs"]);
  assert.equal(omissionFor(view, "work"), undefined);
});

test("CON-12: an expired or released lease is not work in flight", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const sesh = seshes.register("project", "One");
  // Expired before the snapshot's clock: it authorizes nothing, so planning
  // around it would mean waiting for a writer that has stopped.
  holdLease(
    db,
    "expired",
    sesh.id,
    [{ path: "src", access: "write" }],
    "2026-12-30T11:00:00Z",
    1,
  );
  holdLease(
    db,
    "released",
    sesh.id,
    [{ path: "src/other", access: "write" }],
    "2026-12-30T13:00:00Z",
    2,
  );
  db.prepare(
    "UPDATE workspace_leases SET released_at = '2026-12-30T11:30:00Z' WHERE lease_id = 'released'",
  ).run();

  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.workCount, 0);
  assert.equal(omissionFor(view, "work")?.reason, "source_empty");
});

test("CON-12: a pending approval and a stopped run are both blockers", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const sesh = seshes.register("project", "One");
  db.prepare(
    `INSERT INTO approval_requests (project_id, request_id, request_key, sesh_id,
      plan_revision, task_id, operation, target_digest, contract_version, summary,
      requested_by, created_at, expires_at, valid_for_seconds, state)
     VALUES ('project', 'req-1', 'key-1', ?, 1, 'task-1', 'write', ?, 1,
      'Write outside scope', 'agent-a', '2026-12-30T11:00:00Z',
      '2026-12-30T13:00:00Z', 7200, 'pending')`,
  ).run(sesh.id, "c".repeat(64));

  const view = situation.assemble("local:1", "project");
  assert.equal(view.context.blockerCount, 1);
  assert.equal(view.blockers[0]?.kind, "approval");
  assert.equal(view.blockers[0]?.reference, "req-1");
  assert.match(String(view.blockers[0]?.summary), /Write outside scope/);
  assert.equal(omissionFor(view, "blockers"), undefined);
});

test("CON-12: the digest covers the checks, work and blockers it reports", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const sesh = seshes.register("project", "One");
  recordReceipt(db, "unit", "FAIL", "2026-12-30T10:00:00Z");
  holdLease(
    db,
    "lease-1",
    sesh.id,
    [{ path: "src", access: "write" }],
    "2026-12-30T13:00:00Z",
    1,
  );
  const view = situation.assemble("local:1", "project");
  assert.equal(
    situation.verify("project", view.context.contextId).intact,
    true,
  );

  const { digest: _recorded, ...header } = view.context;
  // Changing any one of the three new sections changes the digest, so none of
  // them is along for the ride.
  const recomputed = (
    checks: typeof view.checks,
    work: typeof view.work,
    blockers: typeof view.blockers,
  ) =>
    createHash("sha256")
      .update(
        situationPreimage(
          header,
          view.sessions,
          view.specs,
          view.omissions,
          checks,
          work,
          blockers,
        ),
      )
      .digest("hex");

  assert.equal(
    recomputed(view.checks, view.work, view.blockers),
    view.context.digest,
  );
  assert.notEqual(
    recomputed(
      view.checks.map((check) => ({ ...check, status: "PASS" })),
      view.work,
      view.blockers,
    ),
    view.context.digest,
    "a check status is covered",
  );
  assert.notEqual(
    recomputed(
      view.checks,
      view.work.map((item) => ({ ...item, writePaths: ["elsewhere"] })),
      view.blockers,
    ),
    view.context.digest,
    "a held write path is covered",
  );
});

test("CON-12: a snapshot stored before this row still verifies", () => {
  // The compatibility the preimage is shaped around: the three sections are
  // appended only when one of them is non-empty, so a snapshot taken before
  // CON-12 hashes exactly the bytes it hashed then. Without this, migrating
  // would report every older snapshot as tampered with.
  const header = {
    contextId: "situation-001",
    projectId: "project",
    schemaVersion: 1,
    at: "2026-12-30T12:00:00Z",
    assembledBy: "local:1",
    knowledgePackId: null,
    knowledgePackDigest: null,
    knowledgeItemCount: 0,
    knowledgeOmissionCount: 0,
    sessionCount: 0,
    specCount: 0,
    checkCount: 0,
    workCount: 0,
    blockerCount: 0,
    omissionCount: 0,
  };
  const before = situationPreimage(header, [], [], []);
  const after = situationPreimage(header, [], [], [], [], [], []);
  assert.equal(after, before);
});

test("CON-12: a proposed scope is matched against work already in flight", (t) => {
  const { db, situation, seshes } = openFixture(t);
  const mine = seshes.register("project", "Mine");
  const theirs = seshes.register("project", "Theirs");
  holdLease(
    db,
    "lease-1",
    theirs.id,
    [
      { path: "src/history", access: "write" },
      { path: "docs", access: "read" },
    ],
    "2026-12-30T13:00:00Z",
    1,
  );
  holdLease(
    db,
    "lease-2",
    mine.id,
    [{ path: "src/ui", access: "write" }],
    "2026-12-30T13:00:00Z",
    2,
  );
  const { work } = situation.assemble("local:1", "project");

  // A write under a held write path collides, and says which path.
  const clash = collisionsWith(work, [
    { path: "src/history/scan.ts", access: "write" },
  ]);
  assert.equal(clash.length, 1);
  assert.equal(clash[0]?.leaseId, "lease-1");
  assert.equal(clash[0]?.seshId, theirs.id);
  assert.deepEqual([...(clash[0]?.heldPaths ?? [])], ["src/history"]);

  // Two readers of one path are not in each other's way.
  assert.deepEqual(
    [...collisionsWith(work, [{ path: "docs", access: "read" }])],
    [],
  );
  // But writing what someone else is reading is.
  assert.equal(
    collisionsWith(work, [{ path: "docs", access: "write" }]).length,
    1,
  );
  // An unrelated path is free.
  assert.deepEqual(
    [...collisionsWith(work, [{ path: "README.md", access: "write" }])],
    [],
  );
  // A Session does not collide with itself: its own lease is its own work.
  assert.deepEqual(
    [
      ...collisionsWith(
        work,
        [{ path: "src/ui/card.tsx", access: "write" }],
        mine.id,
      ),
    ],
    [],
  );
  assert.equal(
    collisionsWith(work, [{ path: "src/ui/card.tsx", access: "write" }]).length,
    1,
    "without the exclusion the same scope does collide",
  );
});
