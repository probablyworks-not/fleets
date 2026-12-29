import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { contextConsumerKinds, contextService } from "@flock/domain";
import type { ContextConsumer, ContextRequest } from "@flock/domain";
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
