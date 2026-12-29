import { randomUUID } from "node:crypto";
import { conductorIntake, conductorSituation } from "@flock/runtime";
import type { KnowledgeAssembler } from "@flock/runtime";
import { sqliteConductor, sqliteSituation } from "@flock/store";
import type { DatabaseSync } from "node:sqlite";
import { array, choice, integer, object, string } from "./inputs.ts";
import { conductorKnowledge } from "./context.ts";

export const conductorCommands = [
  "conductor.propose",
  "conductor.get",
  "conductor.confirm",
  "conductor.context",
  "conductor.context.get",
  "conductor.context.verify",
] as const;

type ConductorCommand = (typeof conductorCommands)[number];

function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : string(value);
}

export function conductorDispatch(
  db: DatabaseSync,
  memoryObjects: string,
  actor: string,
  command: ConductorCommand,
  input: Record<string, unknown>,
): unknown {
  if (command.startsWith("conductor.context")) {
    // Knowledge reaches the Conductor through the shared context surface and
    // nothing else (B5-11, B5-12): the runtime is handed a function, never a
    // memory repository.
    const knowledge: KnowledgeAssembler = conductorKnowledge(db, memoryObjects);
    const situation = conductorSituation(
      sqliteSituation(db),
      randomUUID,
      () => new Date(),
      knowledge,
    );
    switch (command) {
      case "conductor.context":
        return situation.assemble(actor, string(input.projectId));
      case "conductor.context.get":
        return situation.get(string(input.projectId), string(input.contextId));
      case "conductor.context.verify":
        return situation.verify(
          string(input.projectId),
          string(input.contextId),
        );
    }
  }
  const intake = conductorIntake(
    sqliteConductor(db, () => new Date(), randomUUID),
    randomUUID,
    () => new Date(),
    // State is private to the current OS user: only the local actor that
    // raised a proposal may confirm it. A client transport supplies its own
    // policy rather than inheriting this one.
    (principal, proposedBy) => principal === actor && principal === proposedBy,
  );

  switch (command) {
    case "conductor.propose":
      return intake.propose(actor, {
        projectId: string(input.projectId),
        idempotencyKey: string(input.idempotencyKey),
        intent: string(input.intent),
        examples:
          input.examples === undefined
            ? undefined
            : array(input.examples, string),
        exclusions:
          input.exclusions === undefined
            ? undefined
            : array(input.exclusions, string),
        title: optionalText(input.title),
        correlationId: optionalText(input.correlationId),
        ttlSeconds:
          input.ttlSeconds === undefined
            ? undefined
            : integer(input.ttlSeconds),
        contextId: optionalText(input.contextId),
        contextDigest: optionalText(input.contextDigest),
        // Advice is accepted, never produced here: no model is wired to this
        // CLI, and B5-19 owns obtaining advice. Passing an envelope exercises
        // the validated path; the CLI never invents one.
        advice: input.advice,
        authorizedScope:
          input.authorizedScope === undefined
            ? undefined
            : array(input.authorizedScope, (value) => {
                const item = object(value);
                return {
                  path: string(item.path),
                  access: choice(item.access, ["read", "write"] as const),
                };
              }),
      });
    case "conductor.get":
      return intake.get(string(input.projectId), string(input.proposalId));
    case "conductor.confirm":
      return intake.confirm(actor, {
        projectId: string(input.projectId),
        proposalId: string(input.proposalId),
        digest: string(input.digest),
        idempotencyKey: string(input.idempotencyKey),
        decision: choice(input.decision, ["confirm", "cancel"] as const),
        correlationId: optionalText(input.correlationId),
      });
  }
}
