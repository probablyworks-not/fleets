/**
 * B5-09 — observed provider usage: dedup, corrections, and attempt and time
 * metrics.
 *
 * Polling a provider returns the same turn over and over. Counting each read
 * would inflate every number, so this module exists to answer one question
 * honestly: what did the provider actually report, and how many distinct
 * things happened.
 *
 * Four commitments, and the first is the one that makes the rest worth having:
 *
 *  - **Unknown is unknown.** A count the provider did not report is null and
 *    stays null. It is never defaulted to zero, never inferred from a sibling
 *    field and never estimated, and the metrics report how many observations
 *    were incomplete rather than quietly summing around them. A zero that
 *    means "we do not know" is a lie that gets added up.
 *  - **A repeat is not an event.** Two identical reports of one turn are one
 *    observation. The digest over the reported content is what decides that,
 *    so dedup does not depend on the caller polling carefully.
 *  - **A correction supersedes.** A later, *different* report for the same
 *    turn is recorded as a new observation that supersedes the previous one.
 *    Metrics read the current report per turn; the superseded one stays, so
 *    the record shows what was believed and when it changed.
 *  - **Only what was observed.** Nothing here reads a credential store,
 *    derives a price, or touches a subscription token or quota. It records
 *    counts a provider volunteered about work Pods itself started.
 *
 * The reader is deliberately a separate, write-free interface: an observer
 * that can write is not an observer.
 */

import { createHash } from "node:crypto";
import { ProviderError, type ProviderDriver } from "./contract.ts";

export const usageSchemaVersion = 1;

/** A count the provider reported, or null when it did not report one. */
export type ReportedCount = number | null;

/**
 * One usage report, as observed. Nothing here is inferred.
 *
 * The token counts come from `observeUsage` in the routing service, which
 * already reads a provider snapshot while preserving unreported counts as
 * null. They are passed in rather than re-derived here, so there is one
 * reading of a provider's numbers rather than two that could disagree.
 */
export type UsageReport = Readonly<{
  projectId: string;
  runId: string;
  /** The task this run was dispatched for, when the caller knows it. */
  taskId: string | null;
  /** Which attempt of that task this run is. One-based. */
  attempt: number;
  provider: ProviderDriver;
  nativeThreadId: string | null;
  /** The native turn the counts belong to. Dedup is per turn. */
  nativeTurnId: string;
  /** Null when the provider did not say which model ran. */
  model: string | null;
  /** Null when the provider did not report an effort or reasoning level. */
  effort: string | null;
  inputTokens: ReportedCount;
  cachedInputTokens: ReportedCount;
  outputTokens: ReportedCount;
  reasoningOutputTokens: ReportedCount;
  /** Provider-reported turn timing, when it reported any. */
  startedAt: string | null;
  endedAt: string | null;
}>;

/** A stored usage event. */
export type UsageEvent = UsageReport &
  Readonly<{
    usageId: string;
    observedAt: string;
    reportDigest: string;
    /** The event that replaced this one, when a correction arrived. */
    supersededBy: string | null;
  }>;

export type RecordOutcome = Readonly<{
  event: UsageEvent;
  /** What the store did with this report. */
  disposition: "recorded" | "duplicate" | "correction";
  /** The event this one superseded, when it was a correction. */
  superseded: UsageEvent | null;
}>;

/**
 * Usage totals over a set of events, with absence reported rather than
 * absorbed. `unknown` counts observations that reported nothing for a field,
 * so a total of 400 over 3 of 5 observations never reads as a total over 5.
 */
export type UsageTotal = Readonly<{
  /** Sum of the values that were reported. Null when none were. */
  total: number | null;
  /** How many current observations reported this field. */
  reported: number;
  /** How many did not. Never folded into the total as zero. */
  unknown: number;
}>;

export type UsageMetrics = Readonly<{
  projectId: string;
  runId: string;
  /** Distinct native turns observed, after dedup. */
  turns: number;
  /** Observations accepted, including corrections. */
  observations: number;
  /** Observations that corrected an earlier report. */
  corrections: number;
  /** Distinct attempts seen for this run's task. */
  attempts: number;
  /** Models observed. Empty when the provider never said. */
  models: readonly string[];
  /** Efforts observed. Empty when the provider never said. */
  efforts: readonly string[];
  /** True when any current observation left model or effort unreported. */
  modelUnknown: boolean;
  effortUnknown: boolean;
  inputTokens: UsageTotal;
  cachedInputTokens: UsageTotal;
  outputTokens: UsageTotal;
  reasoningOutputTokens: UsageTotal;
  /**
   * Milliseconds of provider-reported turn time, summed over turns that
   * reported both ends. Null when none did — not zero.
   */
  providerTimeMs: number | null;
  /** How many turns could not contribute to that figure. */
  providerTimeUnknownTurns: number;
  /**
   * Milliseconds between the first and last observation Pods made. Always
   * known, because Pods made those observations itself — and clearly labelled
   * as observation span rather than provider time, because they differ.
   */
  observedSpanMs: number;
}>;

/** The write side. */
export interface UsageStore {
  transaction<T>(work: () => T): T;
  findByDigest(
    projectId: string,
    runId: string,
    nativeTurnId: string,
    reportDigest: string,
  ): UsageEvent | undefined;
  /** The current (unsuperseded) event for a turn, if any. */
  currentForTurn(
    projectId: string,
    runId: string,
    nativeTurnId: string,
  ): UsageEvent | undefined;
  insertEvent(event: UsageEvent): void;
  supersede(
    projectId: string,
    usageId: string,
    bySupersedingId: string,
  ): boolean;
  listForRun(projectId: string, runId: string): readonly UsageEvent[];
}

/**
 * The read side, with no write method at all. A reader handed this cannot
 * record, correct or delete anything — which is what "the observer stays
 * read-only" has to mean to be worth stating.
 */
export interface UsageReader {
  listForRun(projectId: string, runId: string): readonly UsageEvent[];
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(",")}}`;
}

/**
 * The digest that decides whether a report is a repeat.
 *
 * It covers what the provider said and not when Pods looked, so polling the
 * same unchanged turn produces the same digest however often it is polled.
 * `observedAt` is deliberately excluded: including it would make every poll a
 * new event, which is the bug this is here to prevent.
 */
export function usageReportDigest(observation: UsageReport): string {
  return createHash("sha256")
    .update(
      canonical({
        schemaVersion: usageSchemaVersion,
        projectId: observation.projectId,
        runId: observation.runId,
        taskId: observation.taskId,
        attempt: observation.attempt,
        provider: observation.provider,
        nativeThreadId: observation.nativeThreadId,
        nativeTurnId: observation.nativeTurnId,
        model: observation.model,
        effort: observation.effort,
        inputTokens: observation.inputTokens,
        cachedInputTokens: observation.cachedInputTokens,
        outputTokens: observation.outputTokens,
        reasoningOutputTokens: observation.reasoningOutputTokens,
        startedAt: observation.startedAt,
        endedAt: observation.endedAt,
      }),
    )
    .digest("hex");
}

function requireCount(value: unknown, field: string): ReportedCount {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    // A malformed count is refused rather than coerced. Coercing it would turn
    // a provider bug into a confident number.
    throw new ProviderError(
      "invalid_input",
      `Usage field ${field} must be a non-negative integer or null`,
    );
  }
  return value;
}

function requireLabel(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.trim() === "" || value.length > 200) {
    throw new ProviderError(
      "invalid_input",
      `Usage field ${field} must be a short label or null`,
    );
  }
  return value;
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > 200) {
    throw new ProviderError("invalid_input", `Usage needs ${field}`);
  }
  return value;
}

function normalize(observation: UsageReport): UsageReport {
  if (!observation || typeof observation !== "object") {
    throw new ProviderError("invalid_input", "Expected a usage observation");
  }
  if (observation.provider !== "claude" && observation.provider !== "codex") {
    throw new ProviderError(
      "invalid_input",
      "Usage must name the provider that reported it",
    );
  }
  if (!Number.isSafeInteger(observation.attempt) || observation.attempt < 1) {
    throw new ProviderError(
      "invalid_input",
      "Usage needs the attempt number, counting from one",
    );
  }
  for (const [field, value] of [
    ["startedAt", observation.startedAt],
    ["endedAt", observation.endedAt],
  ] as const) {
    if (
      value !== null &&
      value !== undefined &&
      Number.isNaN(Date.parse(value))
    ) {
      throw new ProviderError(
        "invalid_input",
        `Usage field ${field} must be a timestamp or null`,
      );
    }
  }
  return Object.freeze({
    projectId: requireText(observation.projectId, "a project"),
    runId: requireText(observation.runId, "a run"),
    taskId: requireLabel(observation.taskId, "taskId"),
    attempt: observation.attempt,
    provider: observation.provider,
    nativeThreadId: requireLabel(observation.nativeThreadId, "nativeThreadId"),
    nativeTurnId: requireText(observation.nativeTurnId, "a native turn"),
    model: requireLabel(observation.model, "model"),
    effort: requireLabel(observation.effort, "effort"),
    inputTokens: requireCount(observation.inputTokens, "inputTokens"),
    cachedInputTokens: requireCount(
      observation.cachedInputTokens,
      "cachedInputTokens",
    ),
    outputTokens: requireCount(observation.outputTokens, "outputTokens"),
    reasoningOutputTokens: requireCount(
      observation.reasoningOutputTokens,
      "reasoningOutputTokens",
    ),
    startedAt: observation.startedAt ?? null,
    endedAt: observation.endedAt ?? null,
  });
}

/** Sums one field over the current observations, keeping absence visible. */
function total(
  events: readonly UsageEvent[],
  pick: (event: UsageEvent) => ReportedCount,
): UsageTotal {
  let sum = 0;
  let reported = 0;
  let unknown = 0;
  for (const event of events) {
    const value = pick(event);
    if (value === null) unknown += 1;
    else {
      sum += value;
      reported += 1;
    }
  }
  return Object.freeze({
    // Null rather than 0 when nothing was reported: no observation means no
    // total, and a zero here would be indistinguishable from a real zero.
    total: reported === 0 ? null : sum,
    reported,
    unknown,
  });
}

/**
 * Metrics over a run's observations. Pure, so the read-only observer computes
 * exactly the same figures as the recorder from exactly the same rows — rather
 * than a second implementation that could drift from it.
 *
 * Every total carries how many observations contributed and how many could
 * not, so no figure here can be read as covering more than it does.
 */
export function computeUsageMetrics(
  projectId: string,
  runId: string,
  all: readonly UsageEvent[],
): UsageMetrics {
  const events = all.filter((event) => event.supersededBy === null);
  const turns = new Set(events.map((event) => event.nativeTurnId));
  const models = new Set<string>();
  const efforts = new Set<string>();
  let modelUnknown = false;
  let effortUnknown = false;
  let providerTimeMs: number | null = null;
  let providerTimeUnknownTurns = 0;

  for (const event of events) {
    if (event.model === null) modelUnknown = true;
    else models.add(event.model);
    if (event.effort === null) effortUnknown = true;
    else efforts.add(event.effort);
    if (event.startedAt !== null && event.endedAt !== null) {
      const span = Date.parse(event.endedAt) - Date.parse(event.startedAt);
      // A negative span is not a duration; it is a provider reporting
      // something inconsistent, and it is counted as unknown rather than
      // subtracted from a real total.
      if (Number.isFinite(span) && span >= 0) {
        providerTimeMs = (providerTimeMs ?? 0) + span;
      } else providerTimeUnknownTurns += 1;
    } else providerTimeUnknownTurns += 1;
  }

  const observedTimes = all
    .map((event) => Date.parse(event.observedAt))
    .filter((value) => Number.isFinite(value));

  return Object.freeze({
    projectId,
    runId,
    turns: turns.size,
    observations: all.length,
    corrections: all.filter((event) => event.supersededBy !== null).length,
    attempts: new Set(events.map((event) => event.attempt)).size,
    models: Object.freeze([...models].sort()),
    efforts: Object.freeze([...efforts].sort()),
    modelUnknown,
    effortUnknown,
    inputTokens: total(events, (event) => event.inputTokens),
    cachedInputTokens: total(events, (event) => event.cachedInputTokens),
    outputTokens: total(events, (event) => event.outputTokens),
    reasoningOutputTokens: total(
      events,
      (event) => event.reasoningOutputTokens,
    ),
    providerTimeMs,
    providerTimeUnknownTurns,
    observedSpanMs:
      observedTimes.length === 0
        ? 0
        : Math.max(...observedTimes) - Math.min(...observedTimes),
  });
}

export function providerUsage(
  store: UsageStore,
  createId: () => string,
  clock: () => Date,
) {
  return {
    /**
     * Record one observation. An identical report of the same turn is a
     * duplicate and changes nothing; a different one is a correction that
     * supersedes the previous report.
     */
    record(input: UsageReport): RecordOutcome {
      const observation = normalize(input);
      const digest = usageReportDigest(observation);

      return store.transaction(() => {
        const existing = store.findByDigest(
          observation.projectId,
          observation.runId,
          observation.nativeTurnId,
          digest,
        );
        if (existing) {
          // Exactly what polling produces. Counting it would inflate every
          // figure derived from these rows.
          return Object.freeze({
            event: existing,
            disposition: "duplicate" as const,
            superseded: null,
          });
        }

        const current = store.currentForTurn(
          observation.projectId,
          observation.runId,
          observation.nativeTurnId,
        );
        const event: UsageEvent = Object.freeze({
          ...observation,
          usageId: createId(),
          observedAt: clock().toISOString(),
          reportDigest: digest,
          supersededBy: null,
        });
        store.insertEvent(event);
        if (current) {
          // A second, different report for one turn. The earlier one is not
          // overwritten: it is marked as replaced, so the record keeps what
          // was believed and when it changed.
          if (
            !store.supersede(
              observation.projectId,
              current.usageId,
              event.usageId,
            )
          ) {
            throw new ProviderError(
              "invalid_state",
              `Usage event ${current.usageId} was superseded concurrently`,
            );
          }
          return Object.freeze({
            event,
            disposition: "correction" as const,
            superseded: Object.freeze({
              ...current,
              supersededBy: event.usageId,
            }),
          });
        }
        return Object.freeze({
          event,
          disposition: "recorded" as const,
          superseded: null,
        });
      });
    },

    /** Every event for a run, superseded ones included, oldest first. */
    history(projectId: string, runId: string): readonly UsageEvent[] {
      return Object.freeze(store.listForRun(projectId, runId));
    },

    /** The current report per turn: corrections applied, duplicates absent. */
    current(projectId: string, runId: string): readonly UsageEvent[] {
      return Object.freeze(
        store
          .listForRun(projectId, runId)
          .filter((event) => event.supersededBy === null),
      );
    },

    /**
     * Metrics over a run's current observations.
     *
     * Every total carries how many observations contributed and how many could
     * not, so no figure here can be read as covering more than it does.
     */
    metrics(projectId: string, runId: string): UsageMetrics {
      return computeUsageMetrics(
        projectId,
        runId,
        store.listForRun(projectId, runId),
      );
    },
  };
}

/**
 * A reader over the same rows, with no way to write them.
 *
 * Handing this to anything that only needs to look is what keeps "the observer
 * remains read-only" a property of the type rather than a promise in a doc.
 */
export function usageObserver(reader: UsageReader) {
  return {
    history(projectId: string, runId: string): readonly UsageEvent[] {
      return Object.freeze(reader.listForRun(projectId, runId));
    },
    current(projectId: string, runId: string): readonly UsageEvent[] {
      return Object.freeze(
        reader
          .listForRun(projectId, runId)
          .filter((event) => event.supersededBy === null),
      );
    },
    metrics(projectId: string, runId: string): UsageMetrics {
      return computeUsageMetrics(
        projectId,
        runId,
        reader.listForRun(projectId, runId),
      );
    },
  };
}
