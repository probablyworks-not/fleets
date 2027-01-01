// B5-05 memory foundation. Structured records are canonical; Markdown is a
// derived projection. Memory references task, bug, artifact and receipt records
// as provenance and never restates them as a second source of truth.
// Stored memory content is inert data: nothing here grants authority, changes a
// permission, weakens a protected check or approves a contract.

export type MemoryScope =
  | Readonly<{ kind: "global" }>
  | Readonly<{ kind: "project"; projectId: string }>
  | Readonly<{ kind: "sesh"; projectId: string; seshId: string }>
  | Readonly<{ kind: "agent"; projectId: string; role: string }>;

export type MemoryKind =
  | "observed_fact"
  | "user_decision"
  | "agent_observation"
  | "inference"
  | "learning"
  | "rule"
  | "skill"
  | "historical_record";

export type MemoryStatus =
  | "candidate"
  | "approved"
  | "rejected"
  | "superseded"
  | "revoked"
  | "expired";

export type MemorySourceKind =
  | "artifact"
  | "bug"
  | "task"
  | "check_receipt"
  | "approval"
  | "event"
  | "document"
  | "user_statement"
  /** Another project's approved memory, brought over by `pull` (CON-14). */
  | "memory";

export type MemorySource = Readonly<{
  kind: MemorySourceKind;
  reference: string;
  revision: number | null;
  digest: string | null;
}>;

export type MemoryConfidence = "verified" | "reported" | "unverified";

export type MemoryEntry = Readonly<{
  memoryId: string;
  scope: MemoryScope;
  kind: MemoryKind;
  createdAt: string;
}>;

export type MemoryContent = Readonly<{
  title: string;
  summary: string;
  body: string;
  details: Readonly<Record<string, unknown>>;
}>;

export type MemoryProposal = Readonly<{
  content: MemoryContent;
  subject: string;
  author: string;
  proposedBy: string;
  effectiveFrom: string | null;
  expiresAt: string | null;
  applicability: readonly string[];
  tags: readonly string[];
  confidence: MemoryConfidence;
  sources: readonly MemorySource[];
}>;

export type MemoryRevision = Readonly<{
  memoryId: string;
  revision: number;
  title: string;
  summary: string;
  bodyDigest: string;
  details: Readonly<Record<string, unknown>>;
  subject: string;
  author: string;
  proposedBy: string;
  createdAt: string;
  effectiveFrom: string;
  expiresAt: string | null;
  applicability: readonly string[];
  tags: readonly string[];
  confidence: MemoryConfidence;
  digest: string;
}>;

export type MemoryState = Readonly<{
  memoryId: string;
  revision: number;
  status: MemoryStatus;
  actor: string;
  reason: string | null;
  supersededBy: string | null;
  changedAt: string;
}>;

export type MemoryTransition = Readonly<{
  memoryId: string;
  sequence: number;
  revision: number;
  status: MemoryStatus;
  actor: string;
  reason: string | null;
  at: string;
}>;

export type MemoryDecision = Readonly<{
  memoryId: string;
  revision: number;
  decision: "approved" | "rejected";
  actor: string;
  reason: string | null;
  decidedAt: string;
}>;

export type MemoryTombstone = Readonly<{
  memoryId: string;
  scope: MemoryScope;
  kind: MemoryKind;
  lastStatus: MemoryStatus;
  revisionsRemoved: number;
  actor: string;
  reason: string;
  at: string;
}>;

/**
 * What happened to a memory, as a fact in an append-only ledger. The event is
 * the notification of a transition, never the authority for one: a consumer
 * replaying these learns what Flock decided, and cannot use them to decide.
 */
export type MemoryEventType =
  | "memory.proposed"
  | "memory.revised"
  | "memory.approved"
  | "memory.rejected"
  | "memory.superseded"
  | "memory.revoked"
  | "memory.expired"
  | "memory.forgotten";

export type MemoryEvent = Readonly<{
  sequence: number;
  id: string;
  schemaVersion: 1;
  type: MemoryEventType;
  scope: MemoryScope;
  memoryId: string;
  revision: number;
  status: MemoryStatus;
  /** The memory_transitions row this event reports, or null when the memory was
   * deleted and its transitions went with it. */
  transitionSequence: number | null;
  actor: string;
  reason: string | null;
  createdAt: string;
}>;

/**
 * Derives the event type from the transition being recorded. A first candidate
 * revision is a proposal; a later one is a revision; every other status names
 * itself. Kept here so the store and any future ledger agree on one mapping.
 */
export function memoryEventType(
  status: MemoryStatus,
  revision: number,
): MemoryEventType {
  if (status === "candidate") {
    return revision <= 1 ? "memory.proposed" : "memory.revised";
  }
  return `memory.${status}`;
}

/** A memory with its current revision, state and provenance. */
export type MemoryRecord = Readonly<{
  entry: MemoryEntry;
  revision: MemoryRevision;
  state: MemoryState;
  sources: readonly MemorySource[];
  decision: MemoryDecision | null;
}>;

/**
 * CON-14 — one line of the cross-project index.
 *
 * Identity, what it is called and what it says in a sentence. **No body.** The
 * Conductor may learn that another project settled something and offer to
 * bring it over; it may not read that project's knowledge to answer a question
 * here. The difference is the person's yes, and `pull` is where it is given.
 */
export type MemoryIndexItem = Readonly<{
  projectId: string;
  memoryId: string;
  kind: MemoryKind;
  title: string;
  summary: string;
  confidence: MemoryConfidence;
}>;

/**
 * B5-06 retrieval. A hit is a pointer into curated memory with its relevance
 * and a matched excerpt; the record itself is still fetched through the normal
 * authorized read, so retrieval cannot widen what a caller may see.
 */
export type MemorySearchHit = Readonly<{
  memoryId: string;
  relevance: number;
  excerpt: string;
}>;

/** A recalled memory: the approved record, with why it matched. */
export type MemoryRecall = Readonly<{
  record: MemoryRecord;
  relevance: number;
  excerpt: string;
}>;

/**
 * Historical evidence from outside Flock's curated memory — a prior session, a
 * transcript, an external index such as Funes behind its own process.
 *
 * This is deliberately a **separate type from MemoryRecall**, and the service
 * returns the two in separate channels. Retrieved historical text is evidence
 * about what happened, never approved knowledge and never an instruction: it
 * carries no authority, no lifecycle and no approval, and nothing may promote it
 * into memory except an explicit proposal that a human then decides on.
 */
export type MemoryEvidence = Readonly<{
  /** Which adapter produced this, so a reader can weigh it. */
  source: string;
  reference: string;
  excerpt: string;
  /** When the evidence was produced, if the adapter knows. */
  observedAt: string | null;
}>;

/**
 * The replaceable seam for an external evidence index. An adapter is read-only
 * by contract: it answers queries and never writes, installs or publishes.
 */
export type MemoryEvidenceSource = Readonly<{
  name: string;
  search(
    scope: MemoryScope,
    query: string,
    limit: number,
  ): readonly MemoryEvidence[];
}>;

export type MemoryAction =
  | "propose"
  | "revise"
  | "decide"
  | "supersede"
  | "revoke"
  | "expire"
  | "read"
  | "promote"
  | "forget";

export type MemoryAuthorization = (
  actor: string,
  scope: MemoryScope,
  action: MemoryAction,
) => boolean;

type ErrorCode =
  | "invalid_input"
  | "not_found"
  | "unauthorized"
  | "stale_revision"
  | "invalid_state"
  | "already_decided"
  | "needs_approval"
  | "unsupported";

export class MemoryError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "MemoryError";
    this.code = code;
  }
}

const kinds: readonly MemoryKind[] = [
  "observed_fact",
  "user_decision",
  "agent_observation",
  "inference",
  "learning",
  "rule",
  "skill",
  "historical_record",
];

const sourceKinds: readonly MemorySourceKind[] = [
  "artifact",
  "bug",
  "task",
  "check_receipt",
  "approval",
  "event",
  "document",
  "user_statement",
];

const confidences: readonly MemoryConfidence[] = [
  "verified",
  "reported",
  "unverified",
];

/**
 * Deterministic authority ranking. An explicit user decision and an authorized
 * rule outrank what an agent noticed or inferred. This orders knowledge; it
 * never grants an entry power over policy or an approved contract.
 */
const authorityRank: Readonly<Record<MemoryKind, number>> = {
  user_decision: 7,
  rule: 6,
  observed_fact: 5,
  learning: 4,
  skill: 3,
  historical_record: 2,
  agent_observation: 1,
  inference: 0,
};

export function memoryAuthority(kind: MemoryKind): number {
  return authorityRank[kind];
}

export const maxMemoryBodyBytes = 256 * 1024;

function label(value: unknown, limit = 256): value is string {
  return (
    typeof value === "string" &&
    value.length <= limit &&
    !!value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}

/**
 * BUG-027: memory timestamps are second-precision UTC and nothing else.
 * `effective_from` and `expires_at` are compared as TEXT in SQL, and a mixed
 * precision breaks that comparison: '…:00.500Z' sorts before '…:00Z' because
 * '.' precedes 'Z'. One fixed-width form makes the lexicographic comparison
 * agree with chronological order, which the effective-knowledge query depends on.
 */
function timestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function digest64(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function stringList(value: unknown, field: string): readonly string[] {
  if (!Array.isArray(value) || value.length > 32) {
    throw new MemoryError(
      "invalid_input",
      `Expected at most 32 ${field} entries`,
    );
  }
  const items = value.map((item) => {
    if (!label(item, 128)) {
      throw new MemoryError("invalid_input", `Invalid ${field} entry`);
    }
    return item;
  });
  if (new Set(items).size !== items.length) {
    throw new MemoryError("invalid_input", `Duplicate ${field} entry`);
  }
  return Object.freeze(items);
}

export function validateMemoryScope(value: MemoryScope): MemoryScope {
  if (!value || typeof value !== "object") {
    throw new MemoryError("invalid_input", "Expected a memory scope");
  }
  switch (value.kind) {
    case "global":
      return Object.freeze({ kind: "global" as const });
    case "project":
      if (!label(value.projectId)) break;
      return Object.freeze({
        kind: "project" as const,
        projectId: value.projectId,
      });
    case "sesh":
      if (!label(value.projectId) || !label(value.seshId)) break;
      return Object.freeze({
        kind: "sesh" as const,
        projectId: value.projectId,
        seshId: value.seshId,
      });
    case "agent":
      if (!label(value.projectId) || !label(value.role, 128)) break;
      return Object.freeze({
        kind: "agent" as const,
        projectId: value.projectId,
        role: value.role,
      });
    default:
      break;
  }
  throw new MemoryError("invalid_input", "Invalid memory scope");
}

/** The project a scope belongs to, or null for global scope. */
export function scopeProject(scope: MemoryScope): string | null {
  return scope.kind === "global" ? null : scope.projectId;
}

export function validateMemorySources(
  input: readonly MemorySource[],
): readonly MemorySource[] {
  if (!Array.isArray(input) || input.length > 32) {
    throw new MemoryError(
      "invalid_input",
      "Expected at most 32 memory sources",
    );
  }
  const seen = new Set<string>();
  const sources = input.map((source) => {
    if (
      !source ||
      typeof source !== "object" ||
      !sourceKinds.includes(source.kind) ||
      !label(source.reference, 512) ||
      (source.revision !== null &&
        (!Number.isSafeInteger(source.revision) || source.revision < 1)) ||
      (source.digest !== null && !digest64(source.digest))
    ) {
      throw new MemoryError("invalid_input", "Invalid memory source reference");
    }
    const key = `${source.kind}\u0000${source.reference}\u0000${source.revision ?? ""}`;
    if (seen.has(key)) {
      throw new MemoryError("invalid_input", "Duplicate memory source");
    }
    seen.add(key);
    return Object.freeze({
      kind: source.kind,
      reference: source.reference,
      revision: source.revision,
      digest: source.digest,
    });
  });
  return Object.freeze(sources);
}

function validateContent(content: MemoryContent): MemoryContent {
  if (
    !content ||
    typeof content !== "object" ||
    !label(content.title) ||
    !label(content.summary, 2048) ||
    typeof content.body !== "string" ||
    !content.body.trim() ||
    Buffer.byteLength(content.body, "utf8") > maxMemoryBodyBytes ||
    !content.details ||
    typeof content.details !== "object" ||
    Array.isArray(content.details)
  ) {
    throw new MemoryError("invalid_input", "Invalid memory content");
  }
  let details: string;
  try {
    details = JSON.stringify(content.details);
  } catch {
    throw new MemoryError("invalid_input", "Memory details must be JSON");
  }
  if (details === undefined || details.length > 64 * 1024) {
    throw new MemoryError("invalid_input", "Memory details are too large");
  }
  return Object.freeze({
    title: content.title,
    summary: content.summary,
    body: content.body,
    details: content.details,
  });
}

export function validateMemoryProposal(input: MemoryProposal): MemoryProposal {
  if (!input || typeof input !== "object") {
    throw new MemoryError("invalid_input", "Expected a memory proposal");
  }
  if (!label(input.subject, 256)) {
    throw new MemoryError("invalid_input", "Invalid memory subject");
  }
  if (!label(input.author) || !label(input.proposedBy)) {
    throw new MemoryError("invalid_input", "Invalid memory author");
  }
  if (!confidences.includes(input.confidence)) {
    throw new MemoryError("invalid_input", "Invalid memory confidence");
  }
  if (input.effectiveFrom !== null && !timestamp(input.effectiveFrom)) {
    throw new MemoryError(
      "invalid_input",
      "Expected an effective-from timestamp as YYYY-MM-DDTHH:MM:SSZ",
    );
  }
  if (input.expiresAt !== null && !timestamp(input.expiresAt)) {
    throw new MemoryError(
      "invalid_input",
      "Expected an expiry timestamp as YYYY-MM-DDTHH:MM:SSZ",
    );
  }
  if (
    input.effectiveFrom !== null &&
    input.expiresAt !== null &&
    Date.parse(input.expiresAt) <= Date.parse(input.effectiveFrom)
  ) {
    throw new MemoryError(
      "invalid_input",
      "Memory expiry must follow its effective date",
    );
  }
  return Object.freeze({
    content: validateContent(input.content),
    subject: input.subject,
    author: input.author,
    proposedBy: input.proposedBy,
    effectiveFrom: input.effectiveFrom,
    expiresAt: input.expiresAt,
    applicability: stringList(input.applicability, "applicability"),
    tags: stringList(input.tags, "tag"),
    confidence: input.confidence,
    sources: validateMemorySources(input.sources),
  });
}

/**
 * The canonical preimage for a revision digest: the exact content and
 * provenance. Approval binds to the digest of this, so edited content cannot
 * inherit an earlier approval.
 */
export function memoryRevisionPreimage(
  revision: Omit<MemoryRevision, "digest">,
  sources: readonly MemorySource[],
): string {
  const canonical = JSON.stringify([
    revision.memoryId,
    revision.revision,
    revision.title,
    revision.summary,
    revision.bodyDigest,
    JSON.stringify(revision.details),
    revision.subject,
    revision.author,
    revision.proposedBy,
    revision.effectiveFrom,
    revision.expiresAt,
    [...revision.applicability],
    [...revision.tags],
    revision.confidence,
    sources.map((source) => [
      source.kind,
      source.reference,
      source.revision,
      source.digest,
    ]),
  ]);
  // Hashing stays at the store boundary so the domain needs no crypto import;
  // the repository supplies digest().
  return canonical;
}

const terminal: readonly MemoryStatus[] = ["superseded", "revoked", "expired"];

export function isTerminalMemoryStatus(status: MemoryStatus): boolean {
  return terminal.includes(status);
}

export type MemoryRepository = {
  transaction<T>(work: () => T): T;
  projectExists(projectId: string): boolean;
  seshExists(projectId: string, seshId: string): boolean;
  entry(memoryId: string): MemoryEntry | undefined;
  latestRevision(memoryId: string): MemoryRevision | undefined;
  revision(memoryId: string, revision: number): MemoryRevision | undefined;
  sources(memoryId: string, revision: number): readonly MemorySource[];
  state(memoryId: string): MemoryState | undefined;
  history(memoryId: string): readonly MemoryTransition[];
  decision(memoryId: string, revision: number): MemoryDecision | undefined;
  tombstone(memoryId: string): MemoryTombstone | undefined;
  createEntry(entry: MemoryEntry): void;
  appendRevision(
    revision: MemoryRevision,
    sources: readonly MemorySource[],
  ): void;
  setState(state: MemoryState): void;
  recordDecision(decision: MemoryDecision): void;
  publishBody(body: string): string;
  readBody(digest: string): string;
  /** Removes the record and returns the body digests the caller must discard
   * after the transaction commits. It never unlinks anything itself. */
  remove(tombstone: MemoryTombstone): readonly string[];
  discardBodies(digests: readonly string[]): void;
  /** Of the given memory ids, those whose body object cannot be read. */
  missingBodies(ids: readonly string[]): readonly string[];
  list(
    scope: MemoryScope,
    afterId: string,
    limit: number,
  ): readonly MemoryEntry[];
  effective(
    scope: MemoryScope,
    now: string,
    afterId: string,
    limit: number,
  ): readonly MemoryRecord[];
  /**
   * Approved, in-effect, project-scoped entries of every project but one,
   * as identity and wording only. Separate from `effective` on purpose: that
   * query excludes other projects by construction and must keep doing so.
   */
  indexAcross(
    exceptProjectId: string,
    now: string,
    afterId: string,
    limit: number,
  ): readonly MemoryIndexItem[];
  digest(value: string): string;
  /** Ranked hits over approved, in-effect, in-scope memory only. */
  search(
    scope: MemoryScope,
    query: string,
    now: string,
    limit: number,
  ): readonly MemorySearchHit[];
  /** Rebuilds the derived index from canonical state; returns rows indexed. */
  reindexSearch(): number;
  /** Revisions the store holds that the index does not. */
  unindexedRevisions(): readonly Readonly<{
    memoryId: string;
    revision: number;
  }>[];
  /** Events for a scope, oldest first, after the given sequence. */
  events(
    scope: MemoryScope,
    afterSequence: number,
    limit: number,
  ): readonly MemoryEvent[];
  /** Events not yet acknowledged by a consumer, oldest first. */
  pendingEvents(scope: MemoryScope, limit: number): readonly MemoryEvent[];
  eventsBySequence(sequences: readonly number[]): readonly MemoryEvent[];
  acknowledgeEvents(sequences: readonly number[], at: string): number;
};

function page(limit: number | undefined): number {
  const value = limit ?? 50;
  if (!Number.isSafeInteger(value) || value < 1 || value > 100) {
    throw new MemoryError("invalid_input", "Invalid memory page size");
  }
  return value;
}

export function memoryService(
  records: MemoryRepository,
  authorize: MemoryAuthorization,
  clock: () => Date,
  createId: () => string,
  /**
   * Optional external evidence adapters (B5-06). None by default: curated
   * memory works with no adapter installed, and an adapter can never become a
   * source of approved knowledge.
   */
  evidenceSources: readonly MemoryEvidenceSource[] = [],
) {
  function now(): string {
    return clock()
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
  }

  function permit(actor: string, scope: MemoryScope, action: MemoryAction) {
    if (!label(actor)) {
      throw new MemoryError("invalid_input", "Invalid actor");
    }
    if (!authorize(actor, scope, action)) {
      throw new MemoryError(
        "unauthorized",
        `Actor is not authorized to ${action} memory in this scope`,
      );
    }
  }

  /**
   * Project ownership is checked before anything else. A Sesh scope must name a
   * Sesh that belongs to the same project, so one project can never address
   * another project's memory.
   */
  function requireScope(scope: MemoryScope): MemoryScope {
    const validated = validateMemoryScope(scope);
    const projectId = scopeProject(validated);
    if (projectId !== null && !records.projectExists(projectId)) {
      throw new MemoryError("not_found", "Project is not registered");
    }
    if (
      validated.kind === "sesh" &&
      !records.seshExists(validated.projectId, validated.seshId)
    ) {
      throw new MemoryError("not_found", "Sesh not found in project");
    }
    return validated;
  }

  function requireEntry(scope: MemoryScope, memoryId: string): MemoryEntry {
    if (!label(memoryId)) {
      throw new MemoryError("invalid_input", "Invalid memory id");
    }
    const entry = records.entry(memoryId);
    if (!entry) throw new MemoryError("not_found", "Memory not found");
    if (!sameScope(entry.scope, scope)) {
      // Reported as not_found: a caller outside the scope learns nothing about
      // whether the memory exists elsewhere.
      throw new MemoryError("not_found", "Memory not found in this scope");
    }
    return entry;
  }

  function current(memoryId: string): {
    revision: MemoryRevision;
    state: MemoryState;
  } {
    const revision = records.latestRevision(memoryId);
    const state = records.state(memoryId);
    if (!revision || !state) {
      throw new MemoryError("invalid_state", "Memory has no current revision");
    }
    return { revision, state };
  }

  function write(
    entry: MemoryEntry,
    revisionNumber: number,
    proposal: MemoryProposal,
  ): MemoryRevision {
    // BUG-028: the proposal check can only compare the two when both are given,
    // but a null effectiveFrom resolves to now. Validate the window that will
    // actually be stored, so an entry that could never be in effect is refused.
    const effectiveFrom = proposal.effectiveFrom ?? now();
    if (
      proposal.expiresAt !== null &&
      Date.parse(proposal.expiresAt) <= Date.parse(effectiveFrom)
    ) {
      throw new MemoryError(
        "invalid_input",
        "Memory expiry must follow its effective date",
      );
    }
    const bodyDigest = records.publishBody(proposal.content.body);
    const draft: Omit<MemoryRevision, "digest"> = {
      memoryId: entry.memoryId,
      revision: revisionNumber,
      title: proposal.content.title,
      summary: proposal.content.summary,
      bodyDigest,
      details: proposal.content.details,
      subject: proposal.subject,
      author: proposal.author,
      proposedBy: proposal.proposedBy,
      createdAt: now(),
      effectiveFrom,
      expiresAt: proposal.expiresAt,
      applicability: proposal.applicability,
      tags: proposal.tags,
      confidence: proposal.confidence,
    };
    const revision: MemoryRevision = {
      ...draft,
      digest: records.digest(memoryRevisionPreimage(draft, proposal.sources)),
    };
    records.appendRevision(revision, proposal.sources);
    return revision;
  }

  function transition(
    memoryId: string,
    revision: number,
    status: MemoryStatus,
    actor: string,
    reason: string | null,
    supersededBy: string | null = null,
  ): MemoryState {
    const state: MemoryState = {
      memoryId,
      revision,
      status,
      actor,
      reason,
      supersededBy,
      changedAt: now(),
    };
    records.setState(state);
    return state;
  }

  function assemble(memoryId: string): MemoryRecord {
    const entry = records.entry(memoryId);
    if (!entry) throw new MemoryError("not_found", "Memory not found");
    const { revision, state } = current(memoryId);
    return {
      entry,
      revision,
      state,
      sources: records.sources(memoryId, revision.revision),
      decision: records.decision(memoryId, revision.revision) ?? null,
    };
  }

  return {
    /** A proposed memory is a candidate. It is never approved knowledge. */
    propose(
      actor: string,
      scope: MemoryScope,
      kind: MemoryKind,
      input: MemoryProposal,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "propose");
      if (!kinds.includes(kind)) {
        throw new MemoryError("invalid_input", "Invalid memory kind");
      }
      const proposal = validateMemoryProposal(input);
      return records.transaction(() => {
        const entry: MemoryEntry = {
          memoryId: createId(),
          scope: target,
          kind,
          createdAt: now(),
        };
        records.createEntry(entry);
        write(entry, 1, proposal);
        transition(entry.memoryId, 1, "candidate", actor, null);
        return assemble(entry.memoryId);
      });
    },

    /**
     * Editing creates a new revision that starts as a candidate. An earlier
     * approval never transfers to changed content.
     */
    revise(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      expectedRevision: number,
      input: MemoryProposal,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "revise");
      const proposal = validateMemoryProposal(input);
      return records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const { revision, state } = current(entry.memoryId);
        if (revision.revision !== expectedRevision) {
          throw new MemoryError(
            "stale_revision",
            "Memory changed since the expected revision",
          );
        }
        if (isTerminalMemoryStatus(state.status)) {
          throw new MemoryError(
            "invalid_state",
            `Memory is ${state.status} and cannot be revised`,
          );
        }
        write(entry, revision.revision + 1, proposal);
        transition(
          entry.memoryId,
          revision.revision + 1,
          "candidate",
          actor,
          null,
        );
        return assemble(entry.memoryId);
      });
    },

    /** Approval or rejection binds to one exact revision digest. */
    decide(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      revisionNumber: number,
      decision: "approved" | "rejected",
      expectedDigest: string,
      reason: string | null = null,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "decide");
      if (decision !== "approved" && decision !== "rejected") {
        throw new MemoryError("invalid_input", "Invalid memory decision");
      }
      if (reason !== null && !label(reason, 2048)) {
        throw new MemoryError("invalid_input", "Invalid decision reason");
      }
      return records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const revision = records.revision(entry.memoryId, revisionNumber);
        if (!revision) {
          throw new MemoryError("not_found", "Memory revision not found");
        }
        if (revision.digest !== expectedDigest) {
          throw new MemoryError(
            "stale_revision",
            "Decision does not match the exact revision content",
          );
        }
        const latest = current(entry.memoryId);
        if (latest.revision.revision !== revisionNumber) {
          throw new MemoryError(
            "stale_revision",
            "Only the current memory revision can be decided",
          );
        }
        if (latest.state.status !== "candidate") {
          throw new MemoryError(
            latest.state.status === "approved" ||
            latest.state.status === "rejected"
              ? "already_decided"
              : "invalid_state",
            `Memory revision is already ${latest.state.status}`,
          );
        }
        records.recordDecision({
          memoryId: entry.memoryId,
          revision: revisionNumber,
          decision,
          actor,
          reason,
          decidedAt: now(),
        });
        transition(entry.memoryId, revisionNumber, decision, actor, reason);
        return assemble(entry.memoryId);
      });
    },

    /** The replacement must be approved knowledge in the same scope. */
    supersede(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      expectedRevision: number,
      supersededBy: string,
      reason: string | null = null,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "supersede");
      return records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const replacement = requireEntry(target, supersededBy);
        if (replacement.memoryId === entry.memoryId) {
          throw new MemoryError(
            "invalid_input",
            "A memory cannot supersede itself",
          );
        }
        const replacementState = records.state(replacement.memoryId);
        if (!replacementState || replacementState.status !== "approved") {
          throw new MemoryError(
            "needs_approval",
            "A superseding memory must itself be approved",
          );
        }
        const { revision, state } = current(entry.memoryId);
        if (revision.revision !== expectedRevision) {
          throw new MemoryError(
            "stale_revision",
            "Memory changed since the expected revision",
          );
        }
        if (state.status !== "approved") {
          throw new MemoryError(
            "invalid_state",
            "Only approved memory can be superseded",
          );
        }
        transition(
          entry.memoryId,
          revision.revision,
          "superseded",
          actor,
          reason,
          replacement.memoryId,
        );
        return assemble(entry.memoryId);
      });
    },

    revoke(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      expectedRevision: number,
      reason: string,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "revoke");
      if (!label(reason, 2048)) {
        throw new MemoryError("invalid_input", "Revocation needs a reason");
      }
      return records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const { revision, state } = current(entry.memoryId);
        if (revision.revision !== expectedRevision) {
          throw new MemoryError(
            "stale_revision",
            "Memory changed since the expected revision",
          );
        }
        if (isTerminalMemoryStatus(state.status)) {
          throw new MemoryError(
            "invalid_state",
            `Memory is already ${state.status}`,
          );
        }
        transition(entry.memoryId, revision.revision, "revoked", actor, reason);
        return assemble(entry.memoryId);
      });
    },

    /**
     * Marks a memory whose expiry has passed. Effective selection already
     * excludes an expired revision by date, so this records the fact rather
     * than enforcing it.
     */
    expire(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      expectedRevision: number,
    ): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "expire");
      return records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const { revision, state } = current(entry.memoryId);
        if (revision.revision !== expectedRevision) {
          throw new MemoryError(
            "stale_revision",
            "Memory changed since the expected revision",
          );
        }
        if (isTerminalMemoryStatus(state.status)) {
          throw new MemoryError(
            "invalid_state",
            `Memory is already ${state.status}`,
          );
        }
        if (
          revision.expiresAt === null ||
          Date.parse(revision.expiresAt) > Date.parse(now())
        ) {
          throw new MemoryError(
            "invalid_state",
            "Memory has not reached its expiry",
          );
        }
        transition(entry.memoryId, revision.revision, "expired", actor, null);
        return assemble(entry.memoryId);
      });
    },

    get(actor: string, scope: MemoryScope, memoryId: string): MemoryRecord {
      const target = requireScope(scope);
      permit(actor, target, "read");
      // BUG-033: scope check and assembly share one snapshot, so a concurrent
      // revise cannot hand back revision N with the state of N-1.
      return records.transaction(() => {
        requireEntry(target, memoryId);
        return assemble(memoryId);
      });
    },

    list(
      actor: string,
      scope: MemoryScope,
      afterId = "",
      limit?: number,
    ): readonly MemoryEntry[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      return records.list(target, afterId, page(limit));
    },

    history(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
    ): readonly MemoryTransition[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      return records.transaction(() => {
        requireEntry(target, memoryId);
        return records.history(memoryId);
      });
    },

    /**
     * Approved knowledge in effect at an instant. Candidate, rejected,
     * superseded, revoked, expired and out-of-scope entries are excluded by
     * construction, not by a caller remembering to filter. Results are ordered
     * by authority and then recency.
     */
    effective(
      actor: string,
      scope: MemoryScope,
      at?: string,
      afterId = "",
      limit?: number,
    ): readonly MemoryRecord[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      const instant = at ?? now();
      if (!timestamp(instant)) {
        throw new MemoryError("invalid_input", "Invalid instant");
      }
      return records.effective(target, instant, afterId, page(limit));
    },

    /**
     * CON-14 — what other projects know, as titles and summaries.
     *
     * Only the Conductor may read it, and that rule lives here rather than in
     * the command layer: a worker agent's context pack is assembled by the same
     * door, and a rule enforced one caller up is a rule the next caller can
     * forget. `memory.effective` is not touched by any of this, so B5-05's
     * project fence keeps holding for everything that writes code.
     */
    index(
      actor: string,
      consumer: string,
      exceptProjectId: string,
      afterId = "",
      limit?: number,
    ): readonly MemoryIndexItem[] {
      if (!label(actor)) {
        throw new MemoryError("invalid_input", "Invalid actor");
      }
      if (consumer !== "conductor") {
        throw new MemoryError(
          "unauthorized",
          "Only the Conductor may read what other projects know",
        );
      }
      if (!records.projectExists(exceptProjectId)) {
        throw new MemoryError("not_found", "Project is not registered");
      }
      const items = records.indexAcross(
        exceptProjectId,
        now(),
        afterId,
        page(limit),
      );
      for (const item of items) {
        // The query says so and this says so again, because the one thing
        // that must never leak here is this project's own knowledge being
        // offered back to it as somebody else's.
        if (item.projectId === exceptProjectId) {
          throw new MemoryError(
            "invalid_state",
            "The cross-project index returned this project",
          );
        }
      }
      return items;
    },

    /**
     * CON-14 — bring one named entry into this project, on the person's yes.
     *
     * A copy, not a move and not a reference: a **candidate** in this project
     * with its own life, carrying a source that points at where it came from.
     * It never arrives approved, whatever its authority was in the project that
     * settled it — a decision made about another codebase is a proposal here
     * until somebody says it holds here too.
     */
    pull(
      actor: string,
      intoProjectId: string,
      fromProjectId: string,
      memoryId: string,
    ): MemoryRecord {
      const into = requireScope({ kind: "project", projectId: intoProjectId });
      const from = requireScope({ kind: "project", projectId: fromProjectId });
      permit(actor, into, "propose");
      permit(actor, from, "read");
      if (intoProjectId === fromProjectId) {
        throw new MemoryError(
          "invalid_input",
          "That entry is already in this project",
        );
      }
      return records.transaction(() => {
        requireEntry(from, memoryId);
        const source = assemble(memoryId);
        if (source.state.status !== "approved") {
          throw new MemoryError(
            "invalid_state",
            "Only knowledge the other project approved can be brought over",
          );
        }
        const entry: MemoryEntry = {
          memoryId: createId(),
          scope: into,
          kind: source.entry.kind,
          createdAt: now(),
        };
        records.createEntry(entry);
        write(entry, 1, {
          content: {
            title: source.revision.title,
            summary: source.revision.summary,
            body: records.readBody(source.revision.bodyDigest),
            details: source.revision.details,
          },
          subject: source.revision.subject,
          author: source.revision.author,
          proposedBy: actor,
          effectiveFrom: null,
          expiresAt: null,
          applicability: source.revision.applicability,
          tags: source.revision.tags,
          // Never "verified" on arrival: what made it verified was checked
          // against another project's files, and nothing here has checked it
          // against these.
          confidence:
            source.revision.confidence === "verified"
              ? "reported"
              : source.revision.confidence,
          // Where it came from first, then whatever the other project already
          // cited for it. Both are kept: a reader here can follow the claim
          // back through two projects rather than one.
          sources: [
            {
              kind: "memory" as const,
              reference: `${fromProjectId}/${memoryId}`,
              revision: source.revision.revision,
              digest: source.revision.digest,
            },
            ...source.sources,
          ],
        });
        transition(entry.memoryId, 1, "candidate", actor, null);
        return assemble(entry.memoryId);
      });
    },

    /**
     * Entries in effect that make competing claims about the same subject at
     * equal authority. They are surfaced as a conflict rather than silently
     * resolved. Semantic conflict detection belongs to B5-07.
     */
    conflicts(
      actor: string,
      scope: MemoryScope,
      at?: string,
    ): readonly (readonly MemoryRecord[])[] {
      // BUG-031: page through every entry in effect. Inspecting only the first
      // page silently dropped real conflicts, which is the opposite of the
      // guarantee this function exists to provide.
      const selected: MemoryRecord[] = [];
      for (let cursor = ""; ; ) {
        const page = this.effective(actor, scope, at, cursor, 100);
        selected.push(...page);
        if (page.length < 100) break;
        const last = page[page.length - 1];
        if (!last || last.entry.memoryId === cursor) break;
        cursor = last.entry.memoryId;
      }
      const groups = new Map<string, MemoryRecord[]>();
      for (const record of selected) {
        const key = `${record.revision.subject}\u0000${memoryAuthority(record.entry.kind)}`;
        const group = groups.get(key);
        if (group) group.push(record);
        else groups.set(key, [record]);
      }
      return Object.freeze(
        [...groups.values()]
          .filter((group) => group.length > 1)
          .map((group) => Object.freeze(group)),
      );
    },

    /**
     * BUG-032: memory bodies live outside the SQLite snapshot, so a restore can
     * leave approved records whose content is unreadable. This reports them
     * rather than letting a caller discover it at render time.
     */
    /**
     * B5-06. Recall approved knowledge matching a query, plus — in a separate
     * channel — historical evidence from any configured external adapter.
     *
     * `knowledge` is authoritative and already filtered to approved, in-effect,
     * in-scope memory by the query itself. `evidence` is not authoritative and
     * is not memory: it is material a reader may weigh, and nothing promotes it
     * into memory except an explicit proposal a human decides on.
     */
    recall(
      actor: string,
      scope: MemoryScope,
      query: string,
      at?: string,
      limit?: number,
    ): {
      knowledge: readonly MemoryRecall[];
      evidence: readonly MemoryEvidence[];
    } {
      const target = requireScope(scope);
      permit(actor, target, "read");
      if (typeof query !== "string" || query.trim() === "") {
        throw new MemoryError("invalid_input", "Expected a search query");
      }
      const instant = at ?? now();
      if (!timestamp(instant)) {
        throw new MemoryError("invalid_input", "Invalid instant");
      }
      const size = page(limit);
      const knowledge = records.transaction(() =>
        records
          .search(target, query, instant, size)
          .map((hit) => ({
            hit,
            record: assemble(hit.memoryId),
          }))
          .map(({ hit, record }) =>
            Object.freeze({
              record,
              relevance: hit.relevance,
              excerpt: hit.excerpt,
            }),
          ),
      );
      // Adapter failure must not take the authoritative answer down with it, and
      // an adapter is never trusted to have applied the scope itself.
      const evidence: MemoryEvidence[] = [];
      for (const adapter of evidenceSources) {
        try {
          evidence.push(...adapter.search(target, query, size));
        } catch {
          // An unavailable adapter yields no evidence; knowledge still returns.
        }
      }
      return {
        knowledge: Object.freeze(knowledge),
        evidence: Object.freeze(evidence),
      };
    },
    /**
     * Rebuilds the derived search index from canonical state. The index is
     * never a second source of truth, so rebuilding it is always safe.
     */
    reindex(actor: string, scope: MemoryScope): { indexed: number } {
      const target = requireScope(scope);
      permit(actor, target, "propose");
      return records.transaction(() => ({
        indexed: records.reindexSearch(),
      }));
    },
    /** Revisions the store holds that the search index does not. */
    searchDrift(
      actor: string,
      scope: MemoryScope,
    ): readonly Readonly<{ memoryId: string; revision: number }>[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      return records.transaction(() => records.unindexedRevisions());
    },
    /**
     * The transition ledger for a scope. Read-only: nothing a consumer does
     * with these events can change a memory's state.
     */
    events(
      actor: string,
      scope: MemoryScope,
      afterSequence = 0,
      limit?: number,
    ): readonly MemoryEvent[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) {
        throw new MemoryError(
          "invalid_input",
          "Expected a non-negative event sequence cursor",
        );
      }
      return records.transaction(() =>
        records.events(target, afterSequence, page(limit)),
      );
    },
    /**
     * Undelivered events for one scope, for a projection or relay. BUG-036: the
     * scope is part of the query rather than a filter over the page it returns,
     * so a consumer's events are never stranded behind events it may not read,
     * and every event it is handed is one it may also acknowledge.
     */
    pendingEvents(
      actor: string,
      scope: MemoryScope,
      limit?: number,
    ): readonly MemoryEvent[] {
      const target = requireScope(scope);
      permit(actor, target, "read");
      return records.transaction(() =>
        records.pendingEvents(target, page(limit)),
      );
    },
    acknowledgeEvents(actor: string, sequences: readonly number[]): number {
      if (!label(actor))
        throw new MemoryError("invalid_input", "Invalid actor");
      if (!Array.isArray(sequences) || sequences.length === 0) {
        throw new MemoryError(
          "invalid_input",
          "Expected at least one event sequence to acknowledge",
        );
      }
      for (const sequence of sequences) {
        if (!Number.isSafeInteger(sequence) || sequence < 1) {
          throw new MemoryError("invalid_input", "Invalid event sequence");
        }
      }
      return records.transaction(() => {
        // Acknowledgement is delivery bookkeeping, but it still decides what a
        // consumer stops being shown, so it is authorized per event scope
        // rather than granted to anyone holding a sequence number.
        //
        // BUG-038: every requested sequence must resolve to an event the actor
        // may read, and a sequence that does not exist is refused exactly like
        // one in a scope the actor cannot read. Distinguishing them would let a
        // caller enumerate which sequences exist store-wide, and so how much
        // activity happens in scopes the boundary is meant to hide.
        const readable = records
          .eventsBySequence(sequences)
          .filter((event) => authorize(actor, event.scope, "read"));
        if (readable.length !== sequences.length) {
          throw new MemoryError(
            "not_found",
            "No such memory event in a scope this actor may read",
          );
        }
        return records.acknowledgeEvents(sequences, now());
      });
    },
    verify(
      actor: string,
      scope: MemoryScope,
    ): { checked: number; missing: readonly string[] } {
      const target = requireScope(scope);
      permit(actor, target, "read");
      const ids: string[] = [];
      for (let cursor = ""; ; ) {
        const page = records.list(target, cursor, 100);
        ids.push(...page.map((item) => item.memoryId));
        if (page.length < 100) break;
        const last = page[page.length - 1];
        if (!last || last.memoryId === cursor) break;
        cursor = last.memoryId;
      }
      return { checked: ids.length, missing: records.missingBodies(ids) };
    },

    /** Human-readable body, read from the same canonical state. */
    render(actor: string, scope: MemoryScope, memoryId: string): string {
      const record = this.get(actor, scope, memoryId);
      return renderMemoryMarkdown(
        record,
        records.readBody(record.revision.bodyDigest),
      );
    },

    /**
     * Cross-project promotion is deliberately unimplemented in M1. A learning
     * from one project is a suggestion elsewhere, never a fact, and promotion
     * needs the explicit user approval lifecycle that B7 governs.
     */
    promote(actor: string, scope: MemoryScope, memoryId: string): never {
      const target = requireScope(scope);
      permit(actor, target, "promote");
      if (label(memoryId)) requireEntry(target, memoryId);
      throw new MemoryError(
        "unsupported",
        "Cross-project promotion requires explicit user approval and is not implemented in B5-05",
      );
    },

    /**
     * Explicit deletion. Content and body are removed and a tombstone retains
     * scope, kind, last status and reason so the audit trail survives without
     * keeping the content itself. Transition history is retained.
     */
    forget(
      actor: string,
      scope: MemoryScope,
      memoryId: string,
      reason: string,
    ): MemoryTombstone {
      const target = requireScope(scope);
      permit(actor, target, "forget");
      if (!label(reason, 2048)) {
        throw new MemoryError("invalid_input", "Deletion needs a reason");
      }
      const { tombstone, orphaned } = records.transaction(() => {
        const entry = requireEntry(target, memoryId);
        const { revision, state } = current(entry.memoryId);
        const record: MemoryTombstone = {
          memoryId: entry.memoryId,
          scope: entry.scope,
          kind: entry.kind,
          lastStatus: state.status,
          revisionsRemoved: revision.revision,
          actor,
          reason,
          at: now(),
        };
        return { tombstone: record, orphaned: records.remove(record) };
      });
      // BUG-026: unlinking is irreversible, so it happens only once the
      // transaction has committed. A rollback leaves the bodies intact; at worst
      // an unreferenced object survives, which is recoverable, unlike the
      // reverse.
      records.discardBodies(orphaned);
      return tombstone;
    },
  };
}

function bullets(items: readonly string[]): string {
  return items.length ? items.map((item) => `- ${item}`).join("\n") : "- none";
}

/**
 * Markdown projection of a memory record. Derived output for human review; the
 * structured record stays canonical, so there is no second editable copy.
 */
export function renderMemoryMarkdown(
  record: MemoryRecord,
  body: string,
): string {
  const { entry, revision, state, sources, decision } = record;
  const scope =
    entry.scope.kind === "global"
      ? "global"
      : entry.scope.kind === "project"
        ? `project ${entry.scope.projectId}`
        : entry.scope.kind === "sesh"
          ? `sesh ${entry.scope.seshId} in project ${entry.scope.projectId}`
          : `agent role ${entry.scope.role} in project ${entry.scope.projectId}`;
  const provenance = sources.length
    ? sources
        .map(
          (source) =>
            `- ${source.kind} \`${source.reference}\`${
              source.revision === null ? "" : ` revision ${source.revision}`
            }${source.digest === null ? "" : ` digest \`${source.digest}\``}`,
        )
        .join("\n")
    : "- none recorded";
  return [
    `# ${revision.title}`,
    "",
    `- Memory: \`${entry.memoryId}\` revision ${revision.revision}`,
    `- Scope: ${scope}`,
    `- Kind: ${entry.kind} (authority ${memoryAuthority(entry.kind)})`,
    `- Status: ${state.status}${state.supersededBy ? ` by \`${state.supersededBy}\`` : ""}`,
    `- Confidence: ${revision.confidence}`,
    `- Subject: ${revision.subject}`,
    `- Author: ${revision.author} (proposed by ${revision.proposedBy})`,
    `- Effective from: ${revision.effectiveFrom}`,
    `- Expires: ${revision.expiresAt ?? "never"}`,
    `- Revision digest: \`${revision.digest}\``,
    decision
      ? `- Decision: ${decision.decision} by ${decision.actor} at ${decision.decidedAt}${
          decision.reason ? ` — ${decision.reason}` : ""
        }`
      : "- Decision: undecided",
    "",
    "## Summary",
    "",
    revision.summary,
    "",
    "## Content",
    "",
    body,
    "",
    "## Applicability",
    "",
    bullets(revision.applicability),
    "",
    "## Tags",
    "",
    bullets(revision.tags),
    "",
    "## Sources",
    "",
    provenance,
    "",
  ].join("\n");
}

export function sameScope(left: MemoryScope, right: MemoryScope): boolean {
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case "global":
      return true;
    case "project":
      return left.projectId === (right as typeof left).projectId;
    case "sesh":
      return (
        left.projectId === (right as typeof left).projectId &&
        left.seshId === (right as typeof left).seshId
      );
    case "agent":
      return (
        left.projectId === (right as typeof left).projectId &&
        left.role === (right as typeof left).role
      );
  }
}
