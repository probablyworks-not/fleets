/**
 * B5-19 — asking a live model to advise the Conductor.
 *
 * One consented, supervised turn in an empty directory. It runs before any
 * Session exists, so it has its own small record, but it uses the same
 * scheduler adapter, provider gates and thread checks as a task run. The
 * advisor needs no tool: a permission request, a written file, an unexpected
 * thread or a malformed reply discards the advice. The result is only input to
 * `conductor.propose`, which can raise caution and never lower it.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  adviceFromReply,
  advisorPrompt,
  ConductorError,
  conductorIntake,
  conductorSituation,
  effortOption,
  flockTaskWorkflowName,
  isTerminal,
  launchDigest,
  t3WorkflowScheduler,
} from "@flock/runtime";
import type { AdvisorRequest, ProviderDriver } from "@flock/runtime";
import {
  sqliteAdvisoryRuns,
  sqliteConductor,
  sqliteDeliveries,
  sqliteSituation,
} from "@flock/store";
import { agentKnowledge } from "./context.ts";
import { array, boolean, choice, CliError, object, string } from "./inputs.ts";
import { agentThread, fitProvider } from "./native-agent.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHostFactory } from "./native-host.ts";

export const adviseCommands = [
  "conductor.advise.prepare",
  "conductor.advise.start",
  "conductor.advise.status",
  "conductor.advise.stop",
] as const;
export type AdviseCommand = (typeof adviseCommands)[number];

type AdviceLaunch = Readonly<{
  /** 2 when recorded knowledge is sent after the prompt. */
  version: 1 | 2;
  knowledge?: Readonly<{
    items: readonly Readonly<{
      memoryId: string;
      revision: number;
      revisionDigest: string;
      bodyDigest: string;
    }>[];
    omitted: number;
    sectionDigest: string;
    payloadDigest: string;
  }>;
  kind: "advice";
  projectId: string;
  adviceKey: string;
  request: AdvisorRequest;
  prompt: string;
  workdir: string;
  environmentId: string;
  instanceId: string;
  driver: ProviderDriver;
  model: string;
  effort: "low" | "medium" | "high";
  runtimeMode: "approval-required";
  agentSettings: "isolated";
  timeoutMinutes: number;
  maxProviderTurns: 2;
  workflowDigest: string;
}>;

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export async function adviseDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: AdviseCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
): Promise<unknown> {
  const clock = () => new Date();
  const now = () => clock().toISOString();
  const projectId = string(input.projectId);
  const adviceKey = string(input.adviceKey);
  if (!keyPattern.test(adviceKey))
    throw new CliError(
      "invalid_input",
      "Advice key is 1 to 64 letters, digits, dot, dash or underscore",
    );
  const advisory = sqliteAdvisoryRuns(db);
  const record = (type: string, payload: unknown) =>
    advisory.append(projectId, adviceKey, type, payload, now());

  const deliveries = sqliteDeliveries(db);
  const knowledge = agentKnowledge(
    db,
    join(stateDirectory, "memory-objects"),
    actor,
  );

  /** Every gate that must hold now. Reads only; nothing is created. */
  async function preflight() {
    const contextId = string(input.contextId);
    const situation = conductorSituation(
      sqliteSituation(db),
      randomUUID,
      clock,
    );
    if (!situation.verify(projectId, contextId).intact)
      throw new CliError("invalid_state", "Situation snapshot is not intact");
    const view = situation.get(projectId, contextId);
    const request = conductorIntake(
      sqliteConductor(db, clock, randomUUID),
      randomUUID,
      clock,
      () => false,
    ).advisorRequest({
      projectId,
      intent: string(input.intent),
      examples:
        input.examples === undefined
          ? undefined
          : array(input.examples, string),
      exclusions:
        input.exclusions === undefined
          ? undefined
          : array(input.exclusions, string),
      contextId,
      contextDigest: view.context.digest,
      authorizedScope:
        input.authorizedScope === undefined
          ? undefined
          : array(input.authorizedScope, (value) => {
              const item = object(value);
              return {
                path: string(item.path),
                access: choice(item.access, ["read", "write"] as const),
              };
            }),
    });
    const host = await hostFactory(stateDirectory);
    const instanceId = string(input.instanceId);
    const model = string(input.model);
    const effort = choice(input.effort, ["low", "medium", "high"] as const);
    const driver = await fitProvider(host, instanceId, model, now());
    const base: AdviceLaunch = {
      version: 1,
      kind: "advice",
      projectId,
      adviceKey,
      request,
      prompt: advisorPrompt(request, view),
      workdir: join(
        realpathSync(stateDirectory),
        "advisory",
        sha(JSON.stringify([projectId, adviceKey])).slice(0, 20),
      ),
      environmentId: host.environmentId,
      instanceId,
      driver,
      model,
      effort,
      runtimeMode: "approval-required",
      agentSettings: "isolated",
      timeoutMinutes: 5,
      maxProviderTurns: 2,
      workflowDigest: host.workflowDigest,
    };
    if (
      input.includeKnowledge === undefined ||
      !boolean(input.includeKnowledge)
    )
      return {
        launch: base,
        digest: launchDigest(base),
        payload: base.prompt,
        host,
        composed: null,
      };
    const composed = knowledge.composeForAdvice(projectId, contextId);
    const payload = [base.prompt, composed.section]
      .filter(Boolean)
      .join("\n\n");
    const launch: AdviceLaunch = {
      ...base,
      version: 2,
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
    return { launch, digest: launchDigest(launch), payload, host, composed };
  }

  if (command === "conductor.advise.prepare") {
    const { launch, digest, composed } = await preflight();
    return {
      digest,
      launch,
      ...(composed
        ? {
            knowledge: {
              section: composed.section,
              items: composed.summary,
              omissions: composed.omissions,
            },
          }
        : {}),
    };
  }

  const intent = {
    projectId,
    // The scheduler adapter keys a run on project, workflow and run key only.
    seshId: "conductor",
    planRevision: 1,
    taskId: "advise",
    runKey: `advice-${adviceKey}`,
    workflow: flockTaskWorkflowName,
  };

  if (command === "conductor.advise.start") {
    const approved =
      input.approvedDigest === undefined ? null : string(input.approvedDigest);
    const existing = advisory.get(projectId, adviceKey);
    if (existing) {
      if (existing.launchDigest !== approved)
        throw new CliError(
          "invalid_state",
          "That advice key already belongs to another launch",
        );
      return { adviceKey, dispatched: false };
    }
    const { launch, digest, payload, host, composed } = await preflight();
    if (approved === null)
      throw new CliError(
        "needs_approval",
        "Call conductor.advise.prepare and pass its digest as approvedDigest",
      );
    if (approved !== digest)
      throw new CliError(
        "stale_revision",
        "The launch changed since consent; prepare and approve it again",
      );
    mkdirSync(join(launch.workdir, ".."), { recursive: true, mode: 0o700 });
    mkdirSync(launch.workdir, { mode: 0o700 });
    advisory.insert({
      projectId,
      adviceKey,
      launchDigest: digest,
      launch,
      createdAt: now(),
    });
    record("advice.intended", { digest, actor });
    let deliveryId: string | null = null;
    if (composed && launch.knowledge) {
      const pack = knowledge.recordForAdvice(
        projectId,
        launch.request.contextId,
      );
      deliveryId = randomUUID();
      deliveries.insert({
        projectId,
        deliveryId,
        consumerKind: "advice",
        consumerKey: adviceKey,
        seshId: null,
        agentId: null,
        ...pack,
        sectionDigest: launch.knowledge.sectionDigest,
        payloadDigest: launch.knowledge.payloadDigest,
        items: composed.items,
        omissions: composed.omissions,
        createdAt: now(),
      });
    }
    const delivered = (type: "sent" | "uncertain") => {
      if (deliveryId) deliveries.append(projectId, deliveryId, type, {}, now());
    };
    const added = await host.t3([
      "project",
      "add",
      "--title",
      `flock advice ${adviceKey}`,
      launch.workdir,
    ]);
    if (added.exitCode !== 0) {
      record("advice.refused", { reason: "T3 refused the folder" });
      throw new CliError(
        "invalid_state",
        "T3 refused to register the folder; nothing was dispatched",
      );
    }
    try {
      const ref = await t3WorkflowScheduler(host.t3, clock).dispatch({
        ...intent,
        input: {
          project: launch.workdir,
          brief: payload,
          instanceId: launch.instanceId,
          model: launch.model,
          effortOption: effortOption(launch.driver),
          effort: launch.effort,
          timeoutMinutes: launch.timeoutMinutes,
        },
      });
      delivered("sent");
      record("advice.dispatched", { externalRunId: ref.externalRunId });
    } catch {
      delivered("uncertain");
      record("advice.uncertain", {});
      throw new CliError(
        "invalid_state",
        "Dispatch outcome is unknown; use conductor.advise.status. Nothing is retried",
      );
    }
    return { adviceKey, dispatched: true };
  }

  const run = advisory.get(projectId, adviceKey);
  if (!run) throw new CliError("not_found", "Advice run not found in project");
  const launch = run.launch as AdviceLaunch;
  const events = advisory.events(projectId, adviceKey);
  const settled = events.find(
    (e) => e.type === "advice.ready" || e.type === "advice.refused",
  );
  if (settled) return settled.payload;

  const refuse = (reason: string, reply?: string) => {
    const payload = {
      adviceKey,
      state: "refused",
      reason,
      ...(reply === undefined ? {} : { reply: reply.slice(0, 2000) }),
    };
    record("advice.refused", payload);
    return payload;
  };

  const host = await hostFactory(stateDirectory);
  if (host.environmentId !== launch.environmentId)
    throw new CliError(
      "invalid_state",
      "This run belongs to another T3 environment",
    );
  const scheduler = t3WorkflowScheduler(host.t3, clock);
  let externalRunId = (
    events.find((e) => e.type === "advice.dispatched")?.payload as
      | { externalRunId: string }
      | undefined
  )?.externalRunId;
  if (!externalRunId) {
    // Unknown dispatch: look, and never send it again.
    const found = await scheduler.locate(intent);
    if (!found) return refuse("the advisor run never started");
    externalRunId = found.externalRunId;
    record("advice.dispatched", { externalRunId });
  }
  const ref = { scheduler: scheduler.identity(), externalRunId };
  const { stage } = await scheduler.describe(ref);

  async function discard(reason: string, reply?: string) {
    if (!isTerminal(stage)) await scheduler.cancel(ref, reason);
    return refuse(reason, reply);
  }

  if (command === "conductor.advise.stop")
    return discard(`stopped: ${string(input.reason).slice(0, 200)}`);

  const { step, snapshot, wrong } = await agentThread(
    host,
    externalRunId,
    launch,
  );
  if (wrong) return discard(`unexpected ${wrong}`);
  if (snapshot?.approvals.length)
    return discard("the advisor asked to use a tool");
  let written: string[];
  try {
    written = readdirSync(launch.workdir);
  } catch {
    return discard("the advisor folder could not be inspected");
  }
  if (written.length) return discard("the advisor wrote a file");
  if (!isTerminal(stage)) return { adviceKey, state: "running", stage };
  if (stage !== "completed") return refuse(`the advisor run ${stage}`);
  if (!snapshot || snapshot.model === null)
    return refuse("the model that ran could not be confirmed");
  const reply = typeof step?.result === "string" ? step.result : step?.said;
  if (typeof reply !== "string") return refuse("the advisor gave no reply");
  try {
    const advice = adviceFromReply({
      reply,
      prompt: launch.prompt,
      ...(launch.knowledge
        ? { promptDigest: launch.knowledge.payloadDigest }
        : {}),
      request: launch.request,
      model: snapshot.model,
      effort: launch.effort,
      receivedAt: now(),
    });
    const { request } = launch;
    const payload = {
      adviceKey,
      state: "ready",
      staffing: advice.staffing,
      suggestion: advice.envelope.suggestion,
      // Pass this to conductor.propose with a new idempotencyKey.
      propose: {
        projectId,
        intent: request.goal.intent,
        examples: request.goal.examples,
        exclusions: request.goal.exclusions,
        authorizedScope: request.authorizedScope,
        contextId: request.contextId,
        contextDigest: request.contextDigest,
        advice: advice.envelope,
      },
    };
    record("advice.ready", payload);
    return payload;
  } catch (error) {
    if (error instanceof ConductorError) return refuse(error.message, reply);
    throw error;
  }
}
