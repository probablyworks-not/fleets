/**
 * What every launched agent is held to, whether it works on a task or advises
 * the Conductor: an eligible provider, then a thread that matches the consent.
 */
import {
  flockTaskWorkflowDigest,
  ProviderError,
  providerState,
  t3RunSteps,
} from "@flock/runtime";
import type {
  ProviderCapability,
  ProviderDriver,
  RunRef,
  RunSnapshot,
} from "@flock/runtime";
import { CliError } from "./inputs.ts";
import type { NativeHost } from "./native-host.ts";

/** Fail closed: a driver launches only when its isolation is in place. */
export function isolationRefusal(
  host: NativeHost,
  driver: ProviderDriver,
): string | null {
  if (driver === "claude")
    return host.isolated
      ? null
      : "Native server does not isolate agent settings; restart it";
  return host.codexIsolated === true
    ? null
    : "Codex is not isolated from personal settings; restart the native host and keep its Codex home free of rules and instruction files";
}

/** Why this instance could not be launched now, or null when it could. */
export function providerRefusal(
  host: NativeHost,
  capability: ProviderCapability,
  now: string,
): string | null {
  const health = providerState(capability, null, now);
  if (health.health !== "ready")
    return `Provider is ${health.health}: ${health.reason}`;
  if (capability.subscription !== "confirmed")
    return "A confirmed native subscription login is required";
  return isolationRefusal(host, capability.driver);
}

/** Every provider gate that must hold before a launch. Reads only. */
export async function fitProvider(
  host: NativeHost,
  instanceId: string,
  model: string,
  now: string,
): Promise<ProviderDriver> {
  if (host.workflowDigest !== flockTaskWorkflowDigest)
    throw new CliError(
      "invalid_state",
      "Installed T3 workflow differs from this build; restart the native server",
    );
  const capability = (await host.provider.capabilities()).find(
    (entry) => entry.instanceId === instanceId,
  );
  if (!capability)
    throw new CliError("invalid_state", "Provider instance is not reported");
  const refused = providerRefusal(host, capability, now);
  if (refused) throw new CliError("invalid_state", refused);
  if (!capability.models.includes(model))
    throw new CliError("invalid_state", "Provider does not offer that model");
  return capability.driver;
}

/** The native thread a workflow launched, checked against the consent. */
export async function agentThread(
  host: NativeHost,
  externalRunId: string,
  expected: Readonly<{ instanceId: string; model: string }>,
) {
  const step = (await t3RunSteps(host.t3, externalRunId)).find(
    (entry) => entry.kind === "agent",
  );
  if (!step?.threadId) return { step, ref: null, snapshot: null, wrong: null };
  const ref: RunRef | null = await host.provider.threadRun(step.threadId);
  if (!ref) return { step, ref: null, snapshot: null, wrong: null };
  let snapshot: RunSnapshot;
  try {
    snapshot = await host.provider.read(ref);
  } catch (error) {
    // A thread that left Supervised mode or changed identity is not ours.
    if (
      error instanceof ProviderError &&
      ["permission_denied", "identity_mismatch"].includes(error.code)
    )
      return {
        step,
        ref,
        snapshot: null,
        wrong: "permission mode or scope",
      };
    throw error;
  }
  const wrong =
    ref.instanceId !== expected.instanceId
      ? "provider instance"
      : snapshot.model !== null && snapshot.model !== expected.model
        ? "model"
        : null;
  return { step, ref, snapshot, wrong };
}
