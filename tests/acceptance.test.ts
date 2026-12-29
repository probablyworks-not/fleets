import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  acceptanceService,
  planService,
  seshService,
  validateCriteria,
} from "@flock/domain";
import type {
  Criterion,
  PlanContract,
  ProofBinding,
  TaskScope,
} from "@flock/domain";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqliteAcceptance,
  sqliteArtifacts,
  sqlitePlans,
  sqliteSeshes,
} from "@flock/store";

const clock = () => new Date("2026-12-28T12:00:00Z");
const authority: Parameters<typeof acceptanceService>[1] = (
  actor,
  scope,
  action,
) =>
  scope.projectId === "project" &&
  (action === "propose" ? actor === "writer" : actor === "reviewer");

function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-acceptance-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "objects"), { mode: 0o700 });
  return (name: string) => join(dir, name);
}

function seed(db: DatabaseSync, objectRoot: string) {
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('foreign', '/foreign')",
  );
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const sesh = seshes.register("project", "Acceptance");
  const foreignSesh = seshes.register("foreign", "Separate");
  const goal = seshes.addGoal("project", sesh.id, {
    intent: "Synthetic required check",
  });
  const plans = planService(sqlitePlans(db), clock);
  function input(goalRevision: number): PlanContract {
    return {
      scope: [],
      tasks: ["build", "other"].map((id) => ({
        id,
        role: "backend",
        goalId: goal.goalId,
        goalRevision,
        expectedResult: "Fixture output",
        risk: "low",
        scope: [],
        dependsOn: [],
      })),
    };
  }
  const plan = plans.propose("project", sesh.id, 0, input(1));
  const scope: TaskScope = {
    projectId: "project",
    seshId: sesh.id,
    planRevision: plan.revision,
    taskId: "build",
  };
  const artifacts = sqliteArtifacts(db, objectRoot, clock, () => {
    throw new Error("No file import");
  });
  const file = (
    id: string,
    projectId = scope.projectId,
    seshId = scope.seshId,
    expectedRevision = 0,
  ) =>
    artifacts.put(
      { projectId, seshId },
      {
        artifactId: id,
        expectedRevision,
        kind: "fixture",
        author: "fixture",
      },
      Buffer.from(id + expectedRevision),
    );
  const definition = file("check");
  const candidate = file("candidate");
  const foreign = file("foreign-check", "foreign", foreignSesh.id);
  const criteria: Criterion[] = [
    {
      id: "required",
      expected: "Record appears",
      required: true,
      weightBps: 6000,
      check: { id: "record", version: 1, definition },
    },
    {
      id: "optional",
      expected: "Optional annotation appears",
      required: false,
      weightBps: 4000,
      check: { id: "annotation", version: 1, definition },
    },
  ];
  return {
    scope,
    criteria,
    definition,
    candidate,
    foreign,
    file,
    goal,
    seshes,
    plans,
    input,
  };
}

test("freezes required checks and weights and requires explicit authorized approval", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  const { scope, criteria, foreign } = seed(db, path("objects"));
  const acceptance = acceptanceService(sqliteAcceptance(db), authority, clock);
  assert.throws(() => acceptance.propose(scope, "unknown", 0, criteria), {
    code: "unauthorized",
  });
  assert.throws(
    () =>
      acceptance.propose(scope, "writer", 0, [
        {
          ...criteria[0],
          check: { ...criteria[0].check, definition: foreign },
        },
        criteria[1],
      ]),
    { code: "not_found" },
  );
  const contract = acceptance.propose(scope, "writer", 0, criteria);
  assert.match(contract.digest, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    contract.criteria.map((x) => x.weightBps),
    [4000, 6000],
  );
  assert.equal(acceptance.get(scope, 1).approval, undefined);
  assert.throws(() => acceptance.requiredChecks(scope, contract), {
    code: "needs_approval",
  });
  assert.throws(
    () => acceptance.decide(scope, contract, "writer", "approved"),
    { code: "unauthorized" },
  );
  assert.throws(
    () =>
      acceptance.decide(
        scope,
        { ...contract, digest: "wrong" },
        "reviewer",
        "approved",
      ),
    { code: "stale_revision" },
  );
  const approved = acceptance.decide(scope, contract, "reviewer", "approved");
  assert.equal(approved.digest, contract.digest);
  assert.equal(approved.actor, "reviewer");
  assert.deepEqual(
    acceptance.requiredChecks(scope, contract).map((x) => x.id),
    ["required"],
  );
  assert.throws(
    () => acceptance.decide(scope, contract, "reviewer", "declined"),
    { code: "already_decided" },
  );
  assert.throws(
    () => db.exec("UPDATE acceptance_contracts SET digest = 'changed'"),
    /immutable/,
  );
  assert.throws(
    () =>
      db.exec(
        "INSERT OR REPLACE INTO acceptance_contracts SELECT * FROM acceptance_contracts",
      ),
    /immutable/,
  );
  assert.throws(() => db.exec("DELETE FROM acceptance_approvals"), /immutable/);
  assert.throws(
    () =>
      db.exec(
        "INSERT OR REPLACE INTO acceptance_approvals SELECT * FROM acceptance_approvals",
      ),
    /immutable/,
  );
});

test("rejects invalid weights, absent mandatory checks, and duplicate criteria", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  const { criteria } = seed(db, path("objects"));
  for (const invalid of [
    [{ ...criteria[0], required: false }, criteria[1]],
    [{ ...criteria[0], weightBps: 0 }, criteria[1]],
    [{ ...criteria[0], weightBps: 6001 }, criteria[1]],
    [criteria[0], { ...criteria[1], id: criteria[0].id }],
    [
      { ...criteria[0], check: { ...criteria[0].check, version: 0 } },
      criteria[1],
    ],
  ])
    assert.throws(() => validateCriteria(invalid), { code: "invalid_input" });
});

test("revision, scope, artifact, and check changes invalidate proof binding", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  using alternate = openStore(path("store"));
  const { scope, criteria, candidate, foreign, file } = seed(
    db,
    path("objects"),
  );
  const acceptance = acceptanceService(sqliteAcceptance(db), authority, clock);
  const otherClient = acceptanceService(
    sqliteAcceptance(alternate),
    authority,
    clock,
  );
  const first = acceptance.propose(scope, "writer", 0, criteria);
  acceptance.decide(scope, first, "reviewer", "approved");
  const proof: ProofBinding = {
    scope,
    contract: first,
    candidate,
    criterionId: "required",
    check: criteria[0].check,
  };
  assert.equal(acceptance.matchesProof(scope, first, candidate, proof), true);
  assert.equal(
    acceptance.matchesProof(scope, first, candidate, {
      ...proof,
      scope: { ...scope, taskId: "other" },
    }),
    false,
  );
  assert.equal(
    acceptance.matchesProof(scope, first, candidate, {
      ...proof,
      check: { ...proof.check, version: 2 },
    }),
    false,
  );
  const nextCandidate = file("candidate", scope.projectId, scope.seshId, 1);
  assert.equal(
    acceptance.matchesProof(scope, first, nextCandidate, proof),
    false,
  );
  assert.throws(() => acceptance.matchesProof(scope, first, foreign, proof), {
    code: "not_found",
  });
  assert.throws(() => acceptance.propose(scope, "writer", 1, criteria), {
    code: "unauthorized",
  });
  const revised = otherClient.propose(scope, "reviewer", 1, [
    { ...criteria[0], weightBps: 7000 },
    { ...criteria[1], weightBps: 3000 },
  ]);
  assert.throws(() => acceptance.propose(scope, "reviewer", 1, criteria), {
    code: "stale_revision",
  });
  assert.throws(() => acceptance.matchesProof(scope, first, candidate, proof), {
    code: "stale_revision",
  });
  assert.throws(() => acceptance.requiredChecks(scope, revised), {
    code: "needs_approval",
  });
  acceptance.decide(scope, revised, "reviewer", "approved");
  assert.equal(
    acceptance.matchesProof(scope, revised, candidate, proof),
    false,
  );
  assert.equal(acceptance.get(scope, 1).approval?.decision, "approved");
  assert.deepEqual(acceptance.get(scope, 1).contract, first);
});

test("declines stay frozen and outdated plans, goals, and cross-project requests fail closed", (t) => {
  const path = fixture(t);
  using db = openStore(path("store"));
  const { scope, criteria, goal, seshes, plans, input } = seed(
    db,
    path("objects"),
  );
  const acceptance = acceptanceService(sqliteAcceptance(db), authority, clock);
  const contract = acceptance.propose(scope, "writer", 0, criteria);
  acceptance.decide(scope, contract, "reviewer", "declined");
  assert.throws(() => acceptance.requiredChecks(scope, contract), {
    code: "needs_approval",
  });
  assert.throws(
    () => acceptance.decide(scope, contract, "reviewer", "approved"),
    { code: "already_decided" },
  );
  assert.throws(() => acceptance.get({ ...scope, projectId: "foreign" }, 1), {
    code: "not_found",
  });
  assert.throws(
    () =>
      acceptance.propose(
        { ...scope, taskId: "missing" },
        "writer",
        0,
        criteria,
      ),
    { code: "not_found" },
  );
  seshes.reviseGoal(scope.projectId, scope.seshId, goal.goalId, 1, {
    intent: "Goal changed",
  });
  assert.throws(
    () => acceptance.decide(scope, contract, "reviewer", "approved"),
    { code: "stale_revision" },
  );
  plans.propose(scope.projectId, scope.seshId, 1, input(2));
  assert.throws(() => acceptance.requiredChecks(scope, contract), {
    code: "stale_revision",
  });
});

test("version seven migration and checksum restore preserve exact contract approval", async (t) => {
  const path = fixture(t);
  {
    using prior = new DatabaseSync(path("prior"));
    for (const version of [4, 5, 6, 7]) {
      prior.exec(
        readFileSync(
          new URL(`./fixtures/store-v${version}.sql`, import.meta.url),
          "utf8",
        ),
      );
    }
    prior.exec(
      "INSERT INTO projects (id, canonical_root) VALUES ('preserved', '/prior')",
    );
  }
  using db = openStore(path("prior"));
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  assert.equal(
    db.prepare("SELECT id FROM projects WHERE id = 'preserved'").get()?.id,
    "preserved",
  );
  const { scope, criteria } = seed(db, path("objects"));
  const acceptance = acceptanceService(sqliteAcceptance(db), authority, clock);
  const contract = acceptance.propose(scope, "writer", 0, criteria);
  const approval = acceptance.decide(scope, contract, "reviewer", "approved");
  const receipt = await backupStore(db, path("snapshot"));
  await restoreStore(path("snapshot"), path("restored"), receipt.sha256);
  using restored = openStore(path("restored"));
  assert.deepEqual(
    acceptanceService(sqliteAcceptance(restored), authority, clock).get(
      scope,
      1,
    ),
    { contract, approval },
  );
});
