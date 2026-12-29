import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { openStore, sqliteRouting } from "@flock/store";
import {
  observeUsage,
  routingService,
  RoutingError,
  type ProviderCapability,
  type RoutePolicy,
  type RunSnapshot,
} from "@flock/runtime";
import type { DatabaseSync } from "node:sqlite";

const bases: string[] = [];

after(async () => {
  for (const base of bases) await rm(base, { recursive: true, force: true });
});

function capability(
  overrides: Partial<ProviderCapability> = {},
): ProviderCapability {
  return {
    instanceId: "claude-a",
    driver: "claude",
    auth: "authenticated",
    subscription: "confirmed",
    available: true,
    models: ["sonnet", "opus"],
    supervised: true,
    ...overrides,
  };
}

function policy(overrides: Partial<RoutePolicy> = {}): RoutePolicy {
  return {
    allowedInstances: ["claude-a", "claude-b", "codex-a"],
    models: {
      sonnet: { efforts: ["low", "medium"] },
      opus: { efforts: ["medium", "high"] },
    },
    accounts: {
      "claude-a": "acct-anthropic",
      "claude-b": "acct-anthropic",
      "codex-a": "acct-openai",
    },
    fallback: "none",
    crossAccount: false,
    ...overrides,
  };
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    "/tmp/p",
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Routing fixture", "2026-12-28T00:00:00.000Z");
}

async function harness(caps: ProviderCapability[]) {
  const path = await mkdtemp(join(tmpdir(), "flock-routing-"));
  bases.push(path);
  const db = openStore(join(path, "store.db"));
  seed(db);
  let reads = 0;
  const service = routingService(
    sqliteRouting(db),
    async () => {
      reads += 1;
      return caps;
    },
    () => new Date("2026-12-28T12:00:00.000Z"),
  );
  return { db, service, reads: () => reads };
}

const ask = { projectId: "p", seshId: "s", model: "sonnet" } as const;

test("a ready instance is routed to and the binding is recorded", async () => {
  const { service } = await harness([
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "claude-b" }),
  ]);
  const decision = await service.route({
    ...ask,
    effort: "medium",
    policy: policy(),
  });
  assert.equal(decision.outcome, "route");
  assert.equal(decision.instanceId, "claude-a");
  assert.equal(decision.accountId, "acct-anthropic");
  assert.equal(decision.effort, "medium");
  assert.equal(decision.handoff, null);

  const bound = service.binding("p", "s");
  assert.equal(bound.seq, 1);
  assert.equal(bound.instanceId, "claude-a");
  assert.equal(bound.reason, "initial routing");
});

test("candidate order is the policy's order, so routing is deterministic", async () => {
  const caps = [capability({ instanceId: "claude-b" }), capability()];
  const { service } = await harness(caps);
  const first = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-b", "claude-a"] }),
  });
  assert.equal(first.instanceId, "claude-b");
  assert.deepEqual(
    first.considered.map((item) => item.instanceId),
    ["claude-b", "claude-a"],
  );
});

test("an unauthenticated provider blocks and is never substituted", async () => {
  const { service } = await harness([
    capability({ instanceId: "claude-a", auth: "unauthenticated" }),
  ]);
  const decision = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a"],
      accounts: { "claude-a": "acct-anthropic" },
    }),
  });
  assert.equal(decision.outcome, "blocked");
  assert.equal(decision.reason, "auth_required");
  assert.equal(decision.instanceId, null);
  assert.throws(
    () => service.binding("p", "s"),
    (error: unknown) =>
      error instanceof RoutingError && error.code === "not_found",
  );
});

test("a blocked provider is never replaced by a ready sibling", async () => {
  // The central rule: an unwell provider is an explicit block, not a reason to
  // send the work somewhere else. A ready sibling must change nothing.
  for (const [broken, expected] of [
    [
      capability({ instanceId: "claude-a", auth: "unauthenticated" }),
      "auth_required",
    ],
    [capability({ instanceId: "claude-a", available: false }), "unavailable"],
    [capability({ instanceId: "claude-a", supervised: false }), "unavailable"],
    [capability({ instanceId: "claude-a", auth: "unknown" }), "unknown"],
    [capability({ instanceId: "claude-a", supervised: null }), "unknown"],
  ] as const) {
    const { service } = await harness([
      broken,
      capability({ instanceId: "claude-b" }),
    ]);
    const decision = await service.route({
      ...ask,
      effort: "low",
      // A fallback is permitted, and it still must not apply: fallback covers
      // a quota block, not a broken or unverified provider.
      policy: policy({
        allowedInstances: ["claude-a", "claude-b"],
        fallback: "any_permitted",
      }),
    });
    assert.equal(decision.outcome, "blocked", `${expected} must block`);
    assert.equal(decision.reason, expected);
    assert.equal(decision.instanceId, null);
    assert.equal(decision.considered[1]?.health, "ready");
    assert.throws(() => service.binding("p", "s"));
  }
});

test("a Sesh whose instance stops offering the model is not rebilled", async () => {
  // claude-a drops the model, so the preferred instance becomes the first that
  // still offers it. That one is on another account, and mixing was not
  // permitted, so the work is blocked rather than quietly rebilled.
  const { service } = await harness([
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "codex-a", driver: "codex" }),
  ]);
  const settings = {
    allowedInstances: ["codex-a", "claude-a"],
    fallback: "any_permitted" as const,
  };
  const first = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ ...settings, allowedInstances: ["claude-a", "codex-a"] }),
  });
  assert.equal(first.accountId, "acct-anthropic");

  const dropped = await harness([
    capability({ instanceId: "claude-a", models: ["opus"] }),
    capability({ instanceId: "codex-a", driver: "codex" }),
  ]);
  // Rebind the same Sesh in the new harness to reproduce the sequence.
  await dropped.service.route({
    projectId: "p",
    seshId: "s",
    model: "opus",
    effort: "high",
    policy: policy({ ...settings, allowedInstances: ["claude-a", "codex-a"] }),
  });
  const blocked = await dropped.service.route({
    ...ask,
    effort: "low",
    policy: policy(settings),
  });
  assert.equal(blocked.outcome, "blocked");
  assert.equal(blocked.reason, "mixed_billing");
  assert.equal(blocked.instanceId, null);
  // The Sesh keeps the binding it had; nothing was recorded against the
  // other account.
  assert.equal(dropped.service.binding("p", "s").accountId, "acct-anthropic");
});

test("unknown status is never read as ready", async () => {
  for (const unknown of [
    capability({ auth: "unknown" }),
    capability({ supervised: null }),
  ]) {
    const { service } = await harness([unknown]);
    const decision = await service.route({
      ...ask,
      effort: "low",
      policy: policy({
        allowedInstances: ["claude-a"],
        accounts: { "claude-a": "acct-anthropic" },
      }),
    });
    assert.equal(decision.outcome, "blocked");
    assert.equal(decision.reason, "unknown");
    assert.equal(decision.considered[0]?.health, "unknown");
  }
});

test("an instance the provider did not report is unknown, not absent", async () => {
  const { service } = await harness([]);
  const states = await service.survey(
    policy({
      allowedInstances: ["claude-a"],
      accounts: { "claude-a": "acct-anthropic" },
    }),
  );
  assert.equal(states.length, 1);
  assert.equal(states[0]?.health, "unknown");
  assert.match(states[0]?.reason ?? "", /did not report/);
});

test("an unsupervised provider is unavailable", async () => {
  const { service } = await harness([capability({ supervised: false })]);
  const decision = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a"],
      accounts: { "claude-a": "acct-anthropic" },
    }),
  });
  assert.equal(decision.outcome, "blocked");
  assert.equal(decision.reason, "unavailable");
});

test("a quota block pauses rather than moving the work", async () => {
  const { service } = await harness([
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "claude-b" }),
  ]);
  const decision = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-a"] }),
    quota: {
      "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: true },
    },
  });
  assert.equal(decision.outcome, "pause");
  assert.equal(decision.reason, "quota");
  assert.equal(decision.instanceId, "claude-a");
  assert.equal(decision.quota?.resetAt, "2026-12-28T18:00:00.000Z");
  assert.equal(decision.quota?.autoResume, true);
  // Nothing was bound: a pause is not a route.
  assert.throws(() => service.binding("p", "s"));
});

test("a quota block pauses even when another instance is free, unless fallback was permitted", async () => {
  const caps = [
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "claude-b" }),
  ];
  const quota = {
    "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: false },
  };

  const strict = await harness(caps);
  const paused = await strict.service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-a", "claude-b"] }),
    quota,
  });
  assert.equal(paused.outcome, "pause");
  assert.equal(paused.reason, "quota");

  const permitted = await harness(caps);
  const moved = await permitted.service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a", "claude-b"],
      fallback: "same_account",
    }),
    quota,
  });
  assert.equal(moved.outcome, "route");
  assert.equal(moved.reason, "permitted_fallback");
  assert.equal(moved.instanceId, "claude-b");
  assert.equal(moved.accountId, "acct-anthropic");
});

test("same-account fallback never crosses to another account", async () => {
  const { service } = await harness([
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "codex-a", driver: "codex" }),
  ]);
  const decision = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a", "codex-a"],
      fallback: "same_account",
    }),
    quota: {
      "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: false },
    },
  });
  assert.equal(decision.outcome, "pause");
  assert.equal(decision.reason, "quota");
  assert.equal(decision.accountId, "acct-anthropic");
});

test("any_permitted fallback crosses accounts only with crossAccount", async () => {
  const caps = [
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "codex-a", driver: "codex" }),
  ];
  const quota = {
    "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: false },
  };
  const base = {
    allowedInstances: ["claude-a", "codex-a"],
    fallback: "any_permitted" as const,
  };
  // With no prior binding there is no account to mix with, so the explicit
  // any_permitted setting is the user's permission and the move is allowed.
  const fresh = await harness(caps);
  const moved = await fresh.service.route({
    ...ask,
    effort: "low",
    policy: policy(base),
    quota,
  });
  assert.equal(moved.outcome, "route");
  assert.equal(moved.instanceId, "codex-a");
  assert.equal(moved.accountId, "acct-openai");
});

test("a Sesh bound to one account is not moved to another (no mixed billing)", async () => {
  const caps = [
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "codex-a", driver: "codex" }),
  ];
  const { service } = await harness(caps);
  const first = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-a", "codex-a"] }),
  });
  assert.equal(first.accountId, "acct-anthropic");

  // claude-a is now quota blocked and fallback is permitted, but the Sesh is
  // already billed to acct-anthropic and mixing was not permitted.
  const blocked = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a", "codex-a"],
      fallback: "any_permitted",
    }),
    quota: {
      "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: false },
    },
  });
  assert.equal(blocked.outcome, "pause");
  assert.equal(blocked.reason, "quota");

  // With explicit permission the same request crosses accounts and records it.
  const allowed = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a", "codex-a"],
      fallback: "any_permitted",
      crossAccount: true,
    }),
    quota: {
      "claude-a": { resetAt: "2026-12-28T18:00:00.000Z", autoResume: false },
    },
  });
  assert.equal(allowed.outcome, "route");
  assert.equal(allowed.accountId, "acct-openai");
});

test("a Sesh stays where it is when its instance is still ready", async () => {
  const caps = [
    capability({ instanceId: "claude-b" }),
    capability({ instanceId: "claude-a" }),
  ];
  const { service } = await harness(caps);
  await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-b", "claude-a"] }),
  });
  // Now claude-a is listed first, but the Sesh does not migrate for nothing.
  const again = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-a", "claude-b"] }),
  });
  assert.equal(again.instanceId, "claude-b");
  assert.equal(again.handoff, null);
  assert.equal(service.history("p", "s").length, 1);
});

test("a handoff is reported and never claims a resumable thread", async () => {
  const caps = [
    capability({ instanceId: "claude-a" }),
    capability({ instanceId: "claude-b" }),
  ];
  const { service } = await harness(caps);
  await service.route({ ...ask, effort: "low", policy: policy() });

  // Same instance, different model: a new native thread is still required.
  const remodelled = await service.route({
    projectId: "p",
    seshId: "s",
    model: "opus",
    effort: "high",
    policy: policy(),
  });
  assert.equal(remodelled.outcome, "route");
  assert.equal(remodelled.handoff?.resumable, false);
  assert.equal(remodelled.handoff?.fromModel, "sonnet");
  assert.equal(remodelled.handoff?.toModel, "opus");
  assert.match(remodelled.handoff?.reason ?? "", /model changed/);

  // Different instance: the native thread cannot be resumed at all.
  const moved = await service.route({
    ...ask,
    effort: "low",
    policy: policy({ allowedInstances: ["claude-b"] }),
  });
  assert.equal(moved.handoff?.fromInstanceId, "claude-a");
  assert.equal(moved.handoff?.toInstanceId, "claude-b");
  assert.equal(moved.handoff?.resumable, false);
  assert.match(moved.handoff?.reason ?? "", /cannot be resumed/);

  const history = service.history("p", "s");
  assert.deepEqual(
    history.map((item) => [item.seq, item.instanceId, item.model]),
    [
      [1, "claude-a", "sonnet"],
      [2, "claude-a", "opus"],
      [3, "claude-b", "sonnet"],
    ],
  );
});

test("a model or effort the policy did not permit is refused", async () => {
  const { service } = await harness([capability()]);
  await assert.rejects(
    () =>
      service.route({
        ...ask,
        model: "haiku",
        effort: "low",
        policy: policy(),
      }),
    (error: unknown) =>
      error instanceof RoutingError && error.reason === "model_not_permitted",
  );
  await assert.rejects(
    () => service.route({ ...ask, effort: "high", policy: policy() }),
    (error: unknown) =>
      error instanceof RoutingError && error.reason === "effort_not_permitted",
  );
});

test("a ready instance that does not offer the model is not chosen", async () => {
  const { service } = await harness([
    capability({ instanceId: "claude-a", models: ["opus"] }),
    capability({ instanceId: "claude-b", models: ["sonnet"] }),
  ]);
  const decision = await service.route({
    ...ask,
    effort: "low",
    policy: policy(),
  });
  assert.equal(decision.instanceId, "claude-b");
  assert.match(decision.considered[0]?.reason ?? "", /does not offer model/);

  const none = await harness([capability({ models: ["opus"] })]);
  const blocked = await none.service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a"],
      accounts: { "claude-a": "acct-anthropic" },
    }),
  });
  assert.equal(blocked.outcome, "blocked");
  assert.equal(blocked.reason, "model_unavailable");
});

test("a malformed policy is refused", async () => {
  const { service } = await harness([capability()]);
  const cases: Array<[Partial<RoutePolicy>, RegExp]> = [
    [{ allowedInstances: [] }, /permitted/],
    [{ allowedInstances: ["claude-a", "claude-a"] }, /once/],
    [{ accounts: {} }, /billing account/],
    [{ models: { sonnet: { efforts: [] } } }, /effort levels/],
    [{ fallback: "whatever" as RoutePolicy["fallback"] }, /fallback/],
    [{ crossAccount: 1 as unknown as boolean }, /explicitly/],
  ];
  for (const [override, message] of cases) {
    await assert.rejects(
      () => service.route({ ...ask, effort: "low", policy: policy(override) }),
      (error: unknown) =>
        error instanceof RoutingError &&
        error.code === "invalid_input" &&
        message.test(error.message),
    );
  }
  await assert.rejects(
    () =>
      service.route({
        ...ask,
        effort: "enormous" as "high",
        policy: policy(),
      }),
    (error: unknown) =>
      error instanceof RoutingError && error.code === "invalid_input",
  );
});

test("an unreadable quota reset time keeps the block (BUG-013)", async () => {
  // resetAt is provider output and therefore untrusted. Garbage must not read
  // as "the block has cleared".
  for (const resetAt of ["1", "soon", "", "2026-12-28T18:00:00Z"]) {
    const { service } = await harness([capability()]);
    const decision = await service.route({
      ...ask,
      effort: "low",
      policy: policy({
        allowedInstances: ["claude-a"],
        accounts: { "claude-a": "acct-anthropic" },
      }),
      quota: { "claude-a": { resetAt, autoResume: true } },
    });
    assert.equal(
      decision.outcome,
      "pause",
      `resetAt ${JSON.stringify(resetAt)}`,
    );
    assert.equal(decision.reason, "quota");
    assert.throws(() => service.binding("p", "s"));
  }
  // A reset time that has genuinely passed does clear the block.
  const { service } = await harness([capability()]);
  const cleared = await service.route({
    ...ask,
    effort: "low",
    policy: policy({
      allowedInstances: ["claude-a"],
      accounts: { "claude-a": "acct-anthropic" },
    }),
    quota: {
      "claude-a": { resetAt: "2026-12-28T06:00:00.000Z", autoResume: true },
    },
  });
  assert.equal(cleared.outcome, "route");
});

test("a model named after an Object member is still not permitted (BUG-014)", async () => {
  const { service } = await harness([
    capability({ models: ["sonnet", "constructor", "toString"] }),
  ]);
  for (const model of ["constructor", "toString", "hasOwnProperty"]) {
    await assert.rejects(
      () => service.route({ ...ask, model, effort: "low", policy: policy() }),
      (error: unknown) =>
        error instanceof RoutingError && error.reason === "model_not_permitted",
      `model ${model}`,
    );
  }
  // The same applies to the account map.
  await assert.rejects(
    () =>
      service.route({
        ...ask,
        effort: "low",
        policy: policy({
          allowedInstances: ["constructor"],
          accounts: {},
        }),
      }),
    (error: unknown) =>
      error instanceof RoutingError && error.code === "invalid_input",
  );
});

test("unreported usage stays unknown and is never counted as zero", () => {
  const snapshot = (usage: RunSnapshot["usage"]): RunSnapshot =>
    ({
      ref: {
        environmentId: "e",
        projectId: "p",
        instanceId: "claude-a",
        threadId: "t",
        runId: "r",
      },
      status: "running",
      nativeThreadId: null,
      nativeTurnId: null,
      model: "sonnet",
      usage,
      quota: null,
      approvals: [],
    }) satisfies RunSnapshot;

  const absent = observeUsage(snapshot(null));
  assert.equal(absent.complete, false);
  assert.equal(absent.totalTokens, null);
  assert.deepEqual(absent.unknown, [
    "inputTokens",
    "cachedInputTokens",
    "outputTokens",
    "reasoningOutputTokens",
  ]);
  assert.equal(absent.inputTokens, null);

  const partial = observeUsage(
    snapshot({
      inputTokens: 100,
      cachedInputTokens: null,
      outputTokens: 20,
      reasoningOutputTokens: null,
    }),
  );
  assert.equal(partial.complete, false);
  // A partial count never becomes a total by treating the gaps as zero.
  assert.equal(partial.totalTokens, null);
  assert.deepEqual(partial.unknown, [
    "cachedInputTokens",
    "reasoningOutputTokens",
  ]);
  assert.equal(partial.inputTokens, 100);

  const full = observeUsage(
    snapshot({
      inputTokens: 100,
      cachedInputTokens: 10,
      outputTokens: 20,
      reasoningOutputTokens: 5,
    }),
  );
  assert.equal(full.complete, true);
  assert.equal(full.totalTokens, 135);
  assert.deepEqual(full.unknown, []);
});

test("the store refuses to rewrite or forget a binding", async () => {
  const { db, service } = await harness([capability()]);
  await service.route({ ...ask, effort: "low", policy: policy() });
  assert.throws(
    () => db.prepare("UPDATE provider_bindings SET account_id = 'other'").run(),
    /never rewritten/,
  );
  assert.throws(
    () => db.prepare("DELETE FROM provider_bindings").run(),
    /history is retained/,
  );
});
