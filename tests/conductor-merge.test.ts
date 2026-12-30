// B5-03 — serial integration order over parallel work. Two workers land one
// at a time, in an order the queue decides, and nothing is recorded as merged
// without a check that ran on the tree the merge actually produced. Every
// assertion reads actual persisted state from a real SQLite store.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { seshService } from "@flock/domain";
import { ConductorError, conductorMerge } from "@flock/runtime";
import { openStore, sqliteMerge, sqliteSeshes } from "@flock/store";

/** A stand-in tree digest. Real ones come from the artifact store. */
function tree(label: string): string {
  return createHash("sha256").update(`tree:${label}`).digest("hex");
}

const base = tree("base");

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-merge-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('other', '/other')",
  );

  let nowMs = Date.parse("2026-12-30T12:00:00Z");
  const clock = () => new Date((nowMs += 1000));
  const seshes = seshService(
    sqliteSeshes(db),
    (() => {
      let n = 0;
      return () => `sesh-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );
  const sesh = seshes.register("project", "Integration");
  const merge = conductorMerge(
    sqliteMerge(db),
    (() => {
      let n = 0;
      return () => `merge-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );
  merge.open("project", sesh.id, base);

  /** Queues one finished piece of work against the Session's current head. */
  function queue(
    taskId: string,
    options: {
      scope?: { path: string; access: "read" | "write" }[];
      dependsOn?: string[];
      baseDigest?: string;
      candidate?: string;
    } = {},
  ) {
    return merge.queue({
      projectId: "project",
      seshId: sesh.id,
      planRevision: 1,
      briefId: `brief-${taskId}`,
      taskId,
      candidateDigest: tree(options.candidate ?? `work-${taskId}`),
      baseDigest:
        options.baseDigest ?? merge.head("project", sesh.id).headDigest,
      scope: options.scope ?? [{ path: `src/${taskId}`, access: "write" }],
      dependsOn: options.dependsOn ?? [],
    });
  }

  /** Lands a candidate the honest way: recheck taken on the produced tree. */
  function land(mergeId: string, produced: string) {
    merge.begin("project", mergeId);
    return merge.complete({
      projectId: "project",
      mergeId,
      integrationDigest: tree(produced),
      recheckReceiptId: `receipt-${produced}`,
      recheckCandidateDigest: tree(produced),
      recheckPassed: true,
    });
  }

  return { db, merge, sesh, queue, land };
}

test("two independent workers queue in parallel and land one at a time", (t) => {
  const { db, merge, sesh, queue, land } = openFixture(t);
  const alpha = queue("alpha");
  const beta = queue("beta");

  // Both are queued at once: parallel work is the premise, not the problem.
  assert.equal(merge.list("project", sesh.id).length, 2);
  assert.ok(
    merge.list("project", sesh.id).every((entry) => entry.state === "queued"),
  );
  // They touch disjoint paths, so nothing here will land on anything else.
  assert.deepEqual(merge.overlaps("project", sesh.id), []);

  // Order is the queue's: alpha before beta, by task id, not by who asked.
  assert.equal(merge.next("project", sesh.id)?.taskId, "alpha");
  merge.begin("project", alpha.mergeId);

  // While one is mid-merge there is no next one. That is the serial rule.
  assert.equal(merge.next("project", sesh.id), null);
  assert.throws(
    () => merge.begin("project", beta.mergeId),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "merge_in_progress",
  );

  merge.complete({
    projectId: "project",
    mergeId: alpha.mergeId,
    integrationDigest: tree("head-1"),
    recheckReceiptId: "receipt-1",
    recheckCandidateDigest: tree("head-1"),
    recheckPassed: true,
  });

  const head = merge.head("project", sesh.id);
  assert.equal(head.headDigest, tree("head-1"));
  assert.equal(head.mergedCount, 1);

  // Beta was proven on the old base, so it is now stale — correctly, because
  // the tree it was proven on no longer exists.
  const queued = merge
    .list("project", sesh.id)
    .find((entry) => entry.taskId === "beta")!;
  assert.equal(queued.stale, true);
  assert.equal(merge.next("project", sesh.id), null);

  // Requeued against the current head, it lands second.
  merge.reject("project", beta.mergeId, "stale_against_new_head");
  const beta2 = merge.queue({
    projectId: "project",
    seshId: sesh.id,
    planRevision: 2,
    briefId: "brief-beta",
    taskId: "beta",
    candidateDigest: tree("work-beta-2"),
    baseDigest: tree("head-1"),
    scope: [{ path: "src/beta", access: "write" }],
    dependsOn: [],
  });
  assert.equal(merge.next("project", sesh.id)?.mergeId, beta2.mergeId);
  const landed = land(beta2.mergeId, "head-2");
  assert.equal(landed.mergeOrdinal, 2);

  // The recorded order is 1 then 2, and it is what actually happened.
  const ordinals = db
    .prepare(
      `SELECT task_id, merge_ordinal FROM merge_queue
        WHERE state = 'merged' ORDER BY merge_ordinal`,
    )
    .all()
    .map((row) => {
      const { task_id, merge_ordinal } = row as {
        task_id: string;
        merge_ordinal: number;
      };
      return { task_id, merge_ordinal };
    });
  assert.deepEqual(ordinals, [
    { task_id: "alpha", merge_ordinal: 1 },
    { task_id: "beta", merge_ordinal: 2 },
  ]);
  assert.equal(merge.head("project", sesh.id).mergedCount, 2);
});

test("a recheck taken on anything but the produced tree does not land", (t) => {
  const { db, merge, sesh, queue } = openFixture(t);
  const alpha = queue("alpha");
  merge.begin("project", alpha.mergeId);

  // The worker's own tree is not the merged tree. This is the exact mistake
  // the row exists to catch: a real receipt, a real pass, the wrong tree.
  assert.throws(
    () =>
      merge.complete({
        projectId: "project",
        mergeId: alpha.mergeId,
        integrationDigest: tree("head-1"),
        recheckReceiptId: "receipt-worker",
        recheckCandidateDigest: tree("work-alpha"),
        recheckPassed: true,
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "digest_mismatch" &&
      error.reason === "recheck_not_on_integration_tree",
  );

  // The head did not move, and the candidate is rejected rather than left
  // holding the serial slot forever.
  assert.equal(merge.head("project", sesh.id).headDigest, base);
  const row = db
    .prepare(
      "SELECT state, rejected_reason, merge_ordinal FROM merge_queue WHERE merge_id = ?",
    )
    .get(alpha.mergeId) as Record<string, unknown>;
  assert.equal(row.state, "rejected");
  assert.equal(row.rejected_reason, "recheck_not_on_integration_tree");
  assert.equal(row.merge_ordinal, null);
});

test("a failing recheck rejects the candidate and leaves the head alone", (t) => {
  const { db, merge, sesh, queue } = openFixture(t);
  const alpha = queue("alpha");
  merge.begin("project", alpha.mergeId);

  const rejected = merge.complete({
    projectId: "project",
    mergeId: alpha.mergeId,
    integrationDigest: tree("head-1"),
    recheckReceiptId: "receipt-failed",
    recheckCandidateDigest: tree("head-1"),
    recheckPassed: false,
  });

  assert.equal(rejected.state, "rejected");
  assert.equal(rejected.rejectedReason, "integration_recheck_failed");
  assert.equal(rejected.mergeOrdinal, null);
  // No pass comes from a failed check, so the head stays where it was.
  assert.equal(merge.head("project", sesh.id).headDigest, base);
  assert.equal(merge.head("project", sesh.id).mergedCount, 0);
  // The failing receipt is retained: failure history is not erased.
  assert.equal(
    (
      db
        .prepare(
          "SELECT recheck_receipt_id AS id FROM merge_queue WHERE merge_id = ?",
        )
        .get(alpha.mergeId) as Record<string, unknown>
    ).id,
    "receipt-failed",
  );
  // The serial slot is free again, so the next candidate is not blocked by it.
  const beta = queue("beta");
  assert.equal(merge.next("project", sesh.id)?.mergeId, beta.mergeId);
});

test("a merge that changes nothing is not a merge", (t) => {
  const { merge, sesh, queue } = openFixture(t);
  const alpha = queue("alpha");
  merge.begin("project", alpha.mergeId);
  assert.throws(
    () =>
      merge.complete({
        projectId: "project",
        mergeId: alpha.mergeId,
        integrationDigest: base,
        recheckReceiptId: "receipt-1",
        recheckCandidateDigest: base,
        recheckPassed: true,
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "merge_produced_no_change",
  );
  assert.equal(merge.head("project", sesh.id).mergedCount, 0);
});

test("overlapping write scope between pending candidates is reported", (t) => {
  const { merge, sesh, queue } = openFixture(t);
  queue("alpha", { scope: [{ path: "src/shared", access: "write" }] });
  queue("beta", { scope: [{ path: "src/shared/inner", access: "write" }] });
  queue("gamma", { scope: [{ path: "docs", access: "read" }] });

  // Judged by the domain's own rule, so the runtime and the plan agree on what
  // cannot be held at once. A read-only candidate overlaps nothing.
  assert.deepEqual(merge.overlaps("project", sesh.id), [
    { left: "alpha", right: "beta" },
  ]);

  // Reporting is not gating: the serial slot already prevents two landing at
  // once, and the second one will be stale and have to be redone.
  const next = merge.next("project", sesh.id)!;
  assert.equal(next.taskId, "alpha");
});

test("merge order follows dependencies before task id", (t) => {
  const { merge, sesh, queue, land } = openFixture(t);
  // `alpha` sorts first by id but waits on `zeta`, so zeta goes first.
  queue("alpha", { dependsOn: ["zeta"] });
  const zeta = queue("zeta");

  assert.equal(merge.next("project", sesh.id)?.taskId, "zeta");
  const waiting = merge
    .list("project", sesh.id)
    .find((entry) => entry.taskId === "alpha")!;
  assert.deepEqual(waiting.waitingOn, ["zeta"]);

  // Beginning out of order is refused, so the recorded ordinal describes the
  // order that actually happened rather than the order someone attempted.
  const alpha = merge
    .list("project", sesh.id)
    .find((entry) => entry.taskId === "alpha")!;
  assert.throws(
    () => merge.begin("project", alpha.mergeId),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "dependency_not_merged",
  );

  land(zeta.mergeId, "head-1");
  // Alpha is now unblocked, but stale against the head zeta produced.
  const afterZeta = merge
    .list("project", sesh.id)
    .find((entry) => entry.taskId === "alpha")!;
  assert.deepEqual(afterZeta.waitingOn, []);
  assert.equal(afterZeta.stale, true);
});

test("a stale candidate cannot begin, whatever the caller believes", (t) => {
  const { merge, sesh, queue } = openFixture(t);
  const stale = queue("alpha", { baseDigest: tree("some-other-head") });
  // It never appears as next, and asking for it directly is refused: whatever
  // ran on that base ran somewhere else.
  assert.equal(merge.next("project", sesh.id), null);
  assert.throws(
    () => merge.begin("project", stale.mergeId),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "stale_revision" &&
      error.reason === "stale_candidate",
  );
});

test("queueing the same finished work twice is one thing to merge", (t) => {
  const { db, queue } = openFixture(t);
  const first = queue("alpha");
  const replay = queue("alpha");
  assert.equal(replay.mergeId, first.mergeId);
  assert.equal(db.prepare("SELECT count(*) AS n FROM merge_queue").get()?.n, 1);

  // A different candidate for the same task is a conflict, not a second entry:
  // two trees claiming to be the same finished task is a contradiction.
  assert.throws(
    () => queue("alpha", { candidate: "a-different-tree" }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "idempotency_conflict" &&
      error.reason === "candidate_conflict",
  );
  assert.equal(db.prepare("SELECT count(*) AS n FROM merge_queue").get()?.n, 1);
});

test("a landed merge is history and cannot be revised", (t) => {
  const { db, queue, land } = openFixture(t);
  const alpha = queue("alpha");
  land(alpha.mergeId, "head-1");

  for (const [sql, pattern] of [
    [
      "UPDATE merge_queue SET merge_ordinal = 7 WHERE merge_id = ?",
      /not revised/,
    ],
    [
      "UPDATE merge_queue SET recheck_receipt_id = 'forged' WHERE merge_id = ?",
      /not revised/,
    ],
    ["DELETE FROM merge_queue WHERE merge_id = ?", /retained/],
  ] as const) {
    assert.throws(() => db.prepare(sql).run(alpha.mergeId), pattern, sql);
  }
  // And the candidate it was proven from is immutable from the moment it was
  // queued, so the record of what landed cannot be rewritten underneath.
  const beta = queue("beta");
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE merge_queue SET candidate_digest = ? WHERE merge_id = ?",
        )
        .run(tree("swapped"), beta.mergeId),
    /immutable once queued/,
  );
});

test("completing needs the serial slot, and settling twice is refused", (t) => {
  const { merge, queue } = openFixture(t);
  const alpha = queue("alpha");
  // Never began, so there is nothing to complete.
  assert.throws(
    () =>
      merge.complete({
        projectId: "project",
        mergeId: alpha.mergeId,
        integrationDigest: tree("head-1"),
        recheckReceiptId: "receipt-1",
        recheckCandidateDigest: tree("head-1"),
        recheckPassed: true,
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "not_merging",
  );

  merge.begin("project", alpha.mergeId);
  merge.complete({
    projectId: "project",
    mergeId: alpha.mergeId,
    integrationDigest: tree("head-1"),
    recheckReceiptId: "receipt-1",
    recheckCandidateDigest: tree("head-1"),
    recheckPassed: true,
  });
  assert.throws(
    () =>
      merge.complete({
        projectId: "project",
        mergeId: alpha.mergeId,
        integrationDigest: tree("head-2"),
        recheckReceiptId: "receipt-2",
        recheckCandidateDigest: tree("head-2"),
        recheckPassed: true,
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "not_merging",
  );
});

test("a head is opened once; reopening on a different tree is refused", (t) => {
  const { merge, sesh } = openFixture(t);
  // The same digest is the same head, not a reset.
  assert.equal(merge.open("project", sesh.id, base).headDigest, base);
  assert.throws(
    () => merge.open("project", sesh.id, tree("elsewhere")),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "head_already_open",
  );
});

test("digests are required to be digests, and a foreign candidate is unknown", (t) => {
  const { merge, sesh, queue } = openFixture(t);
  assert.throws(
    () =>
      merge.queue({
        projectId: "project",
        seshId: sesh.id,
        planRevision: 1,
        briefId: "brief-x",
        taskId: "x",
        candidateDigest: "not-a-digest",
        baseDigest: base,
        scope: [],
        dependsOn: [],
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "invalid_candidateDigest",
  );
  const alpha = queue("alpha");
  // A candidate in another project is refused exactly as one that is absent.
  for (const [projectId, mergeId] of [
    ["other", alpha.mergeId],
    ["project", "merge-does-not-exist"],
  ] as const) {
    assert.throws(
      () => merge.begin(projectId, mergeId),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "not_found" &&
        error.reason === "unknown_candidate",
    );
  }
});

test("queueing and ordering dispatch nothing", (t) => {
  const { db, merge, sesh, queue } = openFixture(t);
  queue("alpha");
  queue("beta");
  merge.next("project", sesh.id);
  for (const table of ["runs", "external_actions"]) {
    const exists = db
      .prepare("SELECT 1 AS ok FROM sqlite_schema WHERE name = ?")
      .get(table);
    if (!exists) continue;
    assert.equal(
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,
      0,
      `ordering must not write ${table}`,
    );
  }
});

test("the serial rule holds in the schema, not only in the service", (t) => {
  const { db, merge, queue } = openFixture(t);
  const alpha = queue("alpha");
  const beta = queue("beta");
  merge.begin("project", alpha.mergeId);

  // Reaching past the service, straight at the table: a second merging row for
  // the same Session is unwritable. This is what makes "one integrator at a
  // time" a property of the store rather than a convention of the caller.
  assert.throws(
    () =>
      db
        .prepare("UPDATE merge_queue SET state = 'merging' WHERE merge_id = ?")
        .run(beta.mergeId),
    /UNIQUE constraint failed/,
  );
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM merge_queue WHERE state = 'merging'")
      .get()?.n,
    1,
  );
});
