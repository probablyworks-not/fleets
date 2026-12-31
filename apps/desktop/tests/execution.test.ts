import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import {
  createExecutionBridge,
  decodeExecutionRequest,
  readRunView,
} from "../src/host/execution.mts";
import type {
  ExecutionCommand,
  ExecutionInfo,
  TaskRef,
} from "../src/host/execution.mts";
import { mergeRunEvents } from "../src/renderer/execution-model.ts";
const ref: TaskRef = {
  projectId: "11111111-1111-1111-1111-111111111111",
  sessionId: "22222222-2222-2222-2222-222222222222",
  planRevision: 1,
  taskId: "review",
};
const options = {
  runKey: "bounded-test",
  instanceId: "test-instance",
  model: "test-model",
  effort: "medium" as const,
  timeoutMinutes: 2,
};
const launch = {
  version: 1,
  projectId: ref.projectId,
  seshId: ref.sessionId,
  planRevision: 1,
  taskId: ref.taskId,
  ...options,
  repositoryRoot: "/synthetic/repo",
  baseCommit: "a".repeat(40),
  worktreePath: "/synthetic/worktree",
  branch: "fixture",
  writeScope: [],
  prompt: "Test-only controlled adapter; never contacts a provider.",
  maxProviderTurns: 2,
  runtimeMode: "approval-required",
  agentSettings: "isolated",
  goal: { goalId: "33333333-3333-3333-3333-333333333333", revision: 1 },
  contract: { revision: 1, digest: "c".repeat(64) },
  brief: null,
  environmentId: "test-environment",
  driver: "claude",
  workflowDigest: "f".repeat(64),
};
const digest = createHash("sha256")
  .update(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(launch).sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
    ),
  )
  .digest("hex");
const status = {
  runKey: options.runKey,
  stage: "running",
  attempt: "running",
  reply: null,
  detail: null,
  approvals: [],
  changed: [],
  outOfScope: [],
  usage: null,
  thread: null,
  verified: false,
};
function setup(
  t: { after: (f: () => void) => void },
  command?: ExecutionCommand,
  native = true,
) {
  const state = realpathSync(
    mkdtempSync(join(tmpdir(), "pods-execution-test-")),
  );
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const calls: string[] = [];
  const invoke: ExecutionCommand = async (op, input) => {
    calls.push(op);
    if (op === "plan.get")
      return {
        ok: true,
        result: {
          seshId: ref.sessionId,
          revision: 1,
          contract: { tasks: [{ id: ref.taskId }] },
        },
      };
    if (command) return command(op, input);
    if (op === "run.prepare") return { ok: true, result: { digest, launch } };
    if (op === "run.status") return { ok: true, result: status };
    return {
      ok: true,
      result: { runKey: options.runKey, digest, dispatched: true },
    };
  };
  const info: ExecutionInfo = {
    persistent: true,
    commit: "a".repeat(40),
    native,
    statePath: state,
    reason: "Test-only stub adapter, not live execution",
  };
  return {
    state,
    calls,
    invoke,
    bridge: createExecutionBridge(state, info, invoke),
    info,
  };
}
test("execution request decoder refuses unknown operations, fields, scope and unbounded options", () => {
  assert.ok(decodeExecutionRequest({ ...ref, action: "prepare", options }));
  for (const input of [
    { ...ref, action: "shell", command: "whoami" },
    { ...ref, action: "status", runKey: "../escape" },
    { ...ref, action: "proof", sql: "select 1" },
    { ...ref, action: "prepare", options: { ...options, timeoutMinutes: 61 } },
    {
      ...ref,
      action: "respond",
      runKey: "x",
      requestId: "y",
      decision: "allow-all",
    },
    { ...ref, projectId: "foreign", action: "proof" },
  ])
    assert.equal(decodeExecutionRequest(input), undefined);
});
test("fixture-only execution refuses native mutation before any run command", async (t) => {
  const { bridge, calls } = setup(t, undefined, false);
  const r = await bridge({ ...ref, action: "prepare", options });
  assert.equal(r.ok, false);
  assert.deepEqual(calls, ["plan.get"]);
});
test("prepare verifies launch digest, scope and exact options before returning consent", async (t) => {
  const { bridge } = setup(t, async () => ({
    ok: true,
    result: { digest: "f".repeat(64), launch },
  }));
  assert.equal(
    (await bridge({ ...ref, action: "prepare", options })).ok,
    false,
  );
  const good = setup(t);
  assert.equal(
    (await good.bridge({ ...ref, action: "prepare", options })).ok,
    true,
  );
  const wrong = setup(t, async () => ({
    ok: true,
    result: { digest, launch: { ...launch, seshId: "foreign" } },
  }));
  assert.equal(
    (await wrong.bridge({ ...ref, action: "prepare", options })).ok,
    false,
  );
});
test("wrong digest and foreign Session cannot start; unknown outcome is journaled before effect and never retried", async (t) => {
  const { bridge, calls, state, info, invoke } = setup(t, async (op) =>
    op === "run.prepare"
      ? { ok: true, result: { digest, launch } }
      : {
          ok: false,
          error: {
            code: "transport",
            message: "Controlled test-only transport loss",
          },
        },
  );
  assert.equal((await bridge({ ...ref, action: "prepare", options })).ok, true);
  assert.equal(
    (
      await bridge({
        ...ref,
        action: "start",
        runKey: options.runKey,
        digest: "0".repeat(64),
      })
    ).ok,
    false,
  );
  assert.equal(
    (
      await bridge({
        ...ref,
        sessionId: "33333333-3333-3333-3333-333333333333",
        action: "start",
        runKey: options.runKey,
        digest,
      })
    ).ok,
    false,
  );
  assert.equal(calls.filter((x) => x === "run.start").length, 0);
  assert.equal(
    (await bridge({ ...ref, action: "start", runKey: options.runKey, digest }))
      .ok,
    false,
  );
  const reopened = createExecutionBridge(state, info, invoke);
  const restored = await reopened({
    ...ref,
    action: "launch",
    runKey: options.runKey,
  });
  assert.ok(
    restored.ok &&
      "submitted" in restored.result &&
      restored.result.submitted === true,
  );
  assert.equal(
    (
      await reopened({
        ...ref,
        action: "start",
        runKey: options.runKey,
        digest,
      })
    ).ok,
    false,
  );
  assert.equal(
    (await reopened({ ...ref, action: "prepare", options })).ok,
    false,
  );
  assert.equal(calls.filter((x) => x === "run.start").length, 1);
});
test("status, stop, permission and events require a host-bound run in the exact task", async (t) => {
  const { bridge, calls } = setup(t);
  for (const action of ["status", "stop", "reconcile", "events"] as const)
    assert.equal(
      (await bridge({ ...ref, action, runKey: "unbound", afterSequence: 0 }))
        .ok,
      false,
    );
  assert.equal((await bridge({ ...ref, action: "prepare", options })).ok, true);
  assert.equal(
    (
      await bridge({
        ...ref,
        taskId: "another",
        action: "status",
        runKey: options.runKey,
      })
    ).ok,
    false,
  );
  assert.equal(calls.filter((x) => x === "run.status").length, 0);
  const r = await bridge({ ...ref, action: "status", runKey: options.runKey });
  assert.ok(r.ok && "stage" in r.result);
  if (r.ok && "stage" in r.result) assert.equal(r.result.usage, null);
});
test("run result parser keeps unknown usage and uncertain state; malformed counts and false verification are refused", () => {
  const good = readRunView(status, options.runKey);
  assert.equal(good?.usage, null);
  assert.equal(good?.verified, false);
  assert.equal(
    readRunView({ ...status, verified: true }, options.runKey),
    undefined,
  );
  assert.equal(
    readRunView(
      {
        ...status,
        usage: { inputTokens: -1, outputTokens: 4, cachedInputTokens: 0 },
      },
      options.runKey,
    ),
    undefined,
  );
  assert.equal(
    readRunView(
      { runKey: options.runKey, state: "dispatch_unresolved", attempt: null },
      options.runKey,
    )?.stage,
    "dispatch_unresolved",
  );
});
test("event replay deduplicates IDs, orders sparse project sequences and rejects changed payload at the same sequence", () => {
  const one = {
      sequence: 2,
      type: "run.stage",
      observedAt: "2026-12-30T00:00:00Z",
      summary: "running",
    },
    two = { ...one, sequence: 5, summary: "completed" };
  assert.deepEqual(mergeRunEvents([one], [one, two]), [one, two]);
  assert.throws(
    () => mergeRunEvents([one], [{ ...one, summary: "changed" }]),
    /sequence changed/,
  );
});
test("event projection exposes only bounded known metadata, never arbitrary event payload", async (t) => {
  const { bridge } = setup(t, async (op) =>
    op === "run.prepare"
      ? { ok: true, result: { digest, launch } }
      : {
          ok: true,
          result: [
            {
              sequence: 1,
              type: "run.stage",
              observedAt: "2026-12-30T00:00:00Z",
              payload: {
                stage: "running",
                privateToken: "MUST_NOT_LEAK",
                prompt: "MUST_NOT_LEAK",
              },
            },
          ],
        },
  );
  await bridge({ ...ref, action: "prepare", options });
  const r = await bridge({
    ...ref,
    action: "events",
    runKey: options.runKey,
    afterSequence: 0,
  });
  assert.ok(r.ok);
  assert.equal(JSON.stringify(r).includes("MUST_NOT_LEAK"), false);
});

test("reconciliation never-dispatched state is terminal without claiming completion or verification", () => {
  const r = readRunView(
    { runKey: options.runKey, state: "never_dispatched" },
    options.runKey,
  );
  assert.equal(r?.stage, "never_dispatched");
  assert.equal(r?.verified, false);
  assert.equal(r?.reply, null);
});

test("unknown native-launch fields are refused even when their digest is internally consistent", async (t) => {
  const extended = { ...launch, unreviewedEffect: true };
  const extendedDigest = createHash("sha256")
    .update(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(extended).sort(([a], [b]) => (a < b ? -1 : 1)),
        ),
      ),
    )
    .digest("hex");
  const { bridge } = setup(t, async () => ({
    ok: true,
    result: { launch: extended, digest: extendedDigest },
  }));
  assert.equal(
    (await bridge({ ...ref, action: "prepare", options })).ok,
    false,
  );
});

// UI-BUG-054: backend 03c80ec adds agentSettings and sends longer requests.
test("prepare accepts only a launch whose agent settings are isolated", async (t) => {
  for (const [agentSettings, accepted] of [
    ["isolated", true],
    ["inherited", false],
  ] as const) {
    const changed = { ...launch, agentSettings };
    const changedDigest = createHash("sha256")
      .update(
        JSON.stringify(
          Object.fromEntries(
            Object.entries(changed).sort(([a], [b]) => (a < b ? -1 : 1)),
          ),
        ),
      )
      .digest("hex");
    const { bridge } = setup(t, async () => ({
      ok: true,
      result: { launch: changed, digest: changedDigest },
    }));
    assert.equal(
      (await bridge({ ...ref, action: "prepare", options })).ok,
      accepted,
    );
  }
});

test("a permission request up to the backend's 64,000 characters stays readable", () => {
  const view = (length: number) =>
    readRunView(
      {
        ...status,
        approvals: [{ id: "r", kind: "command", detail: "x".repeat(length) }],
      },
      options.runKey,
    );
  assert.equal(view(64_000)?.approvals[0]?.detail?.length, 64_000);
  assert.equal(view(64_001), undefined);
});

test("core permission acceptance fails closed for incomplete, expired and truncated requests", () => {
  const base = {
    id: "request",
    kind: "command",
    detail: "read notes.txt",
    acceptable: true,
    detailTruncated: false,
    expiresAt: "2099-01-01T00:00:00Z",
  };
  const permission = (a: object) =>
    readRunView({ ...status, approvals: [a] }, options.runKey)?.approvals[0];
  assert.equal(permission(base)?.acceptable, true);
  for (const change of [
    { detail: "   " },
    { detailTruncated: true },
    { expiresAt: "2000-01-01T00:00:00Z" },
    { expiresAt: "invalid" },
    { acceptable: false },
  ]) {
    assert.equal(permission({ ...base, ...change })?.acceptable, false);
  }
  assert.equal(
    permission({ id: "old", kind: "command", detail: "read notes.txt" })
      ?.acceptable,
    false,
  );
});

test("backend errors retain bounded native text and unknown codes remain failures", async () => {
  const { backendRefusal } = await import("../src/host/backend-error.mts");
  assert.deepEqual(
    backendRefusal({
      ok: false,
      error: { code: "new_refusal", message: "Provider is auth_required" },
    }),
    {
      ok: false,
      error: { code: "new_refusal", message: "Provider is auth_required" },
    },
  );
  assert.equal(
    backendRefusal({
      ok: false,
      error: { code: "invalid_state", message: "x".repeat(501) },
    }),
    undefined,
  );
  assert.equal(
    backendRefusal({
      ok: false,
      error: { code: "invalid_state", message: "bad\ntext" },
    }),
    undefined,
  );
  assert.equal(backendRefusal({ ok: true, result: {} }), undefined);
});

test("named launch v2 binds agent, complete displayed knowledge/messages payload and scope without relaxing v1", async (t) => {
  const agentId = "44444444-4444-4444-4444-444444444444";
  const section =
    "Approved knowledge\n\nTeammate: reviewer\nQuestion: check newline";
  const l = {
    ...launch,
    version: 2,
    agent: { agentId, revision: 1, name: "Ada", role: "reviewer" },
    knowledge: {
      items: [],
      omitted: 0,
      sectionDigest: createHash("sha256")
        .update("Approved knowledge")
        .digest("hex"),
      payloadDigest: createHash("sha256")
        .update(launch.prompt + "\n\n" + section)
        .digest("hex"),
    },
  };
  const digestOf = (v: object) =>
    createHash("sha256")
      .update(
        JSON.stringify(
          Object.fromEntries(
            Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
          ),
        ),
      )
      .digest("hex");
  let changed = false;
  const { bridge } = setup(t, async (op) =>
    op === "plan.get"
      ? {
          ok: true,
          result: {
            seshId: ref.sessionId,
            revision: 1,
            contract: { tasks: [{ id: ref.taskId }] },
          },
        }
      : {
          ok: true,
          result: {
            launch: l,
            digest: digestOf(l),
            knowledge: {
              section: changed ? "tampered" : section,
              items: [],
              omissions: [],
            },
          },
        },
  );
  const r = await bridge({
    ...ref,
    action: "prepare",
    options: { ...options, agentId },
  });
  assert.equal(r.ok, true);
  changed = true;
  const bad = await bridge({
    ...ref,
    action: "prepare",
    options: { ...options, agentId },
  });
  assert.equal(bad.ok, false);
});
