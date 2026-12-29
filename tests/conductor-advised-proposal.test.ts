// B5-16 (ADR-017) — advisor-enriched proposals. The floor still decides routing,
// the recorded goal stays the user's text, and a proposal still creates nothing.
// No model is consulted: advice is a fixed envelope.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  ConductorError,
  advisorSchemaVersion,
  conductorIntake,
  proposalSchemaVersion,
} from "@flock/runtime";
import { openStore, sqliteConductor } from "@flock/store";

const start = Date.parse("2026-12-30T12:00:00Z");
const contextId = "situation-001";
const contextDigest = "a".repeat(64);

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-advised-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic')",
  );
  let counter = 0;
  const clock = () => new Date(start);
  const createId = () => `id-${String(++counter).padStart(3, "0")}`;
  const intake = conductorIntake(
    sqliteConductor(db, clock, createId),
    createId,
    clock,
    () => true,
  );
  const seed = (seshId: string, title: string, intent: string) => {
    db.exec(
      `INSERT INTO seshes (id, project_id, title, status, version, changed_at)
       VALUES ('${seshId}', 'project', '${title}', 'draft', 1, '2026-12-30T11:00:00Z');
       INSERT INTO goals (id, sesh_id) VALUES ('${seshId}-g', '${seshId}');
       INSERT INTO goal_revisions (goal_id, sesh_id, revision, intent, examples, exclusions, created_at)
       VALUES ('${seshId}-g', '${seshId}', 1, '${intent}', '[]', '[]', '2026-12-30T11:00:00Z')`,
    );
  };
  const counts = () => ({
    seshes: Object.values(
      db.prepare("SELECT count(*) FROM seshes").get() ?? {},
    )[0],
    goals: Object.values(
      db.prepare("SELECT count(*) FROM goal_revisions").get() ?? {},
    )[0],
  });
  return { db, intake, seed, counts };
}

function advice(suggestion: Record<string, unknown> = {}): unknown {
  return {
    schemaVersion: advisorSchemaVersion,
    promptDigest: "b".repeat(64),
    contextDigest,
    model: "fake",
    effort: "none",
    receivedAt: "1970-01-01T00:00:00.000Z",
    suggestion: {
      restatedIntent: null,
      routing: null,
      risks: [],
      questions: [],
      template: null,
      roles: [],
      plan: null,
      scope: null,
      maxTasks: null,
      citations: [],
      ...suggestion,
    },
  };
}

function base(overrides: Record<string, unknown> = {}) {
  return {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Fix the login redirect loop on expired sessions",
    contextId,
    contextDigest,
    ...overrides,
  };
}

test("a proposal without advice keeps the pre-advice behaviour", (t) => {
  const { intake, counts } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  assert.equal(proposal.schemaVersion, proposalSchemaVersion);
  assert.equal(proposal.recommendation, "create");
  assert.equal(proposal.advice, null);
  assert.equal(proposal.restatedIntent, null);
  assert.equal(proposal.contextId, null);
  assert.deepEqual(proposal.questions, []);
  assert.deepEqual(proposal.refusals, []);
  assert.equal(proposal.needsHuman, false);
  assert.deepEqual(counts(), { seshes: 0, goals: 0 });
});

test("advice adds information and its provenance, and creates nothing", (t) => {
  const { intake, counts } = openFixture(t);
  const { proposal } = intake.propose(
    "local:1",
    base({
      advice: advice({
        restatedIntent: "Expired sessions bounce a user to login twice.",
        risks: ["The billing Session may already cover this."],
        questions: ["Is this the same work as the billing export?"],
        citations: ["memory-001"],
      }),
    }),
  );
  assert.equal(proposal.advice?.model, "fake");
  assert.equal(proposal.advice?.promptDigest, "b".repeat(64));
  assert.deepEqual(proposal.advice?.citations, ["memory-001"]);
  assert.equal(
    proposal.restatedIntent,
    "Expired sessions bounce a user to login twice.",
  );
  // The recorded goal is the user's own text, never the restatement.
  assert.equal(
    proposal.goal.intent,
    "Fix the login redirect loop on expired sessions",
  );
  // The floor's own risk survives, with the advisor's appended.
  assert.ok(
    proposal.risks.some((risk) =>
      risk.includes("does not read the repository"),
    ),
  );
  assert.ok(
    proposal.risks.includes("The billing Session may already cover this."),
  );
  // A question means no automated path may proceed.
  assert.equal(proposal.needsHuman, true);
  assert.deepEqual(counts(), { seshes: 0, goals: 0 });
});

test("advice may raise routing to conflict and block confirmation", (t) => {
  const { intake, seed, counts } = openFixture(t);
  seed("sesh-login", "Login", "Fix the login redirect loop");
  const { proposal } = intake.propose(
    "local:1",
    base({
      advice: advice({
        routing: {
          outcome: "conflict",
          seshId: null,
          reason: "two Sessions describe this work",
        },
      }),
    }),
  );
  assert.equal(proposal.recommendation, "conflict");
  assert.equal(proposal.targetSeshId, null);
  assert.equal(proposal.confirmable, false);
  assert.equal(proposal.needsHuman, true);
  assert.match(String(proposal.reason), /raised to conflict on advice/);

  assert.throws(
    () =>
      intake.confirm("local:1", {
        projectId: "project",
        proposalId: proposal.proposalId,
        digest: proposal.digest,
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "needs_decision",
  );
  assert.deepEqual(counts(), { seshes: 1, goals: 1 });
});

test("advice may never lower routing, and the refusal is recorded", (t) => {
  const { intake, seed } = openFixture(t);
  seed("sesh-login", "Login", "Fix the login redirect loop");
  // The floor attaches. An advisor cannot make it attach somewhere else, and
  // cannot make a create into an attach.
  const { proposal } = intake.propose(
    "local:1",
    base({
      intent: "Migrate the deployment pipeline to a new runner",
      advice: advice({
        routing: {
          outcome: "attach",
          seshId: "sesh-login",
          reason: "surely the same work",
        },
      }),
    }),
  );
  assert.equal(proposal.recommendation, "create", "the floor stands");
  assert.equal(proposal.targetSeshId, null);
  assert.equal(proposal.refusals.length, 1);
  assert.equal(proposal.refusals[0]?.axis, "routing");
  assert.match(String(proposal.refusals[0]?.detail), /less cautious/);
});

test("advice must name the snapshot it answers, and the right one", (t) => {
  const { intake } = openFixture(t);
  // Advice with no snapshot at all.
  assert.throws(
    () =>
      intake.propose("local:1", {
        projectId: "project",
        idempotencyKey: "key-1",
        intent: "Migrate the deployment pipeline",
        advice: advice(),
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "invalid_input" &&
      /must name the situational snapshot/.test(error.message),
  );
  // An id without its digest, and a digest without its id.
  for (const partial of [
    { contextId },
    { contextDigest },
    { contextId, contextDigest: "not-hex" },
  ]) {
    assert.throws(
      () =>
        intake.propose("local:1", {
          projectId: "project",
          idempotencyKey: "key-1",
          intent: "Migrate the deployment pipeline",
          ...partial,
        }),
      (error: unknown) =>
        error instanceof ConductorError && error.code === "invalid_input",
      JSON.stringify(partial),
    );
  }
  // Advice about a different snapshot than the one named.
  assert.throws(
    () =>
      intake.propose(
        "local:1",
        base({
          advice: {
            ...(advice() as Record<string, unknown>),
            contextDigest: "c".repeat(64),
          },
        }),
      ),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "context_mismatch",
  );
});

test("replaying a key with different advice is a conflict, not a swap", (t) => {
  const { intake } = openFixture(t);
  const first = intake.propose(
    "local:1",
    base({ advice: advice({ risks: ["One."] }) }),
  );
  // The identical request replays.
  const replay = intake.propose(
    "local:1",
    base({ advice: advice({ risks: ["One."] }) }),
  );
  assert.equal(replay.replayed, true);
  assert.equal(replay.proposal.proposalId, first.proposal.proposalId);
  // Different advice under the same key is refused rather than swapped in.
  assert.throws(
    () =>
      intake.propose(
        "local:1",
        base({ advice: advice({ risks: ["Something else."] }) }),
      ),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "idempotency_conflict",
  );
});

test("advice that exceeds authority is refused before anything is recorded", (t) => {
  const { intake, db } = openFixture(t);
  const packed = (suggestion: Record<string, unknown>) =>
    base({
      advice: advice(suggestion),
      authorizedScope: [{ path: "src", access: "write" as const }],
    });
  for (const [what, suggestion, reason] of [
    [
      "invented Session",
      { routing: { outcome: "attach", seshId: "nope", reason: "x" } },
      "unknown_sesh",
    ],
    [
      "scope outside authority",
      { scope: [{ path: "infra", access: "write" }] },
      "scope_not_authorized",
    ],
    ["unexpected field", { override: true }, "unexpected_field"],
  ] as [string, Record<string, unknown>, string][]) {
    assert.throws(
      () => intake.propose("local:1", packed(suggestion)),
      (error: unknown) =>
        error instanceof ConductorError && error.reason === reason,
      `${what} must be refused as ${reason}`,
    );
  }
  assert.equal(
    Object.values(
      db.prepare("SELECT count(*) FROM conductor_proposals").get() ?? {},
    )[0],
    0,
    "a refused envelope records no proposal",
  );
});

test("a confirmed advised proposal still creates exactly one Session and goal", (t) => {
  const { intake, counts } = openFixture(t);
  const { proposal } = intake.propose(
    "local:1",
    base({
      intent: "Migrate the deployment pipeline to a new runner",
      advice: advice({
        risks: ["Watch the runner image."],
        roles: ["backend"],
      }),
    }),
  );
  assert.equal(proposal.confirmable, true);
  const outcome = intake.confirm("local:1", {
    projectId: "project",
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "confirm-1",
    decision: "confirm",
  });
  assert.equal(outcome.action, "create");
  assert.equal(outcome.dispatched, false);
  assert.deepEqual(counts(), { seshes: 1, goals: 1 });
  // The goal recorded is the user's text, whatever the advisor restated.
  assert.equal(
    outcome.goal?.intent,
    "Migrate the deployment pipeline to a new runner",
  );
});
