import { PlanError, validatePlan } from "@flock/domain";
import type { PlanContract, Scope } from "@flock/domain";
import {
  ConductorError,
  type OpenSesh,
  type ValidatedProposal,
} from "./contract.ts";

const label = /^[\x20-\x7e]{1,200}$/;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a proposal object",
      "not_an_object",
    );
  }
  return value as Record<string, unknown>;
}

/**
 * Parses and validates a model's proposal. Code decides; the model only
 * suggests. Shape, scope, graph and authority are all checked here, and a
 * proposal that fails any of them is rejected rather than repaired, because
 * silently fixing model output hides what the model actually produced.
 */
export function validateProposal(
  raw: unknown,
  context: Readonly<{
    seshes: readonly OpenSesh[];
    /** Scope the task is authorized to touch. A proposal may not exceed it. */
    authorizedScope: readonly Scope[];
    maxTasks?: number;
  }>,
): ValidatedProposal {
  const input = object(raw);
  const action = input.action;
  if (action !== "attach" && action !== "create") {
    throw new ConductorError(
      "invalid_proposal",
      "Proposal action must be attach or create",
      "unknown_action",
    );
  }
  const title = input.title;
  if (typeof title !== "string" || !label.test(title) || !title.trim()) {
    throw new ConductorError(
      "invalid_proposal",
      "Proposal needs a printable title",
      "invalid_title",
    );
  }

  let seshId: string | null = null;
  if (action === "attach") {
    const proposed = input.seshId;
    if (typeof proposed !== "string" || !label.test(proposed)) {
      throw new ConductorError(
        "invalid_proposal",
        "An attach proposal needs a Sesh ID",
        "missing_sesh",
      );
    }
    const target = context.seshes.find((sesh) => sesh.seshId === proposed);
    // A model may not invent a Sesh, nor attach to a canceled one.
    if (!target) {
      throw new ConductorError(
        "invalid_proposal",
        `Proposed Sesh ${proposed} does not exist`,
        "unknown_sesh",
      );
    }
    if (target.status !== "draft") {
      throw new ConductorError(
        "invalid_proposal",
        `Proposed Sesh ${proposed} is not open`,
        "sesh_not_open",
      );
    }
    seshId = proposed;
  } else if (input.seshId !== undefined && input.seshId !== null) {
    throw new ConductorError(
      "invalid_proposal",
      "A create proposal must not name a Sesh",
      "unexpected_sesh",
    );
  }

  let plan: PlanContract;
  try {
    // Reuse the domain's own graph and scope validation rather than a second
    // weaker copy: cycles, dangling dependencies and overlapping unordered
    // write scope are rejected by the same rule the plan store enforces.
    plan = validatePlan(object(input.plan) as unknown as PlanContract);
  } catch (error) {
    if (error instanceof PlanError) {
      throw new ConductorError(
        "invalid_proposal",
        `Proposed plan is invalid: ${error.message}`,
        error.code,
      );
    }
    throw error;
  }

  const maxTasks = context.maxTasks ?? 24;
  if (plan.tasks.length > maxTasks) {
    throw new ConductorError(
      "invalid_proposal",
      `Proposed plan has ${plan.tasks.length} tasks, over the limit of ${maxTasks}`,
      "fanout_exceeded",
    );
  }

  // Authority: every proposed write must fall inside the scope the caller is
  // already permitted to touch. A model cannot widen its own permission.
  for (const entry of plan.scope) {
    if (
      !context.authorizedScope.some((allowed) => coversScope(allowed, entry))
    ) {
      throw new ConductorError(
        "unauthorized",
        `Proposed scope ${entry.path} is outside the authorized scope`,
        "scope_not_authorized",
      );
    }
  }

  return { action, seshId, title, plan, scope: plan.scope };
}

/** True when `allowed` contains `entry` and permits its access. */
function coversScope(allowed: Scope, entry: Scope): boolean {
  const parent = allowed.path.toLowerCase();
  const child = entry.path.toLowerCase();
  const contained = child === parent || child.startsWith(parent + "/");
  if (!contained) return false;
  return allowed.access === "write" || entry.access === "read";
}
