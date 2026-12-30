/**
 * B5-14 (ADR-017) — the advisor port and its validated suggestion envelope.
 *
 * An advisor *suggests*. It never decides. Everything it returns is parsed,
 * schema-checked and authority-checked here before it can reach any product
 * record, and a suggestion that fails any check is **rejected rather than
 * repaired**, because silently fixing model output hides what the model
 * actually produced.
 *
 * This module deliberately contains no model. It defines the shape of advice,
 * validates it, and ships a deterministic fake that exercises the whole path
 * with **no provider contact**. Live wiring is B5-19 and is blocked on native
 * dispatch; nothing here depends on it.
 *
 * What stops a bad suggestion doing damage is not this file alone: validation
 * establishes that a suggestion is *well formed and within authority*, and the
 * monotonicity reducer (B5-15) establishes that even a well-formed suggestion
 * can only make the system more cautious.
 */

import { PlanError, validatePlan } from "@flock/domain";
import type { PlanContract, Scope } from "@flock/domain";
import { ConductorError } from "./contract.ts";
import type {
  AdvisorEnvelope,
  AdvisorRequest,
  AdvisorSuggestion,
  ClassificationOutcome,
} from "./contract.ts";

/** The envelope schema this build understands. An older or newer one fails closed. */
export const advisorSchemaVersion = 1;

const digestPattern = /^[0-9a-f]{64}$/;
const label = /^[\x20-\x7e]{1,200}$/;
const sentence = /^[\x20-\x7e]{1,500}$/;

export const maxAdvisorRisks = 20;
export const maxAdvisorQuestions = 10;
export const maxAdvisorRoles = 12;
export const maxAdvisorCitations = 100;

const outcomes: readonly ClassificationOutcome[] = [
  "attach",
  "create",
  "conflict",
];

function object(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ConductorError(
      "invalid_proposal",
      `Expected ${what} to be an object`,
      "not_an_object",
    );
  }
  return value as Record<string, unknown>;
}

/**
 * Rejects any key the envelope does not declare. A model that returns an extra
 * field is not quietly trimmed: an unexpected key is the shape of an attempt to
 * smuggle something past validation, and it is reported.
 */
function onlyKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
  what: string,
): void {
  const extra = Object.keys(input).filter((key) => !allowed.includes(key));
  if (extra.length > 0) {
    throw new ConductorError(
      "invalid_proposal",
      `${what} has unexpected fields: ${extra.sort().join(", ")}`,
      "unexpected_field",
    );
  }
}

function text(value: unknown, what: string, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value) || !value.trim()) {
    throw new ConductorError(
      "invalid_proposal",
      `${what} must be printable text within its length limit`,
      "invalid_text",
    );
  }
  return value;
}

function optionalText(
  value: unknown,
  what: string,
  pattern: RegExp,
): string | null {
  return value === undefined || value === null
    ? null
    : text(value, what, pattern);
}

function list(
  value: unknown,
  what: string,
  max: number,
  pattern: RegExp,
): readonly string[] {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) {
    throw new ConductorError(
      "invalid_proposal",
      `${what} must be a list`,
      "not_a_list",
    );
  }
  if (value.length > max) {
    throw new ConductorError(
      "invalid_proposal",
      `${what} holds ${value.length} entries, over the limit of ${max}`,
      "list_too_long",
    );
  }
  return Object.freeze(
    value.map((entry) => text(entry, `${what} entry`, pattern)),
  );
}

function scopeList(value: unknown, what: string): readonly Scope[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    throw new ConductorError(
      "invalid_proposal",
      `${what} must be a list`,
      "not_a_list",
    );
  }
  return Object.freeze(
    value.map((entry) => {
      const item = object(entry, `${what} entry`);
      onlyKeys(item, ["path", "access"], `${what} entry`);
      const access = item.access;
      if (access !== "read" && access !== "write") {
        throw new ConductorError(
          "invalid_proposal",
          `${what} entry needs an access of read or write`,
          "invalid_access",
        );
      }
      return Object.freeze({
        path: text(item.path, `${what} path`, label),
        access,
      });
    }),
  );
}

/** True when `allowed` contains `entry` and permits its access. */
export function scopeCovers(allowed: Scope, entry: Scope): boolean {
  const parent = allowed.path.toLowerCase();
  const child = entry.path.toLowerCase();
  const contained = child === parent || child.startsWith(parent + "/");
  if (!contained) return false;
  return allowed.access === "write" || entry.access === "read";
}

/**
 * Validates one advisor envelope against the request it answers.
 *
 * Three kinds of check, in order: the envelope is well formed; it answers *this*
 * request and not a stale one; and nothing in it exceeds the authority the
 * caller already holds. A model cannot widen its own permission, and it cannot
 * answer a question about a situation it did not see.
 */
export function validateAdvisorEnvelope(
  raw: unknown,
  request: AdvisorRequest,
): AdvisorEnvelope {
  const input = object(raw, "an advisor envelope");
  onlyKeys(
    input,
    [
      "schemaVersion",
      "promptDigest",
      "contextDigest",
      "model",
      "effort",
      "receivedAt",
      "suggestion",
    ],
    "The envelope",
  );
  if (input.schemaVersion !== advisorSchemaVersion) {
    // Fails closed: an envelope from an unsupported schema is refused, never
    // interpreted on a best-effort basis.
    throw new ConductorError(
      "invalid_proposal",
      `Advisor envelope schema ${String(input.schemaVersion)} is not supported; this build understands ${advisorSchemaVersion}`,
      "unsupported_schema",
    );
  }
  const promptDigest = text(input.promptDigest, "Prompt digest", digestPattern);
  const contextDigest = text(
    input.contextDigest,
    "Context digest",
    digestPattern,
  );
  // The advice must answer the situation it was given. A digest from another
  // snapshot means the advisor saw a different world.
  if (contextDigest !== request.contextDigest) {
    throw new ConductorError(
      "stale_revision",
      "Advisor answered a different situational snapshot than the one supplied",
      "context_mismatch",
    );
  }
  const model = text(input.model, "Model", label);
  const effort = text(input.effort, "Effort", label);
  const receivedAt = text(input.receivedAt, "Received at", label);

  const given = object(input.suggestion, "the suggestion");
  onlyKeys(
    given,
    [
      "restatedIntent",
      "routing",
      "risks",
      "questions",
      "template",
      "roles",
      "plan",
      "scope",
      "maxTasks",
      "citations",
    ],
    "The suggestion",
  );

  let routing: AdvisorSuggestion["routing"] = null;
  if (given.routing !== undefined && given.routing !== null) {
    const proposed = object(given.routing, "the routing suggestion");
    onlyKeys(
      proposed,
      ["outcome", "seshId", "reason"],
      "The routing suggestion",
    );
    const outcome = proposed.outcome;
    if (!outcomes.includes(outcome as ClassificationOutcome)) {
      throw new ConductorError(
        "invalid_proposal",
        "Routing outcome must be attach, create or conflict",
        "unknown_action",
      );
    }
    let seshId: string | null = null;
    if (outcome === "attach") {
      seshId = text(proposed.seshId, "Routing Sesh ID", label);
      // A model may not invent a Session: it may only name one that was in the
      // candidates it was shown.
      if (!request.candidates.some((entry) => entry.seshId === seshId)) {
        throw new ConductorError(
          "invalid_proposal",
          `Routing names Sesh ${seshId}, which was not among the candidates supplied`,
          "unknown_sesh",
        );
      }
    } else if (proposed.seshId !== undefined && proposed.seshId !== null) {
      throw new ConductorError(
        "invalid_proposal",
        `A ${outcome} routing suggestion must not name a Sesh`,
        "unexpected_sesh",
      );
    }
    routing = Object.freeze({
      outcome: outcome as ClassificationOutcome,
      seshId,
      reason: text(proposed.reason, "Routing reason", sentence),
    });
  }

  let plan: PlanContract | null = null;
  if (given.plan !== undefined && given.plan !== null) {
    try {
      // The domain's own graph and scope validation, not a second weaker copy.
      plan = validatePlan(
        object(given.plan, "the plan") as unknown as PlanContract,
      );
    } catch (error) {
      if (error instanceof PlanError) {
        throw new ConductorError(
          "invalid_proposal",
          `Suggested plan is invalid: ${error.message}`,
          error.code,
        );
      }
      throw error;
    }
    if (plan.tasks.length > request.maxTasks) {
      throw new ConductorError(
        "invalid_proposal",
        `Suggested plan has ${plan.tasks.length} tasks, over the limit of ${request.maxTasks}`,
        "fanout_exceeded",
      );
    }
    for (const entry of plan.scope) {
      if (
        !request.authorizedScope.some((allowed) => scopeCovers(allowed, entry))
      ) {
        throw new ConductorError(
          "unauthorized",
          `Suggested scope ${entry.path} is outside the authorized scope`,
          "scope_not_authorized",
        );
      }
    }
  }

  const scope = scopeList(given.scope, "Suggested scope");
  if (scope) {
    for (const entry of scope) {
      if (
        !request.authorizedScope.some((allowed) => scopeCovers(allowed, entry))
      ) {
        throw new ConductorError(
          "unauthorized",
          `Suggested scope ${entry.path} is outside the authorized scope`,
          "scope_not_authorized",
        );
      }
    }
  }

  let maxTasks: number | null = null;
  if (given.maxTasks !== undefined && given.maxTasks !== null) {
    if (
      !Number.isSafeInteger(given.maxTasks) ||
      (given.maxTasks as number) < 1
    ) {
      throw new ConductorError(
        "invalid_proposal",
        "Suggested task limit must be a whole number of at least 1",
        "invalid_limit",
      );
    }
    maxTasks = given.maxTasks as number;
  }

  const suggestion: AdvisorSuggestion = Object.freeze({
    restatedIntent: optionalText(
      given.restatedIntent,
      "Restated intent",
      sentence,
    ),
    routing,
    risks: list(given.risks, "Risks", maxAdvisorRisks, sentence),
    questions: list(
      given.questions,
      "Questions",
      maxAdvisorQuestions,
      sentence,
    ),
    template: optionalText(given.template, "Template", label),
    roles: list(given.roles, "Roles", maxAdvisorRoles, label),
    plan,
    scope,
    maxTasks,
    citations: list(given.citations, "Citations", maxAdvisorCitations, label),
  });

  return Object.freeze({
    schemaVersion: advisorSchemaVersion,
    promptDigest,
    contextDigest,
    model,
    effort,
    receivedAt,
    suggestion,
  });
}

/**
 * A deterministic advisor, for exercising the whole path with no provider
 * contact. It is **not a simulation of a model's judgement** and must never be
 * read as evidence that a real advisor would help: it returns fixed advice so
 * that validation, the reducer and the proposal path can be tested offline.
 */
export function fakeAdvisor(
  suggestion: Partial<AdvisorSuggestion> = {},
  overrides: Partial<Omit<AdvisorEnvelope, "suggestion">> = {},
): (request: AdvisorRequest) => AdvisorEnvelope {
  return (request) =>
    Object.freeze({
      schemaVersion: advisorSchemaVersion,
      promptDigest: "0".repeat(64),
      contextDigest: request.contextDigest,
      model: "fake",
      effort: "none",
      receivedAt: "1970-01-01T00:00:00.000Z",
      ...overrides,
      suggestion: Object.freeze({
        restatedIntent: null,
        routing: null,
        risks: Object.freeze([]),
        questions: Object.freeze([]),
        template: null,
        roles: Object.freeze([]),
        plan: null,
        scope: null,
        maxTasks: null,
        citations: Object.freeze([]),
        ...suggestion,
      }),
    });
}
