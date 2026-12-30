/**
 * Runs an approved team plan: one task at a time, in dependency order, with
 * independent checks between steps and a bounded number of repairs.
 *
 * The person approves one grant naming every task, agent, configuration, check
 * contract and piece of knowledge. Within it `team.advance` starts runs; it
 * never answers a permission request, and anything that differs from the grant
 * blocks it. It owns no scheduler or loop: each call does one step and returns.
 */
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { evidenceDigest } from "@flock/domain";
import type { ArtifactRef, TaskContract } from "@flock/domain";
import { inspectRepository } from "@flock/integrations";
import { isTerminal } from "@flock/runtime";
import {
  sqliteAcceptance,
  sqliteArtifacts,
  sqliteNativeRuns,
  sqliteProjects,
  sqliteTeam,
} from "@flock/store";
import type { TeamEvent, TeamGrant } from "@flock/store";
import { agentsOf } from "./agents.ts";
import { agentKnowledge } from "./context.ts";
import { boolean, CliError, integer, string } from "./inputs.ts";
import { post } from "./messages.ts";
import { fitProvider } from "./native-agent.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHostFactory } from "./native-host.ts";
import { nativeRunDispatch } from "./native-run.ts";
import { verifiedTask } from "./readiness.ts";
import { verificationDispatch } from "./verification.ts";

export const teamCommands = [
  "team.prepare",
  "team.authorize",
  "team.advance",
  "team.status",
  "team.stop",
] as const;
export type TeamCommand = (typeof teamCommands)[number];

type GrantTask = Readonly<{
  taskId: string;
  role: string;
  dependsOn: readonly string[];
  writes: boolean;
  agentId: string;
  agentRevision: number;
  instanceId: string;
  model: string;
  effort: string;
  contract: Readonly<{ revision: number; digest: string }>;
  knowledge: readonly string[];
}>;
type GrantBody = Readonly<{
  version: 1;
  projectId: string;
  seshId: string;
  planRevision: number;
  timeoutMinutes: number;
  maxRepairs: number;
  maxRuns: number;
  executeCandidateChecks: true;
  tasks: readonly GrantTask[];
}>;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const lockMs = 10 * 60_000;

type RunView = {
  state?: string;
  stage?: string;
  attempt?: string | null;
  approvals?: unknown[];
};

export async function teamDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: TeamCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
  clock: () => Date = () => new Date(),
): Promise<unknown> {
  const now = () => clock().toISOString();
  const projectId = string(input.projectId);
  if (!sqliteProjects(db).get(projectId))
    throw new CliError("not_found", "Project not registered");
  const seshId = string(input.seshId);
  const agents = agentsOf(db, clock);
  // Also proves the Session belongs to this project.
  agents.members(projectId, seshId);
  const team = sqliteTeam(db);
  const records = sqliteAcceptance(db);
  const objects = join(stateDirectory, "objects");
  const run = (name: Parameters<typeof nativeRunDispatch>[3], body: object) =>
    nativeRunDispatch(
      db,
      stateDirectory,
      actor,
      name,
      { projectId, ...body },
      hostFactory,
      clock,
    );
  const verification = (
    name: Parameters<typeof verificationDispatch>[3],
    body: object,
  ) => verificationDispatch(db, objects, actor, name, { projectId, ...body });

  // ----------------------------------------------------------------- grant --
  /** Everything one approval covers, read from current records. */
  async function proposal(): Promise<GrantBody> {
    const planRevision = integer(input.planRevision);
    const plan = records.latestPlan(seshId);
    if (!plan || plan.revision !== planRevision)
      throw new CliError("stale_revision", "Current plan required");
    if (boolean(input.executeCandidateChecks) !== true)
      throw new CliError(
        "needs_approval",
        "Checks execute code the agents wrote, without an OS sandbox; acknowledge with executeCandidateChecks",
      );
    const timeoutMinutes =
      input.timeoutMinutes === undefined ? 30 : integer(input.timeoutMinutes);
    if (timeoutMinutes < 1 || timeoutMinutes > 60)
      throw new CliError("invalid_input", "Timeout is 1 to 60 minutes");
    const maxRepairs =
      input.maxRepairs === undefined ? 1 : integer(input.maxRepairs);
    if (maxRepairs > 2)
      throw new CliError("invalid_input", "Repairs are 0 to 2 per task");

    const tasks = plan.contract.tasks;
    const writes = (task: TaskContract) =>
      task.scope.some((entry) => entry.access === "write");
    const needs = (task: TaskContract, id: string): boolean =>
      task.dependsOn.some(
        (dependency) =>
          dependency === id ||
          needs(tasks.find((t) => t.id === dependency)!, id),
      );
    // Writers must be ordered: there is no merge step between parallel ones.
    const writers = tasks.filter(writes);
    for (const a of writers)
      for (const b of writers)
        if (a !== b && !needs(a, b.id) && !needs(b, a.id))
          throw new CliError(
            "invalid_state",
            `Tasks ${a.id} and ${b.id} both write and neither depends on the other; parallel writers are not supported`,
          );

    const host = await hostFactory(stateDirectory);
    const knowledge = agentKnowledge(
      db,
      join(stateDirectory, "memory-objects"),
      actor,
    );
    const assigned = agents.assignees(projectId, seshId, planRevision);
    const planned: GrantTask[] = [];
    for (const task of tasks) {
      const goal = records.latestGoal(seshId, task.goalId);
      if (goal?.revision !== task.goalRevision)
        throw new CliError("stale_revision", "The plan's goal has changed");
      const scope = { projectId, seshId, planRevision, taskId: task.id };
      const contract = records.latest(scope);
      if (
        !contract ||
        records.approval(scope, contract)?.decision !== "approved"
      )
        throw new CliError(
          "needs_approval",
          `Task ${task.id} needs an approved acceptance contract`,
        );
      const agentId = assigned.find((a) => a.taskId === task.id)?.agentId;
      const agent = agentId ? agents.get(projectId, agentId) : undefined;
      if (
        !agent ||
        agent.status !== "active" ||
        agent.role !== task.role ||
        (writes(task) && agent.permission !== "write")
      )
        throw new CliError(
          "invalid_state",
          `Task ${task.id} needs an assigned, active agent able to do it`,
        );
      await fitProvider(host, agent.instanceId, agent.model, now());
      const composed = knowledge.compose({
        projectId,
        seshId,
        agentId: agent.agentId,
        agentName: agent.name,
        role: agent.role,
        taskId: task.id,
        expectedResult: task.expectedResult,
      });
      planned.push({
        taskId: task.id,
        role: task.role,
        dependsOn: task.dependsOn,
        writes: writes(task),
        agentId: agent.agentId,
        agentRevision: agent.revision,
        instanceId: agent.instanceId,
        model: agent.model,
        effort: agent.effort,
        contract: { revision: contract.revision, digest: contract.digest },
        knowledge: composed.items.map((item) => item.revisionDigest).sort(),
      });
    }
    return {
      version: 1,
      projectId,
      seshId,
      planRevision,
      timeoutMinutes,
      maxRepairs,
      maxRuns: planned.length * (1 + maxRepairs),
      executeCandidateChecks: true,
      tasks: planned,
    };
  }

  if (command === "team.prepare") {
    const grant = await proposal();
    return {
      digest: evidenceDigest(grant),
      grant,
      covers: [
        `Starting up to ${grant.maxRuns} agent runs, one at a time, with the agents and models listed`,
        "Running the listed checks, which execute code the agents wrote, without an OS sandbox",
        "Delivering messages these agents write to each other into their next run",
        "Permission requests are still asked one at a time",
      ],
      next: "team.authorize with approvedDigest",
    };
  }

  const terminalEvents = ["grant.stopped", "grant.blocked", "grant.completed"];
  const finished = (grant: TeamGrant) =>
    team
      .events(projectId, grant.grantId)
      .some((event) => terminalEvents.includes(event.type));

  if (command === "team.authorize") {
    const approved = string(input.approvedDigest);
    const grantId = sha(
      JSON.stringify([projectId, seshId, string(input.idempotencyKey)]),
    ).slice(0, 32);
    const existing = team.grant(projectId, grantId);
    if (existing) {
      if (existing.digest !== approved)
        throw new CliError(
          "invalid_state",
          "That idempotency key already belongs to a different grant",
        );
      return { grantId, digest: approved, expiresAt: existing.expiresAt };
    }
    const grant = await proposal();
    if (evidenceDigest(grant) !== approved)
      throw new CliError(
        "stale_revision",
        "The team plan changed since consent; prepare and approve it again",
      );
    const open = team.latestGrant(projectId, seshId);
    if (open && !finished(open) && open.expiresAt > now())
      throw new CliError(
        "invalid_state",
        "This Session already has a team run; stop it first",
      );
    const expiresAt = new Date(
      clock().getTime() +
        Math.min(grant.maxRuns * grant.timeoutMinutes + 60, 24 * 60) * 60_000,
    ).toISOString();
    team.insertGrant({
      projectId,
      grantId,
      seshId,
      digest: approved,
      body: grant,
      approvedBy: actor,
      approvedAt: now(),
      expiresAt,
    });
    return { grantId, digest: approved, expiresAt };
  }

  const grant =
    input.grantId === undefined
      ? team.latestGrant(projectId, seshId)
      : team.grant(projectId, string(input.grantId));
  if (!grant || grant.seshId !== seshId) {
    if (command === "team.status") return { state: "none", tasks: [] };
    throw new CliError("not_found", "No team run in this Session");
  }
  const body = grant.body as GrantBody;
  if (evidenceDigest(body) !== grant.digest || body.version !== 1)
    throw new CliError("invalid_state", "Team grant failed its digest check");
  const events = () => team.events(projectId, grant.grantId);
  const record = (
    type: string,
    taskId: string | null,
    runKey: string | null,
    payload: object = {},
  ) =>
    team.append(projectId, seshId, {
      grantId: grant.grantId,
      taskId,
      runKey,
      type,
      payload,
      at: now(),
    });
  const started = () =>
    events().filter((event) => event.type === "run.started");
  const processed = (runKey: string | null) =>
    events().find(
      (event) => event.type === "run.processed" && event.runKey === runKey,
    );
  const openRun = (): TeamEvent | undefined => {
    const last = started().at(-1);
    return last && !processed(last.runKey) ? last : undefined;
  };

  // ---------------------------------------------------------------- status --
  function view() {
    const all = events();
    const stopped = all.find((event) => event.type === "grant.stopped");
    const blocked = all.find((event) => event.type === "grant.blocked");
    const done = all.some((event) => event.type === "grant.completed");
    const current = openRun();
    const state = stopped
      ? "stopped"
      : done
        ? "complete"
        : blocked
          ? "blocked"
          : current
            ? "running"
            : grant!.expiresAt <= now()
              ? "expired"
              : "ready";
    const runs = started();
    return {
      grantId: grant!.grantId,
      digest: grant!.digest,
      planRevision: body.planRevision,
      expiresAt: grant!.expiresAt,
      state,
      reason: blocked ? blocked.payload : null,
      tasks: body.tasks.map((task) => {
        const own = runs.filter((event) => event.taskId === task.taskId);
        const last = own.at(-1);
        const outcome = last
          ? (processed(last.runKey)?.payload.outcome as string | undefined)
          : undefined;
        // Work done before one of its dependencies was redone no longer counts.
        const stale =
          last &&
          runs.some(
            (event) =>
              task.dependsOn.includes(event.taskId!) &&
              event.sequence > last.sequence,
          );
        return {
          taskId: task.taskId,
          role: task.role,
          agentId: task.agentId,
          dependsOn: task.dependsOn,
          state: !last ? "pending" : stale ? "stale" : (outcome ?? "running"),
          runKeys: own.map((event) => event.runKey),
          repairs: all.filter(
            (event) =>
              event.type === "repair.requested" && event.taskId === task.taskId,
          ).length,
        };
      }),
      events: all.slice(-200),
    };
  }

  if (command === "team.status") return view();

  const holder = randomUUID();
  if (
    !team.lock(
      projectId,
      seshId,
      holder,
      now(),
      new Date(clock().getTime() + lockMs).toISOString(),
    )
  )
    return { grantId: grant.grantId, state: "busy" };
  try {
    return command === "team.stop" ? await stop() : await advance();
  } finally {
    team.unlock(projectId, seshId, holder);
  }

  async function stop() {
    if (!events().some((event) => event.type === "grant.stopped"))
      record("grant.stopped", null, null, { by: actor });
    const current = openRun();
    // An unresolved dispatch cannot be cancelled; the caller is told.
    let unresolved: string | null = null;
    if (current && sqliteNativeRuns(db).get(projectId, current.runKey!))
      try {
        await run("run.stop", {
          runKey: current.runKey!,
          reason: "team run stopped",
        });
      } catch (error) {
        if (!(error instanceof CliError)) throw error;
        unresolved = current.runKey;
      }
    return { ...view(), needsReconcile: unresolved };
  }

  function block(
    reason: string,
    taskId: string | null,
    runKey: string | null,
    detail: string,
  ) {
    record("grant.blocked", taskId, runKey, { reason, detail });
    return {
      grantId: grant!.grantId,
      state: "blocked",
      taskId,
      runKey,
      reason,
      detail,
    };
  }

  /** One step: observe the current run, judge it, or start the next one. */
  async function advance() {
    const state = view().state;
    if (["stopped", "blocked", "complete"].includes(state))
      return { grantId: grant!.grantId, state };
    const current = openRun();
    if (current) {
      const waiting = await judge(current);
      if (waiting) return waiting;
    }
    return startNext();
  }

  /** Null once the run has been judged and the plan may move on. */
  async function judge(current: TeamEvent) {
    const runKey = current.runKey!;
    const task = body.tasks.find((t) => t.taskId === current.taskId)!;
    const at = { grantId: grant!.grantId, taskId: task.taskId, runKey };
    if (!sqliteNativeRuns(db).get(projectId, runKey))
      return block(
        "not_dispatched",
        task.taskId,
        runKey,
        "The run was never recorded; authorize the team again",
      );
    const seen = (await run("run.status", { runKey })) as RunView;
    if (seen.state === "dispatch_unresolved")
      return { ...at, state: "needs_reconcile" };
    if (seen.state === "never_dispatched")
      return block(
        "not_dispatched",
        task.taskId,
        runKey,
        "The provider never received the run",
      );
    if (!isTerminal(seen.stage as never))
      return { ...at, state: "running", approvals: seen.approvals ?? [] };

    const finish = (outcome: string, extra: object = {}) =>
      record("run.processed", task.taskId, runKey, { outcome, ...extra });
    if (seen.attempt !== "succeeded") {
      finish("failed");
      return block(
        "run_failed",
        task.taskId,
        runKey,
        "The run did not finish successfully; read its events",
      );
    }
    const scope = {
      seshId,
      planRevision: body.planRevision,
      taskId: task.taskId,
    };
    const contract = records.latest({ projectId, ...scope });
    if (contract?.digest !== task.contract.digest) {
      finish("check_error");
      return block(
        "contract_changed",
        task.taskId,
        runKey,
        "The acceptance contract changed after consent",
      );
    }
    const candidate = capture(scope, runKey);
    const failures: string[] = [];
    for (const criterion of contract.criteria) {
      const receipt = verification("verification.run", {
        ...scope,
        candidate,
        criterionId: criterion.id,
        trustedFixture: true,
      }) as { status: string; failed: readonly string[] };
      if (["FAIL", "BASELINE_FAIL"].includes(receipt.status))
        failures.push(`${criterion.id}: ${receipt.failed.join("; ")}`);
    }
    const gate = verification("verification.gate", {
      ...scope,
      candidate,
    }) as { ready: boolean; blockers: readonly string[] };

    if (!gate.ready) {
      if (!failures.length) {
        finish("check_error", { blockers: gate.blockers });
        return block(
          "check_error",
          task.taskId,
          runKey,
          gate.blockers.join("; "),
        );
      }
      finish("check_failed", { blockers: gate.blockers });
      return repair(
        task,
        runKey,
        "check_failed",
        `Independent checks failed on your work. Failing:\n${failures.join("\n").slice(0, 4000)}\nFix the cause. Do not change or bypass the checks.`,
      );
    }
    if (task.role === "reviewer") {
      const verdict = sqliteNativeRuns(db)
        .events(projectId, runKey)
        .filter((event) => event.type === "review.verdict")
        .map((event) => (event.payload as { verdict: string | null }).verdict)
        .at(-1);
      if (verdict === "changes-requested") {
        finish("rejected");
        const writer = body.tasks
          .filter((t) => t.writes && task.dependsOn.includes(t.taskId))
          .at(-1);
        if (!writer)
          return block(
            "review_rejected",
            task.taskId,
            runKey,
            "There is no writing task to repair",
          );
        // The review itself is already a message to the writer.
        return repair(writer, runKey, "review_rejected", null);
      }
      if (verdict !== "accept") {
        finish("inconclusive");
        return block(
          "review_inconclusive",
          task.taskId,
          runKey,
          "The reviewer gave no verdict",
        );
      }
    }
    finish("verified", { candidate });
    return null;
  }

  function capture(
    scope: { seshId: string; planRevision: number; taskId: string },
    runKey: string,
  ): ArtifactRef {
    const artifacts = sqliteArtifacts(db, objects, clock, inspectRepository);
    const artifactId = `candidate-${runKey}`;
    try {
      // Already captured by an earlier step that did not get further.
      const { revision } = artifacts.open({ projectId, seshId }, artifactId, 1);
      return { artifactId, revision: 1, digest: revision.digest };
    } catch {
      const made = verification("candidate.capture", {
        ...scope,
        runKey,
        artifactId,
        expectedRevision: 0,
      }) as ArtifactRef;
      return {
        artifactId,
        revision: made.revision,
        digest: made.digest,
      };
    }
  }

  function repair(
    target: GrantTask,
    afterRunKey: string,
    reason: string,
    feedback: string | null,
  ) {
    const used = events().filter(
      (event) =>
        event.type === "repair.requested" && event.taskId === target.taskId,
    ).length;
    if (used >= body.maxRepairs)
      return block(
        "repair_limit",
        target.taskId,
        afterRunKey,
        `${reason} after ${used} repair(s); it needs a person`,
      );
    if (feedback)
      post(
        db,
        {
          projectId,
          seshId,
          kind: "review",
          from: { kind: "conductor", id: "conductor" },
          to: { kind: "agent", id: target.agentId },
          taskId: target.taskId,
          body: feedback,
          dedupeKey: sha(`${grant!.grantId}\n${afterRunKey}\nfeedback`),
        },
        clock,
      );
    record("repair.requested", target.taskId, afterRunKey, { reason });
    return null;
  }

  async function startNext() {
    if (grant!.expiresAt <= now())
      return { grantId: grant!.grantId, state: "expired" };
    if (records.latestPlan(seshId)?.revision !== body.planRevision)
      return block("plan_changed", null, null, "The plan was revised");
    const runs = started();
    const owed = events().find(
      (event) =>
        event.type === "repair.requested" &&
        !runs.some(
          (other) =>
            other.taskId === event.taskId && other.sequence > event.sequence,
        ),
    );
    const readiness = {
      db,
      stateDirectory,
      actor,
      projectId,
      seshId,
      planRevision: body.planRevision,
    };
    let task: GrantTask | undefined;
    let repairOf: string | undefined;
    if (owed) {
      task = body.tasks.find((t) => t.taskId === owed.taskId);
      const last = runs.filter((e) => e.taskId === owed.taskId).at(-1);
      repairOf = last?.runKey ?? undefined;
    } else {
      const verified = new Set(
        body.tasks
          .filter((t) => verifiedTask(readiness, t.taskId))
          .map((t) => t.taskId),
      );
      if (verified.size === body.tasks.length) {
        record("grant.completed", null, null, {});
        return { grantId: grant!.grantId, state: "complete" };
      }
      task = body.tasks.find(
        (t) =>
          !verified.has(t.taskId) &&
          t.dependsOn.every((id) => verified.has(id)),
      );
    }
    if (!task)
      return block(
        "nothing_ready",
        null,
        null,
        "No task can start; a verified result changed outside this team run",
      );
    if (runs.length >= body.maxRuns)
      return block(
        "run_limit",
        task.taskId,
        null,
        "The approved number of runs is used up",
      );

    const runKey = `team-${grant!.grantId.slice(0, 10)}-${runs.length + 1}`;
    const launch = {
      seshId,
      planRevision: body.planRevision,
      taskId: task.taskId,
      runKey,
      agentId: task.agentId,
      timeoutMinutes: body.timeoutMinutes,
      ...(repairOf ? { repairOf } : {}),
    };
    // A call that died after dispatch left the run but not the event.
    if (!sqliteNativeRuns(db).get(projectId, runKey)) {
      const prepared = (await run("run.prepare", launch)) as {
        digest: string;
        launch: {
          agent: { revision: number };
          contract: { digest: string };
          knowledge: { items: readonly { revisionDigest: string }[] };
        };
      };
      const sent = prepared.launch.knowledge.items
        .map((item) => item.revisionDigest)
        .sort();
      const drift =
        prepared.launch.agent.revision !== task.agentRevision
          ? "agent_changed"
          : prepared.launch.contract.digest !== task.contract.digest
            ? "contract_changed"
            : JSON.stringify(sent) !== JSON.stringify(task.knowledge)
              ? "knowledge_changed"
              : null;
      if (drift)
        return block(
          drift,
          task.taskId,
          null,
          "It differs from what was approved; prepare and authorize again",
        );
      // Recorded first: a lost dispatch must still be visible to this team run.
      record("run.started", task.taskId, runKey, {});
      await run("run.start", { ...launch, approvedDigest: prepared.digest });
    } else record("run.started", task.taskId, runKey, {});
    return {
      grantId: grant!.grantId,
      state: "started",
      taskId: task.taskId,
      runKey,
    };
  }
}
