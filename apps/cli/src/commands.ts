import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import {
  acceptanceService,
  planService,
  projectService,
  seshService,
} from "@flock/domain";
import type {
  ArtifactRef,
  Criterion,
  GoalContent,
  PlanContract,
  TaskObservation,
} from "@flock/domain";
import { inspectRepository } from "@flock/integrations";
import {
  immediateTransaction,
  sqliteAcceptance,
  sqliteArtifacts,
  sqliteCommandJournal,
  sqlitePlans,
  sqliteProjects,
  sqliteSeshes,
} from "@flock/store";
import type { DatabaseSync } from "node:sqlite";
import {
  array,
  boolean,
  choice,
  integer,
  object,
  string,
  CliError,
} from "./inputs.ts";

import { verificationCommands, verificationDispatch } from "./verification.ts";

import { memoryCommands, memoryDispatch } from "./memory.ts";

import { contextCommands, contextDispatch } from "./context.ts";

import { specCommands, specDispatch } from "./specs.ts";

import { nativeCapabilities } from "./native-capabilities.ts";

import { nativeRunCommands, nativeRunDispatch } from "./native-run.ts";

import { hostCommands, hostDispatch } from "./host.ts";

import { agentCommands, agentDispatch } from "./agents.ts";

import { messageCommands, messageDispatch } from "./messages.ts";

import { teamCommands, teamDispatch } from "./team.ts";
import { atlasCommands, atlasDispatch } from "./atlas.ts";

import { adviseCommands, adviseDispatch } from "./advise.ts";
import {
  conductorChatCommands,
  conductorChatDispatch,
} from "./conductor-chat.ts";
import { conductorRunCommands, conductorRunDispatch } from "./conductor-run.ts";

import { conductorCommands, conductorDispatch } from "./conductor.ts";

import { coordinationCommands, coordinationDispatch } from "./coordination.ts";

export const commands = [
  "runtime.capabilities",
  ...verificationCommands,
  ...memoryCommands,
  ...contextCommands,
  ...specCommands,
  ...conductorCommands,
  ...coordinationCommands,
  ...nativeRunCommands,
  ...hostCommands,
  ...agentCommands,
  ...messageCommands,
  ...teamCommands,
  ...atlasCommands,
  ...adviseCommands,
  ...conductorChatCommands,
  ...conductorRunCommands,
  "init",
  "project.register",
  "project.get",
  "project.list",
  "project.inspect",
  "sesh.register",
  "sesh.get",
  "sesh.list",
  "sesh.cancel",
  "sesh.reopen",
  "goal.add",
  "goal.revise",
  "goal.list",
  "goal.history",
  "plan.propose",
  "plan.get",
  "plan.heads",
  "plan.ready",
  "artifact.put",
  "artifact.put-file",
  "artifact.open",
  "artifact.list",
  "acceptance.propose",
  "acceptance.get",
  "acceptance.decide",
  "acceptance.required",
  "event.list",
  "event.pending",
  "event.acknowledge",
  "event.project",
  "projection.get",
] as const;
type Command = (typeof commands)[number];

function goalContent(input: Record<string, unknown>): GoalContent {
  return {
    intent: string(input.intent),
    examples:
      input.examples === undefined ? undefined : array(input.examples, string),
    exclusions:
      input.exclusions === undefined
        ? undefined
        : array(input.exclusions, string),
  };
}

function scopeEntry(value: unknown) {
  const item = object(value);
  return {
    path: string(item.path),
    access: choice(item.access, ["read", "write"] as const),
  };
}

function planContract(value: unknown): PlanContract {
  const input = object(value);
  return {
    scope: array(input.scope, scopeEntry),
    tasks: array(input.tasks, (raw) => {
      const task = object(raw);
      return {
        id: string(task.id),
        role: string(task.role),
        goalId: string(task.goalId),
        goalRevision: integer(task.goalRevision),
        expectedResult: string(task.expectedResult),
        risk: choice(task.risk, ["low", "medium", "high"] as const),
        scope: array(task.scope, scopeEntry),
        dependsOn: array(task.dependsOn, string),
      };
    }),
  };
}

function reference(input: Record<string, unknown>) {
  return { revision: integer(input.revision), digest: string(input.digest) };
}

function criterion(value: unknown): Criterion {
  const item = object(value);
  const check = object(item.check);
  const definition = object(check.definition);
  const ref: ArtifactRef = {
    artifactId: string(definition.artifactId),
    ...reference(definition),
  };
  return {
    id: string(item.id),
    expected: string(item.expected),
    required: boolean(item.required),
    weightBps: integer(item.weightBps),
    check: {
      id: string(check.id),
      version: integer(check.version),
      definition: ref,
    },
  };
}

export function dispatch(
  db: DatabaseSync,
  objects: string,
  memoryObjects: string,
  actor: string,
  command: Command,
  input: Record<string, unknown>,
): unknown {
  if (command === "runtime.capabilities") return nativeCapabilities(db, input);
  if ((nativeRunCommands as readonly string[]).includes(command))
    return nativeRunDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof nativeRunCommands)[number],
      input,
    );
  if ((hostCommands as readonly string[]).includes(command))
    return hostDispatch(
      db,
      dirname(objects),
      command as (typeof hostCommands)[number],
      input,
    );
  if ((agentCommands as readonly string[]).includes(command))
    return agentDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof agentCommands)[number],
      input,
    );
  if ((messageCommands as readonly string[]).includes(command))
    return messageDispatch(
      db,
      actor,
      command as (typeof messageCommands)[number],
      input,
    );
  if ((teamCommands as readonly string[]).includes(command))
    return teamDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof teamCommands)[number],
      input,
    );
  if ((atlasCommands as readonly string[]).includes(command))
    return atlasDispatch(
      db,
      memoryObjects,
      actor,
      command as (typeof atlasCommands)[number],
      input,
    );
  if ((adviseCommands as readonly string[]).includes(command))
    return adviseDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof adviseCommands)[number],
      input,
    );
  if ((conductorChatCommands as readonly string[]).includes(command))
    return conductorChatDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof conductorChatCommands)[number],
      input,
    );
  if ((conductorRunCommands as readonly string[]).includes(command))
    return conductorRunDispatch(
      db,
      dirname(objects),
      actor,
      command as (typeof conductorRunCommands)[number],
      input,
    );
  if ((verificationCommands as readonly string[]).includes(command))
    return verificationDispatch(
      db,
      objects,
      actor,
      command as (typeof verificationCommands)[number],
      input,
    );
  if ((memoryCommands as readonly string[]).includes(command))
    return memoryDispatch(
      db,
      memoryObjects,
      actor,
      command as (typeof memoryCommands)[number],
      input,
    );
  if ((contextCommands as readonly string[]).includes(command))
    return contextDispatch(
      db,
      memoryObjects,
      actor,
      command as (typeof contextCommands)[number],
      input,
    );
  if ((conductorCommands as readonly string[]).includes(command))
    return conductorDispatch(
      db,
      memoryObjects,
      actor,
      command as (typeof conductorCommands)[number],
      input,
    );
  if ((coordinationCommands as readonly string[]).includes(command))
    return coordinationDispatch(
      db,
      actor,
      command as (typeof coordinationCommands)[number],
      input,
    );
  if ((specCommands as readonly string[]).includes(command))
    return specDispatch(
      db,
      actor,
      command as (typeof specCommands)[number],
      input,
    );
  const clock = () => new Date();
  const project = () => string(input.projectId);
  const sesh = () => string(input.seshId);
  const scope = () => ({ projectId: project(), seshId: sesh() });
  const task = () => ({
    ...scope(),
    planRevision: integer(input.planRevision),
    taskId: string(input.taskId),
  });
  const afterId = () =>
    input.afterId === undefined ? undefined : string(input.afterId);
  const limit = () =>
    input.limit === undefined ? undefined : integer(input.limit);

  if (command.startsWith("project.")) {
    const service = projectService(
      sqliteProjects(db),
      inspectRepository,
      randomUUID,
    );
    switch (command) {
      case "project.register":
        return service.register(string(input.root));
      case "project.get":
        return service.get(project()) ?? null;
      case "project.list":
        return service.list();
      case "project.inspect":
        return service.inspect(project(), string(input.root), {
          requireClean:
            input.requireClean === undefined
              ? false
              : boolean(input.requireClean),
        });
    }
  }

  if (
    command === "sesh.register" ||
    command === "sesh.cancel" ||
    command === "sesh.reopen"
  ) {
    const idempotencyKey = string(input.idempotencyKey);
    const metadata = {
      projectId: project(),
      idempotencyKey,
      actor,
      correlationId:
        input.correlationId === undefined
          ? idempotencyKey
          : string(input.correlationId),
    };
    return sqliteCommandJournal(db, clock, randomUUID).execute(
      command === "sesh.register"
        ? { ...metadata, type: command, title: string(input.title) }
        : {
            ...metadata,
            type: command,
            seshId: sesh(),
            expectedVersion: integer(input.expectedVersion),
          },
    );
  }
  if (command.startsWith("sesh.") || command.startsWith("goal.")) {
    const service = seshService(sqliteSeshes(db), randomUUID, clock);
    switch (command) {
      case "sesh.get":
        return service.get(project(), sesh());
      case "sesh.list":
        return service.list(project(), afterId(), limit());
      case "goal.add":
        return service.addGoal(project(), sesh(), goalContent(input));
      case "goal.revise":
        return service.reviseGoal(
          project(),
          sesh(),
          string(input.goalId),
          integer(input.expectedRevision),
          goalContent(input),
        );
      case "goal.list":
        return service.listGoals(project(), sesh(), afterId(), limit());
      case "goal.history":
        return service.listRevisions(
          project(),
          sesh(),
          string(input.goalId),
          input.afterRevision === undefined
            ? undefined
            : integer(input.afterRevision),
          limit(),
        );
    }
  }

  if (command === "plan.heads") {
    const scope = { projectId: project(), seshId: sesh() };
    const records = sqliteAcceptance(db);
    // One transaction, so the plan and every task head are from one moment.
    return immediateTransaction(db, () => {
      if (records.sesh({ ...scope } as never)?.projectId !== scope.projectId)
        throw new CliError("not_found", "Session not found in project");
      const plan = records.latestPlan(scope.seshId);
      return {
        plan: plan ?? null,
        tasks: (plan?.contract.tasks ?? []).map((task) => {
          const at = {
            ...scope,
            planRevision: plan!.revision,
            taskId: task.id,
          };
          const goal = records.latestGoal(scope.seshId, task.goalId);
          const contract = records.latest(at);
          return {
            taskId: task.id,
            // False once the goal moved on: the plan needs revising.
            goalCurrent: goal?.revision === task.goalRevision,
            acceptance: contract
              ? {
                  revision: contract.revision,
                  digest: contract.digest,
                  decision: records.approval(at, contract)?.decision ?? null,
                }
              : null,
          };
        }),
      };
    });
  }

  if (command.startsWith("plan.")) {
    const service = planService(sqlitePlans(db), clock);
    switch (command) {
      case "plan.propose":
        return service.propose(
          project(),
          sesh(),
          integer(input.expectedRevision),
          planContract(input.contract),
        );
      case "plan.get":
        return service.get(project(), sesh(), integer(input.revision));
      case "plan.ready":
        return service.ready(project(), sesh(), {
          seshId: sesh(),
          planRevision: integer(input.planRevision),
          tasks: array(input.tasks, (value): TaskObservation => {
            const item = object(value);
            return {
              taskId: string(item.taskId),
              status: choice(item.status, [
                "pending",
                "running",
                "verified",
                "blocked",
                "failed",
                "canceled",
              ] as const),
            };
          }),
        });
    }
  }

  if (command.startsWith("artifact.")) {
    const store = sqliteArtifacts(db, objects, clock, inspectRepository);
    if (command === "artifact.put" || command === "artifact.put-file") {
      const write = {
        artifactId: string(input.artifactId),
        expectedRevision: integer(input.expectedRevision),
        kind: string(input.kind),
        author: actor,
      };
      return command === "artifact.put-file"
        ? store.putFile(scope(), write, string(input.path))
        : store.put(
            scope(),
            write,
            Buffer.from(
              typeof input.text === "string" ? input.text : string(input.text),
              "utf8",
            ),
          );
    }
    if (command === "artifact.list")
      return store.list(scope(), afterId(), limit());
    if (command === "artifact.open") {
      const outcome = store.open(
        scope(),
        string(input.artifactId),
        integer(input.revision),
      );
      return {
        revision: outcome.revision,
        bytesBase64: outcome.bytes.toString("base64"),
      };
    }
  }

  if (command.startsWith("acceptance.")) {
    // State is private to the current OS user. CLI callers cannot supply an actor string.
    const service = acceptanceService(
      sqliteAcceptance(db),
      (principal) => principal === actor,
      clock,
    );
    switch (command) {
      case "acceptance.propose":
        return service.propose(
          task(),
          actor,
          integer(input.expectedRevision),
          array(input.criteria, criterion),
        );
      case "acceptance.get":
        return service.get(task(), integer(input.revision));
      case "acceptance.decide":
        return service.decide(
          task(),
          reference(input),
          actor,
          choice(input.decision, ["approved", "declined"] as const),
        );
      case "acceptance.required":
        return service.requiredChecks(task(), reference(input));
    }
  }

  const journal = sqliteCommandJournal(db, clock, randomUUID);
  switch (command) {
    case "event.list":
      return journal.eventsSince(
        project(),
        input.afterSequence === undefined
          ? undefined
          : integer(input.afterSequence),
        limit(),
      );
    case "event.pending":
      return journal.pending(project(), limit());
    case "event.acknowledge":
      return journal.acknowledge(project(), string(input.eventId));
    case "event.project":
      return journal.project(project(), string(input.eventId));
    case "projection.get":
      return journal.getProjection(project(), sesh()) ?? null;
    default:
      throw new Error("No handler for command");
  }
}
