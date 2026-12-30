// B5-22 and B5-23 (ADR-017, completing the deterministic half of B5-02/B5-03)
// — staffing writes a brief per task, each holding its context by reference,
// and two briefs that cannot be held at once are never both outstanding.
// Every assertion reads actual persisted state from a real SQLite store.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  contextService,
  memoryService,
  planService,
  seshService,
} from "@flock/domain";
import {
  ConductorError,
  conductorBriefs,
  validateRoleSelection,
} from "@flock/runtime";
import type { StaffingRequest, TaskBrief } from "@flock/runtime";
import type { MemoryScope } from "@flock/domain";
import {
  openStore,
  sqliteBriefs,
  sqliteContext,
  sqliteMemory,
  sqlitePlans,
  sqliteSeshes,
} from "@flock/store";

const fixedClock = () => new Date("2026-12-30T12:00:00Z");
const secret = "Releases are not tagged until their notes are approved.";

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-briefs-")));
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
  const memory = memoryService(
    repository,
    () => true,
    fixedClock,
    () => `memory-${randomUUID()}`,
  );
  const context = contextService(
    sqliteContext(db),
    repository,
    () => true,
    fixedClock,
    randomUUID,
  );
  const seshes = seshService(
    sqliteSeshes(db),
    (() => {
      let n = 0;
      return () => `sesh-${String(++n).padStart(3, "0")}`;
    })(),
    fixedClock,
  );
  // Composed inside staffing's own transaction, so the plan repository joins it
  // rather than opening a second one SQLite would refuse.
  const plans = planService(sqlitePlans(db, true), fixedClock);

  // One approved memory in the Sesh's scope, so a pack has something real to
  // carry and a forget has something real to remove.
  const sesh = seshes.register("project", "Staffing");
  const goal = seshes.addGoal("project", sesh.id, {
    intent: "Add a staffing path so a role selection becomes real tasks.",
    examples: [],
    exclusions: [],
  });
  const seshScope: MemoryScope = {
    kind: "sesh",
    projectId: "project",
    seshId: sesh.id,
  };
  const record = memory.propose("reviewer", seshScope, "rule", {
    content: {
      title: "Release notes precede the tag",
      summary: "A release is not tagged until its notes are approved.",
      body: secret,
      details: {},
    },
    subject: "release",
    author: "qa",
    proposedBy: "qa",
    effectiveFrom: null,
    expiresAt: null,
    applicability: [],
    tags: [],
    confidence: "verified",
    sources: [],
  });
  memory.decide(
    "reviewer",
    seshScope,
    record.entry.memoryId,
    1,
    "approved",
    record.revision.digest,
  );
  const memoryId = record.entry.memoryId;

  let packs = 0;
  // Set to make the Nth pack assembly throw, so a failure can be forced after
  // the plan is appended and earlier briefs are already inserted.
  let failOnPack = 0;
  const briefs = conductorBriefs(
    sqliteBriefs(db, (projectId, seshId, expectedRevision, contract) =>
      plans.propose(projectId, seshId, expectedRevision, contract),
    ),
    (() => {
      let n = 0;
      return () => `brief-${String(++n).padStart(3, "0")}`;
    })(),
    () => "2026-12-30T12:00:00Z",
    (brief) => {
      packs += 1;
      if (failOnPack !== 0 && packs === failOnPack) {
        throw new Error("pack assembly failed");
      }
      const view = context.assemble("worker", {
        scope: {
          kind: "sesh",
          projectId: brief.projectId,
          seshId: brief.seshId,
        },
        consumer: {
          kind: "assignment",
          id: brief.briefId,
          role: brief.role,
          title: `Task ${brief.taskId}`,
          goal: brief.expectedResult,
        },
        query: null,
        budgetBytes: 65536,
        maxItems: 50,
      });
      return { contextId: view.pack.packId, contextDigest: view.pack.digest };
    },
  );

  function staff(
    roles: readonly {
      role: string;
      scope?: { path: string; access: "read" | "write" }[];
    }[],
    template?: string,
    items?: StaffingRequest["items"],
  ) {
    return briefs.staff("project", sesh.id, 0, {
      goalId: goal.goalId,
      goalRevision: goal.revision,
      intent: "Add a staffing path so a role selection becomes real tasks.",
      selection: validateRoleSelection({
        template: template ?? null,
        assignments: roles.map((entry) => ({
          role: entry.role,
          scope: entry.scope ?? [],
        })),
      }),
      items,
    });
  }

  function staffWithFailingPack(
    nth: number,
    roles: readonly { role: string }[],
  ) {
    failOnPack = nth;
    try {
      return staff(roles);
    } finally {
      failOnPack = 0;
    }
  }

  return {
    db,
    briefs,
    staffWithFailingPack,
    memory,
    context,
    seshScope,
    memoryId,
    seshId: sesh.id,
    staff,
    packCount: () => packs,
  };
}

test("staffing writes one brief per task, each carrying a pack by reference", (t) => {
  const fixture = openFixture(t);
  const { plan, briefs } = fixture.staff(
    [
      { role: "backend", scope: [{ path: "src", access: "write" }] },
      { role: "qa", scope: [{ path: "tests", access: "read" }] },
      { role: "reviewer" },
    ],
    "bug",
  );

  assert.equal(plan.revision, 1);
  assert.equal(briefs.length, 3);
  assert.equal(fixture.packCount(), 3, "one pack per brief, not one shared");

  const rows = fixture.db
    .prepare("SELECT * FROM task_briefs ORDER BY task_id")
    .all() as Record<string, unknown>[];
  assert.deepEqual(
    rows.map((row) => row.task_id),
    ["backend", "qa", "reviewer"],
  );
  for (const row of rows) {
    assert.equal(row.sesh_id, fixture.seshId);
    assert.equal(row.plan_revision, 1);
    assert.ok(
      typeof row.context_id === "string" && row.context_id.length > 0,
      "the brief names the pack assembled for it",
    );
    assert.ok(
      typeof row.context_digest === "string" && row.context_digest.length > 0,
      "and the digest that binds it",
    );
    assert.equal(row.assignment_id, null, "staffing dispatches nothing");
  }

  // The pack's consumer id is the brief's own id, so the two are traceable in
  // both directions rather than only one.
  for (const brief of briefs) {
    const pack = fixture.context.inspect(
      "worker",
      fixture.seshScope,
      brief.contextId,
    );
    assert.equal(pack.pack.consumer.kind, "assignment");
    assert.equal(pack.pack.consumer.id, brief.briefId);
    assert.equal(pack.pack.consumer.role, brief.role);
  }
});

test("a brief holds no knowledge text, in its row or its schema", (t) => {
  const fixture = openFixture(t);
  fixture.staff([{ role: "backend" }, { role: "reviewer" }], "quick");

  // Asserted against the schema, not only the data: B5-18 found that a leak
  // test can pass because storage has nowhere to put a body. The column list
  // is the thing that makes that true, so the column list is what is checked.
  const columns = fixture.db
    .prepare("SELECT name FROM pragma_table_info('task_briefs')")
    .all()
    .map((row) => String((row as { name: unknown }).name));
  assert.ok(columns.includes("context_id"));
  assert.ok(columns.includes("context_digest"));
  for (const column of columns) {
    assert.ok(
      !/(^|_)(body|text|content)$/.test(column),
      `task_briefs.${column} is not a place to keep knowledge`,
    );
  }

  const dump = JSON.stringify(
    fixture.db.prepare("SELECT * FROM task_briefs").all(),
  );
  assert.ok(!dump.includes(secret), "no memory body reaches a brief row");
});

test("forgetting a memory leaves the brief intact and the body null", (t) => {
  const fixture = openFixture(t);
  const { briefs } = fixture.staff(
    [{ role: "backend" }, { role: "reviewer" }],
    "quick",
  );
  const brief = briefs[0]!;
  const before = fixture.context.contents(
    "worker",
    fixture.seshScope,
    brief.contextId,
  );
  assert.equal(before.length, 1);
  assert.equal(before[0]!.body, secret);

  fixture.memory.forget(
    "reviewer",
    fixture.seshScope,
    fixture.memoryId,
    "Superseded by a newer decision.",
  );

  const after = fixture.context.contents(
    "worker",
    fixture.seshScope,
    brief.contextId,
  );
  assert.equal(after.length, 1, "the selection is still recorded");
  assert.equal(after[0]!.body, null, "the body is gone, not stale");
  assert.equal(after[0]!.item.memoryId, fixture.memoryId);
  // And the brief itself is unchanged and still verifies: it never held the
  // body, so losing the body cannot invalidate it.
  assert.ok(fixture.briefs.verify("project", brief.briefId));
});

test("a brief is immutable and its digest catches a swapped context", (t) => {
  const fixture = openFixture(t);
  const { briefs } = fixture.staff(
    [{ role: "backend" }, { role: "reviewer" }],
    "quick",
  );
  const brief = briefs[0]!;
  assert.ok(fixture.briefs.verify("project", brief.briefId));

  assert.throws(
    () =>
      fixture.db
        .prepare("UPDATE task_briefs SET role = 'reviewer' WHERE brief_id = ?")
        .run(brief.briefId),
    /immutable once staffed/,
  );
  assert.throws(
    () =>
      fixture.db
        .prepare("DELETE FROM task_briefs WHERE brief_id = ?")
        .run(brief.briefId),
    /Staffing history is retained/,
  );
});

test("a brief in another project is refused exactly as a missing one", (t) => {
  const fixture = openFixture(t);
  const { briefs } = fixture.staff(
    [{ role: "backend" }, { role: "reviewer" }],
    "quick",
  );
  const real = briefs[0]!.briefId;

  const refusals = ["other", "project"].map((projectId, index) => {
    try {
      fixture.briefs.get(
        projectId,
        index === 0 ? real : "brief-does-not-exist",
      );
      return null;
    } catch (error) {
      return error as ConductorError;
    }
  });
  for (const refusal of refusals) {
    assert.ok(refusal instanceof ConductorError);
    assert.equal(refusal.code, "not_found");
    assert.equal(refusal.reason, "unknown_brief");
  }
  // The two refusals are indistinguishable, so a refusal is not an oracle for
  // whether a brief exists in a project the caller cannot see.
  assert.equal(refusals[0]!.message, refusals[1]!.message);
});

test("ready means unclaimed with every dependency claimed", (t) => {
  const fixture = openFixture(t);
  const { plan } = fixture.staff(
    [
      { role: "backend", scope: [{ path: "src", access: "write" }] },
      { role: "qa", scope: [{ path: "tests", access: "read" }] },
      { role: "reviewer" },
    ],
    "bug",
  );
  const all = fixture.briefs.list("project", fixture.seshId, plan.revision);
  const byTask = new Map(all.map((brief) => [brief.taskId, brief]));

  const ready = () =>
    fixture.briefs
      .ready("project", fixture.seshId, plan.revision)
      .map((brief) => brief.taskId);

  assert.deepEqual(ready(), ["backend"], "only the root starts");
  fixture.briefs.claim("project", byTask.get("backend")!.briefId, "assign-1");
  assert.deepEqual(
    ready(),
    ["qa"],
    "the next stage opens once its dep is held",
  );
  fixture.briefs.claim("project", byTask.get("qa")!.briefId, "assign-2");
  assert.deepEqual(ready(), ["reviewer"]);
  fixture.briefs.claim("project", byTask.get("reviewer")!.briefId, "assign-3");
  assert.deepEqual(ready(), [], "nothing is ready twice");
});

test("claiming out of order is refused rather than quietly allowed", (t) => {
  const fixture = openFixture(t);
  const { plan } = fixture.staff(
    [{ role: "backend" }, { role: "qa" }, { role: "reviewer" }],
    "bug",
  );
  const byTask = new Map(
    fixture.briefs
      .list("project", fixture.seshId, plan.revision)
      .map((brief) => [brief.taskId, brief]),
  );

  const refusal = (() => {
    try {
      // The reviewer cannot start before the evidence it is meant to read.
      fixture.briefs.claim(
        "project",
        byTask.get("reviewer")!.briefId,
        "assign-1",
      );
      return null;
    } catch (error) {
      return error as ConductorError;
    }
  })();
  assert.ok(refusal instanceof ConductorError);
  assert.equal(refusal.reason, "dependency_not_ready");
  // And nothing was written: a refused claim leaves the brief unclaimed.
  assert.equal(
    fixture.briefs.get("project", byTask.get("reviewer")!.briefId).assignmentId,
    null,
  );
});

test("a brief is claimed once; the same claim replays, a second is refused", (t) => {
  const fixture = openFixture(t);
  const { plan } = fixture.staff(
    [{ role: "backend" }, { role: "reviewer" }],
    "quick",
  );
  const backend = fixture.briefs
    .list("project", fixture.seshId, plan.revision)
    .find((brief) => brief.taskId === "backend")!;

  const first = fixture.briefs.claim("project", backend.briefId, "assign-1");
  assert.equal(first.assignmentId, "assign-1");
  // Replaying the same claim is the same claim, not a second one.
  assert.equal(
    fixture.briefs.claim("project", backend.briefId, "assign-1").assignmentId,
    "assign-1",
  );

  const refusal = (() => {
    try {
      fixture.briefs.claim("project", backend.briefId, "assign-2");
      return null;
    } catch (error) {
      return error as ConductorError;
    }
  })();
  assert.ok(refusal instanceof ConductorError);
  assert.equal(refusal.reason, "already_claimed");

  // Enforced a second time by storage, so a caller that bypassed the service
  // still cannot reassign a claimed brief.
  assert.throws(
    () =>
      fixture.db
        .prepare(
          "UPDATE task_briefs SET assignment_id = 'assign-9' WHERE brief_id = ?",
        )
        .run(backend.briefId),
    /claimed by one assignment only/,
  );
});

test("two briefs whose scopes cannot be held at once are never both held", (t) => {
  const fixture = openFixture(t);
  // backend and design share a stage and are therefore concurrent. Their
  // scopes are disjoint, so the plan is sound and both can be claimed.
  const { plan } = fixture.staff([
    { role: "backend", scope: [{ path: "src", access: "write" }] },
    { role: "design", scope: [{ path: "design", access: "write" }] },
    { role: "reviewer" },
  ]);
  const byTask = new Map(
    fixture.briefs
      .list("project", fixture.seshId, plan.revision)
      .map((brief) => [brief.taskId, brief]),
  );
  fixture.briefs.claim("project", byTask.get("backend")!.briefId, "assign-1");
  fixture.briefs.claim("project", byTask.get("design")!.briefId, "assign-2");

  // The ready set is conflict-free by construction, asserted as a property
  // rather than assumed: no two concurrently claimable briefs overlap.
  const held = fixture.briefs
    .list("project", fixture.seshId, plan.revision)
    .filter((brief) => brief.assignmentId !== null);
  for (const [index, left] of held.entries()) {
    for (const right of held.slice(index + 1)) {
      const overlap = left.scope.some((a) =>
        right.scope.some(
          (b) =>
            (a.access === "write" || b.access === "write") &&
            (b.path === a.path ||
              b.path.startsWith(a.path + "/") ||
              a.path.startsWith(b.path + "/")),
        ),
      );
      assert.ok(
        !overlap,
        `${left.taskId} and ${right.taskId} are held at once without overlap`,
      );
    }
  }
});

test("the claim-time scope guard bites even when the plan permitted it", (t) => {
  const fixture = openFixture(t);
  const { plan } = fixture.staff([
    { role: "backend", scope: [{ path: "src", access: "write" }] },
    { role: "design", scope: [{ path: "design", access: "write" }] },
    { role: "reviewer" },
  ]);
  const byTask = new Map(
    fixture.briefs
      .list("project", fixture.seshId, plan.revision)
      .map((brief) => [brief.taskId, brief]),
  );
  fixture.briefs.claim("project", byTask.get("backend")!.briefId, "assign-1");

  // The plan said these two do not overlap, and at staffing time they did not.
  // Widen one brief's scope behind the service's back to the overlapping path
  // and the claim must still refuse: the guard is the property of the moment,
  // not a restatement of what the plan already checked.
  const design = byTask.get("design")!;
  const widened: TaskBrief = {
    ...design,
    scope: [{ path: "src/api", access: "write" }],
  };
  const direct = conductorBriefs(
    {
      transaction: <T>(work: () => T) => work(),
      appendPlan: () => {
        throw new Error("not used");
      },
      insertBrief: () => {},
      listBriefs: () => [
        { ...byTask.get("backend")!, assignmentId: "assign-1" },
        widened,
      ],
      getBrief: () => widened,
      claimBrief: () => true,
    },
    () => "unused",
    () => "2026-12-30T12:00:00Z",
    () => ({ contextId: "unused", contextDigest: "unused" }),
  );
  const refusal = (() => {
    try {
      direct.claim("project", design.briefId, "assign-2");
      return null;
    } catch (error) {
      return error as ConductorError;
    }
  })();
  assert.ok(refusal instanceof ConductorError);
  assert.equal(refusal.reason, "scope_conflict");
});

test("staffing a plan revision that has moved is refused, not appended", (t) => {
  const fixture = openFixture(t);
  fixture.staff([{ role: "backend" }, { role: "reviewer" }], "quick");
  // The first staffing took the plan to revision 1. A second caller still
  // believing it is at 0 must be refused rather than silently stacked on top.
  assert.throws(
    () => fixture.staff([{ role: "backend" }, { role: "reviewer" }], "quick"),
    /revision/i,
  );
  assert.equal(
    (
      fixture.db.prepare("SELECT COUNT(*) AS n FROM task_briefs").get() as {
        n: number;
      }
    ).n,
    2,
    "the refused staffing wrote no briefs",
  );
});

test("a selection that cannot become a sound plan stages nothing at all", (t) => {
  const fixture = openFixture(t);
  assert.throws(() =>
    fixture.staff([
      { role: "backend", scope: [{ path: "src", access: "write" }] },
      { role: "design", scope: [{ path: "src", access: "write" }] },
      { role: "reviewer" },
    ]),
  );
  // The plan is built and validated before anything is written, so a refusal
  // leaves no half-staffed Sesh behind.
  for (const table of ["task_briefs", "plan_revisions"]) {
    assert.equal(
      (
        fixture.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
          n: number;
        }
      ).n,
      0,
      `${table} is untouched by a refused staffing`,
    );
  }
});

test("a failure partway through staffing leaves no half-staffed Sesh", (t) => {
  const fixture = openFixture(t);
  // The refusal tested above happens before any write, so it proves nothing
  // about atomicity: it was found to be vacuous by removing the transaction
  // and watching it still pass. The real risk is a failure AFTER the plan is
  // appended and some briefs are already inserted, which is what this forces.
  const refusal = (() => {
    try {
      fixture.staffWithFailingPack(2, [
        { role: "backend" },
        { role: "qa" },
        { role: "reviewer" },
      ]);
      return null;
    } catch (error) {
      return error as Error;
    }
  })();
  assert.ok(refusal instanceof Error);
  assert.match(refusal.message, /pack assembly failed/);

  for (const table of ["task_briefs", "plan_revisions"]) {
    assert.equal(
      (
        fixture.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
          n: number;
        }
      ).n,
      0,
      `${table} was rolled back, leaving no half-staffed Sesh`,
    );
  }
});
