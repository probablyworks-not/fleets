// CON-17 — the run, told as it happened. The narration is a pure function over
// the run's own records, so these tests are the whole of it: if a line can be
// produced here, it can be produced by the run, and no model is involved in
// either case.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  envelopeFor,
  honourRoles,
  narrate,
  parseSizeProposal,
  progressLine,
  runEventTypes,
  sentenceList,
  silent,
  type RunEventInput,
  type RunEventType,
} from "@flock/runtime";

const at = "2027-01-01T00:00:00.000Z";
const event = (
  type: string,
  payload: Record<string, unknown> = {},
): RunEventInput => ({ type, at, payload });

const envelope = envelopeFor(
  parseSizeProposal({ size: "medium", risk: "medium", category: "feature" }),
  "Add a notes page",
);

const textOf = (lines: readonly { text: string }[]) =>
  lines.map((line) => line.text).join("\n");

test("CON-17: every event a run can record is narrated or declared silent", () => {
  // The guard that keeps the account honest as the machine grows. A new event
  // with no line and no declared reason is an omission in something a person
  // reads instead of reading the records.
  for (const type of runEventTypes) {
    // The two events that carry what later lines need, unless this is one of
    // them — a duplicate would make the count say two.
    const before = (["run.sized", "tickets.derived"] as RunEventType[])
      .filter((earlier) => earlier !== type)
      .map((earlier) => event(earlier, sampleFor(earlier)));
    const lines = narrate([...before, event(type, sampleFor(type))]);
    const mine = lines.filter((line) => line.type === type);
    if (Object.hasOwn(silent, type)) {
      assert.equal(mine.length, 0, `${type} is declared silent but spoke`);
      assert.ok(
        (silent[type] ?? "").length > 20,
        `${type} is silent without a reason worth reading`,
      );
      continue;
    }
    assert.equal(mine.length, 1, `${type} produced no line`);
    assert.ok(mine[0].text.length > 10, `${type} said almost nothing`);
    assert.equal(mine[0].at, at);
  }
});

/** A payload of the shape each event really carries. */
function sampleFor(type: RunEventType): Record<string, unknown> {
  switch (type) {
    case "run.started":
      return { actor: "local:test", ask: "Add a notes page" };
    case "run.sized":
      return { envelope, roles: [], refused: [] };
    case "prd.requested":
      return { path: "docs/prd/add-a-notes-page.md", seshId: "s1" };
    case "prd.written":
      return { workspace: "/tmp/w", branch: "flock/x" };
    case "prd.accepted":
      return { path: "docs/prd/x.md", revision: 1, title: "Notes", checks: 2 };
    case "prd.rejected":
      return {
        problems: [{ code: "no_flows", detail: "There are no flows." }],
      };
    case "tickets.derived":
      return {
        tickets: [{ ordinal: 0, title: "A ticket", goal: "g", doneWhen: [] }],
        from: "prd",
      };
    case "run.assembled":
      return { digest: "0".repeat(64), tickets: 2 };
    case "run.approved":
      return { actor: "local:test", tickets: [0], digest: "0".repeat(64) };
    case "ticket.started":
      return { ordinal: 0, grantId: "g1" };
    case "run.complete":
      return { tickets: 2 };
    case "run.stopped":
      return { actor: "local:test" };
    case "run.failed":
      return { reason: "The scoping ticket was lost" };
    default:
      return { ordinal: 0, seshId: "s1", turnKey: "t1", grantId: "g1" };
  }
}

test("CON-17: the sizing line carries the numbers code chose", () => {
  const said = textOf(narrate([event("run.sized", { envelope, refused: [] })]));
  assert.match(said, /medium feature work at medium risk/);
  assert.match(said, new RegExp(`${envelope.maxTickets} tickets?`));
  assert.match(said, new RegExp(`${envelope.runMinutes} minutes`));
  // The roles are named in words a person uses, not role ids.
  assert.match(said, /reviewer/);
  assert.doesNotMatch(said, /\btech-lead\b/);
});

test("CON-17: a role the person asked for and cannot have is said out loud", () => {
  // The failure the screenshots showed, from the other end: the reason reaches
  // the person verbatim rather than the role being quietly swapped.
  const { refused } = honourRoles(["designer"], envelope);
  assert.equal(refused.length, 1);
  const said = textOf(narrate([event("run.sized", { envelope, refused })]));
  assert.match(said, /You asked for designer\./);
  assert.ok(
    said.includes(refused[0].because),
    "the reason is relayed, not paraphrased",
  );
});

test("CON-17: escalation says so, and says what caused it", () => {
  const moved = envelopeFor(
    parseSizeProposal({ size: "small", risk: "low", category: "feature" }),
    "Change how payments are authorized",
  );
  const said = textOf(narrate([event("run.sized", { envelope: moved })]));
  assert.match(said, /I moved it up from small/);
  assert.match(said, /payments/);
});

test("CON-17: tickets are named, and where they came from", () => {
  const tickets = [
    { ordinal: 0, title: "The notes file says DONE" },
    { ordinal: 1, title: "The notes are shown as finished" },
  ];
  const fromPrd = textOf(
    narrate([event("tickets.derived", { tickets, from: "prd" })]),
  );
  assert.match(
    fromPrd,
    /2 tickets out of the specification's own numbered checks/,
  );
  assert.match(
    fromPrd,
    /"The notes file says DONE" and "The notes are shown as finished"/,
  );

  const fromAsk = textOf(
    narrate([
      event("tickets.derived", {
        tickets: tickets.slice(0, 1),
        from: "intake",
      }),
    ]),
  );
  assert.match(fromAsk, /1 ticket from the request/);
});

test("CON-17: a ticket is called by its name in every later line", () => {
  const said = narrate([
    event("tickets.derived", {
      tickets: [
        { ordinal: 0, title: "First thing" },
        { ordinal: 1, title: "Second thing" },
      ],
      from: "prd",
    }),
    event("run.approved", { tickets: [1] }),
    event("ticket.started", { ordinal: 1 }),
  ]);
  const text = textOf(said);
  assert.match(text, /You approved "Second thing"\./);
  assert.match(text, /"Second thing" is running\./);
  // And the one that was not approved is not claimed to be running.
  assert.doesNotMatch(text, /"First thing" is running/);
});

test("CON-17: a refusal stays in the account a later success cannot erase", () => {
  const said = narrate([
    event("prd.rejected", {
      problems: [
        { code: "no_flows", detail: "There are no flows." },
        { code: "no_user_stories", detail: "There are no stories." },
      ],
    }),
    event("prd.accepted", { title: "Notes", checks: 3 }),
  ]);
  assert.equal(said.length, 2);
  assert.equal(said[0].type, "prd.rejected");
  // Order is the record's order, and the record is append-only. The refusal
  // comes first and stays there.
  assert.match(said[0].text, /There are no flows\. There are no stories\./);
  assert.match(said[1].text, /3 acceptance checks/);
});

test("CON-17: nothing is said that the payload does not carry", () => {
  // An event recorded with nothing in it produces no line rather than a
  // sentence with a blank or a zero in it.
  const bare = narrate(
    runEventTypes.map((type) => event(type)).concat([event("unknown.thing")]),
  );
  for (const line of bare) {
    assert.doesNotMatch(line.text, /undefined|null|NaN|""/, line.text);
    assert.doesNotMatch(line.text, /\bat most 0\b/, line.text);
  }
  // And a type nobody declared is dropped, never guessed at.
  assert.equal(
    bare.filter((line) => String(line.type) === "unknown.thing").length,
    0,
  );
});

test("CON-17: the narration module cannot reach model output", () => {
  // The rule this row exists to keep: event text is built from records, never
  // from model output. Asserted against the source, because a narration that
  // drifted into paraphrasing a reply would still read perfectly well.
  const source = readFileSync(
    new URL("../packages/runtime/src/conductor/narration.ts", import.meta.url),
    "utf8",
  );
  const imports = [...source.matchAll(/^import[\s\S]*?from "(.*?)";$/gm)].map(
    (found) => found[1],
  );
  // Two modules, both of them declarations: the role catalogue and the sizing
  // table. Nothing that runs a turn, reads a transcript or touches a provider
  // is reachable from here.
  assert.deepEqual(imports.sort(), ["./roles.ts", "./sizing.ts"]);

  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  // And no payload field that holds what a model said is read, under any of
  // the names the records use for one.
  for (const field of ["reply", "said", "text", "prompt", "detail"])
    assert.ok(
      !new RegExp(`payload\\.${field}\\b`).test(code),
      `narration.ts reads payload.${field}`,
    );
});

test("CON-17: progress is the present tense, from the team's own projection", () => {
  const said = progressLine("Finish the notes", "running", [
    { role: "backend", state: "verified" },
    { role: "reviewer", state: "running" },
  ]);
  assert.match(said, /"Finish the notes" is running/);
  assert.match(said, /1 of 2 tasks verified/);
  assert.match(said, /reviewer working/);

  // Nothing working, and it says how far it got rather than implying movement.
  const idle = progressLine("Finish the notes", "blocked", [
    { role: "backend", state: "failed" },
  ]);
  assert.match(idle, /is blocked: 0 of 1 task verified\./);
});

test("CON-17: lists read the way a person reads them", () => {
  assert.equal(sentenceList([]), "");
  assert.equal(sentenceList(["one"]), "one");
  assert.equal(sentenceList(["one", "two"]), "one and two");
  assert.equal(sentenceList(["one", "two", "three"]), "one, two and three");
});
