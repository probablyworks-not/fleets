// CON-10 — the one thing a person approves. Pure functions, so these
// assertions are about what consent is taken over and what the person is told
// before giving it. The screenshots this work started from showed a Conductor
// that substituted roles without saying so and then asked for four separate
// clicks; both of those are what these tests pin down.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  envelopeFor,
  honourRoles,
  renderSummary,
  roleCatalogue,
  runDigest,
  templateCatalogue,
  type Envelope,
  type RunSummary,
  type SummaryTicket,
} from "@flock/runtime";

const envelope = (
  over: Partial<{
    size: "small" | "medium" | "large";
    risk: "low" | "medium" | "high";
    category: keyof typeof templateCatalogue;
  }> = {},
): Envelope =>
  envelopeFor(
    {
      size: over.size ?? "medium",
      risk: over.risk ?? "medium",
      category: (over.category ?? "feature") as never,
    },
    "",
  );

const ticket = (over: Partial<SummaryTicket> = {}): SummaryTicket => ({
  ordinal: 0,
  title: "Serialise to SRT",
  seshId: "sesh-1",
  doneWhen: ["1. A reference parser accepts the file"],
  roles: ["backend", "reviewer"],
  check: "A reference parser accepts the file",
  writes: ["src/export.ts"],
  ...over,
});

const summary = (over: Partial<RunSummary> = {}): RunSummary => ({
  ask: "Let people export subtitles as SRT",
  envelope: envelope(),
  prd: {
    path: "docs/prd/caption-export.md",
    revision: 1,
    title: "Caption export",
  },
  tickets: [ticket()],
  refusedRoles: [],
  addedRoles: [],
  ...over,
});

test("CON-10: a role the person named is staffed, not substituted", () => {
  // The exact ask from the screenshots: the PM scopes it, the coding agent
  // builds it. Before CON-06 the pm could not be staffed at all and the model
  // quietly returned a tech lead instead.
  const { roles, refused } = honourRoles(["pm", "backend"], envelope());
  assert.deepEqual(refused, []);
  assert.ok(roles.includes("pm"), "the pm is staffed");
  assert.ok(roles.includes("backend"), "so is the engineer");
  assert.ok(
    !roles.includes("tech-lead"),
    "and nothing was substituted for them",
  );
});

test("CON-10: a role that cannot do the job is refused out loud", () => {
  // `bug` work staffs no designer. The point is not the refusal, it is that
  // the person is told, with the kind of work named and somewhere to go.
  const { roles, refused } = honourRoles(
    ["design"],
    envelope({ category: "bug" }),
  );
  assert.equal(refused.length, 1);
  assert.equal(refused[0].role, "design");
  assert.match(refused[0].because, /Designer is not part of Bug work/);
  assert.match(refused[0].because, /Ask for design work instead/);
  assert.ok(!roles.includes("design"));
});

test("CON-10: a role that does not exist is said to not exist", () => {
  const { refused } = honourRoles(["astrologer"], envelope());
  assert.equal(refused.length, 1);
  assert.match(refused[0].because, /There is no "astrologer" role/);
  // And it lists what does exist, so the next ask can be right.
  for (const role of Object.keys(roleCatalogue))
    assert.ok(refused[0].because.includes(role), role);
});

test("CON-10: an assessor nobody asked for is added, and declared", () => {
  const { roles, added } = honourRoles(["backend"], envelope());
  const assessors = added.filter(
    (entry) => !roleCatalogue[entry.role].mayWrite,
  );
  assert.ok(assessors.length > 0, "independence is not optional");
  for (const entry of assessors) {
    assert.ok(roles.includes(entry.role));
    // Read as a rule, not as the Conductor padding the team.
    assert.match(entry.because, /never writes any of it/);
  }
  // Nothing the person named is reported as added.
  assert.ok(!added.some((entry) => entry.role === "backend"));
});

test("CON-10: asking for a role adds it even below the template's minimum", () => {
  // `feature` at low risk staffs backend and qa. A person who asks for the
  // documentation role gets it: asking is itself a reason, and refusing it
  // silently is the behaviour this row exists to remove.
  const low = envelope({ risk: "low", size: "small", category: "feature" });
  assert.ok(!low.roles.includes("docs"), "not staffed by default");
  const { roles, refused } = honourRoles(["docs"], low);
  assert.deepEqual(refused, []);
  assert.ok(roles.includes("docs"));
});

test("CON-10: roles come back in the order the work runs", () => {
  const { roles } = honourRoles(["reviewer", "pm", "backend"], envelope());
  const order = templateCatalogue.feature.roles;
  const positions = roles.map((role) => order.indexOf(role));
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
    "the summary reads the way the work happens",
  );
});

test("CON-10: one approval covers everything that could change the work", () => {
  const base = summary();
  const digest = runDigest(base);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(runDigest(summary()), digest, "the same plan digests the same");

  // Each of these is a different piece of work, and must be a different
  // digest: approving one must never authorize another.
  const changed: readonly [string, RunSummary][] = [
    ["the ask", summary({ ask: "something else" })],
    ["the budget", summary({ envelope: envelope({ size: "large" }) })],
    [
      "the specification revision",
      summary({
        prd: {
          path: "docs/prd/caption-export.md",
          revision: 2,
          title: "Caption export",
        },
      }),
    ],
    ["no specification at all", summary({ prd: null })],
    ["a ticket's title", summary({ tickets: [ticket({ title: "Other" })] })],
    [
      "a ticket's criteria",
      summary({ tickets: [ticket({ doneWhen: ["1. Something weaker"] })] }),
    ],
    [
      "who works on it",
      summary({ tickets: [ticket({ roles: ["fullstack", "reviewer"] })] }),
    ],
    [
      "what proves it done",
      summary({ tickets: [ticket({ check: "Something else entirely" })] }),
    ],
    [
      "what it may write",
      summary({ tickets: [ticket({ writes: ["src/", "secrets/"] })] }),
    ],
    [
      "how many tickets",
      summary({ tickets: [ticket(), ticket({ ordinal: 1, title: "Second" })] }),
    ],
    [
      "which Session it is",
      summary({ tickets: [ticket({ seshId: "sesh-2" })] }),
    ],
  ];
  for (const [what, other] of changed)
    assert.notEqual(runDigest(other), digest, `${what} must change the digest`);
});

test("CON-10: the summary says what was decided, in the person's terms", () => {
  const text = renderSummary(
    summary({
      tickets: [
        ticket(),
        ticket({
          ordinal: 1,
          title: "Export menu",
          roles: ["frontend", "reviewer"],
        }),
      ],
      refusedRoles: [
        { role: "design", because: "Designer is not part of it." },
      ],
      addedRoles: [{ role: "reviewer", because: "Reviewer judges the work." }],
    }),
  );
  assert.match(text, /I read this as medium feature work at medium risk/);
  assert.match(text, /docs\/prd\/caption-export\.md/);
  assert.match(text, /revision 1/);
  assert.match(text, /2 tickets, in this order:/);
  assert.match(text, /1\. Serialise to SRT — Backend engineer, then Reviewer/);
  assert.match(text, /2\. Export menu — Frontend engineer, then Reviewer/);
  assert.match(text, /You asked for design\./);
  assert.match(text, /I added Reviewer\./);
  assert.match(text, /30 minutes and one repair/);
  assert.match(text, /Nothing is merged into your checkout/);
  // One consent, covering all of it, or one ticket at a time — both, because
  // the person asked for both.
  assert.match(text, /run all of it without asking again, or approve one/);
});

test("CON-10: an escalation is stated, never applied quietly", () => {
  const moved = envelopeFor(
    { size: "small", risk: "low", category: "feature" },
    "let people sign in, and take a payment for the export",
  );
  const text = renderSummary(summary({ envelope: moved, prd: null }));
  assert.match(text, /I moved it up from small/);
  assert.match(text, /authentication and payments/);

  // "pay" alone is not "payment": the match is on whole words, so a near miss
  // does not quietly double somebody's budget.
  const notMoved = envelopeFor(
    { size: "small", risk: "low", category: "feature" },
    "let people sign in and pay",
  );
  assert.deepEqual(notMoved.escalatedBy, ["authentication"]);
  // And the size it was moved to is what the rest of the card reports.
  assert.match(text, /I read this as medium/);
});

test("CON-10: a small run says why there is no specification", () => {
  const text = renderSummary(
    summary({ envelope: envelope({ size: "small" }), prd: null }),
  );
  assert.match(text, /small enough to build without writing a specification/);
  assert.ok(!text.includes("product manager wrote"));
});

test("CON-10: an unplanned check is admitted, not glossed", () => {
  const text = renderSummary(summary({ tickets: [ticket({ check: null })] }));
  assert.match(text, /No check planned yet\./);
});
