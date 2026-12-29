import { ArtifactError } from "@flock/domain";
import type {
  ArtifactRevision,
  ArtifactScope,
  ArtifactWrite,
  RepositoryObservation,
} from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { artifactFiles, readImport } from "./artifact-files.ts";
import { sqliteProjects } from "./projects.ts";
import { immediateTransaction } from "./transaction.ts";

function revision(row: Record<string, SQLOutputValue>): ArtifactRevision {
  const {
    project_id,
    sesh_id,
    artifact_id,
    revision,
    kind,
    author,
    digest,
    parent_digest,
    byte_length,
    created_at,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof artifact_id !== "string" ||
    typeof revision !== "number" ||
    typeof kind !== "string" ||
    typeof author !== "string" ||
    typeof digest !== "string" ||
    (parent_digest !== null && typeof parent_digest !== "string") ||
    typeof byte_length !== "number" ||
    typeof created_at !== "string"
  )
    throw new ArtifactError(
      "integrity_error",
      "Invalid stored artifact revision",
    );
  return {
    projectId: project_id,
    seshId: sesh_id,
    artifactId: artifact_id,
    revision,
    kind,
    author,
    digest,
    parentDigest: parent_digest,
    byteLength: byte_length,
    createdAt: created_at,
  };
}

function metadata(value: string): boolean {
  return (
    typeof value === "string" &&
    value.length <= 256 &&
    !!value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}

function validateWrite(write: ArtifactWrite) {
  if (
    !write ||
    !metadata(write.artifactId) ||
    !metadata(write.kind) ||
    !metadata(write.author) ||
    !Number.isSafeInteger(write.expectedRevision) ||
    write.expectedRevision < 0
  )
    throw new ArtifactError(
      "invalid_input",
      "Invalid artifact revision request",
    );
}

export function sqliteArtifacts(
  db: DatabaseSync,
  objectDirectory: string,
  clock: () => Date,
  inspectRepository: (root: string) => RepositoryObservation,
) {
  const files = artifactFiles(objectDirectory);
  const projects = sqliteProjects(db);
  const sesh = db.prepare(
    "SELECT 1 FROM seshes WHERE project_id = ? AND id = ?",
  );
  const create = db.prepare(
    "INSERT INTO artifacts VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
  );
  const latest = db.prepare(`
    SELECT * FROM artifact_revisions WHERE project_id = ? AND sesh_id = ? AND artifact_id = ?
    ORDER BY revision DESC LIMIT 1
  `);
  const insert = db.prepare(`
    INSERT INTO artifact_revisions (
      artifact_id, project_id, sesh_id, revision, kind, author, digest, parent_digest, byte_length, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const get = db.prepare(`
    SELECT * FROM artifact_revisions
    WHERE project_id = ? AND sesh_id = ? AND artifact_id = ? AND revision = ?
  `);
  const list = db.prepare(`
    SELECT r.* FROM artifacts a JOIN artifact_revisions r
    ON r.artifact_id = a.id AND r.revision = (
      SELECT max(revision) FROM artifact_revisions WHERE artifact_id = a.id
    )
    WHERE a.project_id = ? AND a.sesh_id = ? AND a.id > ?
    ORDER BY a.id LIMIT ?
  `);

  function requireSesh(scope: ArtifactScope) {
    if (!sesh.get(scope.projectId, scope.seshId)) {
      throw new ArtifactError(
        "not_found",
        "Sesh is not in the requested project",
      );
    }
  }

  function put(
    scope: ArtifactScope,
    write: ArtifactWrite,
    bytes: Uint8Array,
  ): ArtifactRevision {
    validateWrite(write);
    return immediateTransaction(db, () => {
      requireSesh(scope);
      const { artifactId, expectedRevision, kind, author } = write;
      const previousRow = latest.get(scope.projectId, scope.seshId, artifactId);
      const previous = previousRow && revision(previousRow);
      if (!previous && expectedRevision !== 0) {
        throw new ArtifactError(
          "not_found",
          "Artifact is not in the requested Sesh",
        );
      }
      if (previous && previous.revision !== expectedRevision) {
        throw new ArtifactError("stale_revision", "Artifact revision changed");
      }
      if (
        !previous &&
        create.run(artifactId, scope.projectId, scope.seshId).changes !== 1
      ) {
        throw new ArtifactError(
          "not_found",
          "Artifact is not available in the requested Sesh",
        );
      }
      const digest = files.publish(bytes);
      const result: ArtifactRevision = {
        projectId: scope.projectId,
        seshId: scope.seshId,
        artifactId,
        revision: expectedRevision + 1,
        kind,
        author,
        digest,
        parentDigest: previous?.digest ?? null,
        byteLength: bytes.byteLength,
        createdAt: clock().toISOString(),
      };
      insert.run(
        result.artifactId,
        result.projectId,
        result.seshId,
        result.revision,
        result.kind,
        result.author,
        result.digest,
        result.parentDigest,
        result.byteLength,
        result.createdAt,
      );
      return result;
    });
  }

  return {
    put,
    putFile(
      scope: ArtifactScope,
      write: ArtifactWrite,
      relativePath: string,
    ): ArtifactRevision {
      validateWrite(write);
      requireSesh(scope);
      const project = projects.get(scope.projectId);
      const repositoryIdentity = project?.repositoryIdentity;
      if (!project || !repositoryIdentity) {
        throw new ArtifactError(
          "invalid_path",
          "Artifact import requires a registered repository identity",
        );
      }
      function verifyRepository(root: string) {
        const observed = inspectRepository(root);
        if (
          observed.canonicalRoot !== root ||
          observed.repositoryIdentity !== repositoryIdentity
        ) {
          throw new ArtifactError(
            "invalid_path",
            "Registered repository identity changed",
          );
        }
      }
      verifyRepository(project.canonicalRoot);
      const bytes = readImport(project.canonicalRoot, relativePath);
      verifyRepository(project.canonicalRoot);
      return put(scope, write, bytes);
    },
    open(
      scope: ArtifactScope,
      artifactId: string,
      version: number,
    ): { revision: ArtifactRevision; bytes: Buffer } {
      if (!Number.isSafeInteger(version) || version < 1) {
        throw new ArtifactError(
          "invalid_input",
          "Expected a positive artifact revision",
        );
      }
      const row = get.get(scope.projectId, scope.seshId, artifactId, version);
      if (!row)
        throw new ArtifactError(
          "not_found",
          "Artifact revision is not in the requested Sesh",
        );
      const item = revision(row);
      const bytes = files.read(item.digest);
      if (item.byteLength !== bytes.byteLength) {
        throw new ArtifactError(
          "integrity_error",
          "Artifact object size differs from its revision",
        );
      }
      return { revision: item, bytes };
    },
    list(scope: ArtifactScope, afterId = "", limit = 50): ArtifactRevision[] {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new ArtifactError("invalid_input", "Invalid artifact page size");
      }
      requireSesh(scope);
      return list
        .all(scope.projectId, scope.seshId, afterId, limit)
        .map(revision);
    },
  };
}
