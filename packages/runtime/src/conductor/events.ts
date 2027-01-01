/**
 * CON-16 — how the Conductor rests.
 *
 * The person asked whether an agent can rest, and how. It can, and the answer
 * is that you make it rest by **not making it a process**. Three mechanisms,
 * and this file is the third:
 *
 *  1. It has no process. The Conductor is not a daemon, a loop, or a session
 *     held open. It is rows in SQLite — the conversation log, the run state,
 *     the situation snapshot. While the product manager works for ten minutes
 *     the Conductor does not exist as anything running, so idling is free.
 *  2. It has no open context window. Each turn is one bounded, supervised,
 *     read-only provider turn in an empty folder, and it ends. What makes it
 *     *stateful* is not a living context but that every turn re-assembles its
 *     knowledge from durable records. Stateful through storage, not through
 *     residency — which is also why it survives a restart, and why the
 *     renderer loop this row replaces did not.
 *  3. **Most events never reach the model.** That is this table.
 *
 * Every event is `auto` or `think`. `auto` means code handles it: record it,
 * narrate it, advance the plan, and spend nothing. `think` means wake the
 * Conductor for one turn, because the next step is genuinely not determined by
 * the plan already approved.
 *
 * `auto` is the default and `think` has to justify itself, which is what keeps
 * the Conductor from drowning as more agents work. The person's own
 * walkthrough is exactly this table: while the product manager is working the
 * Conductor does nothing; when its output is ready, that is an event, and that
 * is when the Conductor looks at it and hands the work on.
 *
 * The table is a declaration over a closed union, so a new event cannot be
 * added without deciding which it is — the type checker refuses an incomplete
 * record. `because` is not documentation: a `think` entry that cannot say why
 * the plan does not already answer the question is a `think` that should have
 * been an `auto`.
 */

/** Every event the driver knows how to receive. */
export const conductorEventTypes = Object.freeze([
  "task_started",
  "task_verified",
  "task_failed",
  "check_passed",
  "check_failed",
  "repair_started",
  "repair_exhausted",
  "run_complete",
  "lease_released",
  "lease_conflict",
  "permission_requested",
  "prd_ready",
  "prd_rejected",
  "design_ready",
  "person_spoke",
] as const);

export type ConductorEventType = (typeof conductorEventTypes)[number];

/** `auto`: code handles it and no model runs. `think`: one Conductor turn. */
export type Handling = "auto" | "think";

export type EventRule = Readonly<{
  handling: Handling;
  /** Why it is handled that way. A `think` must say what is undetermined. */
  because: string;
}>;

export const eventRules: Readonly<Record<ConductorEventType, EventRule>> =
  Object.freeze({
    task_started: Object.freeze({
      handling: "auto",
      because:
        "The approved plan already says what this task is and what comes after it.",
    }),
    task_verified: Object.freeze({
      handling: "auto",
      because:
        "A passing check releases the next task in the plan. Nothing is left to decide.",
    }),
    task_failed: Object.freeze({
      handling: "auto",
      because:
        "The repair path is in the plan. Running out of repairs is a different event.",
    }),
    check_passed: Object.freeze({
      handling: "auto",
      because: "Record it, narrate it, continue.",
    }),
    check_failed: Object.freeze({
      handling: "auto",
      because:
        "A failed check is what the repair budget is for; the plan spends it without being asked.",
    }),
    repair_started: Object.freeze({
      handling: "auto",
      because: "The repair was already authorized by the approved budget.",
    }),
    repair_exhausted: Object.freeze({
      handling: "think",
      because:
        "The plan has run out of answers. Re-planning, re-scoping or asking the person are all open, and nothing approved chooses between them.",
    }),
    run_complete: Object.freeze({
      handling: "auto",
      because: "Record the outcome and report it. Nothing follows it.",
    }),
    lease_released: Object.freeze({
      handling: "auto",
      because:
        "Freed paths let an already-ordered task start; the order came from the plan.",
    }),
    lease_conflict: Object.freeze({
      handling: "think",
      because:
        "Two pieces of work want the same paths. Which waits is a judgement the plan did not make, and racing is refused by the lease layer anyway.",
    }),
    permission_requested: Object.freeze({
      handling: "auto",
      because:
        "It goes to the person, who is the only one who may answer it. The Conductor is not in that path and must not stand between an agent and its consent.",
    }),
    prd_ready: Object.freeze({
      handling: "think",
      because:
        "The specification has to be read, turned into tickets and staffed. This is the handover the whole stage exists for.",
    }),
    prd_rejected: Object.freeze({
      handling: "auto",
      because:
        "The parser said exactly what is wrong and the one repair is already allowed. A second opinion on a parser's verdict buys nothing.",
    }),
    design_ready: Object.freeze({
      handling: "think",
      because:
        "The design contract decides what the frontend work is, which the plan could not know before it existed.",
    }),
    person_spoke: Object.freeze({
      handling: "think",
      because: "Somebody asked the Conductor something.",
    }),
  });

/**
 * How an event is handled, defaulting to `auto`.
 *
 * Unknown types fall to `auto` deliberately. `auto` costs nothing and changes
 * nothing that the plan did not already authorize, while treating an
 * unrecognised string as `think` would let malformed data spend a model turn.
 * A genuinely new event cannot reach here undeclared: `eventRules` is a record
 * over the union, so adding a type without a rule does not compile.
 */
export function handlingOf(type: string): Handling {
  // `Object.hasOwn`, not a truthiness check on the lookup: a plain property
  // read for "__proto__" returns Object.prototype, which is truthy and has no
  // `handling`, so the cheap version answered `undefined` for a string any
  // caller could pass.
  if (!Object.hasOwn(eventRules, type)) return "auto";
  return (eventRules as Record<string, EventRule>)[type].handling;
}

/** Whether an event needs one Conductor turn. The only reason to wake it. */
export const needsThinking = (type: string): boolean =>
  handlingOf(type) === "think";

/** The events that wake the Conductor, for the record and for the tests. */
export const thinkingEvents: readonly ConductorEventType[] = Object.freeze(
  conductorEventTypes.filter((type) => eventRules[type].handling === "think"),
);
