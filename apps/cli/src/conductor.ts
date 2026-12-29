import { randomUUID } from "node:crypto";
import { conductorIntake } from "@flock/runtime";
import { sqliteConductor } from "@flock/store";
import type { DatabaseSync } from "node:sqlite";
import { array, choice, integer, string } from "./inputs.ts";

export const conductorCommands = [
  "conductor.propose",
  "conductor.get",
  "conductor.confirm",
] as const;

type ConductorCommand = (typeof conductorCommands)[number];

function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : string(value);
}

export function conductorDispatch(
  db: DatabaseSync,
  actor: string,
  command: ConductorCommand,
  input: Record<string, unknown>,
): unknown {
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
