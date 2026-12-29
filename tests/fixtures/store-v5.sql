-- Apply after store-v4.sql to construct the frozen v5 schema.
CREATE TABLE plan_revisions (
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    created_at TEXT NOT NULL,
    contract TEXT NOT NULL CHECK (json_valid(contract) AND json_type(contract) = 'object'),
    digest TEXT NOT NULL,
    PRIMARY KEY (sesh_id, revision)
  ) STRICT;
  CREATE TRIGGER plan_revisions_no_replace BEFORE INSERT ON plan_revisions
  WHEN EXISTS (
    SELECT 1 FROM plan_revisions WHERE sesh_id = NEW.sesh_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Plan revisions are immutable'); END;
  CREATE TRIGGER plan_revisions_no_update BEFORE UPDATE ON plan_revisions
  BEGIN SELECT RAISE(ABORT, 'Plan revisions are immutable'); END;
  CREATE TRIGGER plan_revisions_no_delete BEFORE DELETE ON plan_revisions
  BEGIN SELECT RAISE(ABORT, 'Plan revisions are immutable'); END;
PRAGMA user_version = 5;
