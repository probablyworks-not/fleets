import { createHash } from "node:crypto";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  operationRules,
  PolicyError,
  type ActionApproval,
  type ActionTarget,
  type ExternalAction,
  type PolicyDecision,
  type PolicyScope,
} from "./contract.ts";

/**
 * Resolves a path to its real location. Injected so the policy stays pure and
 * testable, and so symlink escape is judged on the actual filesystem rather
 * than on string shape alone.
 */
export type PathResolver = (path: string) => string;

const printable = /^[\x20-\x7e]{1,512}$/;

function deny(reason: string, targetDigest: string): PolicyDecision {
  return { outcome: "deny", reason, rule: null, targetDigest };
}

/** Canonical description of a target, so an approval cannot be reaimed. */
export function targetDigest(operation: string, target: ActionTarget): string {
  const canonical =
    target.kind === "path"
      ? ["path", target.path]
      : target.kind === "process"
        ? [
            "process",
            [...target.argv],
            target.cwd,
            Object.keys(target.env).sort(),
          ]
        : ["endpoint", target.url, target.summary];
  return createHash("sha256")
    .update(JSON.stringify([operation, canonical]))
    .digest("hex");
}

/** A redacted summary. Argument and environment values are never included. */
export function summarize(action: ExternalAction): string {
  const { target } = action;
  if (target.kind === "path") return `${action.operation} ${target.path}`;
  if (target.kind === "process") {
    const names = Object.keys(target.env).sort().join(",");
    return `${action.operation} ${target.argv[0] ?? ""} (${target.argv.length - 1} args) cwd=${target.cwd} env=[${names}]`;
  }
  try {
    const url = new URL(target.url);
    // Host and scheme only: a query string can carry a credential.
    return `${action.operation} ${url.protocol}//${url.host}`;
  } catch {
    return `${action.operation} <unparsable endpoint>`;
  }
}

function sameScope(a: ExternalAction, b: ActionApproval): boolean {
  return (
    a.scope.projectId === b.scope.projectId &&
    a.scope.seshId === b.scope.seshId &&
    a.scope.planRevision === b.scope.planRevision &&
    a.scope.taskId === b.scope.taskId &&
    a.contract.revision === b.contract.revision &&
    a.contract.digest === b.contract.digest
  );
}

/** True when `path` is the root itself or genuinely inside it. */
function within(root: string, path: string): boolean {
  if (path === root) return true;
  const step = relative(root, path);
  return step.length > 0 && !step.startsWith("..") && !isAbsolute(step);
}

function canonical(
  path: string,
  resolver: PathResolver,
): { real: string } | { error: string } {
  if (typeof path !== "string" || !printable.test(path)) {
    return { error: "path_not_printable_ascii" };
  }
  if (!isAbsolute(path) || resolve(path) !== path) {
    return { error: "path_not_absolute_canonical" };
  }
  if (path.split("/").includes("..")) return { error: "path_traversal" };
  // A file that does not exist yet is the normal case for a write, so resolve
  // the nearest existing ancestor and re-attach the remainder. realpath on the
  // ancestor still defeats a symlink that points out of scope, because the
  // containment check below runs on the resolved result.
  const parts = path.split("/");
  const remainder: string[] = [];
  for (let depth = parts.length; depth > 0; depth -= 1) {
    const candidate = parts.slice(0, depth).join("/") || "/";
    try {
      const real = resolver(candidate);
      return {
        real: remainder.length ? join(real, ...remainder.reverse()) : real,
      };
    } catch {
      const last = parts[depth - 1];
      if (last === undefined || last === "")
        return { error: "path_unresolvable" };
      remainder.push(last);
    }
  }
  return { error: "path_unresolvable" };
}

function validate(action: ExternalAction): void {
  const { scope, contract, idempotencyKey, actor, operation } = action;
  for (const [field, value] of [
    ["projectId", scope.projectId],
    ["seshId", scope.seshId],
    ["taskId", scope.taskId],
    ["actor", actor],
    ["operation", operation],
    ["idempotencyKey", idempotencyKey],
  ] as const) {
    if (typeof value !== "string" || !printable.test(value)) {
      throw new PolicyError("invalid_input", `Action needs a valid ${field}`);
    }
  }
  if (!Number.isSafeInteger(scope.planRevision) || scope.planRevision < 1) {
    throw new PolicyError("invalid_input", "Action needs a plan revision");
  }
  if (
    !Number.isSafeInteger(contract.revision) ||
    contract.revision < 1 ||
    !/^[0-9a-f]{64}$/.test(contract.digest)
  ) {
    throw new PolicyError("invalid_input", "Action needs a contract reference");
  }
}

/**
 * Decide one action. Returns a decision rather than throwing for policy
 * outcomes, so the caller can journal a denial as evidence. Only malformed
 * input throws.
 */
export function evaluate(
  action: ExternalAction,
  policy: PolicyScope,
  approval: ActionApproval | undefined,
  resolver: PathResolver,
  now: string,
): PolicyDecision {
  validate(action);
  const digest = targetDigest(action.operation, action.target);

  if (
    action.scope.projectId !== policy.scope.projectId ||
    action.scope.seshId !== policy.scope.seshId ||
    action.scope.planRevision !== policy.scope.planRevision ||
    action.scope.taskId !== policy.scope.taskId
  ) {
    return deny("outside_task_scope", digest);
  }
  if (
    action.contract.revision !== policy.contract.revision ||
    action.contract.digest !== policy.contract.digest
  ) {
    return deny("stale_contract", digest);
  }

  const rule = operationRules[action.operation];
  // Default deny: an operation this version does not know is never attempted.
  if (!rule) return deny("unknown_operation", digest);

  const expectedKind =
    rule.category === "filesystem"
      ? "path"
      : rule.category === "process"
        ? "process"
        : "endpoint";
  if (action.target.kind !== expectedKind) {
    return deny("target_kind_mismatch", digest);
  }

  if (action.target.kind === "path") {
    const resolved = canonical(action.target.path, resolver);
    if ("error" in resolved) return deny(resolved.error, digest);
    const roots = policy.writeRoots.map((root) => resolve(root));
    if (!roots.some((root) => within(root, resolved.real))) {
      return deny("path_outside_scope", digest);
    }
    if (
      policy.protectedPaths
        .map((path) => resolve(path))
        .some(
          (path) => within(path, resolved.real) || within(resolved.real, path),
        )
    ) {
      // Protected checks, fixtures and baselines are never writable by the
      // actor they judge, even inside an approved root.
      if (rule.effect !== "read") return deny("protected_path", digest);
    }
  }

  if (action.target.kind === "process") {
    const { argv, cwd, env } = action.target;
    if (
      !Array.isArray(argv) ||
      argv.length === 0 ||
      argv.some((item) => typeof item !== "string" || !printable.test(item))
    ) {
      return deny("argv_invalid", digest);
    }
    if (!policy.allowedCommands.includes(argv[0] as string)) {
      return deny("command_not_allowlisted", digest);
    }
    const resolvedCwd = canonical(cwd, resolver);
    if ("error" in resolvedCwd) return deny(resolvedCwd.error, digest);
    if (
      !policy.writeRoots
        .map((root) => resolve(root))
        .some((root) => within(root, resolvedCwd.real))
    ) {
      return deny("cwd_outside_scope", digest);
    }
    const names = Object.keys(env);
    if (names.some((name) => !policy.allowedEnv.includes(name))) {
      return deny("env_not_allowlisted", digest);
    }
  }

  if (rule.effect === "read" || rule.effect === "write") {
    return {
      outcome: "allow",
      reason: "within_scope",
      rule,
      targetDigest: digest,
    };
  }

  // Destructive and external effects need an explicit, exactly matching,
  // unexpired approval. Anything else is refused.
  if (!approval)
    return {
      outcome: "needs_approval",
      reason: "no_approval",
      rule,
      targetDigest: digest,
    };
  if (approval.decision !== "approved")
    return deny("approval_declined", digest);
  if (!sameScope(action, approval)) return deny("approval_other_scope", digest);
  if (approval.operation !== action.operation) {
    return deny("approval_other_operation", digest);
  }
  if (approval.targetDigest !== digest)
    return deny("approval_other_target", digest);
  if (approval.expiresAt !== null && approval.expiresAt <= now) {
    return deny("approval_expired", digest);
  }
  return {
    outcome: "allow",
    reason: "approved",
    rule,
    targetDigest: digest,
  };
}
