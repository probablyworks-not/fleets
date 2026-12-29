import type { Project, ProjectRepository } from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

function projectFromRow(row: Record<string, SQLOutputValue>): Project {
  const { id, canonical_root, repository_identity, origin, dirty } = row;
  if (
    typeof id !== "string" ||
    typeof canonical_root !== "string" ||
    (repository_identity !== null && typeof repository_identity !== "string") ||
    (origin !== null && typeof origin !== "string") ||
    (dirty !== null && dirty !== 0 && dirty !== 1)
  )
    throw new Error("Invalid stored project record");
  return {
    id,
    canonicalRoot: canonical_root,
    repositoryIdentity: repository_identity,
    origin,
    dirty: dirty === null ? null : dirty === 1,
  };
}

export function sqliteProjects(db: DatabaseSync): ProjectRepository {
  const insert = db.prepare(`
    INSERT INTO projects (id, canonical_root, repository_identity, origin, dirty)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(canonical_root) DO NOTHING
  `);
  const get = db.prepare("SELECT * FROM projects WHERE id = ?");
  const list = db.prepare("SELECT * FROM projects ORDER BY canonical_root");
  return {
    insert: (project) =>
      insert.run(
        project.id,
        project.canonicalRoot,
        project.repositoryIdentity,
        project.origin,
        project.dirty === null ? null : Number(project.dirty),
      ).changes === 1,
    get: (id) => {
      const row = get.get(id);
      return row && projectFromRow(row);
    },
    list: () => list.all().map(projectFromRow),
  };
}
