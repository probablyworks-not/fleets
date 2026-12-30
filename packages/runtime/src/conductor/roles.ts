/**
 * B5-17 (ADR-017, folding into B5-01) — the declared role catalogue.
 *
 * A role is a **declaration**, not a prompt: what it is for, what scope it may
 * touch by default, whether it may write at all, and which checks its work must
 * satisfy. The advisor selects roles and a template; **code validates the
 * selection**, and an unknown role or template is refused rather than
 * interpreted. Nothing here consults a model.
 *
 * Two rules in here are safety boundaries rather than conveniences:
 *
 *  - **A read-only role may never be given write scope.** The reviewer and the
 *    verifier do not edit the implementation they judge. Reviewer independence
 *    is a policy boundary, not a pretend identity, so it is enforced where a
 *    selection is validated rather than left to whoever writes the plan.
 *  - **One item before many.** A template that fans out must begin with exactly
 *    one task, so a first result is seen before the same mistake is made in
 *    parallel across a dozen.
 */

import { ConductorError } from "./contract.ts";
import type { Scope } from "@flock/domain";

export type RoleId =
  | "pm"
  | "tech-lead"
  | "backend"
  | "design"
  | "qa"
  | "reviewer"
  | "docs";

export type RoleDeclaration = Readonly<{
  id: RoleId;
  title: string;
  /** What this role is accountable for. Data for a reader, not an instruction. */
  summary: string;
  /**
   * Whether the role may hold write scope at all. False for roles whose whole
   * value is independence from the work they assess.
   */
  mayWrite: boolean;
  /** Scope the role is expected to touch when nothing narrower is stated. */
  defaultScope: readonly Scope[];
  /** Check ids the role's work must satisfy. Ids only, never definitions. */
  requiredCheckIds: readonly string[];
}>;

/**
 * Checks are referenced by id and never defined here, so the verification
 * records stay the single source of truth for what a check is and whether it
 * passed — the same boundary B5-08 holds for specifications.
 */
export const roleCatalogue: Readonly<Record<RoleId, RoleDeclaration>> =
  Object.freeze({
    pm: Object.freeze({
      id: "pm",
      title: "Product manager",
      summary: "Owns intake, scope and the ordered task breakdown.",
      mayWrite: false,
      defaultScope: Object.freeze([]),
      requiredCheckIds: Object.freeze([]),
    }),
    "tech-lead": Object.freeze({
      id: "tech-lead",
      title: "Tech lead",
      summary: "Owns interfaces and decision records; no large rewrites.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: "docs", access: "write" as const }),
      ]),
      requiredCheckIds: Object.freeze(["typecheck"]),
    }),
    backend: Object.freeze({
      id: "backend",
      title: "Backend engineer",
      summary: "Implements within an assigned module, with tests.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: "src", access: "write" as const }),
      ]),
      requiredCheckIds: Object.freeze(["typecheck", "lint", "unit"]),
    }),
    design: Object.freeze({
      id: "design",
      title: "Designer",
      summary: "Owns interface design references and visual decisions.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: "design", access: "write" as const }),
      ]),
      requiredCheckIds: Object.freeze([]),
    }),
    qa: Object.freeze({
      id: "qa",
      title: "QA verifier",
      summary:
        "Runs the protected checks and captures independent evidence. Does not edit the implementation it assesses.",
      mayWrite: false,
      defaultScope: Object.freeze([
        Object.freeze({ path: "tests", access: "read" as const }),
      ]),
      requiredCheckIds: Object.freeze([]),
    }),
    reviewer: Object.freeze({
      id: "reviewer",
      title: "Reviewer",
      summary:
        "Reads the diff and the evidence and raises blocking findings. Independence is a policy boundary, not a pretend identity.",
      mayWrite: false,
      defaultScope: Object.freeze([]),
      requiredCheckIds: Object.freeze([]),
    }),
    docs: Object.freeze({
      id: "docs",
      title: "Documentation",
      summary: "Updates records with sources; proposals never become rules.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: "docs", access: "write" as const }),
      ]),
      requiredCheckIds: Object.freeze([]),
    }),
  });

export const roleIds: readonly RoleId[] = Object.freeze(
  Object.keys(roleCatalogue) as RoleId[],
);

export type TemplateId = "feature" | "bug" | "quick" | "design" | "data-batch";

export type WorkTemplate = Readonly<{
  id: TemplateId;
  title: string;
  /** Roles this template may use, in the order it expects them. */
  roles: readonly RoleId[];
  /**
   * Whether work under this template may fan out across several items. When it
   * may, exactly one item goes first.
   */
  fansOut: boolean;
}>;

export const templateCatalogue: Readonly<Record<TemplateId, WorkTemplate>> =
  Object.freeze({
    feature: Object.freeze({
      id: "feature",
      title: "Feature",
      roles: Object.freeze<RoleId[]>([
        "pm",
        "tech-lead",
        "backend",
        "qa",
        "reviewer",
        "docs",
      ]),
      fansOut: false,
    }),
    bug: Object.freeze({
      id: "bug",
      title: "Bug",
      roles: Object.freeze<RoleId[]>(["backend", "qa", "reviewer"]),
      fansOut: false,
    }),
    quick: Object.freeze({
      id: "quick",
      title: "Quick change",
      roles: Object.freeze<RoleId[]>(["backend", "reviewer"]),
      fansOut: false,
    }),
    design: Object.freeze({
      id: "design",
      title: "Design",
      roles: Object.freeze<RoleId[]>(["pm", "design", "reviewer"]),
      fansOut: false,
    }),
    "data-batch": Object.freeze({
      id: "data-batch",
      title: "Data batch",
      roles: Object.freeze<RoleId[]>(["backend", "qa", "reviewer"]),
      fansOut: true,
    }),
  });

export const templateIds: readonly TemplateId[] = Object.freeze(
  Object.keys(templateCatalogue) as TemplateId[],
);

export type RoleAssignmentInput = Readonly<{
  role: string;
  scope: readonly Scope[];
}>;

export type ValidatedSelection = Readonly<{
  template: WorkTemplate | null;
  assignments: readonly Readonly<{
    role: RoleDeclaration;
    scope: readonly Scope[];
    requiredCheckIds: readonly string[];
  }>[];
  /** True when exactly one item must complete before any fan-out. */
  oneBeforeMany: boolean;
}>;

function declaration(role: string): RoleDeclaration {
  const found = (roleCatalogue as Record<string, RoleDeclaration | undefined>)[
    role
  ];
  if (!found) {
    throw new ConductorError(
      "invalid_proposal",
      `Unknown role ${JSON.stringify(role)}; declared roles are ${roleIds.join(", ")}`,
      "unknown_role",
    );
  }
  return found;
}

/**
 * Validates a selection of roles against the catalogue and, when one is named,
 * against the template's own declared roles.
 *
 * A selection that fails is refused rather than trimmed to fit: quietly
 * dropping a role a model asked for would hide what it actually proposed.
 */
export function validateRoleSelection(
  input: Readonly<{
    template?: string | null;
    assignments: readonly RoleAssignmentInput[];
  }>,
): ValidatedSelection {
  if (
    !input ||
    typeof input !== "object" ||
    !Array.isArray(input.assignments)
  ) {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a role selection with a list of assignments",
      "not_a_selection",
    );
  }
  let template: WorkTemplate | null = null;
  if (input.template !== undefined && input.template !== null) {
    const found = (
      templateCatalogue as Record<string, WorkTemplate | undefined>
    )[input.template];
    if (!found) {
      throw new ConductorError(
        "invalid_proposal",
        `Unknown template ${JSON.stringify(input.template)}; declared templates are ${templateIds.join(", ")}`,
        "unknown_template",
      );
    }
    template = found;
  }
  if (input.assignments.length === 0) {
    throw new ConductorError(
      "invalid_proposal",
      "A selection needs at least one assignment",
      "empty_selection",
    );
  }

  const seen = new Set<string>();
  const assignments = input.assignments.map((entry) => {
    if (!entry || typeof entry !== "object") {
      throw new ConductorError(
        "invalid_proposal",
        "Expected an assignment object",
        "not_an_object",
      );
    }
    const role = declaration(entry.role);
    if (seen.has(role.id)) {
      // Two assignments to one role in one selection hide which is accountable.
      throw new ConductorError(
        "invalid_proposal",
        `Role ${role.id} appears twice in one selection`,
        "duplicate_role",
      );
    }
    seen.add(role.id);
    if (template && !template.roles.includes(role.id)) {
      throw new ConductorError(
        "invalid_proposal",
        `Role ${role.id} is not part of the ${template.id} template`,
        "role_not_in_template",
      );
    }
    const scope: readonly Scope[] = Array.isArray(entry.scope)
      ? (entry.scope as readonly Scope[])
      : role.defaultScope;
    // The safety boundary: a role whose value is independence from the work
    // does not get write access to it, whoever asked.
    if (!role.mayWrite) {
      const writes = scope.filter((item) => item.access === "write");
      if (writes.length > 0) {
        throw new ConductorError(
          "unauthorized",
          `Role ${role.id} may not hold write scope: ${writes.map((item) => item.path).join(", ")}`,
          "read_only_role",
        );
      }
    }
    return Object.freeze({
      role,
      // Each entry is COPIED and frozen, not just the array. BUG-044: a
      // shallow freeze left the caller holding an alias to its own objects, so
      // flipping `access` to "write" after validation handed a read-only role
      // write scope — the exact boundary this function exists to hold. A
      // validated capability that the caller can still edit is not a
      // capability; it is a suggestion.
      scope: Object.freeze(
        scope.map((entry) =>
          Object.freeze({ path: entry.path, access: entry.access }),
        ),
      ),
      requiredCheckIds: role.requiredCheckIds,
    });
  });

  // Reviewer independence, stated as a property of the selection rather than
  // hoped for: the same selection may not make one role both the writer and
  // the reviewer, because a reviewer that wrote the code reviews itself.
  const writers = assignments.filter((entry) =>
    entry.scope.some((item) => item.access === "write"),
  );
  for (const entry of assignments) {
    if (
      (entry.role.id === "reviewer" || entry.role.id === "qa") &&
      writers.some((writer) => writer.role.id === entry.role.id)
    ) {
      throw new ConductorError(
        "unauthorized",
        `Role ${entry.role.id} cannot both write and assess the same work`,
        "reviewer_not_independent",
      );
    }
  }

  return Object.freeze({
    template,
    assignments: Object.freeze(assignments),
    oneBeforeMany: template?.fansOut ?? false,
  });
}
