import type { DatabaseSync } from "node:sqlite";
import {
  ProviderError,
  t3LoopbackWire,
  t3ProviderAdapter,
  providerState,
} from "@flock/runtime";
import { sqliteProjects } from "@flock/store";
import { CliError, string } from "./inputs.ts";

/** Read-only discovery; supplied short-lived bearer values never enter command arguments,
 * artifacts, diagnostic results, or errors. This is not native execution approval. */
export async function nativeCapabilities(
  db: DatabaseSync,
  input: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
) {
  const projectId = string(input.projectId);
  if (!sqliteProjects(db).get(projectId))
    throw new CliError("not_found", "Project not registered");
  if (
    Object.keys(input).some(
      (key) => !["projectId", "origin", "environmentId"].includes(key),
    )
  )
    throw new CliError(
      "invalid_input",
      "Unexpected native capability request fields",
    );
  const origin = string(input.origin),
    environmentId = string(input.environmentId);
  const mcpBearer = env.FLOCK_T3_MCP_BEARER,
    rpcBearer = env.FLOCK_T3_RPC_BEARER;
  if (!mcpBearer || !rpcBearer)
    throw new CliError(
      "needs_approval",
      "Provide scoped read-only T3 sessions in the local environment",
    );
  try {
    const adapter = t3ProviderAdapter(
      t3LoopbackWire(origin, { mcpBearer, rpcBearer }),
      environmentId,
    );
    const capabilities = await adapter.capabilities();
    const now = new Date().toISOString();
    return {
      apiVersion: 0,
      projectId,
      environmentId,
      observedAt: now,
      dispatchReady: false,
      quota: "unknown",
      accountBinding: "unverified",
      providers: capabilities.map((capability) => ({
        ...providerState(capability, null, now),
        auth: capability.auth,
        subscription: capability.subscription,
        supervised: capability.supervised,
        available: capability.available,
      })),
      limitation:
        "Read-only discovery; account identity, quota, model effort and native task success are not established",
    };
  } catch (error) {
    if (error instanceof ProviderError)
      throw new CliError(
        error.code === "invalid_input" ? "invalid_input" : "invalid_state",
        "T3 capability discovery refused or unavailable: " + error.code,
      );
    throw error;
  }
}
