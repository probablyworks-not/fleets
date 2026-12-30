/**
 * Native execution (B4-01 / B2-08): the composition behind `run.start`.
 *
 * It adds no mechanism of its own. Consent is a signal, the external effect is
 * journaled intent then receipt, ownership is a fenced worktree lease, the
 * attempt is capped at one, and the only scheduler is T3 Workflows. A finished
 * run is never reported as verified: that stays with `verification.*`.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { projectService, scopesConflict } from "@flock/domain";
import {
  captureCandidateIdentity,
  changedPaths,
  commitHasPath,
  currentCommit,
  inspectRepository,
  isAncestor,
  isDirty,
  requireWorktree,
  workspaceService,
} from "@flock/integrations";
import {
  attemptService,
  briefPreimage,
  effortOption,
  externalActionJournal,
  flockTaskWorkflowName,
  isTerminal,
  launchDigest,
  schedulerService,
  signalService,
  t3WorkflowScheduler,
  targetDigest,
  taskPrompt,
} from "@flock/runtime";
import type { NativeLaunch, T3RunStep } from "@flock/runtime";
import {
  sqliteAcceptance,
  sqliteAttempts,
  sqliteBriefs,
  sqliteDeliveries,
  sqliteExternalActions,
  sqliteLeases,
  sqliteNativeRuns,
  sqliteProjects,
  sqliteRecovery,
  sqliteRuns,
  sqliteSignals,
  sqliteTeam,
} from "@flock/store";
import type { NativeRun } from "@flock/store";
import { agentsOf } from "./agents.ts";
import { agentKnowledge } from "./context.ts";
import { captureFindings } from "./atlas.ts";
import type { AgentKnowledgeRequest } from "./context.ts";
import { choice, CliError, integer, string } from "./inputs.ts";
import { agentThread, fitProvider } from "./native-agent.ts";
import {
  messageSection,
  parseReply,
  post,
  resolveRecipient,
} from "./messages.ts";
import { nativeHost } from "./native-host.ts";
import { verifiedTask } from "./readiness.ts";
import type { NativeHost, NativeHostFactory } from "./native-host.ts";

export const nativeRunCommands = [
  "run.prepare",
  "run.start",
  "run.status",
  "run.respond",
  "run.stop",
  "run.reconcile",
  "run.events",
  "run.list",
] as const;
export type NativeRunCommand = (typeof nativeRunCommands)[number];

const runKeyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export async function nativeRunDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: NativeRunCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
  clock: () => Date = () => new Date(),
): Promise<unknown> {
  const now = () => clock().toISOString();
  const projectId = string(input.projectId);
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  const registered = projects.get(projectId);
  if (!registered) throw new CliError("not_found", "Project not registered");
  const root = registered.canonicalRoot;

  const nativeRuns = sqliteNativeRuns(db);
  const runs = sqliteRuns(db);
  const attemptStore = sqliteAttempts(db);
  const workspace = workspaceService(sqliteLeases(db), clock, randomUUID);
  const signals = signalService(sqliteSignals(db), clock, randomUUID);
  const deliveries = sqliteDeliveries(db);
  const team = sqliteTeam(db);
  const knowledge = agentKnowledge(
    db,
    join(stateDirectory, "memory-objects"),
    actor,
  );
  const actions = sqliteExternalActions(db);

  function services(host: NativeHost) {
    const scheduler = schedulerService(
      runs,
      t3WorkflowScheduler(host.t3, clock),
      clock,
      randomUUID,
    );
    return {
      scheduler,
      attempts: attemptService(
        attemptStore,
        scheduler,
        workspace,
        () => null,
        clock,
        randomUUID,
      ),
    };
  }

  function emit(runKey: string, type: string, payload: unknown): void {
    nativeRuns.append(projectId, runKey, type, payload, now());
  }
  /** Append only when this observation differs from every earlier one. */
  function observe(runKey: string, type: string, payload: unknown): void {
    const encoded = JSON.stringify(payload);
    const seen = nativeRuns
      .events(projectId, runKey)
      .some(
        (event) =>
          event.type === type && JSON.stringify(event.payload) === encoded,
      );
    if (!seen) emit(runKey, type, payload);
  }

  function runKeyOf(): string {
    const runKey = string(input.runKey);
    if (!runKeyPattern.test(runKey))
      throw new CliError(
        "invalid_input",
        "Run key is 1 to 64 letters, digits, dot, dash or underscore",
      );
    return runKey;
  }

  if (command === "run.list")
    return nativeRuns.list(projectId).map((run) => {
      const launched = run.launch as NativeLaunch;
      const attempt = attemptStore.attempts(projectId, run.assignmentId).at(-1);
      return {
        runKey: run.runKey,
        seshId: run.seshId,
        planRevision: run.planRevision,
        taskId: run.taskId,
        launchDigest: run.launchDigest,
        createdAt: run.createdAt,
        instanceId: launched.instanceId,
        driver: launched.driver,
        model: launched.model,
        effort: launched.effort,
        agent: launched.agent ?? null,
        attempt: attempt?.state ?? null,
      };
    });

  if (command === "run.events") {
    const runKey = runKeyOf();
    if (!nativeRuns.get(projectId, runKey))
      throw new CliError("not_found", "Run not found in project");
    return nativeRuns.events(
      projectId,
      runKey,
      input.afterSequence === undefined ? 0 : integer(input.afterSequence),
      input.limit === undefined ? 200 : Math.min(integer(input.limit), 200),
    );
  }

  // ------------------------------------------------------------- preflight --
  /** Every gate that must hold now. Reads only; nothing is created. */
  async function preflight() {
    const seshId = string(input.seshId);
    const planRevision = integer(input.planRevision);
    const taskId = string(input.taskId);
    const scope = { projectId, seshId, planRevision, taskId };
    const records = sqliteAcceptance(db);
    const sesh = records.sesh(scope);
    const plan = records.latestPlan(seshId);
    const task = plan?.contract.tasks.find((entry) => entry.id === taskId);
    const goal = task && records.latestGoal(seshId, task.goalId);
    if (
      !sesh ||
      sesh.projectId !== projectId ||
      sesh.status !== "draft" ||
      plan?.revision !== planRevision ||
      !task ||
      !goal ||
      goal.revision !== task.goalRevision
    )
      throw new CliError(
        "stale_revision",
        "Current project, plan and goal revision required",
      );
    // Fails before any other check when no server was set up.
    const host = await hostFactory(stateDirectory);
    const runKey = runKeyOf();
    if (
      (task.dependsOn.length || input.repairOf !== undefined) &&
      input.agentId === undefined
    )
      throw new CliError(
        "invalid_state",
        "A dependent or repair launch goes through its assigned agent",
      );
    const contract = records.latest(scope);
    if (!contract || records.approval(scope, contract)?.decision !== "approved")
      throw new CliError(
        "needs_approval",
        "Exact acceptance contract requires approval",
      );
    projects.inspect(projectId, root);
    const candidate = captureCandidateIdentity(
      projectId,
      root,
      inspectRepository,
    );
    if (candidate.dirty)
      throw new CliError(
        "invalid_state",
        "Commit or set aside repository changes before dispatch",
      );

    // A named agent brings its own configuration; a different one is refused.
    const agent =
      input.agentId === undefined
        ? null
        : assignedAgent(string(input.agentId), scope, task);
    const configured = (field: "instanceId" | "model" | "effort") => {
      if (!agent) return string(input[field]);
      if (input[field] !== undefined && input[field] !== agent[field])
        throw new CliError(
          "invalid_state",
          `The ${field} differs from the agent's configuration`,
        );
      return agent[field];
    };
    const instanceId = configured("instanceId");
    const model = configured("model");
    const effort = choice(configured("effort"), [
      "low",
      "medium",
      "high",
    ] as const);
    const timeoutMinutes =
      // The step clock keeps running while a permission request waits.
      input.timeoutMinutes === undefined ? 30 : integer(input.timeoutMinutes);
    if (timeoutMinutes < 1 || timeoutMinutes > 60)
      throw new CliError("invalid_input", "Timeout is 1 to 60 minutes");
    const driver = await fitProvider(host, instanceId, model, now());
    if (agent && agent.provider !== driver)
      throw new CliError(
        "invalid_state",
        "The provider instance no longer matches the agent's provider",
      );
    // Codex reads a repository's own .codex folder, which could widen the run.
    if (driver === "codex" && commitHasPath(root, candidate.head, ".codex"))
      throw new CliError(
        "invalid_state",
        "This repository has a .codex folder, which Flock cannot isolate Codex from",
      );

    const brief = sqliteBriefs(db, () => {
      throw new Error("Dispatch never appends a plan");
    })
      .listBriefs(projectId, seshId, planRevision)
      .find((entry) => entry.taskId === taskId);
    // Referenced, not claimed: a claim has no release, so it would forbid retry.
    if (brief && sha(briefPreimage(brief)) !== brief.digest)
      throw new CliError("invalid_state", "Task brief failed its digest check");
    if (brief && brief.assignmentId !== null)
      throw new CliError("invalid_state", "Task brief is already claimed");
    const dependencies = task.dependsOn.map((id) => {
      const found = verifiedTask(
        { db, stateDirectory, actor, projectId, seshId, planRevision },
        id,
      );
      if (!found)
        throw new CliError("invalid_state", `Task ${id} is not verified yet`);
      return { taskId: id, runKey: found.runKey, head: found.head };
    });
    const repairOf =
      input.repairOf === undefined
        ? null
        : repaired(string(input.repairOf), scope);
    const baseCommit = startingCommit(candidate.head, [
      ...dependencies.map((dependency) => dependency.head),
      ...(repairOf ? [repairOf.head] : []),
    ]);
    const paths = (access: "read" | "write") =>
      task.scope.filter((s) => s.access === access).map((s) => s.path);
    const key = sha(JSON.stringify([projectId, runKey])).slice(0, 20);
    const base: NativeLaunch = {
      version: 1,
      projectId,
      seshId,
      planRevision,
      taskId,
      runKey,
      goal: { goalId: goal.goalId, revision: goal.revision },
      contract: { revision: contract.revision, digest: contract.digest },
      brief: brief ? { briefId: brief.briefId, digest: brief.digest } : null,
      repositoryRoot: root,
      baseCommit,
      worktreePath: join(realpathSync(stateDirectory), "worktrees", key),
      branch: `flock/run-${key}`,
      writeScope: paths("write"),
      environmentId: host.environmentId,
      instanceId,
      driver,
      model,
      effort,
      runtimeMode: "approval-required",
      agentSettings: "isolated",
      timeoutMinutes,
      maxProviderTurns: 2,
      workflowDigest: host.workflowDigest,
      prompt: taskPrompt({
        goal: goal.intent,
        exclusions: goal.exclusions,
        taskId,
        role: task.role,
        expectedResult: task.expectedResult,
        criteria: contract.criteria,
        readScope: [...paths("read"), ...paths("write")],
        writeScope: paths("write"),
      }),
    };
    if (!agent)
      return {
        launch: base,
        digest: launchDigest(base),
        payload: base.prompt,
        host,
        task,
        brief,
        delivery: null,
      };
    const wanted: AgentKnowledgeRequest = {
      projectId,
      seshId,
      agentId: agent.agentId,
      agentName: agent.name,
      role: agent.role,
      taskId,
      expectedResult: task.expectedResult,
    };
    const composed = knowledge.compose(wanted);
    const members = agentsOf(db, clock).members(projectId, seshId);
    const messages = pendingMessages(
      seshId,
      agent.agentId,
      dependencies.map((dependency) => dependency.runKey),
    );
    const talk = messageSection(agent, members, messages);
    const payload = [base.prompt, composed.section, talk]
      .filter(Boolean)
      .join("\n\n");
    const launch: NativeLaunch = {
      ...base,
      version: 2,
      ...(dependencies.length ? { dependencies } : {}),
      ...(repairOf ? { repairOf } : {}),
      ...(baseCommit === candidate.head
        ? {}
        : { repositoryHead: candidate.head }),
      ...(messages.length
        ? {
            messages: messages.map((message) => ({
              messageId: message.messageId,
              digest: sha(message.body),
            })),
          }
        : {}),
      agent: {
        agentId: agent.agentId,
        revision: agent.revision,
        name: agent.name,
        role: agent.role,
      },
      knowledge: {
        items: composed.items.map((item) => ({
          memoryId: item.memoryId,
          revision: item.revision,
          revisionDigest: item.revisionDigest,
          bodyDigest: item.bodyDigest,
        })),
        omitted: composed.omissions.length,
        sectionDigest: sha(composed.section),
        payloadDigest: sha(payload),
      },
    };
    return {
      launch,
      digest: launchDigest(launch),
      payload,
      host,
      task,
      brief,
      delivery: { wanted, composed, talk, messages },
    };
  }

  /** The earlier finished run of this task, with its work committed. */
  function repaired(
    runKey: string,
    scope: Readonly<{ seshId: string; planRevision: number; taskId: string }>,
  ) {
    const run = nativeRuns.get(projectId, runKey);
    if (
      !run ||
      run.seshId !== scope.seshId ||
      run.planRevision !== scope.planRevision ||
      run.taskId !== scope.taskId
    )
      throw new CliError("not_found", "Run not found for this task");
    const last = attemptStore.attempts(projectId, run.assignmentId).at(-1);
    const previous = run.launch as NativeLaunch;
    if (last?.state !== "succeeded")
      throw new CliError(
        "invalid_state",
        "Only the work of a successfully finished run can be repaired",
      );
    requireWorktree(root, previous.worktreePath, previous.branch);
    if (isDirty(previous.worktreePath))
      throw new CliError(
        "invalid_state",
        "Capture that run's candidate before repairing it",
      );
    return { runKey, head: currentCommit(previous.worktreePath) };
  }

  /** The one commit that already contains every commit the task builds on. */
  function startingCommit(checkout: string, heads: readonly string[]): string {
    const all = [...new Set([checkout, ...heads])];
    const tip = all.find((head) =>
      all.every((other) => isAncestor(root, other, head)),
    );
    if (!tip)
      throw new CliError(
        "invalid_state",
        "The work this task builds on has diverged; integrate it first",
      );
    return tip;
  }

  /**
   * Messages waiting for this agent. A handoff counts only from the verified
   * run this launch builds on. One written by a run that was sent knowledge
   * since withdrawn is held back, so the text cannot carry it on.
   */
  function pendingMessages(
    seshId: string,
    agentId: string,
    buildsOn: readonly string[],
  ) {
    return team
      .pending(projectId, seshId, agentId, now(), 100)
      .filter((message) => {
        if (
          message.kind === "handoff" &&
          !buildsOn.includes(message.sourceRunKey!)
        )
          return false;
        if (!message.sourceRunKey) return true;
        const sent = deliveries.find(projectId, "run", message.sourceRunKey);
        return !sent || knowledge.stillCurrent(sent.items);
      })
      .slice(0, 20);
  }

  function assignedAgent(
    agentId: string,
    scope: Readonly<{
      projectId: string;
      seshId: string;
      planRevision: number;
      taskId: string;
    }>,
    task: Readonly<{ role: string; scope: readonly { access: string }[] }>,
  ) {
    const agents = agentsOf(db, clock);
    const agent = agents.get(projectId, agentId);
    const member = agents
      .members(projectId, scope.seshId)
      .some((entry) => entry.agentId === agentId);
    const assigned = agents
      .assignees(projectId, scope.seshId, scope.planRevision)
      .some(
        (entry) => entry.taskId === scope.taskId && entry.agentId === agentId,
      );
    if (!member || !assigned)
      throw new CliError(
        "invalid_state",
        "Assign this Session member to the task before launching it",
      );
    // The configuration may have changed since it was assigned.
    if (
      agent.status !== "active" ||
      agent.role !== task.role ||
      (agent.permission !== "write" &&
        task.scope.some((entry) => entry.access === "write"))
    )
      throw new CliError(
        "invalid_state",
        "The agent can no longer do this task; change it or assign another",
      );
    return agent;
  }

  if (command === "run.prepare") {
    const { launch, digest, delivery } = await preflight();
    return {
      digest,
      launch,
      // Exactly what follows the prompt, shown to the person who consents.
      ...(delivery
        ? {
            knowledge: {
              section: [delivery.composed.section, delivery.talk]
                .filter(Boolean)
                .join("\n\n"),
              items: delivery.composed.summary,
              omissions: delivery.composed.omissions,
            },
          }
        : {}),
      next: "Read the launch, then call run.start with approvedDigest",
    };
  }

  // ----------------------------------------------------------------- start --
  if (command === "run.start") {
    const approved =
      input.approvedDigest === undefined ? null : string(input.approvedDigest);
    if (input.runKey !== undefined) {
      const existing = nativeRuns.get(projectId, runKeyOf());
      if (existing) {
        // A replay never dispatches twice.
        if (existing.launchDigest !== approved)
          throw new CliError(
            "invalid_state",
            "That run key already belongs to another launch",
          );
        return {
          runKey: existing.runKey,
          digest: approved,
          dispatched: false,
          next: "run.status",
        };
      }
    }
    const { launch, digest, payload, host, task, delivery } = await preflight();
    if (approved === null)
      throw new CliError(
        "needs_approval",
        "Call run.prepare and pass its digest as approvedDigest",
      );
    if (approved !== digest)
      throw new CliError(
        "stale_revision",
        "The launch changed since consent; prepare and approve it again",
      );
    const recovery = sqliteRecovery(db);
    if (
      recovery.unsettledRuns(projectId).length ||
      recovery.unsettledActions(projectId).length ||
      recovery.liveAttempts(projectId).length ||
      recovery.expiredLeases(projectId, now()).length
    )
      throw new CliError(
        "invalid_state",
        "Unresolved runtime state blocks dispatch; finish or reconcile it first",
      );

    const scope = {
      projectId,
      seshId: launch.seshId,
      planRevision: launch.planRevision,
      taskId: launch.taskId,
    };
    const target = {
      kind: "endpoint",
      url: `t3-workflow://${launch.environmentId}/${flockTaskWorkflowName}`,
      summary: digest,
    } as const;
    const operation = "provider.start";
    const requestKey = `native-start/${sha(projectId + launch.runKey)}`;
    signals.raise({
      projectId,
      requestKey,
      seshId: launch.seshId,
      planRevision: launch.planRevision,
      taskId: launch.taskId,
      operation,
      targetDigest: targetDigest(operation, target),
      contractVersion: launch.contract.revision,
      summary: `Start ${launch.driver} ${launch.model} for task ${launch.taskId}`,
      requestedBy: actor,
      deadlineSeconds: 600,
      validForSeconds: 600,
    });
    const consent = signals.deliver({
      projectId,
      signalKey: `${requestKey}/consent`,
      requestKey,
      kind: "approve",
      actor,
      contractVersion: launch.contract.revision,
      note: digest,
    }).request;
    if (consent?.state !== "approved" || !consent.validUntil)
      throw new CliError("needs_approval", "Launch consent is not in effect");

    mkdirSync(join(realpathSync(stateDirectory), "worktrees"), {
      recursive: true,
      mode: 0o700,
    });
    const processIdentity = `t3:${launch.environmentId}`;
    const lease = workspace.acquire({
      projectId,
      seshId: launch.seshId,
      taskId: launch.taskId,
      owner: `native:${launch.runKey}`,
      scope: task.scope,
      repoRoot: root,
      worktreePath: launch.worktreePath,
      branch: launch.branch,
      baseCommit: launch.baseCommit,
      processIdentity,
      ttlSeconds: Math.min(launch.timeoutMinutes * 120 + 1800, 86_400),
    });
    const { attempts } = services(host);
    let assignmentId: string | undefined;
    try {
      const added = await host.t3([
        "project",
        "add",
        "--title",
        `flock ${launch.runKey}`,
        launch.worktreePath,
      ]);
      if (added.exitCode !== 0)
        throw new CliError(
          "invalid_state",
          "T3 refused to register the worktree; nothing was dispatched",
        );
      assignmentId = attempts.assign({
        ...scope,
        owner: actor,
        role: task.role,
        workflow: flockTaskWorkflowName,
        leaseId: lease.leaseId,
        fencingToken: lease.fencingToken,
        processIdentity,
        maxAttempts: 1,
      }).assignmentId;
      nativeRuns.insert({
        projectId,
        runKey: launch.runKey,
        seshId: launch.seshId,
        planRevision: launch.planRevision,
        taskId: launch.taskId,
        launchDigest: digest,
        launch,
        leaseId: lease.leaseId,
        assignmentId,
        createdAt: now(),
      });
    } catch (error) {
      // Nothing was dispatched: leave neither the task nor the scope claimed.
      if (assignmentId)
        await attempts.cancel(projectId, assignmentId, "launch refused");
      workspace.abandon(
        projectId,
        lease.leaseId,
        lease.fencingToken,
        "launch refused before dispatch",
      );
      throw error;
    }
    // Recorded before anything is sent, so a lost dispatch still shows what
    // may have reached the provider.
    let deliveryId: string | null = null;
    if (delivery && launch.knowledge) {
      const pack = knowledge.record(delivery.wanted);
      deliveryId = randomUUID();
      deliveries.insert({
        projectId,
        deliveryId,
        consumerKind: "run",
        consumerKey: launch.runKey,
        seshId: launch.seshId,
        agentId: delivery.wanted.agentId,
        ...pack,
        sectionDigest: launch.knowledge.sectionDigest,
        payloadDigest: launch.knowledge.payloadDigest,
        items: delivery.composed.items,
        omissions: delivery.composed.omissions,
        createdAt: now(),
      });
      for (const message of delivery.messages)
        team.delivered(projectId, message.messageId, launch.runKey, now());
    }
    const delivered = (type: "sent" | "uncertain") => {
      if (deliveryId) deliveries.append(projectId, deliveryId, type, {}, now());
    };
    emit(launch.runKey, "launch.intended", {
      digest,
      instanceId: launch.instanceId,
      model: launch.model,
      effort: launch.effort,
      baseCommit: launch.baseCommit,
    });

    const journal = externalActionJournal(
      actions,
      {
        scope,
        contract: launch.contract,
        writeRoots: [launch.worktreePath],
        protectedPaths: [],
        allowedCommands: [],
        allowedEnv: [],
      },
      () => ({
        scope,
        contract: launch.contract,
        operation,
        targetDigest: targetDigest(operation, target),
        decision: "approved",
        actor,
        decidedAt: consent.decidedAt ?? now(),
        expiresAt: consent.validUntil,
      }),
      realpathSync,
      clock,
      randomUUID,
    );
    try {
      await journal.perform(
        {
          scope,
          contract: launch.contract,
          idempotencyKey: requestKey,
          operation,
          actor,
          target,
        },
        async () => {
          const attempt = await attempts.start(projectId, assignmentId, {
            project: launch.worktreePath,
            brief: payload,
            instanceId: launch.instanceId,
            model: launch.model,
            effortOption: effortOption(launch.driver),
            effort: launch.effort,
            timeoutMinutes: launch.timeoutMinutes,
          });
          return `scheduler run ${attempt.runId}`;
        },
      );
    } catch (error) {
      delivered("uncertain");
      emit(launch.runKey, "launch.uncertain", {
        reason: (error as Error).message.slice(0, 500),
      });
      throw new CliError(
        "invalid_state",
        "Dispatch outcome is unknown; use run.reconcile. Nothing is retried",
      );
    }
    delivered("sent");
    const attempt = attemptStore.attempts(projectId, assignmentId).at(-1);
    const record = attempt?.runId ? runs.get(projectId, attempt.runId) : null;
    emit(launch.runKey, "launch.confirmed", {
      runId: record?.runId ?? null,
      schedulerRunId: record?.externalRunId ?? null,
    });
    return {
      runKey: launch.runKey,
      digest,
      dispatched: true,
      runId: record?.runId ?? null,
      schedulerRunId: record?.externalRunId ?? null,
      worktreePath: launch.worktreePath,
      next: "run.status",
    };
  }

  // ------------------------------------------------- an already-bound run --
  const runKey = runKeyOf();
  const bound = nativeRuns.get(projectId, runKey);
  if (!bound) {
    if (command === "run.reconcile") {
      const orphan = workspace
        .active(projectId)
        .find((lease) => lease.owner === `native:${runKey}`);
      if (orphan) {
        workspace.abandon(
          projectId,
          orphan.leaseId,
          orphan.fencingToken,
          "orphaned before dispatch",
        );
        return { runKey, state: "never_dispatched" };
      }
    }
    throw new CliError("not_found", "Run not found in project");
  }
  const native: NativeRun = bound;
  const launch = native.launch as NativeLaunch;
  const host = await hostFactory(stateDirectory);
  if (host.environmentId !== launch.environmentId)
    throw new CliError(
      "invalid_state",
      "This run belongs to another T3 environment",
    );
  const { scheduler, attempts } = services(host);
  const latest = () =>
    attemptStore.attempts(projectId, native.assignmentId).at(-1);
  const requestKey = `native-start/${sha(projectId + runKey)}`;

  function settleAction(ok: boolean, detail: string): void {
    const action = actions.find(projectId, requestKey);
    if (!action || action.state === "completed" || action.state === "denied")
      return;
    actions.settle(
      projectId,
      action.actionId,
      "completed",
      { ok, detail, observedAt: now() },
      now(),
    );
  }

  function releaseLease(reason: string): void {
    const lease = workspace
      .active(projectId)
      .find((entry) => entry.leaseId === native.leaseId);
    // Abandon, never remove: the agent's work stays on disk for verification.
    if (lease) {
      workspace.abandon(projectId, lease.leaseId, lease.fencingToken, reason);
      emit(runKey, "lease.released", { reason });
    }
  }

  function changes() {
    let changed: string[] = [];
    let unreadable = false;
    try {
      changed = changedPaths(launch.worktreePath, launch.baseCommit);
    } catch {
      // A removed or damaged worktree must not leave the run unsettleable.
      unreadable = true;
    }
    const allowed = launch.writeScope.map((path) => ({
      path,
      access: "write" as const,
    }));
    const within = (path: string) => {
      try {
        return scopesConflict([{ path, access: "write" }], allowed);
      } catch {
        return false;
      }
    };
    return {
      changed,
      worktreeUnreadable: unreadable,
      outOfScope: allowed.length
        ? changed.filter((path) => !within(path))
        : changed,
      repositoryUnchanged:
        currentCommit(launch.repositoryRoot) ===
          (launch.repositoryHead ?? launch.baseCommit) &&
        !isDirty(launch.repositoryRoot),
    };
  }

  const thread = (externalRunId: string) =>
    agentThread(host, externalRunId, launch);

  /** The agent's last message: untrusted text, shown and never acted on. */
  function replyOf(step: T3RunStep | undefined): string | null {
    const value = typeof step?.result === "string" ? step.result : step?.said;
    return typeof value === "string" ? value.slice(0, 20_000) : null;
  }

  const neverDispatched = () =>
    nativeRuns
      .events(projectId, runKey)
      .some(
        (event) =>
          event.type === "run.reconciled" &&
          (event.payload as { outcome?: unknown }).outcome ===
            "never_dispatched",
      );

  /** The step clock T3 holds, approximated from the recorded intent. */
  const deadline = () =>
    new Date(
      Date.parse(native.createdAt) + launch.timeoutMinutes * 60_000,
    ).toISOString();

  /** Why a request may only be declined, or null when it may be accepted. */
  function blockedReason(approval: {
    detail?: string;
    detailTruncated?: true;
  }): "no_detail" | "truncated" | "expired" | null {
    if (!approval.detail?.trim()) return "no_detail";
    if (approval.detailTruncated) return "truncated";
    return clock().toISOString() >= deadline() ? "expired" : null;
  }

  /** The ids the agent says it used. Its claim only, recorded once. */
  function acknowledge(reply: string): void {
    const delivery = deliveries.find(projectId, "run", runKey);
    if (!delivery) return;
    const seen = deliveries.events(projectId, delivery.deliveryId);
    if (seen.some((event) => event.type === "acknowledged")) return;
    const line = [...reply.matchAll(/^KNOWLEDGE-USED:(.*)$/gm)].at(-1)?.[1];
    if (line === undefined) return;
    const named = new Set(line.split(",").map((id) => id.trim()));
    deliveries.append(
      projectId,
      delivery.deliveryId,
      "acknowledged",
      {
        used: delivery.items
          .map((item) => item.memoryId)
          .filter((id) => named.has(id)),
        basis: "agent_statement",
      },
      now(),
    );
  }

  /** What a named agent says it learned about the code, for a person to judge. */
  function findings(reply: string): void {
    if (!launch.agent) return;
    const captured = captureFindings(
      db,
      join(stateDirectory, "memory-objects"),
      actor,
      {
        projectId,
        runKey,
        agentId: launch.agent.agentId,
        worktree: launch.worktreePath,
      },
      reply,
    );
    if (captured.recorded.length || captured.refused.length)
      emit(runKey, "findings.proposed", captured);
  }

  /**
   * What a finished named agent leaves for its team: a handoff to whoever
   * depends on the task, the messages it wrote and, for a reviewer, its
   * verdict. All of it is the agent's claim and none of it grants anything.
   */
  function converse(reply: string, succeeded: boolean): void {
    const agent = launch.agent;
    if (!agent) return;
    const agents = agentsOf(db, clock);
    const members = agents.members(projectId, launch.seshId);
    const assigned = agents.assignees(
      projectId,
      launch.seshId,
      launch.planRevision,
    );
    const from = { kind: "agent", id: agent.agentId } as const;
    const common = {
      projectId,
      seshId: launch.seshId,
      from,
      taskId: launch.taskId,
      sourceRunKey: runKey,
    };
    const send = (
      wanted: Omit<Parameters<typeof post>[1], keyof typeof common>,
    ) => {
      try {
        post(db, { ...common, ...wanted }, clock);
      } catch (error) {
        if (!(error instanceof CliError)) throw error;
        emit(runKey, "message.refused", { reason: error.message });
      }
    };
    const directives = parseReply(reply);
    for (const wanted of directives.messages) {
      const to = resolveRecipient(wanted.to, members, agent.agentId);
      if (to)
        send({
          kind: "question",
          to,
          body: wanted.body,
          dedupeKey: sha(`${runKey}\n${wanted.to}\n${wanted.body}`),
        });
      else emit(runKey, "message.refused", { reason: "unknown recipient" });
    }
    for (const answer of directives.answers) {
      const question = team.message(projectId, answer.messageId);
      // Only the one who was asked can answer.
      if (question?.recipientId !== agent.agentId) {
        emit(runKey, "message.refused", { reason: "not asked" });
        continue;
      }
      send({
        kind: "answer",
        to: { kind: question.senderKind, id: question.senderId },
        replyTo: question.messageId,
        body: answer.body,
        dedupeKey: sha(`${runKey}\n${answer.messageId}`),
      });
    }
    if (!succeeded) return;
    const plan = sqliteAcceptance(db).latestPlan(launch.seshId);
    if (plan?.revision !== launch.planRevision) return;
    const task = plan.contract.tasks.find((t) => t.id === launch.taskId);
    const summary = reply.slice(0, 4000).trim();
    for (const next of plan.contract.tasks) {
      const to = assigned.find((entry) => entry.taskId === next.id);
      if (!next.dependsOn.includes(launch.taskId) || !to || !summary) continue;
      send({
        kind: "handoff",
        to: { kind: "agent", id: to.agentId },
        body: `Task ${launch.taskId} passed its checks. Its author reported:\n${summary}`,
        dedupeKey: sha(`${runKey}\nhandoff\n${next.id}`),
      });
    }
    if (agent.role !== "reviewer") return;
    observe(runKey, "review.verdict", { verdict: directives.verdict });
    if (directives.verdict !== "changes-requested" || !summary) return;
    for (const id of task?.dependsOn ?? []) {
      const to = assigned.find((entry) => entry.taskId === id);
      if (to)
        send({
          kind: "review",
          to: { kind: "agent", id: to.agentId },
          body: `The review of task ${id} requests changes:\n${summary}`,
          dedupeKey: sha(`${runKey}\nreview\n${id}`),
        });
    }
  }

  async function status() {
    if (neverDispatched()) return { runKey, state: "never_dispatched" };
    const attempt = latest();
    if (!attempt?.runId)
      return {
        runKey,
        state: "dispatch_unresolved",
        attempt: attempt?.state ?? null,
        next: "run.reconcile",
      };
    let record = await scheduler.refresh(projectId, attempt.runId);
    observe(runKey, "run.stage", {
      stage: record.checkpoint.stage,
      step: record.checkpoint.step,
    });
    const seen = record.externalRunId
      ? await thread(record.externalRunId)
      : { step: undefined, ref: null, snapshot: null, wrong: null };
    const snapshot = seen.snapshot;
    if (snapshot) {
      observe(runKey, "thread.observed", {
        threadId: snapshot.ref.threadId,
        nativeRunId: snapshot.ref.runId,
        nativeThreadId: snapshot.nativeThreadId,
        nativeTurnId: snapshot.nativeTurnId,
        model: snapshot.model,
        status: snapshot.status,
      });
      for (const approval of snapshot.approvals)
        observe(runKey, "approval.requested", approval);
      if (snapshot.usage) observe(runKey, "usage.observed", snapshot.usage);
    }
    const wrong = seen.wrong;
    if (wrong) observe(runKey, "run.refused", { mismatch: wrong });
    if (wrong && !isTerminal(record.checkpoint.stage)) {
      // The agent is not the one consented to. Stop it rather than report it.
      await attempts.cancel(
        projectId,
        native.assignmentId,
        `unexpected ${wrong}`,
      );
      record = scheduler.read(projectId, attempt.runId);
    }
    const work = changes();
    const stage = record.checkpoint.stage;
    if (isTerminal(stage)) {
      const current = latest();
      // A cancel closes the assignment too; settle() would leave it open.
      if (stage === "cancelled")
        await attempts.cancel(
          projectId,
          native.assignmentId,
          "scheduler reported cancelled",
        );
      else if (
        current &&
        ["starting", "running", "uncertain"].includes(current.state)
      )
        attempts.settle(
          projectId,
          native.assignmentId,
          current.attemptNo,
          // Success needs a thread that was read, a model that was seen and
          // matched the consent, a readable worktree with no write outside
          // the scope, and a repository still at the consented base.
          stage === "completed" &&
            snapshot &&
            snapshot.model !== null &&
            !wrong &&
            !work.worktreeUnreadable &&
            !work.outOfScope.length &&
            work.repositoryUnchanged
            ? "succeeded"
            : "failed",
          work.worktreeUnreadable
            ? "the worktree could not be inspected"
            : work.outOfScope.length
              ? "changed files outside the approved scope"
              : wrong
                ? `unexpected ${wrong}`
                : !snapshot
                  ? "the native thread could not be checked"
                  : snapshot.model === null
                    ? "the model that ran could not be confirmed"
                    : !work.repositoryUnchanged
                      ? "the repository changed during the run"
                      : `scheduler reported ${stage}`,
        );
      const reply = replyOf(seen.step);
      // Only a reply from the thread that was consented to counts.
      if (reply !== null && snapshot && !wrong) {
        acknowledge(reply);
        converse(reply, latest()?.state === "succeeded");
        if (!work.worktreeUnreadable) findings(reply);
      }
      observe(runKey, "run.finished", {
        stage,
        replyDigest: reply === null ? null : sha(reply),
        ...work,
      });
      releaseLease(`run ${stage}`);
    }
    const at = deadline();
    return {
      runKey,
      stage,
      // Approximate: waiting for a permission decision counts against it.
      deadlineAt: isTerminal(stage) ? null : at,
      deadline: isTerminal(stage)
        ? null
        : {
            at,
            exceeded: clock().toISOString() >= at,
            basis: "intent_time_plus_timeout",
          },
      requested: {
        instanceId: launch.instanceId,
        driver: launch.driver,
        model: launch.model,
        effort: launch.effort,
        runtimeMode: launch.runtimeMode,
        agentSettings: launch.agentSettings,
        timeoutMinutes: launch.timeoutMinutes,
      },
      agent: launch.agent ?? null,
      attempt: latest()?.state ?? null,
      runId: record.runId,
      schedulerRunId: record.externalRunId,
      detail: seen.step?.detail ?? null,
      reply: replyOf(seen.step),
      thread: snapshot && {
        threadId: snapshot.ref.threadId,
        nativeThreadId: snapshot.nativeThreadId,
        nativeTurnId: snapshot.nativeTurnId,
        model: snapshot.model,
        status: snapshot.status,
      },
      approvals: isTerminal(stage)
        ? []
        : (snapshot?.approvals ?? []).map((approval) => {
            const blocked = blockedReason(approval);
            return {
              ...approval,
              detailTruncated: approval.detailTruncated === true,
              expiresAt: at,
              acceptable: blocked === null,
              blockedReason: blocked,
            };
          }),
      usage: snapshot?.usage ?? null,
      quota: snapshot?.quota ?? null,
      worktreePath: launch.worktreePath,
      ...work,
      verified: false,
      note: "A finished run is not a verified result; run the frozen checks",
    };
  }

  if (command === "run.status") return status();

  if (command === "run.respond") {
    const requestId = string(input.requestId);
    const decision = choice(input.decision, ["accept", "decline"] as const);
    const attempt = latest();
    if (!attempt?.runId)
      throw new CliError("invalid_state", "Dispatch is unresolved");
    const record = scheduler.read(projectId, attempt.runId);
    if (!record.externalRunId || isTerminal(record.checkpoint.stage))
      throw new CliError("invalid_state", "Run is not active");
    const seen = await thread(record.externalRunId);
    const approval = seen.snapshot?.approvals.find((a) => a.id === requestId);
    if (!seen.ref || !approval || seen.wrong)
      throw new CliError(
        "invalid_state",
        "No live permission request with that ID",
      );
    const blocked = decision === "accept" ? blockedReason(approval) : null;
    if (blocked)
      throw new CliError(
        "invalid_state",
        blocked === "expired"
          ? "The run deadline has passed, so the request can only be declined"
          : "The request cannot be shown in full, so it can only be declined",
      );
    const key = `native-tool/${sha(JSON.stringify([projectId, runKey, requestId]))}`;
    const kind = decision === "accept" ? "approve" : "decline";
    signals.raise({
      projectId,
      requestKey: key,
      seshId: native.seshId,
      planRevision: native.planRevision,
      taskId: native.taskId,
      assignmentId: native.assignmentId,
      operation: "provider.permission",
      targetDigest: sha(JSON.stringify(approval)),
      contractVersion: launch.contract.revision,
      summary: `Agent permission request (${approval.kind})`,
      requestedBy: actor,
      deadlineSeconds: 600,
      validForSeconds: 600,
    });
    const delivered = signals.deliver({
      projectId,
      signalKey: `${key}/${kind}`,
      requestKey: key,
      kind,
      actor,
      contractVersion: launch.contract.revision,
    });
    if (delivered.signal.disposition !== "applied")
      throw new CliError(
        "invalid_state",
        "That request was already decided; inspect run.status",
      );
    emit(runKey, "approval.decided", { requestId, decision, actor });
    await host.provider.respond(
      seen.ref,
      requestId,
      decision,
      `flock-${sha(key + kind)}`,
    );
    emit(runKey, "approval.delivered", { requestId, decision });
    return { runKey, requestId, decision };
  }

  if (command === "run.stop") {
    const reason = string(input.reason).slice(0, 200);
    const attempt = latest();
    if (!attempt?.runId)
      throw new CliError(
        "invalid_state",
        "Dispatch is unresolved; reconcile first",
      );
    const record = await scheduler.refresh(projectId, attempt.runId);
    if (!isTerminal(record.checkpoint.stage)) {
      emit(runKey, "run.stop_requested", { reason, actor });
      await attempts.cancel(projectId, native.assignmentId, reason);
    }
    return status();
  }

  // run.reconcile: settle what is unknown. It observes; it never redispatches.
  if (neverDispatched()) return { runKey, state: "never_dispatched" };
  const attempt = latest();
  const scheduled = attempt ? runs.find(projectId, attempt.runKey) : undefined;
  if (!attempt || !scheduled) {
    if (attempt && ["starting", "running", "uncertain"].includes(attempt.state))
      attempts.settle(
        projectId,
        native.assignmentId,
        attempt.attemptNo,
        "failed",
        "no scheduler run was recorded",
      );
    else if (!attempt)
      await attempts.cancel(projectId, native.assignmentId, "never dispatched");
    settleAction(false, "confirmed never dispatched");
    releaseLease("never dispatched");
    observe(runKey, "run.reconciled", { outcome: "never_dispatched" });
    return { runKey, state: "never_dispatched" };
  }
  let record = scheduled;
  if (record.dispatchState !== "confirmed") {
    record = await scheduler.reconcile(projectId, attempt.runKey);
    if (record.dispatchState !== "confirmed") {
      attempts.settle(
        projectId,
        native.assignmentId,
        attempt.attemptNo,
        "failed",
        "scheduler confirms no run exists",
      );
      // Certain absence is an ending: record it so nothing waits on this run.
      runs.advance(
        projectId,
        record.runId,
        {
          stage: "failed",
          step: null,
          sequence: record.checkpoint.sequence + 1,
          observedAt: now(),
        },
        now(),
      );
      settleAction(false, "scheduler confirms no run exists");
      releaseLease("never dispatched");
      observe(runKey, "run.reconciled", { outcome: "never_dispatched" });
      return { runKey, state: "never_dispatched" };
    }
  }
  if (record.cancelUncertain)
    record = await scheduler.reconcileCancel(projectId, record.runId);
  if (!attempt.runId)
    attemptStore.bindAttemptRun(
      projectId,
      native.assignmentId,
      attempt.attemptNo,
      record.runId,
    );
  if (["starting", "uncertain"].includes(attempt.state))
    attemptStore.setAttemptState(
      projectId,
      native.assignmentId,
      attempt.attemptNo,
      "running",
      null,
      null,
    );
  settleAction(true, `scheduler run ${record.runId}`);
  observe(runKey, "run.reconciled", { outcome: "confirmed" });
  return status();
}
