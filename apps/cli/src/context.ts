import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { contextConsumerKinds, contextService } from "@flock/domain";
import type { ContextConsumer, ContextRequest } from "@flock/domain";
import type { BriefPackAssembler, KnowledgeAssembler } from "@flock/runtime";
import { sqliteContext, sqliteMemory } from "@flock/store";
import { choice, integer, object, string } from "./inputs.ts";
import { memoryScopeOf } from "./memory.ts";

export const contextCommands = [
  "context.assemble",
  "context.get",
  "context.list",
  "context.contents",
  "context.render",
  "context.verify",
] as const;

function consumerOf(value: unknown): ContextConsumer {
  const input = object(value);
  return {
    kind: choice(input.kind, contextConsumerKinds),
    id: string(input.id),
    role: string(input.role),
    title: string(input.title),
    goal: input.goal === undefined ? "" : string(input.goal),
  };
}

function requestOf(value: unknown): ContextRequest {
  const input = object(value);
  // Exactly one of consumer or task; the service refuses both and neither.
  // `task` is the pre-B5-11 spelling and stays accepted so existing callers
  // and their stored packs are not invalidated by the generalization.
  const subject =
    input.consumer !== undefined
      ? { consumer: consumerOf(input.consumer) }
      : input.task !== undefined
        ? {
            task: (() => {
              const task = object(input.task);
              return {
                taskId: string(task.taskId),
                title: string(task.title),
                goal: task.goal === undefined ? "" : string(task.goal),
              };
            })(),
          }
        : {};
  return {
    scope: memoryScopeOf(input.scope),
    ...subject,
    query:
      input.query === undefined || input.query === null
        ? null
        : string(input.query),
    budgetBytes:
      input.budgetBytes === undefined ? 65536 : integer(input.budgetBytes),
    maxItems: input.maxItems === undefined ? 50 : integer(input.maxItems),
  };
}

export function contextDispatch(
  db: DatabaseSync,
  memoryObjects: string,
  actor: string,
  command: (typeof contextCommands)[number],
  input: Record<string, unknown>,
): unknown {
  // As with memory, the local headless CLI runs as the registered user.
  // Authorization stays injected rather than assumed by the service.
  const service = contextService(
    sqliteContext(db),
    sqliteMemory(db, memoryObjects),
    () => true,
    () => new Date(),
    randomUUID,
  );
  const scope = () => memoryScopeOf(input.scope);
  const packId = () => string(input.packId);

  switch (command) {
    case "context.assemble":
      return service.assemble(actor, requestOf(input));
    case "context.get":
      return service.inspect(actor, scope(), packId());
    case "context.list":
      return service.list(
        actor,
        scope(),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? 50 : integer(input.limit),
      );
    case "context.contents":
      return { contents: service.contents(actor, scope(), packId()) };
    case "context.render":
      return { markdown: service.render(actor, scope(), packId()) };
    case "context.verify":
      return service.verify(actor, scope(), packId());
  }
}

/**
 * Supplies the Conductor's approved knowledge (B5-13), through the shared
 * context surface and nothing else.
 *
 * It lives here, beside the context command surface, deliberately: constructing
 * a context service needs the memory repository, and B5-12 keeps the set of
 * files holding memory access to a declared seven. Putting this wiring in its
 * own module would have widened that door for no gain, so it goes behind the
 * one that is already open — the architectural test caught exactly that when
 * the wiring was first written elsewhere.
 *
 * The runtime receives a function that returns a **reference** to a context
 * pack: never a repository, never knowledge text. The pack is assembled for a
 * `conductor` consumer, so it passes the same authority ladder, the same
 * `memory.effective` selection and the same omission record as every other
 * consumer's. The snapshot's own id is the consumer id, which makes a pack and
 * the situation that used it traceable to each other in both directions.
 */
export function conductorKnowledge(
  db: DatabaseSync,
  memoryObjects: string,
): KnowledgeAssembler {
  const context = contextService(
    sqliteContext(db),
    sqliteMemory(db, memoryObjects),
    () => true,
    () => new Date(),
    randomUUID,
  );
  return (actor, projectId, contextId) => {
    const view = context.assemble(actor, {
      scope: { kind: "project", projectId },
      consumer: {
        kind: "conductor",
        id: contextId,
        role: "conductor",
        title: `Situational snapshot for ${projectId}`,
        goal: "Decide how a new goal should be routed.",
      },
      query: null,
      budgetBytes: 65536,
      maxItems: 50,
    });
    return {
      packId: view.pack.packId,
      digest: view.pack.digest,
      itemCount: view.items.length,
      omissionCount: view.omissions.length,
    };
  };
}

/**
 * B5-22 — how a task brief obtains its context. Lives here for the same reason
 * `conductorKnowledge` does: this file already holds memory access, and the
 * single-door rule B5-12 enforces is kept by not opening a second one.
 *
 * The brief receives an id and a digest. No knowledge text crosses this
 * boundary, which is what makes forgetting a memory safe.
 */
export function briefPackAssembler(
  db: DatabaseSync,
  memoryObjects: string,
  actor: string,
): BriefPackAssembler {
  const context = contextService(
    sqliteContext(db),
    sqliteMemory(db, memoryObjects),
    () => true,
    () => new Date(),
    randomUUID,
  );
  return (brief) => {
    const view = context.assemble(actor, {
      scope: { kind: "sesh", projectId: brief.projectId, seshId: brief.seshId },
      consumer: {
        kind: "assignment",
        id: brief.briefId,
        role: brief.role,
        title: `Task ${brief.taskId}`,
        goal: brief.expectedResult,
      },
      query: null,
      budgetBytes: 65536,
      maxItems: 50,
    });
    return { contextId: view.pack.packId, contextDigest: view.pack.digest };
  };
}
