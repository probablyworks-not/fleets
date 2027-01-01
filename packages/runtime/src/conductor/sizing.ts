/**
 * CON-09 — the Conductor sizes the work; code owns the budget.
 *
 * The person asked not to be made to type numbers: not maximum agent runs, not
 * minutes, not which folders may be written. So the Conductor judges how big a
 * piece of work is, and **code decides what that size is allowed to cost**.
 *
 * The split is the whole design.
 *
 *  - The Conductor may say `{ size, risk, category }` and nothing else. Three
 *    words, each from a closed set. `parseSizeProposal` takes only those three
 *    fields; a reply that also carries `runMinutes: 600` is parsed as if it had
 *    not, because a model naming its own budget is a model setting its own
 *    limits.
 *  - A **declared table** maps size to minutes, repairs, how many tickets a PRD
 *    may become, how many tasks one ticket's team may hold, and a floor on
 *    risk. It is data, beside `roleCatalogue` and `templateCatalogue`, so what
 *    a run was allowed to spend is reproducible from records.
 *
 * Three decisions, each with exactly one source:
 *
 *  - **What kind of work it is** picks the template. A bug is a bug at any
 *    size, so the category chooses `bug`, not the size.
 *  - **How big it is** picks the budget and the risk floor. A bigger size
 *    never buys fewer assessors: the floor is a minimum the Conductor may
 *    exceed and cannot undercut, and `rolesForRisk` — written and tested since
 *    CON-06, with no caller until now — turns it into a selection.
 *  - **Whether a specification comes first** needs both the size to call for
 *    one and the template to staff a product manager. `quick` and `bug` have
 *    no `pm` among their roles, so they skip the PRD stage at any size without
 *    that having to be asserted a second time.
 *
 * The escalation rule is the product PRD's own: work that touches
 * authentication, payments or a data migration moves up one size. It reads the
 * text it is given — the person's ask before a PRD exists, the PRD once it
 * does — and names what it matched, because a budget that silently doubled is
 * indistinguishable from a bug.
 */

import {
  rolesForRisk,
  templateCatalogue,
  templateIds,
  type RoleId,
  type StaffingRisk,
  type TemplateId,
  type WorkTemplate,
} from "./roles.ts";

export const workSizes = Object.freeze(["small", "medium", "large"] as const);
export type WorkSize = (typeof workSizes)[number];

const risks = Object.freeze(["low", "medium", "high"] as const);

/** The three words the Conductor is allowed to say about size. */
export type SizeProposal = Readonly<{
  size: WorkSize;
  risk: StaffingRisk;
  /** The kind of work, which is the template it is staffed from. */
  category: TemplateId;
}>;

/** One row of the declared table: what a size is allowed to cost. */
export type SizeBudget = Readonly<{
  /** Minutes one agent run may take, including its own checks. */
  runMinutes: number;
  /** Repair attempts per task after a failed check. */
  repairsPerTask: number;
  /** Tickets a PRD may be derived into at this size. */
  maxTickets: number;
  /** Tasks one ticket's team plan may hold. */
  maxTeamTasks: number;
  /** The lowest risk this size is ever staffed at. */
  riskFloor: StaffingRisk;
  /** Whether a specification is written before anything is built. */
  prd: boolean;
}>;

/**
 * What a size costs. Today's live values are the medium row, so nothing the
 * app already does changes: `runMinutes`, `repairsPerTask` and `maxTeamTasks`
 * used to be three separate literals and are now three reads of one row.
 *
 * Small is deliberately not "medium but smaller": it buys one ticket and no
 * specification, because the work it describes is a change a person could
 * state in a sentence, and asking for a PRD would cost more than the change.
 * Large buys a second repair rather than a longer run, because a task that
 * needs forty-five minutes usually needs a different plan, not more time.
 */
export const sizeBudgets: Readonly<Record<WorkSize, SizeBudget>> =
  Object.freeze({
    small: Object.freeze({
      runMinutes: 20,
      repairsPerTask: 1,
      maxTickets: 1,
      maxTeamTasks: 2,
      riskFloor: "low",
      prd: false,
    }),
    medium: Object.freeze({
      runMinutes: 30,
      repairsPerTask: 1,
      maxTickets: 4,
      maxTeamTasks: 4,
      riskFloor: "medium",
      prd: true,
    }),
    large: Object.freeze({
      runMinutes: 45,
      repairsPerTask: 2,
      maxTickets: 8,
      maxTeamTasks: 4,
      riskFloor: "high",
      prd: true,
    }),
  });

/**
 * The areas the product PRD names as raising the stakes by themselves.
 *
 * Matched on whole words so that "authorship" is not authentication and
 * "paymentless" is not payments. A match is reported, never applied silently.
 */
export const sensitiveAreas: readonly Readonly<{
  area: string;
  pattern: RegExp;
}>[] = Object.freeze([
  Object.freeze({
    area: "authentication",
    pattern:
      /\b(auth|authn|authentication|authorization|authorisation|login|log[- ]in|sign[- ]?in|password|credential|credentials|session token|oauth|sso|permission|permissions)\b/i,
  }),
  Object.freeze({
    area: "payments",
    pattern:
      /\b(payment|payments|billing|invoice|invoices|checkout|subscription|subscriptions|refund|refunds|stripe|card number|price|pricing)\b/i,
  }),
  Object.freeze({
    area: "data migration",
    pattern:
      /\b(migration|migrations|migrate|backfill|back[- ]fill|schema change|drop table|alter table|reindex|re[- ]index)\b/i,
  }),
]);

/** Which sensitive areas a piece of text names, in declaration order. */
export function sensitiveAreasIn(text: string): readonly string[] {
  if (typeof text !== "string" || !text) return Object.freeze([]);
  return Object.freeze(
    sensitiveAreas
      .filter((entry) => entry.pattern.test(text))
      .map((entry) => entry.area),
  );
}

/** One size up, or the same size when there is nowhere above it. */
export function oneSizeUp(size: WorkSize): WorkSize {
  const at = workSizes.indexOf(size);
  return workSizes[Math.min(at + 1, workSizes.length - 1)];
}

/** The higher of two risks, so a floor can only ever raise. */
export function higherRisk(a: StaffingRisk, b: StaffingRisk): StaffingRisk {
  return risks.indexOf(a) >= risks.indexOf(b) ? a : b;
}

/**
 * Reads a proposal and keeps only the three words.
 *
 * Unknown values fall back rather than throwing, and the fallback is always the
 * more careful option: an unreadable size is medium, not small, and an
 * unreadable risk is the size's floor. A malformed reply must not buy a bigger
 * budget or a thinner team than a readable one, which is what a lenient parse
 * with optimistic defaults would do.
 *
 * Every other field is discarded. There is no path by which a model names a
 * number that becomes a budget.
 */
export function parseSizeProposal(value: unknown): SizeProposal {
  const item =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const size = workSizes.includes(item.size as WorkSize)
    ? (item.size as WorkSize)
    : "medium";
  const category = templateIds.includes(item.category as TemplateId)
    ? (item.category as TemplateId)
    : "feature";
  const risk = risks.includes(item.risk as StaffingRisk)
    ? (item.risk as StaffingRisk)
    : sizeBudgets[size].riskFloor;
  return Object.freeze({ size, risk, category });
}

/** Everything a run is allowed to do, derived and reproducible. */
export type Envelope = Readonly<{
  size: WorkSize;
  risk: StaffingRisk;
  template: TemplateId;
  /** Whether the product manager writes a specification first. */
  prd: boolean;
  runMinutes: number;
  repairsPerTask: number;
  maxTickets: number;
  maxTeamTasks: number;
  /** The roles one writing ticket is staffed with at this risk. */
  roles: readonly RoleId[];
  /** The size the Conductor proposed, before any escalation. */
  proposedSize: WorkSize;
  /** Sensitive areas found in the text, which is why the size moved. */
  escalatedBy: readonly string[];
}>;

/**
 * Turns three words and the text of the work into the envelope a person
 * approves.
 *
 * Read in order: the category names the template; the text may move the size
 * up; the size's row then fixes every number and the floor under the risk; and
 * `rolesForRisk` turns template and risk into the selection. No step consults a
 * model and no step reads a number the Conductor supplied.
 */
export function envelopeFor(
  proposal: SizeProposal,
  /** The ask, or the PRD once one exists. */
  text: string,
): Envelope {
  const escalatedBy = sensitiveAreasIn(text);
  const size = escalatedBy.length ? oneSizeUp(proposal.size) : proposal.size;
  const budget = sizeBudgets[size];
  const template: WorkTemplate = templateCatalogue[proposal.category];
  const risk = higherRisk(proposal.risk, budget.riskFloor);
  return Object.freeze({
    size,
    risk,
    template: template.id,
    // Both conditions, each from one place: the size calls for a
    // specification, and the template staffs somebody who may write one.
    prd: budget.prd && template.roles.includes("pm"),
    runMinutes: budget.runMinutes,
    repairsPerTask: budget.repairsPerTask,
    maxTickets: budget.maxTickets,
    maxTeamTasks: budget.maxTeamTasks,
    roles: rolesForRisk(template, risk),
    proposedSize: proposal.size,
    escalatedBy,
  });
}

/**
 * What the Conductor is told about sizing, in the terms it must answer in.
 *
 * It says what the three words mean and that the numbers are not its to
 * choose. Saying so is not what enforces it — `parseSizeProposal` discarding
 * every other field is — but a prompt that asked for a budget and then ignored
 * the answer would be lying to the model about what it was for.
 */
export function sizingQuestion(): string {
  return [
    `Also judge the size of this work. Answer with "size" (${workSizes.join(", ")}), "risk" (${risks.join(", ")}) and "category" (${templateIds.join(", ")}).`,
    [
      "small: one change a person could describe in a sentence, built and checked in one go.",
      "medium: several requirements that need writing down before anyone builds them.",
      "large: enough requirements that the work has to be split and ordered.",
    ].join("\n"),
    "Name no numbers. How long a run may take, how many repairs it gets and how many tickets the work becomes are set by the size you choose, not by you, and work touching authentication, payments or a data migration is moved up one size whatever you say.",
  ].join("\n\n");
}
