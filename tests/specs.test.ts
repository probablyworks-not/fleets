// B5-08 delta specifications. Every assertion reads actual persisted state from
// a real SQLite store; nothing here is mocked UI data.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { SpecError, specService } from "@flock/domain";
import type { SpecAction, SpecDeltaInput } from "@flock/domain";
import { openStore, schemaVersion, sqliteSpecs } from "@flock/store";

const fixedClock = () => new Date("2026-12-28T12:00:00Z");

/** A reviewer may decide; an author may only propose and read. */
const authority = (actor: string, projectId: string, action: SpecAction) =>
  (actor === "reviewer" && projectId === "project") ||
  (actor === "author" &&
    projectId === "project" &&
    action !== "decide" &&
    action !== "define") ||
  (actor === "foreign-reviewer" && projectId === "foreign");

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-specs-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('foreign', '/foreign')",
  );
  let counter = 0;
  const specs = specService(
    sqliteSpecs(db),
    authority,
    fixedClock,
    () => `change-${String(++counter).padStart(3, "0")}`,
  );
  return { dir, db, specs };
}

function addition(
  requirementId: string,
  statement: string,
  extra: Partial<SpecDeltaInput> = {},
): SpecDeltaInput {
  return {
    operation: "add",
    requirementId,
    statement,
    rationale: `Why ${requirementId} exists.`,
    ...extra,
  };
}

/** Propose and accept in one step; returns the resulting version number. */
function accept(
  specs: ReturnType<typeof specService>,
  specId: string,
  deltas: readonly SpecDeltaInput[],
  title = "A change",
): number {
  const proposed = specs.propose("author", "project", specId, {
    title,
    rationale: "Because the behaviour is required.",
    deltas,
  });
  const decided = specs.decide(
    "reviewer",
    "project",
    proposed.change.changeId,
    "accepted",
    proposed.change.digest,
  );
  const version = decided.decision?.resultingVersion;
  assert.ok(typeof version === "number");
  return version;
}

// 1. The migration lands without renumbering and the tables are STRICT.
test("spec schema is appended without renumbering", (t) => {
  const { db } = openFixture(t);
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  for (const earlier of ["memories", "memory_search", "context_packs"]) {
    assert.ok(
      db.prepare("SELECT 1 FROM sqlite_schema WHERE name = ?").get(earlier),
      `${earlier} must survive the new migration`,
    );
  }
  for (const table of [
    "specs",
    "spec_versions",
    "spec_requirements",
    "spec_changes",
    "spec_change_deltas",
    "spec_change_decisions",
    "spec_requirement_scenarios",
    "spec_change_delta_scenarios",
  ]) {
    const row = db
      .prepare("SELECT sql FROM sqlite_schema WHERE name = ?")
      .get(table);
    assert.ok(row, `${table} must exist`);
    assert.match(String(row?.sql), /STRICT/, `${table} must be STRICT`);
  }
});

// 2. A spec starts empty: a proposed requirement is not an accepted one.
test("a proposed requirement is not part of the specification", (t) => {
  const { specs, db } = openFixture(t);
  const defined = specs.define("reviewer", "project", "import", "Import rules");
  assert.equal(defined.version.version, 0);
  assert.deepEqual(defined.requirements, []);

  const proposed = specs.propose("author", "project", "import", {
    title: "Require dry-run",
    rationale: "A real import must never be the first run.",
    deltas: [addition("R-1", "The importer MUST support a dry run.")],
  });
  assert.equal(proposed.change.status, "proposed");
  assert.equal(proposed.decision, null);

  // The accepted spec has not moved.
  const current = specs.get("reviewer", "project", "import");
  assert.equal(current.version.version, 0);
  assert.deepEqual(current.requirements, []);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM spec_requirements").get()?.n,
    0,
    "a proposal writes no requirement row",
  );
  assert.match(
    specs.render("reviewer", "project", "import"),
    /No accepted requirements yet/,
  );
});

// 3. Accepting a change appends a new version holding the whole result.
test("accepting a change appends an immutable version", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const version = accept(specs, "import", [
    addition("R-1", "The importer MUST support a dry run.", {
      contractId: "contract-1",
      checkId: "check-1",
    }),
    addition("R-2", "The importer MUST report rejected rows."),
  ]);
  assert.equal(version, 1);

  const current = specs.get("reviewer", "project", "import");
  assert.equal(current.version.version, 1);
  assert.equal(current.version.requirementCount, 2);
  assert.deepEqual(
    current.requirements.map((requirement) => requirement.requirementId),
    ["R-1", "R-2"],
  );
  assert.equal(current.requirements[0]?.contractId, "contract-1");
  assert.equal(current.requirements[0]?.checkId, "check-1");
  assert.equal(
    specs.verify("reviewer", "project", "import").intact,
    true,
    "a version must verify against its own digest",
  );

  // Version 0 is still readable exactly as it was: history is never rewritten.
  assert.deepEqual(
    specs.get("reviewer", "project", "import", 0).requirements,
    [],
  );
  assert.deepEqual(
    specs.history("reviewer", "project", "import").map((v) => v.version),
    [0, 1],
  );

  // And a stored version cannot be edited or deleted in place.
  assert.throws(
    () => db.prepare("UPDATE spec_versions SET summary = 'x'").run(),
    /immutable/,
  );
  assert.throws(
    () => db.prepare("DELETE FROM spec_requirements").run(),
    /immutable/,
  );
});

// 4. A rejected change never becomes part of the spec.
test("a rejected change leaves the specification untouched", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const proposed = specs.propose("author", "project", "import", {
    title: "Drop validation",
    rationale: "Proposed and then declined.",
    deltas: [addition("R-9", "Validation MAY be skipped.")],
  });
  const decided = specs.decide(
    "reviewer",
    "project",
    proposed.change.changeId,
    "rejected",
    proposed.change.digest,
    "Validation is required.",
  );
  assert.equal(decided.change.status, "rejected");
  assert.equal(decided.decision?.resultingVersion, null);
  assert.equal(decided.decision?.reason, "Validation is required.");

  const current = specs.get("reviewer", "project", "import");
  assert.equal(current.version.version, 0);
  assert.deepEqual(current.requirements, []);

  // The rejection is final and its history is preserved, not erased.
  assert.throws(
    () =>
      specs.decide(
        "reviewer",
        "project",
        proposed.change.changeId,
        "accepted",
        proposed.change.digest,
      ),
    (error: unknown) =>
      error instanceof SpecError && error.code === "already_decided",
  );
  assert.deepEqual(
    specs
      .changes("reviewer", "project", "import", "rejected")
      .map((change) => change.changeId),
    [proposed.change.changeId],
  );
});

// 5. Approval binds to the exact proposal digest.
test("a decision cannot be made against a different digest", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const proposed = specs.propose("author", "project", "import", {
    title: "Require dry-run",
    rationale: "A real import must never be the first run.",
    deltas: [addition("R-1", "The importer MUST support a dry run.")],
  });
  assert.throws(
    () =>
      specs.decide(
        "reviewer",
        "project",
        proposed.change.changeId,
        "accepted",
        "0".repeat(64),
      ),
    (error: unknown) =>
      error instanceof SpecError && error.code === "stale_revision",
  );
  assert.equal(
    specs.get("reviewer", "project", "import").version.version,
    0,
    "a refused decision must not advance the spec",
  );
});

// 6. A modification is refused when the text it describes has moved on.
test("a stale change is refused rather than reapplied", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [addition("R-1", "Dry run MUST be supported.")]);
  const original = specs.get("reviewer", "project", "import").requirements[0];
  assert.ok(original);

  // Two proposals are written against the same text.
  const first = specs.propose("author", "project", "import", {
    title: "Sharpen R-1",
    rationale: "Clarify the wording.",
    deltas: [
      {
        operation: "modify",
        requirementId: "R-1",
        statement: "A dry run MUST be the default.",
        rationale: "Safer default.",
        expectedDigest: original.digest,
      },
    ],
  });
  const second = specs.propose("author", "project", "import", {
    title: "Reword R-1 differently",
    rationale: "A competing edit to the same requirement.",
    deltas: [
      {
        operation: "modify",
        requirementId: "R-1",
        statement: "A dry run MUST be opt-in.",
        rationale: "Competing view.",
        expectedDigest: original.digest,
      },
    ],
  });

  specs.decide(
    "reviewer",
    "project",
    first.change.changeId,
    "accepted",
    first.change.digest,
  );
  assert.equal(specs.get("reviewer", "project", "import").version.version, 2);

  // The second no longer describes the text it was written against.
  assert.throws(
    () =>
      specs.decide(
        "reviewer",
        "project",
        second.change.changeId,
        "accepted",
        second.change.digest,
      ),
    (error: unknown) =>
      error instanceof SpecError &&
      error.code === "stale_revision" &&
      /has changed since this change was proposed/.test(error.message),
  );
  const current = specs.get("reviewer", "project", "import");
  assert.equal(current.version.version, 2, "the losing edit changed nothing");
  assert.equal(
    current.requirements[0]?.statement,
    "A dry run MUST be the default.",
  );
  assert.equal(
    specs.changeView("author", "project", second.change.changeId).change.status,
    "proposed",
    "a refused acceptance leaves the proposal undecided, not half-applied",
  );
});

// 7. Removal is explicit and must name the text it removes.
test("a removal drops a requirement and keeps the old version readable", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [
    addition("R-1", "Dry run MUST be supported."),
    addition("R-2", "Rejected rows MUST be reported."),
  ]);
  const target = specs
    .get("reviewer", "project", "import")
    .requirements.find((requirement) => requirement.requirementId === "R-2");
  assert.ok(target);

  const version = accept(
    specs,
    "import",
    [
      {
        operation: "remove",
        requirementId: "R-2",
        expectedDigest: target.digest,
      },
    ],
    "Drop R-2",
  );
  assert.equal(version, 2);
  assert.deepEqual(
    specs
      .get("reviewer", "project", "import")
      .requirements.map((requirement) => requirement.requirementId),
    ["R-1"],
  );
  // The version that held it is unchanged.
  assert.deepEqual(
    specs
      .get("reviewer", "project", "import", 1)
      .requirements.map((requirement) => requirement.requirementId),
    ["R-1", "R-2"],
  );
});

// 8. Delta validation refuses anything ambiguous, and writes nothing.
test("invalid deltas are refused and persist nothing", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const cases: [readonly SpecDeltaInput[], string][] = [
    [[], "invalid_input"],
    [
      [
        {
          operation: "modify",
          requirementId: "R-1",
          statement: "x",
          rationale: "y",
        },
      ],
      "invalid_input",
    ],
    [
      [addition("R-1", "x", { expectedDigest: "a".repeat(64) })],
      "invalid_input",
    ],
    [
      [
        {
          operation: "remove",
          requirementId: "R-1",
          statement: "still here",
          expectedDigest: "a".repeat(64),
        },
      ],
      "invalid_input",
    ],
    [[addition("R-1", "   ")], "invalid_input"],
    [[addition("R-1", "a"), addition("R-1", "b")], "invalid_input"],
    // A modification of something that does not exist is stale, not invalid.
    [
      [
        {
          operation: "modify",
          requirementId: "absent",
          statement: "x",
          rationale: "y",
          expectedDigest: "a".repeat(64),
        },
      ],
      "stale_revision",
    ],
  ];
  for (const [deltas, code] of cases) {
    assert.throws(
      () =>
        specs.propose("author", "project", "import", {
          title: "A change",
          rationale: "Testing validation.",
          deltas,
        }),
      (error: unknown) => error instanceof SpecError && error.code === code,
      `${JSON.stringify(deltas)} must fail with ${code}`,
    );
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM spec_changes").get()?.n,
    0,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM spec_change_deltas").get()?.n,
    0,
  );
});

// 9. Adding a requirement that already exists is a conflict, not a silent edit.
test("an addition never overwrites an existing requirement", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [addition("R-1", "Dry run MUST be supported.")]);
  assert.throws(
    () =>
      specs.propose("author", "project", "import", {
        title: "Re-add R-1",
        rationale: "Should be refused.",
        deltas: [addition("R-1", "Something else entirely.")],
      }),
    (error: unknown) => error instanceof SpecError && error.code === "conflict",
  );
  assert.equal(
    specs.get("reviewer", "project", "import").requirements[0]?.statement,
    "Dry run MUST be supported.",
  );
});

// 10. Authorization is enforced per action and per project.
test("proposing, deciding and reading are separately authorized", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const proposed = specs.propose("author", "project", "import", {
    title: "Require dry-run",
    rationale: "A real import must never be the first run.",
    deltas: [addition("R-1", "Dry run MUST be supported.")],
  });

  // An author may propose but never accept its own proposal.
  assert.throws(
    () =>
      specs.decide(
        "author",
        "project",
        proposed.change.changeId,
        "accepted",
        proposed.change.digest,
      ),
    (error: unknown) =>
      error instanceof SpecError && error.code === "unauthorized",
  );
  // Nor define a new spec.
  assert.throws(
    () => specs.define("author", "project", "other", "Other"),
    (error: unknown) =>
      error instanceof SpecError && error.code === "unauthorized",
  );
  // Another project's reviewer has no authority here.
  assert.throws(
    () => specs.get("foreign-reviewer", "project", "import"),
    (error: unknown) =>
      error instanceof SpecError && error.code === "unauthorized",
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM spec_change_decisions").get()?.n,
    0,
    "a refused decision writes no decision row",
  );
});

// 11. Specs in one project are invisible from another.
test("a specification is confined to its project", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  specs.define("foreign-reviewer", "foreign", "import", "Their import rules");
  accept(specs, "import", [addition("R-1", "Ours.")]);

  assert.deepEqual(
    specs.list("reviewer", "project").map((spec) => spec.title),
    ["Import rules"],
  );
  assert.deepEqual(
    specs.list("foreign-reviewer", "foreign").map((spec) => spec.title),
    ["Their import rules"],
  );
  // Same spec id, different project: the other project's version 1 does not
  // exist, so its content cannot leak across.
  assert.throws(
    () => specs.get("foreign-reviewer", "foreign", "import", 1),
    (error: unknown) =>
      error instanceof SpecError && error.code === "not_found",
  );
  assert.deepEqual(
    specs.get("foreign-reviewer", "foreign", "import").requirements,
    [],
  );
});

// 12. State survives close and reopen with no duplicate truth.
test("accepted specs survive a reopen and hold one row per version", (t) => {
  const { specs, db, dir } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [addition("R-1", "Dry run MUST be supported.")]);
  const before = specs.get("reviewer", "project", "import");
  db.close();

  const reopened = openStore(join(dir, "store.sqlite"));
  t.after(() => reopened.close());
  const specs2 = specService(
    sqliteSpecs(reopened),
    authority,
    fixedClock,
    () => "unused",
  );
  const after = specs2.get("reviewer", "project", "import");
  assert.deepEqual(after, before);
  assert.equal(specs2.verify("reviewer", "project", "import").intact, true);

  // One spec row, one row per version, and no second copy of a requirement
  // within a version — the spec is not a duplicate store of its own content.
  assert.equal(reopened.prepare("SELECT COUNT(*) AS n FROM specs").get()?.n, 1);
  assert.equal(
    reopened.prepare("SELECT COUNT(*) AS n FROM spec_versions").get()?.n,
    2,
  );
  assert.equal(
    reopened
      .prepare(
        "SELECT COUNT(*) AS n FROM (SELECT project_id, spec_id, version, requirement_id FROM spec_requirements GROUP BY 1,2,3,4 HAVING COUNT(*) > 1)",
      )
      .get()?.n,
    0,
  );
  // A requirement references a contract and a check; it never stores a check
  // definition, so the spec cannot become a second source of truth for one.
  const columns = reopened
    .prepare("SELECT name FROM pragma_table_info('spec_requirements')")
    .all()
    .map((row) => row.name);
  assert.deepEqual(
    columns.filter((name) => String(name).includes("definition")),
    [],
  );
  assert.ok(columns.includes("contract_id") && columns.includes("check_id"));
});

// 13. A withdrawn proposal is terminal and never becomes a version.
test("a withdrawn proposal cannot later be accepted", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const proposed = specs.propose("author", "project", "import", {
    title: "Require dry-run",
    rationale: "A real import must never be the first run.",
    deltas: [addition("R-1", "Dry run MUST be supported.")],
  });
  const withdrawn = specs.withdraw(
    "author",
    "project",
    proposed.change.changeId,
    "Superseded by a different approach.",
  );
  assert.equal(withdrawn.change.status, "withdrawn");
  assert.equal(withdrawn.decision?.decision, "withdrawn");
  assert.throws(
    () =>
      specs.decide(
        "reviewer",
        "project",
        proposed.change.changeId,
        "accepted",
        proposed.change.digest,
      ),
    (error: unknown) =>
      error instanceof SpecError && error.code === "already_decided",
  );
  assert.equal(specs.get("reviewer", "project", "import").version.version, 0);
});

// 14. The rendered spec is derived from the same stored rows.
test("the rendered spec matches the stored version", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [
    addition("R-1", "Dry run MUST be supported.", { contractId: "contract-1" }),
  ]);
  const current = specs.get("reviewer", "project", "import");
  const markdown = specs.render("reviewer", "project", "import");
  assert.match(markdown, /^# Import rules$/m);
  assert.match(markdown, /- Version: 1 \(1 requirements\)/);
  assert.match(markdown, new RegExp(`- Digest: ${current.version.digest}`));
  assert.match(markdown, /^## R-1$/m);
  assert.match(markdown, /Dry run MUST be supported\./);
  assert.match(markdown, /- Proved by: contract-1/);
  // Rendering an older version renders that version, not the current one.
  assert.match(
    specs.render("reviewer", "project", "import", 0),
    /No accepted requirements yet/,
  );
});

// 15. Scenarios survive acceptance, are immutable, and are digest-covered.
test("a requirement carries WHEN/THEN scenarios through acceptance", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [
    {
      ...addition("R-1", "The importer MUST support a dry run."),
      scenarios: [
        {
          name: "Dry run writes nothing",
          whens: ["the importer runs with the dry-run flag"],
          thens: [
            "it reports planned creations and rejections",
            "the datastore is unchanged",
          ],
        },
      ],
    },
  ]);

  const current = specs.get("reviewer", "project", "import");
  const requirement = current.requirements[0];
  assert.equal(requirement?.scenarios.length, 1);
  assert.equal(requirement?.scenarios[0]?.name, "Dry run writes nothing");
  assert.deepEqual(requirement?.scenarios[0]?.whens, [
    "the importer runs with the dry-run flag",
  ]);
  assert.equal(requirement?.scenarios[0]?.thens.length, 2);

  // Rendered as behaviour a reader can check, not as prose.
  const markdown = specs.render("reviewer", "project", "import");
  assert.match(markdown, /#### Scenario: Dry run writes nothing/);
  assert.match(
    markdown,
    /- \*\*WHEN\*\* the importer runs with the dry-run flag/,
  );
  assert.match(markdown, /- \*\*THEN\*\* the datastore is unchanged/);

  assert.equal(specs.verify("reviewer", "project", "import").intact, true);
  assert.throws(
    () => db.prepare("UPDATE spec_requirement_scenarios SET name = 'x'").run(),
    /immutable/,
  );
});

// 16. Changing only a scenario still changes the digest, so a delta goes stale.
test("a scenario change makes a competing delta stale", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [addition("R-1", "Dry run MUST be supported.")]);
  const original = specs.get("reviewer", "project", "import").requirements[0];
  assert.ok(original);

  // One proposal adds only a scenario; the statement is unchanged.
  const scenarioEdit = specs.propose("author", "project", "import", {
    title: "Add a scenario to R-1",
    rationale: "State the expected behaviour.",
    deltas: [
      {
        operation: "modify",
        requirementId: "R-1",
        // Identical statement and rationale to the accepted requirement, so the
        // only thing this delta changes is the scenario. Anything else here
        // would move the digest for the wrong reason and prove nothing.
        statement: "Dry run MUST be supported.",
        rationale: "Why R-1 exists.",
        expectedDigest: original.digest,
        scenarios: [
          {
            name: "Nothing is written",
            whens: ["a dry run is requested"],
            thens: ["no row changes"],
          },
        ],
      },
    ],
  });
  // A second proposal, written against the same original text.
  const textEdit = specs.propose("author", "project", "import", {
    title: "Reword R-1",
    rationale: "A competing edit.",
    deltas: [
      {
        operation: "modify",
        requirementId: "R-1",
        statement: "Dry run MUST be the default.",
        rationale: "Safer default.",
        expectedDigest: original.digest,
      },
    ],
  });

  specs.decide(
    "reviewer",
    "project",
    scenarioEdit.change.changeId,
    "accepted",
    scenarioEdit.change.digest,
  );
  const afterScenario = specs.get("reviewer", "project", "import")
    .requirements[0];
  assert.notEqual(
    afterScenario?.digest,
    original.digest,
    "adding a scenario must change the requirement digest",
  );
  // Because the digest moved, the competing text edit is now stale.
  assert.throws(
    () =>
      specs.decide(
        "reviewer",
        "project",
        textEdit.change.changeId,
        "accepted",
        textEdit.change.digest,
      ),
    (error: unknown) =>
      error instanceof SpecError && error.code === "stale_revision",
  );
});

// 17. A requirement records the memory that motivated it, as a reference.
test("a requirement links to the memory that motivated it", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  accept(specs, "import", [
    {
      ...addition("R-1", "Strip a leading numeric prefix before matching."),
      memoryId: "memory-0042",
      memoryRevision: 3,
    },
  ]);
  const requirement = specs.get("reviewer", "project", "import")
    .requirements[0];
  assert.deepEqual(requirement?.motivation, {
    memoryId: "memory-0042",
    memoryRevision: 3,
  });
  assert.match(
    specs.render("reviewer", "project", "import"),
    /- Motivated by memory memory-0042 revision 3/,
  );

  // A reference, never a copy: no memory content is stored in the spec tables.
  const dump = JSON.stringify(
    db.prepare("SELECT * FROM spec_requirements").all(),
  );
  assert.ok(dump.includes("memory-0042"));
  assert.ok(
    !dump.includes("An investor name may begin with digits"),
    "the spec must not copy the memory's body",
  );
});

// 18. A motivation must name an exact revision, or nothing at all.
test("a half-specified motivation is refused", (t) => {
  const { specs, db } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  for (const partial of [
    { memoryId: "memory-0042" },
    { memoryRevision: 3 },
    { memoryId: "memory-0042", memoryRevision: 0 },
  ]) {
    assert.throws(
      () =>
        specs.propose("author", "project", "import", {
          title: "A change",
          rationale: "Testing motivation validation.",
          deltas: [{ ...addition("R-1", "x"), ...partial }],
        }),
      (error: unknown) =>
        error instanceof SpecError && error.code === "invalid_input",
      `${JSON.stringify(partial)} must be refused`,
    );
  }
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM spec_changes").get()?.n,
    0,
  );
});

// 19. Scenario input is validated and a removal cannot smuggle one.
test("invalid scenarios are refused", (t) => {
  const { specs } = openFixture(t);
  specs.define("reviewer", "project", "import", "Import rules");
  const cases: [Record<string, unknown>, string][] = [
    [{ scenarios: [{ name: "", whens: ["a"], thens: ["b"] }] }, "invalid name"],
    [{ scenarios: [{ name: "n", whens: [], thens: ["b"] }] }, "no WHEN"],
    [{ scenarios: [{ name: "n", whens: ["a"], thens: [] }] }, "no THEN"],
    [
      {
        scenarios: [
          { name: "same", whens: ["a"], thens: ["b"] },
          { name: "same", whens: ["c"], thens: ["d"] },
        ],
      },
      "duplicate scenario names",
    ],
  ];
  for (const [overrides, why] of cases) {
    assert.throws(
      () =>
        specs.propose("author", "project", "import", {
          title: "A change",
          rationale: "Testing scenario validation.",
          deltas: [{ ...addition("R-1", "x"), ...overrides }],
        }),
      (error: unknown) =>
        error instanceof SpecError && error.code === "invalid_input",
      `${why} must be refused`,
    );
  }

  // A removal describes no behaviour, so it may not carry scenarios.
  accept(specs, "import", [addition("R-9", "To be removed.")]);
  const target = specs
    .get("reviewer", "project", "import")
    .requirements.find((r) => r.requirementId === "R-9");
  assert.ok(target);
  assert.throws(
    () =>
      specs.propose("author", "project", "import", {
        title: "Remove with scenarios",
        rationale: "Should be refused.",
        deltas: [
          {
            operation: "remove",
            requirementId: "R-9",
            expectedDigest: target.digest,
            scenarios: [{ name: "n", whens: ["a"], thens: ["b"] }],
          },
        ],
      }),
    (error: unknown) =>
      error instanceof SpecError && error.code === "invalid_input",
  );
});
