import type { GoalRevision, Sesh, SeshRepository } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function sesh(row: Row): Sesh {
  const { id, project_id, title, status, version, changed_at } = row;
  if (
    typeof id !== "string" ||
    typeof project_id !== "string" ||
    typeof title !== "string" ||
    (status !== "draft" && status !== "canceled") ||
    typeof version !== "number" ||
    typeof changed_at !== "string"
  )
    throw new Error("Invalid stored Sesh");
  return {
    id,
    projectId: project_id,
    title,
    status,
    version,
    changedAt: changed_at,
  };
}

function lines(value: SQLOutputValue): string[] {
  if (typeof value !== "string") throw new Error("Invalid stored goal list");
  const decoded: unknown = JSON.parse(value);
  if (
    !Array.isArray(decoded) ||
    decoded.some((item) => typeof item !== "string")
  ) {
    throw new Error("Invalid stored goal list");
  }
  return decoded;
}

function revision(row: Row): GoalRevision {
  const {
    goal_id,
    sesh_id,
    revision,
    intent,
    examples,
    exclusions,
    created_at,
  } = row;
  if (
    typeof goal_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof revision !== "number" ||
    typeof intent !== "string" ||
    typeof created_at !== "string"
  )
    throw new Error("Invalid stored goal revision");
  return {
    goalId: goal_id,
    seshId: sesh_id,
    revision,
    intent,
    examples: lines(examples),
    exclusions: lines(exclusions),
    createdAt: created_at,
  };
}

export function sqliteSeshes(db: DatabaseSync): SeshRepository {
  const hasProject = db.prepare("SELECT 1 FROM projects WHERE id = ?");
  const insertSesh = db.prepare(`
    INSERT INTO seshes (id, project_id, title, status, version, changed_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const getSesh = db.prepare(
    "SELECT * FROM seshes WHERE project_id = ? AND id = ?",
  );
  const listSeshes = db.prepare(
    "SELECT * FROM seshes WHERE project_id = ? AND id > ? ORDER BY id LIMIT ?",
  );
  const changeSesh = db.prepare(
    "UPDATE seshes SET status = ?, version = ?, changed_at = ? WHERE project_id = ? AND id = ?",
  );
  const insertGoal = db.prepare(
    "INSERT INTO goals (sesh_id, id) VALUES (?, ?)",
  );
  const appendRevision = db.prepare(`
    INSERT INTO goal_revisions (goal_id, sesh_id, revision, intent, examples, exclusions, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const latestRevision = db.prepare(`
    SELECT * FROM goal_revisions WHERE sesh_id = ? AND goal_id = ?
    ORDER BY revision DESC LIMIT 1
  `);
  const listGoals = db.prepare(`
    SELECT r.* FROM goals AS g
    JOIN goal_revisions AS r ON r.goal_id = g.id AND r.revision = (
      SELECT max(revision) FROM goal_revisions WHERE goal_id = g.id
    )
    WHERE g.sesh_id = ? AND g.id > ? ORDER BY g.id LIMIT ?
  `);
  const listRevisions = db.prepare(`
    SELECT * FROM goal_revisions WHERE sesh_id = ? AND goal_id = ? AND revision > ?
    ORDER BY revision LIMIT ?
  `);

  return {
    transaction: (work) => immediateTransaction(db, work),
    hasProject: (id) => hasProject.get(id) !== undefined,
    insertSesh: (item) => {
      insertSesh.run(
        item.id,
        item.projectId,
        item.title,
        item.status,
        item.version,
        item.changedAt,
      );
    },
    getSesh: (projectId, seshId) => {
      const row = getSesh.get(projectId, seshId);
      return row && sesh(row);
    },
    listSeshes: (projectId, afterId, limit) =>
      listSeshes.all(projectId, afterId, limit).map(sesh),
    changeSesh: (item) => {
      changeSesh.run(
        item.status,
        item.version,
        item.changedAt,
        item.projectId,
        item.id,
      );
    },
    insertGoal: (seshId, id) => {
      insertGoal.run(seshId, id);
    },
    appendRevision: (item) => {
      appendRevision.run(
        item.goalId,
        item.seshId,
        item.revision,
        item.intent,
        JSON.stringify(item.examples),
        JSON.stringify(item.exclusions),
        item.createdAt,
      );
    },
    latestRevision: (seshId, goalId) => {
      const row = latestRevision.get(seshId, goalId);
      return row && revision(row);
    },
    listGoals: (seshId, afterId, limit) =>
      listGoals.all(seshId, afterId, limit).map(revision),
    listRevisions: (seshId, goalId, cursor, limit) =>
      listRevisions.all(seshId, goalId, cursor, limit).map(revision),
  };
}
