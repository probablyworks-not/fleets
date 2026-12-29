import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { planService, seshService, validatePlan } from "@flock/domain";
import type {
  PlanContract,
  TaskContract,
  TaskObservation,
} from "@flock/domain";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqlitePlans,
  sqliteSeshes,
} from "@flock/store";

const clock = () => new Date("2026-12-28T10:00:00Z");
const task = (
  id: string,
  changes: Partial<TaskContract> = {},
): TaskContract => ({
  id,
  role: "backend",
  goalId: "synthetic",
  goalRevision: 1,
  expectedResult: "Verified fixture",
  risk: "low",
  scope: [],
  dependsOn: [],
  ...changes,
});
const contract = (...tasks: TaskContract[]): PlanContract => ({
  scope: [{ path: "src", access: "write" }],
  tasks,
});
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "flock-plan-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name: string) => join(dir, name);
}

test("DAG validation rejects cycles, unknown and duplicate dependency IDs", () => {
  assert.throws(() => validatePlan(contract(task("a", { dependsOn: ["a"] }))), {
    code: "cycle",
  });
  assert.throws(
    () =>
      validatePlan(
        contract(
          task("a", { dependsOn: ["b"] }),
          task("b", { dependsOn: ["a"] }),
        ),
      ),
    { code: "cycle" },
  );
  assert.throws(
    () => validatePlan(contract(task("a", { dependsOn: ["absent"] }))),
    { code: "dangling_dependency" },
  );
  assert.throws(() => validatePlan(contract(task("a"), task("a"))), {
    code: "invalid_input",
  });
  assert.throws(
    () =>
      validatePlan(contract(task("a", { dependsOn: ["b", "b"] }), task("b"))),
    { code: "invalid_input" },
  );
  assert.throws(
    () =>
      validatePlan(
        contract(task("a", { risk: "unknown" as TaskContract["risk"] })),
      ),
    { code: "invalid_input" },
  );
});

test("scope contracts enforce containment and serialize overlapping readers and writers", () => {
  const write = task("writer", {
    scope: [{ path: "src/Core", access: "write" }],
  });
  const read = task("reader", {
    scope: [{ path: "src/core/file.ts", access: "read" }],
  });
  assert.throws(() => validatePlan(contract(write, read)), {
    code: "scope_conflict",
  });
  assert.doesNotThrow(() =>
    validatePlan(
      contract(write, task("middle", { dependsOn: ["writer"] }), {
        ...read,
        dependsOn: ["middle"],
      }),
    ),
  );
  assert.doesNotThrow(() =>
    validatePlan(contract(read, { ...read, id: "otherReader" })),
  );
  assert.throws(
    () => validatePlan(contract(write, { ...write, id: "otherWriter" })),
    { code: "scope_conflict" },
  );
  assert.throws(
    () =>
      validatePlan({
        scope: [{ path: "src", access: "read" }],
        tasks: [write],
      }),
    { code: "invalid_scope" },
  );
  for (const path of [
    "../src",
    "/src",
    "src-old/file.ts",
    "src/.git/config",
    "src/*",
    "src/../file",
    "src\\file",
  ]) {
    assert.throws(
      () =>
        validatePlan(
          contract(task("escape", { scope: [{ path, access: "read" }] })),
        ),
      { code: "invalid_scope" },
    );
  }
});

test("rejects Unicode scope names that can alias on a case-insensitive filesystem", () => {
  const sigma = task("sigma", { scope: [{ path: "src/Σ", access: "write" }] });
  const finalSigma = task("final-sigma", {
    scope: [{ path: "src/ς", access: "write" }],
  });
  assert.throws(() => validatePlan(contract(sigma, finalSigma)), {
    code: "invalid_scope",
  });
  assert.throws(
    () =>
      validatePlan({
        scope: [{ path: "src/Σ", access: "write" }],
        tasks: [sigma],
      }),
    { code: "invalid_scope" },
  );
});

test("selects ready tasks deterministically and rejects stale or inconsistent observations", () => {
  using db = openStore(":memory:");
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('p', '/synthetic')",
  );
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const sesh = seshes.register("p", "Plan");
  const goal = seshes.addGoal("p", sesh.id, { intent: "Synthetic" });
  const first = task("a", { goalId: goal.goalId });
  const second = task("b", { goalId: goal.goalId });
  const third = task("c", { goalId: goal.goalId, dependsOn: ["b", "a"] });
  const plans = planService(sqlitePlans(db), clock);
  const one = plans.propose("p", sesh.id, 0, contract(third, second, first));
  const two = plans.propose(
    "p",
    sesh.id,
    1,
    contract(first, { ...third, dependsOn: ["a", "b"] }, second),
  );
  assert.equal(one.digest, two.digest);
  const selection = (tasks: TaskObservation[], planRevision = 2) =>
    plans
      .ready("p", sesh.id, { seshId: sesh.id, planRevision, tasks })
      .map((item) => item.id);
  assert.deepEqual(selection([]), ["a", "b"]);
  assert.deepEqual(
    selection([
      { taskId: "b", status: "failed" },
      { taskId: "a", status: "verified" },
    ]),
    [],
  );
  assert.deepEqual(
    selection([
      { taskId: "b", status: "verified" },
      { taskId: "a", status: "verified" },
    ]),
    ["c"],
  );
  assert.throws(() => selection([], 1), { code: "stale_revision" });
  assert.throws(() => selection([{ taskId: "c", status: "running" }]), {
    code: "invalid_state",
  });
  assert.throws(() => selection([{ taskId: "unknown", status: "verified" }]), {
    code: "invalid_input",
  });
});

test("cannot propose or select using another project, obsolete goal or stale plan", (t) => {
  const path = fixture(t)("plan.sqlite");
  using db = openStore(path);
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('p1', '/synthetic/one'), ('p2', '/synthetic/two')",
  );
  const seshes = seshService(sqliteSeshes(db), randomUUID, clock);
  const a = seshes.register("p1", "A");
  const b = seshes.register("p2", "B");
  const goal = seshes.addGoal("p1", a.id, { intent: "One" });
  const foreign = seshes.addGoal("p2", b.id, { intent: "Elsewhere" });
  const plans = planService(sqlitePlans(db), clock);
  const input = contract(task("a", { goalId: goal.goalId }));
  assert.throws(() => plans.propose("p2", a.id, 0, input), {
    code: "not_found",
  });
  assert.throws(
    () =>
      plans.propose(
        "p1",
        a.id,
        0,
        contract(task("a", { goalId: foreign.goalId })),
      ),
    { code: "not_found" },
  );
  const first = plans.propose("p1", a.id, 0, input);
  using alternate = openStore(path);
  const secondClient = planService(sqlitePlans(alternate), clock);
  assert.throws(() => secondClient.propose("p1", a.id, 0, input), {
    code: "stale_revision",
  });
  assert.throws(() => plans.get("p2", a.id, 1), { code: "not_found" });
  seshes.reviseGoal("p1", a.id, goal.goalId, 1, { intent: "Two" });
  assert.throws(
    () => plans.ready("p1", a.id, { seshId: a.id, planRevision: 1, tasks: [] }),
    { code: "stale_revision" },
  );
  assert.throws(() => plans.propose("p1", a.id, 1, input), {
    code: "stale_revision",
  });
  const second = plans.propose(
    "p1",
    a.id,
    1,
    contract(task("a", { goalId: goal.goalId, goalRevision: 2 })),
  );
  assert.equal(second.revision, 2);
  assert.deepEqual(secondClient.get("p1", a.id, 1), first);
  seshes.cancel("p1", a.id, 3);
  assert.throws(
    () => plans.ready("p1", a.id, { seshId: a.id, planRevision: 2, tasks: [] }),
    { code: "invalid_state" },
  );
});

test("version four Sesh and goals survive migration and immutable plans survive restore", async (t) => {
  const path = fixture(t);
  let seshId: string;
  let goalId: string;
  {
    using old = new DatabaseSync(path("prior"));
    old.exec(
      readFileSync(new URL("./fixtures/store-v4.sql", import.meta.url), "utf8"),
    );
    old.exec(
      "INSERT INTO projects (id, canonical_root) VALUES ('p', '/synthetic')",
    );
    const seshes = seshService(sqliteSeshes(old), randomUUID, clock);
    seshId = seshes.register("p", "Prior").id;
    goalId = seshes.addGoal("p", seshId, { intent: "Prior goal" }).goalId;
  }
  using db = openStore(path("prior"));
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  const plan = planService(sqlitePlans(db), clock).propose(
    "p",
    seshId,
    0,
    contract(task("first", { goalId })),
  );
  for (const sql of [
    "UPDATE plan_revisions SET digest = 'different'",
    "DELETE FROM plan_revisions",
    "INSERT OR REPLACE INTO plan_revisions SELECT * FROM plan_revisions",
  ])
    assert.throws(() => db.exec(sql), /immutable/);
  const receipt = await backupStore(db, path("snapshot"));
  await restoreStore(path("snapshot"), path("restored"), receipt.sha256);
  using restored = openStore(path("restored"));
  assert.deepEqual(
    planService(sqlitePlans(restored), clock).get("p", seshId, 1),
    plan,
  );
});
