export type Risk = "low" | "medium" | "high";
export type Scope = Readonly<{ path: string; access: "read" | "write" }>;

export type TaskContract = Readonly<{
  id: string;
  role: string;
  goalId: string;
  goalRevision: number;
  expectedResult: string;
  risk: Risk;
  scope: readonly Scope[];
  dependsOn: readonly string[];
}>;

export type PlanContract = Readonly<{
  scope: readonly Scope[];
  tasks: readonly TaskContract[];
}>;

export type PlanRevision = Readonly<{
  seshId: string;
  revision: number;
  createdAt: string;
  digest: string;
  contract: PlanContract;
}>;

type ErrorCode =
  | "invalid_input"
  | "invalid_scope"
  | "scope_conflict"
  | "dangling_dependency"
  | "cycle"
  | "not_found"
  | "stale_revision"
  | "invalid_state";

export class PlanError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "PlanError";
    this.code = code;
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pathKey(path: string): string {
  return path.toLowerCase();
}

function covers(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent + "/");
}

function validateScopes(scopes: readonly Scope[]): Scope[] {
  if (!Array.isArray(scopes) || scopes.length > 64) {
    throw new PlanError("invalid_scope", "Expected at most 64 scope entries");
  }
  const paths = new Set<string>();
  return Array.from(scopes, (entry) => {
    if (!entry || typeof entry !== "object") {
      throw new PlanError("invalid_scope", "Expected a scope entry");
    }
    const { path, access } = entry;
    if (
      typeof path !== "string" ||
      path.length > 1024 ||
      !/^[ -~]+$/.test(path) ||
      /[\\:*?[\]]/.test(path) ||
      path
        .split("/")
        .some(
          (part) =>
            !part ||
            part !== part.trim() ||
            [".", "..", ".git"].includes(pathKey(part)),
        ) ||
      (access !== "read" && access !== "write")
    ) {
      throw new PlanError(
        "invalid_scope",
        "Expected an explicit ASCII repository-relative path and access",
      );
    }
    const key = pathKey(path);
    if (paths.has(key))
      throw new PlanError("invalid_scope", "Duplicate scope path");
    paths.add(key);
    return { path, access };
  }).sort((a, b) => compare(pathKey(a.path), pathKey(b.path)));
}

function text(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function validatePlan(input: PlanContract): PlanContract {
  if (!input || typeof input !== "object")
    throw new PlanError("invalid_input", "Expected a plan contract");
  const scope = validateScopes(input.scope);
  if (
    !Array.isArray(input.tasks) ||
    input.tasks.length === 0 ||
    input.tasks.length > 128
  ) {
    throw new PlanError("invalid_input", "Expected 1 to 128 tasks");
  }
  const byId = new Map<string, TaskContract>();
  for (const task of input.tasks) {
    if (
      !task ||
      typeof task !== "object" ||
      !text(task.id) ||
      byId.has(task.id) ||
      !text(task.role) ||
      !text(task.goalId) ||
      !Number.isSafeInteger(task.goalRevision) ||
      task.goalRevision < 1 ||
      !text(task.expectedResult) ||
      !["low", "medium", "high"].includes(task.risk) ||
      !Array.isArray(task.dependsOn) ||
      task.dependsOn.length > 64 ||
      task.dependsOn.some((id: unknown) => !text(id)) ||
      new Set(task.dependsOn).size !== task.dependsOn.length
    ) {
      throw new PlanError(
        "invalid_input",
        "Invalid or duplicate task contract",
      );
    }
    const taskScope = validateScopes(task.scope);
    for (const entry of taskScope) {
      // Match path spelling for grants; fold spelling only for conservative conflict detection.
      if (
        !scope.some(
          (grant) =>
            covers(grant.path, entry.path) &&
            (grant.access === "write" || entry.access === "read"),
        )
      ) {
        throw new PlanError(
          "invalid_scope",
          "Task scope exceeds the plan scope",
        );
      }
    }
    byId.set(task.id, {
      id: task.id,
      role: task.role,
      goalId: task.goalId,
      goalRevision: task.goalRevision,
      expectedResult: task.expectedResult,
      risk: task.risk,
      scope: taskScope,
      dependsOn: [...task.dependsOn].sort(compare),
    });
  }

  const ancestors = new Map<string, Set<string>>();
  const visiting = new Set<string>();
  function dependencies(id: string): Set<string> {
    const visited = ancestors.get(id);
    if (visited) return visited;
    if (visiting.has(id))
      throw new PlanError("cycle", "Task dependencies contain a cycle");
    const task = byId.get(id);
    if (!task)
      throw new PlanError(
        "dangling_dependency",
        "Dependency is outside the plan",
      );
    visiting.add(id);
    const result = new Set<string>();
    for (const dependency of task.dependsOn) {
      result.add(dependency);
      for (const ancestor of dependencies(dependency)) result.add(ancestor);
    }
    visiting.delete(id);
    ancestors.set(id, result);
    return result;
  }

  const tasks = [...byId.values()].sort((a, b) => compare(a.id, b.id));
  for (const task of tasks) dependencies(task.id);
  const conflictScopes = tasks.map(({ id, scope }) => ({
    id,
    scope: scope.map((entry) => ({ ...entry, path: pathKey(entry.path) })),
  }));
  for (const [index, left] of conflictScopes.entries()) {
    for (const right of conflictScopes.slice(index + 1)) {
      if (
        dependencies(left.id).has(right.id) ||
        dependencies(right.id).has(left.id)
      )
        continue;
      if (
        left.scope.some((a) =>
          right.scope.some(
            (b) =>
              (a.access === "write" || b.access === "write") &&
              (covers(a.path, b.path) || covers(b.path, a.path)),
          ),
        )
      ) {
        throw new PlanError(
          "scope_conflict",
          "Unordered tasks have overlapping write scope",
        );
      }
    }
  }
  return { scope, tasks };
}

/**
 * True when two scope sets cannot be held at once, because at least one pair
 * overlaps and at least one side of that pair writes. Shared with worktree
 * ownership so the runtime and the plan judge conflict by the same rule,
 * including the ASCII case folding BUG-005 established.
 */
export function scopesConflict(
  left: readonly Scope[],
  right: readonly Scope[],
): boolean {
  const a = validateScopes(left);
  const b = validateScopes(right);
  return a.some((x) =>
    b.some(
      (y) =>
        (x.access === "write" || y.access === "write") &&
        (covers(pathKey(x.path), pathKey(y.path)) ||
          covers(pathKey(y.path), pathKey(x.path))),
    ),
  );
}

export type TaskObservation = Readonly<{
  taskId: string;
  status:
    | "pending"
    | "running"
    | "verified"
    | "blocked"
    | "failed"
    | "canceled";
}>;
export type PlanProgress = Readonly<{
  seshId: string;
  planRevision: number;
  tasks: readonly TaskObservation[];
}>;

export function readyTasks(
  plan: PlanRevision,
  progress: PlanProgress,
): TaskContract[] {
  if (
    progress.seshId !== plan.seshId ||
    progress.planRevision !== plan.revision
  ) {
    throw new PlanError(
      "stale_revision",
      "Progress is for another plan revision",
    );
  }
  if (!Array.isArray(progress.tasks))
    throw new PlanError("invalid_input", "Expected task observations");
  const ids = new Set(plan.contract.tasks.map((task) => task.id));
  const observed = new Map<string, TaskObservation["status"]>();
  for (const observation of progress.tasks) {
    if (!observation || typeof observation !== "object")
      throw new PlanError("invalid_input", "Expected a task observation");
    const { taskId, status } = observation;
    if (
      !ids.has(taskId) ||
      observed.has(taskId) ||
      ![
        "pending",
        "running",
        "verified",
        "blocked",
        "failed",
        "canceled",
      ].includes(status)
    ) {
      throw new PlanError(
        "invalid_input",
        "Unknown, duplicate or invalid task observation",
      );
    }
    observed.set(taskId, status);
  }
  for (const task of plan.contract.tasks) {
    const status = observed.get(task.id);
    if (
      (status === "running" || status === "verified") &&
      !task.dependsOn.every((id) => observed.get(id) === "verified")
    ) {
      throw new PlanError(
        "invalid_state",
        "Task progress contradicts unverified dependencies",
      );
    }
  }
  return plan.contract.tasks
    .filter(
      (task) =>
        (observed.get(task.id) ?? "pending") === "pending" &&
        task.dependsOn.every((id) => observed.get(id) === "verified"),
    )
    .sort((a, b) => compare(a.id, b.id));
}
