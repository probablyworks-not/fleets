/**
 * B5-08 — SQLite persistence for delta specifications.
 *
 * A spec version and its requirements are written once and never updated; the
 * schema's triggers enforce that. The only mutable column in this module is a
 * change proposal's status, which moves from `proposed` to exactly one terminal
 * value, guarded here and paired with an immutable decision row.
 */

import { SpecError } from "@flock/domain";
import type {
  Spec,
  SpecMotivation,
  SpecScenario,
  SpecChange,
  SpecChangeDecision,
  SpecChangeStatus,
  SpecDelta,
  SpecOperation,
  SpecRepository,
  SpecRequirement,
  SpecVersion,
} from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Spec row has an invalid ${field}`);
  }
  return value;
}

function optionalText(value: SQLOutputValue, field: string): string | null {
  return value === null ? null : text(value, field);
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Spec row has an invalid ${field}`);
  }
  return value;
}

function optionalCount(value: SQLOutputValue, field: string): number | null {
  return value === null ? null : count(value, field);
}

const statuses: readonly SpecChangeStatus[] = [
  "proposed",
  "accepted",
  "rejected",
  "withdrawn",
];

const operations: readonly SpecOperation[] = ["add", "modify", "remove"];

function statusOf(value: SQLOutputValue): SpecChangeStatus {
  const status = text(value, "status");
  if (!statuses.includes(status as SpecChangeStatus)) {
    throw new Error(`Spec change has an unknown status: ${status}`);
  }
  return status as SpecChangeStatus;
}

function operationOf(value: SQLOutputValue): SpecOperation {
  const operation = text(value, "operation");
  if (!operations.includes(operation as SpecOperation)) {
    throw new Error(`Spec delta has an unknown operation: ${operation}`);
  }
  return operation as SpecOperation;
}

function stringList(value: SQLOutputValue, field: string): readonly string[] {
  const parsed: unknown = JSON.parse(text(value, field));
  if (!Array.isArray(parsed) || parsed.some((v) => typeof v !== "string")) {
    throw new Error(`Spec scenario row has an invalid ${field}`);
  }
  return Object.freeze(parsed as string[]);
}

function scenarioOf(row: Row): SpecScenario {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    name: text(row.name, "name"),
    whens: stringList(row.whens, "whens"),
    thens: stringList(row.thens, "thens"),
  });
}

/** A motivation is present only when both columns are, which the service enforces. */
function motivationOf(row: Row): SpecMotivation | null {
  const memoryId = optionalText(row.memory_id, "memory_id");
  const memoryRevision = optionalCount(row.memory_revision, "memory_revision");
  if (memoryId === null && memoryRevision === null) return null;
  if (memoryId === null || memoryRevision === null) {
    throw new Error("Spec row has a half-written motivation");
  }
  return Object.freeze({ memoryId, memoryRevision });
}

function specOf(row: Row): Spec {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    specId: text(row.id, "id"),
    title: text(row.title, "title"),
    createdAt: text(row.created_at, "created_at"),
    createdBy: text(row.created_by, "created_by"),
  });
}

function versionOf(row: Row): SpecVersion {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    specId: text(row.spec_id, "spec_id"),
    version: count(row.version, "version"),
    changeId: optionalText(row.change_id, "change_id"),
    summary: text(row.summary, "summary"),
    createdAt: text(row.created_at, "created_at"),
    createdBy: text(row.created_by, "created_by"),
    requirementCount: count(row.requirement_count, "requirement_count"),
    digest: text(row.digest, "digest"),
  });
}

function requirementOf(row: Row): SpecRequirement {
  return Object.freeze({
    requirementId: text(row.requirement_id, "requirement_id"),
    ordinal: count(row.ordinal, "ordinal"),
    statement: text(row.statement, "statement"),
    rationale: text(row.rationale, "rationale"),
    contractId: optionalText(row.contract_id, "contract_id"),
    checkId: optionalText(row.check_id, "check_id"),
    digest: text(row.digest, "digest"),
    scenarios: [],
    motivation: motivationOf(row),
  });
}

function changeOf(row: Row): SpecChange {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    changeId: text(row.id, "id"),
    specId: text(row.spec_id, "spec_id"),
    baseVersion: count(row.base_version, "base_version"),
    title: text(row.title, "title"),
    rationale: text(row.rationale, "rationale"),
    status: statusOf(row.status),
    proposedBy: text(row.proposed_by, "proposed_by"),
    proposedAt: text(row.proposed_at, "proposed_at"),
    digest: text(row.digest, "digest"),
  });
}

function deltaOf(row: Row): SpecDelta {
  return Object.freeze({
    ordinal: count(row.ordinal, "ordinal"),
    operation: operationOf(row.operation),
    requirementId: text(row.requirement_id, "requirement_id"),
    statement: optionalText(row.statement, "statement"),
    rationale: optionalText(row.rationale, "rationale"),
    contractId: optionalText(row.contract_id, "contract_id"),
    checkId: optionalText(row.check_id, "check_id"),
    expectedDigest: optionalText(row.expected_digest, "expected_digest"),
    scenarios: [],
    motivation: motivationOf(row),
  });
}

function decisionOf(row: Row): SpecChangeDecision {
  return Object.freeze({
    projectId: text(row.project_id, "project_id"),
    changeId: text(row.change_id, "change_id"),
    decision: statusOf(row.decision) as "accepted" | "rejected" | "withdrawn",
    actor: text(row.actor, "actor"),
    reason: optionalText(row.reason, "reason"),
    decidedAt: text(row.decided_at, "decided_at"),
    proposalDigest: text(row.proposal_digest, "proposal_digest"),
    resultingVersion: optionalCount(row.resulting_version, "resulting_version"),
  });
}

export function sqliteSpecs(db: DatabaseSync): SpecRepository {
  const findProject = db.prepare("SELECT 1 FROM projects WHERE id = ?");
  const findSpec = db.prepare(
    "SELECT * FROM specs WHERE project_id = ? AND id = ?",
  );
  const insertSpec = db.prepare(
    "INSERT INTO specs (project_id, id, title, created_at, created_by) VALUES (?,?,?,?,?)",
  );
  const findLatest = db.prepare(
    "SELECT * FROM spec_versions WHERE project_id = ? AND spec_id = ? ORDER BY version DESC LIMIT 1",
  );
  const findVersion = db.prepare(
    "SELECT * FROM spec_versions WHERE project_id = ? AND spec_id = ? AND version = ?",
  );
  const findVersions = db.prepare(
    "SELECT * FROM spec_versions WHERE project_id = ? AND spec_id = ? ORDER BY version",
  );
  const insertVersion = db.prepare(`
    INSERT INTO spec_versions (
      project_id, spec_id, version, change_id, summary, created_at,
      created_by, requirement_count, digest
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `);
  const insertRequirement = db.prepare(`
    INSERT INTO spec_requirements (
      project_id, spec_id, version, requirement_id, ordinal, statement,
      rationale, contract_id, check_id, digest, memory_id, memory_revision
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertRequirementScenario = db.prepare(`
    INSERT INTO spec_requirement_scenarios (
      project_id, spec_id, version, requirement_id, ordinal, name, whens, thens
    ) VALUES (?,?,?,?,?,?,?,?)
  `);
  const findRequirementScenarios = db.prepare(`
    SELECT * FROM spec_requirement_scenarios
    WHERE project_id = ? AND spec_id = ? AND version = ? AND requirement_id = ?
    ORDER BY ordinal
  `);
  const findRequirements = db.prepare(
    "SELECT * FROM spec_requirements WHERE project_id = ? AND spec_id = ? AND version = ? ORDER BY ordinal",
  );
  const insertChange = db.prepare(`
    INSERT INTO spec_changes (
      project_id, id, spec_id, base_version, title, rationale, status,
      proposed_by, proposed_at, digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?)
  `);
  const insertDelta = db.prepare(`
    INSERT INTO spec_change_deltas (
      project_id, change_id, ordinal, operation, requirement_id, statement,
      rationale, contract_id, check_id, expected_digest, memory_id, memory_revision
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertDeltaScenario = db.prepare(`
    INSERT INTO spec_change_delta_scenarios (
      project_id, change_id, requirement_id, ordinal, name, whens, thens
    ) VALUES (?,?,?,?,?,?,?)
  `);
  const findDeltaScenarios = db.prepare(`
    SELECT * FROM spec_change_delta_scenarios
    WHERE project_id = ? AND change_id = ? AND requirement_id = ?
    ORDER BY ordinal
  `);
  const findChange = db.prepare(
    "SELECT * FROM spec_changes WHERE project_id = ? AND id = ?",
  );
  const findDeltas = db.prepare(
    "SELECT * FROM spec_change_deltas WHERE project_id = ? AND change_id = ? ORDER BY ordinal",
  );
  // A change leaves `proposed` exactly once. The WHERE clause makes that a
  // storage-level guarantee rather than a convention of the caller's.
  const updateStatus = db.prepare(
    "UPDATE spec_changes SET status = ? WHERE project_id = ? AND id = ? AND status = 'proposed'",
  );
  const insertDecision = db.prepare(`
    INSERT INTO spec_change_decisions (
      project_id, change_id, decision, actor, reason, decided_at,
      proposal_digest, resulting_version
    ) VALUES (?,?,?,?,?,?,?,?)
  `);
  const findDecision = db.prepare(
    "SELECT * FROM spec_change_decisions WHERE project_id = ? AND change_id = ?",
  );
  const listSpecsScoped = db.prepare(
    "SELECT * FROM specs WHERE project_id = ? AND id > ? ORDER BY id LIMIT ?",
  );
  const listChangesAll = db.prepare(`
    SELECT * FROM spec_changes
    WHERE project_id = ? AND spec_id = ? AND id > ? ORDER BY id LIMIT ?
  `);
  const listChangesByStatus = db.prepare(`
    SELECT * FROM spec_changes
    WHERE project_id = ? AND spec_id = ? AND status = ? AND id > ?
    ORDER BY id LIMIT ?
  `);

  function readConsistent<T>(work: () => T): T {
    return db.isTransaction ? work() : immediateTransaction(db, work);
  }

  return {
    transaction: readConsistent,
    projectExists(projectId) {
      return findProject.get(projectId) !== undefined;
    },
    spec(projectId, specId) {
      const row = findSpec.get(projectId, specId);
      return row ? specOf(row) : undefined;
    },
    createSpec(spec) {
      insertSpec.run(
        spec.projectId,
        spec.specId,
        spec.title,
        spec.createdAt,
        spec.createdBy,
      );
    },
    latestVersion(projectId, specId) {
      const row = findLatest.get(projectId, specId);
      return row ? versionOf(row) : undefined;
    },
    version(projectId, specId, version) {
      const row = findVersion.get(projectId, specId, version);
      return row ? versionOf(row) : undefined;
    },
    versions(projectId, specId) {
      return Object.freeze(findVersions.all(projectId, specId).map(versionOf));
    },
    requirements(projectId, specId, version) {
      return Object.freeze(
        findRequirements.all(projectId, specId, version).map((row) => {
          const requirement = requirementOf(row);
          return Object.freeze({
            ...requirement,
            scenarios: Object.freeze(
              findRequirementScenarios
                .all(projectId, specId, version, requirement.requirementId)
                .map(scenarioOf),
            ),
          });
        }),
      );
    },
    appendVersion(version, requirements) {
      if (!db.isTransaction) {
        throw new Error("A spec version must be written inside a transaction");
      }
      if (version.requirementCount !== requirements.length) {
        throw new SpecError(
          "invalid_state",
          "Spec version count disagrees with its requirements",
        );
      }
      insertVersion.run(
        version.projectId,
        version.specId,
        version.version,
        version.changeId,
        version.summary,
        version.createdAt,
        version.createdBy,
        version.requirementCount,
        version.digest,
      );
      for (const requirement of requirements) {
        insertRequirement.run(
          version.projectId,
          version.specId,
          version.version,
          requirement.requirementId,
          requirement.ordinal,
          requirement.statement,
          requirement.rationale,
          requirement.contractId,
          requirement.checkId,
          requirement.digest,
          requirement.motivation?.memoryId ?? null,
          requirement.motivation?.memoryRevision ?? null,
        );
        for (const scenario of requirement.scenarios) {
          insertRequirementScenario.run(
            version.projectId,
            version.specId,
            version.version,
            requirement.requirementId,
            scenario.ordinal,
            scenario.name,
            JSON.stringify(scenario.whens),
            JSON.stringify(scenario.thens),
          );
        }
      }
    },
    createChange(change, deltas) {
      if (!db.isTransaction) {
        throw new Error("A spec change must be written inside a transaction");
      }
      insertChange.run(
        change.projectId,
        change.changeId,
        change.specId,
        change.baseVersion,
        change.title,
        change.rationale,
        change.status,
        change.proposedBy,
        change.proposedAt,
        change.digest,
      );
      for (const delta of deltas) {
        insertDelta.run(
          change.projectId,
          change.changeId,
          delta.ordinal,
          delta.operation,
          delta.requirementId,
          delta.statement,
          delta.rationale,
          delta.contractId,
          delta.checkId,
          delta.expectedDigest,
          delta.motivation?.memoryId ?? null,
          delta.motivation?.memoryRevision ?? null,
        );
        for (const scenario of delta.scenarios) {
          insertDeltaScenario.run(
            change.projectId,
            change.changeId,
            delta.requirementId,
            scenario.ordinal,
            scenario.name,
            JSON.stringify(scenario.whens),
            JSON.stringify(scenario.thens),
          );
        }
      }
    },
    change(projectId, changeId) {
      const row = findChange.get(projectId, changeId);
      return row ? changeOf(row) : undefined;
    },
    deltas(projectId, changeId) {
      return Object.freeze(
        findDeltas.all(projectId, changeId).map((row) => {
          const delta = deltaOf(row);
          return Object.freeze({
            ...delta,
            scenarios: Object.freeze(
              findDeltaScenarios
                .all(projectId, changeId, delta.requirementId)
                .map(scenarioOf),
            ),
          });
        }),
      );
    },
    setChangeStatus(projectId, changeId, status) {
      const result = updateStatus.run(status, projectId, changeId);
      if (result.changes !== 1) {
        throw new SpecError(
          "already_decided",
          "This spec change has already left the proposed state",
        );
      }
    },
    recordDecision(decision) {
      insertDecision.run(
        decision.projectId,
        decision.changeId,
        decision.decision,
        decision.actor,
        decision.reason,
        decision.decidedAt,
        decision.proposalDigest,
        decision.resultingVersion,
      );
    },
    decision(projectId, changeId) {
      const row = findDecision.get(projectId, changeId);
      return row ? decisionOf(row) : undefined;
    },
    listSpecs(projectId, afterId, limit) {
      return Object.freeze(
        listSpecsScoped.all(projectId, afterId, limit).map(specOf),
      );
    },
    listChanges(projectId, specId, status, afterId, limit) {
      const rows =
        status === null
          ? listChangesAll.all(projectId, specId, afterId, limit)
          : listChangesByStatus.all(projectId, specId, status, afterId, limit);
      return Object.freeze(rows.map(changeOf));
    },
  };
}
