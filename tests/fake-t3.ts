// A stand-in T3 for composition tests: no provider, socket or server.
import type { T3Wire } from "@flock/runtime";
import type { NativeHost } from "../apps/cli/src/native-host.ts";

type Json = Record<string, unknown>;

export function fakeT3() {
  const state = {
    status: "running",
    clock: Date.UTC(2026, 0, 1),
    title: "",
    input: {} as Json,
    calls: [] as string[][],
    dispatched: [] as Json[],
    approvals: [] as Json[],
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    mode: "approval-required",
    auth: { status: "authenticated", type: "Claude Pro" } as Json,
    modes: undefined as string[] | undefined,
    reply: "MARKER-123",
    // What the fake start does: succeed, fail after creating, or before.
    start: "ok" as "ok" | "lost-after" | "lost-before",
    exists: false,
    runs: 0,
    failRespond: false,
    prompt: "rg marker notes.txt",
    // Which side of the attempt/turn link T3 filled in.
    link: "both" as "both" | "turn-only" | "no-turn",
  };
  const run = () => ({
    runId: `wf-${state.runs}`,
    workflow: "flock-task",
    title: state.title,
    status: state.status,
    updatedAt: new Date((state.clock += 1000)).toISOString(),
  });
  const command: NativeHost["t3"] = async (argv) => {
    state.calls.push([...argv]);
    const ok = (value: unknown) => ({
      exitCode: 0,
      stdout: JSON.stringify(value),
      stderr: "",
    });
    if (argv[0] === "project") return ok({});
    const [, verb] = argv;
    if (verb === "start") {
      if (state.start === "lost-before") throw new Error("socket closed");
      state.exists = true;
      state.runs += 1;
      state.title = `${argv[2]} ${argv[4]}`;
      state.input = JSON.parse(argv[6]!);
      if (state.start === "lost-after") throw new Error("socket closed");
      return ok({ run: run() });
    }
    if (verb === "list")
      return ok(state.exists && !argv.includes("--status") ? [run()] : []);
    if (verb === "show")
      return ok({
        run: run(),
        steps: [
          {
            name: "work",
            kind: "agent",
            status: state.status,
            detail: null,
            threadId: "thread-1",
            result: state.status === "completed" ? state.reply : null,
            said: null,
          },
        ],
      });
    if (verb === "cancel") {
      state.status = "cancelled";
      return ok({ run: run() });
    }
    throw new Error(`unexpected ${argv.join(" ")}`);
  };
  const wire: T3Wire = {
    async mcp() {
      throw new Error("dispatch must not use the MCP channel");
    },
    async rpc(method, payload) {
      if (method === "server.getConfig")
        return {
          environment: {
            environmentId: "env-1",
            serverVersion: "0.1.18",
            orchestrationProtocolVersion: 2,
          },
          providers: [
            {
              instanceId: "claudeAgent",
              driver: "claudeAgent",
              enabled: true,
              installed: true,
              status: "ready",
              auth: state.auth,
              ...(state.modes ? { supportedRuntimeModes: state.modes } : {}),
              models: [{ slug: "claude-sonnet-5-6" }],
            },
            {
              instanceId: "codex",
              driver: "codex",
              enabled: true,
              installed: true,
              status: "ready",
              auth: { status: "authenticated", type: "chatgpt" },
              models: [{ slug: "gpt-6.2-sol" }],
            },
          ],
        };
      if (method === "orchestration.dispatchCommand") {
        if (state.failRespond) {
          state.failRespond = false;
          throw new Error("socket closed");
        }
        state.dispatched.push(payload);
        state.approvals = [];
        return {};
      }
      const waiting = state.approvals.length > 0;
      return {
        thread: {
          id: "thread-1",
          projectId: "t3-project",
          providerInstanceId: state.instanceId,
          runtimeMode: state.mode,
          modelSelection: { model: state.model },
        },
        runs: [
          {
            id: "native-run-1",
            threadId: "thread-1",
            providerInstanceId: state.instanceId,
            status: waiting
              ? "waiting"
              : state.status === "completed"
                ? "completed"
                : "running",
            activeAttemptId: "a1",
            modelSelection: { model: state.model },
          },
        ],
        attempts: [
          {
            id: "a1",
            runId: "native-run-1",
            providerInstanceId: state.instanceId,
            attemptOrdinal: 1,
            providerTurnId: state.link === "both" ? "turn-1" : null,
            providerThreadId: "pt-1",
            startedModes: { runtimeMode: state.mode },
          },
        ],
        providerThreads: [
          {
            id: "pt-1",
            providerInstanceId: state.instanceId,
            appThreadId: "thread-1",
            nativeThreadRef: { strength: "strong", nativeId: "native-t" },
          },
        ],
        providerTurns:
          state.link === "no-turn"
            ? []
            : [
                {
                  id: "turn-1",
                  runAttemptId: "a1",
                  providerThreadId: "pt-1",
                  ordinal: 1,
                  model: state.model,
                  // Real T3 0.1.18 links only from the turn and marks its id weak.
                  nativeTurnRef: {
                    strength: state.link === "both" ? "strong" : "weak",
                    nativeId: "native-u",
                  },
                },
              ],
        runtimeRequests: state.approvals,
        turnItems: state.approvals.map((a) => ({
          type: "approval_request",
          requestId: a.id,
          prompt: state.prompt,
        })),
      };
    },
  };
  return { state, command, wire };
}
