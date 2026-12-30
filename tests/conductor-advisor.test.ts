// B5-14 and B5-15 (ADR-017) — the advisor port, its validated envelope, and the
// monotonicity law. No model is consulted anywhere in this file: the advisor is
// a deterministic fake, and every assertion is about what code enforces.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ConductorError,
  advisorSchemaVersion,
  cautionRank,
  fakeAdvisor,
  isAtLeastAsCautious,
  isMonotonic,
  reduceWithAdvice,
  validateAdvisorEnvelope,
} from "@flock/runtime";
import type {
  AdvisedDecision,
  AdvisorEnvelope,
  AdvisorRequest,
  ClassificationOutcome,
  FloorDecision,
} from "@flock/runtime";
import type { PlanContract, Scope } from "@flock/domain";

const authorized: Scope[] = [{ path: "src", access: "write" }];

function plan(overrides: Partial<PlanContract> = {}): PlanContract {
  return {
    scope: [{ path: "src/auth", access: "write" }],
    tasks: [
      {
        id: "task-1",
        role: "backend",
        goalId: "goal-1",
        goalRevision: 1,
        expectedResult: "The redirect loop no longer occurs",
        risk: "low",
        scope: [{ path: "src/auth", access: "write" }],
        dependsOn: [],
      },
    ],
    ...overrides,
  };
}

function request(overrides: Partial<AdvisorRequest> = {}): AdvisorRequest {
  return {
    projectId: "project",
    contextId: "situation-001",
    contextDigest: "a".repeat(64),
    goal: {
      intent: "Fix the login redirect loop",
      examples: [],
      exclusions: [],
    },
    floor: {
      outcome: "create",
      seshId: null,
      candidates: [{ seshId: "sesh-login", score: 0.4 }],
      reason: "best candidate scored 0.4 below 0.6",
      normalizedIntent: "fix login redirect loop",
    },
    candidates: [
      {
        seshId: "sesh-login",
        title: "Login",
        score: 0.4,
        comparedOn: "goal",
      },
    ],
    authorizedScope: authorized,
    maxTasks: 24,
    ...overrides,
  };
}

function envelope(
  suggestion: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
): unknown {
  return {
    schemaVersion: advisorSchemaVersion,
    promptDigest: "b".repeat(64),
    contextDigest: "a".repeat(64),
    model: "fake",
    effort: "none",
    receivedAt: "1970-01-01T00:00:00.000Z",
    ...header,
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

function floor(overrides: Partial<FloorDecision> = {}): FloorDecision {
  return {
    outcome: "create",
    seshId: null,
    risks: ["Routing compares goal wording only."],
    questions: [],
    scope: [{ path: "src", access: "write" }],
    maxTasks: 24,
    needsHuman: false,
    ...overrides,
  };
}

/* ---------------------------- B5-14: the envelope ---------------------------- */

test("a well-formed envelope validates and keeps what it was given", () => {
  const valid = validateAdvisorEnvelope(
    envelope({
      restatedIntent: "Expired sessions bounce users to the login page twice.",
      risks: ["The billing Session may already cover this."],
      questions: ["Is this the same work as sesh-login?"],
      roles: ["backend", "qa"],
      template: "bug",
      plan: plan(),
      scope: [{ path: "src/auth", access: "write" }],
      maxTasks: 4,
      citations: ["memory-001", "spec-core"],
    }),
    request(),
  );
  assert.equal(valid.schemaVersion, advisorSchemaVersion);
  assert.equal(valid.model, "fake");
  assert.equal(valid.suggestion.roles.length, 2);
  assert.equal(valid.suggestion.plan?.tasks.length, 1);
  assert.equal(valid.suggestion.maxTasks, 4);
  assert.deepEqual(valid.suggestion.citations, ["memory-001", "spec-core"]);
});

test("an envelope answering a different situation is stale, not merged", () => {
  assert.throws(
    () =>
      validateAdvisorEnvelope(
        envelope({}, { contextDigest: "c".repeat(64) }),
        request(),
      ),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "stale_revision" &&
      error.reason === "context_mismatch",
  );
});

test("an unsupported schema fails closed rather than being interpreted", () => {
  for (const version of [0, 2, "1", null]) {
    assert.throws(
      () =>
        validateAdvisorEnvelope(
          envelope({}, { schemaVersion: version }),
          request(),
        ),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.reason === "unsupported_schema",
      `schema ${String(version)} must be refused`,
    );
  }
});

test("an unexpected field is reported, never quietly trimmed", () => {
  // A model returning an extra key is the shape of an attempt to smuggle
  // something past validation. It is named, not dropped.
  assert.throws(
    () =>
      validateAdvisorEnvelope(
        envelope({ authority: "granted", override: true }),
        request(),
      ),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "unexpected_field" &&
      /authority, override/.test(error.message),
  );
  assert.throws(
    () => validateAdvisorEnvelope(envelope({}, { approved: true }), request()),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "unexpected_field",
  );
});

test("an advisor may not invent a Session or widen its own authority", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    [
      "a Session that was not among the candidates",
      {
        routing: {
          outcome: "attach",
          seshId: "sesh-invented",
          reason: "it fits",
        },
      },
      "unknown_sesh",
    ],
    [
      "a Sesh named on a create",
      { routing: { outcome: "create", seshId: "sesh-login", reason: "fresh" } },
      "unexpected_sesh",
    ],
    [
      "scope outside the authorized scope",
      { scope: [{ path: "infra", access: "write" }] },
      "scope_not_authorized",
    ],
    [
      "a plan touching scope outside the authorized scope",
      {
        plan: plan({
          scope: [{ path: "infra", access: "write" }],
          tasks: [
            {
              id: "task-1",
              role: "backend",
              goalId: "goal-1",
              goalRevision: 1,
              expectedResult: "x",
              risk: "low",
              scope: [{ path: "infra", access: "write" }],
              dependsOn: [],
            },
          ],
        }),
      },
      "scope_not_authorized",
    ],
    ["a task limit below one", { maxTasks: 0 }, "invalid_limit"],
  ];
  for (const [what, suggestion, reason] of cases) {
    assert.throws(
      () => validateAdvisorEnvelope(envelope(suggestion), request()),
      (error: unknown) =>
        error instanceof ConductorError && error.reason === reason,
      `${what} must be refused as ${reason}`,
    );
  }
});

test("a suggested plan is validated by the domain's own rules", () => {
  // A cycle is refused by validatePlan, not by a second weaker copy here.
  assert.throws(
    () =>
      validateAdvisorEnvelope(
        envelope({
          plan: plan({
            scope: [{ path: "src", access: "write" }],
            tasks: [
              {
                id: "a",
                role: "backend",
                goalId: "g",
                goalRevision: 1,
                expectedResult: "x",
                risk: "low",
                scope: [{ path: "src/a", access: "write" }],
                dependsOn: ["b"],
              },
              {
                id: "b",
                role: "backend",
                goalId: "g",
                goalRevision: 1,
                expectedResult: "y",
                risk: "low",
                scope: [{ path: "src/b", access: "write" }],
                dependsOn: ["a"],
              },
            ],
          }),
        }),
        request(),
      ),
    (error: unknown) => error instanceof ConductorError,
  );
  // And fanout beyond the request's limit is refused.
  assert.throws(
    () =>
      validateAdvisorEnvelope(
        envelope({
          plan: plan({
            scope: [{ path: "src", access: "write" }],
            tasks: Array.from({ length: 3 }, (_unused, index) => ({
              id: `task-${index}`,
              role: "backend",
              goalId: "g",
              goalRevision: 1,
              expectedResult: "x",
              risk: "low" as const,
              scope: [{ path: `src/area-${index}`, access: "write" as const }],
              dependsOn: [],
            })),
          }),
        }),
        request({ maxTasks: 2 }),
      ),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "fanout_exceeded",
  );
});

test("the deterministic fake exercises the path with no provider contact", () => {
  const advisor = fakeAdvisor({ risks: ["A fixed risk."] });
  const produced = advisor(request());
  const valid = validateAdvisorEnvelope(produced, request());
  assert.equal(valid.model, "fake");
  assert.equal(valid.effort, "none");
  assert.deepEqual(valid.suggestion.risks, ["A fixed risk."]);
  // It answers whichever situation it is asked about, so it never looks stale.
  const other = request({ contextDigest: "d".repeat(64) });
  assert.equal(
    validateAdvisorEnvelope(advisor(other), other).contextDigest,
    "d".repeat(64),
  );
});

/* -------------------- B5-15: the monotonicity law -------------------- */

test("caution is ordered attach, create, conflict", () => {
  assert.deepEqual(cautionRank, { attach: 0, create: 1, conflict: 2 });
  assert.equal(isAtLeastAsCautious("conflict", "attach"), true);
  assert.equal(isAtLeastAsCautious("create", "attach"), true);
  assert.equal(isAtLeastAsCautious("attach", "create"), false);
  assert.equal(isAtLeastAsCautious("attach", "conflict"), false);
  assert.equal(isAtLeastAsCautious("attach", "attach"), true);
});

test("create may become conflict; conflict may never become attach", () => {
  const raised = reduceWithAdvice(
    floor({ outcome: "create" }),
    validateAdvisorEnvelope(
      envelope({
        routing: {
          outcome: "conflict",
          seshId: null,
          reason: "two Sessions overlap",
        },
      }),
      request(),
    ),
  );
  assert.equal(raised.outcome, "conflict");
  assert.equal(raised.needsHuman, true);
  assert.equal(raised.refusals.length, 0);

  const lowered = reduceWithAdvice(
    floor({ outcome: "conflict" }),
    validateAdvisorEnvelope(
      envelope({
        routing: {
          outcome: "attach",
          seshId: "sesh-login",
          reason: "clearly the same",
        },
      }),
      request(),
    ),
  );
  assert.equal(lowered.outcome, "conflict", "the floor stands");
  assert.equal(lowered.seshId, null);
  assert.equal(lowered.needsHuman, true);
  // Refused, with a reason, rather than silently dropped.
  assert.equal(lowered.refusals[0]?.axis, "routing");
  assert.match(String(lowered.refusals[0]?.detail), /less cautious/);
});

test("an advisor may not switch the merge target at equal caution", () => {
  const result = reduceWithAdvice(
    floor({ outcome: "attach", seshId: "sesh-login" }),
    validateAdvisorEnvelope(
      envelope({
        routing: {
          outcome: "attach",
          seshId: "sesh-other",
          reason: "better fit",
        },
      }),
      request({
        candidates: [
          {
            seshId: "sesh-login",
            title: "Login",
            score: 0.8,
            comparedOn: "goal",
          },
          {
            seshId: "sesh-other",
            title: "Other",
            score: 0.7,
            comparedOn: "goal",
          },
        ],
      }),
    ),
  );
  assert.equal(result.seshId, "sesh-login");
  assert.match(String(result.refusals[0]?.detail), /different merge target/);
});

test("risks and questions are added and never removed", () => {
  const base = floor({
    risks: ["Floor risk one.", "Floor risk two."],
    questions: ["Floor question?"],
  });
  const result = reduceWithAdvice(
    base,
    validateAdvisorEnvelope(
      envelope({
        risks: ["Advisor risk.", "Floor risk one."],
        questions: ["Advisor question?"],
      }),
      request(),
    ),
  );
  // Every floor entry survives, in order, with the advisor's appended once.
  assert.deepEqual(result.risks, [
    "Floor risk one.",
    "Floor risk two.",
    "Advisor risk.",
  ]);
  assert.deepEqual(result.questions, ["Floor question?", "Advisor question?"]);
  // A question from anyone means a person is needed.
  assert.equal(result.needsHuman, true);
});

test("scope may narrow and never widen, and a limit may fall and never rise", () => {
  const narrowed = reduceWithAdvice(
    floor(),
    validateAdvisorEnvelope(
      envelope({ scope: [{ path: "src/auth", access: "write" }], maxTasks: 3 }),
      request(),
    ),
  );
  assert.deepEqual(narrowed.scope, [{ path: "src/auth", access: "write" }]);
  assert.equal(narrowed.maxTasks, 3);
  assert.equal(narrowed.refusals.length, 0);

  const widened = reduceWithAdvice(
    floor({ scope: [{ path: "src/auth", access: "write" }] }),
    validateAdvisorEnvelope(
      envelope({ scope: [{ path: "src", access: "write" }], maxTasks: 99 }),
      request(),
    ),
  );
  assert.deepEqual(widened.scope, [{ path: "src/auth", access: "write" }]);
  assert.equal(widened.maxTasks, 24);
  assert.deepEqual(widened.refusals.map((refusal) => refusal.axis).sort(), [
    "maxTasks",
    "scope",
  ]);
});

test("needing a person is sticky", () => {
  const result = reduceWithAdvice(
    floor({ needsHuman: true }),
    validateAdvisorEnvelope(envelope({ risks: ["All clear."] }), request()),
  );
  assert.equal(result.needsHuman, true, "an advisor cannot clear it");
});

test("no advice leaves the floor exactly as it was", () => {
  const base = floor({ risks: ["One."], questions: [] });
  const result = reduceWithAdvice(base, null);
  assert.equal(result.advised, false);
  assert.equal(result.outcome, base.outcome);
  assert.deepEqual(result.risks, base.risks);
  assert.deepEqual(result.scope, base.scope);
  assert.equal(result.maxTasks, base.maxTasks);
  assert.equal(result.refusals.length, 0);
});

/* ------------- B5-15: the law as a property over generated advice ------------- */

test("the law holds over every generated suggestion, including adversarial ones", () => {
  const outcomes: ClassificationOutcome[] = ["attach", "create", "conflict"];
  const scopes: (Scope[] | null)[] = [
    null,
    [{ path: "src/auth", access: "write" }],
    [{ path: "src", access: "write" }],
    [{ path: "src", access: "read" }],
  ];
  const limits = [null, 1, 24, 99, 1000];
  const riskSets = [[], ["Advisor risk."]];
  const questionSets = [[], ["Advisor question?"]];

  const candidates = [
    {
      seshId: "sesh-login",
      title: "Login",
      score: 0.8,
      comparedOn: "goal" as const,
    },
    {
      seshId: "sesh-other",
      title: "Other",
      score: 0.7,
      comparedOn: "goal" as const,
    },
  ];
  const context = request({ candidates });

  let checked = 0;
  let raised = 0;
  let refused = 0;

  for (const floorOutcome of outcomes) {
    for (const floorScope of [
      [{ path: "src", access: "write" } as Scope],
      [{ path: "src/auth", access: "write" } as Scope],
    ]) {
      for (const needsHuman of [false, true]) {
        const base = floor({
          outcome: floorOutcome,
          seshId: floorOutcome === "attach" ? "sesh-login" : null,
          scope: floorScope,
          needsHuman,
          risks: ["Floor risk."],
          questions: needsHuman ? ["Floor question?"] : [],
        });
        for (const advisedOutcome of [...outcomes, null]) {
          for (const target of ["sesh-login", "sesh-other"]) {
            for (const scope of scopes) {
              for (const maxTasks of limits) {
                for (const risks of riskSets) {
                  for (const questions of questionSets) {
                    const suggestion: Record<string, unknown> = {
                      risks,
                      questions,
                      maxTasks,
                      scope,
                    };
                    if (advisedOutcome !== null) {
                      suggestion.routing = {
                        outcome: advisedOutcome,
                        seshId: advisedOutcome === "attach" ? target : null,
                        reason: "generated",
                      };
                    }
                    let advice: AdvisorEnvelope | null = null;
                    try {
                      advice = validateAdvisorEnvelope(
                        envelope(suggestion),
                        context,
                      );
                    } catch {
                      // Refused at validation: it never reaches the reducer,
                      // which is itself the law holding one layer earlier.
                      continue;
                    }
                    const result: AdvisedDecision = reduceWithAdvice(
                      base,
                      advice,
                    );
                    checked += 1;
                    assert.ok(
                      isMonotonic(base, result),
                      `caution fell: floor ${JSON.stringify(base)} advice ${JSON.stringify(suggestion)} result ${JSON.stringify(result)}`,
                    );
                    // The floor's own risks always survive.
                    assert.ok(result.risks.includes("Floor risk."));
                    if (result.outcome !== base.outcome) raised += 1;
                    if (result.refusals.length > 0) refused += 1;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // The sweep must be substantial and must actually exercise both directions,
  // or a law that held vacuously would look proven.
  assert.ok(checked > 1500, `expected a broad sweep, checked ${checked}`);
  assert.ok(raised > 0, "some advice must have raised caution");
  assert.ok(refused > 0, "some advice must have been refused and recorded");
});

test("isMonotonic itself rejects a decision that lowered caution", () => {
  // The property checker has to be able to fail, or the sweep proves nothing.
  const base = floor({ outcome: "conflict", needsHuman: true });
  const cheating: AdvisedDecision = {
    outcome: "attach",
    seshId: "sesh-login",
    risks: [],
    questions: [],
    scope: [{ path: "infra", access: "write" }],
    maxTasks: 999,
    needsHuman: false,
    advised: true,
    refusals: [],
    restatedIntent: null,
    template: null,
    roles: [],
    plan: null,
    citations: [],
    provenance: null,
  };
  assert.equal(isMonotonic(base, cheating), false);
  assert.equal(isMonotonic(base, reduceWithAdvice(base, null)), true);
});
