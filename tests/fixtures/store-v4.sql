-- Frozen SQLite schema through v4.
PRAGMA application_id = 1179406147;
CREATE TABLE projects (
    id TEXT PRIMARY KEY NOT NULL,
    canonical_root TEXT NOT NULL
  ) STRICT;
CREATE UNIQUE INDEX projects_canonical_root ON projects(canonical_root);
ALTER TABLE projects ADD COLUMN repository_identity TEXT;
  ALTER TABLE projects ADD COLUMN origin TEXT;
  ALTER TABLE projects ADD COLUMN dirty INTEGER CHECK (dirty IN (0, 1));
CREATE TABLE seshes (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'canceled')),
    version INTEGER NOT NULL CHECK (version >= 1),
    changed_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX seshes_project_id ON seshes(project_id, id);
  CREATE TABLE goals (
    id TEXT PRIMARY KEY NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    UNIQUE (sesh_id, id)
  ) STRICT;
  CREATE TABLE goal_revisions (
    goal_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    intent TEXT NOT NULL,
    examples TEXT NOT NULL CHECK (json_valid(examples) AND json_type(examples) = 'array'),
    exclusions TEXT NOT NULL CHECK (json_valid(exclusions) AND json_type(exclusions) = 'array'),
    created_at TEXT NOT NULL,
    PRIMARY KEY (goal_id, revision),
    FOREIGN KEY (sesh_id, goal_id) REFERENCES goals(sesh_id, id)
  ) STRICT;
  CREATE TRIGGER goal_revisions_no_replace BEFORE INSERT ON goal_revisions
  WHEN EXISTS (
    SELECT 1 FROM goal_revisions WHERE goal_id = NEW.goal_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Goal revisions are immutable'); END;
  CREATE TRIGGER goal_revisions_no_update BEFORE UPDATE ON goal_revisions
  BEGIN SELECT RAISE(ABORT, 'Goal revisions are immutable'); END;
  CREATE TRIGGER goal_revisions_no_delete BEFORE DELETE ON goal_revisions
  BEGIN SELECT RAISE(ABORT, 'Goal revisions are immutable'); END;
PRAGMA user_version = 4;
