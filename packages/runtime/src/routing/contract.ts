import type {
  ProviderCapability,
  ProviderDriver,
} from "../provider/contract.ts";

// Routing decides which provider instance, model and effort a piece of work
// goes to, and refuses rather than guesses. A provider that is not observably
// ready is never routed to, a quota block pauses instead of silently moving
// the work somewhere else, and work inside one Sesh stays on one billing
// account unless the user has explicitly permitted mixing.

export type RoutingErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "unsupported"
  | "blocked"
  | "paused";

export class RoutingError extends Error {
  readonly code: RoutingErrorCode;
  readonly reason: string;
  constructor(code: RoutingErrorCode, message: string, reason: string = code) {
    super(message);
    this.name = "RoutingError";
    this.code = code;
    this.reason = reason;
  }
}

/**
 * What is observably true about a provider instance right now. `unknown` is a
 * real state and is never read as ready: an instance whose authentication or
 * availability could not be established is not a candidate.
 */
export type ProviderHealth =
  | "ready"
  | "auth_required"
  | "quota_blocked"
  | "unavailable"
  | "unknown";

export const routableHealth: readonly ProviderHealth[] = ["ready"];

export type EffortLevel = "low" | "medium" | "high";

export const effortLevels: readonly EffortLevel[] = ["low", "medium", "high"];

export type ProviderState = Readonly<{
  instanceId: string;
  driver: ProviderDriver;
  health: ProviderHealth;
  reason: string;
  /** Present only while the instance is quota blocked. */
  quota: QuotaBlock | null;
  models: readonly string[];
}>;

export type QuotaBlock = Readonly<{
  resetAt: string;
  autoResume: boolean;
}>;

/**
 * What the user has permitted. Nothing here is inferred from provider output:
 * the allowed instances, the models and their effort levels, and the billing
 * account each instance belongs to are all declared.
 */
export type RoutePolicy = Readonly<{
  /** Candidate order is this order, so routing is deterministic. */
  allowedInstances: readonly string[];
  /** Allowed models, each with the effort levels permitted for it. */
  models: Readonly<
    Record<string, { readonly efforts: readonly EffortLevel[] }>
  >;
  /** instanceId to billing account. Unlisted instances are not routable. */
  accounts: Readonly<Record<string, string>>;
  /**
   * Whether routing may move to another instance when the chosen one is quota
   * blocked. `none` is the default: a block pauses and a person decides.
   */
  fallback: "none" | "same_account" | "any_permitted";
  /**
   * Explicit permission to serve one Sesh from more than one billing account.
   * Without it a Sesh stays on the account it was first bound to.
   */
  crossAccount: boolean;
}>;

export type RouteOutcome = "route" | "pause" | "blocked";

/** A move between provider instances or models, and whether it can resume. */
export type ContextHandoff = Readonly<{
  fromInstanceId: string;
  fromModel: string;
  toInstanceId: string;
  toModel: string;
  /**
   * True only when the native thread can be continued. A different instance or
   * a different model means a fresh thread and the context must be supplied
   * again; routing never claims a resume it cannot perform.
   */
  resumable: boolean;
  reason: string;
}>;

export type RouteDecision = Readonly<{
  outcome: RouteOutcome;
  reason: string;
  instanceId: string | null;
  model: string | null;
  effort: EffortLevel | null;
  accountId: string | null;
  /** Set when the outcome is a quota pause. */
  quota: QuotaBlock | null;
  /** Set when a route changes the instance or model the Sesh was using. */
  handoff: ContextHandoff | null;
  /** Every candidate and why it was or was not chosen, for audit. */
  considered: readonly Readonly<{
    instanceId: string;
    health: ProviderHealth;
    reason: string;
  }>[];
}>;

/** One step in a Sesh's provider history. The last step is the live binding. */
export type ProviderBinding = Readonly<{
  projectId: string;
  seshId: string;
  seq: number;
  instanceId: string;
  accountId: string;
  driver: ProviderDriver;
  model: string;
  effort: EffortLevel;
  reason: string;
  boundAt: string;
}>;

export interface RoutingStore {
  transaction<T>(work: () => T): T;
  currentBinding(
    projectId: string,
    seshId: string,
  ): ProviderBinding | undefined;
  insertBinding(binding: ProviderBinding): void;
  bindings(projectId: string, seshId: string): ProviderBinding[];
}

/**
 * Token counts as the provider reported them. A count the provider did not
 * report stays null and is listed in `unknown`: it is never defaulted to zero,
 * because an unreported count is not a count of nothing.
 */
export type UsageObservation = Readonly<{
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  reasoningOutputTokens: number | null;
  /** Names of the counts the provider did not report. */
  unknown: readonly string[];
  /** Only set when every count is known. */
  totalTokens: number | null;
  complete: boolean;
}>;

export type CapabilityReader = () => Promise<ProviderCapability[]>;
