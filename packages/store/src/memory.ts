import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  MemoryError,
  memoryEventType,
  memoryRevisionPreimage,
  sameScope,
} from "@flock/domain";
import type {
  MemoryEntry,
  MemoryDecision,
  MemoryEvent,
  MemoryKind,
  MemoryRecord,
  MemoryRepository,
  MemoryRevision,
  MemoryScope,
  MemorySource,
  MemorySourceKind,
  MemoryState,
  MemoryStatus,
  MemoryTombstone,
  MemoryTransition,
  MemoryConfidence,
} from "@flock/domain";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { artifactFiles } from "./artifact-files.ts";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

function text(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid stored memory ${field}`);
  }
  return value;
}

function digest64(value: SQLOutputValue, field: string): string {
  const digest = text(value, field);
  if (!/^[0-9a-f]{64}$/.test(digest)) {
    throw new Error(`Invalid stored memory ${field}`);
  }
  return digest;
}

function optionalText(value: SQLOutputValue, field: string): string | null {
  if (value === null) return null;
  return text(value, field);
}

function count(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Invalid stored memory ${field}`);
  }
  return value;
}

function optionalCount(value: SQLOutputValue, field: string): number | null {
  if (value === null) return null;
  return count(value, field);
}

function jsonArray(value: SQLOutputValue, field: string): readonly string[] {
  const parsed: unknown = JSON.parse(text(value, field));
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string"))
    throw new Error(`Invalid stored memory ${field}`);
  return Object.freeze(parsed as string[]);
}

function jsonObject(
  value: SQLOutputValue,
  field: string,
): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text(value, field));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`Invalid stored memory ${field}`);
  return parsed as Record<string, unknown>;
}

const memoryEventTypes: readonly MemoryEvent["type"][] = [
  "memory.proposed",
  "memory.revised",
  "memory.approved",
  "memory.rejected",
  "memory.superseded",
  "memory.revoked",
  "memory.expired",
  "memory.forgotten",
];

function schemaVersionOf(value: SQLOutputValue): 1 {
  // Read the column rather than assume it, the way the Sesh event mapper does.
  if (count(value, "schema_version") !== 1) {
    throw new Error("Unsupported memory event schema version");
  }
  return 1;
}

function eventOf(row: Row): MemoryEvent {
  const type = text(row.type, "type");
  if (!memoryEventTypes.includes(type as MemoryEvent["type"])) {
    throw new Error("Invalid stored memory event type");
  }
  const sequence = row.transition_sequence;
  return Object.freeze({
    sequence: count(row.seq, "seq"),
    id: text(row.id, "id"),
    schemaVersion: schemaVersionOf(row.schema_version),
    type: type as MemoryEvent["type"],
    scope: scopeOf(row),
    memoryId: text(row.memory_id, "memory_id"),
    revision: count(row.revision, "revision"),
    status: text(row.status, "status") as MemoryStatus,
    transitionSequence: sequence === null ? null : count(sequence, "sequence"),
    actor: text(row.actor, "actor"),
    reason: row.reason === null ? null : text(row.reason, "reason"),
    createdAt: text(row.created_at, "created_at"),
  });
}

function scopeOf(row: Row): MemoryScope {
  const kind = text(row.scope_kind, "scope");
  switch (kind) {
    case "global":
      return { kind: "global" };
    case "project":
      return { kind: "project", projectId: text(row.project_id, "project") };
    case "sesh":
      return {
        kind: "sesh",
        projectId: text(row.project_id, "project"),
        seshId: text(row.sesh_id, "sesh"),
      };
    case "agent":
      return {
        kind: "agent",
        projectId: text(row.project_id, "project"),
        role: text(row.role, "role"),
      };
    default:
      throw new Error("Invalid stored memory scope");
  }
}

function entryOf(row: Row): MemoryEntry {
  return {
    memoryId: text(row.id, "id"),
    scope: scopeOf(row),
    kind: text(row.kind, "kind") as MemoryKind,
    createdAt: text(row.created_at, "created_at"),
  };
}

function revisionOf(row: Row): MemoryRevision {
  return {
    memoryId: text(row.memory_id, "memory_id"),
    revision: count(row.revision, "revision"),
    title: text(row.title, "title"),
    summary: text(row.summary, "summary"),
    bodyDigest: digest64(row.body_digest, "body_digest"),
    details: jsonObject(row.details, "details"),
    subject: text(row.subject, "subject"),
    author: text(row.author, "author"),
    proposedBy: text(row.proposed_by, "proposed_by"),
    createdAt: text(row.created_at, "created_at"),
    effectiveFrom: text(row.effective_from, "effective_from"),
    expiresAt: optionalText(row.expires_at, "expires_at"),
    applicability: jsonArray(row.applicability, "applicability"),
    tags: jsonArray(row.tags, "tags"),
    confidence: text(row.confidence, "confidence") as MemoryConfidence,
    digest: text(row.digest, "digest"),
  };
}

function stateOf(row: Row): MemoryState {
  return {
    memoryId: text(row.memory_id, "memory_id"),
    revision: count(row.revision, "revision"),
    status: text(row.status, "status") as MemoryStatus,
    actor: text(row.actor, "actor"),
    reason: optionalText(row.reason, "reason"),
    supersededBy: optionalText(row.superseded_by, "superseded_by"),
    changedAt: text(row.changed_at, "changed_at"),
  };
}

function sourceOf(row: Row): MemorySource {
  return {
    kind: text(row.kind, "source kind") as MemorySourceKind,
    reference: text(row.reference, "source reference"),
    revision: optionalCount(row.source_revision, "source revision"),
    digest: optionalText(row.digest, "source digest"),
  };
}

/**
 * Memory bodies live in their own private content-addressed directory, separate
 * from Sesh artifact objects, so that a recorded deletion can remove a body
 * without touching a blob an artifact revision still references.
 */
function bodyStore(objectRoot: string) {
  if (!isAbsolute(objectRoot) || resolve(objectRoot) !== objectRoot) {
    throw new MemoryError(
      "invalid_input",
      "Use an absolute canonical memory object directory",
    );
  }
  const files = artifactFiles(objectRoot);
  return {
    publish(body: string): string {
      return files.publish(Buffer.from(body, "utf8"));
    },
    read(digest: string): string {
      return files.read(digest).toString("utf8");
    },
    discard(digest: string): void {
      // BUG-034: never let an unvalidated value reach unlink(). artifactFiles
      // validates before reading; this is the matching guard for removal, so a
      // tampered body_digest cannot escape the object root.
      if (!/^[0-9a-f]{64}$/.test(digest)) {
        throw new MemoryError(
          "invalid_input",
          "Refusing to remove a memory body that is not named by a digest",
        );
      }
      const target = join(objectRoot, digest);
      if (lstatSync(target, { throwIfNoEntry: false })) unlinkSync(target);
    },
  };
}

export function sqliteMemory(
  db: DatabaseSync,
  objectRoot: string,
): MemoryRepository {
  const bodies = bodyStore(objectRoot);
  const findProject = db.prepare("SELECT 1 FROM projects WHERE id = ?");
  const findSesh = db.prepare(
    "SELECT 1 FROM seshes WHERE project_id = ? AND id = ?",
  );
  const findEntry = db.prepare("SELECT * FROM memories WHERE id = ?");
  const insertEntry = db.prepare(
    "INSERT INTO memories (id, scope_kind, project_id, sesh_id, role, kind, created_at) VALUES (?,?,?,?,?,?,?)",
  );
  const insertRevision = db.prepare(`
    INSERT INTO memory_revisions (
      memory_id, revision, title, summary, body_digest, details, subject, author,
      proposed_by, created_at, effective_from, expires_at, applicability, tags,
      confidence, digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertSource = db.prepare(
    "INSERT INTO memory_sources (memory_id, revision, ordinal, kind, reference, source_revision, digest) VALUES (?,?,?,?,?,?,?)",
  );
  const findLatest = db.prepare(
    "SELECT * FROM memory_revisions WHERE memory_id = ? ORDER BY revision DESC LIMIT 1",
  );
  const findRevision = db.prepare(
    "SELECT * FROM memory_revisions WHERE memory_id = ? AND revision = ?",
  );
  const findSources = db.prepare(
    "SELECT * FROM memory_sources WHERE memory_id = ? AND revision = ? ORDER BY ordinal",
  );
  const findState = db.prepare(
    "SELECT * FROM memory_state WHERE memory_id = ?",
  );
  const upsertState = db.prepare(`
    INSERT INTO memory_state (memory_id, revision, status, actor, reason, superseded_by, changed_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT (memory_id) DO UPDATE SET
      revision = excluded.revision, status = excluded.status, actor = excluded.actor,
      reason = excluded.reason, superseded_by = excluded.superseded_by,
      changed_at = excluded.changed_at
  `);
  const nextSequence = db.prepare(
    "SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM memory_transitions WHERE memory_id = ?",
  );
  const insertTransition = db.prepare(
    "INSERT INTO memory_transitions (memory_id, sequence, revision, status, actor, reason, at) VALUES (?,?,?,?,?,?,?)",
  );
  const findHistory = db.prepare(
    "SELECT * FROM memory_transitions WHERE memory_id = ? ORDER BY sequence",
  );
  const insertEvent = db.prepare(`
    INSERT INTO memory_events (
      id, schema_version, type, scope_kind, project_id, sesh_id, role,
      memory_id, revision, status, transition_sequence, actor, reason, created_at
    ) VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const enqueueEvent = db.prepare(
    "INSERT INTO memory_event_outbox (seq, acknowledged_at) VALUES (?, NULL)",
  );
  const listEvents = db.prepare(`
    SELECT * FROM memory_events
    WHERE scope_kind = ? AND project_id IS ? AND sesh_id IS ? AND role IS ?
      AND seq > ?
    ORDER BY seq
    LIMIT ?
  `);
  // BUG-036: the scope predicate must be inside the query, not applied to the
  // page it returns, or a consumer's events can sit forever behind events it may
  // not read. Driving from the outbox lets memory_event_outbox_pending be used.
  const listPendingEvents = db.prepare(`
    SELECT e.* FROM memory_event_outbox o
    JOIN memory_events e ON e.seq = o.seq
    WHERE o.acknowledged_at IS NULL
      AND e.scope_kind = ? AND e.project_id IS ? AND e.sesh_id IS ? AND e.role IS ?
    ORDER BY o.seq
    LIMIT ?
  `);
  const findEventBySequence = db.prepare(
    "SELECT * FROM memory_events WHERE seq = ?",
  );
  const acknowledgeEvent = db.prepare(
    "UPDATE memory_event_outbox SET acknowledged_at = ? WHERE seq = ? AND acknowledged_at IS NULL",
  );
  const insertDecision = db.prepare(
    "INSERT INTO memory_decisions (memory_id, revision, decision, actor, reason, decided_at) VALUES (?,?,?,?,?,?)",
  );
  const findDecision = db.prepare(
    "SELECT * FROM memory_decisions WHERE memory_id = ? AND revision = ?",
  );
  const findTombstone = db.prepare(
    "SELECT * FROM memory_tombstones WHERE memory_id = ?",
  );
  const insertTombstone = db.prepare(
    "INSERT INTO memory_tombstones (memory_id, scope_kind, project_id, sesh_id, role, kind, last_status, revisions_removed, actor, reason, at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  );
  const ownBodies = db.prepare(
    "SELECT DISTINCT body_digest FROM memory_revisions WHERE memory_id = ?",
  );
  // B5-06 search index. Derived from memory_revisions; rebuildable from it.
  const insertSearch = db.prepare(`
    INSERT INTO memory_search (memory_id, revision, title, summary, subject, tags, body)
    VALUES (?,?,?,?,?,?,?)
  `);
  const deleteSearch = db.prepare(
    "DELETE FROM memory_search WHERE memory_id = ?",
  );
  const clearSearch = db.prepare("DELETE FROM memory_search");
  const countSearch = db.prepare(
    "SELECT COUNT(*) AS n FROM memory_search WHERE memory_id = ? AND revision = ?",
  );
  const allRevisions = db.prepare(
    "SELECT memory_id, revision, title, summary, subject, tags, body_digest FROM memory_revisions",
  );
  const sharedBody = db.prepare(
    "SELECT 1 FROM memory_revisions WHERE body_digest = ? AND memory_id <> ? LIMIT 1",
  );
  const deleteSources = db.prepare(
    "DELETE FROM memory_sources WHERE memory_id = ?",
  );
  const deleteDecisions = db.prepare(
    "DELETE FROM memory_decisions WHERE memory_id = ?",
  );
  const deleteState = db.prepare(
    "DELETE FROM memory_state WHERE memory_id = ?",
  );
  const deleteRevisions = db.prepare(
    "DELETE FROM memory_revisions WHERE memory_id = ?",
  );
  const deleteEntry = db.prepare("DELETE FROM memories WHERE id = ?");
  const dependents = db.prepare(
    "SELECT memory_id, revision FROM memory_state WHERE superseded_by = ?",
  );

  // Scope coordinates are compared with IS so that NULL columns match, which
  // keeps one scope's list query from reaching into another scope.
  const scopeFilter = `
    scope_kind = ? AND project_id IS ? AND sesh_id IS ? AND role IS ?
  `;
  const listEntries = db.prepare(`
    SELECT * FROM memories WHERE ${scopeFilter} AND id > ? ORDER BY id LIMIT ?
  `);
  const authorityCase = `CASE m.kind
    WHEN 'user_decision' THEN 7
    WHEN 'rule' THEN 6
    WHEN 'observed_fact' THEN 5
    WHEN 'learning' THEN 4
    WHEN 'skill' THEN 3
    WHEN 'historical_record' THEN 2
    WHEN 'agent_observation' THEN 1
    WHEN 'inference' THEN 0
  END`;
  // BUG-031: rank in SQL so authority ordering is global rather than page-local, and
  // page with a keyset over the whole sort key. Every sort column descends, so the
  // row-value comparison against the cursor's own key is well defined.
  const listEffective = db.prepare(`
    WITH ranked AS (
      SELECT m.id AS id, ${authorityCase} AS authority, r.effective_from AS effective_from
      FROM memories m
      JOIN memory_state s ON s.memory_id = m.id
      JOIN memory_revisions r ON r.memory_id = m.id AND r.revision = s.revision
      WHERE ${scopeFilter}
        AND s.status = 'approved'
        AND r.revision = (SELECT MAX(revision) FROM memory_revisions WHERE memory_id = m.id)
        AND r.effective_from <= ?
        AND (r.expires_at IS NULL OR r.expires_at > ?)
    )
    SELECT id FROM ranked
    WHERE ? = ''
       OR (authority, effective_from, id) <
          (SELECT authority, effective_from, id FROM ranked WHERE id = ?)
    ORDER BY authority DESC, effective_from DESC, id DESC
    LIMIT ?
  `);
  /**
   * CON-14 — the cross-project index.
   *
   * Approved, in-effect, project-scoped memory belonging to every project but
   * one. Two properties are structural rather than promised:
   *
   *  - **No body can come out of it.** `body_digest` is not in the SELECT at
   *    all, and a digest is all the row holds anyway — the text lives in the
   *    content-addressed store behind `readBody`. A caller that wanted a body
   *    would have to fetch it through the ordinary authorized read, which is
   *    what `conductor.pull` does on the person's explicit yes.
   *  - **`memory.effective` is untouched.** This is a separate statement, so
   *    what B5-05 was verified on keeps holding: effective knowledge excludes
   *    other projects by construction, and no new path widens it.
   */
  const indexAcross = db.prepare(`
    SELECT m.id AS id, m.project_id AS project_id, m.kind AS kind,
           r.title AS title, r.summary AS summary, r.confidence AS confidence
    FROM memories m
    JOIN memory_state s ON s.memory_id = m.id
    JOIN memory_revisions r ON r.memory_id = m.id AND r.revision = s.revision
    WHERE m.scope_kind = 'project'
      AND m.project_id IS NOT NULL
      AND m.project_id <> ?
      AND s.status = 'approved'
      AND r.revision = (SELECT MAX(revision) FROM memory_revisions WHERE memory_id = m.id)
      AND r.effective_from <= ?
      AND (r.expires_at IS NULL OR r.expires_at > ?)
      AND m.id > ?
    ORDER BY m.id
    LIMIT ?
  `);
  /**
   * Retrieval over curated memory. The FTS match is joined to the same
   * effective-knowledge predicate as listEffective, so a candidate, rejected,
   * superseded, revoked, expired or out-of-scope memory is excluded by
   * construction rather than by a caller remembering to filter the hits.
   */
  const searchEffective = db.prepare(`
    SELECT f.memory_id AS memory_id,
           bm25(memory_search, 0.0, 10.0, 5.0, 3.0, 2.0, 1.0) AS rank,
           snippet(memory_search, 6, '[', ']', '...', 12) AS excerpt
    FROM memory_search f
    JOIN memories m ON m.id = f.memory_id
    JOIN memory_state s ON s.memory_id = m.id
    JOIN memory_revisions r ON r.memory_id = m.id AND r.revision = s.revision
    WHERE memory_search MATCH ?
      AND f.revision = s.revision
      AND ${scopeFilter}
      AND s.status = 'approved'
      AND r.revision = (SELECT MAX(revision) FROM memory_revisions WHERE memory_id = m.id)
      AND r.effective_from <= ?
      AND (r.expires_at IS NULL OR r.expires_at > ?)
    ORDER BY rank, f.memory_id
    LIMIT ?
  `);

  function coordinates(scope: MemoryScope) {
    return [
      scope.kind,
      scope.kind === "global" ? null : scope.projectId,
      scope.kind === "sesh" ? scope.seshId : null,
      scope.kind === "agent" ? scope.role : null,
    ] as const;
  }

  // BUG-033: a read that touches several tables must see one snapshot. A write
  // already holds a transaction, so this is reentrant rather than nested, which
  // SQLite would refuse.
  function readConsistent<T>(work: () => T): T {
    return db.isTransaction ? work() : immediateTransaction(db, work);
  }

  // BUG-025: the one path that changes state. It always appends a transition, so
  // memory_state and memory_transitions can never disagree about a record.
  function writeState(current: MemoryState): void {
    // The event below shares the caller's transaction only if there is one.
    // Every caller opens one; this turns that convention into a check.
    if (!db.isTransaction) {
      throw new Error("Memory state must be written inside a transaction");
    }
    upsertState.run(
      current.memoryId,
      current.revision,
      current.status,
      current.actor,
      current.reason,
      current.supersededBy,
      current.changedAt,
    );
    const next = count(
      nextSequence.get(current.memoryId)?.next ?? null,
      "sequence",
    );
    insertTransition.run(
      current.memoryId,
      next,
      current.revision,
      current.status,
      current.actor,
      current.reason,
      current.changedAt,
    );
    // The event is written by the same statement sequence as the transition, so
    // it shares the caller's transaction: a refused or rolled-back transition
    // leaves no event, and an event never exists without its transition.
    const row = findEntry.get(current.memoryId);
    if (!row) throw new Error("Memory state written without an entry");
    emit(
      memoryEventType(current.status, current.revision),
      scopeOf(row),
      current.memoryId,
      current.revision,
      current.status,
      next,
      current.actor,
      current.reason,
      current.changedAt,
    );
  }

  /**
   * Appends one event and queues it for delivery. The memory id comes from
   * createId(), never from a caller, so a forgotten id is never reissued and
   * the (memory_id, transition_sequence) uniqueness holds for the store's life.
   */
  function emit(
    type: MemoryEvent["type"],
    scope: MemoryScope,
    memoryId: string,
    revision: number,
    status: MemoryStatus,
    transitionSequence: number | null,
    actor: string,
    reason: string | null,
    createdAt: string,
  ): void {
    const inserted = insertEvent.run(
      randomUUID(),
      type,
      ...coordinates(scope),
      memoryId,
      revision,
      status,
      transitionSequence,
      actor,
      reason,
      createdAt,
    );
    enqueueEvent.run(inserted.lastInsertRowid);
  }

  function entry(memoryId: string): MemoryEntry | undefined {
    const row = findEntry.get(memoryId);
    return row ? entryOf(row) : undefined;
  }

  /**
   * BUG-029: recompute the digest from the row and its provenance, the way
   * sqliteAcceptance does, instead of trusting the stored column. The write
   * triggers only block updates through this connection; an offline edit would
   * otherwise be served as authentic, and `decide()` compares the caller's
   * expected digest against that same column.
   */
  function verified(revision: MemoryRevision): MemoryRevision {
    const provenance = findSources
      .all(revision.memoryId, revision.revision)
      .map((row) => sourceOf(row));
    const expected = createHash("sha256")
      .update(memoryRevisionPreimage(revision, provenance))
      .digest("hex");
    if (expected !== revision.digest) {
      throw new Error("Memory revision digest mismatch");
    }
    return revision;
  }

  function latestRevision(memoryId: string): MemoryRevision | undefined {
    const row = findLatest.get(memoryId);
    return row ? verified(revisionOf(row)) : undefined;
  }

  function state(memoryId: string): MemoryState | undefined {
    const row = findState.get(memoryId);
    return row ? stateOf(row) : undefined;
  }

  function sources(
    memoryId: string,
    revision: number,
  ): readonly MemorySource[] {
    return Object.freeze(
      findSources.all(memoryId, revision).map((row) => sourceOf(row)),
    );
  }

  function decision(
    memoryId: string,
    revision: number,
  ): MemoryDecision | undefined {
    const row = findDecision.get(memoryId, revision);
    if (!row) return undefined;
    return {
      memoryId: text(row.memory_id, "memory_id"),
      revision: count(row.revision, "revision"),
      decision: text(row.decision, "decision") as "approved" | "rejected",
      actor: text(row.actor, "actor"),
      reason: optionalText(row.reason, "reason"),
      decidedAt: text(row.decided_at, "decided_at"),
    };
  }

  function record(memoryId: string): MemoryRecord {
    return readConsistent(() => {
      const item = entry(memoryId);
      const revision = latestRevision(memoryId);
      const current = state(memoryId);
      if (!item || !revision || !current) {
        throw new Error("Invalid stored memory record");
      }
      return {
        entry: item,
        revision,
        state: current,
        sources: sources(memoryId, revision.revision),
        decision: decision(memoryId, revision.revision) ?? null,
      };
    });
  }

  return {
    transaction: readConsistent,
    digest: (value) => createHash("sha256").update(value).digest("hex"),
    projectExists: (projectId) => !!findProject.get(projectId),
    seshExists: (projectId, seshId) => !!findSesh.get(projectId, seshId),
    entry,
    latestRevision,
    revision(memoryId, revision) {
      const row = findRevision.get(memoryId, revision);
      return row ? verified(revisionOf(row)) : undefined;
    },
    sources,
    state,
    history(memoryId): readonly MemoryTransition[] {
      return Object.freeze(
        findHistory.all(memoryId).map(
          (row): MemoryTransition => ({
            memoryId: text(row.memory_id, "memory_id"),
            sequence: count(row.sequence, "sequence"),
            revision: count(row.revision, "revision"),
            status: text(row.status, "status") as MemoryStatus,
            actor: text(row.actor, "actor"),
            reason: optionalText(row.reason, "reason"),
            at: text(row.at, "at"),
          }),
        ),
      );
    },
    decision,
    tombstone(memoryId): MemoryTombstone | undefined {
      const row = findTombstone.get(memoryId);
      if (!row) return undefined;
      return {
        memoryId: text(row.memory_id, "memory_id"),
        scope: scopeOf(row),
        kind: text(row.kind, "kind") as MemoryKind,
        lastStatus: text(row.last_status, "last_status") as MemoryStatus,
        revisionsRemoved: count(row.revisions_removed, "revisions_removed"),
        actor: text(row.actor, "actor"),
        reason: text(row.reason, "reason"),
        at: text(row.at, "at"),
      };
    },
    createEntry(item) {
      insertEntry.run(
        item.memoryId,
        ...coordinates(item.scope),
        item.kind,
        item.createdAt,
      );
    },
    appendRevision(revision, provenance) {
      insertRevision.run(
        revision.memoryId,
        revision.revision,
        revision.title,
        revision.summary,
        revision.bodyDigest,
        JSON.stringify(revision.details),
        revision.subject,
        revision.author,
        revision.proposedBy,
        revision.createdAt,
        revision.effectiveFrom,
        revision.expiresAt,
        JSON.stringify(revision.applicability),
        JSON.stringify(revision.tags),
        revision.confidence,
        revision.digest,
      );
      // The index is written from the same values, in the same transaction, so
      // it cannot describe a revision the store does not hold.
      insertSearch.run(
        revision.memoryId,
        revision.revision,
        revision.title,
        revision.summary,
        revision.subject,
        revision.tags.join(" "),
        bodies.read(revision.bodyDigest),
      );
      for (const [ordinal, source] of provenance.entries()) {
        insertSource.run(
          revision.memoryId,
          revision.revision,
          ordinal,
          source.kind,
          source.reference,
          source.revision,
          source.digest,
        );
      }
    },
    setState: writeState,
    recordDecision(value) {
      insertDecision.run(
        value.memoryId,
        value.revision,
        value.decision,
        value.actor,
        value.reason,
        value.decidedAt,
      );
    },
    publishBody: (body) => bodies.publish(body),
    readBody: (digest) => bodies.read(digest),
    remove(tombstone) {
      const digests = ownBodies
        .all(tombstone.memoryId)
        .map((row) => text(row.body_digest, "body_digest"));
      insertTombstone.run(
        tombstone.memoryId,
        ...coordinates(tombstone.scope),
        tombstone.kind,
        tombstone.lastStatus,
        tombstone.revisionsRemoved,
        tombstone.actor,
        tombstone.reason,
        tombstone.at,
      );
      // BUG-025: a memory that pointed at this one as its replacement loses that
      // reference and becomes revoked rather than silently approved again. The
      // change goes through writeState, so the transition is recorded against the
      // actor and time of the deletion instead of inheriting the earlier ones.
      for (const row of dependents.all(tombstone.memoryId)) {
        writeState({
          memoryId: text(row.memory_id, "memory_id"),
          revision: count(row.revision, "revision"),
          status: "revoked",
          actor: tombstone.actor,
          reason: `Superseding memory ${tombstone.memoryId} was deleted`,
          supersededBy: null,
          changedAt: tombstone.at,
        });
      }
      // The deletion is itself a transition worth notifying, and the only one
      // whose memory_transitions rows do not survive it, so the event carries a
      // null transition sequence and the tombstone's own scope.
      const last = findState.get(tombstone.memoryId);
      emit(
        "memory.forgotten",
        tombstone.scope,
        tombstone.memoryId,
        last ? count(last.revision, "revision") : tombstone.revisionsRemoved,
        tombstone.lastStatus,
        null,
        tombstone.actor,
        tombstone.reason,
        tombstone.at,
      );
      // B5-06: a forgotten memory leaves the index with everything else, so it
      // cannot be recalled after deletion.
      deleteSearch.run(tombstone.memoryId);
      deleteDecisions.run(tombstone.memoryId);
      deleteSources.run(tombstone.memoryId);
      deleteState.run(tombstone.memoryId);
      deleteRevisions.run(tombstone.memoryId);
      deleteEntry.run(tombstone.memoryId);
      // BUG-026: the body objects are only reported here. Unlinking them is an
      // irreversible filesystem effect, so it must not happen inside a
      // transaction that can still roll back; the caller discards after commit.
      return Object.freeze(
        digests.filter((digest) => !sharedBody.get(digest, tombstone.memoryId)),
      );
    },
    discardBodies(digests) {
      for (const digest of digests) bodies.discard(digest);
    },
    missingBodies(ids) {
      // A body object that the store references but cannot read: the honest
      // signal that a restore did not bring the content with it (BUG-032).
      return Object.freeze(
        ids.filter((id) => {
          for (const row of ownBodies.all(id)) {
            try {
              bodies.read(text(row.body_digest, "body_digest"));
            } catch {
              return true;
            }
          }
          return false;
        }),
      );
    },
    search(scope, query, now, limit) {
      let rows;
      try {
        rows = searchEffective.all(
          query,
          ...coordinates(scope),
          now,
          now,
          limit,
        );
      } catch (error) {
        // FTS5 rejects malformed query syntax. That is caller input, so it is a
        // typed invalid_input rather than an internal failure.
        throw new MemoryError(
          "invalid_input",
          `Invalid memory search query: ${error instanceof Error ? error.message : "unparsable"}`,
        );
      }
      return Object.freeze(
        rows.map((row) =>
          Object.freeze({
            memoryId: text(row.memory_id, "memory_id"),
            // bm25 returns a negative score, better matches more negative.
            // Reported as a positive relevance so callers need no convention.
            relevance: -Number(row.rank),
            excerpt: text(row.excerpt, "excerpt"),
          }),
        ),
      );
    },
    reindexSearch() {
      // Rebuilt from canonical state: the index is derived, never authoritative.
      clearSearch.run();
      let indexed = 0;
      for (const row of allRevisions.all()) {
        insertSearch.run(
          text(row.memory_id, "memory_id"),
          count(row.revision, "revision"),
          text(row.title, "title"),
          text(row.summary, "summary"),
          text(row.subject, "subject"),
          (JSON.parse(text(row.tags, "tags")) as string[]).join(" "),
          bodies.read(digest64(row.body_digest, "body_digest")),
        );
        indexed += 1;
      }
      return indexed;
    },
    unindexedRevisions() {
      // Honest drift signal: a revision the store holds but the index does not.
      const missing: { memoryId: string; revision: number }[] = [];
      for (const row of allRevisions.all()) {
        const memoryId = text(row.memory_id, "memory_id");
        const revision = count(row.revision, "revision");
        if (countSearch.get(memoryId, revision)?.n !== 1) {
          missing.push({ memoryId, revision });
        }
      }
      return Object.freeze(missing.map((item) => Object.freeze(item)));
    },
    events(scope, afterSequence, limit) {
      return Object.freeze(
        listEvents
          .all(...coordinates(scope), afterSequence, limit)
          .map((row) => eventOf(row)),
      );
    },
    pendingEvents(scope, limit) {
      return Object.freeze(
        listPendingEvents
          .all(...coordinates(scope), limit)
          .map((row) => eventOf(row)),
      );
    },
    eventsBySequence(sequences) {
      const found: MemoryEvent[] = [];
      for (const sequence of sequences) {
        const row = findEventBySequence.get(sequence);
        if (row) found.push(eventOf(row));
      }
      return Object.freeze(found);
    },
    acknowledgeEvents(sequences, at) {
      let changed = 0;
      for (const sequence of sequences) {
        changed += Number(acknowledgeEvent.run(at, sequence).changes);
      }
      return changed;
    },
    list(scope, afterId, limit) {
      return Object.freeze(
        listEntries
          .all(...coordinates(scope), afterId, limit)
          .map((row) => entryOf(row)),
      );
    },
    indexAcross(exceptProjectId, now, afterId, limit) {
      return Object.freeze(
        readConsistent(() =>
          indexAcross
            .all(exceptProjectId, now, now, afterId, limit)
            .map((row) =>
              Object.freeze({
                projectId: text(row.project_id, "project_id"),
                memoryId: text(row.id, "id"),
                kind: text(row.kind, "kind") as MemoryKind,
                title: text(row.title, "title"),
                summary: text(row.summary, "summary"),
                confidence: text(
                  row.confidence,
                  "confidence",
                ) as MemoryRecord["revision"]["confidence"],
              }),
            ),
        ),
      );
    },

    effective(scope, now, afterId, limit) {
      const selected = readConsistent(() =>
        listEffective
          .all(...coordinates(scope), now, now, afterId, afterId, limit)
          .map((row) => record(text(row.id, "id"))),
      );
      for (const item of selected) {
        if (!sameScope(item.entry.scope, scope)) {
          throw new Error("Memory selection crossed its scope");
        }
      }
      // Ordering is the query's: highest authority first, then most recently
      // effective. Nothing is re-sorted here, so a page is a slice of the whole
      // scope's order rather than an order within the page.
      return Object.freeze(selected);
    },
  };
}

/**
 * BUG-032: `backupStore` snapshots the SQLite file only, and memory bodies live
 * in their own content-addressed directory, so a snapshot on its own can restore
 * approved memory whose content is unreadable. A complete memory backup is
 * `backupStore` plus this; restore both or neither.
 *
 * Copies exactly the body objects the store still references, verifying each
 * digest on the way out, and reports what it wrote.
 */
export function backupMemoryBodies(
  db: DatabaseSync,
  objectRoot: string,
  destination: string,
): Readonly<{ count: number; digests: readonly string[] }> {
  const bodies = bodyStore(objectRoot);
  const target = resolve(destination);
  if (target !== destination || !isAbsolute(target)) {
    throw new MemoryError(
      "invalid_input",
      "Use an absolute canonical backup directory",
    );
  }
  mkdirSync(target, { recursive: true, mode: 0o700 });
  const digests = db
    .prepare("SELECT DISTINCT body_digest FROM memory_revisions ORDER BY 1")
    .all()
    .map((row) => text(row.body_digest, "body_digest"));
  for (const digest of digests) {
    // read() rehashes, so a corrupt object fails here rather than silently
    // travelling into the backup.
    const body = bodies.read(digest);
    const file = join(target, digest);
    if (!lstatSync(file, { throwIfNoEntry: false })) {
      writeFileSync(file, body, { mode: 0o400, flag: "wx" });
    }
  }
  return Object.freeze({
    count: digests.length,
    digests: Object.freeze(digests),
  });
}

/**
 * Restores memory bodies produced by `backupMemoryBodies` into a store's object
 * directory. Each file is verified against its own name, so a tampered or
 * mismatched object is refused rather than installed.
 */
export function restoreMemoryBodies(
  source: string,
  objectRoot: string,
): Readonly<{ count: number }> {
  const bodies = bodyStore(objectRoot);
  let count = 0;
  for (const name of readdirSync(source)) {
    if (!/^[0-9a-f]{64}$/.test(name)) {
      throw new MemoryError(
        "invalid_input",
        `Memory body backup holds a file that is not a digest: ${name}`,
      );
    }
    // publish() recomputes the digest; a mismatch means the object was altered.
    const written = bodies.publish(readFileSync(join(source, name), "utf8"));
    if (written !== name) {
      throw new MemoryError(
        "invalid_input",
        `Memory body ${name} does not match its content`,
      );
    }
    count += 1;
  }
  return Object.freeze({ count });
}
