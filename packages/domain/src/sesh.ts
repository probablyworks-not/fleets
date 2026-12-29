export type SeshStatus = "draft" | "canceled";

export type Sesh = Readonly<{
  id: string;
  projectId: string;
  title: string;
  status: SeshStatus;
  version: number;
  changedAt: string;
}>;

export type GoalContent = Readonly<{
  intent: string;
  examples?: readonly string[];
  exclusions?: readonly string[];
}>;

export type GoalRevision = Readonly<{
  goalId: string;
  seshId: string;
  revision: number;
  intent: string;
  examples: readonly string[];
  exclusions: readonly string[];
  createdAt: string;
}>;

type ErrorCode =
  | "invalid_input"
  | "not_found"
  | "stale_revision"
  | "invalid_state";

export class SeshError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "SeshError";
    this.code = code;
  }
}

export type SeshRepository = {
  transaction<T>(perform: () => T): T;
  hasProject(projectId: string): boolean;
  insertSesh(sesh: Sesh): void;
  getSesh(projectId: string, seshId: string): Sesh | undefined;
  listSeshes(projectId: string, afterId: string, limit: number): Sesh[];
  changeSesh(sesh: Sesh): void;
  insertGoal(seshId: string, goalId: string): void;
  appendRevision(revision: GoalRevision): void;
  latestRevision(seshId: string, goalId: string): GoalRevision | undefined;
  listGoals(seshId: string, afterId: string, limit: number): GoalRevision[];
  listRevisions(
    seshId: string,
    goalId: string,
    afterRevision: number,
    limit: number,
  ): GoalRevision[];
};

function text(value: string, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SeshError("invalid_input", `${field} must be nonblank text`);
  }
  return value;
}

function number(value: number, minimum: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new SeshError(
      "invalid_input",
      `${label} must be a safe integer of at least ${minimum}`,
    );
  }
  return value;
}

function page(limit: number): number {
  if (number(limit, 1, "Limit") > 100) {
    throw new SeshError("invalid_input", "Limit must be at most 100");
  }
  return limit;
}

function content(input: GoalContent) {
  function lines(values: readonly string[] | undefined): string[] {
    if (values === undefined) return [];
    if (!Array.isArray(values))
      throw new SeshError("invalid_input", "Expected a list of text");
    return Array.from(values, (value) => text(value, "List item"));
  }
  return {
    intent: text(input.intent, "Intent"),
    examples: lines(input.examples),
    exclusions: lines(input.exclusions),
  };
}

export function seshService(
  records: SeshRepository,
  createId: () => string,
  now: () => Date,
) {
  function get(projectId: string, seshId: string): Sesh {
    const sesh = records.getSesh(projectId, seshId);
    if (!sesh) throw new SeshError("not_found", "Sesh not found in project");
    return sesh;
  }

  function latest(seshId: string, goalId: string): GoalRevision {
    const revision = records.latestRevision(seshId, goalId);
    if (!revision) throw new SeshError("not_found", "Goal not found in Sesh");
    return revision;
  }

  function assertDraft(sesh: Sesh) {
    if (sesh.status !== "draft") {
      throw new SeshError(
        "invalid_state",
        "Reopen the canceled Sesh before changing goals",
      );
    }
  }

  function change(sesh: Sesh, status: SeshStatus, changedAt: string): Sesh {
    const updated = { ...sesh, status, changedAt, version: sesh.version + 1 };
    records.changeSesh(updated);
    return updated;
  }

  function transition(
    projectId: string,
    seshId: string,
    expectedVersion: number,
    status: SeshStatus,
  ) {
    return records.transaction(() => {
      const sesh = get(projectId, seshId);
      if (
        sesh.version !== number(expectedVersion, 1, "Expected Sesh version")
      ) {
        throw new SeshError("stale_revision", "Sesh version changed");
      }
      if (sesh.status === status) {
        throw new SeshError("invalid_state", `Sesh is already ${status}`);
      }
      return change(sesh, status, now().toISOString());
    });
  }

  return {
    register(projectId: string, title: string): Sesh {
      return records.transaction(() => {
        if (!records.hasProject(projectId))
          throw new SeshError("not_found", "Project not found");
        const sesh: Sesh = {
          id: createId(),
          projectId,
          title: text(title, "Title"),
          status: "draft",
          version: 1,
          changedAt: now().toISOString(),
        };
        records.insertSesh(sesh);
        return sesh;
      });
    },
    get,
    list(projectId: string, afterId = "", limit = 50): Sesh[] {
      if (!records.hasProject(projectId))
        throw new SeshError("not_found", "Project not found");
      return records.listSeshes(projectId, afterId, page(limit));
    },
    addGoal(
      projectId: string,
      seshId: string,
      input: GoalContent,
    ): GoalRevision {
      return records.transaction(() => {
        const sesh = get(projectId, seshId);
        assertDraft(sesh);
        const createdAt = now().toISOString();
        const revision = {
          ...content(input),
          goalId: createId(),
          seshId,
          revision: 1,
          createdAt,
        };
        records.insertGoal(seshId, revision.goalId);
        records.appendRevision(revision);
        change(sesh, sesh.status, createdAt);
        return revision;
      });
    },
    reviseGoal(
      projectId: string,
      seshId: string,
      goalId: string,
      expectedRevision: number,
      input: GoalContent,
    ): GoalRevision {
      return records.transaction(() => {
        const sesh = get(projectId, seshId);
        assertDraft(sesh);
        const current = latest(seshId, goalId);
        if (
          current.revision !==
          number(expectedRevision, 1, "Expected goal revision")
        ) {
          throw new SeshError("stale_revision", "Goal revision changed");
        }
        const createdAt = now().toISOString();
        const revision = {
          ...content(input),
          goalId,
          seshId,
          revision: current.revision + 1,
          createdAt,
        };
        records.appendRevision(revision);
        change(sesh, sesh.status, createdAt);
        return revision;
      });
    },
    listGoals(
      projectId: string,
      seshId: string,
      afterId = "",
      limit = 50,
    ): GoalRevision[] {
      get(projectId, seshId);
      return records.listGoals(seshId, afterId, page(limit));
    },
    listRevisions(
      projectId: string,
      seshId: string,
      goalId: string,
      afterRevision = 0,
      limit = 50,
    ): GoalRevision[] {
      get(projectId, seshId);
      latest(seshId, goalId);
      return records.listRevisions(
        seshId,
        goalId,
        number(afterRevision, 0, "Revision cursor"),
        page(limit),
      );
    },
    cancel: (projectId: string, seshId: string, expectedVersion: number) =>
      transition(projectId, seshId, expectedVersion, "canceled"),
    reopen: (projectId: string, seshId: string, expectedVersion: number) =>
      transition(projectId, seshId, expectedVersion, "draft"),
  };
}
