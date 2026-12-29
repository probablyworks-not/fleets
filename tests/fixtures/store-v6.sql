-- Apply after store-v4.sql and store-v5.sql to construct the frozen v6 schema.
CREATE UNIQUE INDEX seshes_project_identity ON seshes(project_id, id);
  CREATE TABLE command_journal (
    project_id TEXT NOT NULL REFERENCES projects(id),
    command_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    PRIMARY KEY (project_id, command_key)
  ) STRICT;
  CREATE TABLE domain_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    type TEXT NOT NULL CHECK (type IN ('sesh.registered', 'sesh.canceled', 'sesh.reopened')),
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    sesh_version INTEGER NOT NULL CHECK (sesh_version >= 1),
    status TEXT NOT NULL CHECK (status IN ('draft', 'canceled')),
    actor TEXT NOT NULL,
    correlation_id TEXT NOT NULL,
    command_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id, command_key) REFERENCES command_journal(project_id, command_key),
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id),
    UNIQUE (project_id, command_key),
    UNIQUE (project_id, sesh_id, sesh_version)
  ) STRICT;
  CREATE INDEX domain_events_project_sequence ON domain_events(project_id, seq);
  CREATE TRIGGER domain_events_no_replace BEFORE INSERT ON domain_events
  WHEN EXISTS (
    SELECT 1 FROM domain_events WHERE id = NEW.id OR seq = NEW.seq
      OR (project_id = NEW.project_id AND command_key = NEW.command_key)
      OR (project_id = NEW.project_id AND sesh_id = NEW.sesh_id AND sesh_version = NEW.sesh_version)
  )
  BEGIN SELECT RAISE(ABORT, 'Domain events are immutable'); END;
  CREATE TRIGGER domain_events_no_update BEFORE UPDATE ON domain_events
  BEGIN SELECT RAISE(ABORT, 'Domain events are immutable'); END;
  CREATE TRIGGER domain_events_no_delete BEFORE DELETE ON domain_events
  BEGIN SELECT RAISE(ABORT, 'Domain events are immutable'); END;
  CREATE TRIGGER command_journal_no_replace BEFORE INSERT ON command_journal
  WHEN EXISTS (
    SELECT 1 FROM command_journal WHERE project_id = NEW.project_id AND command_key = NEW.command_key
  )
  BEGIN SELECT RAISE(ABORT, 'Command receipts are immutable'); END;
  CREATE TRIGGER command_journal_no_update BEFORE UPDATE ON command_journal
  BEGIN SELECT RAISE(ABORT, 'Command receipts are immutable'); END;
  CREATE TRIGGER command_journal_no_delete BEFORE DELETE ON command_journal
  BEGIN SELECT RAISE(ABORT, 'Command receipts are immutable'); END;
  CREATE TABLE event_outbox (
    seq INTEGER PRIMARY KEY REFERENCES domain_events(seq),
    acknowledged_at TEXT
  ) STRICT;
  CREATE INDEX event_outbox_pending ON event_outbox(seq) WHERE acknowledged_at IS NULL;
  CREATE TABLE sesh_status_projection (
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    sesh_version INTEGER NOT NULL CHECK (sesh_version >= 1),
    status TEXT NOT NULL CHECK (status IN ('draft', 'canceled')),
    seq INTEGER NOT NULL REFERENCES domain_events(seq),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, sesh_id),
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id)
  ) STRICT;
PRAGMA user_version = 6;
