/**
 * CON-17 — the Conductor narrates.
 *
 * A run can take forty minutes and, until this module, said nothing while it
 * did. The person who asked for the work could see a stage name and a spinner.
 * What they wanted is what a scrum master gives you in a stand-up: the product
 * manager is writing it, here is what came back, here are the tickets, this
 * one is blocked and here is why.
 *
 * Every line here is built from the run's own records. **No sentence comes
 * from a model.** That is not a stylistic preference: a narration assembled
 * from model output is a persuasive account of work that may not have
 * happened, and this is the surface a person reads instead of reading the
 * records themselves. Each writer below may use only the fields its event
 * carries, and every number in a line is a number out of a payload.
 *
 * Two structural choices keep it honest as the machine changes:
 *
 *  - **The vocabulary is a type.** `runEventTypes` is what a run may record,
 *    and `conductor-run.ts` types its own `note` against it, so adding an
 *    event the narration has no line for does not compile. Narration cannot
 *    silently fall behind the thing it describes.
 *  - **Silence is declared.** An event with nothing worth saying is listed in
 *    `silent` with a reason, so "this produced no line" is a decision in the
 *    record rather than an omission. An unknown type is dropped, never
 *    guessed at.
 */

import { roleCatalogue, templateCatalogue, type RoleId } from "./roles.ts";
import type { Envelope } from "./sizing.ts";

/** Everything a run may record. The narration's vocabulary, and its bound. */
export const runEventTypes = Object.freeze([
  "run.started",
  "intake.dispatched",
  "run.sized",
  "prd.requested",
  "prd.started",
  "prd.written",
  "prd.accepted",
  "prd.rejected",
  "tickets.derived",
  "ticket.staffed",
  "run.assembled",
  "run.approved",
  "ticket.started",
  "run.complete",
  "run.stopped",
  "run.failed",
] as const);
export type RunEventType = (typeof runEventTypes)[number];

/**
 * Events that produce no line, and why. Machinery a person did not ask about
 * and cannot act on: each one is the mechanical half of an event beside it
 * that does speak.
 */
export const silent: Readonly<Partial<Record<RunEventType, string>>> =
  Object.freeze({
    "intake.dispatched":
      "The turn that reads the request. `run.started` already said the request is being read, and a turn key is not news.",
    "prd.started":
      "The scoping team run starting. `prd.requested` already named the document and who is writing it.",
    "ticket.staffed":
      "Said by `tickets.derived` and `run.assembled` between them. One line per ticket as each is planned would be four lines saying the plan is being made.",
  });

export type RunEventInput = Readonly<{
  type: string;
  at: string;
  payload: Record<string, unknown>;
}>;

export type NarratedLine = Readonly<{
  at: string;
  /** The event it was built from, so a line can be tied back to the record. */
  type: RunEventType;
  text: string;
}>;

const str = (value: unknown, limit = 200): string =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, limit)
    : "";

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const texts = (value: unknown, limit: number): string[] =>
  Array.isArray(value)
    ? value.filter((entry) => typeof entry === "string").slice(0, limit)
    : [];

/** "a, b and c" — a list a person reads, not a list a machine prints. */
export function sentenceList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const quoted = (titles: readonly string[]) =>
  sentenceList(titles.map((title) => `"${title}"`));

const roleTitles = (roles: readonly string[]): string[] =>
  roles
    .filter((role): role is RoleId => Object.hasOwn(roleCatalogue, role))
    .map((role) => roleCatalogue[role].title.toLowerCase());

/** What the narration needs to carry from one event to a later one. */
type Carried = { titles: Map<number, string>; envelope: Envelope | null };

function sized(payload: Record<string, unknown>, carried: Carried): string {
  const envelope = payload.envelope as Envelope | undefined;
  if (!envelope) return "";
  carried.envelope = envelope;
  const template = Object.hasOwn(templateCatalogue, envelope.template)
    ? templateCatalogue[envelope.template].title.toLowerCase()
    : envelope.template;
  const lines = [
    `This reads as ${envelope.size} ${template} work at ${envelope.risk} risk: at most ${count(
      envelope.maxTickets,
      "ticket",
    )}, ${count(envelope.runMinutes, "minute")} and ${count(
      envelope.repairsPerTask,
      "repair",
    )} each, with ${sentenceList(roleTitles(envelope.roles))} on it.`,
  ];
  const escalated = texts(envelope.escalatedBy, 4);
  if (escalated.length)
    lines.push(
      `I moved it up from ${envelope.proposedSize} because it touches ${sentenceList(escalated)}.`,
    );
  // A role the person named and cannot have is said here, in their words and
  // the reason in full. This is the failure the screenshots showed: a role
  // asked for, quietly swapped, and never mentioned.
  const refused = Array.isArray(payload.refused) ? payload.refused : [];
  for (const entry of refused.slice(0, 4)) {
    const role = str((entry as { role?: unknown }).role, 40);
    const because = str((entry as { because?: unknown }).because, 300);
    if (role && because) lines.push(`You asked for ${role}. ${because}`);
  }
  return lines.join(" ");
}

function derived(payload: Record<string, unknown>, carried: Carried): string {
  const tickets = Array.isArray(payload.tickets) ? payload.tickets : [];
  const titles: string[] = [];
  for (const entry of tickets) {
    const ordinal = num((entry as { ordinal?: unknown }).ordinal);
    const title = str((entry as { title?: unknown }).title, 120);
    if (ordinal === null || !title) continue;
    carried.titles.set(ordinal, title);
    titles.push(title);
  }
  if (titles.length === 0) return "";
  const from =
    str(payload.from, 20) === "prd"
      ? "out of the specification's own numbered checks"
      : "from the request";
  return `${count(titles.length, "ticket")} ${from}: ${quoted(titles)}.`;
}

/**
 * One line for one event, or none.
 *
 * `carried` is written by the events that know a thing and read by the ones
 * that need it — a ticket's title is recorded once, where it is derived, and
 * every later line about that ticket calls it by name.
 */
function lineFor(
  type: RunEventType,
  payload: Record<string, unknown>,
  carried: Carried,
): string {
  switch (type) {
    case "run.started": {
      const ask = str(payload.ask, 300);
      return ask ? `You asked: "${ask}". I am reading the request.` : "";
    }
    case "run.sized":
      return sized(payload, carried);
    case "prd.requested": {
      const path = str(payload.path, 200);
      return path
        ? `This needs a specification before anybody builds it. The product manager is writing ${path}, and nothing else starts until a check says that document is readable.`
        : "";
    }
    case "prd.written":
      return "The specification is written and its check passed. I am reading it.";
    case "prd.accepted": {
      const title = str(payload.title, 120);
      const checks = num(payload.checks);
      if (!title || checks === null) return "";
      return `The specification reads as one: "${title}", with ${count(checks, "acceptance check")} to build against.`;
    }
    case "prd.rejected": {
      const problems = Array.isArray(payload.problems) ? payload.problems : [];
      const details = problems
        .map((problem) => str((problem as { detail?: unknown }).detail, 300))
        .filter(Boolean)
        .slice(0, 6);
      return details.length
        ? `I refused the specification. ${details.join(" ")}`
        : "";
    }
    case "tickets.derived":
      return derived(payload, carried);
    case "run.assembled": {
      const tickets = num(payload.tickets);
      return tickets === null
        ? ""
        : `That is the whole plan: ${count(tickets, "ticket")}, each with its team and its check. Nothing starts until you say go.`;
    }
    case "run.approved": {
      const which = Array.isArray(payload.tickets) ? payload.tickets : [];
      const named = which
        .map((ordinal) => carried.titles.get(Number(ordinal)))
        .filter((title): title is string => Boolean(title));
      return named.length
        ? `You approved ${quoted(named)}. Starting.`
        : "You approved the plan. Starting.";
    }
    case "ticket.started": {
      const ordinal = num(payload.ordinal);
      const title = ordinal === null ? "" : (carried.titles.get(ordinal) ?? "");
      return title ? `"${title}" is running.` : "";
    }
    case "run.complete": {
      const tickets = num(payload.tickets);
      return tickets === null
        ? ""
        : `Done: ${count(tickets, "ticket")} finished with ${tickets === 1 ? "its check" : "their checks"} passing. Nothing was merged into your checkout.`;
    }
    case "run.stopped":
      return "You stopped the run. Everything it had started is stopped too.";
    case "run.failed": {
      const reason = str(payload.reason, 600);
      return reason ? `Stopped. ${reason}` : "";
    }
    // Declared silent above, each for a reason given there.
    case "intake.dispatched":
    case "prd.started":
    case "ticket.staffed":
      return "";
  }
}

/**
 * The run, told as it happened.
 *
 * Order is the record's order, which is the order things happened, because the
 * events are append-only and a retry appends rather than rewrites. A refusal
 * followed by a later success therefore reads as exactly that, and nothing
 * here can erase a failure from the account.
 */
export function narrate(events: readonly RunEventInput[]): NarratedLine[] {
  const carried: Carried = { titles: new Map(), envelope: null };
  const lines: NarratedLine[] = [];
  for (const event of events) {
    // An unknown type is dropped rather than guessed at. The typed `note` in
    // the run makes this unreachable from inside the codebase; it is reachable
    // from an older record written before a type was renamed.
    if (!(runEventTypes as readonly string[]).includes(event.type)) continue;
    const type = event.type as RunEventType;
    const text = lineFor(type, event.payload ?? {}, carried);
    if (text) lines.push(Object.freeze({ at: event.at, type, text }));
  }
  return lines;
}

/**
 * What the tickets are doing right now, from the team run's own projection.
 *
 * Separate from `narrate` because it is the present tense and it is not in the
 * run's events: task states live in the team records, and reading them costs a
 * query per ticket. The run reads them where it is already reading them.
 */
export function progressLine(
  title: string,
  state: string,
  tasks: readonly Readonly<{ role: string; state: string }>[],
): string {
  const done = tasks.filter((task) => task.state === "verified").length;
  const working = tasks.filter(
    (task) => task.state === "running" || task.state === "ready",
  );
  const head = `"${title}" is ${state}`;
  if (working.length === 0)
    return `${head}: ${done} of ${count(tasks.length, "task")} verified.`;
  return `${head}: ${done} of ${count(tasks.length, "task")} verified, ${sentenceList(
    roleTitles(working.map((task) => task.role)),
  )} working.`;
}
