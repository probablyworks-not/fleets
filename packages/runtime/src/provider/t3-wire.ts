import { ProviderError } from "./contract.ts";

export type Fields = Record<string, unknown>;
export type RpcMethod =
  | "server.getConfig"
  | "orchestration.getThreadProjection"
  | "orchestration.dispatchCommand";
export type McpTool =
  | "orchestrator_capabilities"
  | "t3_thread_launch"
  | "t3_thread_send";

export interface T3Wire {
  rpc(method: RpcMethod, payload: Fields): Promise<unknown>;
  mcp(tool: McpTool, payload: Fields): Promise<unknown>;
}

export function record(value: unknown): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ProviderError("protocol", "Unexpected T3 response shape");
  }
  return Object.fromEntries(Object.entries(value));
}

export function rows(value: unknown): Fields[] {
  if (!Array.isArray(value))
    throw new ProviderError("protocol", "Expected T3 records");
  return value.map(record);
}

export function wireText(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ProviderError("protocol", "Expected T3 reference");
  }
  return value;
}

export function inputText(value: unknown, max = 256): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    value.includes("\0")
  ) {
    throw new ProviderError("invalid_input", "Invalid native adapter input");
  }
  return value;
}

export function checkedToolResult(value: unknown): Fields {
  const result = record(value);
  if (
    result._tag === "OrchestratorMcpFailure" ||
    typeof result.code === "string"
  ) {
    switch (result.code) {
      case "capability_denied":
      case "runtime_mode_escalation_denied":
      case "interaction_mode_escalation_denied":
        throw new ProviderError("permission_denied", "T3 denied the operation");
      case "provider_unavailable":
      case "model_unavailable":
        throw new ProviderError(
          "unavailable",
          "T3 provider or model is unavailable",
        );
      case "thread_not_found":
      case "run_not_found":
        throw new ProviderError("not_found", "T3 thread or run was not found");
      case "thread_credential_required":
        throw new ProviderError(
          "auth_required",
          "T3 requires native authentication",
        );
      case "thread_not_sendable":
      case "thread_not_interruptible":
        throw new ProviderError(
          "invalid_state",
          "T3 thread state rejects the operation",
        );
      case "invalid_request":
        throw new ProviderError("invalid_input", "T3 rejected the request");
      default:
        throw new ProviderError(
          "uncertain",
          "T3 did not confirm the operation outcome",
        );
    }
  }
  return result;
}
