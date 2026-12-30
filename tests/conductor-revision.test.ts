// B5-04 — a goal revised during a run. Affected tasks go stale transitively,
// the plan is replanned, and an approval given for the old wording authorizes
// nothing afterwards. Persistence is checked against a real SQLite store.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { seshService } from "@flock/domain";
import {
  ConductorError,
  assessInvalidation,
  authorizes,
  conductorRevisions,
} from "@flock/runtime";
import type { RevisedTask } from "@flock/runtime";
import { openStore, sqliteRevisions, sqliteSeshes } from "@flock/store";

/** A plan shaped like the staffing graph: writer, verifier, reviewer. */
function tasks(
  overrides: Readonly<Record<string, Partial<RevisedTask>>> = {},
): RevisedTask[] {
  const base: RevisedTask[] = [
    {
      taskId: "backend",
      goalId: "goal-1",
      goalRevision: 1,
      dependsOn: [],
      inFlight: false,
      merged: false,
      approvedGoalRevision: null,
    },
    {
      taskId: "qa",
      goalId: "goal-1",
      goalRevision: 1,
      dependsOn: ["backend"],
      inFlight: false,
      merged: false,
      approvedGoalRevision: null,
    },
    {
      taskId: "reviewer",
      goalId: "goal-1",
      goalRevision: 1,
      dependsOn: ["qa"],
      inFlight: false,
      merged: false,
      approvedGoalRevision: null,
    },
  ];
  return base.map((task) => ({ ...task, ...overrides[task.taskId] }));
}

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-revision-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic')",
  );
  const clock = () => new Date("2026-12-30T12:00:00Z");
  const seshes = seshService(
    sqliteSeshes(db),
    (() => {
      let n = 0;
      return () => `sesh-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );
  const sesh = seshes.register("project", "Revision");
  const revisions = conductorRevisions(
    sqliteRevisions(db),
    (() => {
      let n = 0;
      return () => `inv-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );
  return { db, seshes, sesh, revisions };
}

test("staleness is transitive: a stale input makes a stale review", () => {
  // Only the writer is behind. Everything downstream of it is affected anyway,
  // because a review of a stale implementation is a stale review.
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks({
      qa: { goalRevision: 2 },
      reviewer: { goalRevision: 2 },
    }),
  });

  assert.deepEqual(result.staleTasks, ["backend"]);
  assert.deepEqual(result.affectedTasks, ["backend", "qa", "reviewer"]);
  assert.equal(result.needsReplan, true);
});

test("revising one goal does not invalidate work on another", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: [
      ...tasks(),
      {
        taskId: "docs",
        goalId: "goal-2",
        goalRevision: 1,
        dependsOn: [],
        inFlight: false,
        merged: false,
        approvedGoalRevision: null,
      },
    ],
  });

  // Widening the blast radius to the whole plan would make every revision look
  // catastrophic, and teach everyone to ignore the report.
  assert.ok(!result.affectedTasks.includes("docs"));
  assert.deepEqual(result.affectedTasks, ["backend", "qa", "reviewer"]);
});

test("a plan untouched by the revision needs no replan", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 2,
    // Already replanned: every task is on the new wording.
    tasks: tasks({
      backend: { goalRevision: 2 },
      qa: { goalRevision: 2 },
      reviewer: { goalRevision: 2 },
    }),
  });
  assert.deepEqual(result.affectedTasks, []);
  assert.equal(result.needsReplan, false);
  assert.deepEqual(result.voidedApprovals, []);
});

test("work in flight is named, never cancelled by the assessment", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks({ backend: { inFlight: true } }),
  });

  // The revision landed mid-run. That is reported, and a person decides what
  // to do about a claim that is already executing.
  assert.deepEqual(result.inFlightTasks, ["backend"]);
  assert.deepEqual(result.affectedTasks, ["backend", "qa", "reviewer"]);
  // The assessment has no notion of cancelling, stopping or dispatching.
  assert.ok(!("cancelled" in result));
});

test("work that already landed is surfaced rather than quietly unlanded", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks({ backend: { merged: true } }),
  });
  assert.deepEqual(result.mergedTasks, ["backend"]);
  // It is still affected: already in the tree, and built on words that changed.
  assert.ok(result.affectedTasks.includes("backend"));
  assert.equal(result.needsReplan, true);
});

test("an approval given for the old wording is voided", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks({
      backend: { approvedGoalRevision: 1 },
      qa: { approvedGoalRevision: 1 },
      // Approved against the new wording already: still current.
      reviewer: { approvedGoalRevision: 2, goalRevision: 2 },
    }),
  });
  assert.deepEqual(result.voidedApprovals, ["backend", "qa"]);
  // The reviewer is still affected (its input is stale) but its approval is
  // not voided, because it was given against the current wording. Affected and
  // unapproved are different facts and are reported separately.
  assert.ok(result.affectedTasks.includes("reviewer"));
});

test("an old approval authorizes nothing, and an absent one never did", () => {
  assert.equal(authorizes({ goalRevision: 2 }, 2), true);
  assert.equal(authorizes({ goalRevision: 3 }, 2), true);
  // The bypass this exists to close: a real approval, for different words.
  assert.equal(authorizes({ goalRevision: 1 }, 2), false);
  // The default when nobody approved anything is refusal, not permission.
  assert.equal(authorizes({ goalRevision: null }, 2), false);
  assert.equal(authorizes({ goalRevision: 1 }, 0), false);
});

test("the guard refuses a superseded approval rather than returning a boolean", (t) => {
  const { revisions } = openFixture(t);
  // A boolean is easy to forget to check, and what is being checked is whether
  // a person agreed to this work.
  assert.throws(
    () => revisions.requireCurrentApproval("backend", { goalRevision: 1 }, 2),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "stale_revision" &&
      error.reason === "approval_superseded",
  );
  assert.throws(
    () =>
      revisions.requireCurrentApproval("backend", { goalRevision: null }, 1),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "approval_superseded",
  );
  // A current approval passes quietly.
  revisions.requireCurrentApproval("backend", { goalRevision: 2 }, 2);
});

test("a revision during a real run is assessed once and persisted", (t) => {
  const { db, seshes, sesh, revisions } = openFixture(t);
  const goal = seshes.addGoal("project", sesh.id, {
    intent: "Dedup investors by name.",
    examples: [],
    exclusions: [],
  });
  // The goal actually moves, through the Session service that owns it.
  const revised = seshes.reviseGoal("project", sesh.id, goal.goalId, 1, {
    intent: "Dedup investors by name, case-insensitively.",
    examples: [],
    exclusions: [],
  });
  assert.equal(revised.revision, 2);

  const record = revisions.assess({
    projectId: "project",
    seshId: sesh.id,
    goalId: goal.goalId,
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks({ backend: { inFlight: true, approvedGoalRevision: 1 } }).map(
      (task) => ({ ...task, goalId: goal.goalId }),
    ),
  });

  assert.equal(record.needsReplan, true);
  assert.deepEqual(record.inFlightTasks, ["backend"]);
  assert.deepEqual(record.voidedApprovals, ["backend"]);
  assert.ok(revisions.verify(record));

  // Read from the database rather than the return value.
  const row = db
    .prepare(
      "SELECT needs_replan, affected_tasks, voided_approvals FROM goal_invalidations WHERE invalidation_id = ?",
    )
    .get(record.invalidationId) as Record<string, unknown>;
  assert.equal(row.needs_replan, 1);
  assert.deepEqual(JSON.parse(String(row.affected_tasks)), [
    "backend",
    "qa",
    "reviewer",
  ]);
  assert.deepEqual(JSON.parse(String(row.voided_approvals)), ["backend"]);
});

test("one answer per revision step: a replay repeats, a contradiction is refused", (t) => {
  const { db, revisions, sesh } = openFixture(t);
  const input = {
    projectId: "project",
    seshId: sesh.id,
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks(),
  };
  const first = revisions.assess(input);
  const replay = revisions.assess(input);
  assert.equal(replay.invalidationId, first.invalidationId);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM goal_invalidations").get()?.n,
    1,
  );

  // A different finding for the same step is a contradiction, not an update:
  // the first is what the plan was replanned against.
  assert.throws(
    () =>
      revisions.assess({
        ...input,
        tasks: tasks({ backend: { merged: true } }),
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "already_decided" &&
      error.reason === "assessment_conflict",
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM goal_invalidations").get()?.n,
    1,
  );
});

test("an assessment is immutable and retained", (t) => {
  const { db, revisions, sesh } = openFixture(t);
  const record = revisions.assess({
    projectId: "project",
    seshId: sesh.id,
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks(),
  });
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE goal_invalidations SET needs_replan = 0 WHERE invalidation_id = ?",
        )
        .run(record.invalidationId),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM goal_invalidations WHERE invalidation_id = ?")
        .run(record.invalidationId),
    /retained/,
  );
  // A tampered record does not verify, so the digest is worth something.
  assert.ok(revisions.verify(record));
  assert.ok(
    !revisions.verify({ ...record, needsReplan: false }),
    "a changed finding must not verify against its digest",
  );
});

test("successive revisions each get their own assessment", (t) => {
  const { revisions, sesh } = openFixture(t);
  revisions.assess({
    projectId: "project",
    seshId: sesh.id,
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks(),
  });
  revisions.assess({
    projectId: "project",
    seshId: sesh.id,
    goalId: "goal-1",
    fromRevision: 2,
    toRevision: 3,
    planRevision: 2,
    tasks: tasks({
      backend: { goalRevision: 2 },
      qa: { goalRevision: 2 },
      reviewer: { goalRevision: 2 },
    }),
  });
  const all = revisions.list("project", sesh.id);
  assert.deepEqual(
    all.map((entry) => entry.toRevision),
    [2, 3],
  );
  // The first finding is unchanged by the second, which is the reason it is
  // recorded rather than recomputed.
  assert.deepEqual(all[0]!.affectedTasks, ["backend", "qa", "reviewer"]);
  assert.deepEqual(all[1]!.affectedTasks, ["backend", "qa", "reviewer"]);
});

test("a revision must move forward, and a task list must be well formed", () => {
  const input = {
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 2,
    toRevision: 2,
    planRevision: 1,
    tasks: tasks(),
  };
  assert.throws(
    () => assessInvalidation(input),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "revision_not_forward",
  );
  assert.throws(
    () =>
      assessInvalidation({
        ...input,
        toRevision: 3,
        tasks: [...tasks(), ...tasks()],
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "invalid_task",
  );
});

test("a dependency outside the plan is ignored, not assumed fresh or stale", () => {
  const result = assessInvalidation({
    projectId: "project",
    seshId: "sesh-001",
    goalId: "goal-1",
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: [
      {
        taskId: "lonely",
        goalId: "goal-1",
        goalRevision: 2,
        dependsOn: ["a-task-in-another-plan"],
        inFlight: false,
        merged: false,
        approvedGoalRevision: 2,
      },
    ],
  });
  // It cannot be judged, so it does not make anything stale by itself.
  assert.deepEqual(result.affectedTasks, []);
  assert.equal(result.needsReplan, false);
});
