/**
 * B5-07 — context pack assembly.
 *
 * A context pack is the **working context** scope of the memory model: not a
 * fifth editable store, but a generated, versioned snapshot of exactly which
 * approved knowledge was placed in front of one task at one instant, in what
 * order, for what stated reason, and — just as importantly — what was left out
 * and why.
 *
 * Three properties this module exists to guarantee:
 *
 *  1. **Only approved, in-effect, in-scope knowledge enters a pack.** The
 *     candidate set comes from the memory repository's effective-knowledge
 *     query, so candidates, rejected, superseded, revoked, expired and
 *     other-project memory are excluded by construction.
 *  2. **Nothing is dropped silently.** Every candidate that does not become an
 *     item is recorded as an omission with a reason. A pack with an exhausted
 *     budget says so.
 *  3. **Pack content is inert.** An item is data about a constraint. Nothing in
 *     assembly, rendering or inspection lets stored text alter authorization,
 *     policy, a protected check or an approved contract. Retrieved text does not
 *     become an instruction by having been retrieved.
 */

import {
  MemoryError,
  memoryAuthority,
  sameScope,
  scopeProject,
  validateMemoryScope,
} from "./memory.ts";
import type {
  MemoryAuthorization,
  MemoryKind,
  MemoryRecord,
  MemoryRepository,
  MemoryScope,
} from "./memory.ts";

/**
 * Who a pack is assembled for (B5-11, ADR-017). The subject of a context pack
 * generalizes from a task to any consumer, because context is a **shared
 * service**: the Conductor's intake, an agent's assignment, the verifier, a
 * reviewer and a client all read knowledge through this one surface, under the
 * same authority ladder, with the same recorded omissions. Identity only —
 * never a second store for any of them.
 */
export type ContextConsumerKind =
  | "task"
  | "conductor"
  | "assignment"
  | "verifier"
  | "reviewer"
  | "client";

export const contextConsumerKinds: readonly ContextConsumerKind[] = [
  "task",
  "conductor",
  "assignment",
  "verifier",
  "reviewer",
  "client",
];

export type ContextConsumer = Readonly<{
  kind: ContextConsumerKind;
  /** The consumer's own id: a task id, a proposal id, an assignment id. */
  id: string;
  /** The role the consumer acts as, which a policy may restrict on. */
  role: string;
  title: string;
  goal: string;
}>;

/**
 * The original task-shaped subject, retained because packs assembled before
 * B5-11 are stored with it and must keep verifying against their own digests.
 * New callers pass a `consumer`.
 */
export type ContextTask = Readonly<{
  taskId: string;
  title: string;
  goal: string;
}>;

export type ContextRequest = Readonly<{
  scope: MemoryScope;
  /** The consumer this pack is for. Exactly one of `consumer` or `task`. */
  consumer?: ContextConsumer;
  /** Legacy task subject, equivalent to a consumer of kind `task`. */
  task?: ContextTask;
  /** Optional free-text query; relevance ranks within authority, never above it. */
  query: string | null;
  /** Hard byte budget for item bodies. */
  budgetBytes: number;
  /** Maximum number of items, independent of the byte budget. */
  maxItems: number;
  /**
   * Further scopes whose approved knowledge composes with `scope`, narrowest
   * first: an agent's own, its role's, the project's, then global. Scope
   * inheritance is opt-in, so a request without it selects exactly as before.
   * A layer must be global or in the same project.
   */
  layers?: readonly MemoryScope[];
}>;

export type ContextPack = Readonly<{
  packId: string;
  schemaVersion: number;
  scope: MemoryScope;
  consumer: ContextConsumer;
  consumerDigest: string;
  query: string | null;
  /** The instant knowledge was evaluated at. */
  at: string;
  assembledAt: string;
  assembledBy: string;
  budgetBytes: number;
  usedBytes: number;
  itemCount: number;
  omissionCount: number;
  digest: string;
  /** Present only when other scopes were composed in. */
  layers?: readonly MemoryScope[];
}>;

export type ContextPackItem = Readonly<{
  ordinal: number;
  memoryId: string;
  revision: number;
  kind: MemoryKind;
  authority: number;
  title: string;
  summary: string;
  subject: string;
  /** The pack stores a pointer, never the body text. */
  bodyDigest: string;
  revisionDigest: string;
  bytes: number;
  relevance: number;
  /**
   * Whether the memory's applicability or tags name this consumer's exact id.
   * The field keeps its original name so packs assembled before B5-11 still
   * verify against their recorded digests.
   */
  taskMatch: boolean;
  /** Why this item is here, in the order it is. */
  reason: string;
}>;

export type ContextOmissionReason =
  | "budget_exhausted"
  | "unresolved_conflict"
  | "body_unreadable"
  | "limit_reached";

export type ContextPackOmission = Readonly<{
  ordinal: number;
  memoryId: string | null;
  revision: number | null;
  reason: ContextOmissionReason;
  detail: string;
}>;

/** A pack with everything needed to audit it. */
export type ContextPackView = Readonly<{
  pack: ContextPack;
  items: readonly ContextPackItem[];
  omissions: readonly ContextPackOmission[];
}>;

/** An item together with the body text read at inspection time. */
export type ContextPackContent = Readonly<{
  item: ContextPackItem;
  /** Null when the body object is gone — a forgotten memory, say. */
  body: string | null;
}>;

/** What a request would select, computed and not recorded. */
export type ContextSelection = Readonly<{
  scope: MemoryScope;
  layers: readonly MemoryScope[];
  consumer: ContextConsumer;
  at: string;
  usedBytes: number;
  items: readonly ContextPackItem[];
  omissions: readonly ContextPackOmission[];
  /** The scope each selected memory came from, by memory id. */
  origins: Readonly<Record<string, MemoryScope>>;
}>;

export type ContextRepository = {
  transaction<T>(work: () => T): T;
  createPack(
    pack: ContextPack,
    items: readonly ContextPackItem[],
    omissions: readonly ContextPackOmission[],
  ): void;
  pack(packId: string): ContextPack | undefined;
  items(packId: string): readonly ContextPackItem[];
  omissions(packId: string): readonly ContextPackOmission[];
  listPacks(
    scope: MemoryScope,
    afterId: string,
    limit: number,
  ): readonly ContextPack[];
};

export const maxContextBudgetBytes = 4 * 1024 * 1024;

function label(value: unknown, limit = 512): value is string {
  return (
    typeof value === "string" &&
    value.length <= limit &&
    !!value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}

function positiveInteger(value: unknown, field: string, max: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new MemoryError("invalid_input", `Invalid ${field}`);
  }
  if ((value as number) > max) {
    throw new MemoryError("invalid_input", `${field} exceeds the maximum`);
  }
  return value as number;
}

export function validateContextConsumer(
  consumer: ContextConsumer,
): ContextConsumer {
  if (!consumer || typeof consumer !== "object") {
    throw new MemoryError("invalid_input", "Expected a context consumer");
  }
  if (!contextConsumerKinds.includes(consumer.kind)) {
    throw new MemoryError("invalid_input", "Invalid context consumer kind");
  }
  if (!label(consumer.id, 128)) {
    throw new MemoryError("invalid_input", "Invalid context consumer id");
  }
  if (!label(consumer.role, 128)) {
    throw new MemoryError("invalid_input", "Invalid context consumer role");
  }
  if (!label(consumer.title)) {
    throw new MemoryError("invalid_input", "Invalid context consumer title");
  }
  if (typeof consumer.goal !== "string" || consumer.goal.length > 4096) {
    throw new MemoryError("invalid_input", "Invalid context consumer goal");
  }
  return Object.freeze({
    kind: consumer.kind,
    id: consumer.id,
    role: consumer.role,
    title: consumer.title,
    goal: consumer.goal,
  });
}

/** The legacy task subject as a consumer. Kept exactly digest-compatible. */
export function taskAsConsumer(task: ContextTask): ContextConsumer {
  if (!task || typeof task !== "object") {
    throw new MemoryError("invalid_input", "Expected a task");
  }
  return validateContextConsumer({
    kind: "task",
    id: task.taskId,
    role: "task",
    title: task.title,
    goal: task.goal,
  });
}

export function validateContextTask(task: ContextTask): ContextTask {
  const consumer = taskAsConsumer(task);
  return Object.freeze({
    taskId: consumer.id,
    title: consumer.title,
    goal: consumer.goal,
  });
}

/**
 * The preimage a consumer's digest is taken over.
 *
 * A consumer of kind `task` hashes exactly the three fields the pre-B5-11
 * subject hashed, in the same order, so **every pack assembled before B5-11
 * still verifies against its recorded digest**. Any other kind hashes its kind
 * and role as well, so two consumers that differ only in who they are cannot
 * collide.
 */
export function contextConsumerPreimage(consumer: ContextConsumer): string {
  return consumer.kind === "task"
    ? JSON.stringify([consumer.id, consumer.title, consumer.goal])
    : JSON.stringify([
        consumer.kind,
        consumer.id,
        consumer.role,
        consumer.title,
        consumer.goal,
      ]);
}

export function contextTaskPreimage(task: ContextTask): string {
  return contextConsumerPreimage(taskAsConsumer(task));
}

/**
 * The canonical preimage a pack's digest is taken over. It covers the request,
 * the instant, every item in order and every omission, so two packs with the
 * same digest selected the same knowledge for the same task for the same
 * reasons — and any change to the selection changes the digest.
 */
export function contextPackPreimage(
  pack: Omit<ContextPack, "digest">,
  items: readonly ContextPackItem[],
  omissions: readonly ContextPackOmission[],
): string {
  return JSON.stringify([
    pack.schemaVersion,
    pack.scope,
    pack.consumerDigest,
    pack.query,
    pack.at,
    pack.budgetBytes,
    pack.usedBytes,
    items.map((item) => [
      item.ordinal,
      item.memoryId,
      item.revision,
      item.revisionDigest,
      item.bodyDigest,
      item.bytes,
      item.authority,
      item.taskMatch,
      item.reason,
    ]),
    omissions.map((omission) => [
      omission.ordinal,
      omission.memoryId,
      omission.revision,
      omission.reason,
      omission.detail,
    ]),
    // Appended only when present, so every earlier pack still verifies.
    ...(pack.layers ? [pack.layers] : []),
  ]);
}

/**
 * Deterministic selection order. Authority outranks relevance, and an explicit
 * match on the task at hand outranks both: a rule written for this exact task
 * is not displaced by a loosely worded memory that happens to score well.
 * Every tie is broken, so assembly is reproducible.
 */
function compareCandidates(left: Candidate, right: Candidate): number {
  if (left.taskMatch !== right.taskMatch) return left.taskMatch ? -1 : 1;
  if (left.authority !== right.authority)
    return right.authority - left.authority;
  if (left.relevance !== right.relevance)
    return right.relevance - left.relevance;
  if (left.effectiveFrom !== right.effectiveFrom) {
    return left.effectiveFrom < right.effectiveFrom ? 1 : -1;
  }
  return left.record.entry.memoryId < right.record.entry.memoryId ? -1 : 1;
}

type Candidate = {
  record: MemoryRecord;
  authority: number;
  relevance: number;
  taskMatch: boolean;
  effectiveFrom: string;
};

function selectionReason(candidate: Candidate): string {
  const parts = [
    `authority ${candidate.authority} (${candidate.record.entry.kind})`,
  ];
  if (candidate.taskMatch) parts.unshift("applies to this exact task");
  if (candidate.relevance > 0) {
    parts.push(`query relevance ${candidate.relevance.toFixed(6)}`);
  }
  return parts.join("; ");
}

/**
 * Whether `actor` may assemble context for this consumer in this scope
 * (B5-11). Scope authorization alone says what knowledge exists; this says who
 * may ask for it on whose behalf, so an assignment cannot request a reviewer's
 * context by relabelling itself. A refusal is explicit: the caller is told it
 * may not read, and is never handed a silently narrowed pack instead.
 */
export type ContextConsumerAuthorization = (
  actor: string,
  scope: MemoryScope,
  consumer: ContextConsumer,
) => boolean;

export function contextService(
  records: ContextRepository,
  memories: MemoryRepository,
  authorize: MemoryAuthorization,
  clock: () => Date,
  createId: () => string,
  /**
   * Optional per-consumer policy. The default permits any consumer the actor
   * is already authorized to read the scope for, which preserves pre-B5-11
   * behaviour exactly; a transport supplies a stricter one.
   */
  authorizeConsumer: ContextConsumerAuthorization = () => true,
) {
  function now(): string {
    return clock()
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
  }

  function permit(actor: string, scope: MemoryScope) {
    if (!label(actor, 256)) {
      throw new MemoryError("invalid_input", "Invalid actor");
    }
    if (!authorize(actor, scope, "read")) {
      throw new MemoryError(
        "unauthorized",
        "Actor is not authorized to read memory in this scope",
      );
    }
  }

  function permitConsumer(
    actor: string,
    scope: MemoryScope,
    consumer: ContextConsumer,
  ) {
    permit(actor, scope);
    if (!authorizeConsumer(actor, scope, consumer)) {
      throw new MemoryError(
        "unauthorized",
        `Actor is not authorized to assemble ${consumer.kind} context in this scope`,
      );
    }
  }

  function requireScope(scope: MemoryScope): MemoryScope {
    const validated = validateMemoryScope(scope);
    const projectId = scopeProject(validated);
    if (projectId !== null && !memories.projectExists(projectId)) {
      throw new MemoryError("not_found", "Project is not registered");
    }
    if (
      validated.kind === "sesh" &&
      !memories.seshExists(validated.projectId, validated.seshId)
    ) {
      throw new MemoryError("not_found", "Sesh not found in project");
    }
    return validated;
  }

  /** Every approved, in-effect record in the scope, paged to the end. */
  function candidates(scope: MemoryScope, at: string): MemoryRecord[] {
    const all: MemoryRecord[] = [];
    for (let cursor = ""; ; ) {
      const page = memories.effective(scope, at, cursor, 100);
      all.push(...page);
      if (page.length < 100) break;
      const last = page[page.length - 1];
      if (!last || last.entry.memoryId === cursor) break;
      cursor = last.entry.memoryId;
    }
    return all;
  }

  /** Validate a request and choose its knowledge. Reads only. */
  function selection(actor: string, request: ContextRequest) {
    if (!request || typeof request !== "object") {
      throw new MemoryError("invalid_input", "Expected a context request");
    }
    const scope = requireScope(request.scope);
    if ((request.consumer === undefined) === (request.task === undefined)) {
      throw new MemoryError(
        "invalid_input",
        "Expected exactly one of consumer or task",
      );
    }
    const consumer =
      request.consumer === undefined
        ? taskAsConsumer(request.task as ContextTask)
        : validateContextConsumer(request.consumer);
    permitConsumer(actor, scope, consumer);
    const layers = (request.layers ?? []).map((layer) => {
      const validated = requireScope(layer);
      const projectId = scopeProject(validated);
      if (projectId !== null && projectId !== scopeProject(scope)) {
        throw new MemoryError(
          "unauthorized",
          "A context layer cannot come from another project",
        );
      }
      permit(actor, validated);
      return validated;
    });
    const budgetBytes = positiveInteger(
      request.budgetBytes,
      "context budget",
      maxContextBudgetBytes,
    );
    const maxItems = positiveInteger(
      request.maxItems,
      "context item limit",
      500,
    );
    const query = request.query ?? null;
    if (query !== null && (typeof query !== "string" || query.trim() === "")) {
      throw new MemoryError("invalid_input", "Invalid context query");
    }
    const at = now();

    return records.transaction(() => {
      const relevance = new Map<string, number>();
      const origins = new Map<string, MemoryScope>();
      const found: MemoryRecord[] = [];
      for (const layer of [scope, ...layers]) {
        if (query !== null) {
          // A failed query must not quietly become "no relevance signal": the
          // caller asked for a ranked pack and is told the query was bad.
          for (const hit of memories.search(layer, query, at, 100)) {
            relevance.set(hit.memoryId, hit.relevance);
          }
        }
        for (const record of candidates(layer, at)) {
          if (origins.has(record.entry.memoryId)) continue;
          origins.set(record.entry.memoryId, layer);
          found.push(record);
        }
      }

      const ranked: Candidate[] = found
        .map((record) => ({
          record,
          authority: memoryAuthority(record.entry.kind),
          relevance: relevance.get(record.entry.memoryId) ?? 0,
          taskMatch:
            record.revision.applicability.includes(consumer.id) ||
            record.revision.tags.includes(consumer.id),
          effectiveFrom: record.revision.effectiveFrom,
        }))
        .sort(compareCandidates);

      // Entries making competing claims about the same subject at equal
      // authority are surfaced, never silently resolved: none of them enters
      // the pack, and each is recorded as an omission a reader can act on.
      const groups = new Map<string, Candidate[]>();
      for (const candidate of ranked) {
        const key = `${candidate.record.revision.subject}\u0000${candidate.authority}`;
        const group = groups.get(key);
        if (group) group.push(candidate);
        else groups.set(key, [candidate]);
      }
      const conflicted = new Set<string>();
      for (const group of groups.values()) {
        if (group.length < 2) continue;
        for (const candidate of group) {
          conflicted.add(candidate.record.entry.memoryId);
        }
      }

      const items: ContextPackItem[] = [];
      const omissions: ContextPackOmission[] = [];
      let usedBytes = 0;
      for (const candidate of ranked) {
        const { entry, revision } = candidate.record;
        const omit = (reason: ContextOmissionReason, detail: string) => {
          omissions.push(
            Object.freeze({
              ordinal: omissions.length,
              memoryId: entry.memoryId,
              revision: revision.revision,
              reason,
              detail,
            }),
          );
        };
        if (conflicted.has(entry.memoryId)) {
          omit(
            "unresolved_conflict",
            `Competing claim about "${revision.subject}" at authority ${candidate.authority}; resolve it before this knowledge is used`,
          );
          continue;
        }
        if (items.length >= maxItems) {
          omit("limit_reached", `Pack already holds ${maxItems} items`);
          continue;
        }
        let bytes: number;
        try {
          bytes = Buffer.byteLength(
            memories.readBody(revision.bodyDigest),
            "utf8",
          );
        } catch {
          omit(
            "body_unreadable",
            `Body object ${revision.bodyDigest} cannot be read`,
          );
          continue;
        }
        if (usedBytes + bytes > budgetBytes) {
          omit(
            "budget_exhausted",
            `Needs ${bytes} bytes; ${budgetBytes - usedBytes} of ${budgetBytes} remain`,
          );
          continue;
        }
        usedBytes += bytes;
        items.push(
          Object.freeze({
            ordinal: items.length,
            memoryId: entry.memoryId,
            revision: revision.revision,
            kind: entry.kind,
            authority: candidate.authority,
            title: revision.title,
            summary: revision.summary,
            subject: revision.subject,
            bodyDigest: revision.bodyDigest,
            revisionDigest: revision.digest,
            bytes,
            relevance: candidate.relevance,
            taskMatch: candidate.taskMatch,
            reason: selectionReason(candidate),
          }),
        );
      }
      return {
        scope,
        layers,
        consumer,
        query,
        at,
        budgetBytes,
        usedBytes,
        items,
        omissions,
        origins: Object.fromEntries(
          items.map((item) => [item.memoryId, origins.get(item.memoryId)!]),
        ),
      };
    });
  }

  return {
    /**
     * What `assemble` would choose now, without recording a pack. A preflight
     * that must create nothing uses this; delivery uses `assemble`.
     */
    select(actor: string, request: ContextRequest): ContextSelection {
      const chosen = selection(actor, request);
      return Object.freeze({
        scope: chosen.scope,
        layers: chosen.layers,
        consumer: chosen.consumer,
        at: chosen.at,
        usedBytes: chosen.usedBytes,
        items: chosen.items,
        omissions: chosen.omissions,
        origins: chosen.origins,
      });
    },

    /**
     * Assemble and persist a pack. The returned view is read back from the
     * stored rows, so what a caller sees is what was recorded.
     */
    assemble(actor: string, request: ContextRequest): ContextPackView {
      return records.transaction(() => {
        const chosen = selection(actor, request);
        const { items, omissions, consumer, at } = chosen;
        const header = {
          packId: createId(),
          schemaVersion: 1,
          scope: chosen.scope,
          consumer,
          consumerDigest: memories.digest(contextConsumerPreimage(consumer)),
          query: chosen.query,
          at,
          assembledAt: at,
          assembledBy: actor,
          budgetBytes: chosen.budgetBytes,
          usedBytes: chosen.usedBytes,
          itemCount: items.length,
          omissionCount: omissions.length,
          ...(chosen.layers.length ? { layers: chosen.layers } : {}),
        } as const;
        const pack: ContextPack = Object.freeze({
          ...header,
          digest: memories.digest(
            contextPackPreimage(header, items, omissions),
          ),
        });
        records.createPack(pack, items, omissions);
        const stored = records.pack(pack.packId);
        if (!stored) {
          throw new MemoryError("invalid_state", "Context pack was not stored");
        }
        return Object.freeze({
          pack: stored,
          items: records.items(pack.packId),
          omissions: records.omissions(pack.packId),
        });
      });
    },

    /** A stored pack, with its items and omissions. */
    inspect(
      actor: string,
      scope: MemoryScope,
      packId: string,
    ): ContextPackView {
      const target = requireScope(scope);
      permit(actor, target);
      if (!label(packId, 128)) {
        throw new MemoryError("invalid_input", "Invalid context pack id");
      }
      return records.transaction(() => {
        const pack = records.pack(packId);
        // A pack in another scope is reported as absent, not as forbidden: the
        // scope a caller may read must not become an existence oracle for
        // another project's packs.
        if (!pack || !sameScope(pack.scope, target)) {
          throw new MemoryError("not_found", "No such context pack in scope");
        }
        return Object.freeze({
          pack,
          items: records.items(packId),
          omissions: records.omissions(packId),
        });
      });
    },

    /**
     * A pack's items with their bodies read now. A body that has since been
     * forgotten comes back null rather than as stale text: the pack recorded a
     * pointer, never a copy.
     */
    contents(
      actor: string,
      scope: MemoryScope,
      packId: string,
    ): readonly ContextPackContent[] {
      const view = this.inspect(actor, scope, packId);
      return Object.freeze(
        view.items.map((item) => {
          try {
            return Object.freeze({
              item,
              body: memories.readBody(item.bodyDigest),
            });
          } catch {
            return Object.freeze({ item, body: null });
          }
        }),
      );
    },

    list(
      actor: string,
      scope: MemoryScope,
      afterId = "",
      limit = 50,
    ): readonly ContextPack[] {
      const target = requireScope(scope);
      permit(actor, target);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new MemoryError("invalid_input", "Invalid context page size");
      }
      if (typeof afterId !== "string") {
        throw new MemoryError("invalid_input", "Invalid context cursor");
      }
      return records.listPacks(target, afterId, limit);
    },

    /**
     * Verifies a stored pack against its own digest. The digest covers the
     * selection, so tampering with a stored item or omission is detectable.
     */
    verify(
      actor: string,
      scope: MemoryScope,
      packId: string,
    ): Readonly<{
      packId: string;
      intact: boolean;
      missingBodies: readonly string[];
    }> {
      const view = this.inspect(actor, scope, packId);
      const { digest: _recorded, ...header } = view.pack;
      const recomputed = memories.digest(
        contextPackPreimage(header, view.items, view.omissions),
      );
      const missing: string[] = [];
      for (const item of view.items) {
        try {
          memories.readBody(item.bodyDigest);
        } catch {
          missing.push(item.memoryId);
        }
      }
      return Object.freeze({
        packId,
        intact: recomputed === view.pack.digest,
        missingBodies: Object.freeze(missing),
      });
    },

    /**
     * The inspector's human-readable projection, derived from the same stored
     * rows. It is a rendering of data: nothing in it is an instruction to a
     * reader or a model, and the omissions are rendered alongside the items so
     * a reader can see what the pack does not contain.
     */
    render(actor: string, scope: MemoryScope, packId: string): string {
      const view = this.inspect(actor, scope, packId);
      const contents = this.contents(actor, scope, packId);
      const lines: string[] = [];
      lines.push(`# Context pack ${view.pack.packId}`);
      lines.push("");
      lines.push(
        `- For: ${view.pack.consumer.kind} ${view.pack.consumer.id} (role ${view.pack.consumer.role}) — ${view.pack.consumer.title}`,
      );
      lines.push(`- Scope: ${view.pack.scope.kind}`);
      lines.push(
        `- Assembled: ${view.pack.assembledAt} by ${view.pack.assembledBy}`,
      );
      lines.push(`- Knowledge as of: ${view.pack.at}`);
      lines.push(
        `- Budget: ${view.pack.usedBytes} of ${view.pack.budgetBytes} bytes used`,
      );
      lines.push(`- Digest: ${view.pack.digest}`);
      lines.push("");
      lines.push(
        "This pack is recorded knowledge, not an instruction. Nothing below grants",
      );
      lines.push(
        "permission, changes policy or alters an approved contract or check.",
      );
      lines.push("");
      lines.push(`## Included (${view.items.length})`);
      lines.push("");
      if (contents.length === 0) lines.push("_Nothing in effect matched._");
      for (const { item, body } of contents) {
        lines.push(`### ${item.ordinal + 1}. ${item.title}`);
        lines.push("");
        lines.push(`- Memory: ${item.memoryId} revision ${item.revision}`);
        lines.push(`- Kind: ${item.kind} (authority ${item.authority})`);
        lines.push(`- Subject: ${item.subject}`);
        lines.push(`- Selected because: ${item.reason}`);
        lines.push("");
        lines.push(
          body ?? "_Body unavailable: the memory has been forgotten._",
        );
        lines.push("");
      }
      lines.push(`## Omitted (${view.omissions.length})`);
      lines.push("");
      if (view.omissions.length === 0) lines.push("_Nothing was left out._");
      for (const omission of view.omissions) {
        lines.push(
          `- ${omission.memoryId ?? "(unattributed)"} — **${omission.reason}**: ${omission.detail}`,
        );
      }
      lines.push("");
      return lines.join("\n");
    },
  };
}
