/**
 * B5-08 — delta specifications.
 *
 * A specification is the **accepted** statement of required behaviour for one
 * project. The design follows OpenSpec's separation of a proposal from an
 * accepted spec, implemented natively with zero dependencies (see
 * `imports/OSS-09/RECORD.md`):
 *
 *  - A spec begins empty at version 0. It has exactly one way to change: a
 *    change proposal carrying deltas, which a human accepts or rejects.
 *  - Accepting appends a new immutable version with the whole resulting
 *    requirement set. Nothing edits a version in place, and a proposal that was
 *    never accepted never becomes part of the spec. **A proposed requirement is
 *    not an accepted requirement.**
 *  - A proposal is bound to the base version it was written against and to a
 *    digest of its own content. Accepting a proposal whose touched requirements
 *    have since changed is refused as stale rather than silently reapplied.
 *  - A requirement **references** an acceptance contract or a check by id and
 *    never restates its definition, so this is not a second source of truth for
 *    anything the control plane already owns, and not a second scheduler.
 */

import { createHash } from "node:crypto";

export type SpecOperation = "add" | "modify" | "remove";

export type SpecChangeStatus =
  | "proposed"
  | "accepted"
  | "rejected"
  | "withdrawn";

/**
 * A behaviour expectation in WHEN/THEN form. A requirement states what must
 * hold; a scenario states how you would see it holding. Added after the
 * OpenSpec evaluation found this missing (ADR-016).
 */
export type SpecScenario = Readonly<{
  ordinal: number;
  name: string;
  whens: readonly string[];
  thens: readonly string[];
}>;

/**
 * The memory a requirement came from. A **reference**, never a copy: memory
 * stays the single source of truth for what was learned, and this records only
 * which record and revision motivated the requirement.
 */
export type SpecMotivation = Readonly<{
  memoryId: string;
  memoryRevision: number;
}>;

export type SpecRequirement = Readonly<{
  requirementId: string;
  ordinal: number;
  statement: string;
  rationale: string;
  scenarios: readonly SpecScenario[];
  /** The memory that motivated this requirement, if one is recorded. */
  motivation: SpecMotivation | null;
  /** A reference to the acceptance contract this requirement is proved by. */
  contractId: string | null;
  /** A reference to the check that proves it. Never the check's definition. */
  checkId: string | null;
  digest: string;
}>;

export type SpecVersion = Readonly<{
  projectId: string;
  specId: string;
  version: number;
  /** The change that produced this version; null for the empty version 0. */
  changeId: string | null;
  summary: string;
  createdAt: string;
  createdBy: string;
  requirementCount: number;
  digest: string;
}>;

export type Spec = Readonly<{
  projectId: string;
  specId: string;
  title: string;
  createdAt: string;
  createdBy: string;
}>;

export type SpecDelta = Readonly<{
  ordinal: number;
  operation: SpecOperation;
  requirementId: string;
  statement: string | null;
  rationale: string | null;
  scenarios: readonly SpecScenario[];
  motivation: SpecMotivation | null;
  contractId: string | null;
  checkId: string | null;
  /** The digest of the requirement this delta expects to find; null for `add`. */
  expectedDigest: string | null;
}>;

export type SpecScenarioInput = Readonly<{
  name: string;
  whens: readonly string[];
  thens: readonly string[];
}>;

export type SpecDeltaInput = Readonly<{
  operation: SpecOperation;
  requirementId: string;
  statement?: string | null;
  rationale?: string | null;
  scenarios?: readonly SpecScenarioInput[];
  memoryId?: string | null;
  memoryRevision?: number | null;
  contractId?: string | null;
  checkId?: string | null;
  expectedDigest?: string | null;
}>;

export type SpecChange = Readonly<{
  projectId: string;
  changeId: string;
  specId: string;
  baseVersion: number;
  title: string;
  rationale: string;
  status: SpecChangeStatus;
  proposedBy: string;
  proposedAt: string;
  digest: string;
}>;

export type SpecChangeDecision = Readonly<{
  projectId: string;
  changeId: string;
  decision: "accepted" | "rejected" | "withdrawn";
  actor: string;
  reason: string | null;
  decidedAt: string;
  proposalDigest: string;
  resultingVersion: number | null;
}>;

export type SpecChangeView = Readonly<{
  change: SpecChange;
  deltas: readonly SpecDelta[];
  decision: SpecChangeDecision | null;
}>;

export type SpecView = Readonly<{
  spec: Spec;
  version: SpecVersion;
  requirements: readonly SpecRequirement[];
}>;

export type SpecAction = "define" | "propose" | "decide" | "read";

export type SpecAuthorization = (
  actor: string,
  projectId: string,
  action: SpecAction,
) => boolean;

type ErrorCode =
  | "invalid_input"
  | "not_found"
  | "unauthorized"
  | "stale_revision"
  | "invalid_state"
  | "already_decided"
  | "conflict";

export class SpecError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "SpecError";
    this.code = code;
  }
}

export type SpecRepository = {
  transaction<T>(work: () => T): T;
  projectExists(projectId: string): boolean;
  spec(projectId: string, specId: string): Spec | undefined;
  createSpec(spec: Spec): void;
  latestVersion(projectId: string, specId: string): SpecVersion | undefined;
  version(
    projectId: string,
    specId: string,
    version: number,
  ): SpecVersion | undefined;
  versions(projectId: string, specId: string): readonly SpecVersion[];
  requirements(
    projectId: string,
    specId: string,
    version: number,
  ): readonly SpecRequirement[];
  appendVersion(
    version: SpecVersion,
    requirements: readonly SpecRequirement[],
  ): void;
  createChange(change: SpecChange, deltas: readonly SpecDelta[]): void;
  change(projectId: string, changeId: string): SpecChange | undefined;
  deltas(projectId: string, changeId: string): readonly SpecDelta[];
  setChangeStatus(
    projectId: string,
    changeId: string,
    status: SpecChangeStatus,
  ): void;
  recordDecision(decision: SpecChangeDecision): void;
  decision(projectId: string, changeId: string): SpecChangeDecision | undefined;
  listSpecs(projectId: string, afterId: string, limit: number): readonly Spec[];
  listChanges(
    projectId: string,
    specId: string,
    status: SpecChangeStatus | null,
    afterId: string,
    limit: number,
  ): readonly SpecChange[];
};

const operations: readonly SpecOperation[] = ["add", "modify", "remove"];

function label(value: unknown, limit = 256): value is string {
  return (
    typeof value === "string" &&
    value.length <= limit &&
    !!value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}

function prose(value: unknown, limit = 8192): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= limit;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hex64(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** The canonical preimage a requirement's digest is taken over. */
export function specRequirementPreimage(
  requirement: Omit<SpecRequirement, "digest" | "ordinal">,
): string {
  return JSON.stringify([
    requirement.requirementId,
    requirement.statement,
    requirement.rationale,
    requirement.contractId,
    requirement.checkId,
    // Scenarios and motivation are part of what was accepted, so changing
    // either changes the requirement's digest and makes a pending delta stale.
    requirement.scenarios.map((scenario) => [
      scenario.ordinal,
      scenario.name,
      scenario.whens,
      scenario.thens,
    ]),
    requirement.motivation,
  ]);
}

/** The canonical preimage a spec version's digest is taken over. */
export function specVersionPreimage(
  version: Omit<SpecVersion, "digest">,
  requirements: readonly SpecRequirement[],
): string {
  return JSON.stringify([
    version.projectId,
    version.specId,
    version.version,
    version.changeId,
    requirements.map((requirement) => [
      requirement.ordinal,
      requirement.requirementId,
      requirement.digest,
    ]),
  ]);
}

/** The canonical preimage a change proposal's digest is taken over. */
export function specChangePreimage(
  change: Omit<SpecChange, "digest" | "status">,
  deltas: readonly SpecDelta[],
): string {
  return JSON.stringify([
    change.projectId,
    change.specId,
    change.changeId,
    change.baseVersion,
    change.title,
    change.rationale,
    deltas.map((delta) => [
      delta.ordinal,
      delta.operation,
      delta.requirementId,
      delta.statement,
      delta.rationale,
      delta.contractId,
      delta.checkId,
      delta.expectedDigest,
      delta.scenarios.map((scenario) => [
        scenario.ordinal,
        scenario.name,
        scenario.whens,
        scenario.thens,
      ]),
      delta.motivation,
    ]),
  ]);
}

function validateScenarios(
  input: unknown,
  requirementId: string,
): SpecScenario[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    throw new SpecError("invalid_input", "Expected a list of scenarios");
  }
  if (input.length > 50) {
    throw new SpecError(
      "invalid_input",
      "Too many scenarios on one requirement",
    );
  }
  const names = new Set<string>();
  return input.map((raw: SpecScenarioInput, ordinal: number): SpecScenario => {
    if (!raw || typeof raw !== "object") {
      throw new SpecError("invalid_input", "Expected a scenario object");
    }
    if (!label(raw.name, 256)) {
      throw new SpecError("invalid_input", "Invalid scenario name");
    }
    // Names identify a scenario within a requirement, so they must be unique:
    // two scenarios with one name cannot both be referred to.
    if (names.has(raw.name)) {
      throw new SpecError(
        "invalid_input",
        `Requirement ${requirementId} has two scenarios named ${raw.name}`,
      );
    }
    names.add(raw.name);
    const clause = (value: unknown, field: string): string[] => {
      if (!Array.isArray(value) || value.length === 0) {
        throw new SpecError(
          "invalid_input",
          `Scenario ${raw.name} needs at least one ${field}`,
        );
      }
      if (value.length > 20) {
        throw new SpecError("invalid_input", `Too many ${field} clauses`);
      }
      return value.map((entry) => {
        if (!prose(entry, 2048)) {
          throw new SpecError("invalid_input", `Invalid ${field} clause`);
        }
        return entry;
      });
    };
    return Object.freeze({
      ordinal,
      name: raw.name,
      whens: Object.freeze(clause(raw.whens, "WHEN")),
      thens: Object.freeze(clause(raw.thens, "THEN")),
    });
  });
}

function validateMotivation(raw: SpecDeltaInput): SpecMotivation | null {
  const memoryId = raw.memoryId ?? null;
  const memoryRevision = raw.memoryRevision ?? null;
  if (memoryId === null && memoryRevision === null) return null;
  // A motivation names an exact revision or nothing: pointing at a memory
  // without saying which revision motivated the requirement is not provenance.
  if (memoryId === null || memoryRevision === null) {
    throw new SpecError(
      "invalid_input",
      "A motivation needs both a memory id and the revision it refers to",
    );
  }
  if (!label(memoryId, 128)) {
    throw new SpecError("invalid_input", "Invalid motivating memory id");
  }
  if (!Number.isSafeInteger(memoryRevision) || memoryRevision < 1) {
    throw new SpecError("invalid_input", "Invalid motivating memory revision");
  }
  return Object.freeze({ memoryId, memoryRevision });
}

type NormalizedDelta = Omit<SpecDelta, "ordinal">;

function validateDeltas(input: unknown): NormalizedDelta[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new SpecError(
      "invalid_input",
      "A change must carry at least one delta",
    );
  }
  if (input.length > 200) {
    throw new SpecError("invalid_input", "Too many deltas in one change");
  }
  const seen = new Set<string>();
  return input.map((raw: SpecDeltaInput): NormalizedDelta => {
    if (!raw || typeof raw !== "object") {
      throw new SpecError("invalid_input", "Expected a delta object");
    }
    if (!operations.includes(raw.operation)) {
      throw new SpecError("invalid_input", "Invalid delta operation");
    }
    if (!label(raw.requirementId, 128)) {
      throw new SpecError("invalid_input", "Invalid requirement id");
    }
    // One delta per requirement: two deltas touching the same requirement would
    // make the result depend on application order.
    if (seen.has(raw.requirementId)) {
      throw new SpecError(
        "invalid_input",
        `Two deltas touch requirement ${raw.requirementId}`,
      );
    }
    seen.add(raw.requirementId);
    const contractId = raw.contractId ?? null;
    const checkId = raw.checkId ?? null;
    if (contractId !== null && !label(contractId, 128)) {
      throw new SpecError("invalid_input", "Invalid contract reference");
    }
    if (checkId !== null && !label(checkId, 128)) {
      throw new SpecError("invalid_input", "Invalid check reference");
    }
    const expectedDigest = raw.expectedDigest ?? null;
    if (raw.operation === "add") {
      if (expectedDigest !== null) {
        throw new SpecError(
          "invalid_input",
          "An addition cannot expect an existing requirement",
        );
      }
    } else if (!hex64(expectedDigest)) {
      throw new SpecError(
        "invalid_input",
        `A ${raw.operation} must name the digest of the requirement it changes`,
      );
    }
    if (raw.operation === "remove") {
      if (raw.statement != null || raw.rationale != null) {
        throw new SpecError(
          "invalid_input",
          "A removal cannot carry replacement text",
        );
      }
      if (raw.scenarios?.length) {
        throw new SpecError(
          "invalid_input",
          "A removal cannot carry scenarios",
        );
      }
      return {
        operation: raw.operation,
        requirementId: raw.requirementId,
        statement: null,
        rationale: null,
        contractId: null,
        checkId: null,
        expectedDigest,
        scenarios: [],
        motivation: null,
      };
    }
    if (!prose(raw.statement)) {
      throw new SpecError("invalid_input", "Invalid requirement statement");
    }
    if (!prose(raw.rationale)) {
      throw new SpecError("invalid_input", "Invalid requirement rationale");
    }
    return {
      operation: raw.operation,
      requirementId: raw.requirementId,
      statement: raw.statement,
      rationale: raw.rationale,
      contractId,
      checkId,
      expectedDigest,
      scenarios: Object.freeze(
        validateScenarios(raw.scenarios, raw.requirementId),
      ),
      motivation: validateMotivation(raw),
    };
  });
}

export function specService(
  records: SpecRepository,
  authorize: SpecAuthorization,
  clock: () => Date,
  createId: () => string,
) {
  function now(): string {
    return clock()
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
  }

  function permit(actor: string, projectId: string, action: SpecAction) {
    if (!label(actor)) throw new SpecError("invalid_input", "Invalid actor");
    if (!label(projectId, 128)) {
      throw new SpecError("invalid_input", "Invalid project id");
    }
    if (!records.projectExists(projectId)) {
      throw new SpecError("not_found", "Project is not registered");
    }
    if (!authorize(actor, projectId, action)) {
      throw new SpecError(
        "unauthorized",
        `Actor is not authorized to ${action} specifications in this project`,
      );
    }
  }

  function requireSpec(projectId: string, specId: string): Spec {
    if (!label(specId, 128)) {
      throw new SpecError("invalid_input", "Invalid spec id");
    }
    const spec = records.spec(projectId, specId);
    if (!spec) throw new SpecError("not_found", "No such specification");
    return spec;
  }

  function requireHead(projectId: string, specId: string): SpecVersion {
    const head = records.latestVersion(projectId, specId);
    if (!head) {
      throw new SpecError("invalid_state", "Specification has no version");
    }
    return head;
  }

  function view(projectId: string, specId: string, version: number): SpecView {
    const stored = records.version(projectId, specId, version);
    if (!stored) throw new SpecError("not_found", "No such spec version");
    return Object.freeze({
      spec: requireSpec(projectId, specId),
      version: stored,
      requirements: records.requirements(projectId, specId, version),
    });
  }

  /** Applies deltas to a requirement set, refusing anything stale. */
  function apply(
    base: readonly SpecRequirement[],
    deltas: readonly SpecDelta[],
  ): SpecRequirement[] {
    const byId = new Map(base.map((item) => [item.requirementId, item]));
    for (const delta of deltas) {
      const existing = byId.get(delta.requirementId);
      if (delta.operation === "add") {
        if (existing) {
          throw new SpecError(
            "conflict",
            `Requirement ${delta.requirementId} already exists at this version`,
          );
        }
      } else {
        if (!existing) {
          throw new SpecError(
            "stale_revision",
            `Requirement ${delta.requirementId} is not in this version of the spec`,
          );
        }
        // The proposal was written against specific text. If that text has
        // moved on, the proposal is stale and a human must look again; it is
        // never reapplied over something it did not describe.
        if (existing.digest !== delta.expectedDigest) {
          throw new SpecError(
            "stale_revision",
            `Requirement ${delta.requirementId} has changed since this change was proposed`,
          );
        }
      }
      if (delta.operation === "remove") {
        byId.delete(delta.requirementId);
        continue;
      }
      const draft = {
        requirementId: delta.requirementId,
        statement: delta.statement as string,
        rationale: delta.rationale as string,
        contractId: delta.contractId,
        checkId: delta.checkId,
        scenarios: delta.scenarios,
        motivation: delta.motivation,
      };
      byId.set(delta.requirementId, {
        ...draft,
        ordinal: 0,
        digest: sha256(specRequirementPreimage(draft)),
      });
    }
    // Requirement id orders the set, so a version's content does not depend on
    // the order deltas happened to arrive in.
    return [...byId.values()]
      .sort((left, right) =>
        left.requirementId < right.requirementId ? -1 : 1,
      )
      .map((requirement, ordinal) =>
        Object.freeze({ ...requirement, ordinal }),
      );
  }

  return {
    /** Registers an empty specification at version 0. */
    define(
      actor: string,
      projectId: string,
      specId: string,
      title: string,
    ): SpecView {
      permit(actor, projectId, "define");
      if (!label(specId, 128)) {
        throw new SpecError("invalid_input", "Invalid spec id");
      }
      if (!label(title, 512)) {
        throw new SpecError("invalid_input", "Invalid spec title");
      }
      return records.transaction(() => {
        if (records.spec(projectId, specId)) {
          throw new SpecError("conflict", "Specification already exists");
        }
        const at = now();
        const spec: Spec = Object.freeze({
          projectId,
          specId,
          title,
          createdAt: at,
          createdBy: actor,
        });
        records.createSpec(spec);
        const header = {
          projectId,
          specId,
          version: 0,
          changeId: null,
          summary: "Empty specification",
          createdAt: at,
          createdBy: actor,
          requirementCount: 0,
        } as const;
        records.appendVersion(
          Object.freeze({
            ...header,
            digest: sha256(specVersionPreimage(header, [])),
          }),
          [],
        );
        return view(projectId, specId, 0);
      });
    },

    /**
     * Proposes a change. This never alters the spec: it records a proposal that
     * a human decides on. Deltas are validated against the base version now so
     * an unapplicable proposal is caught early, but validity now is not
     * acceptance, and it is rechecked when the decision is made.
     */
    propose(
      actor: string,
      projectId: string,
      specId: string,
      input: Readonly<{
        title: string;
        rationale: string;
        baseVersion?: number;
        deltas: readonly SpecDeltaInput[];
      }>,
    ): SpecChangeView {
      permit(actor, projectId, "propose");
      if (!input || typeof input !== "object") {
        throw new SpecError("invalid_input", "Expected a change proposal");
      }
      if (!label(input.title, 512)) {
        throw new SpecError("invalid_input", "Invalid change title");
      }
      if (!prose(input.rationale)) {
        throw new SpecError("invalid_input", "Invalid change rationale");
      }
      const validated = validateDeltas(input.deltas);
      return records.transaction(() => {
        requireSpec(projectId, specId);
        const head = requireHead(projectId, specId);
        const baseVersion = input.baseVersion ?? head.version;
        if (
          !Number.isSafeInteger(baseVersion) ||
          baseVersion < 0 ||
          !records.version(projectId, specId, baseVersion)
        ) {
          throw new SpecError("invalid_input", "Invalid base version");
        }
        const deltas = validated.map((delta, ordinal) =>
          Object.freeze({ ...delta, ordinal }),
        );
        // Fail fast on a proposal that cannot apply to its own base.
        apply(records.requirements(projectId, specId, baseVersion), deltas);
        const header = {
          projectId,
          changeId: createId(),
          specId,
          baseVersion,
          title: input.title,
          rationale: input.rationale,
          proposedBy: actor,
          proposedAt: now(),
        } as const;
        const change: SpecChange = Object.freeze({
          ...header,
          status: "proposed",
          digest: sha256(specChangePreimage(header, deltas)),
        });
        records.createChange(change, deltas);
        return this.changeView(actor, projectId, change.changeId);
      });
    },

    changeView(
      actor: string,
      projectId: string,
      changeId: string,
    ): SpecChangeView {
      permit(actor, projectId, "read");
      if (!label(changeId, 128)) {
        throw new SpecError("invalid_input", "Invalid change id");
      }
      return records.transaction(() => {
        const change = records.change(projectId, changeId);
        if (!change) throw new SpecError("not_found", "No such spec change");
        return Object.freeze({
          change,
          deltas: records.deltas(projectId, changeId),
          decision: records.decision(projectId, changeId) ?? null,
        });
      });
    },

    /**
     * Accepts or rejects a proposal. The decision is bound to the proposal's
     * digest, so approving one body of text can never approve a different one,
     * and it is final: a decided change is never decided again.
     */
    decide(
      actor: string,
      projectId: string,
      changeId: string,
      decision: "accepted" | "rejected",
      proposalDigest: string,
      reason: string | null = null,
    ): SpecChangeView {
      permit(actor, projectId, "decide");
      if (decision !== "accepted" && decision !== "rejected") {
        throw new SpecError("invalid_input", "Invalid decision");
      }
      if (!hex64(proposalDigest)) {
        throw new SpecError("invalid_input", "Invalid proposal digest");
      }
      if (reason !== null && !prose(reason, 4096)) {
        throw new SpecError("invalid_input", "Invalid decision reason");
      }
      return records.transaction(() => {
        const change = records.change(projectId, changeId);
        if (!change) throw new SpecError("not_found", "No such spec change");
        if (change.status !== "proposed") {
          throw new SpecError(
            "already_decided",
            `This change is already ${change.status}`,
          );
        }
        if (change.digest !== proposalDigest) {
          throw new SpecError(
            "stale_revision",
            "The proposal has a different digest than the one being decided",
          );
        }
        const deltas = records.deltas(projectId, changeId);
        let resultingVersion: number | null = null;
        if (decision === "accepted") {
          const head = requireHead(projectId, change.specId);
          // The deltas are applied to the **current** head, not to the base the
          // proposal was written against, and each one must still match the text
          // it named. Anything else is stale and refused.
          const requirements = apply(
            records.requirements(projectId, change.specId, head.version),
            deltas,
          );
          const at = now();
          const header = {
            projectId,
            specId: change.specId,
            version: head.version + 1,
            changeId,
            summary: change.title,
            createdAt: at,
            createdBy: actor,
            requirementCount: requirements.length,
          } as const;
          records.appendVersion(
            Object.freeze({
              ...header,
              digest: sha256(specVersionPreimage(header, requirements)),
            }),
            requirements,
          );
          resultingVersion = header.version;
        }
        records.setChangeStatus(projectId, changeId, decision);
        records.recordDecision(
          Object.freeze({
            projectId,
            changeId,
            decision,
            actor,
            reason,
            decidedAt: now(),
            proposalDigest,
            resultingVersion,
          }),
        );
        return this.changeView(actor, projectId, changeId);
      });
    },

    /** Withdraws an undecided proposal. It never becomes part of the spec. */
    withdraw(
      actor: string,
      projectId: string,
      changeId: string,
      reason: string,
    ): SpecChangeView {
      permit(actor, projectId, "propose");
      if (!prose(reason, 4096)) {
        throw new SpecError("invalid_input", "A withdrawal needs a reason");
      }
      return records.transaction(() => {
        const change = records.change(projectId, changeId);
        if (!change) throw new SpecError("not_found", "No such spec change");
        if (change.status !== "proposed") {
          throw new SpecError(
            "already_decided",
            `This change is already ${change.status}`,
          );
        }
        records.setChangeStatus(projectId, changeId, "withdrawn");
        records.recordDecision(
          Object.freeze({
            projectId,
            changeId,
            decision: "withdrawn" as const,
            actor,
            reason,
            decidedAt: now(),
            proposalDigest: change.digest,
            resultingVersion: null,
          }),
        );
        return this.changeView(actor, projectId, changeId);
      });
    },

    /** The accepted spec at a version, defaulting to the current one. */
    get(
      actor: string,
      projectId: string,
      specId: string,
      version?: number,
    ): SpecView {
      permit(actor, projectId, "read");
      return records.transaction(() => {
        requireSpec(projectId, specId);
        const at = version ?? requireHead(projectId, specId).version;
        if (!Number.isSafeInteger(at) || at < 0) {
          throw new SpecError("invalid_input", "Invalid spec version");
        }
        return view(projectId, specId, at);
      });
    },

    history(
      actor: string,
      projectId: string,
      specId: string,
    ): readonly SpecVersion[] {
      permit(actor, projectId, "read");
      return records.transaction(() => {
        requireSpec(projectId, specId);
        return records.versions(projectId, specId);
      });
    },

    list(
      actor: string,
      projectId: string,
      afterId = "",
      limit = 50,
    ): readonly Spec[] {
      permit(actor, projectId, "read");
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new SpecError("invalid_input", "Invalid spec page size");
      }
      return records.listSpecs(projectId, afterId, limit);
    },

    changes(
      actor: string,
      projectId: string,
      specId: string,
      status: SpecChangeStatus | null = null,
      afterId = "",
      limit = 50,
    ): readonly SpecChange[] {
      permit(actor, projectId, "read");
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new SpecError("invalid_input", "Invalid spec page size");
      }
      return records.transaction(() => {
        requireSpec(projectId, specId);
        return records.listChanges(projectId, specId, status, afterId, limit);
      });
    },

    /** Recomputes a stored version's digest from its own requirements. */
    verify(
      actor: string,
      projectId: string,
      specId: string,
      version?: number,
    ): Readonly<{ specId: string; version: number; intact: boolean }> {
      const current = this.get(actor, projectId, specId, version);
      const { digest, ...header } = current.version;
      return Object.freeze({
        specId,
        version: current.version.version,
        intact:
          sha256(specVersionPreimage(header, current.requirements)) === digest,
      });
    },

    /**
     * The Markdown projection of an accepted spec, derived from the same stored
     * rows. It is a rendering of accepted requirements, not an instruction to a
     * reader, and it references contracts and checks rather than restating them.
     */
    render(
      actor: string,
      projectId: string,
      specId: string,
      version?: number,
    ): string {
      const current = this.get(actor, projectId, specId, version);
      const lines: string[] = [];
      lines.push(`# ${current.spec.title}`);
      lines.push("");
      lines.push(`- Specification: ${specId}`);
      lines.push(`- Project: ${projectId}`);
      lines.push(
        `- Version: ${current.version.version} (${current.version.requirementCount} requirements)`,
      );
      lines.push(
        `- Accepted: ${current.version.createdAt} by ${current.version.createdBy}`,
      );
      if (current.version.changeId) {
        lines.push(`- From change: ${current.version.changeId}`);
      }
      lines.push(`- Digest: ${current.version.digest}`);
      lines.push("");
      if (current.requirements.length === 0) {
        lines.push("_No accepted requirements yet._");
        lines.push("");
      }
      for (const requirement of current.requirements) {
        lines.push(`## ${requirement.requirementId}`);
        lines.push("");
        lines.push(requirement.statement);
        lines.push("");
        lines.push(`- Rationale: ${requirement.rationale}`);
        lines.push(
          `- Proved by: ${requirement.contractId ?? "no contract referenced"}` +
            (requirement.checkId ? ` / check ${requirement.checkId}` : ""),
        );
        if (requirement.motivation) {
          // A pointer to the memory that motivated this, never a copy of it:
          // memory remains the single source of truth for what was learned.
          lines.push(
            `- Motivated by memory ${requirement.motivation.memoryId} revision ${requirement.motivation.memoryRevision}`,
          );
        }
        lines.push("");
        for (const scenario of requirement.scenarios) {
          lines.push(`#### Scenario: ${scenario.name}`);
          lines.push("");
          for (const when of scenario.whens) lines.push(`- **WHEN** ${when}`);
          for (const then of scenario.thens) lines.push(`- **THEN** ${then}`);
          lines.push("");
        }
      }
      return lines.join("\n");
    },
  };
}
