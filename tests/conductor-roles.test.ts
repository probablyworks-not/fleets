// B5-17 (ADR-017, folding into B5-01) — the declared role catalogue. The
// advisor selects; code validates. No model is consulted anywhere here.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ConductorError,
  prdRoot,
  roleCatalogue,
  roleIds,
  templateCatalogue,
  templateIds,
  validateRoleSelection,
} from "@flock/runtime";
import type { RoleId } from "@flock/runtime";

test("every declared role states whether it may write, and what proves its work", () => {
  assert.deepEqual([...roleIds].sort(), [
    "backend",
    "design",
    "docs",
    "frontend",
    "fullstack",
    "pm",
    "qa",
    "reviewer",
    "tech-lead",
  ]);
  for (const id of roleIds) {
    const role = roleCatalogue[id];
    assert.equal(role.id, id);
    assert.ok(role.summary.length > 0, `${id} states what it is for`);
    assert.equal(typeof role.mayWrite, "boolean");
    // A role that may not write must not carry write scope by default either.
    if (!role.mayWrite) {
      assert.ok(
        role.defaultScope.every((scope) => scope.access === "read"),
        `${id} must not default to write scope`,
      );
    }
    // Checks are referenced by id and never defined here, so the verification
    // records stay the single source of truth.
    for (const checkId of role.requiredCheckIds) {
      assert.match(checkId, /^[a-z][a-z0-9-]*$/);
    }
  }
  // The roles whose whole value is independence from the work they assess.
  assert.equal(roleCatalogue.reviewer.mayWrite, false);
  assert.equal(roleCatalogue.qa.mayWrite, false);
  assert.equal(roleCatalogue.backend.mayWrite, true);
  // CON-06: the PM writes, because a PM that cannot write hands nothing over.
  // Its independence is a fenced path, not an inability to produce anything.
  assert.equal(roleCatalogue.pm.mayWrite, true);
  assert.deepEqual(
    roleCatalogue.pm.defaultScope.map((scope) => scope.path),
    [prdRoot],
  );
});

test("every template names only declared roles", () => {
  assert.deepEqual([...templateIds].sort(), [
    "bug",
    "data-batch",
    "design",
    "feature",
    "quick",
    "scope",
  ]);
  for (const id of templateIds) {
    const template = templateCatalogue[id];
    assert.ok(template.roles.length > 0);
    for (const role of template.roles) {
      assert.ok(
        roleIds.includes(role),
        `${id} names ${role}, which is not declared`,
      );
    }
    // Every template ends in a review, because nothing is accepted unreviewed.
    assert.ok(
      template.roles.includes("reviewer"),
      `${id} must include a reviewer`,
    );
  }
  // Only the batch template fans out, and so only it defers to one-before-many.
  assert.equal(templateCatalogue["data-batch"].fansOut, true);
  assert.equal(templateCatalogue.feature.fansOut, false);
});

test("a valid selection returns declarations, scope and required checks", () => {
  const selection = validateRoleSelection({
    template: "bug",
    assignments: [
      { role: "backend", scope: [{ path: "src/auth", access: "write" }] },
      { role: "qa", scope: [{ path: "tests", access: "read" }] },
      { role: "reviewer", scope: [] },
    ],
  });
  assert.equal(selection.template?.id, "bug");
  assert.equal(selection.assignments.length, 3);
  assert.deepEqual(selection.assignments[0]?.requiredCheckIds, [
    "typecheck",
    "lint",
    "unit",
  ]);
  assert.equal(selection.oneBeforeMany, false);
});

test("a role with no scope given falls back to its declared default", () => {
  const selection = validateRoleSelection({
    assignments: [{ role: "backend" } as never],
  });
  assert.deepEqual(selection.assignments[0]?.scope, [
    { path: "src", access: "write" },
  ]);
});

test("an unknown role or template is refused, never interpreted", () => {
  assert.throws(
    () =>
      validateRoleSelection({
        assignments: [{ role: "architect", scope: [] }],
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "unknown_role" &&
      /declared roles are/.test(error.message),
  );
  assert.throws(
    () =>
      validateRoleSelection({
        template: "refactor",
        assignments: [{ role: "backend", scope: [] }],
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "unknown_template",
  );
  // A declared role that this template does not use is also refused.
  assert.throws(
    () =>
      validateRoleSelection({
        template: "quick",
        assignments: [{ role: "design", scope: [] }],
      }),
    (error: unknown) =>
      error instanceof ConductorError &&
      error.reason === "role_not_in_template",
  );
});

test("a read-only role may never be given write scope", () => {
  // The safety boundary. Whoever asked, and whatever the template says.
  for (const role of ["reviewer", "qa"] as RoleId[]) {
    assert.throws(
      () =>
        validateRoleSelection({
          assignments: [{ role, scope: [{ path: "src", access: "write" }] }],
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "unauthorized" &&
        error.reason === "read_only_role" &&
        new RegExp(`Role ${role} may not hold write scope`).test(error.message),
      `${role} must not be given write scope`,
    );
  }
  // Read scope is fine for the same roles.
  const fine = validateRoleSelection({
    assignments: [
      { role: "reviewer", scope: [{ path: "src", access: "read" }] },
    ],
  });
  assert.equal(fine.assignments.length, 1);
});

test("CON-06: the pm may write its PRD and nothing else", () => {
  // The PM writes now, so "it cannot write" no longer protects the
  // separation between specifying work and doing it. A fenced path does.
  const inside = validateRoleSelection({
    assignments: [
      {
        role: "pm",
        scope: [{ path: `${prdRoot}/history.md`, access: "write" }],
      },
    ],
  });
  assert.deepEqual(inside.assignments[0]!.scope, [
    { path: `${prdRoot}/history.md`, access: "write" },
  ]);

  // The root itself, and a read anywhere, are both fine.
  assert.equal(
    validateRoleSelection({
      assignments: [
        {
          role: "pm",
          scope: [
            { path: prdRoot, access: "write" },
            { path: "src", access: "read" },
          ],
        },
      ],
    }).assignments.length,
    1,
  );

  const refused = [
    "src",
    "docs",
    "docs/prdx",
    `${prdRoot}/../../src`,
    `${prdRoot}/..`,
  ];
  for (const path of refused) {
    assert.throws(
      () =>
        validateRoleSelection({
          assignments: [{ role: "pm", scope: [{ path, access: "write" }] }],
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "unauthorized" &&
        error.reason === "pm_writes_outside_prd",
      `pm must not be given write scope on ${path}`,
    );
  }
});

test("CON-06: a scope template staffs the pm, and never the pm alone", () => {
  const scope = templateCatalogue.scope;
  assert.deepEqual([...scope.roles], ["pm", "reviewer"]);
  // `pm` writes, so the invariant that every tier with a writer also has an
  // independent assessor forbids a PRD nobody reads.
  assert.ok(scope.minimumRoles.includes("reviewer"));
  assert.ok(
    scope.minimumRoles.some((role) => !roleCatalogue[role].mayWrite),
    "a PRD is read by someone who did not write it",
  );
});

test("an empty or duplicated selection is refused", () => {
  assert.throws(
    () => validateRoleSelection({ assignments: [] }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "empty_selection",
  );
  assert.throws(
    () =>
      validateRoleSelection({
        assignments: [
          { role: "backend", scope: [{ path: "src/a", access: "write" }] },
          { role: "backend", scope: [{ path: "src/b", access: "write" }] },
        ],
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.reason === "duplicate_role",
  );
});

test("a fan-out template defers to one item before many", () => {
  const batch = validateRoleSelection({
    template: "data-batch",
    assignments: [
      { role: "backend", scope: [{ path: "src/import", access: "write" }] },
      { role: "reviewer", scope: [] },
    ],
  });
  assert.equal(batch.oneBeforeMany, true, "one result is seen before the rest");
  const feature = validateRoleSelection({
    template: "feature",
    assignments: [
      { role: "backend", scope: [] },
      { role: "reviewer", scope: [] },
    ],
  });
  assert.equal(feature.oneBeforeMany, false);
});

test("the catalogue is frozen, so a selection cannot edit a declaration", () => {
  assert.throws(() => {
    (roleCatalogue as unknown as Record<string, unknown>).reviewer = {
      mayWrite: true,
    };
  });
  assert.throws(() => {
    (roleCatalogue.reviewer as unknown as Record<string, unknown>).mayWrite =
      true;
  });
  assert.equal(roleCatalogue.reviewer.mayWrite, false);
});

test("a validated selection cannot be widened through a caller's alias", () => {
  // BUG-044 (V-002), found by independent verification. `Object.freeze([...x])`
  // freezes the array and leaves its entry objects mutable, so a caller that
  // kept a reference could flip `access` to "write" after validation and hand
  // a read-only role write scope — defeating the one boundary this function
  // exists to hold. Proven here for every read-only role.
  for (const role of ["reviewer", "qa", "pm"] as const) {
    const entry = { path: "src", access: "read" as "read" | "write" };
    const selection = validateRoleSelection({
      template: null,
      assignments: [{ role, scope: [entry] }],
    });
    entry.access = "write";

    const validated = selection.assignments[0]!.scope;
    assert.ok(Object.isFrozen(validated), `${role}: the array is frozen`);
    assert.ok(
      validated.every((item) => Object.isFrozen(item)),
      `${role}: every entry is frozen, not just the array`,
    );
    assert.deepEqual(
      validated.map((item) => [item.path, item.access]),
      [["src", "read"]],
      `${role}: the validated scope is unaffected by the caller's mutation`,
    );
  }
});

test("a frozen entry cannot be reassigned even with a direct reference", () => {
  const selection = validateRoleSelection({
    template: null,
    assignments: [
      { role: "reviewer", scope: [{ path: "src", access: "read" }] },
    ],
  });
  const entry = selection.assignments[0]!.scope[0]!;
  // Non-strict assignment to a frozen object is silently ignored; the point is
  // that the value does not change, however it is attacked.
  try {
    (entry as { access: string }).access = "write";
  } catch {
    // Strict mode throws; either outcome is acceptable.
  }
  assert.equal(entry.access, "read");
});
