// B5-01 — minimal role selection. The template catalogue (B5-17) and the task
// graph (B5-21) were the other two halves; this is the one that decides how
// few people the work actually needs. Nothing here consults a model.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ConductorError,
  minimalRoleSelection,
  planFromSelection,
  rolesForRisk,
  roleCatalogue,
  templateCatalogue,
  templateIds,
} from "@flock/runtime";
import type { RoleId, StaffingRisk } from "@flock/runtime";

const risks: readonly StaffingRisk[] = ["low", "medium", "high"];

function ids(selection: { assignments: readonly { role: { id: RoleId } }[] }) {
  return selection.assignments.map((entry) => entry.role.id);
}

test("every template's declared minimum is a subset of its own roles", () => {
  for (const id of templateIds) {
    const template = templateCatalogue[id];
    assert.ok(
      template.minimumRoles.length > 0,
      `${id} states a non-empty minimum`,
    );
    for (const role of template.minimumRoles) {
      assert.ok(
        template.roles.includes(role),
        `${id} minimum role ${role} is one of its declared roles`,
      );
    }
  }
});

test("a low-risk selection staffs the declared minimum and nothing more", () => {
  for (const id of templateIds) {
    const template = templateCatalogue[id];
    const selection = minimalRoleSelection({ template: id, risk: "low" });
    assert.deepEqual(
      [...ids(selection)].sort(),
      [...template.minimumRoles].sort(),
      `${id} at low risk staffs exactly its minimum`,
    );
  }
});

test("escalation is monotone: a higher risk never removes a role", () => {
  for (const id of templateIds) {
    const template = templateCatalogue[id];
    const low = new Set(rolesForRisk(template, "low"));
    const medium = new Set(rolesForRisk(template, "medium"));
    const high = new Set(rolesForRisk(template, "high"));
    for (const role of low) {
      assert.ok(medium.has(role), `${id}: medium keeps low's ${role}`);
    }
    for (const role of medium) {
      assert.ok(high.has(role), `${id}: high keeps medium's ${role}`);
    }
    // High risk is the whole template, so nothing declared is ever unreachable.
    assert.deepEqual([...high].sort(), [...template.roles].sort());
  }
});

test("any tier that staffs a writer also staffs an independent assessor", () => {
  for (const id of templateIds) {
    for (const risk of risks) {
      const selected = rolesForRisk(templateCatalogue[id], risk);
      const writes = selected.filter((role) => roleCatalogue[role].mayWrite);
      if (writes.length === 0) continue;
      assert.ok(
        selected.some((role) => !roleCatalogue[role].mayWrite),
        `${id} at ${risk} risk staffs ${writes.join(", ")} with no assessor`,
      );
    }
  }
});

test("a minimal selection is a valid selection and becomes a sound plan", () => {
  for (const id of templateIds) {
    for (const risk of risks) {
      const selection = minimalRoleSelection({ template: id, risk });
      assert.equal(selection.template?.id, id);
      assert.equal(selection.oneBeforeMany, templateCatalogue[id].fansOut);
      // The domain validates the graph; a selection that cannot become a plan
      // is not a usable selection whatever the catalogue says.
      const plan = planFromSelection({
        goalId: "goal-1",
        goalRevision: 1,
        intent: "Staff the minimum this work needs",
        selection,
      });
      assert.equal(plan.tasks.length, selection.assignments.length);
      for (const task of plan.tasks) {
        assert.equal(task.goalRevision, 1);
        if (!roleCatalogue[task.role as RoleId].mayWrite) {
          assert.ok(
            task.scope.every((entry) => entry.access === "read"),
            `${id}/${risk}: ${task.role} must hold no write scope`,
          );
        }
      }
    }
  }
});

test("an unknown template or risk is refused, not interpreted", () => {
  assert.throws(
    () => minimalRoleSelection({ template: "refactor", risk: "low" }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "invalid_proposal" &&
      error.reason === "unknown_template",
  );
  assert.throws(
    () =>
      minimalRoleSelection({
        template: "bug",
        risk: "critical" as StaffingRisk,
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "unknown_risk",
  );
});

test("scope for a role the selection does not staff is refused, not dropped", () => {
  // `docs` is a real role and part of the feature template, but a low-risk
  // feature does not staff it. Ignoring the entry would hide that.
  assert.throws(
    () =>
      minimalRoleSelection({
        template: "feature",
        risk: "low",
        scopeByRole: { docs: [{ path: "docs", access: "write" }] },
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "scope_for_unstaffed_role",
  );
  // At high risk the same template does staff it, so the same entry applies.
  const high = minimalRoleSelection({
    template: "feature",
    risk: "high",
    scopeByRole: { docs: [{ path: "docs", access: "write" }] },
  });
  assert.ok(ids(high).includes("docs"));
});

test("narrowing scope cannot hand a read-only role write access", () => {
  // The catalogue's boundary still holds through this entry point: qa is
  // staffed at every tier of the bug template, and may not be given writes.
  assert.throws(
    () =>
      minimalRoleSelection({
        template: "bug",
        risk: "low",
        scopeByRole: { qa: [{ path: "tests", access: "write" }] },
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.code === "unauthorized" &&
      error.reason === "read_only_role",
  );
});

test("the selection a caller receives cannot be edited after validation", () => {
  const selection = minimalRoleSelection({ template: "quick", risk: "low" });
  const entry = selection.assignments[0]!;
  assert.throws(() => {
    (entry.scope as { length: number }).length = 0;
  });
  for (const item of entry.scope) {
    assert.throws(() => {
      (item as { access: string }).access = "write";
    });
  }
});
