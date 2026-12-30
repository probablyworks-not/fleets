/**
 * Named project agents: a durable identity with a versioned configuration, its
 * Session memberships and the plan tasks assigned to it. Creating or assigning
 * an agent records intent only; nothing here starts a worker.
 */
import type { Scope } from "./plan.ts";

export type AgentProvider = "claude" | "codex";
export type AgentEffort = "low" | "medium" | "high";
export type AgentPermission = "read" | "write";

export type AgentConfig = Readonly<{
  name: string;
  role: string;
  provider: AgentProvider;
  instanceId: string;
  model: string;
  effort: AgentEffort;
  /** `read` agents can never be given a task with write scope. */
  permission: AgentPermission;
}>;

export type Agent = AgentConfig &
  Readonly<{
    projectId: string;
    agentId: string;
    revision: number;
    status: "active" | "disabled";
    updatedBy: string;
    updatedAt: string;
  }>;

export type TaskAssignee = Readonly<{
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  agentId: string;
  assignedBy: string;
  assignedAt: string;
}>;

export class AgentError extends Error {
  readonly code:
    | "invalid_input"
    | "not_found"
    | "stale_revision"
    | "idempotency_conflict"
    | "invalid_state";

  constructor(code: AgentError["code"], message: string) {
    super(message);
    this.name = "AgentError";
    this.code = code;
  }
}

export interface AgentRepository {
  transaction<T>(work: () => T): T;
  latest(projectId: string, agentId: string): Agent | undefined;
  /** The latest revision of every agent in a project, by name. */
  list(projectId: string): readonly Agent[];
  insert(agent: Agent): void;
  receipt(
    projectId: string,
    key: string,
  ): Readonly<{ fingerprint: string; response: unknown }> | undefined;
  saveReceipt(
    projectId: string,
    key: string,
    fingerprint: string,
    response: unknown,
    at: string,
  ): void;
  seshInProject(projectId: string, seshId: string): boolean;
  setMember(
    projectId: string,
    seshId: string,
    agentId: string,
    action: "added" | "removed",
    actor: string,
    at: string,
  ): void;
  members(projectId: string, seshId: string): readonly string[];
  assign(assignment: TaskAssignee): void;
  assignees(
    projectId: string,
    seshId: string,
    planRevision: number,
  ): readonly TaskAssignee[];
}

function line(value: unknown, max: number, field: string): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /\p{Cc}/u.test(value)
  )
    throw new AgentError("invalid_input", `Invalid agent ${field}`);
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
  field: string,
): T {
  if (!choices.includes(value as T))
    throw new AgentError("invalid_input", `Invalid agent ${field}`);
  return value as T;
}

export function validateAgentConfig(input: AgentConfig): AgentConfig {
  return Object.freeze({
    name: line(input.name, 64, "name").trim(),
    role: line(input.role, 64, "role"),
    provider: oneOf(input.provider, ["claude", "codex"] as const, "provider"),
    instanceId: line(input.instanceId, 256, "provider instance"),
    model: line(input.model, 256, "model"),
    effort: oneOf(input.effort, ["low", "medium", "high"] as const, "effort"),
    permission: oneOf(
      input.permission,
      ["read", "write"] as const,
      "permission",
    ),
  });
}

export function agentService(
  records: AgentRepository,
  clock: () => Date,
  createId: () => string,
  digest: (value: string) => string,
) {
  const now = () => clock().toISOString();

  /** The same key replays its first answer; a different request is refused. */
  function once<T>(
    projectId: string,
    key: string,
    request: unknown,
    work: () => T,
  ): T {
    line(key, 200, "idempotency key");
    const fingerprint = digest(JSON.stringify(request));
    return records.transaction(() => {
      const earlier = records.receipt(projectId, key);
      if (earlier) {
        if (earlier.fingerprint !== fingerprint)
          throw new AgentError(
            "idempotency_conflict",
            "That idempotency key already belongs to a different request",
          );
        return earlier.response as T;
      }
      const response = work();
      records.saveReceipt(projectId, key, fingerprint, response, now());
      return response;
    });
  }

  function get(projectId: string, agentId: string): Agent {
    const agent = records.latest(projectId, agentId);
    if (!agent) throw new AgentError("not_found", "Agent not found in project");
    return agent;
  }

  function current(
    projectId: string,
    agentId: string,
    expected: number,
  ): Agent {
    const agent = get(projectId, agentId);
    if (agent.revision !== expected)
      throw new AgentError(
        "stale_revision",
        "The agent changed; read it again",
      );
    return agent;
  }

  function uniqueName(projectId: string, name: string, self: string) {
    const taken = records
      .list(projectId)
      .some(
        (other) =>
          other.agentId !== self &&
          other.status === "active" &&
          other.name.toLowerCase() === name.toLowerCase(),
      );
    if (taken)
      throw new AgentError(
        "invalid_state",
        "Another active agent in this project already has that name",
      );
  }

  function requireSesh(projectId: string, seshId: string) {
    if (!records.seshInProject(projectId, seshId))
      throw new AgentError("not_found", "Session not found in project");
  }

  return {
    get,
    list: (projectId: string) => records.list(projectId),

    create(
      actor: string,
      projectId: string,
      key: string,
      input: AgentConfig,
    ): Agent {
      const config = validateAgentConfig(input);
      return once(projectId, key, ["create", actor, config], () => {
        uniqueName(projectId, config.name, "");
        const agent: Agent = {
          ...config,
          projectId,
          agentId: createId(),
          revision: 1,
          status: "active",
          updatedBy: actor,
          updatedAt: now(),
        };
        records.insert(agent);
        return agent;
      });
    },

    update(
      actor: string,
      projectId: string,
      key: string,
      agentId: string,
      expectedRevision: number,
      input: AgentConfig,
      status: Agent["status"] = "active",
    ): Agent {
      const config = validateAgentConfig(input);
      return once(
        projectId,
        key,
        ["update", actor, agentId, expectedRevision, config, status],
        () => {
          const agent = current(projectId, agentId, expectedRevision);
          if (status === "active") uniqueName(projectId, config.name, agentId);
          const next: Agent = {
            ...config,
            projectId,
            agentId,
            revision: agent.revision + 1,
            status,
            updatedBy: actor,
            updatedAt: now(),
          };
          records.insert(next);
          return next;
        },
      );
    },

    disable(
      actor: string,
      projectId: string,
      key: string,
      agentId: string,
      expectedRevision: number,
    ): Agent {
      return once(
        projectId,
        key,
        ["disable", actor, agentId, expectedRevision],
        () => {
          const agent = current(projectId, agentId, expectedRevision);
          const next: Agent = {
            ...agent,
            revision: agent.revision + 1,
            status: "disabled",
            updatedBy: actor,
            updatedAt: now(),
          };
          records.insert(next);
          return next;
        },
      );
    },

    setMember(
      actor: string,
      projectId: string,
      seshId: string,
      key: string,
      agentId: string,
      action: "added" | "removed",
    ): { members: readonly string[] } {
      return once(
        projectId,
        key,
        ["member", actor, seshId, agentId, action],
        () => {
          requireSesh(projectId, seshId);
          const agent = get(projectId, agentId);
          if (action === "added" && agent.status !== "active")
            throw new AgentError("invalid_state", "The agent is disabled");
          const present = records.members(projectId, seshId).includes(agentId);
          if ((action === "added") !== present)
            records.setMember(projectId, seshId, agentId, action, actor, now());
          return { members: records.members(projectId, seshId) };
        },
      );
    },

    members(projectId: string, seshId: string): readonly Agent[] {
      requireSesh(projectId, seshId);
      return records
        .members(projectId, seshId)
        .map((agentId) => get(projectId, agentId));
    },

    /** Bind a current plan task to a member agent able to do it. */
    assign(
      actor: string,
      key: string,
      task: Readonly<{
        projectId: string;
        seshId: string;
        planRevision: number;
        taskId: string;
        role: string;
        scope: readonly Scope[];
      }>,
      agentId: string,
    ): TaskAssignee {
      const { projectId, seshId, planRevision, taskId } = task;
      return once(
        projectId,
        key,
        ["assign", actor, seshId, planRevision, taskId, agentId],
        () => {
          requireSesh(projectId, seshId);
          const agent = get(projectId, agentId);
          if (agent.status !== "active")
            throw new AgentError("invalid_state", "The agent is disabled");
          if (!records.members(projectId, seshId).includes(agentId))
            throw new AgentError(
              "invalid_state",
              "Add the agent to the Session before assigning it",
            );
          if (agent.role !== task.role)
            throw new AgentError(
              "invalid_state",
              `The task needs role ${task.role}; this agent is ${agent.role}`,
            );
          if (
            agent.permission !== "write" &&
            task.scope.some((entry) => entry.access === "write")
          )
            throw new AgentError(
              "invalid_state",
              "A read-only agent cannot take a task that writes",
            );
          const assignment = {
            projectId,
            seshId,
            planRevision,
            taskId,
            agentId,
            assignedBy: actor,
            assignedAt: now(),
          };
          records.assign(assignment);
          return assignment;
        },
      );
    },

    assignees(
      projectId: string,
      seshId: string,
      planRevision: number,
    ): readonly TaskAssignee[] {
      requireSesh(projectId, seshId);
      return records.assignees(projectId, seshId, planRevision);
    },
  };
}
