// CON-09 — the sizing table. Pure declarations, so every assertion is about
// what code decides a size is allowed to cost. The row exists because the
// person asked not to be made to type numbers: the Conductor judges how big
// the work is, and nothing it says becomes a budget.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  envelopeFor,
  higherRisk,
  maxTeamTasks,
  oneSizeUp,
  parseSizeProposal,
  rolesForRisk,
  sensitiveAreas,
  sensitiveAreasIn,
  sizeBudgets,
  sizingQuestion,
  templateCatalogue,
  templateIds,
  validateRoleSelection,
  workSizes,
  type SizeProposal,
  type WorkSize,
} from "@flock/runtime";
import { repairsPerTask, runMinutes } from "../apps/cli/src/conductor-team.ts";

const risks = ["low", "medium", "high"] as const;

const propose = (over: Partial<SizeProposal> = {}): SizeProposal => ({
  size: "medium",
  risk: "medium",
  category: "feature",
  ...over,
});

test("CON-09: the numbers live in one table and nowhere else", () => {
  // The three literals this row replaced. Today's live values are the medium
  // row, so the app's behaviour is unchanged and no earlier evidence is stale;
  // what changed is that there is one declaration instead of three.
  assert.equal(runMinutes, sizeBudgets.medium.runMinutes);
  assert.equal(repairsPerTask, sizeBudgets.medium.repairsPerTask);
  assert.equal(maxTeamTasks, sizeBudgets.medium.maxTeamTasks);
  assert.equal(runMinutes, 30);
  assert.equal(repairsPerTask, 1);
  assert.equal(maxTeamTasks, 4);
});

test("CON-09: every size declares a whole row, and bigger never buys less", () => {
  assert.deepEqual([...workSizes], ["small", "medium", "large"]);
  let previous: (typeof sizeBudgets)[WorkSize] | null = null;
  for (const size of workSizes) {
    const budget = sizeBudgets[size];
    for (const field of [
      "runMinutes",
      "repairsPerTask",
      "maxTickets",
      "maxTeamTasks",
    ] as const)
      assert.ok(
        Number.isInteger(budget[field]) && budget[field] > 0,
        `${size}.${field}`,
      );
    assert.ok(risks.includes(budget.riskFloor), size);
    if (previous) {
      // Monotone where it is meaningful: a larger size never shortens a run,
      // cuts a repair, allows fewer tickets or lowers the floor under risk.
      assert.ok(budget.runMinutes >= previous.runMinutes, size);
      assert.ok(budget.repairsPerTask >= previous.repairsPerTask, size);
      assert.ok(budget.maxTickets >= previous.maxTickets, size);
      assert.ok(
        risks.indexOf(budget.riskFloor) >= risks.indexOf(previous.riskFloor),
        size,
      );
    }
    previous = budget;
  }
  // Small buys no specification; anything larger does.
  assert.equal(sizeBudgets.small.prd, false);
  assert.equal(sizeBudgets.medium.prd, true);
  assert.equal(sizeBudgets.large.prd, true);
});

test("CON-09: the Conductor names no number that becomes a budget", () => {
  const greedy = parseSizeProposal({
    size: "small",
    risk: "low",
    category: "quick",
    runMinutes: 600,
    repairsPerTask: 99,
    maxTickets: 50,
    maxTeamTasks: 20,
  });
  // The three words survive; everything else is gone before it is read.
  assert.deepEqual(greedy, { size: "small", risk: "low", category: "quick" });
  assert.ok(!Object.hasOwn(greedy, "runMinutes"));

  const envelope = envelopeFor(greedy, "rename a label");
  assert.equal(envelope.runMinutes, sizeBudgets.small.runMinutes);
  assert.equal(envelope.repairsPerTask, sizeBudgets.small.repairsPerTask);
  assert.equal(envelope.maxTickets, sizeBudgets.small.maxTickets);
  assert.equal(envelope.maxTeamTasks, sizeBudgets.small.maxTeamTasks);
});

test("CON-09: an unreadable proposal falls back to the more careful option", () => {
  for (const nonsense of [
    undefined,
    null,
    "medium",
    [],
    42,
    { size: "enormous", risk: "none", category: "astrology" },
  ]) {
    const parsed = parseSizeProposal(nonsense);
    assert.equal(parsed.size, "medium", JSON.stringify(nonsense));
    assert.equal(parsed.category, "feature", JSON.stringify(nonsense));
    // Not "low": a malformed reply must not buy a thinner team than a readable
    // one. The fallback risk is the size's own floor.
    assert.equal(parsed.risk, sizeBudgets.medium.riskFloor);
  }
  // A readable size with an unreadable risk still gets that size's floor.
  assert.equal(
    parseSizeProposal({ size: "large", risk: "whatever", category: "bug" })
      .risk,
    sizeBudgets.large.riskFloor,
  );
});

test("CON-09: the risk floor raises and never lowers", () => {
  // The Conductor may be more careful than the table asks.
  assert.equal(
    envelopeFor(propose({ size: "small", risk: "high" }), "").risk,
    "high",
  );
  // It may not be less careful.
  assert.equal(
    envelopeFor(propose({ size: "large", risk: "low" }), "").risk,
    "high",
  );
  assert.equal(
    envelopeFor(propose({ size: "medium", risk: "low" }), "").risk,
    "medium",
  );
  assert.equal(higherRisk("low", "high"), "high");
  assert.equal(higherRisk("high", "low"), "high");
  assert.equal(higherRisk("medium", "medium"), "medium");
});

test("CON-09: sensitive work moves up one size, and says why", () => {
  const plain = envelopeFor(
    propose({ size: "small" }),
    "rename the export button",
  );
  assert.equal(plain.size, "small");
  assert.deepEqual(plain.escalatedBy, []);
  assert.equal(plain.proposedSize, "small");

  const risky = envelopeFor(
    propose({ size: "small", risk: "low", category: "quick" }),
    "let people sign in with a password",
  );
  assert.equal(risky.proposedSize, "small");
  assert.equal(risky.size, "medium", "one size up");
  assert.deepEqual(risky.escalatedBy, ["authentication"]);
  // The budget that follows is the new size's, and the floor came with it.
  assert.equal(risky.runMinutes, sizeBudgets.medium.runMinutes);
  assert.equal(risky.risk, "medium");

  // More than one area is named, in declaration order, and still moves one.
  const both = envelopeFor(
    propose({ size: "small" }),
    "add a refund flow and an alter table for the new column",
  );
  assert.deepEqual(both.escalatedBy, ["payments", "data migration"]);
  assert.equal(both.size, "medium");

  // Large has nowhere above it: the size holds, the reason is still reported.
  const top = envelopeFor(
    propose({ size: "large" }),
    "rework the billing schema migration",
  );
  assert.equal(top.size, "large");
  assert.deepEqual(top.escalatedBy, ["payments", "data migration"]);
  assert.equal(oneSizeUp("large"), "large");
  assert.equal(oneSizeUp("small"), "medium");
});

test("CON-09: a sensitive area is a word, not a substring", () => {
  for (const innocent of [
    "fix the authorship byline",
    "the paymentless tier",
    "migrational concerns", // not a declared word
    "repriced nothing",
  ])
    assert.deepEqual(sensitiveAreasIn(innocent), [], innocent);
  for (const { area, pattern } of sensitiveAreas)
    assert.ok(pattern.flags.includes("i"), `${area} must ignore case`);
  assert.deepEqual(sensitiveAreasIn("Add OAuth"), ["authentication"]);
  assert.deepEqual(sensitiveAreasIn(""), []);
});

test("CON-09: the category picks the template, the size picks the budget", () => {
  // A bug is a bug at any size.
  for (const size of workSizes)
    assert.equal(
      envelopeFor(propose({ size, category: "bug" }), "").template,
      "bug",
    );
  // And the same category at two sizes costs differently.
  const small = envelopeFor(propose({ size: "small", category: "bug" }), "");
  const large = envelopeFor(propose({ size: "large", category: "bug" }), "");
  assert.ok(large.runMinutes > small.runMinutes);
  assert.ok(large.maxTickets > small.maxTickets);
});

test("CON-09: a specification needs both the size and someone who may write one", () => {
  // Both conditions, each from one place.
  assert.equal(
    envelopeFor(propose({ size: "medium", category: "feature" }), "").prd,
    true,
  );
  assert.equal(
    envelopeFor(propose({ size: "small", category: "feature" }), "").prd,
    false,
  );
  for (const category of ["quick", "bug", "data-batch"] as const) {
    assert.ok(
      !templateCatalogue[category].roles.includes("pm"),
      `${category} staffs no pm`,
    );
    assert.equal(
      envelopeFor(propose({ size: "large", category }), "").prd,
      false,
      category,
    );
  }
});

test("CON-09: the selection is the template's own, at the floor-raised risk", () => {
  for (const category of templateIds)
    for (const size of workSizes) {
      const envelope = envelopeFor(
        propose({ size, risk: "low", category }),
        "",
      );
      assert.deepEqual(
        [...envelope.roles],
        [...rolesForRisk(templateCatalogue[category], envelope.risk)],
        `${category}/${size}`,
      );
      // Every envelope this table can produce is a selection the independence
      // rule accepts. This is the guard that matters: sizing must not be a
      // route to a team with a writer and no assessor.
      assert.doesNotThrow(
        () =>
          validateRoleSelection({
            template: category,
            assignments: envelope.roles.map((role) => ({ role, scope: [] })),
          }),
        `${category}/${size}`,
      );
    }
});

test("CON-09: the Conductor is asked only for the three words", () => {
  const asked = sizingQuestion();
  for (const word of [...workSizes, ...risks, ...templateIds])
    assert.ok(asked.includes(word), word);
  assert.match(asked, /Name no numbers/);
  assert.match(asked, /authentication, payments or a data migration/);
  // No number the model could read as a budget it may set.
  assert.ok(
    !/\b(20|30|45|600)\b/.test(asked),
    "the question names no minutes or counts",
  );
});
