import type { ProviderCapability } from "../provider/contract.ts";
import type { ProviderState, QuotaBlock } from "./contract.ts";

/**
 * Derive what is observably true about one provider instance. The mapping is
 * closed and ordered: authentication is read before availability, because an
 * unauthenticated provider is not merely unavailable, and anything the adapter
 * could not establish is `unknown` rather than being guessed either way.
 */
/**
 * A reset time is provider output, so it is untrusted. Only a real ISO-8601
 * instant that round-trips is believed; anything else is unreadable, and an
 * unreadable reset must not be read as "the block has cleared".
 */
function readsAsInstant(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return false;
  return new Date(parsed).toISOString() === value;
}

export function providerState(
  capability: ProviderCapability,
  quota: QuotaBlock | null,
  nowIso: string,
): ProviderState {
  const base = {
    instanceId: capability.instanceId,
    driver: capability.driver,
    models: capability.models,
  };
  if (capability.auth === "unauthenticated") {
    return {
      ...base,
      health: "auth_required",
      reason: "the native login is not authenticated",
      quota: null,
    };
  }
  if (capability.auth === "unknown") {
    return {
      ...base,
      health: "unknown",
      reason: "authentication could not be established",
      quota: null,
    };
  }
  // Supervised mode is the accepted operating mode. A provider that does not
  // report it is not known to be supervised, which is not the same as being
  // known to be unsupervised, so it is unknown rather than unavailable.
  if (capability.supervised === null) {
    return {
      ...base,
      health: "unknown",
      reason: "supervision mode could not be established",
      quota: null,
    };
  }
  if (capability.supervised === false) {
    return {
      ...base,
      health: "unavailable",
      reason: "the provider is not in supervised mode",
      quota: null,
    };
  }
  if (!capability.available) {
    return {
      ...base,
      health: "unavailable",
      reason: "the provider reports itself unavailable",
      quota: null,
    };
  }
  if (quota) {
    if (!readsAsInstant(quota.resetAt)) {
      // The provider said the quota was exhausted but gave no readable reset
      // time. Clearing the block on unreadable input would let untrusted
      // output authorize more spending, so it stays blocked for a person.
      return {
        ...base,
        health: "quota_blocked",
        reason: "quota is exhausted and the reported reset time is unreadable",
        quota,
      };
    }
    if (nowIso < quota.resetAt) {
      return {
        ...base,
        health: "quota_blocked",
        reason: `quota is exhausted until ${quota.resetAt}`,
        quota,
      };
    }
  }
  if (capability.models.length === 0) {
    return {
      ...base,
      health: "unavailable",
      reason: "the provider offers no models",
      quota: null,
    };
  }
  return { ...base, health: "ready", reason: "ready", quota: null };
}
