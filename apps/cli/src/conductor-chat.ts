/**
 * ADR-024 — the person talks to the Conductor.
 *
 * One message is one supervised, read-only provider turn in an empty folder,
 * through the same scheduler adapter and provider gates as a task run. The
 * Conductor uses no tool: it is told about the project, may ask once for
 * tracked files, and its suggestions change nothing until the person creates a
 * ticket from one.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { seshService } from "@flock/domain";
import { trackedFiles } from "@flock/integrations";
import {
  chatPrompt,
  effortOption,
  flockTaskWorkflowName,
  isSecretPath,
  isTerminal,
  maxChatMessage,
  parseChatReply,
  t3WorkflowScheduler,
} from "@flock/runtime";
import type { ChatBrief, ChatTicket, ProviderDriver } from "@flock/runtime";
import {
  immediateTransaction,
  sqliteCommandJournal,
  sqliteConductorLog,
  sqliteProjects,
  sqliteSeshes,
} from "@flock/store";
import type { ConductorEvent } from "@flock/store";
import { agentsOf } from "./agents.ts";
import { choice, CliError, integer, string } from "./inputs.ts";
import { agentThread, fitProvider } from "./native-agent.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHost, NativeHostFactory } from "./native-host.ts";

export const conductorChatCommands = [
  "conductor.chat.get",
  "conductor.chat.send",
  "conductor.chat.status",
  "conductor.chat.stop",
  "conductor.chat.ticket",
] as const;
export type ConductorChatCommand = (typeof conductorChatCommands)[number];

type Choice = Readonly<{
  instanceId: string;
  driver: ProviderDriver;
  model: string;
  effort: "low" | "medium" | "high";
}>;
type Started = Choice &
  Readonly<{
    text: string;
    actor: string;
    environmentId: string;
    workdir: string;
  }>;
type Read = Readonly<{ paths: readonly string[]; workdir: string }>;
type Reply = Readonly<{
  reply: string;
  tickets: readonly ChatTicket[];
  dropped: number;
  model: string;
}>;

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const shownTurns = 40;
/** The desktop reads a command's whole output through a 1 MiB buffer. */
const shownBytes = 600_000;
const timeoutMinutes = 5;

const find = <T>(events: readonly ConductorEvent[], type: string) =>
  events.find((e) => e.type === type)?.payload as T | undefined;

export async function conductorChatDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: ConductorChatCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
  clock: () => Date = () => new Date(),
): Promise<unknown> {
  const now = () => clock().toISOString();
  const projectId = string(input.projectId);
  const project = sqliteProjects(db).get(projectId);
  if (!project) throw new CliError("not_found", "Project not registered");
  const root = project.canonicalRoot;
  const log = sqliteConductorLog(db);
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const record = (turnKey: string, type: string, payload: unknown) =>
    log.append(projectId, turnKey, type, payload, now());
  const active = () =>
    log.unsettled().find((turn) => turn.projectId === projectId)?.turnKey ??
    null;

  /** The conversation as a person reads it. */
  function view() {
    const turns = new Map<string, ConductorEvent[]>();
    for (const e of log.recent(projectId, shownTurns + 1))
      turns.set(e.turnKey, [...(turns.get(e.turnKey) ?? []), e]);
    const messages = [...turns].map(([turnKey, events]) => {
      const started = find<Started>(events, "turn.started")!;
      const reply = find<Reply>(events, "turn.reply");
      const failed = find<{ reason: string }>(events, "turn.failed");
      const created = events
        .filter((e) => e.type === "ticket.created")
        .map((e) => e.payload as { index: number; seshId: string });
      return {
        turnKey,
        at: events[0]!.at,
        text: started.text,
        instanceId: started.instanceId,
        model: started.model,
        state: reply ? "answered" : failed ? "failed" : "waiting",
        repliedAt: events.find(
          (e) => e.type === "turn.reply" || e.type === "turn.failed",
        )?.at,
        reply: reply?.reply,
        reason: failed?.reason,
        read: find<Read>(events, "turn.read")?.paths ?? [],
        dropped: reply?.dropped ?? 0,
        tickets: (reply?.tickets ?? []).map((ticket, index) => ({
          index,
          ...ticket,
          seshId: created.find((c) => c.index === index)?.seshId,
        })),
      };
    });
    // Older turns stay in the log; only what fits one reply is sent back.
    const shown = messages.slice(-shownTurns);
    while (
      shown.length > 1 &&
      Buffer.byteLength(JSON.stringify(shown)) > shownBytes
    )
      shown.shift();
    return {
      messages: shown,
      older: shown.length < messages.length,
      active: active(),
    };
  }

  /** A tracked, plain, non-secret text file inside the project, or null. */
  function readTracked(
    path: string,
    tracked: ReadonlySet<string>,
    limit: number,
  ): string | null {
    if (!tracked.has(path) || isSecretPath(path)) return null;
    try {
      const full = join(root, path);
      const stat = lstatSync(full);
      if (!stat.isFile() || stat.size > 200_000) return null;
      // No link anywhere on the way may lead out of the project.
      if (realpathSync(full) !== join(realpathSync(root), path)) return null;
      const text = readFileSync(full, "utf8");
      if (text.includes("\0")) return null;
      return text.length > limit
        ? `${text.slice(0, limit)}\n(cut: the file is longer)`
        : text;
    } catch {
      return null;
    }
  }

  function brief(
    turnKey: string,
    message: string,
    wanted: readonly string[],
    mayRead: boolean,
  ): { prompt: string; opened: string[] } {
    const all = trackedFiles(root).filter((path) => !isSecretPath(path));
    const tracked = new Set(all);
    const files: string[] = [];
    let size = 0;
    for (const path of all) {
      if (files.length === 600 || size + path.length > 20_000) break;
      files.push(path);
      size += path.length + 1;
    }
    const documents: ChatBrief["documents"][number][] = [];
    for (const [pattern, limit] of [
      [/^readme(\.md|\.txt)?$/i, 6000],
      [/^package\.json$/, 2000],
    ] as const) {
      const path = all.find((entry) => pattern.test(entry));
      const text = path ? readTracked(path, tracked, limit) : null;
      if (path && text !== null) documents.push({ path, text });
    }
    const opened = wanted.map((path) => ({
      path,
      text:
        readTracked(path, tracked, 12_000) ??
        "(not available: not a tracked text file that may be read)",
    }));
    const tickets = seshes.list(projectId, "", 100).map((sesh) => {
      const goal = seshes.listGoals(projectId, sesh.id, "", 1)[0];
      const team = log.lastTeamEvent(projectId, sesh.id);
      return {
        title: sesh.title,
        state:
          sesh.status === "canceled"
            ? "canceled"
            : team
              ? `last team event: ${team}`
              : "not started",
        goal: (goal?.intent ?? "no goal recorded").slice(0, 300),
      };
    });
    const history = view()
      .messages.filter((m) => m.turnKey !== turnKey)
      .slice(-12)
      .flatMap((m) => [
        { from: "person" as const, text: m.text.slice(0, 1500) },
        ...(m.reply === undefined
          ? []
          : [
              {
                from: "conductor" as const,
                text:
                  m.reply.slice(0, 1500) +
                  m.tickets
                    .map(
                      (t) =>
                        `\n(suggested ticket: ${t.title}${t.seshId ? ", created" : ""})`,
                    )
                    .join(""),
              },
            ]),
      ]);
    return {
      opened: opened.map((doc) => doc.path),
      prompt: chatPrompt({
        projectName: basename(root),
        files,
        filesOmitted: all.length - files.length,
        documents,
        tickets,
        agents: agentsOf(db, clock)
          .list(projectId)
          .filter((agent) => agent.status === "active")
          .map(({ name, role, model }) => ({ name, role, model })),
        history,
        opened,
        mayRead,
        message,
      }),
    };
  }

  const folder = (turnKey: string, step: number) =>
    join(
      realpathSync(stateDirectory),
      "conductor",
      sha(JSON.stringify([projectId, turnKey, step])).slice(0, 20),
    );
  const intent = (turnKey: string, step: number) => ({
    projectId,
    // The scheduler adapter keys a run on project, workflow and run key only.
    seshId: "conductor",
    planRevision: 1,
    taskId: "chat",
    runKey: `chat-${turnKey}-${step}`,
    workflow: flockTaskWorkflowName,
  });

  const fail = (turnKey: string, reason: string) => {
    record(turnKey, "turn.failed", { reason });
    return view();
  };

  /** Sends one step. An unknown outcome is looked up later, never resent. */
  async function dispatch(
    host: NativeHost,
    turnKey: string,
    step: number,
    chosen: Choice,
    workdir: string,
    prompt: string,
  ): Promise<void> {
    mkdirSync(join(workdir, ".."), { recursive: true, mode: 0o700 });
    mkdirSync(workdir, { mode: 0o700 });
    const added = await host.t3([
      "project",
      "add",
      "--title",
      `flock conductor ${turnKey}-${step}`,
      workdir,
    ]);
    if (added.exitCode !== 0) {
      fail(turnKey, "The agent engine refused the folder; nothing was sent");
      return;
    }
    try {
      const ref = await t3WorkflowScheduler(host.t3, clock).dispatch({
        ...intent(turnKey, step),
        input: {
          project: workdir,
          brief: prompt,
          instanceId: chosen.instanceId,
          model: chosen.model,
          effortOption: effortOption(chosen.driver),
          effort: chosen.effort,
          timeoutMinutes,
        },
      });
      record(turnKey, "turn.dispatched", {
        step,
        externalRunId: ref.externalRunId,
      });
    } catch {
      record(turnKey, "turn.uncertain", { step });
    }
  }

  if (command === "conductor.chat.get") return view();

  if (command === "conductor.chat.send") {
    const key = string(input.idempotencyKey);
    if (!keyPattern.test(key))
      throw new CliError("invalid_input", "Invalid message key");
    const text = string(input.text).trim();
    if (!text || text.length > maxChatMessage)
      throw new CliError(
        "invalid_input",
        `A message is 1 to ${maxChatMessage} characters`,
      );
    const turnKey = sha(JSON.stringify([projectId, key])).slice(0, 24);
    const before = find<Started>(log.turn(projectId, turnKey), "turn.started");
    if (before) {
      if (before.text !== text)
        throw new CliError(
          "invalid_state",
          "That message key was used for another message",
        );
      return view();
    }
    const busy = () => {
      if (active() !== null)
        throw new CliError(
          "invalid_state",
          "The Conductor is still answering your last message",
        );
    };
    busy();
    const host = await hostFactory(stateDirectory);
    const chosen: Choice = {
      instanceId: string(input.instanceId),
      model: string(input.model),
      effort: choice(input.effort, ["low", "medium", "high"] as const),
      driver: await fitProvider(
        host,
        string(input.instanceId),
        string(input.model),
        now(),
      ),
    };
    const { prompt } = brief(turnKey, text, [], true);
    const workdir = folder(turnKey, 1);
    immediateTransaction(db, () => {
      busy();
      record(turnKey, "turn.started", {
        ...chosen,
        text,
        actor,
        environmentId: host.environmentId,
        workdir,
        payloadDigest: sha(prompt),
      });
    });
    await dispatch(host, turnKey, 1, chosen, workdir, prompt);
    return view();
  }

  if (command === "conductor.chat.ticket") {
    const turnKey = string(input.turnKey);
    const index = integer(input.index);
    const events = log.turn(projectId, turnKey);
    const ticket = find<Reply>(events, "turn.reply")?.tickets[index];
    if (!ticket)
      throw new CliError("not_found", "The Conductor suggested no such ticket");
    const made = events.find(
      (e) =>
        e.type === "ticket.created" &&
        (e.payload as { index: number }).index === index,
    );
    if (made) return view();
    const commandKey = `ticket-${turnKey}-${index}`;
    // Replayable: a repeat registers nothing new and adds no second goal.
    const { event } = sqliteCommandJournal(db, clock, randomUUID).execute({
      projectId,
      idempotencyKey: commandKey,
      actor,
      correlationId: commandKey,
      type: "sesh.register",
      title: ticket.title,
    });
    if (!seshes.listGoals(projectId, event.seshId, "", 1).length)
      seshes.addGoal(projectId, event.seshId, {
        intent: ticket.goal,
        examples: ticket.doneWhen,
      });
    record(turnKey, "ticket.created", { index, seshId: event.seshId, actor });
    return view();
  }

  const turnKey = active();
  if (turnKey === null) return view();
  const events = log.turn(projectId, turnKey);
  const started = find<Started>(events, "turn.started")!;
  const read = find<Read>(events, "turn.read");
  const step = read ? 2 : 1;
  const workdir = read ? read.workdir : started.workdir;

  const host = await hostFactory(stateDirectory);
  if (host.environmentId !== started.environmentId)
    return fail(turnKey, "The agent engine changed before an answer arrived");
  const scheduler = t3WorkflowScheduler(host.t3, clock);
  const externalRunId =
    (
      events.find(
        (e) =>
          e.type === "turn.dispatched" &&
          (e.payload as { step: number }).step === step,
      )?.payload as { externalRunId: string } | undefined
    )?.externalRunId ??
    (await scheduler.locate(intent(turnKey, step)))?.externalRunId;
  if (!externalRunId)
    return fail(turnKey, "Your message never reached the model. Send it again");
  const ref = { scheduler: scheduler.identity(), externalRunId };
  const { stage } = await scheduler.describe(ref);

  async function discard(reason: string) {
    if (!isTerminal(stage)) await scheduler.cancel(ref, reason);
    return fail(turnKey!, reason);
  }

  if (command === "conductor.chat.stop") return discard("You stopped it");

  const thread = await agentThread(host, externalRunId, started);
  if (thread.wrong) return discard(`Unexpected ${thread.wrong}`);
  if (thread.snapshot?.approvals.length)
    return discard("The Conductor asked to use a tool, which it may not");
  let written: string[];
  try {
    written = readdirSync(workdir);
  } catch {
    return discard("The Conductor's folder could not be inspected");
  }
  if (written.length) return discard("The Conductor wrote a file");
  if (!isTerminal(stage)) return view();
  if (stage !== "completed")
    return fail(turnKey, `The model's turn ${stage}. Send your message again`);
  const model = thread.snapshot?.model;
  if (!model)
    return fail(turnKey, "The model that answered could not be confirmed");
  const said =
    typeof thread.step?.result === "string"
      ? thread.step.result
      : thread.step?.said;
  if (typeof said !== "string") return fail(turnKey, "No answer came back");
  const parsed = parseChatReply(said);

  if (parsed.read.length && step === 1) {
    const next = brief(turnKey, started.text, parsed.read, false);
    const nextDir = folder(turnKey, 2);
    // Recorded first: two readers of this status cannot send the step twice.
    record(turnKey, "turn.read", {
      paths: next.opened,
      workdir: nextDir,
      payloadDigest: sha(next.prompt),
    });
    await dispatch(host, turnKey, 2, started, nextDir, next.prompt);
    return view();
  }
  record(turnKey, "turn.reply", {
    reply: parsed.reply || "(The Conductor sent no words.)",
    tickets: parsed.tickets,
    dropped: parsed.dropped,
    model,
  });
  return view();
}
