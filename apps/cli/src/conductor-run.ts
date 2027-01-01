/**
 * CON-10 — one run, one approval.
 *
 * The screenshots this work started from showed four buttons between a person
 * and their own request: _Create ticket_, _Plan the team_, _Approve and
 * start_, _Continue_. Each stage waited for a click, so the person was the
 * scheduler of their own system. This module is the replacement: one command
 * starts the work, the Conductor carries it to the point where consent is
 * actually needed, asks once, and then runs it.
 *
 * The stages, and who decides each:
 *
 *  - `sizing` — one Conductor turn judges size, risk and kind, and reads back
 *    the roles the person named. Code turns that into an envelope (CON-09);
 *    the Conductor names no numbers.
 *  - `specifying` — when the size calls for a specification, the product
 *    manager writes one as an ordinary ticket, fenced to the PRD path, proved
 *    by a frozen check. Not a special case: "the PM wrote a PRD" becomes a
 *    check receipt like every other claim of completion.
 *  - `deriving` — `parsePrd` decides whether that document is a specification,
 *    and `ticketsFromPrd` copies the tickets out of its numbered checks. One
 *    bounded repair if it is refused. For small work there is no document and
 *    the intake turn's own tickets are used.
 *  - `staffing` — one turn per ticket proposes its team and its check.
 *  - `awaiting_approval` — **stop**. One summary, one digest over all of it.
 *  - `running` — the host driver (CON-16) advances every approved ticket.
 *
 * Two things are deliberately not gated on the single approval, and both are
 * bounded by something other than trust. Starting a run dispatches the intake
 * turn, which is read-only in an empty folder. Scoping writes, but only inside
 * `docs/prd` on its own worktree branch, because CON-06 fences the product
 * manager there and nothing merges. Asking for work is consent to be scoped;
 * the single approval is consent to *build*, which is where the person's
 * judgement actually bears on the outcome.
 *
 * Nothing here advances a run on its own clock. `conductor.run.status` is the
 * step, and the host calls it on the same heartbeat that drives team runs, so
 * a run progresses with no window open and resumes after a restart.
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { seshService } from "@flock/domain";
import {
  envelopeFor,
  honourRoles,
  narrate,
  progressLine,
  parsePrd,
  parseSizeProposal,
  roleCatalogue,
  prdPath,
  templateCatalogue,
  renderSummary,
  runDigest,
  scopingPlan,
  ticketsFromPrd,
  type Envelope,
  type RoleId,
  type RunEventType,
  type RunSummary,
  type SummaryTicket,
  type TeamPlan,
} from "@flock/runtime";
import {
  sqliteAcceptance,
  sqliteCommandJournal,
  sqliteConductorLog,
  sqliteConductorRuns,
  sqliteProjects,
  sqliteSeshes,
  type ConductorRun,
} from "@flock/store";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "./conductor-chat.ts";
import {
  liveGrant,
  startTeam,
  teamRun,
  type TeamContext,
} from "./conductor-team.ts";
import { CliError, string } from "./inputs.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHostFactory } from "./native-host.ts";

export const conductorRunCommands = [
  "conductor.run.start",
  "conductor.run.status",
  "conductor.run.approve",
  "conductor.run.stop",
  "conductor.run.list",
] as const;
export type ConductorRunCommand = (typeof conductorRunCommands)[number];

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** A ticket as the run records it, before and after it is staffed. */
type RunTicket = Readonly<{
  ordinal: number;
  title: string;
  goal: string;
  doneWhen: readonly string[];
  roles: readonly RoleId[];
  seshId: string | null;
  /** The turn that proposed its team, once one has run. */
  turnKey: string | null;
  plan: TeamPlan | null;
}>;

export async function conductorRunDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  actor: string,
  command: ConductorRunCommand,
  input: Record<string, unknown>,
  hostFactory: NativeHostFactory = nativeHost,
  clock: () => Date = () => new Date(),
): Promise<unknown> {
  const now = () => clock().toISOString();
  const projectId = string(input.projectId);
  const project = sqliteProjects(db).get(projectId);
  if (!project) throw new CliError("not_found", "Project not registered");
  const runs = sqliteConductorRuns(db);
  const log = sqliteConductorLog(db);
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const context: TeamContext = {
    db,
    stateDirectory,
    actor,
    projectId,
    root: project.canonicalRoot,
    hostFactory,
    clock,
  };
  const chat = (cmd: ConductorChatCommand, body: Record<string, unknown>) =>
    conductorChatDispatch(
      db,
      stateDirectory,
      actor,
      cmd,
      { projectId, ...body },
      hostFactory,
      clock,
    );
  /**
   * Records something the run did.
   *
   * `type` is `RunEventType`, not a string: CON-17 narrates these, and a new
   * event the narration has no line for should fail to compile rather than
   * pass silently through a run a person is reading.
   */
  const note = (runKey: string, type: RunEventType, payload: unknown) =>
    runs.append(projectId, runKey, type, payload, now());

  /** The chat turn key a run's intake was dispatched under. */
  const intakeKey = (key: string) =>
    sha(JSON.stringify([projectId, `run-${key}`])).slice(0, 24);

  /**
   * The provider the run was started with.
   *
   * Later stages read this back out of the record instead of taking it from
   * the caller, because after the first command the caller is usually the host
   * driver, which has no window and made no choice. The person's choice when
   * they asked is the run's choice for the whole run, and it survives a
   * restart for the same reason everything else here does.
   */
  function choiceOf(runKey: string): {
    instanceId: string;
    model: string;
    effort: string;
  } {
    const started = runs
      .events(projectId, runKey)
      .find((event) => event.type === "run.started")?.payload as
      | { instanceId?: string; model?: string; effort?: string }
      | undefined;
    return {
      instanceId: started?.instanceId ?? "",
      model: started?.model ?? "",
      effort: started?.effort ?? "",
    };
  }

  /**
   * The grant a stage started, as the run recorded it.
   *
   * `liveGrant` cannot be used to read a finished run back: a grant stops
   * being live the moment its run completes, which is exactly the moment this
   * code needs to look at it. The run's own record of the grant outlives the
   * grant's liveness, so a stage can tell "never started" from "finished".
   */
  function grantFor(
    runKey: string,
    type: RunEventType,
    ordinal?: number,
  ): string {
    let found = "";
    for (const event of runs.events(projectId, runKey)) {
      if (event.type !== type) continue;
      const payload = event.payload as { grantId?: string; ordinal?: number };
      if (ordinal !== undefined && payload.ordinal !== ordinal) continue;
      if (typeof payload.grantId === "string") found = payload.grantId;
    }
    return found;
  }

  /** Tickets as the events recorded them, latest statement winning. */
  function ticketsOf(runKey: string): RunTicket[] {
    const found = new Map<number, RunTicket>();
    for (const event of runs.events(projectId, runKey)) {
      if (event.type !== "tickets.derived" && event.type !== "ticket.staffed")
        continue;
      if (event.type === "tickets.derived")
        for (const entry of (event.payload.tickets ?? []) as RunTicket[])
          found.set(entry.ordinal, entry);
      else {
        const entry = event.payload as unknown as RunTicket;
        const before = found.get(entry.ordinal);
        if (before) found.set(entry.ordinal, { ...before, ...entry });
      }
    }
    return [...found.values()].sort((a, b) => a.ordinal - b.ordinal);
  }

  const approvedTickets = (runKey: string): Set<number> => {
    const approved = new Set<number>();
    for (const event of runs.events(projectId, runKey)) {
      if (event.type !== "run.approved") continue;
      const which = event.payload.tickets as number[] | undefined;
      if (which === undefined) continue;
      for (const ordinal of which) approved.add(ordinal);
    }
    return approved;
  };

  /** What the person sees, assembled from records only. */
  function summaryOf(run: ConductorRun): RunSummary | null {
    if (!run.envelope) return null;
    const envelope = run.envelope as Envelope;
    const events = runs.events(projectId, run.runKey);
    const asked =
      (events.find((e) => e.type === "run.sized")?.payload.roles as
        | string[]
        | undefined) ?? [];
    const { refused, added } = honourRoles(asked, envelope);
    const prd = events.find((e) => e.type === "prd.accepted")?.payload as
      | { path: string; revision: number; title: string }
      | undefined;
    const tickets: SummaryTicket[] = ticketsOf(run.runKey).map((ticket) => ({
      ordinal: ticket.ordinal,
      title: ticket.title,
      seshId: ticket.seshId,
      doneWhen: ticket.doneWhen,
      roles: ticket.roles,
      check: ticket.plan?.check.about ?? null,
      writes: [
        ...new Set((ticket.plan?.tasks ?? []).flatMap((task) => task.write)),
      ].sort(),
    }));
    return Object.freeze({
      ask: run.ask,
      envelope,
      prd: prd ?? null,
      tickets: Object.freeze(tickets),
      refusedRoles: refused,
      addedRoles: added,
    });
  }

  function view(runKey: string) {
    const run = runs.get(projectId, runKey);
    if (!run) throw new CliError("not_found", "No such run");
    const summary = summaryOf(run);
    return {
      run: {
        runKey: run.runKey,
        ask: run.ask,
        stage: run.stage,
        envelope: run.envelope,
        prdPath: run.prdPath,
        digest: run.digest,
        approvedAt: run.approvedAt,
        reason: run.reason,
        startedAt: run.startedAt,
        changedAt: run.changedAt,
      },
      summary,
      said: summary ? renderSummary(summary) : null,
      tickets: ticketsOf(runKey).map((ticket) => ({
        ...ticket,
        approved: approvedTickets(runKey).has(ticket.ordinal),
      })),
      events: runs
        .events(projectId, runKey)
        .map(({ type, at }) => ({ type, at })),
      // The run told as it happened, built from those same records. Nothing in
      // it came from a model (CON-17). `said` above is the approval card; this
      // is the commentary, and they are separate because one is a decision to
      // be made and the other is an account of work.
      narration: narrate(runs.events(projectId, runKey)),
    };
  }

  const fail = (runKey: string, reason: string) => {
    note(runKey, "run.failed", { reason });
    runs.patch(projectId, runKey, { stage: "failed", reason }, now());
    return view(runKey);
  };

  // ---------------------------------------------------------------- start

  if (command === "conductor.run.start") {
    const ask = string(input.text).trim();
    if (!ask || ask.length > 8000)
      throw new CliError("invalid_input", "An ask is 1 to 8000 characters");
    const key = string(input.idempotencyKey);
    if (!keyPattern.test(key))
      throw new CliError("invalid_input", "Invalid run key");
    const runKey = sha(JSON.stringify([projectId, "run", key])).slice(0, 24);
    const before = runs.get(projectId, runKey);
    if (before) {
      if (before.ask !== ask)
        throw new CliError(
          "invalid_state",
          "That run key was used for another request",
        );
      return view(runKey);
    }
    runs.start({ projectId, runKey, ask, at: now() });
    note(runKey, "run.started", {
      actor,
      ask,
      instanceId: string(input.instanceId),
      model: string(input.model),
      effort: string(input.effort),
    });
    // The intake turn is read-only in an empty folder, the same shape as every
    // other Conductor turn. Asking for work is what authorizes it.
    await chat("conductor.intake", {
      text: ask,
      idempotencyKey: `run-${runKey}`,
      instanceId: string(input.instanceId),
      model: string(input.model),
      effort: string(input.effort),
    });
    note(runKey, "intake.dispatched", { turnKey: intakeKey(runKey) });
    return view(runKey);
  }

  if (command === "conductor.run.list")
    return {
      runs: runs
        .list(projectId, 50)
        .map(({ runKey, ask, stage, reason, startedAt, changedAt }) => ({
          runKey,
          ask,
          stage,
          reason,
          startedAt,
          changedAt,
        })),
    };

  const runKey = string(input.runKey);
  const run = runs.get(projectId, runKey);
  if (!run) throw new CliError("not_found", "No such run");

  // ----------------------------------------------------------------- stop

  if (command === "conductor.run.stop") {
    if (["complete", "stopped", "failed"].includes(run.stage))
      return view(runKey);
    for (const ticket of ticketsOf(runKey))
      if (ticket.seshId && liveGrant(context, ticket.seshId))
        await chat("conductor.team.stop", { turnKey: ticket.turnKey ?? "" });
    note(runKey, "run.stopped", { actor });
    runs.patch(
      projectId,
      runKey,
      { stage: "stopped", reason: "You stopped it" },
      now(),
    );
    return view(runKey);
  }

  // -------------------------------------------------------------- approve

  if (command === "conductor.run.approve") {
    if (run.stage !== "awaiting_approval")
      throw new CliError(
        "invalid_state",
        `This run is not waiting for approval; it is ${run.stage}`,
      );
    if (string(input.digest) !== run.digest)
      throw new CliError(
        "stale_revision",
        "That is not the plan you were shown",
      );
    const all = ticketsOf(runKey);
    const which =
      input.ticket === undefined || input.ticket === null
        ? all.map((ticket) => ticket.ordinal)
        : [Number(input.ticket)];
    for (const ordinal of which)
      if (!all.some((ticket) => ticket.ordinal === ordinal))
        throw new CliError("not_found", `This run has no ticket ${ordinal}`);
    note(runKey, "run.approved", { actor, tickets: which, digest: run.digest });
    runs.patch(
      projectId,
      runKey,
      { stage: "running", approvedAt: now(), approvedBy: actor },
      now(),
    );
    return view(runKey);
  }

  // --------------------------------------------------------------- status

  if (command !== "conductor.run.status") return view(runKey);
  if (
    ["complete", "stopped", "failed", "awaiting_approval"].includes(run.stage)
  )
    return view(runKey);

  if (run.stage === "sizing") {
    await chat("conductor.chat.status", {});
    const events = log.turn(projectId, intakeKey(runKey));
    const failed = events.find((e) => e.type === "turn.failed");
    if (failed)
      return fail(
        runKey,
        `The Conductor could not read the request: ${
          (failed.payload as { reason?: string }).reason ?? "unknown"
        }`,
      );
    const sized = events.find((e) => e.type === "turn.sized");
    if (!sized) return view(runKey);
    const payload = sized.payload as {
      sizing: unknown;
      roles: string[];
      tickets: { title: string; goal: string; doneWhen: string[] }[];
    };
    const envelope = envelopeFor(parseSizeProposal(payload.sizing), run.ask);
    note(runKey, "run.sized", {
      envelope,
      roles: payload.roles,
      refused: honourRoles(payload.roles, envelope).refused,
    });
    runs.patch(projectId, runKey, { envelope }, now());

    if (envelope.prd) {
      const path = prdPath(run.ask.slice(0, 80));
      const seshId = await makeSesh(
        `Scope: ${run.ask.slice(0, 80)}`,
        run.ask,
        [],
        `scope-${runKey}`,
      );
      runs.patch(
        projectId,
        runKey,
        { stage: "specifying", prdPath: path, prdSeshId: seshId },
        now(),
      );
      note(runKey, "prd.requested", { path, seshId });
      await startScoping(seshId, path, runKey, run.ask);
      return view(runKey);
    }
    const tickets: RunTicket[] = payload.tickets
      .slice(0, envelope.maxTickets)
      .map((ticket, ordinal) => ({
        ordinal,
        title: ticket.title,
        goal: ticket.goal,
        doneWhen: ticket.doneWhen,
        roles: envelope.roles,
        seshId: null,
        turnKey: null,
        plan: null,
      }));
    if (tickets.length === 0)
      return fail(
        runKey,
        "The Conductor judged this small enough to build directly but proposed nothing to build. Say what you want more concretely, or ask again",
      );
    note(runKey, "tickets.derived", { tickets, from: "intake" });
    runs.patch(projectId, runKey, { stage: "staffing" }, now());
    return view(runKey);
  }

  if (run.stage === "specifying") {
    if (!run.prdSeshId || !run.prdPath)
      return fail(runKey, "The scoping ticket was lost");
    const grantId = grantFor(runKey, "prd.started");
    if (!grantId) return fail(runKey, "The scoping run was never started");
    const scoping = await teamRun(context, run.prdSeshId, grantId);
    if (scoping.state === "ready" || scoping.state === "running")
      return view(runKey);
    if (scoping.state !== "complete")
      return fail(
        runKey,
        `The product manager could not write the specification: ${
          scoping.detail ?? scoping.reason ?? scoping.state
        }`,
      );
    note(runKey, "prd.written", {
      workspace: scoping.workspace,
      branch: scoping.branch,
    });
    runs.patch(projectId, runKey, { stage: "deriving" }, now());
    return view(runKey);
  }

  if (run.stage === "deriving") {
    if (!run.prdSeshId || !run.prdPath)
      return fail(runKey, "There is no specification to read");
    const grantId = grantFor(runKey, "prd.started");
    const scoping = grantId
      ? await teamRun(context, run.prdSeshId, grantId)
      : null;
    const file = scoping?.workspace
      ? join(scoping.workspace, run.prdPath)
      : null;
    if (!file || !existsSync(file))
      return fail(
        runKey,
        `The check passed but ${run.prdPath} is not on the branch. Nothing was derived`,
      );
    const parsed = parsePrd(readFileSync(file, "utf8"));
    if (!parsed.ok) {
      // The parser's own complaint is relayed, not a paraphrase of it, because
      // the person is the one who has to decide what to do about it.
      //
      // The repair the product manager gets is the one inside its team run:
      // `envelope.repairsPerTask` against the frozen check, which catches a
      // document that is not a document. A document that clears that check and
      // is still refused *here* stops the run and asks. That gap is deliberate
      // only in the sense that it is known: the frozen check is a coarse
      // subset of `parsePrd`, and nothing yet sends a parser refusal back to
      // the product manager for a second pass. See TASKS.md, CON-10.
      note(runKey, "prd.rejected", { problems: parsed.problems });
      return fail(
        runKey,
        `The specification was refused: ${parsed.problems
          .map((problem) => problem.detail)
          .join(" ")}`,
      );
    }
    const derived = ticketsFromPrd(parsed.prd).slice(
      0,
      (run.envelope as Envelope).maxTickets,
    );
    const envelope = run.envelope as Envelope;
    const template = templateCatalogue[envelope.template];
    // Who assesses comes from the envelope, which is how risk buys a second
    // pair of eyes. Who writes comes from the specification, because the
    // specification is what says which side a requirement group is on.
    const assessors = envelope.roles.filter(
      (role) => !roleCatalogue[role].mayWrite,
    );
    const tickets: RunTicket[] = derived.map((ticket, ordinal) => ({
      ordinal,
      title: ticket.title,
      goal: ticket.goal,
      doneWhen: ticket.doneWhen,
      // Read off the template in its declared order, so a ticket reads the way
      // the work runs. One declaration of who writes: `mayWrite`.
      roles: Object.freeze(
        template.roles.filter(
          (role) => assessors.includes(role) || ticket.roles.includes(role),
        ),
      ),
      seshId: null,
      turnKey: null,
      plan: null,
    }));
    // A group the template staffs nobody to write is a ticket that could
    // never be built, and staffing it with assessors alone would hide that
    // behind a team that looks complete.
    const unwritable = tickets.filter(
      (ticket) => !ticket.roles.some((role) => roleCatalogue[role].mayWrite),
    );
    if (unwritable.length)
      return fail(
        runKey,
        `Nobody on ${template.title.toLowerCase()} work can write: ${unwritable
          .map((ticket) => `"${ticket.title}"`)
          .join(", ")}. Say what kind of work this is, or scope it smaller`,
      );
    note(runKey, "prd.accepted", {
      path: run.prdPath,
      revision: 1,
      title: parsed.prd.title,
      checks: parsed.prd.checks.length,
    });
    note(runKey, "tickets.derived", { tickets, from: "prd" });
    runs.patch(projectId, runKey, { stage: "staffing" }, now());
    return view(runKey);
  }

  if (run.stage === "staffing") {
    const envelope = run.envelope as Envelope;
    const tickets = ticketsOf(runKey);
    const next = tickets.find((ticket) => ticket.plan === null);
    if (!next) {
      const summary = summaryOf(run);
      if (!summary) return fail(runKey, "The run has nothing to approve");
      const digest = runDigest(summary);
      note(runKey, "run.assembled", { digest, tickets: tickets.length });
      runs.patch(
        projectId,
        runKey,
        { stage: "awaiting_approval", digest },
        now(),
      );
      return view(runKey);
    }
    if (!next.seshId) {
      const seshId = await makeSesh(
        next.title,
        next.goal,
        next.doneWhen,
        `ticket-${runKey}-${next.ordinal}`,
      );
      note(runKey, "ticket.staffed", { ordinal: next.ordinal, seshId });
      return view(runKey);
    }
    const turnKey = `run-${runKey}-t${next.ordinal}`;
    const chatKey = sha(JSON.stringify([projectId, turnKey])).slice(0, 24);
    const events = log.turn(projectId, chatKey);
    if (events.length === 0) {
      await chat("conductor.team.propose", {
        seshId: next.seshId,
        idempotencyKey: turnKey,
        ...choiceOf(runKey),
      });
      return view(runKey);
    }
    await chat("conductor.chat.status", {});
    const settled = log.turn(projectId, chatKey);
    const failedTurn = settled.find((e) => e.type === "turn.failed");
    if (failedTurn)
      return fail(
        runKey,
        `Planning "${next.title}" failed: ${
          (failedTurn.payload as { reason?: string }).reason ?? "unknown"
        }`,
      );
    const reply = settled.find((e) => e.type === "turn.reply")?.payload as
      | { team?: { plan: TeamPlan | null; problem: string | null } }
      | undefined;
    if (!reply) return view(runKey);
    if (!reply.team?.plan)
      return fail(
        runKey,
        `The Conductor could not plan "${next.title}": ${
          reply.team?.problem ?? "it proposed nothing"
        }`,
      );
    if (reply.team.plan.tasks.length > envelope.maxTeamTasks)
      return fail(
        runKey,
        `The plan for "${next.title}" has more tasks than ${envelope.size} work allows`,
      );
    note(runKey, "ticket.staffed", {
      ordinal: next.ordinal,
      turnKey: chatKey,
      plan: reply.team.plan,
    });
    return view(runKey);
  }

  if (run.stage === "running") {
    const approved = approvedTickets(runKey);
    let complete = 0;
    const blocked: string[] = [];
    // What each ticket is doing right now. Built here because this is where
    // the team projection is already being read; it is the present tense and
    // so it is not in the run's events (CON-17).
    const progress: string[] = [];
    for (const ticket of ticketsOf(runKey)) {
      if (!approved.has(ticket.ordinal) || !ticket.seshId) continue;
      const grantId = grantFor(runKey, "ticket.started", ticket.ordinal);
      if (!grantId) {
        // Never started. One ticket per pass, so a slow start cannot hold the
        // others up and the next pass picks up where this one left off.
        await startTicket(runKey, ticket);
        continue;
      }
      const run = await teamRun(context, ticket.seshId, grantId);
      progress.push(progressLine(ticket.title, run.state, run.tasks));
      if (run.state === "complete") complete += 1;
      if (run.state === "blocked") blocked.push(ticket.title);
    }
    // A blocked ticket is not a finished one. Saying the run completed
    // because its work stopped moving is the one thing this layer must never
    // do: completion comes from check receipts, and a block is their absence.
    if (blocked.length)
      return fail(
        runKey,
        `Blocked: ${blocked.join(", ")}. Nothing further will start until you say what to do`,
      );
    if (complete === approved.size && approved.size > 0) {
      note(runKey, "run.complete", { tickets: complete });
      runs.patch(projectId, runKey, { stage: "complete" }, now());
    }
    return { ...view(runKey), progress };
  }

  return view(runKey);

  // --------------------------------------------------------------- helpers

  /** A Session and its goal, created once however often this is retried. */
  async function makeSesh(
    title: string,
    intent: string,
    examples: readonly string[],
    key: string,
  ): Promise<string> {
    const { event } = sqliteCommandJournal(db, clock, randomUUID).execute({
      projectId,
      idempotencyKey: key,
      actor,
      correlationId: key,
      type: "sesh.register",
      title: title.slice(0, 200),
    });
    if (!seshes.listGoals(projectId, event.seshId, "", 1).length)
      seshes.addGoal(projectId, event.seshId, {
        intent: intent.slice(0, 2000),
        examples: [...examples],
      });
    return event.seshId;
  }

  /** The scoping ticket: a plan built by code, run like any other ticket. */
  async function startScoping(
    seshId: string,
    path: string,
    key: string,
    ask: string,
  ): Promise<void> {
    const goal = seshes.listGoals(projectId, seshId, "", 1)[0];
    if (!goal) throw new CliError("invalid_state", "The scoping goal was lost");
    const chose = choiceOf(key);
    const started = await startTeam(context, {
      turnKey: `scope-${key}`,
      seshId,
      planRevision: sqliteAcceptance(db).latestPlan(seshId)?.revision ?? 0,
      goalId: goal.goalId,
      goalRevision: goal.revision,
      instanceId: chose.instanceId,
      model: chose.model,
      effort: chose.effort as "low" | "medium" | "high",
      plan: scopingPlan(path, ask) as TeamPlan,
    });
    note(key, "prd.started", { seshId, grantId: started.grantId });
  }

  async function startTicket(key: string, ticket: RunTicket): Promise<void> {
    if (!ticket.seshId || !ticket.plan) return;
    const goal = seshes.listGoals(projectId, ticket.seshId, "", 1)[0];
    if (!goal) return;
    const chose = choiceOf(key);
    const started = await startTeam(context, {
      turnKey: `run-${key}-t${ticket.ordinal}`,
      seshId: ticket.seshId,
      planRevision:
        sqliteAcceptance(db).latestPlan(ticket.seshId)?.revision ?? 0,
      goalId: goal.goalId,
      goalRevision: goal.revision,
      instanceId: chose.instanceId,
      model: chose.model,
      effort: chose.effort as "low" | "medium" | "high",
      plan: ticket.plan,
    });
    note(key, "ticket.started", {
      ordinal: ticket.ordinal,
      grantId: started.grantId,
    });
  }
}
