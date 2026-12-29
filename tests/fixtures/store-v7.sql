-- Apply after store-v4.sql through store-v6.sql to construct the frozen v7 schema.
CREATE TABLE artifacts (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id),
    UNIQUE (project_id, sesh_id, id)
  ) STRICT;
  CREATE TABLE artifact_revisions (
    artifact_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    kind TEXT NOT NULL,
    author TEXT NOT NULL,
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    parent_digest TEXT,
    byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 0 AND 16777216),
    created_at TEXT NOT NULL,
    PRIMARY KEY (artifact_id, revision),
    FOREIGN KEY (project_id, sesh_id, artifact_id) REFERENCES artifacts(project_id, sesh_id, id)
  ) STRICT;
  CREATE INDEX artifact_scope_revisions ON artifact_revisions(project_id, sesh_id, artifact_id, revision);
  CREATE TRIGGER artifact_revisions_no_replace BEFORE INSERT ON artifact_revisions
  WHEN EXISTS (
    SELECT 1 FROM artifact_revisions WHERE artifact_id = NEW.artifact_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Artifact revisions are immutable'); END;
  CREATE TRIGGER artifact_revisions_no_update BEFORE UPDATE ON artifact_revisions
  BEGIN SELECT RAISE(ABORT, 'Artifact revisions are immutable'); END;
  CREATE TRIGGER artifact_revisions_no_delete BEFORE DELETE ON artifact_revisions
  BEGIN SELECT RAISE(ABORT, 'Artifact revisions are immutable'); END;
PRAGMA user_version = 7;
