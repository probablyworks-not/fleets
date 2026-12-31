import assert from "node:assert/strict";
import test from "node:test";
import {
  ProviderError,
  t3LoopbackWire,
  t3ProviderAdapter,
} from "@flock/runtime";
import type { StartInput, T3Wire } from "@flock/runtime";

type Row = Record<string, unknown>;

const codex = {
  instanceId: "codex-local",
  driver: "codex",
  enabled: true,
  installed: true,
  status: "ready",
  auth: { status: "authenticated", type: "chatgpt" },
  supportedRuntimeModes: ["approval-required"],
  models: [{ slug: "codex-fixture" }],
};
const claude = {
  ...codex,
  instanceId: "claudeAgent",
  driver: "claudeAgent",
  auth: { status: "authenticated", type: "max" },
  models: [{ slug: "claude-fixture" }],
};
const request: StartInput = {
  projectId: "project-fixture",
  instanceId: codex.instanceId,
  model: "codex-fixture",
  title: "Synthetic fixture",
  prompt: "Reply with a fixture result",
  requestId: "start-1",
};

class FakeT3 implements T3Wire {
  readonly calls: { method: string; payload: Row }[] = [];
  environmentId = "fixture-environment";
  version = "0.1.18";
  ceiling = "approval-required";
  providers = [codex, claude];
  status = "completed";
  threadMode = "approval-required";
  nativeThread = "native-thread";
  nativeStrength = "strong";
  quota = false;
  usage: Row | undefined;
  promptFailure: unknown;
  switchesThread = false;
  includeOtherRequest = false;
  latestRun = "run-1";
  model = "codex-fixture";
  instanceId = codex.instanceId;
  projectId = request.projectId;
  mcp(tool: Parameters<T3Wire["mcp"]>[0], payload: Row): Promise<unknown> {
    this.calls.push({ method: tool, payload });
    if (tool === "orchestrator_capabilities")
      return Promise.resolve({ runtimeMode: this.ceiling });
    if (this.promptFailure instanceof Error)
      return Promise.reject(this.promptFailure);
    if (this.promptFailure) return Promise.resolve(this.promptFailure);
    if (tool === "t3_thread_launch") {
      const modelSelection = payload.modelSelection as Row;
      this.instanceId = String(modelSelection.instanceId);
      this.model = String(modelSelection.model);
      this.projectId = String(payload.projectId);
      return Promise.resolve({
        threadId: "thread",
        projectId: this.projectId,
        modelSelection,
        runId: "run-1",
      });
    }
    this.latestRun = "run-2";
    return Promise.resolve({
      threadId: this.switchesThread ? "other" : "thread",
      runId: "run-2",
    });
  }
  rpc(method: Parameters<T3Wire["rpc"]>[0], payload: Row): Promise<unknown> {
    this.calls.push({ method, payload });
    if (method === "server.getConfig")
      return Promise.resolve({
        environment: {
          environmentId: this.environmentId,
          serverVersion: this.version,
          orchestrationProtocolVersion: 2,
        },
        providers: this.providers,
      });
    if (method === "orchestration.dispatchCommand")
      return Promise.resolve({ sequence: 10 });
    const modelSelection = { instanceId: this.instanceId, model: this.model };
    const ref = { strength: this.nativeStrength, nativeId: this.nativeThread };
    const runIds = this.latestRun === "run-1" ? ["run-1"] : ["run-1", "run-2"];
    return Promise.resolve({
      thread: {
        id: "thread",
        projectId: this.projectId,
        runtimeMode: this.threadMode,
        modelSelection,
        providerInstanceId: this.instanceId,
        limitRecovery: this.quota
          ? {
              runId: this.latestRun,
              resetAt: "2026-12-28T00:00:00Z",
              autoResume: false,
            }
          : null,
      },
      runs: runIds.map((id) => ({
        id,
        threadId: "thread",
        providerInstanceId: this.instanceId,
        providerThreadId: "provider-thread",
        modelSelection,
        activeAttemptId: `attempt-${id}`,
        status: id === this.latestRun ? this.status : "completed",
      })),
      attempts: runIds.map((id) => ({
        id: `attempt-${id}`,
        runId: id,
        providerInstanceId: this.instanceId,
        attemptOrdinal: 1,
        providerTurnId: `turn-${id}`,
        providerThreadId: "provider-thread",
      })),
      providerThreads: [
        {
          id: "provider-thread",
          providerInstanceId: this.instanceId,
          appThreadId: "thread",
          nativeThreadRef: ref,
        },
      ],
      providerTurns: runIds.map((id) => ({
        id: `turn-${id}`,
        runAttemptId: `attempt-${id}`,
        providerThreadId: "provider-thread",
        nativeTurnRef: { strength: "strong", nativeId: `native-${id}` },
        nativeThreadRef: ref,
        tokenUsage: this.usage,
        model: this.model,
      })),
      runtimeRequests: [
        ...(this.status === "waiting"
          ? [
              {
                id: "approval",
                kind: "command",
                status: "pending",
                providerTurnId: `turn-${this.latestRun}`,
                responseCapability: { type: "live" },
                nativeRequestRef: {
                  strength: "strong",
                  nativeId: "native-request",
                },
              },
            ]
          : []),
        ...(this.includeOtherRequest
          ? [
              {
                id: "foreign-approval",
                kind: "command",
                status: "pending",
                providerTurnId: "unrelated-turn",
                responseCapability: { type: "live" },
              },
            ]
          : []),
      ],
    });
  }
}

test("discovers installed instance IDs and starts and resumes both native providers in Supervised mode", async () => {
  for (const selected of [codex, claude]) {
    const fake = new FakeT3();
    const adapter = t3ProviderAdapter(fake, fake.environmentId);
    const capabilities = await adapter.capabilities();
    assert.deepEqual(
      capabilities.map((item) => [item.instanceId, item.driver]),
      [
        [codex.instanceId, "codex"],
        [claude.instanceId, "claude"],
      ],
    );
    const ref = await adapter.start({
      ...request,
      instanceId: selected.instanceId,
      model: selected.models[0].slug,
    });
    assert.equal(ref.instanceId, selected.instanceId);
    const started = fake.calls.find(
      (call) => call.method === "t3_thread_launch",
    );
    assert.equal(started?.payload.runtimeMode, "approval-required");
    assert.equal(started?.payload.clientRequestId, request.requestId);
    assert.equal(started?.payload.generateTitle, false);
    assert.deepEqual(started?.payload.workspaceStrategy, { type: "root" });
    const first = await adapter.read(ref);
    assert.equal(first.nativeThreadId, fake.nativeThread);
    assert.equal(first.nativeTurnId, "native-run-1");
    assert.equal(first.usage, null);
    const resumed = await adapter.resume(
      ref,
      "follow-up",
      "Synthetic continuation",
    );
    assert.equal(resumed.threadId, ref.threadId);
    assert.equal(resumed.expectedNativeThreadId, first.nativeThreadId);
    const sent = fake.calls.find((call) => call.method === "t3_thread_send");
    assert.equal(sent?.payload.freshContext, false);
    assert.equal(sent?.payload.clientRequestId, "follow-up");
    const second = await adapter.read(resumed);
    assert.equal(second.nativeThreadId, first.nativeThreadId);
    assert.equal(second.nativeTurnId, "native-run-2");
    fake.nativeThread = "replacement";
    await assert.rejects(adapter.read(resumed), { code: "identity_mismatch" });
  }
});

test("scope, mode, auth, version and route mismatches fail before dispatch", async () => {
  const fake = new FakeT3();
  const adapter = t3ProviderAdapter(fake, fake.environmentId);
  fake.version = "9.9.9";
  await assert.rejects(adapter.start(request), { code: "unsupported" });
  fake.version = "0.1.18";
  fake.ceiling = "full-access";
  await assert.rejects(adapter.start(request), { code: "permission_denied" });
  fake.ceiling = "approval-required";
  fake.providers = [
    { ...codex, auth: { status: "authenticated", type: "apiKey" } },
  ];
  await assert.rejects(adapter.start(request), { code: "auth_required" });
  fake.providers = [codex, claude];
  await assert.rejects(adapter.start({ ...request, model: "unlisted" }), {
    code: "unavailable",
  });
  assert.equal(
    fake.calls.filter((item) => item.method === "t3_thread_launch").length,
    0,
  );
  const run = await adapter.start(request);
  await assert.rejects(adapter.read({ ...run, environmentId: "wrong" }), {
    code: "identity_mismatch",
  });
  await assert.rejects(adapter.read({ ...run, projectId: "wrong" }), {
    code: "identity_mismatch",
  });
  fake.threadMode = "full-access";
  await assert.rejects(adapter.interrupt(run, "stop"), {
    code: "identity_mismatch",
  });
  assert.equal(
    fake.calls.filter((item) => item.method === "orchestration.dispatchCommand")
      .length,
    0,
  );
});

test("only the host's paid Claude plan names count as a confirmed subscription", async () => {
  const fake = new FakeT3();
  const adapter = t3ProviderAdapter(fake, fake.environmentId);
  const confirmed = async (auth: { type: string; endpoint?: string }) => {
    fake.providers = [
      { ...claude, auth: { status: "authenticated", ...auth } },
    ];
    return (await adapter.capabilities())[0]!.subscription;
  };
  // T3 0.1.18 calls the Max 20x plan "Claude Ultra" (BUG-059).
  for (const type of ["Pro", "Max", "Ultra", "Team", "Enterprise"])
    assert.equal(
      await confirmed({ type: `Claude ${type}` }),
      "confirmed",
      type,
    );
  // The host's own names for logins that are billed some other way.
  for (const type of [
    "apiKey",
    "bedrock",
    "cloudProvider",
    "customEndpoint",
    "Claude API Key",
    "Claude Free",
    "Claude Ultra Trial",
  ])
    assert.equal(await confirmed({ type }), "unsupported", type);
  assert.equal(
    await confirmed({
      type: "Claude Ultra",
      endpoint: "https://example.invalid",
    }),
    "unsupported",
  );
});

test("maps failures conservatively without retrying or leaking provider diagnostics", async () => {
  const fake = new FakeT3();
  const adapter = t3ProviderAdapter(fake, fake.environmentId);
  fake.promptFailure = {
    _tag: "OrchestratorMcpFailure",
    code: "provider_unavailable",
    message: "synthetic-private-text",
  };
  await assert.rejects(
    adapter.start(request),
    (error: unknown) =>
      error instanceof ProviderError &&
      error.code === "unavailable" &&
      !error.message.includes("private-text"),
  );
  fake.promptFailure = new ProviderError("transport", "socket disconnected");
  await assert.rejects(adapter.start(request), { code: "uncertain" });
  assert.equal(
    fake.calls.filter((item) => item.method === "t3_thread_launch").length,
    2,
  );
  fake.promptFailure = undefined;
  const run = await adapter.start(request);
  fake.quota = true;
  assert.equal((await adapter.read(run)).quota?.autoResume, false);
  await assert.rejects(adapter.resume(run, "blocked", "Synthetic retry"), {
    code: "quota",
  });
  assert.equal(
    fake.calls.filter((item) => item.method === "t3_thread_send").length,
    0,
  );
});

test("observation deduplicates snapshots and only targets run-bound native controls", async () => {
  const fake = new FakeT3();
  const adapter = t3ProviderAdapter(fake, fake.environmentId);
  const run = await adapter.start(request);
  fake.status = "waiting";
  fake.usage = { inputTokens: 0, outputTokens: 7, cachedInputTokens: -1 };
  fake.includeOtherRequest = true;
  const snapshots = [];
  for await (const item of adapter.observe(run, { intervalMs: 1, maxPolls: 3 }))
    snapshots.push(item);
  assert.equal(snapshots.length, 1);
  assert.deepEqual(snapshots[0].usage, {
    inputTokens: 0,
    cachedInputTokens: null,
    outputTokens: 7,
    reasoningOutputTokens: null,
  });
  assert.deepEqual(snapshots[0].approvals, [
    { id: "approval", kind: "command", nativeId: "native-request" },
  ]);
  await assert.rejects(
    adapter.respond(run, "foreign-approval", "accept", "bad"),
    { code: "invalid_state" },
  );
  await adapter.respond(run, "approval", "decline", "decline-1");
  await adapter.interrupt(run, "interrupt-1");
  assert.deepEqual(
    fake.calls
      .filter((item) => item.method === "orchestration.dispatchCommand")
      .map((item) => item.payload),
    [
      {
        type: "runtime-request.respond",
        commandId: "decline-1",
        threadId: run.threadId,
        requestId: "approval",
        decision: "decline",
      },
      {
        type: "run.interrupt",
        commandId: "interrupt-1",
        threadId: run.threadId,
        runId: run.runId,
      },
    ],
  );
  fake.status = "interrupted";
  assert.equal((await adapter.read(run)).status, "interrupted");
  await assert.rejects(adapter.interrupt(run, "repeat"), {
    code: "invalid_state",
  });
});

test("loopback transport builds bounded MCP and RPC requests using only fake I/O", async () => {
  const posted: Row[] = [];
  class Socket extends EventTarget {
    send(json: string) {
      assert.deepEqual(JSON.parse(json), {
        _tag: "Request",
        id: "1",
        tag: "server.getConfig",
        payload: {},
        headers: [],
      });
      this.dispatchEvent(
        new MessageEvent("message", {
          data: JSON.stringify({
            _tag: "Exit",
            requestId: "1",
            exit: { _tag: "Success", value: { sample: true } },
          }),
        }),
      );
    }
    close() {}
  }
  const creds = { mcpBearer: "fake-mcp", rpcBearer: "fake-rpc" };
  for (const url of [
    "http://localhost:4000",
    "http://127.0.0.1",
    "https://127.0.0.1:4000",
    "http://127.0.0.1:4000/path",
  ]) {
    assert.throws(() => t3LoopbackWire(url, creds), { code: "invalid_input" });
  }
  const wire = t3LoopbackWire("http://127.0.0.1:4000", creds, {
    async fetch(url, options) {
      assert.equal(String(url), "http://127.0.0.1:4000/mcp");
      assert.equal(options?.redirect, "error");
      const headers = new Headers(options?.headers);
      assert.equal(headers.get("Authorization"), "Bearer fake-mcp");
      const item = JSON.parse(String(options?.body));
      posted.push(item);
      if (item.method === "initialize")
        return Response.json(
          {
            jsonrpc: "2.0",
            id: item.id,
            result: { protocolVersion: "2025-03-26" },
          },
          { headers: { "Mcp-Session-Id": "test-session" } },
        );
      assert.equal(headers.get("Mcp-Session-Id"), "test-session");
      if (item.method === "notifications/initialized")
        return new Response(null, { status: 202 });
      return new Response(
        `data: ${JSON.stringify({
          jsonrpc: "2.0",
          id: item.id,
          result: { structuredContent: { runtimeMode: "approval-required" } },
        })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      );
    },
    socket(url, headers) {
      assert.equal(url, "ws://127.0.0.1:4000/ws?orchestrationProtocol=2");
      assert.deepEqual(headers, { Authorization: "Bearer fake-rpc" });
      const socket = new Socket();
      queueMicrotask(() => socket.dispatchEvent(new Event("open")));
      return socket as unknown as WebSocket;
    },
  });
  assert.deepEqual(await wire.rpc("server.getConfig", {}), { sample: true });
  assert.deepEqual(await wire.mcp("orchestrator_capabilities", {}), {
    runtimeMode: "approval-required",
  });
  assert.deepEqual(
    posted.map((item) => item.method),
    ["initialize", "notifications/initialized", "tools/call"],
  );
});
