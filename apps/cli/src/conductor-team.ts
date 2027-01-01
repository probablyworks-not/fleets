/**
 * CON-04 — turns a proposal the person approved into the records a team run
 * needs, with the commands a person would use: a plan, one protected check, an
 * approved acceptance contract per task, agents, assignments and a grant.
 *
 * Nothing here runs an agent; `team.advance` does, inside that grant. Every
 * step finds what it already made, so an interrupted start is safe to repeat.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  acceptanceService,
  evidenceDigest,
  planService,
  validatePlan,
} from "@flock/domain";
import type { PlanContract, TaskScope } from "@flock/domain";
import {
  captureCandidateIdentity,
  executableDigest,
  inspectRepository,
  protectedFile,
  runFrozenCheck,
} from "@flock/integrations";
import type { FrozenCheck } from "@flock/integrations";
import { roleCatalogue, sizeBudgets } from "@flock/runtime";
import type { ProviderDriver, TeamPlan } from "@flock/runtime";
import {
  sqliteAcceptance,
  sqliteArtifacts,
  sqliteNativeRuns,
  sqlitePlans,
  sqliteTeam,
} from "@flock/store";
import { agentDispatch, agentsOf } from "./agents.ts";
import { CliError } from "./inputs.ts";
import { fitProvider } from "./native-agent.ts";
import type { NativeHostFactory } from "./native-host.ts";
import { teamDispatch } from "./team.ts";
import { verificationDispatch } from "./verification.ts";

/**
 * What a run costs while nothing has sized the work.
 *
 * Both are the medium row of CON-09's declared table, which is where today's
 * values came from; they were two literals here and are now two reads of one
 * row, so a budget cannot be changed in one place and not the other. CON-10
 * selects the row per run, at which point these become the fallback for a
 * ticket started without a sized envelope.
 */
export const runMinutes = sizeBudgets.medium.runMinutes;
export const repairsPerTask = sizeBudgets.medium.repairsPerTask;
const checkTimeoutMs = 30_000;
const entry = "check.test.mjs";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export type TeamContext = Readonly<{
  db: DatabaseSync;
  stateDirectory: string;
  actor: string;
  projectId: string;
  root: string;
  hostFactory: NativeHostFactory;
  clock: () => Date;
}>;

export type ApprovedTeam = Readonly<{
  turnKey: string;
  seshId: string;
  /** The plan revision the Session had when this was proposed. */
  planRevision: number;
  goalId: string;
  goalRevision: number;
  instanceId: string;
  model: string;
  effort: "low" | "medium" | "high";
  plan: TeamPlan;
}>;

export type TeamRun = Readonly<{
  grantId: string;
  state: string;
  reason: string | null;
  detail: string | null;
  tasks: readonly Readonly<{
    taskId: string;
    role: string;
    agent: string;
    state: string;
  }>[];
  /** Where the latest writing run left its work. Nothing is merged. */
  workspace: string | null;
  branch: string | null;
}>;

/** True while a Session's team run has neither ended nor expired. */
export function liveGrant(context: TeamContext, seshId: string): string | null {
  const team = sqliteTeam(context.db);
  const grant = team.latestGrant(context.projectId, seshId);
  if (!grant || grant.expiresAt <= context.clock().toISOString()) return null;
  return team
    .events(context.projectId, grant.grantId)
    .some((event) =>
      ["grant.stopped", "grant.blocked", "grant.completed"].includes(
        event.type,
      ),
    )
    ? null
    : grant.grantId;
}

const team = (
  context: TeamContext,
  command: Parameters<typeof teamDispatch>[3],
  input: Record<string, unknown>,
) =>
  teamDispatch(
    context.db,
    context.stateDirectory,
    context.actor,
    command,
    { projectId: context.projectId, ...input },
    context.hostFactory,
    context.clock,
  ) as Promise<any>;

export const teamStep = team;

/**
 * The approved check, run once on the project as it is, before any agent
 * starts. A check that already passes proves nothing, and one that cannot run
 * would only be found out after an agent had done the work.
 */
function preflight(context: TeamContext, check: FrozenCheck): void {
  const candidate = captureCandidateIdentity(
    context.projectId,
    context.root,
    inspectRepository,
  );
  const definition = {
    artifactId: "preflight",
    revision: 1,
    digest: evidenceDigest(check),
  };
  const { status } = runFrozenCheck({
    check,
    candidate,
    verifier: context.actor,
    inspect: (id, root) =>
      captureCandidateIdentity(id, root, inspectRepository),
    // Approved by the person with the proposal; no receipt is recorded.
    authorize: () => true,
    binding: {
      scope: {
        projectId: context.projectId,
        seshId: "preflight",
        planRevision: 1,
        taskId: "preflight",
      },
      contract: { revision: 1, digest: definition.digest },
      candidate: {
        artifactId: "preflight",
        revision: 1,
        digest: evidenceDigest(candidate),
      },
      criterionId: "preflight",
      check: { id: "node", version: 1, definition },
    },
  });
  if (status === "FAIL") return;
  throw new CliError(
    "invalid_state",
    status === "PASS"
      ? "The check already passes on your project, so it would prove nothing. Ask for another plan. No agent started"
      : status === "STALE" || status === "TAMPERED"
        ? "Your project changed while the check ran. No agent started"
        : `The check does not run (${status}). Ask for another plan. No agent started`,
  );
}

/** Writes the check the person read, outside the project and every worktree. */
function writeCheck(
  context: TeamContext,
  turnKey: string,
  code: string,
): string {
  const directory = join(
    realpathSync(context.stateDirectory),
    "verifier",
    sha(JSON.stringify([context.projectId, turnKey])).slice(0, 20),
  );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, entry);
  try {
    writeFileSync(file, code, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (readFileSync(file, "utf8") !== code)
      throw new CliError(
        "invalid_state",
        "The stored check is not the one you approved",
      );
  }
  return directory;
}

/** Records everything the proposal names and authorizes the team run. */
export async function startTeam(
  context: TeamContext,
  approved: ApprovedTeam,
): Promise<{ grantId: string; digest: string }> {
  const { db, projectId, actor, clock, stateDirectory } = context;
  const { seshId, turnKey, plan } = approved;
  const acceptance = sqliteAcceptance(db);
  const goal = acceptance.latestGoal(seshId, approved.goalId);
  if (goal?.revision !== approved.goalRevision)
    throw new CliError(
      "stale_revision",
      "The ticket's goal changed since this was proposed",
    );
  if (liveGrant(context, seshId))
    throw new CliError(
      "invalid_state",
      "This ticket already has a team run; stop it first",
    );
  const host = await context.hostFactory(stateDirectory);
  const driver: ProviderDriver = await fitProvider(
    host,
    approved.instanceId,
    approved.model,
    clock().toISOString(),
  );

  const verifierRoot = writeCheck(context, turnKey, plan.check.code);
  const executable = realpathSync(process.execPath);
  preflight(context, {
    version: 1,
    executionMode: "trusted_fixture",
    verifierRoot,
    entry,
    executable,
    executableDigest: executableDigest(executable),
    timeoutMs: checkTimeoutMs,
    expectedTests: [...plan.check.tests],
    files: [protectedFile(verifierRoot, entry)],
  });

  // Plan.
  const contract: PlanContract = validatePlan({
    scope: union(plan),
    tasks: plan.tasks.map((task) => ({
      id: task.id,
      role: task.role,
      goalId: approved.goalId,
      goalRevision: approved.goalRevision,
      expectedResult: task.result,
      risk: "medium" as const,
      scope: [
        ...task.write.map((path) => ({ path, access: "write" as const })),
        ...task.read.map((path) => ({ path, access: "read" as const })),
      ],
      dependsOn: task.after,
    })),
  });
  let current = acceptance.latestPlan(seshId);
  if (
    !current ||
    evidenceDigest(current.contract) !== evidenceDigest(contract)
  ) {
    if ((current?.revision ?? 0) !== approved.planRevision)
      throw new CliError(
        "stale_revision",
        "The ticket's plan changed since this was proposed",
      );
    current = planService(sqlitePlans(db), clock).propose(
      projectId,
      seshId,
      approved.planRevision,
      contract,
    );
  }

  // One approved check per task.
  const accept = acceptanceService(
    acceptance,
    (principal) => principal === actor,
    clock,
  );
  const artifacts = sqliteArtifacts(
    db,
    join(stateDirectory, "objects"),
    clock,
    inspectRepository,
  );
  const expected = plan.check.about || goal.intent.slice(0, 600);
  for (const task of plan.tasks) {
    const at: TaskScope = {
      projectId,
      seshId,
      planRevision: current.revision,
      taskId: task.id,
    };
    const artifactId = `conductor-${turnKey.slice(0, 12)}-${task.id}`;
    let definition: { artifactId: string; revision: number; digest: string };
    try {
      const { revision } = artifacts.open({ projectId, seshId }, artifactId, 1);
      definition = { artifactId, revision: 1, digest: revision.digest };
    } catch {
      definition = verificationDispatch(
        db,
        join(stateDirectory, "objects"),
        actor,
        "check.freeze",
        {
          ...at,
          artifactId,
          expectedRevision: 0,
          trustedFixture: true,
          verifierRoot,
          entry,
          paths: [entry],
          expectedTests: [...plan.check.tests],
          timeoutMs: checkTimeoutMs,
        },
      ) as typeof definition;
    }
    let held = acceptance.latest(at);
    if (held?.criteria[0]?.check.definition.digest !== definition.digest)
      held = accept.propose(at, actor, held?.revision ?? 0, [
        {
          id: "ticket",
          required: true,
          weightBps: 10_000,
          expected,
          check: {
            id: "node",
            version: 1,
            definition: {
              artifactId: definition.artifactId,
              revision: definition.revision,
              digest: definition.digest,
            },
          },
        },
      ]);
    if (!acceptance.approval(at, held))
      accept.decide(
        at,
        { revision: held.revision, digest: held.digest },
        actor,
        "approved",
      );
  }

  // Agents: reuse one configured exactly like this, otherwise create it.
  const agents = agentsOf(db, clock);
  const command = (
    name: Parameters<typeof agentDispatch>[3],
    input: Record<string, unknown>,
  ) =>
    agentDispatch(
      db,
      stateDirectory,
      actor,
      name,
      { projectId, seshId, ...input },
      context.hostFactory,
      clock,
    ) as Promise<any>;
  const assigned = agents.assignees(projectId, seshId, current.revision);
  for (const task of plan.tasks) {
    if (assigned.some((entry) => entry.taskId === task.id)) continue;
    const permission = task.write.length ? "write" : "read";
    const existing = agents.list(projectId);
    let agentId = existing.find(
      (agent) =>
        agent.status === "active" &&
        agent.role === task.role &&
        agent.provider === driver &&
        agent.instanceId === approved.instanceId &&
        agent.model === approved.model &&
        agent.effort === approved.effort &&
        agent.permission === permission,
    )?.agentId;
    if (!agentId) {
      const title = roleCatalogue[task.role].title;
      const names = new Set(existing.map((agent) => agent.name));
      let name = title;
      for (let n = 2; names.has(name); n++) name = `${title} ${n}`;
      agentId = (
        await command("agent.create", {
          idempotencyKey: `conductor-agent-${turnKey}-${task.id}`,
          name,
          role: task.role,
          provider: driver,
          instanceId: approved.instanceId,
          model: approved.model,
          effort: approved.effort,
          permission,
        })
      ).agentId as string;
    }
    const members = agents.members(projectId, seshId);
    if (!members.some((member) => member.agentId === agentId))
      await command("session.member.add", {
        agentId,
        idempotencyKey: `conductor-member-${turnKey}-${agentId}`,
      });
    await command("task.assign", {
      planRevision: current.revision,
      taskId: task.id,
      agentId,
      idempotencyKey: `conductor-assign-${turnKey}-${task.id}`,
    });
  }

  const request = {
    seshId,
    planRevision: current.revision,
    executeCandidateChecks: true,
    timeoutMinutes: runMinutes,
    maxRepairs: repairsPerTask,
  };
  const prepared = await team(context, "team.prepare", request);
  const granted = await team(context, "team.authorize", {
    ...request,
    approvedDigest: prepared.digest,
    idempotencyKey: `conductor-${turnKey}`,
  });
  return { grantId: granted.grantId, digest: granted.digest };
}

/** The plan's scope is what its tasks name; a write anywhere wins over a read. */
function union(plan: TeamPlan) {
  const scope = new Map<string, "read" | "write">();
  for (const task of plan.tasks) {
    for (const path of task.read) if (!scope.has(path)) scope.set(path, "read");
    for (const path of task.write) scope.set(path, "write");
  }
  return [...scope].map(([path, access]) => ({ path, access }));
}

/** A started team as a person reads it, from the team and run records alone. */
export async function teamRun(
  context: TeamContext,
  seshId: string,
  grantId: string,
): Promise<TeamRun> {
  const status = await team(context, "team.status", { seshId, grantId });
  const agents = agentsOf(context.db, context.clock);
  const tasks = status.tasks as {
    taskId: string;
    role: string;
    agentId: string;
    state: string;
    runKeys: string[];
  }[];
  const writers = new Set(
    agents
      .list(context.projectId)
      .filter((agent) => agent.permission === "write")
      .map((agent) => agent.agentId),
  );
  const last = tasks
    .filter((task) => writers.has(task.agentId) && task.runKeys.length)
    .at(-1)
    ?.runKeys.at(-1);
  const launch = last
    ? (sqliteNativeRuns(context.db).get(context.projectId, last)?.launch as
        | { worktreePath?: string; branch?: string }
        | undefined)
    : undefined;
  return {
    grantId,
    state: status.state,
    reason: status.reason?.reason ?? null,
    detail: status.reason?.detail ?? null,
    tasks: tasks.map((task) => ({
      taskId: task.taskId,
      role: task.role,
      agent: agents.get(context.projectId, task.agentId)?.name ?? task.role,
      state: task.state,
    })),
    workspace: launch?.worktreePath ?? null,
    branch: launch?.branch ?? null,
  };
}
