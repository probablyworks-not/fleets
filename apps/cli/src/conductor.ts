import { randomUUID } from "node:crypto";
import {
  conductorBriefs,
  conductorIntake,
  conductorSituation,
  validateRoleSelection,
} from "@flock/runtime";
import type { KnowledgeAssembler } from "@flock/runtime";
import {
  sqliteBriefs,
  sqliteConductor,
  sqlitePlans,
  sqliteSituation,
} from "@flock/store";
import { planService } from "@flock/domain";
import type { DatabaseSync } from "node:sqlite";
import { array, choice, integer, object, string } from "./inputs.ts";
import { briefPackAssembler, conductorKnowledge } from "./context.ts";

export const conductorCommands = [
  "conductor.propose",
  "conductor.get",
  "conductor.confirm",
  "conductor.context",
  "conductor.context.get",
  "conductor.context.verify",
  "conductor.staff",
  "conductor.briefs",
  "conductor.brief.get",
  "conductor.brief.ready",
  "conductor.brief.claim",
  "conductor.brief.verify",
] as const;

type ConductorCommand = (typeof conductorCommands)[number];

function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : string(value);
}

function scopeList(
  value: unknown,
): { path: string; access: "read" | "write" }[] {
  return array(value, (entry) => {
    const item = object(entry);
    return {
      path: string(item.path),
      access: choice(item.access, ["read", "write"] as const),
    };
  });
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
  if (
    command.startsWith("conductor.staff") ||
    command.startsWith("conductor.brief")
  ) {
    const plans = planService(sqlitePlans(db, true), () => new Date());
    const briefs = conductorBriefs(
      sqliteBriefs(db, (projectId, seshId, expectedRevision, contract) =>
        plans.propose(projectId, seshId, expectedRevision, contract),
      ),
      randomUUID,
      () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      // The pack reaches a brief through the shared context surface and
      // nothing else: a reference and a digest, never knowledge text.
      briefPackAssembler(db, memoryObjects, actor),
    );
    switch (command) {
      case "conductor.staff":
        return briefs.staff(
          string(input.projectId),
          string(input.seshId),
          integer(input.expectedRevision),
          {
            goalId: string(input.goalId),
            goalRevision: integer(input.goalRevision),
            intent: string(input.intent),
            selection: validateRoleSelection({
              template: optionalText(input.template) ?? null,
              assignments: array(input.assignments, (entry) => {
                const item = object(entry);
                return {
                  role: string(item.role),
                  scope: item.scope === undefined ? [] : scopeList(item.scope),
                };
              }),
            }),
            items:
              input.items === undefined
                ? undefined
                : array(input.items, (entry) => {
                    const item = object(entry);
                    return {
                      id: string(item.id),
                      scope:
                        item.scope === undefined ? [] : scopeList(item.scope),
                    };
                  }),
          },
        );
      case "conductor.briefs":
        return briefs.list(
          string(input.projectId),
          string(input.seshId),
          integer(input.planRevision),
        );
      case "conductor.brief.get":
        return briefs.get(string(input.projectId), string(input.briefId));
      case "conductor.brief.ready":
        return briefs.ready(
          string(input.projectId),
          string(input.seshId),
          integer(input.planRevision),
        );
      case "conductor.brief.claim":
        return briefs.claim(
          string(input.projectId),
          string(input.briefId),
          string(input.assignmentId),
        );
      case "conductor.brief.verify":
        return briefs.verify(string(input.projectId), string(input.briefId));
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
