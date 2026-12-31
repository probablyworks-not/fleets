import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coreResultMatches,
  decodeCoreRequest,
  createCoreBridge,
} from "../src/host/core-workspace.mts";
const projectId = "11111111-1111-1111-1111-111111111111",
  sessionId = "22222222-2222-2222-2222-222222222222",
  foreign = "33333333-3333-3333-3333-333333333333";
test("core bridge limits operations, fields, scopes, nesting and arbitrary command authority", () => {
  const base = { projectId, sessionId, operation: "team.status", input: {} };
  assert.ok(decodeCoreRequest(base));
  for (const change of [
    { operation: "shell" },
    { input: { projectId: foreign } },
    { input: { actor: "root" } },
    { input: { command: "rm" } },
    { sessionId: "" },
    { extra: true },
  ])
    assert.equal(decodeCoreRequest({ ...base, ...change }), undefined);
  for (const scope of [
    { kind: "project", projectId: foreign },
    { kind: "global", projectId },
    { kind: "sesh", projectId, seshId: foreign },
    { kind: "agent", projectId, role: "" },
  ])
    assert.equal(
      decodeCoreRequest({
        ...base,
        operation: "memory.get",
        input: { scope, memoryId: foreign },
      }),
      undefined,
    );
  assert.ok(
    decodeCoreRequest({
      ...base,
      operation: "memory.get",
      input: { scope: { kind: "project", projectId }, memoryId: foreign },
    }),
  );
  let nested: object = {};
  for (let i = 0; i < 20; i++) nested = { entry: nested };
  assert.equal(
    decodeCoreRequest({
      ...base,
      operation: "atlas.propose",
      input: { entry: nested },
    }),
    undefined,
  );
});
test("core bridge checks scope before dispatch, refuses foreign responses and never retries a lost mutation", async () => {
  let calls = 0;
  const bridge = createCoreBridge(
    async () => {
      calls++;
      return { ok: true, result: { projectId: foreign } };
    },
    async () => ({ ok: true, result: null }),
  );
  const r = await bridge({
    projectId,
    sessionId,
    operation: "agent.list",
    input: {},
  });
  assert.equal(r.ok, false);
  assert.equal(calls, 1);
  const denied = createCoreBridge(
    async () => {
      calls++;
      return { ok: true, result: {} };
    },
    async () => ({
      ok: false,
      error: { code: "outside_scope", message: "foreign" },
    }),
  );
  assert.equal(
    (await denied({ projectId, sessionId, operation: "agent.list", input: {} }))
      .ok,
    false,
  );
  assert.equal(calls, 1);
  const lost = createCoreBridge(
    async () => {
      calls++;
      throw Error("lost");
    },
    async () => ({ ok: true, result: null }),
  );
  await assert.rejects(
    lost({
      projectId,
      sessionId,
      operation: "agent.disable",
      input: {
        agentId: foreign,
        expectedRevision: 1,
        idempotencyKey: "intent",
      },
    }),
    /lost/,
  );
  assert.equal(calls, 2);
});
test("scope injection supplies authoritative project and Session while global memory remains explicit", async () => {
  const sent: object[] = [];
  const bridge = createCoreBridge(
    async (_op, input) => {
      sent.push(input);
      return { ok: true, result: {} };
    },
    async () => ({ ok: true, result: null }),
  );
  await bridge({
    projectId,
    sessionId,
    operation: "team.status",
    input: { grantId: foreign },
  });
  assert.deepEqual(sent[0], { projectId, seshId: sessionId, grantId: foreign });
  await bridge({
    projectId,
    operation: "memory.list",
    input: { scope: { kind: "global" }, limit: 50 },
  });
  assert.deepEqual(sent[1], {
    projectId,
    scope: { kind: "global" },
    limit: 50,
  });
});

test("quit preserves the window on declined consent, never shuts down another owner, and verifies shutdown", async () => {
  const { safelyQuitHost } = await import("../src/host/host-lifecycle.mts");
  const ready = {
    protocol: 1,
    state: "ready",
    instanceId: "ours",
    unsettled: { runs: [{ runKey: "run", model: "observed" }], advice: [] },
  };
  let calls = 0;
  const status = async () => ({ ok: true as const, result: ready });
  const deps = {
    status,
    shutdown: async (id: string, interrupt: boolean) => {
      assert.equal(id, "ours");
      assert.equal(interrupt, true);
      calls++;
      return { ok: true as const, result: { state: "requested" } };
    },
    confirm: async () => false,
    wait: async () => {},
  };
  assert.equal(await safelyQuitHost(deps), false);
  assert.equal(calls, 0);
  let reads = 0;
  assert.equal(
    await safelyQuitHost({
      ...deps,
      confirm: async () => true,
      status: async () => ({
        ok: true,
        result: reads++ ? { protocol: 1, state: "not_configured" } : ready,
      }),
    }),
    true,
  );
  assert.equal(calls, 1);
  reads = 0;
  await assert.rejects(
    safelyQuitHost({
      ...deps,
      confirm: async () => true,
      status: async () => ({
        ok: true,
        result: reads++ ? { ...ready, instanceId: "another" } : ready,
      }),
    }),
    /Another host/,
  );
  await assert.rejects(
    safelyQuitHost({
      ...deps,
      status: async () => ({
        ok: true,
        result: { protocol: 1, state: "starting" },
      }),
    }),
    /starting/,
  );
});
test("protected-check requests refuse renderer-selected absolute roots and traversal", async () => {
  const { decodeFreezeCheck } = await import("../src/host/protected-check.mts");
  const r = {
    projectId,
    sessionId,
    planRevision: 1,
    taskId: "build",
    artifactId: "check",
    entry: "check.test.ts",
    paths: ["check.test.ts"],
    expectedTests: ["known test"],
    timeoutMs: 20000,
    consent: true,
  };
  assert.ok(decodeFreezeCheck(r));
  assert.equal(
    decodeFreezeCheck({ ...r, verifierRoot: "/arbitrary" }),
    undefined,
  );
  assert.equal(decodeFreezeCheck({ ...r, paths: ["../outside"] }), undefined);
  assert.equal(decodeFreezeCheck({ ...r, consent: false }), undefined);
});

test("a valid project and Session cannot supervise a different Session's worker", async () => {
  const sent: string[] = [];
  const bridge = createCoreBridge(
    async (op) => {
      sent.push(op);
      return {
        ok: true,
        result:
          op === "run.list" ? [{ runKey: "foreign-run", seshId: foreign }] : {},
      };
    },
    async () => ({ ok: true, result: null }),
  );
  const response = await bridge({
    projectId,
    sessionId,
    operation: "run.respond",
    input: { runKey: "foreign-run", requestId: "request", decision: "accept" },
  });
  assert.equal(response.ok, false);
  assert.deepEqual(sent, ["run.list"]);
});

test("map and team schema mismatches are refused instead of projecting unsupported records", async () => {
  assert.equal(
    coreResultMatches("team.status", { state: "pretend_done", tasks: [] }),
    false,
  );
  assert.equal(
    coreResultMatches("atlas.neighbourhood", {
      center: "src/a.ts",
      nodes: Array(41).fill({ path: "x" }),
      edges: [],
      landmarks: [],
      truncated: false,
    }),
    false,
  );
  assert.equal(
    coreResultMatches("atlas.search", {
      lens: "places",
      results: [],
      truncated: false,
    }),
    true,
  );
  assert.equal(
    coreResultMatches("agent.capabilities", {
      protocol: 99,
      host: "ready",
      roles: [],
      providers: [],
      efforts: [],
      permissions: [],
    }),
    false,
  );
});

test("an empty optional atlas query is omitted before calling the backend", async () => {
  const sent: Record<string, unknown>[] = [];
  const bridge = createCoreBridge(
    async (_op, input) => {
      sent.push(input as Record<string, unknown>);
      return {
        ok: true,
        result: { lens: "places", results: [], truncated: false },
      };
    },
    async () => ({ ok: true, result: null }),
  );
  assert.equal(
    (
      await bridge({
        projectId,
        operation: "atlas.search",
        input: { lens: "places", query: "", limit: 50 },
      })
    ).ok,
    true,
  );
  assert.equal(Object.hasOwn(sent[0], "query"), false);
});

test("the Conductor chat is scoped to a project and takes only its own fields", () => {
  const request = {
    projectId: "11111111-1111-4111-8111-111111111111",
    operation: "conductor.chat.send",
    input: {
      text: "What is this project about?",
      instanceId: "claudeAgent",
      model: "claude-opus-5-6",
      effort: "medium",
      idempotencyKey: "k1",
    },
  };
  assert.ok(decodeCoreRequest(request));
  assert.equal(
    decodeCoreRequest({
      ...request,
      input: { ...request.input, root: "/somewhere" },
    }),
    undefined,
  );
  assert.ok(
    decodeCoreRequest({
      ...request,
      operation: "conductor.chat.ticket",
      input: { turnKey: "abc", index: 0 },
    }),
  );
  assert.ok(coreResultMatches("conductor.chat.get", { messages: [] }));
  assert.ok(!coreResultMatches("conductor.chat.status", { active: null }));
});
