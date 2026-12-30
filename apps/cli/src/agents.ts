/**
 * Named project agents, Session membership and task assignment.
 *
 * None of these commands starts a worker. A configuration is accepted only when
 * the running native host reports that provider instance and model, so nothing
 * unsupported or unknown is stored as if it could run.
 */
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { agentService, AgentError } from "@flock/domain";
import type { Agent, AgentConfig } from "@flock/domain";
import { flockTaskWorkflowDigest, roleCatalogue } from "@flock/runtime";
import { sqliteAcceptance, sqliteAgents, sqliteProjects } from "@flock/store";
import { choice, CliError, integer, string } from "./inputs.ts";
import { providerRefusal } from "./native-agent.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHost, NativeHostFactory } from "./native-host.ts";

export const agentCommands = [
  "agent.capabilities",
  "agent.create",
  "agent.update",
  "agent.disable",
  "agent.get",
  "agent.list",
  "session.member.add",
  "session.member.remove",
  "session.member.list",
  "task.assign",
  "task.assignments",
] as const;
export type AgentCommand = (typeof agentCommands)[number];

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export const agentsOf = (db: DatabaseSync, clock: () => Date) =>
  agentService(sqliteAgents(db), clock, randomUUID, sha);

export async function agentDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: AgentCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
  clock: () => Date = () => new Date(),
): Promise<unknown> {
  const projectId = string(input.projectId);
  if (!sqliteProjects(db).get(projectId))
    throw new CliError("not_found", "Project not registered");
  const agents = agentsOf(db, clock);
  const key = () => string(input.idempotencyKey);
  const seshId = () => string(input.seshId);

  if (command === "agent.capabilities")
    return capabilities(projectId, hostFactory, stateDirectory, clock);

  function config(): AgentConfig {
    const role = string(input.role);
    const declared = Object.hasOwn(roleCatalogue, role)
      ? roleCatalogue[role as keyof typeof roleCatalogue]
      : undefined;
    if (!declared)
      throw new AgentError(
        "invalid_input",
        `Role is one of: ${Object.keys(roleCatalogue).join(", ")}`,
      );
    const permission = choice(input.permission, ["read", "write"] as const);
    if (permission === "write" && !declared.mayWrite)
      throw new AgentError(
        "invalid_input",
        `The ${role} role does not write; give it read permission`,
      );
    return {
      name: string(input.name),
      role,
      provider: choice(input.provider, ["claude", "codex"] as const),
      instanceId: string(input.instanceId),
      model: string(input.model),
      effort: choice(input.effort, ["low", "medium", "high"] as const),
      permission,
    };
  }

  /** The host must report this exact instance and model for that provider. */
  async function supported(wanted: AgentConfig) {
    const host = await hostFactory(stateDirectory);
    const found = (await host.provider.capabilities()).find(
      (entry) => entry.instanceId === wanted.instanceId,
    );
    if (!found || found.driver !== wanted.provider)
      throw new CliError(
        "invalid_state",
        "The native host does not report that provider instance",
      );
    if (!found.models.includes(wanted.model))
      throw new CliError("invalid_state", "Provider does not offer that model");
  }

  switch (command) {
    case "agent.create": {
      const wanted = config();
      await supported(wanted);
      return agents.create(actor, projectId, key(), wanted);
    }
    case "agent.update": {
      const wanted = config();
      const status: Agent["status"] =
        input.status === undefined
          ? "active"
          : choice(input.status, ["active", "disabled"] as const);
      // Disabling must work when the host or the model has gone away.
      if (status === "active") await supported(wanted);
      return agents.update(
        actor,
        projectId,
        key(),
        string(input.agentId),
        integer(input.expectedRevision),
        wanted,
        status,
      );
    }
    case "agent.disable":
      return agents.disable(
        actor,
        projectId,
        key(),
        string(input.agentId),
        integer(input.expectedRevision),
      );
    case "agent.get":
      return agents.get(projectId, string(input.agentId));
    case "agent.list":
      return { agents: agents.list(projectId) };
    case "session.member.add":
    case "session.member.remove":
      return agents.setMember(
        actor,
        projectId,
        seshId(),
        key(),
        string(input.agentId),
        command === "session.member.add" ? "added" : "removed",
      );
    case "session.member.list":
      return { members: agents.members(projectId, seshId()) };
  }

  const records = sqliteAcceptance(db);
  const at = seshId();
  // Membership rejects a foreign Session before any plan of it is read.
  agents.members(projectId, at);
  const plan = records.latestPlan(at);
  if (command === "task.assignments") {
    const revision =
      input.planRevision === undefined
        ? (plan?.revision ?? 0)
        : integer(input.planRevision);
    return {
      planRevision: revision,
      current: revision === (plan?.revision ?? 0),
      assignments: agents.assignees(projectId, at, revision),
    };
  }

  const planRevision = integer(input.planRevision);
  const taskId = string(input.taskId);
  const task = plan?.contract.tasks.find((entry) => entry.id === taskId);
  if (plan?.revision !== planRevision || !task)
    throw new CliError("stale_revision", "Current plan and task required");
  return agents.assign(
    actor,
    key(),
    {
      projectId,
      seshId: at,
      planRevision,
      taskId,
      role: task.role,
      scope: task.scope,
    },
    string(input.agentId),
  );
}

/** What could be configured and launched right now. Reads only. */
async function capabilities(
  projectId: string,
  hostFactory: NativeHostFactory,
  stateDirectory: string,
  clock: () => Date,
) {
  const observedAt = clock().toISOString();
  const base = {
    protocol: 1,
    projectId,
    observedAt,
    roles: Object.values(roleCatalogue).map(
      ({ id, title, summary, mayWrite }) => ({ id, title, summary, mayWrite }),
    ),
    efforts: ["low", "medium", "high"],
    permissions: ["read", "write"],
  };
  let host: NativeHost;
  try {
    host = await hostFactory(stateDirectory);
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return {
      ...base,
      host: "unavailable" as const,
      reason: error.message,
      providers: [],
      codexSignIn: null,
    };
  }
  const current = host.workflowDigest === flockTaskWorkflowDigest;
  const reported = await host.provider.capabilities();
  return {
    ...base,
    host: "ready" as const,
    reason: current
      ? null
      : "Installed T3 workflow differs from this build; restart the native server",
    providers: reported.map((entry) => {
      const refused = current
        ? providerRefusal(host, entry, observedAt)
        : "The native server must be restarted";
      return {
        instanceId: entry.instanceId,
        provider: entry.driver,
        models: entry.models,
        auth: entry.auth,
        subscription: entry.subscription,
        launchable: refused === null,
        reason: refused,
      };
    }),
    // The person runs this themselves; Flock never handles the credential.
    codexSignIn: host.codexHome
      ? { codexHome: host.codexHome, argv: ["codex", "login"] }
      : null,
  };
}
