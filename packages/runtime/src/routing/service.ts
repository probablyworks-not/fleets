import type { ProviderCapability } from "../provider/contract.ts";
import type { RunSnapshot } from "../provider/contract.ts";
import {
  RoutingError,
  effortLevels,
  type CapabilityReader,
  type ContextHandoff,
  type EffortLevel,
  type ProviderBinding,
  type ProviderState,
  type QuotaBlock,
  type RouteDecision,
  type RoutePolicy,
  type RoutingStore,
  type UsageObservation,
} from "./contract.ts";
import { providerState } from "./status.ts";

const label = /^[\x20-\x7e]{1,200}$/;

export type RouteRequest = Readonly<{
  projectId: string;
  seshId: string;
  model: string;
  effort: EffortLevel;
  policy: RoutePolicy;
  /** Quota blocks observed for instances, by instance id. */
  quota?: Readonly<Record<string, QuotaBlock>>;
}>;

/**
 * Read the token counts a provider reported. Counts the provider did not
 * report stay null and are named in `unknown`; nothing is defaulted to zero,
 * and a total is produced only when every count is known.
 */
export function observeUsage(snapshot: RunSnapshot): UsageObservation {
  const fields = [
    "inputTokens",
    "cachedInputTokens",
    "outputTokens",
    "reasoningOutputTokens",
  ] as const;
  const usage = snapshot.usage;
  const values: Record<string, number | null> = {};
  const unknown: string[] = [];
  for (const field of fields) {
    const value = usage ? usage[field] : null;
    const known = typeof value === "number" && Number.isFinite(value);
    values[field] = known ? value : null;
    if (!known) unknown.push(field);
  }
  const complete = unknown.length === 0;
  return {
    inputTokens: values["inputTokens"] ?? null,
    cachedInputTokens: values["cachedInputTokens"] ?? null,
    outputTokens: values["outputTokens"] ?? null,
    reasoningOutputTokens: values["reasoningOutputTokens"] ?? null,
    unknown,
    totalTokens: complete
      ? fields.reduce((sum, field) => sum + (values[field] ?? 0), 0)
      : null,
    complete,
  };
}

function validatePolicy(policy: RoutePolicy): void {
  if (!policy || typeof policy !== "object") {
    throw new RoutingError("invalid_input", "A route policy is required");
  }
  if (
    !Array.isArray(policy.allowedInstances) ||
    policy.allowedInstances.length === 0 ||
    policy.allowedInstances.some(
      (id) => typeof id !== "string" || !label.test(id),
    )
  ) {
    throw new RoutingError(
      "invalid_input",
      "A policy must list the instances the user permitted",
    );
  }
  if (
    new Set(policy.allowedInstances).size !== policy.allowedInstances.length
  ) {
    throw new RoutingError(
      "invalid_input",
      "A policy lists each permitted instance once",
    );
  }
  if (!policy.models || typeof policy.models !== "object") {
    throw new RoutingError("invalid_input", "A policy must declare its models");
  }
  for (const [model, entry] of Object.entries(policy.models)) {
    if (!label.test(model)) {
      throw new RoutingError("invalid_input", `Invalid model name ${model}`);
    }
    if (
      !entry ||
      !Array.isArray(entry.efforts) ||
      entry.efforts.length === 0 ||
      entry.efforts.some((level) => !effortLevels.includes(level))
    ) {
      throw new RoutingError(
        "invalid_input",
        `Model ${model} must declare its permitted effort levels`,
      );
    }
  }
  if (!policy.accounts || typeof policy.accounts !== "object") {
    throw new RoutingError(
      "invalid_input",
      "A policy must map each instance to a billing account",
    );
  }
  for (const instanceId of policy.allowedInstances) {
    const account = Object.hasOwn(policy.accounts, instanceId)
      ? policy.accounts[instanceId]
      : undefined;
    if (typeof account !== "string" || !label.test(account)) {
      throw new RoutingError(
        "invalid_input",
        `Instance ${instanceId} has no declared billing account`,
      );
    }
  }
  if (!["none", "same_account", "any_permitted"].includes(policy.fallback)) {
    throw new RoutingError("invalid_input", "Unknown fallback setting");
  }
  if (typeof policy.crossAccount !== "boolean") {
    throw new RoutingError(
      "invalid_input",
      "Cross-account billing must be stated explicitly",
    );
  }
}

export function routingService(
  store: RoutingStore,
  capabilities: CapabilityReader,
  clock: () => Date,
) {
  /** Observe every permitted instance, in the policy's order. */
  async function survey(
    policy: RoutePolicy,
    quota: Readonly<Record<string, QuotaBlock>> = {},
  ): Promise<ProviderState[]> {
    validatePolicy(policy);
    const nowIso = clock().toISOString();
    const observed = await capabilities();
    const byId = new Map<string, ProviderCapability>();
    for (const capability of observed) {
      byId.set(capability.instanceId, capability);
    }
    return policy.allowedInstances.map((instanceId) => {
      const capability = byId.get(instanceId);
      if (!capability) {
        return {
          instanceId,
          driver: "claude",
          health: "unknown",
          reason: "the provider did not report this instance",
          quota: null,
          models: [],
        } satisfies ProviderState;
      }
      return providerState(capability, quota[instanceId] ?? null, nowIso);
    });
  }

  function handoffBetween(
    previous: ProviderBinding | undefined,
    instanceId: string,
    model: string,
  ): ContextHandoff | null {
    if (!previous) return null;
    if (previous.instanceId === instanceId && previous.model === model) {
      return null;
    }
    const sameInstance = previous.instanceId === instanceId;
    return {
      fromInstanceId: previous.instanceId,
      fromModel: previous.model,
      toInstanceId: instanceId,
      toModel: model,
      // A native thread is bound to the instance and the model it started
      // with, so neither kind of move can be continued in place.
      resumable: false,
      reason: sameInstance
        ? "the model changed, so a new native thread is required and context must be supplied again"
        : "the provider instance changed, so the native thread cannot be resumed and context must be supplied again",
    };
  }

  return {
    survey,
    observeUsage,

    /**
     * Choose where this Sesh's next work runs. Returns a decision rather than
     * throwing for the ordinary refusals, so a pause and a block are both
     * observable with their reason and the full candidate list.
     */
    async route(request: RouteRequest): Promise<RouteDecision> {
      for (const [field, value] of [
        ["projectId", request.projectId],
        ["seshId", request.seshId],
        ["model", request.model],
      ] as const) {
        if (typeof value !== "string" || !label.test(value)) {
          throw new RoutingError("invalid_input", `A route needs ${field}`);
        }
      }
      if (!effortLevels.includes(request.effort)) {
        throw new RoutingError("invalid_input", "Unknown effort level");
      }
      const policy = request.policy;
      validatePolicy(policy);

      // Own-property lookup only: a model named after an Object.prototype
      // member must not inherit its way past the allowlist.
      const allowedModel = Object.hasOwn(policy.models, request.model)
        ? policy.models[request.model]
        : undefined;
      if (!allowedModel || !Array.isArray(allowedModel.efforts)) {
        throw new RoutingError(
          "unsupported",
          `Model ${request.model} is not permitted by the policy`,
          "model_not_permitted",
        );
      }
      if (!allowedModel.efforts.includes(request.effort)) {
        throw new RoutingError(
          "unsupported",
          `Effort ${request.effort} is not permitted for model ${request.model}`,
          "effort_not_permitted",
        );
      }

      const states = await survey(policy, request.quota ?? {});
      const considered = states.map((state) => {
        if (state.health !== "ready") {
          return {
            instanceId: state.instanceId,
            health: state.health,
            reason: state.reason,
          };
        }
        // Readiness is not enough: the instance must actually offer the model.
        if (!state.models.includes(request.model)) {
          return {
            instanceId: state.instanceId,
            health: state.health,
            reason: `does not offer model ${request.model}`,
          };
        }
        return {
          instanceId: state.instanceId,
          health: state.health,
          reason: "ready",
        };
      });

      const previous = store.currentBinding(request.projectId, request.seshId);

      function accountOf(instanceId: string): string {
        const account = Object.hasOwn(policy.accounts, instanceId)
          ? policy.accounts[instanceId]
          : undefined;
        if (typeof account !== "string") {
          throw new RoutingError(
            "invalid_input",
            `Instance ${instanceId} has no declared billing account`,
          );
        }
        return account;
      }

      /** Work in one Sesh stays on one account unless mixing was permitted. */
      function billingPermits(instanceId: string): boolean {
        if (!previous || policy.crossAccount) return true;
        return previous.accountId === accountOf(instanceId);
      }

      function record(state: ProviderState, reason: string): RouteDecision {
        const accountId = accountOf(state.instanceId);
        const handoff = handoffBetween(
          previous,
          state.instanceId,
          request.model,
        );
        const boundAt = clock().toISOString();
        if (
          !previous ||
          previous.instanceId !== state.instanceId ||
          previous.model !== request.model ||
          previous.effort !== request.effort
        ) {
          store.transaction(() => {
            const live = store.currentBinding(
              request.projectId,
              request.seshId,
            );
            store.insertBinding({
              projectId: request.projectId,
              seshId: request.seshId,
              seq: (live?.seq ?? 0) + 1,
              instanceId: state.instanceId,
              accountId,
              driver: state.driver,
              model: request.model,
              effort: request.effort,
              reason: handoff ? handoff.reason : "initial routing",
              boundAt,
            });
          });
        }
        return {
          outcome: "route",
          reason,
          instanceId: state.instanceId,
          model: request.model,
          effort: request.effort,
          accountId,
          quota: null,
          handoff,
          considered,
        };
      }

      function refuse(
        outcome: "pause" | "blocked",
        reason: string,
        state: ProviderState | null,
      ): RouteDecision {
        return {
          outcome,
          reason,
          instanceId: outcome === "pause" ? (state?.instanceId ?? null) : null,
          model: null,
          effort: null,
          accountId:
            outcome === "pause" && state ? accountOf(state.instanceId) : null,
          quota: outcome === "pause" ? (state?.quota ?? null) : null,
          handoff: null,
          considered,
        };
      }

      // The instance this Sesh is meant to use: where it already runs if that
      // instance still offers the model, otherwise the first one the policy
      // lists that does. Health is deliberately not part of this choice, so a
      // provider that is merely unwell cannot be routed around silently.
      const offering = states.filter((state) =>
        state.models.includes(request.model),
      );
      if (offering.length === 0) {
        return refuse("blocked", "model_unavailable", null);
      }
      const preferred =
        (previous &&
          offering.find((state) => state.instanceId === previous.instanceId)) ||
        offering[0];
      if (!preferred) return refuse("blocked", "model_unavailable", null);

      if (preferred.health === "ready") {
        if (!billingPermits(preferred.instanceId)) {
          return refuse("blocked", "mixed_billing", null);
        }
        return record(preferred, "ready");
      }

      if (preferred.health === "quota_blocked") {
        // A quota block pauses. Moving the work elsewhere is a billing
        // decision, so it happens only where the user permitted a fallback.
        if (policy.fallback !== "none") {
          const blockedAccount = accountOf(preferred.instanceId);
          const alternative = offering.find(
            (state) =>
              state.health === "ready" &&
              state.instanceId !== preferred.instanceId &&
              (policy.fallback === "any_permitted" ||
                accountOf(state.instanceId) === blockedAccount) &&
              billingPermits(state.instanceId),
          );
          if (alternative) return record(alternative, "permitted_fallback");
        }
        return refuse("pause", "quota", preferred);
      }

      // Authentication, availability and unknown are all explicit blocks. None
      // of them is resolved by sending the work to a different provider.
      return refuse("blocked", preferred.health, preferred);
    },

    binding(projectId: string, seshId: string): ProviderBinding {
      const found = store.currentBinding(projectId, seshId);
      if (!found) {
        throw new RoutingError(
          "not_found",
          "This Sesh has no provider binding",
        );
      }
      return found;
    },

    history(projectId: string, seshId: string): ProviderBinding[] {
      return store.bindings(projectId, seshId);
    },
  };
}
