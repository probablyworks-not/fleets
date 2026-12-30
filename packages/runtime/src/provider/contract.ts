export type ProviderDriver = "claude" | "codex";
export type ErrorCode =
  | "invalid_input"
  | "unsupported"
  | "not_found"
  | "auth_required"
  | "permission_denied"
  | "unavailable"
  | "quota"
  | "transport"
  | "protocol"
  | "identity_mismatch"
  | "invalid_state"
  | "uncertain";

export class ProviderError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
  }
}

export type ProviderCapability = Readonly<{
  instanceId: string;
  driver: ProviderDriver;
  auth: "authenticated" | "unauthenticated" | "unknown";
  subscription: "confirmed" | "unknown" | "unsupported";
  available: boolean;
  models: readonly string[];
  supervised: boolean | null;
}>;

export type RunRef = Readonly<{
  environmentId: string;
  projectId: string;
  instanceId: string;
  threadId: string;
  runId: string;
  expectedNativeThreadId?: string;
}>;

export type RunStatus =
  | "preparing"
  | "queued"
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "interrupted"
  | "failed"
  | "cancelled"
  | "rolled_back";

export type RunSnapshot = Readonly<{
  ref: RunRef;
  status: RunStatus;
  nativeThreadId: string | null;
  nativeTurnId: string | null;
  model: string | null;
  usage: Readonly<{
    inputTokens: number | null;
    cachedInputTokens: number | null;
    outputTokens: number | null;
    reasoningOutputTokens: number | null;
  }> | null;
  quota: Readonly<{ resetAt: string; autoResume: boolean }> | null;
  approvals: readonly Readonly<{
    id: string;
    nativeId: string | null;
    kind: string;
    detail?: string;
    /** The request is longer than `detail`, so it was not shown in full. */
    detailTruncated?: true;
  }>[];
}>;

export type StartInput = Readonly<{
  projectId: string;
  instanceId: string;
  model: string;
  requestId: string;
  title: string;
  prompt: string;
}>;

export interface ProviderAdapter {
  capabilities(): Promise<ProviderCapability[]>;
  start(input: StartInput): Promise<RunRef>;
  resume(previous: RunRef, requestId: string, prompt: string): Promise<RunRef>;
  /** The latest run of a thread someone else launched, such as a workflow. */
  threadRun(threadId: string): Promise<RunRef | null>;
  read(ref: RunRef): Promise<RunSnapshot>;
  observe(
    ref: RunRef,
    options?: { intervalMs?: number; maxPolls?: number; signal?: AbortSignal },
  ): AsyncIterable<RunSnapshot>;
  interrupt(ref: RunRef, commandId: string): Promise<void>;
  respond(
    ref: RunRef,
    requestId: string,
    decision: "accept" | "decline",
    commandId: string,
  ): Promise<void>;
}
