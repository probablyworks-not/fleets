// B5-10 controlled pilot comparison. Every figure comes from a real SQLite
// store and a real content-addressed body store; nothing is mocked or invented.
//
// SCOPE, STATED UP FRONT: three of B5-10's four recorded dependencies are unmet
// (B5-04 TODO, B5-09 TODO, both chaining to the blocked B4-07), so no agent can
// be run. This harness therefore measures **context selection**, not task
// outcomes. Pass rate, corrections, time and usage are declared missing in
// `missingMetrics` and are never estimated. See tests/B5-10.md.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { contextService, memoryService, seshService } from "@flock/domain";
import type { MemoryScope } from "@flock/domain";
import {
  openStore,
  sqliteContext,
  sqliteMemory,
  sqliteSeshes,
} from "@flock/store";
import { pilots, proposalFor } from "./pilots/fixtures.ts";
import type { Pilot } from "./pilots/fixtures.ts";
import {
  missingMetrics,
  renderScorecard,
  scoreArm,
} from "./pilots/scorecard.ts";
import type { PilotScore } from "./pilots/scorecard.ts";

const clock = () => new Date("2026-12-28T12:00:00Z");

function harness(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-pilot-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const objects = join(dir, "memory-objects");
  mkdirSync(objects, { mode: 0o700 });
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  let ids = 0;
  const nextId = () => `pilot-${String(++ids).padStart(4, "0")}`;
  const records = sqliteMemory(db, objects);
  const memory = memoryService(records, () => true, clock, nextId);
  const context = contextService(
    sqliteContext(db),
    records,
    () => true,
    clock,
    nextId,
  );
  return { dir, db, objects, memory, context };
}

/**
 * Seeds one pilot's memory at every disposition and returns the handle map.
 * The dispositions are reached through the real service, so a "rejected" or
 * "superseded" memory is genuinely in that state rather than merely labelled.
 */
function seed(
  pilot: Pilot,
  memory: ReturnType<typeof memoryService>,
  scope: MemoryScope,
  foreignScope: MemoryScope,
) {
  const handleOf = new Map<string, string>();
  for (const fixture of pilot.memories) {
    const target = fixture.disposition === "foreign" ? foreignScope : scope;
    const record = memory.propose(
      "pilot",
      target,
      fixture.kind,
      proposalFor(fixture),
    );
    const id = record.entry.memoryId;
    handleOf.set(id, fixture.handle);
    const approve = () =>
      memory.decide("pilot", target, id, 1, "approved", record.revision.digest);
    switch (fixture.disposition) {
      case "candidate":
        break;
      case "rejected":
        memory.decide(
          "pilot",
          target,
          id,
          1,
          "rejected",
          record.revision.digest,
        );
        break;
      case "approved":
      case "foreign":
        approve();
        break;
      case "revoked":
        approve();
        memory.revoke("pilot", target, id, 1, "withdrawn by the pilot fixture");
        break;
      case "expired":
        approve();
        memory.expire("pilot", target, id, 1);
        break;
      case "superseded": {
        approve();
        // Supersession needs a successor, which is itself approved knowledge on
        // a different subject so it cannot pollute the pilot's expectations.
        const successor = memory.propose("pilot", target, fixture.kind, {
          ...proposalFor(fixture),
          subject: `${fixture.subject}-successor`,
          content: {
            title: `${fixture.title} (superseding record)`,
            summary: "The record that replaced the superseded one.",
            body: "This record exists only to give the superseded entry a successor.",
            details: {},
          },
          applicability: [],
          tags: [],
        });
        memory.decide(
          "pilot",
          target,
          successor.entry.memoryId,
          1,
          "approved",
          successor.revision.digest,
        );
        handleOf.set(successor.entry.memoryId, `${fixture.handle}-successor`);
        memory.supersede(
          "pilot",
          target,
          id,
          1,
          successor.entry.memoryId,
          "replaced by the successor record",
        );
        break;
      }
    }
  }
  return handleOf;
}

function runPilot(t: TestContext, pilot: Pilot): PilotScore {
  const { db, memory, context } = harness(t);
  db.exec(
    `INSERT INTO projects (id, canonical_root) VALUES
       ('${pilot.id}', '/synthetic/${pilot.id}'),
       ('${pilot.id}-other', '/synthetic/${pilot.id}-other'),
       ('${pilot.id}-cold', '/synthetic/${pilot.id}-cold')`,
  );
  // A Sesh exists so the fixture matches the shape a real task would run in.
  seshService(sqliteSeshes(db), () => `${pilot.id}-sesh`, clock).register(
    pilot.id,
    pilot.label,
  );
  const scope: MemoryScope = { kind: "project", projectId: pilot.id };
  const foreignScope: MemoryScope = {
    kind: "project",
    projectId: `${pilot.id}-other`,
  };
  const handleOf = seed(pilot, memory, scope, foreignScope);

  const request = {
    scope,
    task: pilot.task,
    query: pilot.query,
    budgetBytes: pilot.budgetBytes,
    maxItems: pilot.maxItems,
  };
  const withMemory = context.assemble("pilot", request);

  // The control arm: the same task in a project with no memory at all, which is
  // exactly what a cold Sesh gets today. Same task, same budget, same criteria.
  // It is a third, genuinely empty project — not the one holding the foreign
  // decoys, or the control would not be empty and the comparison would be void.
  const coldScope: MemoryScope = {
    kind: "project",
    projectId: `${pilot.id}-cold`,
  };
  const cold = context.assemble("pilot", { ...request, scope: coldScope });

  return Object.freeze({
    pilotId: pilot.id,
    label: pilot.label,
    failureClass: pilot.failureClass,
    memory: scoreArm(
      "memory",
      withMemory,
      handleOf,
      pilot.required,
      pilot.excluded,
    ),
    cold: scoreArm("cold", cold, handleOf, pilot.required, pilot.excluded),
    selectionCorrect:
      scoreArm("memory", withMemory, handleOf, pilot.required, pilot.excluded)
        .requiredMissing.length === 0 &&
      scoreArm("memory", withMemory, handleOf, pilot.required, pilot.excluded)
        .leaked.length === 0,
  });
}

const collected: PilotScore[] = [];

for (const pilot of pilots) {
  test(`pilot ${pilot.id}: required knowledge reaches the task and nothing else does`, (t) => {
    const score = runPilot(t, pilot);
    collected.push(score);

    assert.deepEqual(
      score.memory.requiredMissing,
      [],
      `${pilot.id}: approved knowledge that would have prevented the recorded failure must reach the task`,
    );
    assert.deepEqual(
      score.memory.leaked,
      [],
      `${pilot.id}: candidate, rejected, superseded, revoked, expired, foreign or conflicted knowledge must never reach the task`,
    );
    // The control arm must find nothing, or the comparison means nothing.
    assert.equal(
      score.cold.requiredPresent.length,
      0,
      `${pilot.id}: the cold arm must carry none of the required knowledge`,
    );
    assert.equal(
      score.cold.items,
      0,
      `${pilot.id}: the cold arm must be empty`,
    );
    assert.ok(
      score.memory.usedBytes <= score.memory.budgetBytes,
      `${pilot.id}: the pack must respect its budget`,
    );
  });
}

// The VC Analyst pilot exists to prove the conflict path specifically: two
// equal-authority decisions about the same subject must both be withheld.
test("pilot vcanalyst withholds both sides of an unresolved conflict", (t) => {
  const score = runPilot(t, pilots.find((p) => p.id === "vcanalyst")!);
  assert.deepEqual(
    score.memory.withheldConflicts,
    ["conflict-left", "conflict-right"],
    "neither competing threshold may be chosen for the task",
  );
  assert.equal(score.memory.omissionsByReason.unresolved_conflict, 2);
  assert.deepEqual(score.memory.requiredPresent, ["numeric-prefix"]);
});

// Notlinear runs on a deliberately small budget, because its recorded failure
// was unbounded context. The pack must stay inside it and say what it dropped.
test("pilot notlinear respects a small budget and reports what it dropped", (t) => {
  const score = runPilot(t, pilots.find((p) => p.id === "notlinear")!);
  assert.equal(score.memory.budgetBytes, 2048);
  assert.ok(score.memory.usedBytes <= 2048);
  assert.deepEqual(score.memory.requiredMissing, []);
  const omitted = Object.keys(score.memory.omissionsByReason);
  for (const reason of omitted) {
    assert.ok(
      [
        "budget_exhausted",
        "limit_reached",
        "unresolved_conflict",
        "body_unreadable",
      ].includes(reason),
      `every omission must carry a known reason, got ${reason}`,
    );
  }
});

// The scorecard is written from the measured runs, not composed by hand.
test("the pilot scorecard is produced from measured runs and declares its gaps", (t) => {
  const scores = pilots.map((pilot) => runPilot(t, pilot));
  const table = renderScorecard(scores);
  assert.match(table, /\| Pilot \|/);
  for (const pilot of pilots) {
    assert.match(table, new RegExp(`\\| ${pilot.id} \\|`));
  }
  // Every unmeasurable metric must be named in the output, so a reader cannot
  // mistake a selection result for an outcome result.
  assert.equal(missingMetrics.length, 4);
  for (const missing of missingMetrics) {
    assert.ok(
      table.includes(missing.metric),
      `the scorecard must declare "${missing.metric}" as missing`,
    );
  }
  assert.ok(
    !/saving|faster|improvement|%/i.test(table),
    "the scorecard must not state a saving or an improvement it did not measure",
  );
  writeFileSync(
    join(process.env.FLOCK_PILOT_OUT ?? tmpdir(), "pilot-scorecard.md"),
    table,
    "utf8",
  );
  assert.equal(
    scores.every((score) => score.selectionCorrect),
    true,
    "every pilot must select correctly",
  );
});
