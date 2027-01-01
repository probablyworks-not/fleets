/**
 * ADR-024 — the person talks to the Conductor.
 *
 * One message is one supervised, read-only provider turn in an empty folder,
 * through the same scheduler adapter and provider gates as a task run. The
 * Conductor uses no tool: it is told about the project, may ask once for
 * tracked files, and its suggestions change nothing until the person creates a
 * ticket from one.
 *
 * For a ticket it may also propose who does the work and how it is checked
 * (CON-04). That is one more turn of the same kind; only the person's approval
 * of what they read records and starts anything.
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
import { evidenceDigest, seshService } from "@flock/domain";
import { anchorAt, trackedFiles } from "@flock/integrations";
import {
  chatPrompt,
  conductorSituation,
  effortOption,
  explorePrompt,
  parseExploreReply,
  parseRunIntake,
  decisionsIn,
  runIntakePrompt,
  sessionAskPrompt,
  resolveFindings,
  storageFor,
  flockTaskWorkflowName,
  isSecretPath,
  isTerminal,
  maxChatMessage,
  prose,
  parseChatReply,
  parseTeamReply,
  t3WorkflowScheduler,
  teamPrompt,
  type ChatDecision,
  type ChatElsewhere,
  type SessionFocus,
} from "@flock/runtime";
import type {
  ChatBrief,
  CheckedFinding,
  ChatSituation,
  ChatTicket,
  ProviderDriver,
  TeamPlan,
} from "@flock/runtime";
import {
  immediateTransaction,
  sqliteCommandJournal,
  sqliteAcceptance,
  sqliteConductorLog,
  sqliteProjects,
  sqliteSeshes,
  sqliteSituation,
  sqliteTeam,
} from "@flock/store";
import type { ConductorEvent } from "@flock/store";
import { agentsOf } from "./agents.ts";
import { agentKnowledge, conductorKnowledge } from "./context.ts";
import { projectMemory } from "./memory.ts";
import {
  liveGrant,
  repairsPerTask,
  runMinutes,
  startTeam,
  teamRun,
  teamStep,
} from "./conductor-team.ts";
import type { TeamContext } from "./conductor-team.ts";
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
  "conductor.explore",
  "conductor.intake",
  "conductor.ask",
  "conductor.team.propose",
  "conductor.team.start",
  "conductor.team.advance",
  "conductor.team.stop",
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
    /** Set on a turn that plans the team for one ticket. */
    seshId?: string;
    /** Set on a turn that answers in its own shape rather than the chat's. */
    kind?: "explore" | "intake" | "ask";
  }>;
type Proposal = Readonly<{
  seshId: string;
  planRevision: number;
  goalId: string;
  goalRevision: number;
  plan: TeamPlan | null;
  problem: string | null;
  digest: string;
}>;
type Teamed = Readonly<{ seshId: string; grantId: string }>;
type Read = Readonly<{ paths: readonly string[]; workdir: string }>;
/**
 * What an exploration pass found, recorded **before** anything is stored.
 *
 * This is what makes settling the turn twice safe. Two readers of the same
 * status, or a crash between storing and replying, must not write the map
 * twice: a second pass sees this event and stores nothing. A half-written map
 * is a smaller harm than a doubled one, and both are visible in the record.
 */
type Explored = Readonly<{
  findings: number;
  observed: number;
  inferred: number;
  dropped: number;
}>;
type Reply = Readonly<{
  reply: string;
  tickets: readonly ChatTicket[];
  dropped: number;
  model: string;
  team?: Proposal;
}>;

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const shownTurns = 40;
/** The desktop reads a command's whole output through a 1 MiB buffer. */
const shownBytes = 600_000;
const timeoutMinutes = 5;

const find = <T>(events: readonly ConductorEvent[], type: string) =>
  events.find((e) => e.type === type)?.payload as T | undefined;

/**
 * What the Conductor says about its own exploration, in plain words.
 *
 * Built from counts the code produced, never from the model's account of
 * itself — a model is not a witness to what was stored. The split is stated
 * out loud so the person can see which half of the map is checkable and which
 * is the Conductor's reading of it, and a storage failure is reported rather
 * than rounded off.
 */
function exploreNote(
  counts: Explored,
  kept: { stored: number; observed: number; failed: number } | null,
): string {
  if (counts.findings === 0)
    return "I found nothing worth writing down about this project, so I have stored nothing.";
  const lines = [
    kept === null
      ? `I had already written this pass down: ${counts.observed} checked, ${counts.inferred} unverified. Nothing was stored twice.`
      : `I wrote ${kept.stored} of ${counts.findings} down: ${kept.observed} as checked facts, ${kept.stored - kept.observed} as unverified notes.`,
    counts.observed > 0
      ? "A checked fact points at a place I found in this repository, and will be flagged for rechecking by itself once that code moves."
      : "Nothing here is a checked fact: none of the places I named could be confirmed.",
    counts.inferred > 0
      ? "An unverified note is my reading of the project. Agents will be given it, labelled as unproven; it is never promoted by being used."
      : "",
    kept && kept.failed > 0
      ? `${kept.failed} could not be stored at all, so they are not in memory.`
      : "",
    counts.dropped > 0
      ? `${counts.dropped} more did not have the shape a finding needs and were discarded.`
      : "",
  ];
  return lines.filter(Boolean).join(" ");
}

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
        ...(started.seshId ? { seshId: started.seshId } : {}),
        ...(reply?.team
          ? {
              team: {
                digest: reply.team.digest,
                problem: reply.team.problem,
                plan: reply.team.plan,
                runMinutes,
                repairs: repairsPerTask,
                grantId: find<Teamed>(events, "team.started")?.grantId,
              },
            }
          : {}),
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

  /** What the person asked for on a ticket, with the goal it came from. */
  function ticketOf(seshId: string) {
    const sesh = seshes.get(projectId, seshId);
    if (sesh.status !== "draft")
      throw new CliError("invalid_state", "That ticket is canceled");
    const goal = seshes.listGoals(projectId, seshId, "", 1)[0];
    if (!goal)
      throw new CliError("invalid_state", "That ticket has no goal yet");
    return { sesh, goal };
  }

  const memoryObjects = join(stateDirectory, "memory-objects");

  /**
   * CON-11 — what the Conductor can see, through the one door and nothing
   * else.
   *
   * Two sources, both already built and until now wired to a CLI the app
   * never called. The snapshot is assembled fresh per turn, because a
   * Conductor reasoning from a stale picture of who holds which path is
   * worse than one that knows it is guessing.
   *
   * Every failure here is swallowed into an `unknown` line rather than
   * thrown. A chat turn that cannot reach memory must still answer the
   * person, saying what it could not see; failing the whole message because
   * a snapshot could not be taken would make the Conductor less available
   * than the chat it replaces.
   */
  function seeing(
    turnKey: string,
    message: string,
  ): { knowledge: string; situation: ChatSituation } {
    const unknown: string[] = [];
    let knowledge = "";
    let checks: ChatSituation["checks"] = [];
    let work: ChatSituation["work"] = [];
    let blockers: ChatSituation["blockers"] = [];
    try {
      const view = conductorSituation(
        sqliteSituation(db),
        randomUUID,
        clock,
        conductorKnowledge(db, memoryObjects),
      ).assemble(actor, projectId);
      checks = view.checks.map((c) => ({
        eventKey: c.eventKey,
        status: c.status,
        observedAt: c.observedAt,
      }));
      work = view.work.map((w) => ({
        seshId: w.seshId,
        taskId: w.taskId,
        owner: w.owner,
        writePaths: w.writePaths,
        expiresAt: w.expiresAt,
      }));
      blockers = view.blockers.map((b) => ({
        kind: b.kind,
        reference: b.reference,
        summary: b.summary,
        since: b.since,
        seshId: b.seshId,
      }));
      // The omissions the snapshot already records, shown to the Conductor
      // rather than only stored. This is the difference between a Conductor
      // that says "I don't know whether the checks pass" and one that says
      // something which sounds like knowing.
      for (const omission of view.omissions) unknown.push(omission.detail);
      record(turnKey, "turn.situation", {
        contextId: view.context.contextId,
        digest: view.context.digest,
        checkCount: view.context.checkCount,
        workCount: view.context.workCount,
        blockerCount: view.context.blockerCount,
      });
    } catch (error) {
      unknown.push(
        `The project's situation could not be assembled for this turn (${
          error instanceof Error ? error.message : "unknown error"
        }), so nothing here is known about checks, work in flight or blockers`,
      );
    }
    try {
      const composed = agentKnowledge(db, memoryObjects, actor).composeForChat(
        projectId,
        turnKey,
        message,
      );
      knowledge = composed.section;
      record(turnKey, "turn.knowledge", {
        items: composed.summary.map((item) => ({
          memoryId: item.memoryId,
          revision: item.revision,
          kind: item.kind,
        })),
        omissions: composed.omissions.length,
      });
    } catch (error) {
      unknown.push(
        `Approved project knowledge could not be read for this turn (${
          error instanceof Error ? error.message : "unknown error"
        })`,
      );
    }
    return {
      knowledge,
      situation: Object.freeze({
        checks,
        work,
        blockers,
        unknown: Object.freeze(unknown),
      }),
    };
  }

  /** What the Conductor has already been told and has already said. */
  function historyFor(turnKey: string) {
    return view()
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
  }

  /**
   * One Session, projected out of the records for an answer about it.
   *
   * Every source is read inside its own `try`, and a source that cannot be
   * read becomes a line in `unknown` rather than an absence. A missing section
   * reads as "there is none"; this keeps "there is none" and "I could not
   * look" apart, which is the whole of CON-19's honesty requirement.
   */
  async function focusOn(
    seshId: string,
    situation: ChatSituation,
  ): Promise<SessionFocus> {
    const unknown: string[] = [];
    const sesh = seshes.get(projectId, seshId);
    const goal = seshes.listGoals(projectId, seshId, "", 1)[0];
    if (!goal) unknown.push("This Session has no goal recorded.");

    let planRevision: number | null = null;
    try {
      planRevision = sqliteAcceptance(db).latestPlan(seshId)?.revision ?? null;
    } catch {
      unknown.push("The accepted plan could not be read.");
    }

    let run: SessionFocus["run"] = null;
    let tasks: SessionFocus["tasks"] = [];
    try {
      const grantId = liveGrant(context, seshId);
      if (grantId) {
        const live = await teamRun(context, seshId, grantId);
        run = {
          state: live.state,
          reason: live.reason,
          detail: live.detail,
          branch: live.branch ?? null,
          startedAt: null,
        };
        tasks = live.tasks.map((task) => ({
          taskId: task.taskId,
          role: task.role,
          agent: task.agent,
          state: task.state,
        }));
      }
    } catch (error) {
      unknown.push(
        `The team run could not be read: ${
          error instanceof Error ? error.message : "unknown error"
        }.`,
      );
    }

    let messages: SessionFocus["messages"] = [];
    try {
      messages = sqliteTeam(db)
        .messages(projectId, seshId, 0, 100)
        .map((message) => ({
          from: `${message.senderKind} ${message.senderId}`,
          to: `${message.recipientKind} ${message.recipientId}`,
          at: message.createdAt,
          text: message.body,
        }));
    } catch {
      unknown.push(
        "The messages between this Session's agents could not be read.",
      );
    }

    return Object.freeze({
      seshId,
      title: sesh?.title ?? "(this Session is not registered)",
      goal: goal?.intent ?? "",
      doneWhen: goal?.examples ?? [],
      status: sesh?.status ?? "unknown",
      planRevision,
      run,
      tasks,
      messages,
      // Both projected from the project-wide snapshot the brief already
      // assembled, narrowed to this Session. One snapshot, two readings.
      holds: situation.work
        .filter((entry) => entry.seshId === seshId)
        .map(({ taskId, owner, writePaths, expiresAt }) => ({
          taskId,
          owner,
          writePaths,
          expiresAt,
        })),
      blockers: situation.blockers
        .filter((entry) => entry.seshId === seshId)
        .map(({ kind, reference, summary, since }) => ({
          kind,
          reference,
          summary,
          since,
        })),
      unknown: Object.freeze([...unknown, ...situation.unknown]),
    });
  }

  /**
   * CON-14 — the cross-project index, as the Conductor is shown it.
   *
   * Read through the memory door, which refuses any consumer but the
   * Conductor, and never fatal: a project whose index cannot be read is a
   * project with nothing to offer, not a chat that stops working.
   */
  function elsewhereFor(): ChatElsewhere[] {
    try {
      const named = new Map(
        sqliteProjects(db)
          .list()
          .map((entry) => [entry.id, entry] as const),
      );
      return projectMemory(db, memoryObjects, actor, projectId, null)
        .index("conductor", "", 100)
        .map((item) => ({
          projectId: item.projectId,
          projectName: basename(
            named.get(item.projectId)?.canonicalRoot ?? item.projectId,
          ),
          memoryId: item.memoryId,
          kind: item.kind,
          title: item.title,
          summary: item.summary,
        }));
    } catch {
      return [];
    }
  }

  async function brief(
    turnKey: string,
    message: string,
    wanted: readonly string[],
    mayRead: boolean,
    seshId?: string,
    kind?: "explore" | "intake" | "ask",
  ): Promise<{ prompt: string; opened: string[] }> {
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
    const about = {
      projectName: basename(root),
      files,
      filesOmitted: all.length - files.length,
      documents,
      opened,
      mayRead,
      ...seeing(turnKey, message),
    };
    if (kind === "explore") {
      return {
        opened: opened.map((doc) => doc.path),
        prompt: explorePrompt(about),
      };
    }
    if (kind === "intake") {
      // CON-10: the run's own first turn. It reaches the same provider through
      // the same supervised, read-only path as a chat message, so a run's
      // thinking is recorded in the conversation the person already reads.
      return {
        opened: opened.map((doc) => doc.path),
        prompt: runIntakePrompt({
          ...about,
          ask: message,
          history: historyFor(turnKey),
        }),
      };
    }
    if (kind === "ask" && seshId) {
      // CON-19: the second surface. The same conversation, the same records,
      // one Session in front of it.
      return {
        opened: opened.map((doc) => doc.path),
        prompt: sessionAskPrompt({
          ...about,
          focus: await focusOn(seshId, about.situation),
          question: message,
          history: historyFor(turnKey),
        }),
      };
    }
    if (seshId) {
      const { sesh, goal } = ticketOf(seshId);
      return {
        opened: opened.map((doc) => doc.path),
        prompt: teamPrompt({
          ...about,
          ticket: {
            title: sesh.title,
            goal: goal.intent,
            doneWhen: goal.examples ?? [],
          },
        }),
      };
    }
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
    const history = historyFor(turnKey);
    return {
      opened: opened.map((doc) => doc.path),
      prompt: chatPrompt({
        ...about,
        // CON-14: assembled here and nowhere else. Every other brief in this
        // file is built from `about` alone, so none of them can carry it.
        elsewhere: elsewhereFor(),
        tickets,
        agents: agentsOf(db, clock)
          .list(projectId)
          .filter((agent) => agent.status === "active")
          .map(({ name, role, model }) => ({ name, role, model })),
        history,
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
    return withRuns();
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
      record(turnKey, "turn.failed", {
        reason: "The agent engine refused the folder; nothing was sent",
      });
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

  /**
   * CON-13 — what an exploration pass leaves behind.
   *
   * The split is applied here, where it can be enforced, not asked for in the
   * prompt: a finding whose every claimed place resolved becomes an approved
   * `observed_fact`, and everything else stays a candidate `inference`. The
   * anchors stored are the ones **code** resolved, with digests code
   * computed, so freshness later compares like with like and a model cannot
   * assert that something is current.
   *
   * Unresolved places are kept in the body rather than dropped. A place the
   * Conductor expected and did not find is information — it is why the
   * finding is unverified — and deleting it would hide the reason.
   */
  function remember(
    turnKey: string,
    checked: readonly CheckedFinding[],
  ): { stored: number; observed: number; failed: number } {
    const memory = projectMemory(db, memoryObjects, actor, projectId, null);
    let observed = 0;
    let stored = 0;
    let failed = 0;
    for (const [index, item] of checked.entries()) {
      const { kind, approve } = storageFor(item);
      const { finding, anchors, unresolved } = item;
      const body = [
        finding.body,
        unresolved.length
          ? `Not found when this was written, so this finding is unverified: ${unresolved
              .map((a) => (a.symbol ? `${a.path}#${a.symbol}` : a.path))
              .join(", ")}`
          : "",
        finding.openQuestions.length
          ? `Open questions: ${finding.openQuestions.join("; ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      try {
        const record_ = memory.propose(kind, {
          content: {
            title: finding.title,
            summary: finding.summary,
            body,
            details: {
              atlas: {
                version: 1,
                type: finding.kind,
                trigger: null,
                anchors,
                steps: [],
                invariants: [],
                checks: [],
                failedLeads: [],
                openQuestions: finding.openQuestions,
              },
            },
          },
          subject: `explore-${turnKey}-${index}`,
          author: "conductor",
          proposedBy: actor,
          effectiveFrom: null,
          expiresAt: null,
          applicability: [],
          tags: ["exploration"],
          // Neither is "verified". Code checked where the finding points,
          // not whether what it says is true, and no check has proved the
          // claim. An anchored finding is something stated about a place
          // that exists; an unanchored one is something merely stated.
          confidence: approve ? "reported" : "unverified",
          sources: [
            {
              kind: "event",
              reference: `conductor-explore:${turnKey}`,
              revision: null,
              digest: null,
            },
          ],
        });
        stored += 1;
        if (approve) {
          memory.decide(
            record_.entry.memoryId,
            record_.revision.revision,
            record_.revision.digest,
          );
          observed += 1;
        }
      } catch {
        // One unstorable finding must not lose the rest, and must not be
        // counted as stored.
        failed += 1;
      }
    }
    return { stored, observed, failed };
  }

  /**
   * CON-15 — a standing decision the person stated becomes memory.
   *
   * Approved, at project scope, as `user_decision`: that is the top of the
   * authority ladder, and it belongs there because the person said it. What
   * keeps that safe is not this function but `decisionsIn`, which has already
   * dropped anything whose quote is not in the person's own message. Confidence
   * is "reported", never "verified": what is checked is that they said it, not
   * that it is a good idea.
   *
   * The reply says what was stored, so a wrong capture is visible in the same
   * breath and correctable in one sentence.
   */
  function rememberDecisions(
    turnKey: string,
    decisions: readonly ChatDecision[],
  ): { stored: number; failed: number } {
    const memory = projectMemory(db, memoryObjects, actor, projectId, null);
    let stored = 0;
    let failed = 0;
    for (const [index, decision] of decisions.entries()) {
      try {
        const record_ = memory.propose("user_decision", {
          content: {
            title: decision.title,
            summary: decision.summary,
            // The quote is the record. A paraphrase of a standing decision is
            // how a standing decision drifts.
            body: `The person said, in the Conductor conversation:\n\n"${decision.quote}"`,
            details: { quote: decision.quote, turnKey },
          },
          subject: `decision-${turnKey}-${index}`,
          author: actor,
          proposedBy: actor,
          effectiveFrom: null,
          expiresAt: null,
          applicability: [],
          tags: ["chat"],
          confidence: "reported",
          sources: [
            {
              kind: "user_statement",
              reference: `conductor-chat:${turnKey}`,
              revision: null,
              digest: null,
            },
          ],
        });
        memory.decide(
          record_.entry.memoryId,
          record_.revision.revision,
          record_.revision.digest,
        );
        stored += 1;
      } catch {
        // One unstorable decision must not lose the rest, and must not be
        // counted as stored.
        failed += 1;
      }
    }
    return { stored, failed };
  }

  /** What code did with the decisions, said by code (CON-15). */
  const decisionNote = (
    kept: readonly ChatDecision[],
    dropped: number,
    result: { stored: number; failed: number },
  ): string => {
    const lines: string[] = [];
    if (result.stored)
      lines.push(
        `I have recorded ${
          result.stored === 1
            ? "this as a standing decision"
            : `these ${result.stored} as standing decisions`
        } for this project: ${kept
          .slice(0, result.stored)
          .map((decision) => `"${decision.title}"`)
          .join(", ")}. Tell me if I have taken that wrongly.`,
      );
    if (result.failed)
      lines.push(
        `${result.failed} could not be stored and ${result.failed === 1 ? "is" : "are"} not remembered.`,
      );
    if (dropped)
      lines.push(
        `I also read ${dropped} as a decision but could not find ${
          dropped === 1 ? "it" : "them"
        } in your own words, so nothing was stored for ${dropped === 1 ? "it" : "them"}.`,
      );
    return lines.join(" ");
  };

  const context: TeamContext = {
    db,
    stateDirectory,
    actor,
    projectId,
    root,
    hostFactory,
    clock,
  };

  /** The view with what each started team has done since. */
  async function withRuns(waiting: Record<string, number> = {}) {
    const seen = view();
    const messages = await Promise.all(
      seen.messages.map(async (message) => {
        const team = "team" in message ? message.team : undefined;
        if (!team?.grantId || !message.seshId) return message;
        const run = await teamRun(context, message.seshId, team.grantId);
        return {
          ...message,
          team: { ...team, run, waiting: waiting[team.grantId] ?? 0 },
        };
      }),
    );
    return { ...seen, messages };
  }

  if (command === "conductor.chat.get") return withRuns();

  if (
    command === "conductor.team.start" ||
    command === "conductor.team.advance" ||
    command === "conductor.team.stop"
  ) {
    const turnKey = string(input.turnKey);
    const events = log.turn(projectId, turnKey);
    const reply = find<Reply>(events, "turn.reply");
    const proposal = reply?.team;
    if (!proposal?.plan)
      throw new CliError("not_found", "The Conductor proposed no team there");
    let grantId = find<Teamed>(events, "team.started")?.grantId;
    if (command === "conductor.team.start") {
      if (string(input.digest) !== proposal.digest)
        throw new CliError(
          "stale_revision",
          "That is not the proposal you were shown",
        );
      if (!grantId) {
        const started = find<Started>(events, "turn.started")!;
        ({ grantId } = await startTeam(context, {
          turnKey,
          seshId: proposal.seshId,
          planRevision: proposal.planRevision,
          goalId: proposal.goalId,
          goalRevision: proposal.goalRevision,
          instanceId: started.instanceId,
          model: started.model,
          effort: started.effort,
          plan: proposal.plan,
        }));
        record(turnKey, "team.started", {
          seshId: proposal.seshId,
          grantId,
          actor,
        });
      }
      return withRuns();
    }
    if (!grantId)
      throw new CliError("invalid_state", "That team has not been started");
    const result = await teamStep(
      context,
      command === "conductor.team.stop" ? "team.stop" : "team.advance",
      { seshId: proposal.seshId, grantId },
    );
    return withRuns({ [grantId]: result.approvals?.length ?? 0 });
  }

  if (
    command === "conductor.chat.send" ||
    command === "conductor.team.propose" ||
    command === "conductor.explore" ||
    command === "conductor.intake" ||
    command === "conductor.ask"
  ) {
    const exploring = command === "conductor.explore";
    const intaking = command === "conductor.intake";
    // CON-19: a question asked inside a Session. It carries a `seshId` like a
    // team proposal does, and means the opposite: read that Session and
    // answer, rather than plan work for it.
    const asking = command === "conductor.ask";
    const seshId =
      command === "conductor.team.propose" || asking
        ? string(input.seshId)
        : undefined;
    const key = string(input.idempotencyKey);
    if (!keyPattern.test(key))
      throw new CliError("invalid_input", "Invalid message key");
    const text =
      intaking || asking
        ? string(input.text).trim()
        : exploring
          ? "Look at this project and tell me what is here"
          : seshId
            ? `Plan the team for "${ticketOf(seshId).sesh.title}"`
            : string(input.text).trim();
    if (!text || text.length > maxChatMessage)
      throw new CliError(
        "invalid_input",
        `A message is 1 to ${maxChatMessage} characters`,
      );
    const turnKey = sha(JSON.stringify([projectId, key])).slice(0, 24);
    const before = find<Started>(log.turn(projectId, turnKey), "turn.started");
    if (before) {
      if (before.text !== text || before.seshId !== seshId)
        throw new CliError(
          "invalid_state",
          "That message key was used for another message",
        );
      return withRuns();
    }
    // Only a proposal is refused here. A second plan for a ticket already
    // running would be a second authority over the same work; a *question*
    // about one is the whole of CON-19, and a Session with agents in it is
    // exactly when somebody wants to ask.
    if (!asking && seshId && liveGrant(context, seshId))
      throw new CliError(
        "invalid_state",
        "This ticket already has a team run; stop it first",
      );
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
    const { prompt } = await brief(
      turnKey,
      text,
      [],
      !exploring && !intaking,
      seshId,
      exploring ? "explore" : intaking ? "intake" : asking ? "ask" : undefined,
    );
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
        ...(seshId ? { seshId } : {}),
        ...(exploring ? { kind: "explore" as const } : {}),
        ...(intaking ? { kind: "intake" as const } : {}),
        ...(asking ? { kind: "ask" as const } : {}),
      });
    });
    await dispatch(host, turnKey, 1, chosen, workdir, prompt);
    return withRuns();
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
    if (made) return withRuns();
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
    return withRuns();
  }

  const turnKey = active();
  if (turnKey === null) return withRuns();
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
  if (!isTerminal(stage)) return withRuns();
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
  if (started.kind === "intake") {
    // CON-10: the run machine reads `turn.sized` off this record. Parsed and
    // stored here, where the raw reply is, rather than handed back as text
    // for somebody else to parse a second time.
    const intake = parseRunIntake(said);
    record(turnKey, "turn.sized", {
      sizing: intake.sizing,
      roles: intake.roles,
      tickets: intake.tickets,
      dropped: intake.dropped,
    });
    record(turnKey, "turn.reply", {
      reply: intake.reply || "(The Conductor sent no words.)",
      tickets: intake.tickets,
      dropped: intake.dropped,
      model,
    });
    return withRuns();
  }
  if (started.kind === "ask") {
    // CON-19: an answer, and only an answer. A turn asked inside a Session
    // carries a `seshId` like a team proposal does, so the parse below would
    // otherwise read the reply as a plan; this is the branch that keeps asking
    // read-only. Nothing is created, nothing is staffed, nothing is approved.
    record(turnKey, "turn.reply", {
      reply: prose(said).slice(0, 12_000) || "(The Conductor sent no words.)",
      tickets: [],
      dropped: 0,
      model,
    });
    return withRuns();
  }
  const explored =
    started.kind === "explore" ? parseExploreReply(said) : undefined;
  const planned =
    !explored && started.seshId ? parseTeamReply(said) : undefined;
  const parsed = explored
    ? {
        reply: explored.reply,
        tickets: [],
        read: [] as readonly string[],
        dropped: explored.dropped,
        decisions: [] as readonly ChatDecision[],
      }
    : planned
      ? {
          reply: planned.reply,
          tickets: [],
          read: planned.read,
          dropped: 0,
          // A team proposal states no decision for the person: the turn was
          // the Conductor's own, started from a button, not a message they
          // wrote, so there is nothing of theirs to quote.
          decisions: [] as readonly ChatDecision[],
        }
      : parseChatReply(said);

  if (explored) {
    // Code decides where a finding lives, and only inside the tracked,
    // readable files the brief itself listed. A path the model names that is
    // untracked or withheld resolves to nothing, so naming `.env` buys an
    // unverified note, never a read.
    const readable = new Set(
      trackedFiles(root).filter((path) => !isSecretPath(path)),
    );
    const checked = resolveFindings(explored.findings, (path, symbol) =>
      readable.has(path) ? anchorAt(root, path, symbol) : null,
    );
    const before = find<Explored>(events, "turn.explored");
    const counts =
      before ??
      ({
        findings: checked.length,
        observed: checked.filter((item) => item.evidence === "observed").length,
        inferred: checked.filter((item) => item.evidence === "inferred").length,
        dropped: explored.dropped,
      } satisfies Explored);
    if (!before) record(turnKey, "turn.explored", counts);
    const kept = before ? null : remember(turnKey, checked);
    record(turnKey, "turn.reply", {
      reply: [
        parsed.reply || "(The Conductor sent no words.)",
        // Said by code from what code did, not by the model about itself.
        exploreNote(counts, kept),
      ].join("\n\n"),
      tickets: [],
      dropped: explored.dropped,
      model,
    });
    return withRuns();
  }

  if (parsed.read.length && step === 1) {
    const next = await brief(
      turnKey,
      started.text,
      parsed.read,
      false,
      started.seshId,
    );
    const nextDir = folder(turnKey, 2);
    // Recorded first: two readers of this status cannot send the step twice.
    record(turnKey, "turn.read", {
      paths: next.opened,
      workdir: nextDir,
      payloadDigest: sha(next.prompt),
    });
    await dispatch(host, turnKey, 2, started, nextDir, next.prompt);
    return withRuns();
  }
  let team: Proposal | undefined;
  if (planned && started.seshId) {
    const { goal } = ticketOf(started.seshId);
    const proposed = {
      seshId: started.seshId,
      planRevision:
        sqliteAcceptance(db).latestPlan(started.seshId)?.revision ?? 0,
      goalId: goal.goalId,
      goalRevision: goal.revision,
      plan: planned.plan,
      problem: planned.problem,
    };
    team = {
      ...proposed,
      digest: evidenceDigest({
        ...proposed,
        instanceId: started.instanceId,
        model: started.model,
        effort: started.effort,
        runMinutes,
        repairsPerTask,
      }),
    };
  }
  // CON-15: only what the person actually said, and only once — the receipt
  // is the `turn.reply` itself, which a settled turn already has, so a second
  // reader of this status cannot store the same decision twice.
  const decided = planned
    ? { kept: [] as readonly ChatDecision[], dropped: 0 }
    : decisionsIn(parsed.decisions ?? [], started.text);
  const remembered = decided.kept.length
    ? rememberDecisions(turnKey, decided.kept)
    : { stored: 0, failed: 0 };
  const note = decisionNote(decided.kept, decided.dropped, remembered);
  record(turnKey, "turn.reply", {
    reply: [parsed.reply || "(The Conductor sent no words.)", note]
      .filter(Boolean)
      .join("\n\n"),
    tickets: parsed.tickets,
    dropped: parsed.dropped,
    model,
    ...(team ? { team } : {}),
    ...(remembered.stored ? { decisions: remembered.stored } : {}),
  });
  return withRuns();
}
