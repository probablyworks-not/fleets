import { setTimeout } from "node:timers/promises";
import { ProviderError } from "./contract.ts";
import type {
  ProviderAdapter,
  ProviderCapability,
  RunRef,
  RunSnapshot,
  RunStatus,
  StartInput,
} from "./contract.ts";
import {
  checkedToolResult,
  inputText,
  record,
  rows,
  wireText,
} from "./t3-wire.ts";
import type { Fields, T3Wire } from "./t3-wire.ts";

const modes = "approval-required";
const terminal = new Set([
  "completed",
  "interrupted",
  "failed",
  "cancelled",
  "rolled_back",
]);
const statuses = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
  ...terminal,
]);
const approvalKinds = new Set([
  "command",
  "file-read",
  "file-change",
  "mcp-elicitation",
  "permission",
]);

function provider(item: Fields): ProviderCapability | undefined {
  const driver =
    item.driver === "claudeAgent" || item.driver === "claude"
      ? "claude"
      : item.driver;
  if (driver !== "claude" && driver !== "codex") return;
  const auth = record(item.auth);
  // T3 0.1.18 labels a Claude subscription "Claude Pro" (BUG-048), and the
  // Max 20x plan "Claude Ultra" (BUG-059). API keys and other billing get
  // their own types, so they never match a plan name.
  const isSubscription =
    driver === "codex"
      ? auth.type === "chatgpt"
      : /^(?:claude )?(?:pro|max|ultra|team|enterprise)$/i.test(
          String(auth.type),
        );
  return {
    instanceId: wireText(item.instanceId),
    driver,
    auth:
      auth.status === "authenticated" || auth.status === "unauthenticated"
        ? auth.status
        : "unknown",
    subscription:
      auth.endpoint || auth.endpointUnknown === true
        ? "unsupported"
        : isSubscription
          ? "confirmed"
          : auth.type
            ? "unsupported"
            : "unknown",
    available:
      item.enabled === true &&
      item.installed === true &&
      item.status === "ready",
    models: rows(item.models)
      .map((model) => wireText(model.slug))
      .sort(),
    // Pinned T3 0.1.18 resolves an omitted or empty list to "every mode is
    // honoured" (providerRuntimeMode), and omits it for Claude and Codex
    // (BUG-049). inspect() still verifies the mode each attempt started in.
    supervised: supervision(item.supportedRuntimeModes),
  };
}

function supervision(declared: unknown): boolean | null {
  if (declared === undefined) return true;
  if (!Array.isArray(declared)) return null;
  return declared.length === 0 || declared.includes(modes);
}

function strongRef(value: unknown): string | null {
  if (value == null) return null;
  const native = record(value);
  return native.strength === "strong" ? wireText(native.nativeId) : null;
}

const detailLimit = 64_000;

// Untrusted provider text, shown to the person deciding and never interpreted.
function approvalDetail(items: unknown, requestId: unknown) {
  if (items === undefined) return {};
  const found = rows(items).find(
    (item) => item.type === "approval_request" && item.requestId === requestId,
  );
  if (typeof found?.prompt !== "string" || !found.prompt) return {};
  return {
    detail: found.prompt.slice(0, detailLimit),
    ...(found.prompt.length > detailLimit
      ? { detailTruncated: true as const }
      : {}),
  };
}

function usage(turn: Fields | undefined): RunSnapshot["usage"] {
  if (!turn || turn.tokenUsage == null) return null;
  const reported = record(turn.tokenUsage);
  function count(value: unknown): number | null {
    return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0
      ? value
      : null;
  }
  return {
    inputTokens: count(reported.inputTokens),
    cachedInputTokens: count(reported.cachedInputTokens),
    outputTokens: count(reported.outputTokens),
    reasoningOutputTokens: count(reported.reasoningOutputTokens),
  };
}

export function t3ProviderAdapter(
  wire: T3Wire,
  environmentId: string,
): ProviderAdapter {
  inputText(environmentId);
  async function config(): Promise<ProviderCapability[]> {
    const response = record(await wire.rpc("server.getConfig", {}));
    const environment = record(response.environment);
    if (environment.environmentId !== environmentId)
      throw new ProviderError("identity_mismatch", "T3 environment changed");
    if (
      environment.serverVersion !== "0.1.18" ||
      environment.orchestrationProtocolVersion !== 2
    ) {
      throw new ProviderError(
        "unsupported",
        "T3 release or protocol is outside the tested adapter pin",
      );
    }
    return rows(response.providers)
      .map(provider)
      .filter((item) => item !== undefined);
  }

  async function eligible(instanceId: string, model?: string) {
    const capability = (await config()).find(
      (candidate) => candidate.instanceId === instanceId,
    );
    if (!capability?.available)
      throw new ProviderError("unavailable", "Native provider is unavailable");
    if (
      capability.auth !== "authenticated" ||
      capability.subscription !== "confirmed"
    ) {
      throw new ProviderError(
        "auth_required",
        "Expected a confirmed native subscription",
      );
    }
    if (capability.supervised === false)
      throw new ProviderError(
        "permission_denied",
        "Supervised mode is unavailable",
      );
    if (model !== undefined && !capability.models.includes(model)) {
      throw new ProviderError(
        "unavailable",
        "Requested model is not advertised",
      );
    }
    const ceiling = checkedToolResult(
      await wire.mcp("orchestrator_capabilities", {}),
    );
    if (ceiling.runtimeMode !== modes) {
      throw new ProviderError(
        "permission_denied",
        "Expected a Supervised orchestration session",
      );
    }
  }

  async function inspect(ref: RunRef, checkEnvironment = true) {
    if (ref.environmentId !== environmentId)
      throw new ProviderError(
        "identity_mismatch",
        "Run belongs to another environment",
      );
    for (const value of [
      ref.threadId,
      ref.runId,
      ref.projectId,
      ref.instanceId,
    ])
      inputText(value, 1024);
    if (checkEnvironment) await config();
    const response = record(
      await wire.rpc("orchestration.getThreadProjection", {
        threadId: ref.threadId,
        fields: [
          "runs",
          "attempts",
          "providerThreads",
          "providerTurns",
          "runtimeRequests",
          "turnItems",
        ],
      }),
    );
    const thread = record(response.thread);
    if (
      thread.id !== ref.threadId ||
      thread.projectId !== ref.projectId ||
      thread.providerInstanceId !== ref.instanceId ||
      thread.runtimeMode !== modes
    ) {
      throw new ProviderError(
        "identity_mismatch",
        "T3 thread scope or permission mode changed",
      );
    }
    const runs = rows(response.runs);
    const run = runs.find((item) => item.id === ref.runId);
    if (!run)
      throw new ProviderError(
        "not_found",
        "Run is absent from the T3 projection",
      );
    if (
      run.threadId !== ref.threadId ||
      run.providerInstanceId !== ref.instanceId
    ) {
      throw new ProviderError("identity_mismatch", "T3 run identity changed");
    }
    const status = wireText(run.status);
    if (!statuses.has(status))
      throw new ProviderError("protocol", "Unknown T3 run status");
    const attempts = rows(response.attempts).filter(
      (item) => item.runId === ref.runId,
    );
    const attempt =
      run.activeAttemptId == null
        ? attempts.reduce<Fields | undefined>(
            (recent, candidate) =>
              !recent ||
              Number(candidate.attemptOrdinal) > Number(recent.attemptOrdinal)
                ? candidate
                : recent,
            undefined,
          )
        : attempts.find((item) => item.id === run.activeAttemptId);
    if (attempt && attempt.providerInstanceId !== ref.instanceId) {
      throw new ProviderError(
        "identity_mismatch",
        "Run attempt changed provider",
      );
    }
    if (
      attempt?.startedModes &&
      record(attempt.startedModes).runtimeMode !== modes
    ) {
      throw new ProviderError(
        "permission_denied",
        "Native attempt did not start in Supervised mode",
      );
    }
    // T3 0.1.18 can leave the attempt's providerTurnId empty. The turn still
    // names its attempt and provider thread, so take the latest one that does.
    const turn =
      attempt === undefined
        ? undefined
        : rows(response.providerTurns)
            .filter(
              (item) =>
                item.runAttemptId === attempt.id &&
                item.providerThreadId === attempt.providerThreadId &&
                (attempt.providerTurnId == null ||
                  item.id === attempt.providerTurnId),
            )
            .sort((a, b) => Number(b.ordinal) - Number(a.ordinal))[0];
    const providerThreadId = attempt?.providerThreadId ?? run.providerThreadId;
    const providerThread =
      providerThreadId == null
        ? undefined
        : rows(response.providerThreads).find(
            (item) =>
              item.id === providerThreadId &&
              item.providerInstanceId === ref.instanceId &&
              item.appThreadId === ref.threadId,
          );
    const nativeThreadId =
      strongRef(turn?.nativeThreadRef) ??
      (typeof attempt?.nativeThreadId === "string"
        ? wireText(attempt.nativeThreadId)
        : null) ??
      (!terminal.has(status)
        ? strongRef(providerThread?.nativeThreadRef)
        : null);
    if (
      nativeThreadId &&
      ref.expectedNativeThreadId &&
      nativeThreadId !== ref.expectedNativeThreadId
    ) {
      throw new ProviderError(
        "identity_mismatch",
        "Native continuation changed thread",
      );
    }
    const requests = turn
      ? rows(response.runtimeRequests).filter(
          (item) =>
            item.providerTurnId === turn.id &&
            item.status === "pending" &&
            approvalKinds.has(String(item.kind)) &&
            record(item.responseCapability).type === "live",
        )
      : [];
    const recovery =
      thread.limitRecovery == null ? undefined : record(thread.limitRecovery);
    const snapshot: RunSnapshot = {
      ref,
      status: status as RunStatus,
      nativeThreadId,
      nativeTurnId: strongRef(turn?.nativeTurnRef),
      model: typeof turn?.model === "string" ? turn.model : null,
      usage: usage(turn),
      quota:
        recovery?.runId === ref.runId &&
        typeof recovery.resetAt === "string" &&
        typeof recovery.autoResume === "boolean"
          ? { resetAt: recovery.resetAt, autoResume: recovery.autoResume }
          : null,
      approvals: requests
        .map((item) => ({
          id: wireText(item.id),
          nativeId: strongRef(item.nativeRequestRef),
          kind: wireText(item.kind),
          ...approvalDetail(response.turnItems, item.id),
        }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    };
    return {
      snapshot,
      runs,
      launchModel: record(run.modelSelection).model,
      currentModel: record(thread.modelSelection).model,
    };
  }

  async function mutate<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (
        error instanceof ProviderError &&
        ["transport", "protocol"].includes(error.code)
      ) {
        throw new ProviderError(
          "uncertain",
          "T3 mutation outcome is unknown; reconcile before retry",
        );
      }
      throw error;
    }
  }

  return {
    capabilities: config,
    async start(input: StartInput) {
      const projectId = inputText(input.projectId);
      const instanceId = inputText(input.instanceId);
      const model = inputText(input.model);
      const payload = {
        projectId,
        title: inputText(input.title),
        message: inputText(input.prompt, 120_000),
        clientRequestId: inputText(input.requestId),
        modelSelection: { instanceId, model },
        runtimeMode: modes,
        generateTitle: false,
        workspaceStrategy: { type: "root" },
      };
      await eligible(instanceId, model);
      return mutate(async () => {
        const result = checkedToolResult(
          await wire.mcp("t3_thread_launch", payload),
        );
        const selection = record(result.modelSelection);
        if (
          result.projectId !== projectId ||
          selection.instanceId !== instanceId ||
          selection.model !== model
        ) {
          throw new ProviderError(
            "uncertain",
            "T3 launch returned an unexpected identity; reconcile before retry",
          );
        }
        return {
          environmentId,
          projectId,
          instanceId,
          threadId: wireText(result.threadId),
          runId: wireText(result.runId),
        };
      });
    },
    async resume(previous, requestId, prompt) {
      const clientRequestId = inputText(requestId);
      const message = inputText(prompt, 120_000);
      const { snapshot, runs, launchModel, currentModel } =
        await inspect(previous);
      if (launchModel !== currentModel)
        throw new ProviderError(
          "identity_mismatch",
          "Thread model changed since the previous run",
        );
      if (snapshot.quota)
        throw new ProviderError("quota", "T3 reports a usage limit on the run");
      if (
        !["completed", "interrupted"].includes(snapshot.status) ||
        !snapshot.nativeThreadId ||
        runs.some((run) => !terminal.has(wireText(run.status)))
      ) {
        throw new ProviderError(
          "invalid_state",
          "Expected an idle thread with confirmed native history",
        );
      }
      await eligible(previous.instanceId, wireText(currentModel));
      const expectedNativeThreadId = snapshot.nativeThreadId;
      return mutate(async () => {
        const result = checkedToolResult(
          await wire.mcp("t3_thread_send", {
            threadId: previous.threadId,
            message,
            clientRequestId,
            mode: "queue",
            freshContext: false,
          }),
        );
        const runId = wireText(result.runId);
        if (result.threadId !== previous.threadId || runId === previous.runId) {
          throw new ProviderError(
            "uncertain",
            "T3 continuation identity is unexpected; reconcile before retry",
          );
        }
        return {
          ...previous,
          runId,
          expectedNativeThreadId,
        };
      });
    },
    async threadRun(threadId) {
      const response = record(
        await wire.rpc("orchestration.getThreadProjection", {
          threadId: inputText(threadId, 1024),
          fields: ["runs"],
        }),
      );
      const thread = record(response.thread);
      if (thread.id !== threadId)
        throw new ProviderError("identity_mismatch", "T3 thread changed");
      const runs = rows(response.runs);
      const latest = runs.at(-1);
      if (!latest) return null;
      return {
        environmentId,
        projectId: wireText(thread.projectId),
        instanceId: wireText(thread.providerInstanceId),
        threadId,
        runId: wireText(latest.id),
      };
    },
    async read(ref) {
      return (await inspect(ref)).snapshot;
    },
    async *observe(ref, { intervalMs = 500, maxPolls = 120, signal } = {}) {
      if (
        !Number.isSafeInteger(intervalMs) ||
        intervalMs < 1 ||
        intervalMs > 60_000 ||
        !Number.isSafeInteger(maxPolls) ||
        maxPolls < 1 ||
        maxPolls > 120
      ) {
        throw new ProviderError("invalid_input", "Invalid observation bounds");
      }
      let last = "";
      signal?.throwIfAborted();
      await config();
      for (let index = 0; index < maxPolls; index++) {
        signal?.throwIfAborted();
        const { snapshot } = await inspect(ref, false);
        const encoded = JSON.stringify(snapshot);
        if (encoded !== last) {
          last = encoded;
          yield snapshot;
        }
        if (terminal.has(snapshot.status)) break;
        if (index + 1 < maxPolls)
          await setTimeout(intervalMs, undefined, { signal });
      }
    },
    async interrupt(ref, commandId) {
      const id = inputText(commandId);
      const { snapshot } = await inspect(ref);
      if (!["running", "waiting", "starting"].includes(snapshot.status)) {
        throw new ProviderError("invalid_state", "Run is not active");
      }
      await mutate(() =>
        wire.rpc("orchestration.dispatchCommand", {
          type: "run.interrupt",
          commandId: id,
          threadId: ref.threadId,
          runId: ref.runId,
        }),
      );
    },
    async respond(ref, requestId, decision, commandId) {
      const id = inputText(commandId);
      inputText(requestId, 2048);
      if (decision !== "accept" && decision !== "decline") {
        throw new ProviderError(
          "invalid_input",
          "Only one-time accept and decline are supported",
        );
      }
      const { snapshot } = await inspect(ref);
      if (
        terminal.has(snapshot.status) ||
        !snapshot.approvals.some((item) => item.id === requestId)
      ) {
        throw new ProviderError(
          "invalid_state",
          "No live approval for this run and request",
        );
      }
      await mutate(() =>
        wire.rpc("orchestration.dispatchCommand", {
          type: "runtime-request.respond",
          commandId: id,
          threadId: ref.threadId,
          requestId,
          decision,
        }),
      );
    },
  };
}
