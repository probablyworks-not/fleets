// B5-21 (ADR-017, completing B5-01's graph half) — a validated role selection
// becomes an ordered task graph, and the domain's own validatePlan decides
// whether that graph is sound. No model is consulted anywhere here.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ConductorError,
  planFromSelection,
  validateRoleSelection,
} from "@flock/runtime";
import type { StaffingRequest } from "@flock/runtime";
import { PlanError } from "@flock/domain";

function selection(
  roles: readonly {
    role: string;
    scope?: { path: string; access: "read" | "write" }[];
  }[],
  template?: string,
) {
  return validateRoleSelection({
    template: template ?? null,
    assignments: roles.map((entry) => ({
      role: entry.role,
      scope: entry.scope ?? [],
    })),
  });
}

function request(
  roles: Parameters<typeof selection>[0],
  template?: string,
  items?: StaffingRequest["items"],
): StaffingRequest {
  return {
    goalId: "goal-1",
    goalRevision: 1,
    intent: "Add a staffing path so a role selection becomes real tasks.",
    selection: selection(roles, template),
    items,
  };
}

test("a feature selection becomes a staged graph in the declared order", () => {
  const plan = planFromSelection(
    request(
      [
        { role: "pm" },
        { role: "tech-lead" },
        { role: "backend" },
        { role: "docs" },
        { role: "qa" },
        { role: "reviewer" },
      ],
      "feature",
    ),
  );
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  assert.equal(plan.tasks.length, 6);

  // pm is the root; nothing waits on a decision that has not been made.
  assert.deepEqual(byId.get("pm")!.dependsOn, []);
  assert.deepEqual(byId.get("tech-lead")!.dependsOn, ["pm"]);
  assert.deepEqual(byId.get("backend")!.dependsOn, ["tech-lead"]);
  assert.deepEqual(byId.get("docs")!.dependsOn, ["backend"]);

  // The reviewer waits on the verifier, because a review weighs the evidence.
  // Ordering it beside QA would let a review land before the checks it reads.
  assert.deepEqual(byId.get("qa")!.dependsOn, ["docs"]);
  assert.deepEqual(byId.get("reviewer")!.dependsOn, ["qa"]);
});

test("same-stage roles stay parallel, which is what a chain would destroy", () => {
  // backend and design share a stage. No template names both, so this is a
  // template-free selection — the staging rule is a property of the roles.
  const plan = planFromSelection(
    request([
      { role: "backend", scope: [{ path: "src", access: "write" }] },
      { role: "design", scope: [{ path: "design", access: "write" }] },
      { role: "reviewer" },
    ]),
  );
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  assert.deepEqual(byId.get("backend")!.dependsOn, []);
  assert.deepEqual(byId.get("design")!.dependsOn, []);
  // Neither orders the other: they are genuinely concurrent, which is the
  // only reason an overlapping write scope between them can be detected.
  assert.deepEqual([...byId.get("reviewer")!.dependsOn].sort(), [
    "backend",
    "design",
  ]);
});

test("an absent role closes the gap instead of stranding later ones", () => {
  // No pm and no tech-lead: backend must become a root rather than depend on
  // a task that was never staffed.
  const plan = planFromSelection(
    request([{ role: "backend" }, { role: "qa" }, { role: "reviewer" }], "bug"),
  );
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  assert.deepEqual(byId.get("backend")!.dependsOn, []);
  assert.deepEqual(byId.get("qa")!.dependsOn, ["backend"]);
  assert.deepEqual(byId.get("reviewer")!.dependsOn, ["qa"]);
});

test("two parallel roles writing the same path is refused by the domain", () => {
  // backend and design sit in the same stage, so both writing `src` is a real
  // conflict. The refusal must come from validatePlan — the one place that
  // rule lives — and not from a second copy of it in the staffing code.
  assert.throws(
    () =>
      planFromSelection(
        request([
          { role: "backend", scope: [{ path: "src", access: "write" }] },
          { role: "design", scope: [{ path: "src", access: "write" }] },
        ]),
      ),
    (error: unknown) =>
      error instanceof PlanError && error.code === "scope_conflict",
  );
});

test("the plan grant is computed from the tasks, never widened past them", () => {
  const plan = planFromSelection(
    request(
      [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa", scope: [{ path: "tests", access: "read" }] },
      ],
      "bug",
    ),
  );
  assert.deepEqual(
    plan.scope.map((entry) => [entry.path, entry.access]),
    [
      ["src", "write"],
      ["tests", "read"],
    ],
  );
  // Nothing in the plan may touch a path no staffed role asked for.
  for (const task of plan.tasks) {
    for (const entry of task.scope) {
      assert.ok(
        plan.scope.some((grant) => grant.path === entry.path),
        `${entry.path} is granted because a task asked for it`,
      );
    }
  }
});

test("fan-out is a property of the template, not of the caller's wishes", () => {
  const refusal = (() => {
    try {
      planFromSelection(
        request([{ role: "backend" }, { role: "reviewer" }], "quick", [
          { id: "a", scope: [{ path: "src/a", access: "write" }] },
          { id: "b", scope: [{ path: "src/b", access: "write" }] },
        ]),
      );
      return null;
    } catch (error) {
      return error;
    }
  })();
  assert.ok(refusal instanceof ConductorError);
  assert.equal(refusal.reason, "fanout_not_permitted");
});

test("one item goes before many, enforced in the graph itself", () => {
  const plan = planFromSelection(
    request(
      [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa" },
        { role: "reviewer" },
      ],
      "data-batch",
      [
        { id: "a", scope: [{ path: "src/a", access: "write" }] },
        { id: "b", scope: [{ path: "src/b", access: "write" }] },
        { id: "c", scope: [{ path: "src/c", access: "write" }] },
      ],
    ),
  );
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  assert.equal(plan.tasks.length, 9);

  // The first item's chain is independent.
  assert.deepEqual(byId.get("backend@a")!.dependsOn, []);

  // Every task of a later item waits on the first item finishing, so a first
  // result is seen before the same mistake is made across the rest.
  for (const item of ["b", "c"]) {
    for (const role of ["backend", "qa", "reviewer"]) {
      assert.ok(
        byId.get(`${role}@${item}`)!.dependsOn.includes("reviewer@a"),
        `${role}@${item} waits on the first item`,
      );
    }
  }
  // And the first item does not wait on anything from the others.
  assert.ok(
    !byId.get("reviewer@a")!.dependsOn.some((id) => id.endsWith("@b")),
    "the first item never waits on a later one",
  );
});

test("an item narrows a role's scope and never widens it", () => {
  const plan = planFromSelection(
    request(
      [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa" },
        { role: "reviewer" },
      ],
      "data-batch",
      [
        { id: "a", scope: [{ path: "src/a", access: "write" }] },
        { id: "b", scope: [{ path: "src/b", access: "write" }] },
      ],
    ),
  );
  const backend = plan.tasks.find((task) => task.id === "backend@a")!;
  assert.deepEqual(backend.scope, [{ path: "src/a", access: "write" }]);

  // An item path outside the role's grant is not adopted: narrowing only.
  const narrowed = planFromSelection(
    request(
      [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa" },
        { role: "reviewer" },
      ],
      "data-batch",
      [
        { id: "a", scope: [{ path: "src/a", access: "write" }] },
        { id: "b", scope: [{ path: "docs", access: "write" }] },
      ],
    ),
  );
  const outside = narrowed.tasks.find((task) => task.id === "backend@b")!;
  assert.deepEqual(
    outside.scope,
    [],
    "a path outside the grant is not adopted",
  );
});

test("a read-only role stays read-only however the item is written", () => {
  // The catalogue's safety boundary must hold through item narrowing too: an
  // item that asks for write does not turn the verifier into a writer.
  const plan = planFromSelection(
    request(
      [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "qa", scope: [{ path: "src", access: "read" }] },
        { role: "reviewer" },
      ],
      "data-batch",
      [
        { id: "a", scope: [{ path: "src/a", access: "write" }] },
        { id: "b", scope: [{ path: "src/b", access: "write" }] },
      ],
    ),
  );
  for (const task of plan.tasks.filter((entry) => entry.role === "qa")) {
    assert.ok(
      task.scope.every((entry) => entry.access === "read"),
      "qa holds no write scope after narrowing",
    );
  }
});

test("a staffing request without a real goal is refused", () => {
  for (const broken of [
    { goalId: "" },
    { intent: "   " },
    { goalRevision: 0 },
  ]) {
    const refusal = (() => {
      try {
        planFromSelection({
          ...request([{ role: "backend" }, { role: "reviewer" }], "quick"),
          ...broken,
        } as StaffingRequest);
        return null;
      } catch (error) {
        return error;
      }
    })();
    assert.ok(
      refusal instanceof ConductorError,
      `${JSON.stringify(broken)} is refused`,
    );
  }
});

test("every staffed task carries the role, the goal revision and a result", () => {
  const plan = planFromSelection(
    request([{ role: "backend" }, { role: "reviewer" }], "quick"),
  );
  for (const task of plan.tasks) {
    assert.equal(task.goalId, "goal-1");
    assert.equal(task.goalRevision, 1);
    assert.ok(
      task.expectedResult.includes("staffing path"),
      "carries the goal",
    );
    assert.ok(["low", "medium", "high"].includes(task.risk));
  }
  // A read-only role carries the lower risk label, a writer the higher.
  assert.equal(plan.tasks.find((task) => task.id === "reviewer")!.risk, "low");
  assert.equal(
    plan.tasks.find((task) => task.id === "backend")!.risk,
    "medium",
  );
});
