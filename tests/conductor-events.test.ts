// CON-16 — the transition table that lets the Conductor rest. Pure
// declarations: these assertions are about which events are allowed to wake a
// model at all. `auto` is the default and `think` has to justify itself, which
// is the property that keeps the cost flat as more agents work.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  conductorEventTypes,
  eventRules,
  handlingOf,
  needsThinking,
  thinkingEvents,
  type ConductorEventType,
} from "@flock/runtime";

test("CON-16: every event is decided, and every decision says why", () => {
  assert.ok(conductorEventTypes.length > 0);
  for (const type of conductorEventTypes) {
    const rule = eventRules[type];
    assert.ok(rule, type);
    assert.ok(["auto", "think"].includes(rule.handling), type);
    // `because` is not documentation. A `think` that cannot say what the
    // approved plan leaves open is a `think` that should have been an `auto`.
    assert.ok(rule.because.length > 20, `${type}: ${rule.because}`);
    assert.match(rule.because, /\.$/, type);
  }
  assert.equal(
    new Set(conductorEventTypes).size,
    conductorEventTypes.length,
    "no duplicates",
  );
});

test("CON-16: most events never reach a model", () => {
  const auto = conductorEventTypes.filter(
    (type) => eventRules[type].handling === "auto",
  );
  assert.ok(
    auto.length > thinkingEvents.length,
    `auto ${auto.length} must outnumber think ${thinkingEvents.length}`,
  );
  // The declared set, named so a later change to it is a visible decision
  // rather than a quiet widening of what wakes the Conductor.
  assert.deepEqual([...thinkingEvents].sort(), [
    "design_ready",
    "lease_conflict",
    "person_spoke",
    "prd_ready",
    "repair_exhausted",
  ]);
  for (const type of thinkingEvents) assert.ok(needsThinking(type), type);
  for (const type of auto) assert.ok(!needsThinking(type), type);
});

test("CON-16: the plan's own steps cost nothing", () => {
  // Everything the approved plan already answers is handled by code.
  for (const type of [
    "task_started",
    "task_verified",
    "task_failed",
    "check_passed",
    "check_failed",
    "repair_started",
    "run_complete",
    "lease_released",
  ] as const)
    assert.equal(handlingOf(type), "auto", type);

  // A failed check spends the repair budget the plan already holds; running
  // out of it is a different event, and that one is a judgement.
  assert.equal(handlingOf("task_failed"), "auto");
  assert.equal(handlingOf("repair_exhausted"), "think");
});

test("CON-16: the Conductor is not in the consent path", () => {
  // A permission request goes to the person, who is the only one who may
  // answer it. Waking the Conductor here would put a model between an agent
  // and its consent.
  assert.equal(handlingOf("permission_requested"), "auto");
  assert.match(eventRules.permission_requested.because, /the person/);
});

test("CON-16: a parser's verdict is not re-judged by a model", () => {
  // The PRD parser said exactly what was wrong and the one repair is already
  // allowed, so nothing is asked. Accepting a PRD is the handover that is.
  assert.equal(handlingOf("prd_rejected"), "auto");
  assert.equal(handlingOf("prd_ready"), "think");
});

test("CON-16: an unrecognised event costs nothing", () => {
  for (const nonsense of ["", "task_exploded", "PERSON_SPOKE", "__proto__"])
    assert.equal(handlingOf(nonsense), "auto", nonsense);
  // A genuinely new event cannot arrive here undeclared: `eventRules` is a
  // record over the union, so adding a type without a rule does not compile.
  // This asserts the runtime half of that.
  const every: readonly ConductorEventType[] = conductorEventTypes;
  for (const type of every) assert.ok(Object.hasOwn(eventRules, type), type);
});
