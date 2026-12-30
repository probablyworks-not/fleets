// B5-02 — direct bounded ask/handoff. Structured messages between staffed
// roles, one reply each, a real deadline, and an exchange that cannot run
// away. Every assertion reads actual persisted state from a real SQLite store.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { contextService, planService, seshService } from "@flock/domain";
import {
  ConductorError,
  conductorBriefs,
  conductorHandoffs,
  handoffKindIds,
  handoffKinds,
  maxHandoffDepth,
  maxHandoffTtlSeconds,
  minimalRoleSelection,
  roleCatalogue,
  validateRoleSelection,
} from "@flock/runtime";
import type { RoleId, TaskBrief } from "@flock/runtime";
import {
  openStore,
  sqliteBriefs,
  sqliteContext,
  sqliteHandoffs,
  sqliteMemory,
  sqlitePlans,
  sqliteSeshes,
} from "@flock/store";

const start = Date.parse("2026-12-30T12:00:00Z");

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-handoff-")));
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

  // A movable clock, so a deadline can actually pass instead of being asserted
  // about. Every service shares it.
  let nowMs = start;
  const clock = () => new Date(nowMs);
  const advance = (seconds: number) => {
    nowMs += seconds * 1000;
  };

  // No memory is proposed: a handoff carries a context reference, and these
  // tests are about the channel, not about what the pack contains.
  const repository = sqliteMemory(db, objects);
  const context = contextService(
    sqliteContext(db),
    repository,
    () => true,
    clock,
    randomUUID,
  );
  const seshes = seshService(
    sqliteSeshes(db),
    (() => {
      let n = 0;
      return () => `sesh-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );
  const plans = planService(sqlitePlans(db, true), clock);

  const sesh = seshes.register("project", "Handoff");
  const intent = "Add a bounded way for one role to ask another a question.";
  const goal = seshes.addGoal("project", sesh.id, {
    intent,
    examples: [],
    exclusions: [],
  });

  const briefs = conductorBriefs(
    sqliteBriefs(db, (projectId, seshId, expectedRevision, contract) =>
      plans.propose(projectId, seshId, expectedRevision, contract),
    ),
    (() => {
      let n = 0;
      return () => `brief-${String(++n).padStart(3, "0")}`;
    })(),
    () => clock().toISOString(),
    (brief) => {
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

  const handoffs = conductorHandoffs(
    sqliteHandoffs(db),
    (() => {
      let n = 0;
      return () => `h-${String(++n).padStart(3, "0")}`;
    })(),
    clock,
  );

  /** Staffs the whole feature template, so every role has a real brief. */
  function staffAll(): Map<string, TaskBrief> {
    const selection = minimalRoleSelection({
      template: "feature",
      risk: "high",
    });
    const result = briefs.staff("project", sesh.id, 0, {
      goalId: goal.goalId,
      goalRevision: goal.revision,
      intent,
      selection,
    });
    return new Map(result.briefs.map((brief) => [brief.role, brief]));
  }

  /**
   * Staffs every declared role, so each channel has a real asker. The feature
   * template does not include `design`, and an onward question may only be
   * raised by the role that was asked — so a chain reaching design needs a
   * design brief to exist.
   */
  function staffEvery(): Map<string, TaskBrief> {
    const result = briefs.staff("project", sesh.id, 0, {
      goalId: goal.goalId,
      goalRevision: goal.revision,
      intent,
      selection: validateRoleSelection({
        template: null,
        assignments: [
          { role: "pm", scope: [] },
          { role: "tech-lead", scope: [{ path: "docs", access: "write" }] },
          { role: "backend", scope: [{ path: "src", access: "write" }] },
          { role: "design", scope: [{ path: "design", access: "write" }] },
          { role: "docs", scope: [{ path: "notes", access: "write" }] },
          { role: "qa", scope: [] },
          { role: "reviewer", scope: [] },
        ],
      }),
    });
    return new Map(result.briefs.map((brief) => [brief.role, brief]));
  }

  return {
    db,
    handoffs,
    briefs,
    staffAll,
    staffEvery,
    sesh,
    goal,
    intent,
    clock,
    advance,
  };
}

test("every declared kind names a declared role, and the role may be asked", () => {
  assert.deepEqual([...handoffKindIds].sort(), [
    "clarify-goal",
    "design-decision",
    "interface-decision",
    "review-finding",
    "verify-claim",
  ]);
  for (const id of handoffKindIds) {
    const kind = handoffKinds[id];
    assert.equal(kind.id, id);
    assert.ok(kind.summary.length > 0);
    // The role must exist in the catalogue; an inbox nobody owns is not an
    // inbox. This is what makes a message "structured" rather than free text.
    assert.ok(
      kind.toRole in roleCatalogue,
      `${id} names declared role ${kind.toRole}`,
    );
  }
  // The three roles the row names explicitly all have a channel.
  assert.equal(handoffKinds["clarify-goal"].toRole, "pm");
  assert.equal(handoffKinds["design-decision"].toRole, "design");
  assert.equal(handoffKinds["verify-claim"].toRole, "qa");
});

test("a question is persisted with its deadline, correlation and context by reference", (t) => {
  const { db, handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;

  const { handoff, replayed } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration, or only the service?",
    idempotencyKey: "ask-1",
  });

  assert.equal(replayed, false);
  assert.equal(handoff.state, "open");
  assert.equal(handoff.fromRole, "backend");
  assert.equal(handoff.toRole, "pm");
  assert.equal(handoff.depth, 0);
  assert.equal(handoff.parentHandoffId, null);
  assert.ok(handoff.correlationId.length > 0);
  // Context travels by reference, from the asking brief. There is no column
  // for knowledge text, so forgetting a memory leaves no copy here.
  assert.equal(handoff.contextId, backend.contextId);
  assert.equal(handoff.contextDigest, backend.contextDigest);
  assert.equal(
    Date.parse(handoff.expiresAt) - Date.parse(handoff.askedAt),
    3_600_000,
  );

  // Read from the database rather than the return value.
  const row = db
    .prepare(
      "SELECT state, to_role, context_digest, answer FROM task_handoffs WHERE handoff_id = ?",
    )
    .get(handoff.handoffId) as Record<string, unknown>;
  assert.equal(row.state, "open");
  assert.equal(row.to_role, "pm");
  assert.equal(row.context_digest, backend.contextDigest);
  assert.equal(row.answer, null);
  // No table anywhere holds the question's knowledge as text.
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('task_handoffs')")
    .all()
    .map((item) => (item as { name: string }).name);
  assert.ok(!columns.includes("knowledge"));
  assert.ok(columns.includes("context_digest"));
});

test("the role that was asked answers exactly once; a second reply is refused", (t) => {
  const { db, handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;
  const pm = roles.get("pm")!;

  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  const answered = handoffs.answer({
    projectId: "project",
    handoffId: handoff.handoffId,
    correlationId: handoff.correlationId,
    fromBriefId: pm.briefId,
    answer: "The migration is in scope; the backfill is not.",
  });
  assert.equal(answered.state, "answered");
  assert.equal(answered.answeredBy, pm.briefId);
  assert.equal(
    answered.answer,
    "The migration is in scope; the backfill is not.",
  );

  const row = db
    .prepare("SELECT state, answer FROM task_handoffs WHERE handoff_id = ?")
    .get(handoff.handoffId) as Record<string, unknown>;
  assert.equal(row.state, "answered");

  // The duplicate the row exists to prevent: a second reply to settled work.
  assert.throws(
    () =>
      handoffs.answer({
        projectId: "project",
        handoffId: handoff.handoffId,
        correlationId: handoff.correlationId,
        fromBriefId: pm.briefId,
        answer: "Actually, the backfill too.",
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "already_decided" &&
      error.reason === "already_settled",
  );
  // The first answer still stands, unamended.
  assert.equal(
    (
      db
        .prepare("SELECT answer FROM task_handoffs WHERE handoff_id = ?")
        .get(handoff.handoffId) as Record<string, unknown>
    ).answer,
    "The migration is in scope; the backfill is not.",
  );
});

test("a reply needs the correlation id and the role that was actually asked", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;
  const pm = roles.get("pm")!;
  const qa = roles.get("qa")!;

  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  assert.throws(
    () =>
      handoffs.answer({
        projectId: "project",
        handoffId: handoff.handoffId,
        correlationId: "not-the-correlation-id",
        fromBriefId: pm.briefId,
        answer: "Yes.",
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "correlation_mismatch",
  );
  // QA holds a real brief and quotes the right id, and still may not answer a
  // question that was put to the PM.
  assert.throws(
    () =>
      handoffs.answer({
        projectId: "project",
        handoffId: handoff.handoffId,
        correlationId: handoff.correlationId,
        fromBriefId: qa.briefId,
        answer: "Yes.",
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "unauthorized" &&
      error.reason === "not_the_answerer",
  );
  assert.equal(handoffs.get("project", handoff.handoffId).state, "open");
});

test("an expired handoff is recorded expired and cannot be answered", (t) => {
  const { db, handoffs, staffAll, sesh, advance } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;
  const pm = roles.get("pm")!;

  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    ttlSeconds: 60,
    idempotencyKey: "ask-1",
  });
  assert.equal(handoffs.get("project", handoff.handoffId).state, "open");
  assert.equal(handoffs.inbox("project", "pm").length, 1);

  advance(61);

  // Reading applies the deadline: nobody is waiting on this any more.
  assert.equal(handoffs.get("project", handoff.handoffId).state, "expired");
  assert.equal(handoffs.inbox("project", "pm").length, 0);

  assert.throws(
    () =>
      handoffs.answer({
        projectId: "project",
        handoffId: handoff.handoffId,
        correlationId: handoff.correlationId,
        fromBriefId: pm.briefId,
        answer: "Too late.",
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "expired" &&
      error.reason === "handoff_expired",
  );
  // The refusal persisted the expiry rather than leaving it to be
  // rediscovered, and no answer was stored.
  const row = db
    .prepare("SELECT state, answer FROM task_handoffs WHERE handoff_id = ?")
    .get(handoff.handoffId) as Record<string, unknown>;
  assert.equal(row.state, "expired");
  assert.equal(row.answer, null);
});

test("sweep persists expiry without anybody having read the handoff", (t) => {
  const { db, handoffs, staffAll, sesh, advance } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;

  handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Short deadline.",
    ttlSeconds: 30,
    idempotencyKey: "ask-1",
  });
  handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "verify-claim",
    question: "Did the unit check run on this candidate?",
    ttlSeconds: 7_200,
    idempotencyKey: "ask-2",
  });

  advance(60);
  assert.equal(handoffs.sweep("project", "pm"), 1);
  // Sweeping again settles nothing: expiry is recorded once.
  assert.equal(handoffs.sweep("project", "pm"), 0);
  // The longer-lived question to QA is untouched.
  assert.equal(handoffs.sweep("project", "qa"), 0);

  const states = db
    .prepare("SELECT to_role, state FROM task_handoffs ORDER BY to_role")
    .all()
    .map((row) => {
      const { to_role, state } = row as { to_role: string; state: string };
      return { to_role, state };
    });
  assert.deepEqual(states, [
    { to_role: "pm", state: "expired" },
    { to_role: "qa", state: "open" },
  ]);
});

test("the same key replays one question and never asks a second time", (t) => {
  const { db, handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;

  const first = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });
  const replay = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  assert.equal(replay.replayed, true);
  assert.equal(replay.handoff.handoffId, first.handoff.handoffId);
  assert.equal(replay.handoff.correlationId, first.handoff.correlationId);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM task_handoffs").get()?.n,
    1,
  );

  // The same key with a different question is a conflict, not a new handoff.
  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: backend.briefId,
        kind: "clarify-goal",
        question: "A different question entirely.",
        idempotencyKey: "ask-1",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "idempotency_conflict",
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM task_handoffs").get()?.n,
    1,
  );
});

test("an exchange cannot loop: one question of a kind per role per chain", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;
  const pm = roles.get("pm")!;

  const first = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  // The PM, while answering, may ask the tech lead — that is a legitimate
  // onward question and sits one step deeper in the same exchange.
  const onward = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: pm.briefId,
    kind: "interface-decision",
    question: "Is the migration behind the existing adapter interface?",
    parentHandoffId: first.handoff.handoffId,
    idempotencyKey: "ask-2",
  });
  assert.equal(onward.handoff.depth, 1);
  assert.equal(onward.handoff.chainId, first.handoff.chainId);

  // What it may not do is ask the PM the same kind of question again. That
  // second step is the loop, and it is refused — by the service with a reason,
  // and by a unique index underneath it.
  const lead = roles.get("tech-lead")!;
  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: lead.briefId,
        kind: "clarify-goal",
        question: "But what does the goal mean?",
        parentHandoffId: onward.handoff.handoffId,
        idempotencyKey: "ask-3",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "repeat_in_chain",
  );

  // A fresh exchange is still allowed to ask the PM: the bound is per chain,
  // not a permanent ban on a question.
  const separate = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("docs")!.briefId,
    kind: "clarify-goal",
    question: "Which audience are the notes for?",
    idempotencyKey: "ask-4",
  });
  assert.notEqual(separate.handoff.chainId, first.handoff.chainId);
  assert.equal(separate.handoff.depth, 0);
});

test("an exchange is depth-bounded, and the bound is a refusal", (t) => {
  const { handoffs, staffEvery, sesh } = openFixture(t);
  const roles = staffEvery();

  // Build the deepest legal chain: each step is a different kind to a
  // different role, so only the depth bound can stop it.
  const chainSteps: readonly {
    from: RoleId;
    kind:
      | "clarify-goal"
      | "interface-decision"
      | "design-decision"
      | "verify-claim";
  }[] = [
    { from: "backend", kind: "clarify-goal" },
    { from: "pm", kind: "interface-decision" },
    { from: "tech-lead", kind: "design-decision" },
    { from: "design", kind: "verify-claim" },
  ];

  let parent: string | null = null;
  let depth = -1;
  chainSteps.forEach((step, index) => {
    const result = handoffs.ask({
      projectId: "project",
      seshId: sesh.id,
      fromBriefId: roles.get(step.from)!.briefId,
      kind: step.kind,
      question: `Step ${index}`,
      parentHandoffId: parent,
      idempotencyKey: `ask-${index}`,
    });
    parent = result.handoff.handoffId;
    depth = result.handoff.depth;
    assert.equal(depth, index);
  });
  assert.equal(depth, maxHandoffDepth);

  // One more step would be a fifth participant. From here a person decides.
  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: roles.get("qa")!.briefId,
        kind: "review-finding",
        question: "One step too far.",
        parentHandoffId: parent,
        idempotencyKey: "ask-last",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "depth_exceeded",
  );
  assert.equal(
    handoffs.chain("project", handoffs.get("project", parent!).chainId).length,
    4,
  );
});

test("only the role that was asked may raise an onward question", (t) => {
  const { handoffs, staffEvery, sesh } = openFixture(t);
  const roles = staffEvery();

  const first = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("backend")!.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  // Design was not asked anything, so it cannot extend the PM's exchange and
  // inherit its depth and chain.
  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: roles.get("design")!.briefId,
        kind: "interface-decision",
        question: "Riding someone else's chain.",
        parentHandoffId: first.handoff.handoffId,
        idempotencyKey: "ask-2",
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "unauthorized" &&
      error.reason === "not_the_answerer",
  );
});

test("a role does not ask itself, and an unknown kind is refused", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();

  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: roles.get("pm")!.briefId,
        kind: "clarify-goal",
        question: "Asking myself.",
        idempotencyKey: "ask-1",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "self_handoff",
  );
  assert.throws(
    () =>
      handoffs.ask({
        projectId: "project",
        seshId: sesh.id,
        fromBriefId: roles.get("backend")!.briefId,
        kind: "have-a-chat" as "clarify-goal",
        question: "Not a declared channel.",
        idempotencyKey: "ask-2",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "unknown_kind",
  );
});

test("a brief in another project is refused exactly as one that does not exist", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const backend = roles.get("backend")!;

  for (const [projectId, briefId] of [
    ["other", backend.briefId],
    ["project", "brief-does-not-exist"],
  ] as const) {
    assert.throws(
      () =>
        handoffs.ask({
          projectId,
          seshId: sesh.id,
          fromBriefId: briefId,
          kind: "clarify-goal",
          question: "Across a boundary.",
          idempotencyKey: `ask-${projectId}-${briefId}`,
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "not_found" &&
        error.reason === "unknown_brief",
      `${projectId}/${briefId} is refused the same way`,
    );
  }
});

test("a deadline is clamped, never unbounded", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("backend")!.briefId,
    kind: "clarify-goal",
    question: "Forever, please.",
    ttlSeconds: 90 * 24 * 3_600,
    idempotencyKey: "ask-1",
  });
  assert.equal(
    Date.parse(handoff.expiresAt) - Date.parse(handoff.askedAt),
    maxHandoffTtlSeconds * 1000,
  );
});

test("a canceled question leaves nobody owing a reply", (t) => {
  const { handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("backend")!.briefId,
    kind: "clarify-goal",
    question: "Never mind.",
    idempotencyKey: "ask-1",
  });

  assert.equal(handoffs.cancel("project", handoff.handoffId).state, "canceled");
  assert.equal(handoffs.inbox("project", "pm").length, 0);
  assert.throws(
    () =>
      handoffs.answer({
        projectId: "project",
        handoffId: handoff.handoffId,
        correlationId: handoff.correlationId,
        fromBriefId: roles.get("pm")!.briefId,
        answer: "Answering a withdrawn question.",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "already_settled",
  );
});

test("asking dispatches nothing: no run, assignment or external action appears", (t) => {
  const { db, handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("backend")!.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });
  for (const table of ["runs", "external_actions", "assignments"]) {
    const exists = db
      .prepare("SELECT 1 AS ok FROM sqlite_schema WHERE name = ?")
      .get(table);
    if (!exists) continue;
    assert.equal(
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,
      0,
      `asking must not write ${table}`,
    );
  }
});

test("the question and the reply are immutable in the store", (t) => {
  const { db, handoffs, staffAll, sesh } = openFixture(t);
  const roles = staffAll();
  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: roles.get("backend")!.briefId,
    kind: "clarify-goal",
    question: "Does the goal include the migration?",
    idempotencyKey: "ask-1",
  });

  // Rewriting the question after the fact would make an answer unauditable.
  assert.throws(
    () =>
      db
        .prepare("UPDATE task_handoffs SET question = ? WHERE handoff_id = ?")
        .run("A different question", handoff.handoffId),
    /immutable once asked/,
  );
  // History is retained, including questions nobody answered.
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM task_handoffs WHERE handoff_id = ?")
        .run(handoff.handoffId),
    /retained/,
  );

  handoffs.answer({
    projectId: "project",
    handoffId: handoff.handoffId,
    correlationId: handoff.correlationId,
    fromBriefId: roles.get("pm")!.briefId,
    answer: "In scope.",
  });
  // And a settled handoff is settled, below the service as well as in it.
  assert.throws(
    () =>
      db
        .prepare("UPDATE task_handoffs SET answer = ? WHERE handoff_id = ?")
        .run("rewritten", handoff.handoffId),
    /only once/,
  );
});

test("a handoff can only name a brief that was really staffed", (t) => {
  const { db, handoffs, briefs, sesh, goal, intent } = openFixture(t);
  // Staff a selection that does not include design at all.
  const staffed = briefs.staff("project", sesh.id, 0, {
    goalId: goal.goalId,
    goalRevision: goal.revision,
    intent,
    selection: validateRoleSelection({
      template: "bug",
      assignments: [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa", scope: [] },
      ],
    }),
  });
  const backend = staffed.briefs.find((brief) => brief.role === "backend")!;

  // There is no design brief, so the design channel has no asker here; the
  // backend can still ask QA, whose brief is real.
  const { handoff } = handoffs.ask({
    projectId: "project",
    seshId: sesh.id,
    fromBriefId: backend.briefId,
    kind: "verify-claim",
    question: "Did the unit check run against this candidate?",
    idempotencyKey: "ask-1",
  });
  assert.equal(handoff.toRole, "qa");
  // And the stored row points at a brief row that exists.
  const joined = db
    .prepare(
      `SELECT b.role AS role FROM task_handoffs h
         JOIN task_briefs b ON b.brief_id = h.from_brief_id
        WHERE h.handoff_id = ?`,
    )
    .get(handoff.handoffId) as Record<string, unknown>;
  assert.equal(joined.role, "backend");
});
