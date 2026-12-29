import { createHash } from "node:crypto";
import { validateCriteria } from "@flock/domain";
import type {
  AcceptanceContract,
  AcceptanceRepository,
  ContractApproval,
  TaskScope,
} from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { sqlitePlans } from "./plans.ts";

type Row = Record<string, SQLOutputValue>;

function coordinates(scope: TaskScope) {
  return [
    scope.projectId,
    scope.seshId,
    scope.planRevision,
    scope.taskId,
  ] as const;
}

function digestContract(
  scope: TaskScope,
  revision: number,
  criteria: string,
): string {
  return createHash("sha256")
    .update(JSON.stringify([...coordinates(scope), revision, criteria]))
    .digest("hex");
}

function reference(row: Row) {
  const { project_id, sesh_id, plan_revision, task_id, revision, digest } = row;
  if (
    typeof project_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof plan_revision !== "number" ||
    typeof task_id !== "string" ||
    typeof revision !== "number" ||
    typeof digest !== "string"
  ) {
    throw new Error("Invalid stored acceptance reference");
  }
  return {
    projectId: project_id,
    seshId: sesh_id,
    planRevision: plan_revision,
    taskId: task_id,
    revision,
    digest,
  };
}

function contract(row: Row): AcceptanceContract {
  const ref = reference(row);
  const { criteria, author, created_at } = row;
  if (
    typeof criteria !== "string" ||
    digestContract(ref, ref.revision, criteria) !== ref.digest ||
    typeof author !== "string" ||
    typeof created_at !== "string"
  ) {
    throw new Error("Invalid stored acceptance contract");
  }
  return {
    ...ref,
    criteria: validateCriteria(JSON.parse(criteria)),
    author,
    createdAt: created_at,
  };
}

function approval(row: Row): ContractApproval {
  const { decision, actor, decided_at } = row;
  if (
    (decision !== "approved" && decision !== "declined") ||
    typeof actor !== "string" ||
    typeof decided_at !== "string"
  ) {
    throw new Error("Invalid stored approval");
  }
  return { ...reference(row), decision, actor, decidedAt: decided_at };
}

export function sqliteAcceptance(db: DatabaseSync): AcceptanceRepository {
  const plans = sqlitePlans(db);
  const scope =
    "project_id = ? AND sesh_id = ? AND plan_revision = ? AND task_id = ?";
  const latest = db.prepare(
    `SELECT * FROM acceptance_contracts WHERE ${scope} ORDER BY revision DESC LIMIT 1`,
  );
  const get = db.prepare(
    `SELECT * FROM acceptance_contracts WHERE ${scope} AND revision = ?`,
  );
  const append = db.prepare(`
    INSERT INTO acceptance_contracts (project_id, sesh_id, plan_revision, task_id, revision, digest, criteria, author, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const findApproval = db.prepare(
    `SELECT * FROM acceptance_approvals WHERE ${scope} AND revision = ? AND digest = ?`,
  );
  const decide = db.prepare(`
    INSERT INTO acceptance_approvals (project_id, sesh_id, plan_revision, task_id, revision, digest, decision, actor, decided_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const hasArtifact = db.prepare(`
    SELECT 1 FROM artifact_revisions
    WHERE project_id = ? AND sesh_id = ? AND artifact_id = ? AND revision = ? AND digest = ?
  `);
  return {
    transaction: (work) =>
      db.isTransaction ? work() : plans.transaction(work),
    sesh: (scope) => plans.getSesh(scope.projectId, scope.seshId),
    latestPlan: plans.latest,
    latestGoal: plans.latestGoal,
    hasArtifact: (scope, ref) =>
      hasArtifact.get(
        scope.projectId,
        scope.seshId,
        ref.artifactId,
        ref.revision,
        ref.digest,
      ) !== undefined,
    latest: (scope) => {
      const row = latest.get(...coordinates(scope));
      return row && contract(row);
    },
    get: (scope, revision) => {
      const row = get.get(...coordinates(scope), revision);
      return row && contract(row);
    },
    append: (value) => {
      const payload = JSON.stringify(value.criteria);
      const digest = digestContract(value, value.revision, payload);
      append.run(
        ...coordinates(value),
        value.revision,
        digest,
        payload,
        value.author,
        value.createdAt,
      );
      return { ...value, digest };
    },
    approval: (scope, ref) => {
      const row = findApproval.get(
        ...coordinates(scope),
        ref.revision,
        ref.digest,
      );
      return row && approval(row);
    },
    decide: (value) => {
      decide.run(
        ...coordinates(value),
        value.revision,
        value.digest,
        value.decision,
        value.actor,
        value.decidedAt,
      );
    },
  };
}
