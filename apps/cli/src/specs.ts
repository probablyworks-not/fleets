import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { specService } from "@flock/domain";
import type {
  SpecChangeStatus,
  SpecDeltaInput,
  SpecScenarioInput,
} from "@flock/domain";
import { sqliteSpecs } from "@flock/store";
import { array, choice, integer, object, string } from "./inputs.ts";

export const specCommands = [
  "spec.define",
  "spec.get",
  "spec.list",
  "spec.history",
  "spec.render",
  "spec.verify",
  "spec.change.propose",
  "spec.change.get",
  "spec.change.list",
  "spec.change.decide",
  "spec.change.withdraw",
] as const;

const operations = ["add", "modify", "remove"] as const;
const statuses = [
  "proposed",
  "accepted",
  "rejected",
  "withdrawn",
] as const satisfies readonly SpecChangeStatus[];

function optional(value: unknown): string | null {
  return value === undefined || value === null ? null : string(value);
}

function scenarioOf(value: unknown): SpecScenarioInput {
  const input = object(value);
  return {
    name: string(input.name),
    whens: array(input.whens, string),
    thens: array(input.thens, string),
  };
}

function deltaOf(value: unknown): SpecDeltaInput {
  const input = object(value);
  return {
    operation: choice(input.operation, operations),
    requirementId: string(input.requirementId),
    statement: optional(input.statement),
    rationale: optional(input.rationale),
    contractId: optional(input.contractId),
    checkId: optional(input.checkId),
    expectedDigest: optional(input.expectedDigest),
    scenarios:
      input.scenarios === undefined ? [] : array(input.scenarios, scenarioOf),
    memoryId: optional(input.memoryId),
    memoryRevision:
      input.memoryRevision === undefined || input.memoryRevision === null
        ? null
        : integer(input.memoryRevision),
  };
}

export function specDispatch(
  db: DatabaseSync,
  actor: string,
  command: (typeof specCommands)[number],
  input: Record<string, unknown>,
): unknown {
  // The local headless CLI runs as the registered user. Authorization stays
  // injected so a future transport supplies its own policy.
  const service = specService(
    sqliteSpecs(db),
    () => true,
    () => new Date(),
    randomUUID,
  );
  const project = () => string(input.projectId);
  const specId = () => string(input.specId);
  const changeId = () => string(input.changeId);
  const version = () =>
    input.version === undefined ? undefined : integer(input.version);

  switch (command) {
    case "spec.define":
      return service.define(actor, project(), specId(), string(input.title));
    case "spec.get":
      return service.get(actor, project(), specId(), version());
    case "spec.list":
      return service.list(
        actor,
        project(),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? 50 : integer(input.limit),
      );
    case "spec.history":
      return service.history(actor, project(), specId());
    case "spec.render":
      return {
        markdown: service.render(actor, project(), specId(), version()),
      };
    case "spec.verify":
      return service.verify(actor, project(), specId(), version());
    case "spec.change.propose":
      return service.propose(actor, project(), specId(), {
        title: string(input.title),
        rationale: string(input.rationale),
        baseVersion:
          input.baseVersion === undefined
            ? undefined
            : integer(input.baseVersion),
        deltas: array(input.deltas, deltaOf),
      });
    case "spec.change.get":
      return service.changeView(actor, project(), changeId());
    case "spec.change.list":
      return service.changes(
        actor,
        project(),
        specId(),
        input.status === undefined ? null : choice(input.status, statuses),
        input.afterId === undefined ? "" : string(input.afterId),
        input.limit === undefined ? 50 : integer(input.limit),
      );
    case "spec.change.decide":
      return service.decide(
        actor,
        project(),
        changeId(),
        choice(input.decision, ["accepted", "rejected"] as const),
        string(input.digest),
        optional(input.reason),
      );
    case "spec.change.withdraw":
      return service.withdraw(
        actor,
        project(),
        changeId(),
        string(input.reason),
      );
  }
}
