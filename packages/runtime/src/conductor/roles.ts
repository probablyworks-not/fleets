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
import type { Risk, Scope } from "@flock/domain";

export type RoleId =
  | "pm"
  | "tech-lead"
  | "backend"
  | "frontend"
  | "fullstack"
  | "design"
  | "qa"
  | "reviewer"
  | "docs";

/**
 * CON-06 — the only place a product manager may write.
 *
 * A PM that cannot write cannot hand anything over, so `pm` holds write scope
 * for the one artifact it owns. That is a smaller change than it looks only
 * because the path is fenced here: "the PM does not implement" stops being a
 * sentence in a prompt and becomes a condition a selection is checked against.
 */
export const prdRoot = "docs/prd";

/** True when `path` is the PRD root itself or lies beneath it. */
export function insidePrdRoot(path: string): boolean {
  if (typeof path !== "string" || !path) return false;
  const parts = path.split("/");
  // `docs/prd/../../src` resolves outside the root it appears to name.
  if (parts.some((part) => part === "." || part === "..")) return false;
  const root = prdRoot.split("/");
  return (
    parts.length >= root.length &&
    root.every((part, index) => parts[index] === part)
  );
}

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
      summary:
        "Owns intake, scope and the ordered task breakdown, and writes the PRD. Writes nothing outside the PRD path: it specifies the work, it does not implement it.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: prdRoot, access: "write" as const }),
      ]),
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
    frontend: Object.freeze({
      id: "frontend",
      title: "Frontend engineer",
      summary:
        "Implements interface and client code within an assigned module, with tests.",
      mayWrite: true,
      defaultScope: Object.freeze([
        Object.freeze({ path: "src", access: "write" as const }),
      ]),
      requiredCheckIds: Object.freeze(["typecheck", "lint", "unit"]),
    }),
    fullstack: Object.freeze({
      id: "fullstack",
      title: "Full-stack engineer",
      summary:
        "Implements across client and server for work too small to split between two engineers.",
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

export type TemplateId =
  | "feature"
  | "bug"
  | "quick"
  | "scope"
  | "design"
  | "data-batch";

export type WorkTemplate = Readonly<{
  id: TemplateId;
  title: string;
  /** Roles this template may use, in the order it expects them. */
  roles: readonly RoleId[];
  /**
   * The fewest roles this template is ever staffed with — its low-risk floor.
   * Declared per template rather than derived, so what counts as the minimum
   * is auditable instead of being the output of a heuristic. Always a subset
   * of `roles`, and always enough to satisfy the independence rule below.
   */
  minimumRoles: readonly RoleId[];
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
        "frontend",
        "qa",
        "reviewer",
        "docs",
      ]),
      minimumRoles: Object.freeze<RoleId[]>(["backend", "qa"]),
      fansOut: false,
    }),
    bug: Object.freeze({
      id: "bug",
      title: "Bug",
      roles: Object.freeze<RoleId[]>(["backend", "qa", "reviewer"]),
      minimumRoles: Object.freeze<RoleId[]>(["backend", "qa"]),
      fansOut: false,
    }),
    quick: Object.freeze({
      id: "quick",
      title: "Quick change",
      roles: Object.freeze<RoleId[]>(["backend", "reviewer"]),
      minimumRoles: Object.freeze<RoleId[]>(["backend", "reviewer"]),
      fansOut: false,
    }),
    scope: Object.freeze({
      id: "scope",
      title: "Scope a feature",
      /**
       * A PRD-only ticket: the PM writes the specification and nobody
       * implements from it yet. The reviewer is not optional padding — `pm`
       * now writes, and every tier that staffs a writer staffs an independent
       * assessor, so a PRD is read by someone who did not write it.
       */
      roles: Object.freeze<RoleId[]>(["pm", "reviewer"]),
      minimumRoles: Object.freeze<RoleId[]>(["pm", "reviewer"]),
      fansOut: false,
    }),
    design: Object.freeze({
      id: "design",
      title: "Design",
      roles: Object.freeze<RoleId[]>(["pm", "design", "reviewer"]),
      minimumRoles: Object.freeze<RoleId[]>(["design", "reviewer"]),
      fansOut: false,
    }),
    "data-batch": Object.freeze({
      id: "data-batch",
      title: "Data batch",
      roles: Object.freeze<RoleId[]>(["backend", "qa", "reviewer"]),
      minimumRoles: Object.freeze<RoleId[]>(["backend", "qa"]),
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
    // CON-06, the second safety boundary: the product manager writes, but only
    // the artifact it owns. A PM holding `src` is a PM implementing the work
    // it specified, which is the separation this role exists to create. It is
    // refused here, where a selection becomes a capability, rather than asked
    // for in a prompt the model may ignore.
    if (role.id === "pm") {
      const outside = scope.filter(
        (item) => item.access === "write" && !insidePrdRoot(item.path),
      );
      if (outside.length > 0) {
        throw new ConductorError(
          "unauthorized",
          `Role pm may write only inside ${prdRoot}: ${outside.map((item) => item.path).join(", ")}`,
          "pm_writes_outside_prd",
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

/* ------------------------------------------------------------------ *
 * B5-01 — minimal role selection                                       *
 * ------------------------------------------------------------------ */

/**
 * How much caution the staffing needs. This is the *only* input that may add
 * roles: a caller cannot ask for more people without saying why, and the why
 * is a risk label that the plan's own task contracts already carry.
 */
export type StaffingRisk = Risk;

/**
 * The roles a template is staffed with at a given risk, fewest first.
 *
 * Escalation is declared, not inferred:
 *
 *  - **low** — the template's own `minimumRoles`, and nothing else.
 *  - **medium** — adds the template's independent assessors (`qa`, `reviewer`),
 *    because work worth calling medium risk is work worth checking twice.
 *  - **high** — every role the template declares.
 *
 * Two properties hold by construction and are asserted in the tests rather
 * than trusted here: escalation is **monotone** (a higher risk never removes
 * a role), and every tier that contains a writer also contains an independent
 * assessor. The second is the reason `minimumRoles` is declared per template
 * instead of being "whatever the caller asked for minus the optional ones".
 */
export function rolesForRisk(
  template: WorkTemplate,
  risk: StaffingRisk,
): readonly RoleId[] {
  const wanted = new Set<RoleId>(template.minimumRoles);
  if (risk === "medium" || risk === "high") {
    for (const id of ["qa", "reviewer"] as const) {
      if (template.roles.includes(id)) wanted.add(id);
    }
  }
  if (risk === "high") for (const id of template.roles) wanted.add(id);
  // Returned in the template's own declared order, which is the order the
  // staffing stages read, so the selection reads the way the work runs.
  return Object.freeze(template.roles.filter((id) => wanted.has(id)));
}

/**
 * Builds the smallest sound selection for a template at a risk, and validates
 * it through the same `validateRoleSelection` any other selection goes through.
 *
 * This exists so nothing has to hand-list roles to staff ordinary work. The
 * guidance it encodes — do not assign agents the work does not need — is a
 * standing project rule, so leaving it to each caller's judgement would mean
 * enforcing it nowhere.
 *
 * `scopeByRole` narrows a role's default scope. It can only narrow: an entry
 * for a role the selection does not contain is refused rather than ignored,
 * because silently dropping it would hide what the caller actually asked for.
 */
export function minimalRoleSelection(
  input: Readonly<{
    template: string;
    risk: StaffingRisk;
    scopeByRole?: Readonly<Record<string, readonly Scope[]>>;
  }>,
): ValidatedSelection {
  if (!input || typeof input !== "object") {
    throw new ConductorError(
      "invalid_proposal",
      "Expected a template and a risk",
      "not_a_selection",
    );
  }
  if (!["low", "medium", "high"].includes(input.risk)) {
    throw new ConductorError(
      "invalid_proposal",
      `Unknown risk ${JSON.stringify(input.risk)}; declared risks are low, medium, high`,
      "unknown_risk",
    );
  }
  const template = (
    templateCatalogue as Record<string, WorkTemplate | undefined>
  )[input.template];
  if (!template) {
    throw new ConductorError(
      "invalid_proposal",
      `Unknown template ${JSON.stringify(input.template)}; declared templates are ${templateIds.join(", ")}`,
      "unknown_template",
    );
  }
  const selected = rolesForRisk(template, input.risk);
  const overrides = input.scopeByRole ?? {};
  for (const role of Object.keys(overrides)) {
    if (!selected.includes(role as RoleId)) {
      throw new ConductorError(
        "invalid_proposal",
        `Scope was given for role ${JSON.stringify(role)}, which this selection does not staff`,
        "scope_for_unstaffed_role",
      );
    }
  }
  return validateRoleSelection({
    template: template.id,
    assignments: selected.map((id) => ({
      role: id,
      scope: overrides[id] ?? roleCatalogue[id].defaultScope,
    })),
  });
}
