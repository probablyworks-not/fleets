import type { DatabaseSync } from "node:sqlite";
import { immediateTransaction } from "../transaction.ts";

const applicationId = 0x464c4f43; // FLOC
const migrations = [
  `CREATE TABLE projects (
    id TEXT PRIMARY KEY NOT NULL,
    canonical_root TEXT NOT NULL
  ) STRICT;`,
  "CREATE UNIQUE INDEX projects_canonical_root ON projects(canonical_root);",
  `ALTER TABLE projects ADD COLUMN repository_identity TEXT;
  ALTER TABLE projects ADD COLUMN origin TEXT;
  ALTER TABLE projects ADD COLUMN dirty INTEGER CHECK (dirty IN (0, 1));`,
  `CREATE TABLE seshes (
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
  BEGIN SELECT RAISE(ABORT, 'Goal revisions are immutable'); END;`,
  `CREATE TABLE plan_revisions (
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
  BEGIN SELECT RAISE(ABORT, 'Plan revisions are immutable'); END;`,
  `CREATE UNIQUE INDEX seshes_project_identity ON seshes(project_id, id);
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
  ) STRICT;`,
  `CREATE TABLE artifacts (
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
  BEGIN SELECT RAISE(ABORT, 'Artifact revisions are immutable'); END;`,
  `CREATE TABLE acceptance_contracts (
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    plan_revision INTEGER NOT NULL,
    task_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    criteria TEXT NOT NULL CHECK (json_valid(criteria) AND json_type(criteria) = 'array'),
    author TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (sesh_id, plan_revision, task_id, revision),
    UNIQUE (project_id, sesh_id, plan_revision, task_id, revision, digest),
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id),
    FOREIGN KEY (sesh_id, plan_revision) REFERENCES plan_revisions(sesh_id, revision)
  ) STRICT;
  CREATE TABLE acceptance_approvals (
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    plan_revision INTEGER NOT NULL,
    task_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    digest TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'declined')),
    actor TEXT NOT NULL,
    decided_at TEXT NOT NULL,
    PRIMARY KEY (sesh_id, plan_revision, task_id, revision),
    FOREIGN KEY (project_id, sesh_id, plan_revision, task_id, revision, digest)
      REFERENCES acceptance_contracts(project_id, sesh_id, plan_revision, task_id, revision, digest)
  ) STRICT;
  CREATE TRIGGER acceptance_contracts_no_replace BEFORE INSERT ON acceptance_contracts
  WHEN EXISTS (
    SELECT 1 FROM acceptance_contracts WHERE sesh_id = NEW.sesh_id
      AND plan_revision = NEW.plan_revision AND task_id = NEW.task_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Acceptance contracts are immutable'); END;
  CREATE TRIGGER acceptance_contracts_no_update BEFORE UPDATE ON acceptance_contracts
  BEGIN SELECT RAISE(ABORT, 'Acceptance contracts are immutable'); END;
  CREATE TRIGGER acceptance_contracts_no_delete BEFORE DELETE ON acceptance_contracts
  BEGIN SELECT RAISE(ABORT, 'Acceptance contracts are immutable'); END;
  CREATE TRIGGER acceptance_approvals_no_replace BEFORE INSERT ON acceptance_approvals
  WHEN EXISTS (
    SELECT 1 FROM acceptance_approvals WHERE sesh_id = NEW.sesh_id
      AND plan_revision = NEW.plan_revision AND task_id = NEW.task_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Acceptance approvals are immutable'); END;
  CREATE TRIGGER acceptance_approvals_no_update BEFORE UPDATE ON acceptance_approvals
  BEGIN SELECT RAISE(ABORT, 'Acceptance approvals are immutable'); END;
  CREATE TRIGGER acceptance_approvals_no_delete BEFORE DELETE ON acceptance_approvals
  BEGIN SELECT RAISE(ABORT, 'Acceptance approvals are immutable'); END;`,
  `CREATE TABLE runs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    run_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    run_key TEXT NOT NULL,
    workflow TEXT NOT NULL,
    intent_fingerprint TEXT NOT NULL,
    scheduler_namespace TEXT NOT NULL,
    scheduler_version TEXT NOT NULL,
    external_run_id TEXT,
    dispatch_state TEXT NOT NULL
      CHECK (dispatch_state IN ('intended', 'confirmed', 'uncertain')),
    stage TEXT NOT NULL CHECK (stage IN (
      'pending', 'dispatched', 'running', 'waiting',
      'completed', 'failed', 'cancelled'
    )),
    step TEXT,
    checkpoint_seq INTEGER NOT NULL CHECK (checkpoint_seq >= 0),
    observed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, run_id),
    CHECK ((dispatch_state = 'confirmed') = (external_run_id IS NOT NULL))
  ) STRICT;
  CREATE UNIQUE INDEX runs_project_run_key ON runs(project_id, run_key);
  CREATE UNIQUE INDEX runs_external_identity
    ON runs(scheduler_namespace, external_run_id)
    WHERE external_run_id IS NOT NULL;
  CREATE INDEX runs_sesh ON runs(project_id, sesh_id, run_id);
  CREATE TRIGGER runs_single_scheduler BEFORE UPDATE ON runs
  WHEN OLD.scheduler_namespace <> NEW.scheduler_namespace
    OR OLD.scheduler_version <> NEW.scheduler_version
  BEGIN SELECT RAISE(ABORT, 'A run keeps one scheduler for its whole life'); END;
  CREATE TRIGGER runs_stable_identity BEFORE UPDATE ON runs
  WHEN OLD.run_key <> NEW.run_key OR OLD.workflow <> NEW.workflow
    OR OLD.intent_fingerprint <> NEW.intent_fingerprint
    OR OLD.sesh_id <> NEW.sesh_id OR OLD.task_id <> NEW.task_id
    OR OLD.plan_revision <> NEW.plan_revision OR OLD.created_at <> NEW.created_at
  BEGIN SELECT RAISE(ABORT, 'Run intent identity is immutable'); END;
  CREATE TRIGGER runs_external_once BEFORE UPDATE ON runs
  WHEN OLD.external_run_id IS NOT NULL
    AND (NEW.external_run_id IS NULL OR NEW.external_run_id <> OLD.external_run_id)
  BEGIN SELECT RAISE(ABORT, 'A confirmed external run cannot be rebound'); END;
  CREATE TRIGGER runs_monotonic_checkpoint BEFORE UPDATE ON runs
  WHEN NEW.checkpoint_seq < OLD.checkpoint_seq
  BEGIN SELECT RAISE(ABORT, 'Run checkpoints never move backwards'); END;
  CREATE TRIGGER runs_terminal_final BEFORE UPDATE ON runs
  WHEN OLD.stage IN ('completed', 'failed', 'cancelled') AND NEW.stage <> OLD.stage
  BEGIN SELECT RAISE(ABORT, 'A terminal run cannot change stage'); END;
  CREATE TRIGGER runs_no_delete BEFORE DELETE ON runs
  BEGIN SELECT RAISE(ABORT, 'Run records are retained'); END;`,
  `CREATE TABLE external_actions (
    project_id TEXT NOT NULL REFERENCES projects(id),
    action_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    contract_revision INTEGER NOT NULL CHECK (contract_revision >= 1),
    contract_digest TEXT NOT NULL CHECK (length(contract_digest) = 64),
    operation TEXT NOT NULL,
    actor TEXT NOT NULL,
    target_digest TEXT NOT NULL CHECK (length(target_digest) = 64),
    summary TEXT NOT NULL,
    state TEXT NOT NULL
      CHECK (state IN ('denied', 'intended', 'completed', 'uncertain')),
    decision_reason TEXT NOT NULL,
    receipt TEXT CHECK (
      receipt IS NULL OR (json_valid(receipt) AND json_type(receipt) = 'object')
    ),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, action_id),
    CHECK ((state = 'completed') = (receipt IS NOT NULL))
  ) STRICT;
  CREATE UNIQUE INDEX external_actions_key
    ON external_actions(project_id, idempotency_key);
  CREATE INDEX external_actions_scope
    ON external_actions(project_id, sesh_id, task_id);
  CREATE TRIGGER external_actions_stable_intent BEFORE UPDATE ON external_actions
  WHEN OLD.idempotency_key <> NEW.idempotency_key
    OR OLD.operation <> NEW.operation OR OLD.target_digest <> NEW.target_digest
    OR OLD.actor <> NEW.actor OR OLD.summary <> NEW.summary
    OR OLD.sesh_id <> NEW.sesh_id OR OLD.task_id <> NEW.task_id
    OR OLD.plan_revision <> NEW.plan_revision
    OR OLD.contract_revision <> NEW.contract_revision
    OR OLD.contract_digest <> NEW.contract_digest
    OR OLD.created_at <> NEW.created_at
  BEGIN SELECT RAISE(ABORT, 'Recorded action intent is immutable'); END;
  CREATE TRIGGER external_actions_final_state BEFORE UPDATE ON external_actions
  WHEN OLD.state IN ('completed', 'denied') AND NEW.state <> OLD.state
  BEGIN SELECT RAISE(ABORT, 'A settled action cannot change state'); END;
  CREATE TRIGGER external_actions_receipt_once BEFORE UPDATE ON external_actions
  WHEN OLD.receipt IS NOT NULL AND NEW.receipt IS NOT OLD.receipt
  BEGIN SELECT RAISE(ABORT, 'An action receipt is written once'); END;
  CREATE TRIGGER external_actions_no_delete BEFORE DELETE ON external_actions
  BEGIN SELECT RAISE(ABORT, 'External action history is retained'); END;`,
  `ALTER TABLE runs ADD COLUMN cancel_uncertain INTEGER NOT NULL DEFAULT 0
    CHECK (cancel_uncertain IN (0, 1));`,
  `CREATE TABLE workspace_leases (
    project_id TEXT NOT NULL REFERENCES projects(id),
    lease_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    task_id TEXT NOT NULL,
    owner TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (json_valid(scope) AND json_type(scope) = 'array'),
    worktree_path TEXT NOT NULL,
    branch TEXT NOT NULL,
    base_commit TEXT NOT NULL CHECK (length(base_commit) = 40),
    fencing_token INTEGER NOT NULL CHECK (fencing_token >= 1),
    process_identity TEXT NOT NULL,
    acquired_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    released_at TEXT,
    release_reason TEXT,
    PRIMARY KEY (project_id, lease_id)
  ) STRICT;
  CREATE UNIQUE INDEX workspace_leases_token
    ON workspace_leases(project_id, fencing_token);
  CREATE UNIQUE INDEX workspace_leases_active_path
    ON workspace_leases(project_id, worktree_path) WHERE released_at IS NULL;
  CREATE UNIQUE INDEX workspace_leases_active_task
    ON workspace_leases(project_id, sesh_id, task_id) WHERE released_at IS NULL;
  CREATE INDEX workspace_leases_active
    ON workspace_leases(project_id, released_at);
  CREATE TRIGGER workspace_leases_stable BEFORE UPDATE ON workspace_leases
  WHEN OLD.fencing_token <> NEW.fencing_token OR OLD.owner <> NEW.owner
    OR OLD.worktree_path <> NEW.worktree_path OR OLD.scope <> NEW.scope
    OR OLD.sesh_id <> NEW.sesh_id OR OLD.task_id <> NEW.task_id
    OR OLD.base_commit <> NEW.base_commit OR OLD.branch <> NEW.branch
    OR OLD.acquired_at <> NEW.acquired_at
    OR OLD.process_identity <> NEW.process_identity
  BEGIN SELECT RAISE(ABORT, 'Lease identity is immutable'); END;
  CREATE TRIGGER workspace_leases_release_once BEFORE UPDATE ON workspace_leases
  WHEN OLD.released_at IS NOT NULL AND NEW.released_at IS NOT OLD.released_at
  BEGIN SELECT RAISE(ABORT, 'A released lease stays released'); END;
  CREATE TRIGGER workspace_leases_no_delete BEFORE DELETE ON workspace_leases
  BEGIN SELECT RAISE(ABORT, 'Lease history is retained'); END;`,
  `CREATE TABLE assignments (
    project_id TEXT NOT NULL REFERENCES projects(id),
    assignment_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    owner TEXT NOT NULL,
    role TEXT NOT NULL,
    workflow TEXT NOT NULL,
    lease_id TEXT NOT NULL,
    fencing_token INTEGER NOT NULL CHECK (fencing_token >= 1),
    process_identity TEXT NOT NULL,
    max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
    state TEXT NOT NULL CHECK (state IN (
      'open', 'completed', 'failed', 'cancelled', 'abandoned'
    )),
    state_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, assignment_id)
  ) STRICT;
  CREATE INDEX assignments_task
    ON assignments(project_id, sesh_id, plan_revision, task_id);
  CREATE TABLE attempts (
    project_id TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    attempt_no INTEGER NOT NULL CHECK (attempt_no >= 1),
    run_id TEXT,
    run_key TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN (
      'starting', 'running', 'succeeded', 'failed', 'cancelled', 'uncertain'
    )),
    state_reason TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    PRIMARY KEY (project_id, assignment_id, attempt_no),
    FOREIGN KEY (project_id, assignment_id)
      REFERENCES assignments(project_id, assignment_id)
  ) STRICT;
  CREATE UNIQUE INDEX attempts_run_key ON attempts(project_id, run_key);
  CREATE TRIGGER assignments_terminal_final BEFORE UPDATE ON assignments
  WHEN OLD.state IN ('completed', 'failed', 'cancelled', 'abandoned')
    AND NEW.state <> OLD.state
  BEGIN SELECT RAISE(ABORT, 'A terminal assignment cannot change state'); END;
  CREATE TRIGGER assignments_stable BEFORE UPDATE ON assignments
  WHEN OLD.task_id <> NEW.task_id OR OLD.owner <> NEW.owner
    OR OLD.lease_id <> NEW.lease_id OR OLD.fencing_token <> NEW.fencing_token
    OR OLD.process_identity <> NEW.process_identity
    OR OLD.max_attempts <> NEW.max_attempts OR OLD.created_at <> NEW.created_at
  BEGIN SELECT RAISE(ABORT, 'Assignment identity is immutable'); END;
  CREATE TRIGGER assignments_no_delete BEFORE DELETE ON assignments
  BEGIN SELECT RAISE(ABORT, 'Assignment history is retained'); END;
  CREATE TRIGGER attempts_terminal_final BEFORE UPDATE ON attempts
  WHEN OLD.state IN ('succeeded', 'failed', 'cancelled') AND NEW.state <> OLD.state
  BEGIN SELECT RAISE(ABORT, 'A terminal attempt cannot change state'); END;
  CREATE TRIGGER attempts_run_once BEFORE UPDATE ON attempts
  WHEN OLD.run_id IS NOT NULL AND NEW.run_id IS NOT OLD.run_id
  BEGIN SELECT RAISE(ABORT, 'An attempt keeps its run'); END;
  CREATE TRIGGER attempts_stable BEFORE UPDATE ON attempts
  WHEN OLD.run_key <> NEW.run_key OR OLD.started_at <> NEW.started_at
    OR OLD.attempt_no <> NEW.attempt_no
  BEGIN SELECT RAISE(ABORT, 'Attempt identity is immutable'); END;
  CREATE TRIGGER attempts_no_delete BEFORE DELETE ON attempts
  BEGIN SELECT RAISE(ABORT, 'Attempt history is retained'); END;`,
  `CREATE TABLE approval_requests (
    project_id TEXT NOT NULL REFERENCES projects(id),
    request_id TEXT NOT NULL,
    request_key TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    assignment_id TEXT,
    operation TEXT NOT NULL,
    target_digest TEXT NOT NULL CHECK (length(target_digest) = 64),
    contract_version INTEGER NOT NULL CHECK (contract_version >= 1),
    summary TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    valid_for_seconds INTEGER NOT NULL CHECK (valid_for_seconds >= 1),
    state TEXT NOT NULL CHECK (state IN (
      'pending', 'approved', 'declined', 'timed_out', 'cancelled'
    )),
    decided_at TEXT,
    decided_by TEXT,
    decision_reason TEXT,
    valid_until TEXT,
    PRIMARY KEY (project_id, request_id),
    -- Only an approval carries a validity window, and a decided request always
    -- records when it was decided.
    CHECK ((valid_until IS NOT NULL) <= (state = 'approved')),
    CHECK ((state = 'pending') = (decided_at IS NULL))
  ) STRICT;
  CREATE UNIQUE INDEX approval_requests_key
    ON approval_requests(project_id, request_key);
  CREATE INDEX approval_requests_due
    ON approval_requests(project_id, state, expires_at);
  CREATE TRIGGER approval_requests_decided_once BEFORE UPDATE ON approval_requests
  WHEN OLD.state <> 'pending' AND NEW.state <> OLD.state
  BEGIN SELECT RAISE(ABORT, 'A decided approval request cannot change state'); END;
  CREATE TRIGGER approval_requests_stable BEFORE UPDATE ON approval_requests
  WHEN OLD.request_key <> NEW.request_key OR OLD.task_id <> NEW.task_id
    OR OLD.operation <> NEW.operation OR OLD.target_digest <> NEW.target_digest
    OR OLD.contract_version <> NEW.contract_version
    OR OLD.created_at <> NEW.created_at OR OLD.expires_at <> NEW.expires_at
    OR OLD.valid_for_seconds <> NEW.valid_for_seconds
    OR OLD.sesh_id <> NEW.sesh_id OR OLD.plan_revision <> NEW.plan_revision
  BEGIN SELECT RAISE(ABORT, 'An approval question is immutable once asked'); END;
  CREATE TRIGGER approval_requests_no_delete BEFORE DELETE ON approval_requests
  BEGIN SELECT RAISE(ABORT, 'Approval history is retained'); END;
  CREATE TABLE approval_signals (
    project_id TEXT NOT NULL REFERENCES projects(id),
    signal_id TEXT NOT NULL,
    signal_key TEXT NOT NULL,
    request_key TEXT NOT NULL,
    request_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('approve', 'decline', 'cancel')),
    actor TEXT NOT NULL,
    contract_version INTEGER NOT NULL CHECK (contract_version >= 1),
    received_at TEXT NOT NULL,
    disposition TEXT NOT NULL CHECK (disposition IN (
      'applied', 'duplicate', 'early', 'stale', 'refused'
    )),
    note TEXT,
    PRIMARY KEY (project_id, signal_id)
  ) STRICT;
  -- One effective delivery per signal key, enforced by the schema and not only
  -- by the service that reads it.
  CREATE UNIQUE INDEX approval_signals_key
    ON approval_signals(project_id, signal_key);
  CREATE INDEX approval_signals_request
    ON approval_signals(project_id, request_key, received_at);
  CREATE TRIGGER approval_signals_immutable BEFORE UPDATE ON approval_signals
  BEGIN SELECT RAISE(ABORT, 'A delivered signal is never rewritten'); END;
  CREATE TRIGGER approval_signals_no_delete BEFORE DELETE ON approval_signals
  BEGIN SELECT RAISE(ABORT, 'Signal history is retained'); END;`,
  `CREATE TABLE provider_bindings (
    project_id TEXT NOT NULL REFERENCES projects(id),
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    seq INTEGER NOT NULL CHECK (seq >= 1),
    instance_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    driver TEXT NOT NULL CHECK (driver IN ('claude', 'codex')),
    model TEXT NOT NULL,
    effort TEXT NOT NULL CHECK (effort IN ('low', 'medium', 'high')),
    reason TEXT NOT NULL,
    bound_at TEXT NOT NULL,
    PRIMARY KEY (project_id, sesh_id, seq)
  ) STRICT;
  CREATE INDEX provider_bindings_current
    ON provider_bindings(project_id, sesh_id, seq DESC);
  -- A binding is a record of where work was sent. It is appended, never
  -- edited, so the billing history of a Sesh cannot be rewritten.
  CREATE TRIGGER provider_bindings_immutable BEFORE UPDATE ON provider_bindings
  BEGIN SELECT RAISE(ABORT, 'A provider binding is never rewritten'); END;
  CREATE TRIGGER provider_bindings_no_delete BEFORE DELETE ON provider_bindings
  BEGIN SELECT RAISE(ABORT, 'Provider binding history is retained'); END;`,
  `ALTER TABLE runs ADD COLUMN dispatch_epoch INTEGER NOT NULL DEFAULT 0
    CHECK (dispatch_epoch >= 0);
  ALTER TABLE runs ADD COLUMN dispatch_claim TEXT;
  ALTER TABLE external_actions ADD COLUMN retry_epoch INTEGER NOT NULL DEFAULT 0
    CHECK (retry_epoch >= 0);
  ALTER TABLE external_actions ADD COLUMN retry_claim TEXT;`,
  `ALTER TABLE assignments ADD COLUMN cancel_requested INTEGER NOT NULL DEFAULT 0
    CHECK (cancel_requested IN (0, 1));`,
  `CREATE TABLE verification_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES projects(id),
    kind TEXT NOT NULL CHECK(kind IN ('receipt','repair','issue_open','issue_close','release_decision')),
    event_key TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    payload TEXT NOT NULL CHECK(json_valid(payload)),
    digest TEXT NOT NULL
  ) STRICT;
  CREATE INDEX verification_history ON verification_events(project_id,kind,event_key,sequence);
  CREATE TRIGGER verification_events_no_update BEFORE UPDATE ON verification_events BEGIN SELECT RAISE(ABORT,'verification history immutable'); END;
  CREATE TRIGGER verification_events_no_delete BEFORE DELETE ON verification_events BEGIN SELECT RAISE(ABORT,'verification history retained'); END;`,
  `CREATE TABLE memories (
    id TEXT PRIMARY KEY NOT NULL,
    scope_kind TEXT NOT NULL CHECK (scope_kind IN ('global','project','sesh','agent')),
    project_id TEXT REFERENCES projects(id),
    sesh_id TEXT,
    role TEXT,
    kind TEXT NOT NULL CHECK (kind IN (
      'observed_fact','user_decision','agent_observation','inference',
      'learning','rule','skill','historical_record')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id),
    CHECK (
      (scope_kind = 'global' AND project_id IS NULL AND sesh_id IS NULL AND role IS NULL) OR
      (scope_kind = 'project' AND project_id IS NOT NULL AND sesh_id IS NULL AND role IS NULL) OR
      (scope_kind = 'sesh' AND project_id IS NOT NULL AND sesh_id IS NOT NULL AND role IS NULL) OR
      (scope_kind = 'agent' AND project_id IS NOT NULL AND sesh_id IS NULL AND role IS NOT NULL)
    )
  ) STRICT;
  CREATE INDEX memories_scope ON memories(scope_kind, project_id, sesh_id, role, id);
  CREATE TABLE memory_revisions (
    memory_id TEXT NOT NULL REFERENCES memories(id),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    body_digest TEXT NOT NULL CHECK (length(body_digest) = 64 AND body_digest NOT GLOB '*[^0-9a-f]*'),
    details TEXT NOT NULL CHECK (json_valid(details) AND json_type(details) = 'object'),
    subject TEXT NOT NULL,
    author TEXT NOT NULL,
    proposed_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    effective_from TEXT NOT NULL,
    expires_at TEXT,
    applicability TEXT NOT NULL CHECK (json_valid(applicability) AND json_type(applicability) = 'array'),
    tags TEXT NOT NULL CHECK (json_valid(tags) AND json_type(tags) = 'array'),
    confidence TEXT NOT NULL CHECK (confidence IN ('verified','reported','unverified')),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (memory_id, revision)
  ) STRICT;
  CREATE TABLE memory_sources (
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    kind TEXT NOT NULL CHECK (kind IN (
      'artifact','bug','task','check_receipt','approval','event','document','user_statement')),
    reference TEXT NOT NULL,
    source_revision INTEGER CHECK (source_revision IS NULL OR source_revision >= 1),
    digest TEXT CHECK (digest IS NULL OR (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')),
    PRIMARY KEY (memory_id, revision, ordinal),
    FOREIGN KEY (memory_id, revision) REFERENCES memory_revisions(memory_id, revision)
  ) STRICT;
  CREATE TABLE memory_state (
    memory_id TEXT PRIMARY KEY NOT NULL REFERENCES memories(id),
    revision INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN (
      'candidate','approved','rejected','superseded','revoked','expired')),
    actor TEXT NOT NULL,
    reason TEXT,
    superseded_by TEXT REFERENCES memories(id),
    changed_at TEXT NOT NULL,
    FOREIGN KEY (memory_id, revision) REFERENCES memory_revisions(memory_id, revision),
    CHECK ((status = 'superseded') = (superseded_by IS NOT NULL))
  ) STRICT;
  CREATE INDEX memory_state_status ON memory_state(status, memory_id);
  CREATE TABLE memory_decisions (
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
    actor TEXT NOT NULL,
    reason TEXT,
    decided_at TEXT NOT NULL,
    PRIMARY KEY (memory_id, revision),
    FOREIGN KEY (memory_id, revision) REFERENCES memory_revisions(memory_id, revision)
  ) STRICT;
  CREATE TABLE memory_transitions (
    memory_id TEXT NOT NULL,
    sequence INTEGER NOT NULL CHECK (sequence >= 1),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    status TEXT NOT NULL CHECK (status IN (
      'candidate','approved','rejected','superseded','revoked','expired')),
    actor TEXT NOT NULL,
    reason TEXT,
    at TEXT NOT NULL,
    PRIMARY KEY (memory_id, sequence)
  ) STRICT;
  CREATE TABLE memory_tombstones (
    memory_id TEXT PRIMARY KEY NOT NULL,
    scope_kind TEXT NOT NULL,
    project_id TEXT,
    sesh_id TEXT,
    role TEXT,
    kind TEXT NOT NULL,
    last_status TEXT NOT NULL,
    revisions_removed INTEGER NOT NULL CHECK (revisions_removed >= 1),
    actor TEXT NOT NULL,
    reason TEXT NOT NULL,
    at TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER memory_revisions_no_replace BEFORE INSERT ON memory_revisions
  WHEN EXISTS (
    SELECT 1 FROM memory_revisions WHERE memory_id = NEW.memory_id AND revision = NEW.revision
  )
  BEGIN SELECT RAISE(ABORT, 'Memory revisions are immutable'); END;
  CREATE TRIGGER memory_revisions_no_update BEFORE UPDATE ON memory_revisions
  BEGIN SELECT RAISE(ABORT, 'Memory revisions are immutable'); END;
  CREATE TRIGGER memory_sources_no_update BEFORE UPDATE ON memory_sources
  BEGIN SELECT RAISE(ABORT, 'Memory provenance is immutable'); END;
  CREATE TRIGGER memory_decisions_no_update BEFORE UPDATE ON memory_decisions
  BEGIN SELECT RAISE(ABORT, 'A memory decision is never rewritten'); END;
  CREATE TRIGGER memory_transitions_no_update BEFORE UPDATE ON memory_transitions
  BEGIN SELECT RAISE(ABORT, 'Memory status history is immutable'); END;
  CREATE TRIGGER memory_transitions_no_delete BEFORE DELETE ON memory_transitions
  BEGIN SELECT RAISE(ABORT, 'Memory status history is retained'); END;
  CREATE TRIGGER memory_tombstones_no_update BEFORE UPDATE ON memory_tombstones
  BEGIN SELECT RAISE(ABORT, 'A memory tombstone is never rewritten'); END;
  CREATE TRIGGER memory_tombstones_no_delete BEFORE DELETE ON memory_tombstones
  BEGIN SELECT RAISE(ABORT, 'Memory tombstones are retained'); END;
  CREATE TRIGGER memory_revisions_no_delete BEFORE DELETE ON memory_revisions
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.memory_id)
  BEGIN SELECT RAISE(ABORT, 'Memory revisions are removed only by recorded deletion'); END;
  CREATE TRIGGER memory_sources_no_delete BEFORE DELETE ON memory_sources
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.memory_id)
  BEGIN SELECT RAISE(ABORT, 'Memory provenance is removed only by recorded deletion'); END;
  CREATE TRIGGER memory_decisions_no_delete BEFORE DELETE ON memory_decisions
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.memory_id)
  BEGIN SELECT RAISE(ABORT, 'Memory decisions are removed only by recorded deletion'); END;
  CREATE TRIGGER memories_no_delete BEFORE DELETE ON memories
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.id)
  BEGIN SELECT RAISE(ABORT, 'A memory is removed only by recorded deletion'); END;`,
  `CREATE TRIGGER memory_state_no_delete BEFORE DELETE ON memory_state
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.memory_id)
  BEGIN SELECT RAISE(ABORT, 'Memory state is removed only by recorded deletion'); END;`,
  `CREATE TABLE memory_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    type TEXT NOT NULL CHECK (type IN (
      'memory.proposed', 'memory.revised', 'memory.approved', 'memory.rejected',
      'memory.superseded', 'memory.revoked', 'memory.expired', 'memory.forgotten'
    )),
    scope_kind TEXT NOT NULL CHECK (scope_kind IN ('global', 'project', 'sesh', 'agent')),
    project_id TEXT,
    sesh_id TEXT,
    role TEXT,
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    status TEXT NOT NULL CHECK (status IN (
      'candidate', 'approved', 'rejected', 'superseded', 'revoked', 'expired'
    )),
    transition_sequence INTEGER CHECK (transition_sequence >= 1),
    actor TEXT NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL,
    CHECK ((scope_kind = 'global') = (project_id IS NULL)),
    CHECK ((scope_kind = 'sesh') = (sesh_id IS NOT NULL)),
    CHECK ((scope_kind = 'agent') = (role IS NOT NULL)),
    CHECK ((type = 'memory.forgotten') = (transition_sequence IS NULL)),
    UNIQUE (memory_id, transition_sequence)
  ) STRICT;
  CREATE INDEX memory_events_scope_sequence
    ON memory_events(scope_kind, project_id, sesh_id, role, seq);
  CREATE INDEX memory_events_memory ON memory_events(memory_id, seq);
  CREATE TRIGGER memory_events_no_replace BEFORE INSERT ON memory_events
  WHEN EXISTS (SELECT 1 FROM memory_events WHERE id = NEW.id OR seq = NEW.seq)
  BEGIN SELECT RAISE(ABORT, 'Memory events are immutable'); END;
  CREATE TRIGGER memory_events_no_update BEFORE UPDATE ON memory_events
  BEGIN SELECT RAISE(ABORT, 'Memory events are immutable'); END;
  CREATE TRIGGER memory_events_no_delete BEFORE DELETE ON memory_events
  BEGIN SELECT RAISE(ABORT, 'Memory events are immutable'); END;
  CREATE TABLE memory_event_outbox (
    seq INTEGER PRIMARY KEY REFERENCES memory_events(seq),
    acknowledged_at TEXT
  ) STRICT;
  CREATE INDEX memory_event_outbox_pending
    ON memory_event_outbox(seq) WHERE acknowledged_at IS NULL;
  CREATE TRIGGER memory_event_outbox_no_delete BEFORE DELETE ON memory_event_outbox
  BEGIN SELECT RAISE(ABORT, 'Memory event delivery records are retained'); END;`,
  // BUG-037/BUG-039. Migration 21 is left exactly as its evidence recorded it.
  `DROP TRIGGER memory_events_no_replace;
  CREATE TRIGGER memory_events_no_replace BEFORE INSERT ON memory_events
  WHEN EXISTS (
    SELECT 1 FROM memory_events WHERE id = NEW.id OR seq = NEW.seq
      OR (memory_id = NEW.memory_id AND transition_sequence IS NEW.transition_sequence)
  )
  BEGIN SELECT RAISE(ABORT, 'Memory events are immutable'); END;
  CREATE UNIQUE INDEX memory_events_one_deletion
    ON memory_events(memory_id) WHERE type = 'memory.forgotten';`,
  // B5-06. A search index over curated memory, not a second source of truth:
  // every row is derived from memory_revisions and can be rebuilt from it.
  // FTS5 virtual tables cannot be STRICT and take no triggers of their own.
  `CREATE VIRTUAL TABLE memory_search USING fts5(
    memory_id UNINDEXED,
    revision UNINDEXED,
    title,
    summary,
    subject,
    tags,
    body,
    tokenize = 'unicode61'
  );`,

  // B5-07. A context pack is a generated, versioned snapshot of what knowledge
  // was put in front of one task at one instant, with the reasons it was chosen
  // and everything that was left out. It is never an editable memory store:
  // regenerating produces a new pack, so these rows are append-only. Items keep
  // only a reference and a body digest, never the body text, so forgetting a
  // memory still removes its content and the inspector reports the gap.
  `CREATE TABLE context_packs (
    id TEXT PRIMARY KEY NOT NULL,
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    scope_kind TEXT NOT NULL CHECK (scope_kind IN ('global','project','sesh','agent')),
    project_id TEXT REFERENCES projects(id),
    sesh_id TEXT,
    role TEXT,
    task_id TEXT NOT NULL,
    task_title TEXT NOT NULL,
    task_goal TEXT NOT NULL,
    task_digest TEXT NOT NULL CHECK (length(task_digest) = 64 AND task_digest NOT GLOB '*[^0-9a-f]*'),
    query TEXT,
    at TEXT NOT NULL,
    assembled_at TEXT NOT NULL,
    assembled_by TEXT NOT NULL,
    budget_bytes INTEGER NOT NULL CHECK (budget_bytes >= 1),
    used_bytes INTEGER NOT NULL CHECK (used_bytes >= 0 AND used_bytes <= budget_bytes),
    item_count INTEGER NOT NULL CHECK (item_count >= 0),
    omission_count INTEGER NOT NULL CHECK (omission_count >= 0),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    FOREIGN KEY (project_id, sesh_id) REFERENCES seshes(project_id, id),
    CHECK (
      (scope_kind = 'global' AND project_id IS NULL AND sesh_id IS NULL AND role IS NULL) OR
      (scope_kind = 'project' AND project_id IS NOT NULL AND sesh_id IS NULL AND role IS NULL) OR
      (scope_kind = 'sesh' AND project_id IS NOT NULL AND sesh_id IS NOT NULL AND role IS NULL) OR
      (scope_kind = 'agent' AND project_id IS NOT NULL AND sesh_id IS NULL AND role IS NOT NULL)
    )
  ) STRICT;
  CREATE INDEX context_packs_scope ON context_packs(scope_kind, project_id, sesh_id, role, id);
  CREATE INDEX context_packs_task ON context_packs(task_id, assembled_at);
  CREATE TABLE context_pack_items (
    pack_id TEXT NOT NULL REFERENCES context_packs(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    kind TEXT NOT NULL CHECK (kind IN (
      'observed_fact','user_decision','agent_observation','inference',
      'learning','rule','skill','historical_record')),
    authority INTEGER NOT NULL CHECK (authority >= 0),
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_digest TEXT NOT NULL CHECK (length(body_digest) = 64 AND body_digest NOT GLOB '*[^0-9a-f]*'),
    revision_digest TEXT NOT NULL CHECK (length(revision_digest) = 64 AND revision_digest NOT GLOB '*[^0-9a-f]*'),
    bytes INTEGER NOT NULL CHECK (bytes >= 0),
    relevance REAL NOT NULL,
    task_match INTEGER NOT NULL CHECK (task_match IN (0,1)),
    reason TEXT NOT NULL,
    PRIMARY KEY (pack_id, ordinal),
    UNIQUE (pack_id, memory_id)
  ) STRICT;
  CREATE TABLE context_pack_omissions (
    pack_id TEXT NOT NULL REFERENCES context_packs(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    memory_id TEXT,
    revision INTEGER CHECK (revision IS NULL OR revision >= 1),
    reason TEXT NOT NULL CHECK (reason IN (
      'budget_exhausted','unresolved_conflict','body_unreadable','limit_reached')),
    detail TEXT NOT NULL,
    PRIMARY KEY (pack_id, ordinal)
  ) STRICT;
  CREATE TRIGGER context_packs_no_replace BEFORE INSERT ON context_packs
  WHEN EXISTS (SELECT 1 FROM context_packs WHERE id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'Context packs are immutable'); END;
  CREATE TRIGGER context_packs_no_update BEFORE UPDATE ON context_packs
  BEGIN SELECT RAISE(ABORT, 'Context packs are immutable'); END;
  CREATE TRIGGER context_packs_no_delete BEFORE DELETE ON context_packs
  BEGIN SELECT RAISE(ABORT, 'Context packs are immutable'); END;
  CREATE TRIGGER context_pack_items_no_replace BEFORE INSERT ON context_pack_items
  WHEN EXISTS (SELECT 1 FROM context_pack_items WHERE pack_id = NEW.pack_id AND ordinal = NEW.ordinal)
  BEGIN SELECT RAISE(ABORT, 'Context pack items are immutable'); END;
  CREATE TRIGGER context_pack_items_no_update BEFORE UPDATE ON context_pack_items
  BEGIN SELECT RAISE(ABORT, 'Context pack items are immutable'); END;
  CREATE TRIGGER context_pack_items_no_delete BEFORE DELETE ON context_pack_items
  BEGIN SELECT RAISE(ABORT, 'Context pack items are immutable'); END;
  CREATE TRIGGER context_pack_omissions_no_replace BEFORE INSERT ON context_pack_omissions
  WHEN EXISTS (SELECT 1 FROM context_pack_omissions WHERE pack_id = NEW.pack_id AND ordinal = NEW.ordinal)
  BEGIN SELECT RAISE(ABORT, 'Context pack omissions are immutable'); END;
  CREATE TRIGGER context_pack_omissions_no_update BEFORE UPDATE ON context_pack_omissions
  BEGIN SELECT RAISE(ABORT, 'Context pack omissions are immutable'); END;
  CREATE TRIGGER context_pack_omissions_no_delete BEFORE DELETE ON context_pack_omissions
  BEGIN SELECT RAISE(ABORT, 'Context pack omissions are immutable'); END;`,

  // B5-08. A specification is the accepted statement of required behaviour for
  // a project. It has exactly one way to change: a change proposal carrying
  // deltas, which a human decides on. Accepting one appends a new immutable
  // spec version; nothing edits a version in place, and a rejected proposal
  // never becomes a version. Requirements reference an acceptance contract or a
  // check by id and never restate its definition, so the spec is not a second
  // source of truth for anything the control plane already owns.
  `CREATE TABLE specs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    PRIMARY KEY (project_id, id)
  ) STRICT;
  CREATE TABLE spec_versions (
    project_id TEXT NOT NULL,
    spec_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 0),
    change_id TEXT,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    requirement_count INTEGER NOT NULL CHECK (requirement_count >= 0),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (project_id, spec_id, version),
    FOREIGN KEY (project_id, spec_id) REFERENCES specs(project_id, id),
    CHECK ((version = 0) = (change_id IS NULL))
  ) STRICT;
  CREATE TABLE spec_requirements (
    project_id TEXT NOT NULL,
    spec_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    requirement_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    statement TEXT NOT NULL,
    rationale TEXT NOT NULL,
    contract_id TEXT,
    check_id TEXT,
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (project_id, spec_id, version, requirement_id),
    FOREIGN KEY (project_id, spec_id, version)
      REFERENCES spec_versions(project_id, spec_id, version)
  ) STRICT;
  CREATE TABLE spec_changes (
    project_id TEXT NOT NULL,
    id TEXT NOT NULL,
    spec_id TEXT NOT NULL,
    base_version INTEGER NOT NULL CHECK (base_version >= 0),
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('proposed','accepted','rejected','withdrawn')),
    proposed_by TEXT NOT NULL,
    proposed_at TEXT NOT NULL,
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (project_id, id),
    FOREIGN KEY (project_id, spec_id) REFERENCES specs(project_id, id)
  ) STRICT;
  CREATE INDEX spec_changes_spec ON spec_changes(project_id, spec_id, status, id);
  CREATE TABLE spec_change_deltas (
    project_id TEXT NOT NULL,
    change_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    operation TEXT NOT NULL CHECK (operation IN ('add','modify','remove')),
    requirement_id TEXT NOT NULL,
    statement TEXT,
    rationale TEXT,
    contract_id TEXT,
    check_id TEXT,
    expected_digest TEXT CHECK (expected_digest IS NULL OR
      (length(expected_digest) = 64 AND expected_digest NOT GLOB '*[^0-9a-f]*')),
    PRIMARY KEY (project_id, change_id, ordinal),
    UNIQUE (project_id, change_id, requirement_id),
    FOREIGN KEY (project_id, change_id) REFERENCES spec_changes(project_id, id),
    -- An addition or a modification must carry the new text; a removal must not,
    -- and must name the exact text it expects to remove.
    CHECK (
      (operation IN ('add','modify') AND statement IS NOT NULL AND rationale IS NOT NULL) OR
      (operation = 'remove' AND statement IS NULL AND rationale IS NULL)
    ),
    CHECK ((operation = 'add') = (expected_digest IS NULL))
  ) STRICT;
  CREATE TABLE spec_change_decisions (
    project_id TEXT NOT NULL,
    change_id TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('accepted','rejected','withdrawn')),
    actor TEXT NOT NULL,
    reason TEXT,
    decided_at TEXT NOT NULL,
    proposal_digest TEXT NOT NULL CHECK (length(proposal_digest) = 64 AND
      proposal_digest NOT GLOB '*[^0-9a-f]*'),
    resulting_version INTEGER CHECK (resulting_version IS NULL OR resulting_version >= 1),
    PRIMARY KEY (project_id, change_id),
    FOREIGN KEY (project_id, change_id) REFERENCES spec_changes(project_id, id),
    CHECK ((decision = 'accepted') = (resulting_version IS NOT NULL))
  ) STRICT;
  CREATE TRIGGER spec_versions_no_replace BEFORE INSERT ON spec_versions
  WHEN EXISTS (SELECT 1 FROM spec_versions
    WHERE project_id = NEW.project_id AND spec_id = NEW.spec_id AND version = NEW.version)
  BEGIN SELECT RAISE(ABORT, 'Spec versions are immutable'); END;
  CREATE TRIGGER spec_versions_no_update BEFORE UPDATE ON spec_versions
  BEGIN SELECT RAISE(ABORT, 'Spec versions are immutable'); END;
  CREATE TRIGGER spec_versions_no_delete BEFORE DELETE ON spec_versions
  BEGIN SELECT RAISE(ABORT, 'Spec versions are immutable'); END;
  CREATE TRIGGER spec_requirements_no_update BEFORE UPDATE ON spec_requirements
  BEGIN SELECT RAISE(ABORT, 'Spec requirements are immutable'); END;
  CREATE TRIGGER spec_requirements_no_delete BEFORE DELETE ON spec_requirements
  BEGIN SELECT RAISE(ABORT, 'Spec requirements are immutable'); END;
  CREATE TRIGGER spec_change_deltas_no_update BEFORE UPDATE ON spec_change_deltas
  BEGIN SELECT RAISE(ABORT, 'Spec change deltas are immutable'); END;
  CREATE TRIGGER spec_change_deltas_no_delete BEFORE DELETE ON spec_change_deltas
  BEGIN SELECT RAISE(ABORT, 'Spec change deltas are immutable'); END;
  CREATE TRIGGER spec_change_decisions_no_update BEFORE UPDATE ON spec_change_decisions
  BEGIN SELECT RAISE(ABORT, 'A spec change decision is final'); END;
  CREATE TRIGGER spec_change_decisions_no_delete BEFORE DELETE ON spec_change_decisions
  BEGIN SELECT RAISE(ABORT, 'A spec change decision is final'); END;`,

  // B5-10 follow-up. Two gaps the OpenSpec evaluation exposed (ADR-016):
  //
  //  1. A requirement stated what must hold but never what behaviour to expect.
  //     Scenarios carry that, in the WHEN/THEN form OpenSpec uses, as rows
  //     rather than prose so they can be read and checked individually.
  //  2. Nothing connected a requirement to the memory that motivated it, so the
  //     path from a recorded learning to the rule it became was manual. The
  //     reference is to a memory id and revision, never a copy of its content:
  //     memory stays the single source of truth for what was learned.
  //
  // Both are carried on the delta too, because a requirement's scenarios and its
  // motivation must be decided in the same proposal as its text.
  `ALTER TABLE spec_requirements ADD COLUMN memory_id TEXT;
  ALTER TABLE spec_requirements ADD COLUMN memory_revision INTEGER;
  ALTER TABLE spec_change_deltas ADD COLUMN memory_id TEXT;
  ALTER TABLE spec_change_deltas ADD COLUMN memory_revision INTEGER;
  CREATE TABLE spec_requirement_scenarios (
    project_id TEXT NOT NULL,
    spec_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    requirement_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    name TEXT NOT NULL,
    whens TEXT NOT NULL CHECK (json_valid(whens) AND json_type(whens) = 'array'),
    thens TEXT NOT NULL CHECK (json_valid(thens) AND json_type(thens) = 'array'),
    PRIMARY KEY (project_id, spec_id, version, requirement_id, ordinal),
    UNIQUE (project_id, spec_id, version, requirement_id, name),
    FOREIGN KEY (project_id, spec_id, version, requirement_id)
      REFERENCES spec_requirements(project_id, spec_id, version, requirement_id)
  ) STRICT;
  CREATE TABLE spec_change_delta_scenarios (
    project_id TEXT NOT NULL,
    change_id TEXT NOT NULL,
    requirement_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    name TEXT NOT NULL,
    whens TEXT NOT NULL CHECK (json_valid(whens) AND json_type(whens) = 'array'),
    thens TEXT NOT NULL CHECK (json_valid(thens) AND json_type(thens) = 'array'),
    PRIMARY KEY (project_id, change_id, requirement_id, ordinal),
    UNIQUE (project_id, change_id, requirement_id, name)
  ) STRICT;
  CREATE TRIGGER spec_requirement_scenarios_no_update
  BEFORE UPDATE ON spec_requirement_scenarios
  BEGIN SELECT RAISE(ABORT, 'Spec requirement scenarios are immutable'); END;
  CREATE TRIGGER spec_requirement_scenarios_no_delete
  BEFORE DELETE ON spec_requirement_scenarios
  BEGIN SELECT RAISE(ABORT, 'Spec requirement scenarios are immutable'); END;
  CREATE TRIGGER spec_change_delta_scenarios_no_update
  BEFORE UPDATE ON spec_change_delta_scenarios
  BEGIN SELECT RAISE(ABORT, 'Spec change delta scenarios are immutable'); END;
  CREATE TRIGGER spec_change_delta_scenarios_no_delete
  BEFORE DELETE ON spec_change_delta_scenarios
  BEGIN SELECT RAISE(ABORT, 'Spec change delta scenarios are immutable'); END;`,
  `CREATE TABLE conductor_proposals (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id),
    idempotency_key TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    digest TEXT NOT NULL,
    proposed_by TEXT NOT NULL,
    correlation_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    recommendation TEXT NOT NULL CHECK (recommendation IN ('attach', 'create', 'conflict')),
    target_sesh_id TEXT,
    target_sesh_version INTEGER CHECK (target_sesh_version IS NULL OR target_sesh_version >= 1),
    content TEXT NOT NULL CHECK (json_valid(content) AND json_type(content) = 'object'),
    state TEXT NOT NULL CHECK (state IN ('open', 'confirmed', 'canceled')),
    decided_by TEXT,
    decided_at TEXT,
    CHECK ((recommendation = 'attach') = (target_sesh_id IS NOT NULL)),
    CHECK ((target_sesh_id IS NULL) = (target_sesh_version IS NULL)),
    CHECK ((state = 'open') = (decided_at IS NULL)),
    CHECK ((decided_at IS NULL) = (decided_by IS NULL)),
    UNIQUE (project_id, idempotency_key)
  ) STRICT;
  CREATE INDEX conductor_proposals_project ON conductor_proposals(project_id, id);
  CREATE TRIGGER conductor_proposals_no_content_change BEFORE UPDATE ON conductor_proposals
  WHEN NEW.content IS NOT OLD.content OR NEW.digest IS NOT OLD.digest
    OR NEW.recommendation IS NOT OLD.recommendation
    OR NEW.target_sesh_id IS NOT OLD.target_sesh_id
    OR NEW.target_sesh_version IS NOT OLD.target_sesh_version
    OR NEW.proposed_by IS NOT OLD.proposed_by
  BEGIN SELECT RAISE(ABORT, 'A Conductor proposal is immutable once written'); END;
  CREATE TRIGGER conductor_proposals_decided_once BEFORE UPDATE ON conductor_proposals
  WHEN OLD.state <> 'open'
  BEGIN SELECT RAISE(ABORT, 'A Conductor proposal is decided once'); END;
  CREATE TRIGGER conductor_proposals_no_delete BEFORE DELETE ON conductor_proposals
  BEGIN SELECT RAISE(ABORT, 'Conductor proposals are retained'); END;
  CREATE TABLE conductor_confirmations (
    project_id TEXT NOT NULL REFERENCES projects(id),
    idempotency_key TEXT NOT NULL,
    proposal_id TEXT NOT NULL REFERENCES conductor_proposals(id),
    fingerprint TEXT NOT NULL,
    result TEXT NOT NULL CHECK (json_valid(result) AND json_type(result) = 'object'),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, idempotency_key)
  ) STRICT;
  CREATE TRIGGER conductor_confirmations_no_update BEFORE UPDATE ON conductor_confirmations
  BEGIN SELECT RAISE(ABORT, 'Confirmation receipts are immutable'); END;
  CREATE TRIGGER conductor_confirmations_no_delete BEFORE DELETE ON conductor_confirmations
  BEGIN SELECT RAISE(ABORT, 'Confirmation receipts are retained'); END;`,
  // B5-11: a context pack's subject generalizes from a task to any consumer.
  // Additive, with defaults that describe what every existing row already is,
  // so packs assembled before this migration keep verifying against their own
  // digests rather than being rewritten.
  `ALTER TABLE context_packs ADD COLUMN consumer_kind TEXT NOT NULL DEFAULT 'task'
    CHECK (consumer_kind IN ('task', 'conductor', 'assignment', 'verifier', 'reviewer', 'client'));
  ALTER TABLE context_packs ADD COLUMN consumer_role TEXT NOT NULL DEFAULT 'task';
  CREATE INDEX context_packs_consumer ON context_packs(consumer_kind, task_id, assembled_at);`,
  // B5-13: the Conductor's situational snapshot. A generated, versioned,
  // read-only projection, immutable by trigger, on the same discipline as a
  // context pack (ADR-014): it records references and counts, never bodies,
  // and every source that contributed nothing is recorded as an omission.
  `CREATE TABLE conductor_contexts (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    at TEXT NOT NULL,
    assembled_by TEXT NOT NULL,
    knowledge_pack_id TEXT,
    knowledge_pack_digest TEXT
      CHECK (knowledge_pack_digest IS NULL OR
        (length(knowledge_pack_digest) = 64 AND knowledge_pack_digest NOT GLOB '*[^0-9a-f]*')),
    knowledge_item_count INTEGER NOT NULL CHECK (knowledge_item_count >= 0),
    knowledge_omission_count INTEGER NOT NULL CHECK (knowledge_omission_count >= 0),
    session_count INTEGER NOT NULL CHECK (session_count >= 0),
    spec_count INTEGER NOT NULL CHECK (spec_count >= 0),
    omission_count INTEGER NOT NULL CHECK (omission_count >= 0),
    digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
    CHECK ((knowledge_pack_id IS NULL) = (knowledge_pack_digest IS NULL))
  ) STRICT;
  CREATE INDEX conductor_contexts_project ON conductor_contexts(project_id, at, id);
  CREATE TABLE conductor_context_sessions (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    sesh_id TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'canceled')),
    sesh_version INTEGER NOT NULL CHECK (sesh_version >= 1),
    changed_at TEXT NOT NULL,
    goal_count INTEGER NOT NULL CHECK (goal_count >= 0),
    goal_id TEXT,
    goal_revision INTEGER CHECK (goal_revision IS NULL OR goal_revision >= 1),
    intent TEXT,
    PRIMARY KEY (context_id, ordinal),
    CHECK ((goal_id IS NULL) = (goal_revision IS NULL))
  ) STRICT;
  CREATE TABLE conductor_context_specs (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    spec_id TEXT NOT NULL,
    title TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 0),
    requirement_count INTEGER NOT NULL CHECK (requirement_count >= 0),
    digest TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  CREATE TABLE conductor_context_omissions (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    source TEXT NOT NULL CHECK (source IN
      ('sessions', 'specs', 'knowledge', 'verification', 'blockers')),
    reason TEXT NOT NULL CHECK (reason IN
      ('source_empty', 'limit_reached', 'source_unsupported', 'unauthorized')),
    detail TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  CREATE TRIGGER conductor_contexts_no_update BEFORE UPDATE ON conductor_contexts
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_contexts_no_delete BEFORE DELETE ON conductor_contexts
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_sessions_no_update BEFORE UPDATE ON conductor_context_sessions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_sessions_no_delete BEFORE DELETE ON conductor_context_sessions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_specs_no_update BEFORE UPDATE ON conductor_context_specs
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_specs_no_delete BEFORE DELETE ON conductor_context_specs
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_omissions_no_update BEFORE UPDATE ON conductor_context_omissions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_omissions_no_delete BEFORE DELETE ON conductor_context_omissions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;`,
  // B5-22 — task briefs: the staffing record a dispatched assignment is later
  // created FROM. Deliberately not the `assignments` table: an assignment
  // carries a lease, a fencing token and a process identity, which are what
  // authorize execution. Writing a brief into that table would mean inventing
  // a lease for work nobody is doing, and a fake lease is worse than a second
  // table. A brief is staffing; an assignment is execution.
  `CREATE TABLE task_briefs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    brief_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    role TEXT NOT NULL,
    template TEXT,
    risk TEXT NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
    -- The pack is referenced, never copied: B5-18's guarantee is that a brief
    -- holds an id and a digest and no knowledge text of its own.
    context_id TEXT NOT NULL,
    context_digest TEXT NOT NULL,
    required_check_ids TEXT NOT NULL,
    depends_on TEXT NOT NULL,
    scope TEXT NOT NULL,
    digest TEXT NOT NULL,
    created_at TEXT NOT NULL,
    assignment_id TEXT,
    PRIMARY KEY (project_id, brief_id)
  ) STRICT;
  CREATE UNIQUE INDEX task_briefs_task
    ON task_briefs(project_id, sesh_id, plan_revision, task_id);
  CREATE INDEX task_briefs_context
    ON task_briefs(project_id, context_id);
  CREATE TRIGGER task_briefs_no_content_change BEFORE UPDATE ON task_briefs
  WHEN NEW.project_id IS NOT OLD.project_id
    OR NEW.brief_id IS NOT OLD.brief_id
    OR NEW.sesh_id IS NOT OLD.sesh_id
    OR NEW.plan_revision IS NOT OLD.plan_revision
    OR NEW.task_id IS NOT OLD.task_id
    OR NEW.role IS NOT OLD.role
    OR NEW.template IS NOT OLD.template
    OR NEW.risk IS NOT OLD.risk
    OR NEW.context_id IS NOT OLD.context_id
    OR NEW.context_digest IS NOT OLD.context_digest
    OR NEW.required_check_ids IS NOT OLD.required_check_ids
    OR NEW.depends_on IS NOT OLD.depends_on
    OR NEW.scope IS NOT OLD.scope
    OR NEW.digest IS NOT OLD.digest
    OR NEW.created_at IS NOT OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'A task brief is immutable once staffed'); END;
  CREATE TRIGGER task_briefs_claimed_once BEFORE UPDATE ON task_briefs
  WHEN OLD.assignment_id IS NOT NULL AND NEW.assignment_id IS NOT OLD.assignment_id
  BEGIN SELECT RAISE(ABORT, 'A brief is claimed by one assignment only'); END;
  CREATE TRIGGER task_briefs_no_delete BEFORE DELETE ON task_briefs
  BEGIN SELECT RAISE(ABORT, 'Staffing history is retained'); END;`,
  // B5-02 — bounded ask/handoff between staffed roles. A handoff is a
  // question one brief puts to one role, with a deadline, a context pack by
  // reference, and exactly one reply. Three columns exist to make an infinite
  // exchange impossible rather than unlikely: `chain_id` groups an exchange,
  // `depth` bounds how far it may go, and the unique index on
  // (chain_id, to_role, kind) refuses the repeat that a loop is made of.
  `CREATE TABLE task_handoffs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    handoff_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    chain_id TEXT NOT NULL,
    depth INTEGER NOT NULL CHECK (depth >= 0),
    parent_handoff_id TEXT,
    from_brief_id TEXT NOT NULL,
    from_role TEXT NOT NULL,
    to_role TEXT NOT NULL,
    kind TEXT NOT NULL,
    question TEXT NOT NULL,
    -- Context by reference, never text: the single door B5-12 holds stays the
    -- only door, so forgetting a memory leaves no readable copy in a handoff.
    context_id TEXT NOT NULL,
    context_digest TEXT NOT NULL,
    correlation_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('open', 'answered', 'expired', 'canceled')),
    asked_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    answered_at TEXT,
    answered_by TEXT,
    answer TEXT,
    PRIMARY KEY (project_id, handoff_id),
    CHECK ((answered_at IS NULL) = (answer IS NULL)),
    CHECK ((answered_at IS NULL) = (answered_by IS NULL))
  ) STRICT;
  CREATE UNIQUE INDEX task_handoffs_idempotency
    ON task_handoffs(project_id, idempotency_key);
  -- The loop bound, enforced by the schema and not only by the service: one
  -- question of one kind to one role per exchange. A second identical ask is
  -- the step an infinite exchange needs, and it cannot be written.
  CREATE UNIQUE INDEX task_handoffs_no_repeat
    ON task_handoffs(project_id, chain_id, to_role, kind);
  CREATE INDEX task_handoffs_inbox
    ON task_handoffs(project_id, to_role, state);
  CREATE INDEX task_handoffs_asker
    ON task_handoffs(project_id, from_brief_id);
  CREATE TRIGGER task_handoffs_no_question_change BEFORE UPDATE ON task_handoffs
  WHEN NEW.project_id IS NOT OLD.project_id
    OR NEW.handoff_id IS NOT OLD.handoff_id
    OR NEW.sesh_id IS NOT OLD.sesh_id
    OR NEW.chain_id IS NOT OLD.chain_id
    OR NEW.depth IS NOT OLD.depth
    OR NEW.parent_handoff_id IS NOT OLD.parent_handoff_id
    OR NEW.from_brief_id IS NOT OLD.from_brief_id
    OR NEW.from_role IS NOT OLD.from_role
    OR NEW.to_role IS NOT OLD.to_role
    OR NEW.kind IS NOT OLD.kind
    OR NEW.question IS NOT OLD.question
    OR NEW.context_id IS NOT OLD.context_id
    OR NEW.context_digest IS NOT OLD.context_digest
    OR NEW.correlation_id IS NOT OLD.correlation_id
    OR NEW.idempotency_key IS NOT OLD.idempotency_key
    OR NEW.request_fingerprint IS NOT OLD.request_fingerprint
    OR NEW.asked_at IS NOT OLD.asked_at
    OR NEW.expires_at IS NOT OLD.expires_at
  BEGIN SELECT RAISE(ABORT, 'A handoff question is immutable once asked'); END;
  -- One reply, ever. A second answer to a settled handoff is the duplicate
  -- dispatch this row exists to prevent.
  CREATE TRIGGER task_handoffs_answered_once BEFORE UPDATE ON task_handoffs
  WHEN OLD.state IS NOT 'open'
  BEGIN SELECT RAISE(ABORT, 'A handoff is answered or settled only once'); END;
  CREATE TRIGGER task_handoffs_no_delete BEFORE DELETE ON task_handoffs
  BEGIN SELECT RAISE(ABORT, 'Handoff history is retained'); END;`,
  // B5-03 — serial integration order over parallel work. Two tables: the
  // Session's integration head, and the queue of finished work waiting to land
  // on it. The head is a single row per Session precisely so that "what the
  // next merge lands on" is one fact rather than something each worker decides.
  `CREATE TABLE sesh_integration (
    project_id TEXT NOT NULL REFERENCES projects(id),
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    -- The tree every queued candidate will be rechecked against.
    head_digest TEXT NOT NULL,
    -- How many merges have landed. Monotonic; it is the serial order itself.
    merged_count INTEGER NOT NULL CHECK (merged_count >= 0),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, sesh_id)
  ) STRICT;
  CREATE TABLE merge_queue (
    project_id TEXT NOT NULL REFERENCES projects(id),
    merge_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    brief_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    -- The tree the worker proved its own work on, and the head it started from.
    candidate_digest TEXT NOT NULL,
    base_digest TEXT NOT NULL,
    scope TEXT NOT NULL,
    depends_on TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN
      ('queued', 'merging', 'merged', 'rejected')),
    -- Assigned when the merge lands. NULL until then, so an ordinal is never
    -- a prediction: it is a record of the order that actually happened.
    merge_ordinal INTEGER,
    -- The tree that resulted, and the recheck that ran ON THAT TREE. A receipt
    -- taken on the worker's own tree is not evidence about this one.
    integration_digest TEXT,
    recheck_candidate_digest TEXT,
    recheck_receipt_id TEXT,
    rejected_reason TEXT,
    queued_at TEXT NOT NULL,
    settled_at TEXT,
    PRIMARY KEY (project_id, merge_id),
    CHECK ((merge_ordinal IS NULL) = (integration_digest IS NULL)),
    CHECK ((recheck_receipt_id IS NULL) = (recheck_candidate_digest IS NULL))
  ) STRICT;
  -- One queue entry per task per plan revision: finishing a task twice is not
  -- two things to merge.
  CREATE UNIQUE INDEX merge_queue_task
    ON merge_queue(project_id, sesh_id, plan_revision, task_id);
  -- Serial, enforced by the schema: at most one entry of a Session may be
  -- mid-merge. This is the index that makes "one integrator at a time" a
  -- property rather than a convention.
  CREATE UNIQUE INDEX merge_queue_one_merging
    ON merge_queue(project_id, sesh_id) WHERE state = 'merging';
  CREATE UNIQUE INDEX merge_queue_ordinal
    ON merge_queue(project_id, sesh_id, merge_ordinal)
    WHERE merge_ordinal IS NOT NULL;
  CREATE INDEX merge_queue_state ON merge_queue(project_id, sesh_id, state);
  CREATE TRIGGER merge_queue_no_candidate_change BEFORE UPDATE ON merge_queue
  WHEN NEW.project_id IS NOT OLD.project_id
    OR NEW.merge_id IS NOT OLD.merge_id
    OR NEW.sesh_id IS NOT OLD.sesh_id
    OR NEW.plan_revision IS NOT OLD.plan_revision
    OR NEW.brief_id IS NOT OLD.brief_id
    OR NEW.task_id IS NOT OLD.task_id
    OR NEW.candidate_digest IS NOT OLD.candidate_digest
    OR NEW.base_digest IS NOT OLD.base_digest
    OR NEW.scope IS NOT OLD.scope
    OR NEW.depends_on IS NOT OLD.depends_on
    OR NEW.queued_at IS NOT OLD.queued_at
  BEGIN SELECT RAISE(ABORT, 'A queued candidate is immutable once queued'); END;
  -- A landed merge is history. Rewriting its ordinal, its resulting tree or
  -- the receipt that proved it would make the integration record unauditable.
  CREATE TRIGGER merge_queue_settled_once BEFORE UPDATE ON merge_queue
  WHEN OLD.state IN ('merged', 'rejected')
  BEGIN SELECT RAISE(ABORT, 'A settled merge is not revised'); END;
  CREATE TRIGGER merge_queue_no_delete BEFORE DELETE ON merge_queue
  BEGIN SELECT RAISE(ABORT, 'Integration history is retained'); END;`,
  // B5-04 — what a goal revision invalidates. The revision itself is an
  // ordinary goal revision in `goal_revisions`; this records the CONSEQUENCE,
  // once, at the moment it was assessed: which tasks went stale, which were in
  // flight, which had already landed, and which approvals stopped applying.
  //
  // It is a record rather than a derived view because the assessment has to
  // survive the plan being replanned on top of it. Recomputing "what did
  // revision 2 invalidate" from a tree that has since moved to revision 4
  // would answer a different question.
  `CREATE TABLE goal_invalidations (
    project_id TEXT NOT NULL REFERENCES projects(id),
    invalidation_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    goal_id TEXT NOT NULL,
    from_revision INTEGER NOT NULL CHECK (from_revision >= 1),
    to_revision INTEGER NOT NULL CHECK (to_revision >= 2),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    -- Task ids, as assessed. Stored as JSON arrays because they are a frozen
    -- finding about one moment, never a working set something else updates.
    stale_tasks TEXT NOT NULL,
    affected_tasks TEXT NOT NULL,
    in_flight_tasks TEXT NOT NULL,
    merged_tasks TEXT NOT NULL,
    voided_approvals TEXT NOT NULL,
    needs_replan INTEGER NOT NULL CHECK (needs_replan IN (0, 1)),
    digest TEXT NOT NULL,
    assessed_at TEXT NOT NULL,
    PRIMARY KEY (project_id, invalidation_id),
    CHECK (to_revision > from_revision)
  ) STRICT;
  -- One assessment per revision step of a goal. Assessing the same step twice
  -- would mean two answers to one question.
  CREATE UNIQUE INDEX goal_invalidations_step
    ON goal_invalidations(project_id, sesh_id, goal_id, to_revision);
  CREATE INDEX goal_invalidations_sesh
    ON goal_invalidations(project_id, sesh_id);
  CREATE TRIGGER goal_invalidations_no_update BEFORE UPDATE ON goal_invalidations
  BEGIN SELECT RAISE(ABORT, 'An invalidation assessment is immutable'); END;
  CREATE TRIGGER goal_invalidations_no_delete BEFORE DELETE ON goal_invalidations
  BEGIN SELECT RAISE(ABORT, 'Invalidation history is retained'); END;`,
  // B5-09 — observed provider usage. One row per accepted observation of one
  // native turn, with counts exactly as the provider reported them.
  //
  // Three things this schema insists on:
  //  - **Unknown is a value.** Every count is nullable and NULL means the
  //    provider did not report it. There is no default of zero anywhere,
  //    because a zero that means "we do not know" is a lie that then gets
  //    summed.
  //  - **One row per distinct report.** The unique index over the turn and the
  //    report digest makes a repeated identical observation unwritable, which
  //    is what polling produces and what must not be counted twice.
  //  - **A correction supersedes; it does not overwrite.** A later, different
  //    report for the same turn is a new row pointing at the one it replaces.
  //    The superseded row stays, so the record shows what was believed and
  //    when it changed.
  `CREATE TABLE provider_usage_events (
    project_id TEXT NOT NULL REFERENCES projects(id),
    usage_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    task_id TEXT,
    attempt INTEGER NOT NULL CHECK (attempt >= 1),
    -- Provider identity, as observed. Never inferred, never defaulted.
    provider TEXT NOT NULL,
    native_thread_id TEXT,
    native_turn_id TEXT NOT NULL,
    -- NULL means the provider did not say. 'unknown' is never substituted as
    -- a model or effort name, so a reader can tell silence from a value.
    model TEXT,
    effort TEXT,
    input_tokens INTEGER CHECK (input_tokens >= 0),
    cached_input_tokens INTEGER CHECK (cached_input_tokens >= 0),
    output_tokens INTEGER CHECK (output_tokens >= 0),
    reasoning_output_tokens INTEGER CHECK (reasoning_output_tokens >= 0),
    -- Wall clock the provider itself reported for the turn, when it did.
    started_at TEXT,
    ended_at TEXT,
    observed_at TEXT NOT NULL,
    -- Digest over the reported content, which is what makes a repeat a repeat.
    report_digest TEXT NOT NULL,
    superseded_by TEXT,
    PRIMARY KEY (project_id, usage_id)
  ) STRICT;
  CREATE UNIQUE INDEX provider_usage_report
    ON provider_usage_events(project_id, run_id, native_turn_id, report_digest);
  CREATE INDEX provider_usage_run
    ON provider_usage_events(project_id, run_id);
  CREATE INDEX provider_usage_turn
    ON provider_usage_events(project_id, run_id, native_turn_id);
  -- An observation is a fact about a moment. Only superseded_by may ever be
  -- set, and only once: that is the correction link, not a revision of what
  -- was observed.
  CREATE TRIGGER provider_usage_no_content_change BEFORE UPDATE ON provider_usage_events
  WHEN NEW.project_id IS NOT OLD.project_id
    OR NEW.usage_id IS NOT OLD.usage_id
    OR NEW.run_id IS NOT OLD.run_id
    OR NEW.task_id IS NOT OLD.task_id
    OR NEW.attempt IS NOT OLD.attempt
    OR NEW.provider IS NOT OLD.provider
    OR NEW.native_thread_id IS NOT OLD.native_thread_id
    OR NEW.native_turn_id IS NOT OLD.native_turn_id
    OR NEW.model IS NOT OLD.model
    OR NEW.effort IS NOT OLD.effort
    OR NEW.input_tokens IS NOT OLD.input_tokens
    OR NEW.cached_input_tokens IS NOT OLD.cached_input_tokens
    OR NEW.output_tokens IS NOT OLD.output_tokens
    OR NEW.reasoning_output_tokens IS NOT OLD.reasoning_output_tokens
    OR NEW.started_at IS NOT OLD.started_at
    OR NEW.ended_at IS NOT OLD.ended_at
    OR NEW.observed_at IS NOT OLD.observed_at
    OR NEW.report_digest IS NOT OLD.report_digest
  BEGIN SELECT RAISE(ABORT, 'An observed usage event is immutable'); END;
  CREATE TRIGGER provider_usage_superseded_once BEFORE UPDATE ON provider_usage_events
  WHEN OLD.superseded_by IS NOT NULL AND NEW.superseded_by IS NOT OLD.superseded_by
  BEGIN SELECT RAISE(ABORT, 'A usage event is superseded once'); END;
  CREATE TRIGGER provider_usage_no_delete BEFORE DELETE ON provider_usage_events
  BEGIN SELECT RAISE(ABORT, 'Usage history is retained'); END;`,
  // Native dispatch (B4-01/B2-08). One immutable launch binding per run key,
  // written before any external effect, plus the append-only run event log.
  `CREATE TABLE native_runs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    run_key TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    launch_digest TEXT NOT NULL CHECK (length(launch_digest) = 64),
    launch TEXT NOT NULL CHECK (json_valid(launch)),
    lease_id TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, run_key)
  ) STRICT;
  CREATE TRIGGER native_runs_immutable BEFORE UPDATE ON native_runs
  BEGIN SELECT RAISE(ABORT, 'A native launch binding is immutable'); END;
  CREATE TRIGGER native_runs_no_delete BEFORE DELETE ON native_runs
  BEGIN SELECT RAISE(ABORT, 'Native launch history is retained'); END;
  CREATE TABLE native_run_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    run_key TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    observed_at TEXT NOT NULL,
    FOREIGN KEY (project_id, run_key)
      REFERENCES native_runs(project_id, run_key)
  ) STRICT;
  CREATE INDEX native_run_events_run
    ON native_run_events(project_id, run_key, seq);
  CREATE TRIGGER native_run_events_immutable BEFORE UPDATE ON native_run_events
  BEGIN SELECT RAISE(ABORT, 'A run event is immutable'); END;
  CREATE TRIGGER native_run_events_no_delete BEFORE DELETE ON native_run_events
  BEGIN SELECT RAISE(ABORT, 'Run history is retained'); END;`,
  // B5-19: a Conductor advice run happens before any Session exists, so it
  // cannot live in the run tables, which require one.
  `CREATE TABLE advisory_runs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    advice_key TEXT NOT NULL,
    launch_digest TEXT NOT NULL CHECK (length(launch_digest) = 64),
    launch TEXT NOT NULL CHECK (json_valid(launch)),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, advice_key)
  ) STRICT;
  CREATE TRIGGER advisory_runs_immutable BEFORE UPDATE ON advisory_runs
  BEGIN SELECT RAISE(ABORT, 'An advice launch is immutable'); END;
  CREATE TRIGGER advisory_runs_no_delete BEFORE DELETE ON advisory_runs
  BEGIN SELECT RAISE(ABORT, 'Advice history is retained'); END;
  CREATE TABLE advisory_run_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    advice_key TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    observed_at TEXT NOT NULL,
    FOREIGN KEY (project_id, advice_key)
      REFERENCES advisory_runs(project_id, advice_key)
  ) STRICT;
  CREATE INDEX advisory_run_events_run
    ON advisory_run_events(project_id, advice_key, seq);
  CREATE TRIGGER advisory_run_events_immutable
  BEFORE UPDATE ON advisory_run_events
  BEGIN SELECT RAISE(ABORT, 'An advice event is immutable'); END;
  CREATE TRIGGER advisory_run_events_no_delete
  BEFORE DELETE ON advisory_run_events
  BEGIN SELECT RAISE(ABORT, 'Advice history is retained'); END;`,
  // Core workspace: named project agents, Session membership and task
  // assignment, context delivery records, bounded team grants and messages.
  `ALTER TABLE context_packs ADD COLUMN layers TEXT
    CHECK (layers IS NULL OR json_valid(layers));
  CREATE TABLE agents (
    project_id TEXT NOT NULL REFERENCES projects(id),
    agent_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('claude', 'codex')),
    instance_id TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL CHECK (effort IN ('low', 'medium', 'high')),
    permission TEXT NOT NULL CHECK (permission IN ('read', 'write')),
    status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
    actor TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, agent_id, revision)
  ) STRICT;
  CREATE TRIGGER agents_immutable BEFORE UPDATE ON agents
  BEGIN SELECT RAISE(ABORT, 'An agent revision is immutable'); END;
  CREATE TRIGGER agents_no_delete BEFORE DELETE ON agents
  BEGIN SELECT RAISE(ABORT, 'An agent revision history is retained'); END;
  CREATE TABLE client_receipts (
    project_id TEXT NOT NULL REFERENCES projects(id),
    command_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    response TEXT NOT NULL CHECK (json_valid(response)),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, command_key)
  ) STRICT;
  CREATE TRIGGER client_receipts_immutable BEFORE UPDATE ON client_receipts
  BEGIN SELECT RAISE(ABORT, 'A command receipt is immutable'); END;
  CREATE TRIGGER client_receipts_no_delete BEFORE DELETE ON client_receipts
  BEGIN SELECT RAISE(ABORT, 'A command receipt history is retained'); END;
  CREATE TABLE session_members (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    agent_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('added', 'removed')),
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER session_members_immutable BEFORE UPDATE ON session_members
  BEGIN SELECT RAISE(ABORT, 'Membership is immutable'); END;
  CREATE TRIGGER session_members_no_delete BEFORE DELETE ON session_members
  BEGIN SELECT RAISE(ABORT, 'Membership history is retained'); END;
  CREATE TABLE task_agents (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    plan_revision INTEGER NOT NULL CHECK (plan_revision >= 1),
    task_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  ) STRICT;
  CREATE TRIGGER task_agents_immutable BEFORE UPDATE ON task_agents
  BEGIN SELECT RAISE(ABORT, 'A task assignment is immutable'); END;
  CREATE TRIGGER task_agents_no_delete BEFORE DELETE ON task_agents
  BEGIN SELECT RAISE(ABORT, 'A task assignment history is retained'); END;
  CREATE TABLE context_deliveries (
    project_id TEXT NOT NULL REFERENCES projects(id),
    delivery_id TEXT NOT NULL,
    consumer_kind TEXT NOT NULL CHECK (consumer_kind IN ('run', 'advice')),
    consumer_key TEXT NOT NULL,
    sesh_id TEXT,
    agent_id TEXT,
    pack_id TEXT NOT NULL REFERENCES context_packs(id),
    pack_digest TEXT NOT NULL,
    section_digest TEXT NOT NULL,
    payload_digest TEXT NOT NULL,
    items TEXT NOT NULL CHECK (json_valid(items)),
    omissions TEXT NOT NULL CHECK (json_valid(omissions)),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, delivery_id),
    UNIQUE (project_id, consumer_kind, consumer_key)
  ) STRICT;
  CREATE TRIGGER context_deliveries_immutable BEFORE UPDATE ON context_deliveries
  BEGIN SELECT RAISE(ABORT, 'A delivery is immutable'); END;
  CREATE TRIGGER context_deliveries_no_delete BEFORE DELETE ON context_deliveries
  BEGIN SELECT RAISE(ABORT, 'A delivery history is retained'); END;
  CREATE TABLE context_delivery_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    delivery_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('sent', 'uncertain', 'acknowledged')),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    at TEXT NOT NULL,
    FOREIGN KEY (project_id, delivery_id)
      REFERENCES context_deliveries(project_id, delivery_id)
  ) STRICT;
  CREATE TRIGGER context_delivery_events_immutable BEFORE UPDATE ON context_delivery_events
  BEGIN SELECT RAISE(ABORT, 'A delivery event is immutable'); END;
  CREATE TRIGGER context_delivery_events_no_delete BEFORE DELETE ON context_delivery_events
  BEGIN SELECT RAISE(ABORT, 'A delivery event history is retained'); END;
  CREATE TABLE team_grants (
    project_id TEXT NOT NULL REFERENCES projects(id),
    grant_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    digest TEXT NOT NULL CHECK (length(digest) = 64),
    body TEXT NOT NULL CHECK (json_valid(body)),
    approved_by TEXT NOT NULL,
    approved_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (project_id, grant_id)
  ) STRICT;
  CREATE TRIGGER team_grants_immutable BEFORE UPDATE ON team_grants
  BEGIN SELECT RAISE(ABORT, 'A team grant is immutable'); END;
  CREATE TRIGGER team_grants_no_delete BEFORE DELETE ON team_grants
  BEGIN SELECT RAISE(ABORT, 'A team grant history is retained'); END;
  CREATE TABLE team_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    grant_id TEXT,
    task_id TEXT,
    run_key TEXT,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX team_events_sesh ON team_events(project_id, sesh_id, seq);
  CREATE TRIGGER team_events_immutable BEFORE UPDATE ON team_events
  BEGIN SELECT RAISE(ABORT, 'A team event is immutable'); END;
  CREATE TRIGGER team_events_no_delete BEFORE DELETE ON team_events
  BEGIN SELECT RAISE(ABORT, 'A team event history is retained'); END;
  CREATE TABLE team_locks (
    project_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    holder TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (project_id, sesh_id)
  ) STRICT;
  CREATE TABLE team_messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    message_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL REFERENCES seshes(id),
    thread_id TEXT NOT NULL,
    reply_to TEXT,
    depth INTEGER NOT NULL CHECK (depth BETWEEN 0 AND 3),
    kind TEXT NOT NULL CHECK (kind IN ('question', 'answer', 'handoff', 'review', 'note')),
    sender_kind TEXT NOT NULL CHECK (sender_kind IN ('user', 'conductor', 'agent')),
    sender_id TEXT NOT NULL,
    recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('user', 'conductor', 'agent')),
    recipient_id TEXT NOT NULL,
    task_id TEXT,
    source_run_key TEXT,
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 8000),
    dedupe_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    UNIQUE (project_id, message_id),
    UNIQUE (project_id, dedupe_key)
  ) STRICT;
  CREATE INDEX team_messages_sesh ON team_messages(project_id, sesh_id, seq);
  CREATE TRIGGER team_messages_immutable BEFORE UPDATE ON team_messages
  BEGIN SELECT RAISE(ABORT, 'A message is immutable'); END;
  CREATE TRIGGER team_messages_no_delete BEFORE DELETE ON team_messages
  BEGIN SELECT RAISE(ABORT, 'A message history is retained'); END;
  CREATE TABLE team_message_deliveries (
    project_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    run_key TEXT NOT NULL,
    delivered_at TEXT NOT NULL,
    PRIMARY KEY (project_id, message_id, run_key),
    FOREIGN KEY (project_id, message_id)
      REFERENCES team_messages(project_id, message_id)
  ) STRICT;
  CREATE TRIGGER team_message_deliveries_immutable BEFORE UPDATE ON team_message_deliveries
  BEGIN SELECT RAISE(ABORT, 'A message delivery is immutable'); END;
  CREATE TRIGGER team_message_deliveries_no_delete BEFORE DELETE ON team_message_deliveries
  BEGIN SELECT RAISE(ABORT, 'A message delivery history is retained'); END;`,
  // Memory V2. A derived, rebuildable code index: the latest row is current.
  // Reviewed knowledge about the code lives in the memory records, not here.
  `CREATE TABLE atlas_snapshots (
    project_id TEXT NOT NULL REFERENCES projects(id),
    snapshot_id TEXT NOT NULL,
    head TEXT NOT NULL,
    manifest_digest TEXT NOT NULL CHECK (length(manifest_digest) = 64),
    roots TEXT NOT NULL CHECK (json_valid(roots)),
    body TEXT NOT NULL CHECK (json_valid(body)),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, snapshot_id)
  ) STRICT;`,
  // ADR-024. The person's conversation with the Conductor, append only.
  `CREATE TABLE conductor_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    turn_key TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX conductor_log_project ON conductor_log(project_id, seq);
  CREATE UNIQUE INDEX conductor_log_once ON conductor_log(project_id, turn_key, type)
    WHERE type IN ('turn.started', 'turn.read', 'turn.reply', 'turn.failed');
  CREATE UNIQUE INDEX conductor_log_ticket
    ON conductor_log(project_id, turn_key, json_extract(payload, '$.index'))
    WHERE type = 'ticket.created';
  CREATE TRIGGER conductor_log_immutable BEFORE UPDATE ON conductor_log
  BEGIN SELECT RAISE(ABORT, 'A conversation is immutable'); END;
  CREATE TRIGGER conductor_log_no_delete BEFORE DELETE ON conductor_log
  BEGIN SELECT RAISE(ABORT, 'A conversation history is retained'); END;`,
  // CON-12 — the Conductor's snapshot stops being blind. B5-13 recorded
  // `verification` and `blockers` as source_unsupported on every snapshot, so
  // a Conductor could not see a failed check or a pending approval, and there
  // was no projection at all of who is holding which files right now.
  //
  // `conductor_context_omissions` is rebuilt rather than altered: its `source`
  // is a CHECK constraint, which SQLite cannot widen in place, and `work` is a
  // new source. Rows are copied verbatim, so a snapshot taken before this
  // migration still recomputes to the digest it was stored with.
  `ALTER TABLE conductor_contexts ADD COLUMN check_count INTEGER NOT NULL DEFAULT 0
    CHECK (check_count >= 0);
  ALTER TABLE conductor_contexts ADD COLUMN work_count INTEGER NOT NULL DEFAULT 0
    CHECK (work_count >= 0);
  ALTER TABLE conductor_contexts ADD COLUMN blocker_count INTEGER NOT NULL DEFAULT 0
    CHECK (blocker_count >= 0);
  CREATE TABLE conductor_context_checks (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    event_key TEXT NOT NULL,
    status TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    digest TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  CREATE TABLE conductor_context_work (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    lease_id TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    owner TEXT NOT NULL,
    write_paths TEXT NOT NULL
      CHECK (json_valid(write_paths) AND json_type(write_paths) = 'array'),
    read_paths TEXT NOT NULL
      CHECK (json_valid(read_paths) AND json_type(read_paths) = 'array'),
    branch TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  CREATE TABLE conductor_context_blockers (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    kind TEXT NOT NULL CHECK (kind IN ('approval', 'run')),
    reference TEXT NOT NULL,
    sesh_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    since TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  DROP TRIGGER conductor_context_omissions_no_update;
  DROP TRIGGER conductor_context_omissions_no_delete;
  ALTER TABLE conductor_context_omissions RENAME TO conductor_context_omissions_v1;
  CREATE TABLE conductor_context_omissions (
    context_id TEXT NOT NULL REFERENCES conductor_contexts(id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    source TEXT NOT NULL CHECK (source IN
      ('sessions', 'specs', 'knowledge', 'verification', 'blockers', 'work')),
    reason TEXT NOT NULL CHECK (reason IN
      ('source_empty', 'limit_reached', 'source_unsupported', 'unauthorized')),
    detail TEXT NOT NULL,
    PRIMARY KEY (context_id, ordinal)
  ) STRICT;
  INSERT INTO conductor_context_omissions (context_id, ordinal, source, reason, detail)
    SELECT context_id, ordinal, source, reason, detail
    FROM conductor_context_omissions_v1;
  DROP TABLE conductor_context_omissions_v1;
  CREATE TRIGGER conductor_context_omissions_no_update BEFORE UPDATE ON conductor_context_omissions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_omissions_no_delete BEFORE DELETE ON conductor_context_omissions
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_checks_no_update BEFORE UPDATE ON conductor_context_checks
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_checks_no_delete BEFORE DELETE ON conductor_context_checks
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_work_no_update BEFORE UPDATE ON conductor_context_work
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_work_no_delete BEFORE DELETE ON conductor_context_work
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_blockers_no_update BEFORE UPDATE ON conductor_context_blockers
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;
  CREATE TRIGGER conductor_context_blockers_no_delete BEFORE DELETE ON conductor_context_blockers
  BEGIN SELECT RAISE(ABORT, 'Conductor contexts are immutable'); END;`,
  // CON-10 — one run, one approval. Everything a goal becomes used to be
  // reachable only as scattered records: a chat turn that sized it, a Session
  // per ticket, a grant per team. Nothing said those belonged to one piece of
  // work, so nothing could present them as one thing to approve, and the
  // person approved each stage as it appeared.
  //
  // Two tables, on purpose. `conductor_runs` is the current stage and is
  // mutable, because a run progresses and the driver must be able to read
  // where it is in one row. `conductor_run_events` is the history beside it
  // and is immutable, so how a run reached its stage is never rewritten —
  // including every refusal, which is the part a retry would otherwise erase.
  // The derived tickets live in an event payload rather than a third table:
  // there are at most a size's worth of them, they are projected the way
  // `situation.ts` projects its sources, and a ticket set that changed would
  // invalidate the approval digest anyway.
  `CREATE TABLE conductor_runs (
    project_id TEXT NOT NULL REFERENCES projects(id),
    run_key TEXT NOT NULL,
    ask TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN
      ('sizing', 'specifying', 'deriving', 'staffing',
       'awaiting_approval', 'running', 'complete', 'stopped', 'failed')),
    envelope TEXT CHECK (envelope IS NULL OR json_valid(envelope)),
    prd_path TEXT,
    prd_sesh_id TEXT,
    digest TEXT CHECK (digest IS NULL OR length(digest) = 64),
    approved_at TEXT,
    approved_by TEXT,
    reason TEXT,
    started_at TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    PRIMARY KEY (project_id, run_key)
  ) STRICT;
  CREATE INDEX conductor_runs_stage ON conductor_runs(stage, changed_at);
  CREATE TRIGGER conductor_runs_no_delete BEFORE DELETE ON conductor_runs
  BEGIN SELECT RAISE(ABORT, 'A run history is retained'); END;
  CREATE TABLE conductor_run_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id),
    run_key TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX conductor_run_events_run
    ON conductor_run_events(project_id, run_key, seq);
  CREATE TRIGGER conductor_run_events_immutable
  BEFORE UPDATE ON conductor_run_events
  BEGIN SELECT RAISE(ABORT, 'A run event is immutable'); END;
  CREATE TRIGGER conductor_run_events_no_delete
  BEFORE DELETE ON conductor_run_events
  BEGIN SELECT RAISE(ABORT, 'A run event history is retained'); END;`,

  // 41 — CON-14: knowledge brought over from another project says so.
  //
  // `conductor.pull` copies an entry another project approved into this one as
  // a candidate, and its provenance must name where it came from. None of the
  // eight existing source kinds says "another project's memory": calling it a
  // document or an event would file real provenance under the wrong heading,
  // and the provenance table is the one place that must not be approximate.
  //
  // SQLite cannot alter a CHECK, so the table is rebuilt. The copy is a plain
  // INSERT .. SELECT of every existing row, whose kinds all satisfy the wider
  // constraint, so nothing can be lost by it.
  `CREATE TABLE memory_sources_new (
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    kind TEXT NOT NULL CHECK (kind IN (
      'artifact','bug','task','check_receipt','approval','event','document',
      'user_statement','memory')),
    reference TEXT NOT NULL,
    source_revision INTEGER CHECK (source_revision IS NULL OR source_revision >= 1),
    digest TEXT CHECK (digest IS NULL OR (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')),
    PRIMARY KEY (memory_id, revision, ordinal),
    FOREIGN KEY (memory_id, revision) REFERENCES memory_revisions(memory_id, revision)
  ) STRICT;
  INSERT INTO memory_sources_new
    (memory_id, revision, ordinal, kind, reference, source_revision, digest)
  SELECT memory_id, revision, ordinal, kind, reference, source_revision, digest
  FROM memory_sources;
  DROP TABLE memory_sources;
  ALTER TABLE memory_sources_new RENAME TO memory_sources;
  -- Dropping the table dropped its triggers with it. Provenance that can be
  -- rewritten or quietly deleted is not provenance, so they are recreated
  -- here, word for word as migration 21 declared them.
  CREATE TRIGGER memory_sources_no_update BEFORE UPDATE ON memory_sources
  BEGIN SELECT RAISE(ABORT, 'Memory provenance is immutable'); END;
  CREATE TRIGGER memory_sources_no_delete BEFORE DELETE ON memory_sources
  WHEN NOT EXISTS (SELECT 1 FROM memory_tombstones WHERE memory_id = OLD.memory_id)
  BEGIN SELECT RAISE(ABORT, 'Memory provenance is removed only by recorded deletion'); END;`,
] as const;

export const schemaVersion = migrations.length;

export function readStoreVersion(db: DatabaseSync): number {
  const id = db.prepare("PRAGMA application_id").get()?.application_id;
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (id === 0 && version === 0) {
    const existing = db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get();
    if (!existing) return 0;
  }
  if (id !== applicationId) throw new Error("Database is not a Flock store");
  if (typeof version !== "number" || version < 1 || version > schemaVersion) {
    throw new Error(`Unsupported Flock schema version: ${version}`);
  }
  return version;
}

export function migrate(db: DatabaseSync): void {
  immediateTransaction(db, () => {
    const version = readStoreVersion(db);
    for (const [index, sql] of migrations.entries()) {
      if (index < version) continue;
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${index + 1}`);
    }
    if (version === 0) db.exec(`PRAGMA application_id = ${applicationId}`);
  });
}
