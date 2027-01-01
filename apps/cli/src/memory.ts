import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { memoryService } from "@flock/domain";
import type {
  MemoryConfidence,
  MemoryKind,
  MemoryProposal,
  MemoryRecord,
  MemoryScope,
  MemorySource,
  MemorySourceKind,
} from "@flock/domain";
import { sqliteMemory } from "@flock/store";
import { array, choice, integer, object, string } from "./inputs.ts";

export const memoryCommands = [
  "memory.propose",
  "memory.revise",
  "memory.decide",
  "memory.supersede",
  "memory.revoke",
  "memory.expire",
  "memory.get",
  "memory.list",
  "memory.history",
  "memory.effective",
  "memory.conflicts",
  "memory.render",
  "memory.verify",
  "memory.recall",
  "memory.reindex",
  "memory.search-drift",
  "memory.events",
  "memory.events.pending",
  "memory.events.acknowledge",
  "memory.promote",
  "memory.forget",
  // CON-14. Named for the Conductor because it is the only caller allowed, but
  // dispatched from this file because this file is the memory door: B5-12's
  // `context-single-door` test fails on a memory import anywhere else, and that
  // is the point rather than an obstacle to route around.
  "memory.index",
  "conductor.pull",
] as const;

const kinds = [
  "observed_fact",
  "user_decision",
  "agent_observation",
  "inference",
  "learning",
  "rule",
  "skill",
  "historical_record",
] as const satisfies readonly MemoryKind[];

const sourceKinds = [
  "artifact",
  "bug",
  "task",
  "check_receipt",
  "approval",
  "event",
  "document",
  "user_statement",
] as const satisfies readonly MemorySourceKind[];

const confidences = [
  "verified",
  "reported",
  "unverified",
] as const satisfies readonly MemoryConfidence[];

export function memoryScopeOf(value: unknown): MemoryScope {
  const input = object(value);
  const kind = choice(input.kind, [
    "global",
    "project",
    "sesh",
    "agent",
  ] as const);
  switch (kind) {
    case "global":
      return { kind };
    case "project":
      return { kind, projectId: string(input.projectId) };
    case "sesh":
      return {
        kind,
        projectId: string(input.projectId),
        seshId: string(input.seshId),
      };
    case "agent":
      return {
        kind,
        projectId: string(input.projectId),
        role: string(input.role),
      };
  }
}

function sourceOf(value: unknown): MemorySource {
  const input = object(value);
  return {
    kind: choice(input.kind, sourceKinds),
    reference: string(input.reference),
    revision:
      input.revision === undefined || input.revision === null
        ? null
        : integer(input.revision),
    digest:
      input.digest === undefined || input.digest === null
        ? null
        : string(input.digest),
  };
}

function proposalOf(value: unknown): MemoryProposal {
  const input = object(value);
  const content = object(input.content);
  return {
    content: {
      title: string(content.title),
      summary: string(content.summary),
      body: string(content.body),
      details: content.details === undefined ? {} : object(content.details),
    },
    subject: string(input.subject),
    author: string(input.author),
    proposedBy: string(input.proposedBy ?? input.author),
    effectiveFrom:
      input.effectiveFrom === undefined || input.effectiveFrom === null
        ? null
        : string(input.effectiveFrom),
    expiresAt:
      input.expiresAt === undefined || input.expiresAt === null
        ? null
        : string(input.expiresAt),
    applicability:
      input.applicability === undefined
        ? []
        : array(input.applicability, string),
    tags: input.tags === undefined ? [] : array(input.tags, string),
    confidence: choice(input.confidence, confidences),
    sources: input.sources === undefined ? [] : array(input.sources, sourceOf),
  };
}

export function memoryDispatch(
  db: DatabaseSync,
  objects: string,
  actor: string,
  command: (typeof memoryCommands)[number],
  input: Record<string, unknown>,
): unknown {
  // The local headless CLI runs as the registered user, so every memory action
  // is permitted to that actor. Authorization stays injected: a future client
  // transport supplies its own policy instead of inheriting this one.
  const service = memoryService(
    sqliteMemory(db, objects),
    () => true,
    () => new Date(),
    randomUUID,
  );
  const scope = () => memoryScopeOf(input.scope);
  const memoryId = () => string(input.memoryId);
  const expected = () => integer(input.expectedRevision);
  const at = () => (input.at === undefined ? undefined : string(input.at));
  const reason = () =>
    input.reason === undefined || input.reason === null
      ? null
      : string(input.reason);

  switch (command) {
    case "memory.propose":
      return service.propose(
        actor,
        scope(),
        choice(input.kind, kinds),
        proposalOf(input.proposal),
      );
    case "memory.revise":
      return service.revise(
        actor,
        scope(),
        memoryId(),
        expected(),
        proposalOf(input.proposal),
      );
    case "memory.decide":
      return service.decide(
        actor,
        scope(),
        memoryId(),
        integer(input.revision),
        choice(input.decision, ["approved", "rejected"] as const),
        string(input.digest),
        reason(),
      );
    case "memory.supersede":
      return service.supersede(
        actor,
        scope(),
        memoryId(),
        expected(),
        string(input.supersededBy),
        reason(),
      );
    case "memory.revoke":
      return service.revoke(
        actor,
        scope(),
        memoryId(),
        expected(),
        string(input.reason),
      );
    case "memory.expire":
      return service.expire(actor, scope(), memoryId(), expected());
    case "memory.get":
      return service.get(actor, scope(), memoryId());
    case "memory.list":
      return service.list(
        actor,
        scope(),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "memory.history":
      return service.history(actor, scope(), memoryId());
    case "memory.effective":
      return service.effective(
        actor,
        scope(),
        at(),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "memory.index":
      return service.index(
        actor,
        string(input.consumer),
        string(input.projectId),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "conductor.pull":
      return service.pull(
        actor,
        string(input.projectId),
        string(input.fromProjectId),
        string(input.memoryId),
      );
    case "memory.conflicts":
      return service.conflicts(actor, scope(), at());
    case "memory.verify":
      return service.verify(actor, scope());
    case "memory.recall":
      return service.recall(
        actor,
        scope(),
        string(input.query),
        input.at === undefined ? undefined : string(input.at),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "memory.reindex":
      return service.reindex(actor, scope());
    case "memory.search-drift":
      return { unindexed: service.searchDrift(actor, scope()) };
    case "memory.events":
      return service.events(
        actor,
        scope(),
        input.afterSequence === undefined ? 0 : integer(input.afterSequence),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "memory.events.pending":
      return service.pendingEvents(
        actor,
        scope(),
        input.limit === undefined ? undefined : integer(input.limit),
      );
    case "memory.events.acknowledge":
      return {
        acknowledged: service.acknowledgeEvents(
          actor,
          array(input.sequences, integer),
        ),
      };
    case "memory.render":
      return { markdown: service.render(actor, scope(), memoryId()) };
    case "memory.promote":
      return service.promote(actor, scope(), memoryId());
    case "memory.forget":
      return service.forget(actor, scope(), memoryId(), string(input.reason));
  }
}

/**
 * One project's (or Session's) own records, for the atlas commands and for the
 * findings an agent reports. It shows a person their records, as memory.list
 * and memory.get do; what an agent is sent still goes through context.
 */
export function projectMemory(
  db: DatabaseSync,
  objects: string,
  actor: string,
  projectId: string,
  seshId: string | null,
) {
  const repository = sqliteMemory(db, objects);
  const service = memoryService(
    repository,
    () => true,
    () => new Date(),
    randomUUID,
  );
  const scope: MemoryScope = seshId
    ? { kind: "sesh", projectId, seshId }
    : { kind: "project", projectId };
  return {
    records() {
      const found: MemoryRecord[] = [];
      for (let after = ""; found.length < 2000; ) {
        const page = service.list(actor, scope, after, 100);
        for (const entry of page)
          found.push(service.get(actor, scope, entry.memoryId));
        if (page.length < 100) break;
        after = page.at(-1)!.memoryId;
      }
      return found;
    },
    get: (memoryId: string) => service.get(actor, scope, memoryId),
    body: (digest: string) => repository.readBody(digest),
    propose: (kind: MemoryKind, proposal: MemoryProposal) =>
      service.propose(actor, scope, kind, proposal),
    revise: (memoryId: string, expected: number, proposal: MemoryProposal) =>
      service.revise(actor, scope, memoryId, expected, proposal),
    /**
     * CON-13 — approve a record this caller just proposed.
     *
     * Exposed here, behind the door that already holds memory access, so the
     * exploration pass does not need its own. It is the ordinary `decide`
     * with the ordinary authority check: nothing about being the proposer
     * grants the right to approve, and a caller the policy refuses is
     * refused here too.
     */
    decide: (memoryId: string, revision: number, digest: string) =>
      service.decide(actor, scope, memoryId, revision, "approved", digest),
    /**
     * CON-14 — what other projects know, as titles and summaries.
     *
     * Behind this door for the same reason `decide` is: the Conductor needs it
     * and may not import memory itself. The consumer is passed through rather
     * than assumed, so the domain's rule — only the Conductor — is the one
     * doing the refusing.
     */
    index: (consumer: string, afterId = "", limit?: number) =>
      service.index(actor, consumer, projectId, afterId, limit),
    /** CON-14 — bring one entry over, on the person's yes. */
    pull: (fromProjectId: string, memoryId: string) =>
      service.pull(actor, projectId, fromProjectId, memoryId),
  };
}
