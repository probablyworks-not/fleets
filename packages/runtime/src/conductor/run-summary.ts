/**
 * CON-10 — the one thing a person approves, and what it says.
 *
 * The screenshots that started this work showed the opposite: the person asked
 * for "the PM agent to scope it and the coding agent to build it", got a tech
 * lead and a reviewer instead with no explanation, and was then handed a wall
 * of buttons — _Create ticket_, _Plan the team_, _Approve and start_,
 * _Continue_ — each of which had to be pressed before anything moved. They were
 * the bottleneck in their own system.
 *
 * This module is the replacement for the wall: one summary, covering
 * everything, with one digest over it.
 *
 * Two jobs, both pure.
 *
 * **`honourRoles`** answers the complaint directly. A role the person named is
 * staffed when the work can use it, and when it cannot, the reason is said in
 * plain words. Nothing is silently substituted, because silent substitution is
 * exactly what made the Conductor look like it had ignored them. Assessors are
 * added whether or not they were asked for, and the summary says that too: a
 * reviewer nobody mentioned appearing without explanation is the same failure
 * from the other direction.
 *
 * **`runDigest`** covers the envelope, the specification revision, every
 * ticket, every plan and every check in one value. One approval means one
 * digest: if anything in the summary changes between being shown and being
 * approved, the digest changes and the approval is refused, so a person cannot
 * consent to a plan and receive a different one. That is the same
 * read-then-send discipline the team grant already uses, raised to cover the
 * whole run rather than a single ticket.
 */

import { evidenceDigest } from "@flock/domain";
import {
  roleCatalogue,
  templateCatalogue,
  type RoleId,
  type TemplateId,
} from "./roles.ts";
import type { Envelope } from "./sizing.ts";

/** One derived ticket as the summary shows it. */
export type SummaryTicket = Readonly<{
  /** Position in the run, which is the order the work is done in. */
  ordinal: number;
  title: string;
  /** Null until the Session exists. */
  seshId: string | null;
  /** Copied from the specification, with their numbers kept. */
  doneWhen: readonly string[];
  /** The agents that will work on it, in the order they run. */
  roles: readonly RoleId[];
  /** What the check proves, in one line, or null while it is unplanned. */
  check: string | null;
  /** Paths this ticket's agents may write. */
  writes: readonly string[];
}>;

export type RunSummary = Readonly<{
  ask: string;
  envelope: Envelope;
  /** Where the specification is, and which revision was read. Null when the
   * size called for none. */
  prd: Readonly<{ path: string; revision: number; title: string }> | null;
  tickets: readonly SummaryTicket[];
  /** Roles the person named that cannot be staffed, and why. */
  refusedRoles: readonly Readonly<{ role: string; because: string }>[];
  /** Roles added that were not asked for, and why. */
  addedRoles: readonly Readonly<{ role: RoleId; because: string }>[];
}>;

/**
 * What a person's consent is taken over.
 *
 * Deliberately everything that could change the work: the budget, the document
 * it was derived from, each ticket's identity, its criteria, its agents, its
 * check and what it may write. A field left out here is a field that could
 * change after approval without the digest noticing, which is the one failure
 * this value exists to prevent.
 */
export function runDigest(summary: RunSummary): string {
  return evidenceDigest({
    ask: summary.ask,
    envelope: {
      size: summary.envelope.size,
      risk: summary.envelope.risk,
      template: summary.envelope.template,
      prd: summary.envelope.prd,
      runMinutes: summary.envelope.runMinutes,
      repairsPerTask: summary.envelope.repairsPerTask,
      maxTickets: summary.envelope.maxTickets,
      maxTeamTasks: summary.envelope.maxTeamTasks,
      roles: summary.envelope.roles,
      escalatedBy: summary.envelope.escalatedBy,
    },
    prd: summary.prd,
    tickets: summary.tickets.map((ticket) => ({
      ordinal: ticket.ordinal,
      title: ticket.title,
      seshId: ticket.seshId,
      doneWhen: ticket.doneWhen,
      roles: ticket.roles,
      check: ticket.check,
      writes: ticket.writes,
    })),
  });
}

/**
 * Which of the roles a person named can be staffed, and why the rest cannot.
 *
 * The rule is that nothing is substituted in silence. A named role the
 * template can use is staffed even when the template's minimum would not have
 * included it — the person asked for it, and asking is a reason. A named role
 * the template cannot use is refused out loud, with the template said by name,
 * so the person can ask for different work rather than wonder why they were
 * ignored.
 *
 * Assessors are not negotiable and are not silent. Every tier that staffs a
 * writer staffs somebody independent of it; where that adds a role nobody
 * asked for, it is listed so the person reads it as a rule rather than as the
 * Conductor padding the team.
 */
export function honourRoles(
  asked: readonly string[],
  envelope: Envelope,
): Readonly<{
  roles: readonly RoleId[];
  refused: readonly Readonly<{ role: string; because: string }>[];
  added: readonly Readonly<{ role: RoleId; because: string }>[];
}> {
  const template = templateCatalogue[envelope.template];
  const wanted = new Set<RoleId>(envelope.roles);
  const refused: { role: string; because: string }[] = [];
  const named = new Set<RoleId>();
  for (const entry of new Set(asked)) {
    const role = entry as RoleId;
    if (!Object.hasOwn(roleCatalogue, role)) {
      refused.push({
        role: entry,
        because: `There is no ${JSON.stringify(entry)} role. The roles that exist are ${Object.keys(
          roleCatalogue,
        ).join(", ")}.`,
      });
      continue;
    }
    if (!template.roles.includes(role)) {
      refused.push({
        role: entry,
        because: `${roleCatalogue[role].title} is not part of ${template.title} work, so this run cannot staff one. ${nearest(role, envelope.template)}`,
      });
      continue;
    }
    named.add(role);
    wanted.add(role);
  }
  const added = [...wanted]
    .filter((role) => !named.has(role))
    .map((role) => ({
      role,
      because: roleCatalogue[role].mayWrite
        ? `${roleCatalogue[role].title} does the work this needs.`
        : `${roleCatalogue[role].title} judges the work, and never writes any of it. Every tier that staffs a writer staffs somebody independent of it.`,
    }));
  return Object.freeze({
    // The template's declared order, which is the order the stages run, so the
    // summary reads the way the work happens.
    roles: Object.freeze(template.roles.filter((role) => wanted.has(role))),
    refused: Object.freeze(refused),
    added: Object.freeze(added),
  });
}

/** Which template would have taken this role, when one would. */
function nearest(role: RoleId, except: TemplateId): string {
  const other = Object.values(templateCatalogue).find(
    (entry) => entry.id !== except && entry.roles.includes(role),
  );
  return other
    ? `Ask for ${other.title.toLowerCase()} work instead and it can.`
    : "No kind of work this project knows about staffs one.";
}

/**
 * The summary in plain words.
 *
 * Built from the summary's own fields, never from model output: the person is
 * being asked to consent to what the records say will happen, so what they
 * read has to be generated from exactly the value the digest covers. A
 * Conductor paraphrasing its own plan here would be the one place a
 * persuasive sentence could differ from the work.
 */
export function renderSummary(summary: RunSummary): string {
  const { envelope } = summary;
  const lines: string[] = [];
  lines.push(
    `I read this as ${envelope.size} ${templateCatalogue[envelope.template].title.toLowerCase()} work at ${envelope.risk} risk.`,
  );
  if (envelope.escalatedBy.length)
    lines.push(
      `I moved it up from ${envelope.proposedSize} because it touches ${list(envelope.escalatedBy)}.`,
    );
  if (summary.prd)
    lines.push(
      `The product manager wrote ${summary.prd.path} ("${summary.prd.title}"), revision ${summary.prd.revision}, and I took the tickets from its numbered acceptance checks.`,
    );
  else
    lines.push(
      "This is small enough to build without writing a specification first.",
    );

  lines.push(
    summary.tickets.length === 1
      ? "One ticket:"
      : `${summary.tickets.length} tickets, in this order:`,
  );
  for (const ticket of summary.tickets)
    lines.push(
      `${ticket.ordinal + 1}. ${ticket.title} — ${ticket.roles
        .map((role) => roleCatalogue[role].title)
        .join(", then ")}. ${
        ticket.check
          ? `Done when the check proves: ${ticket.check}`
          : "No check planned yet."
      }`,
    );

  for (const { role, because } of summary.refusedRoles)
    lines.push(`You asked for ${role}. ${because}`);
  for (const { role, because } of summary.addedRoles)
    lines.push(`I added ${roleCatalogue[role].title}. ${because}`);

  lines.push(
    `Each agent gets ${envelope.runMinutes} minutes and ${
      envelope.repairsPerTask === 1
        ? "one repair"
        : `${envelope.repairsPerTask} repairs`
    } if its check fails. Nothing is merged into your checkout.`,
  );
  lines.push(
    "Say yes and I will run all of it without asking again, or approve one ticket at a time.",
  );
  return lines.join("\n");
}

const list = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
