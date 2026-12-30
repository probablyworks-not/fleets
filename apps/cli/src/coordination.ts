/**
 * The command surface for B5-01 through B5-04 and B5-09.
 *
 * Until this existed, each of those rows was a tested mechanism with no caller:
 * the modules were reachable from a unit test and from nothing else. These
 * commands are what make them part of the product's actual surface, so an
 * end-to-end exercise can drive them across real process boundaries through the
 * same journaled store every other command uses.
 *
 * What these commands still do not do: **none of them contacts a provider,
 * starts a run or touches a worktree.** Asking records a question, the merge
 * queue records an order and a gate, and usage records what a provider was
 * observed to report. Live dispatch stays blocked behind B2-08 and B2-10, and
 * nothing here works around that.
 */

import { randomUUID } from "node:crypto";
import {
  conductorHandoffs,
  conductorMerge,
  conductorRevisions,
  minimalRoleSelection,
  providerUsage,
  usageObserver,
} from "@flock/runtime";
import type { RevisedTask, UsageReport } from "@flock/runtime";
import {
  sqliteHandoffs,
  sqliteMerge,
  sqliteRevisions,
  sqliteUsage,
} from "@flock/store";
import type { DatabaseSync } from "node:sqlite";
import { array, boolean, choice, integer, object, string } from "./inputs.ts";

export const coordinationCommands = [
  "conductor.select",
  "handoff.ask",
  "handoff.answer",
  "handoff.get",
  "handoff.inbox",
  "handoff.chain",
  "handoff.cancel",
  "handoff.sweep",
  "merge.open",
  "merge.head",
  "merge.queue",
  "merge.list",
  "merge.next",
  "merge.begin",
  "merge.complete",
  "merge.reject",
  "merge.overlaps",
  "revision.assess",
  "revision.get",
  "revision.list",
  "usage.record",
  "usage.metrics",
  "usage.history",
  "usage.current",
] as const;

type CoordinationCommand = (typeof coordinationCommands)[number];

function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : string(value);
}

/** Null and absent are different: absent means "not given", null means "none". */
function nullableText(value: unknown): string | null {
  return value === undefined || value === null ? null : string(value);
}

/**
 * A count the provider reported, or null when it did not. Absent and null both
 * mean unreported; a present value must be a real count, and is never
 * defaulted to zero here or anywhere below.
 */
function nullableCount(value: unknown): number | null {
  return value === undefined || value === null ? null : integer(value);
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

export function coordinationDispatch(
  db: DatabaseSync,
  actor: string,
  command: CoordinationCommand,
  input: Record<string, unknown>,
): unknown {
  const clock = () => new Date();

  // B5-01 — the minimal selection for a template at a risk. Pure; it reads and
  // writes nothing, so it needs no store.
  if (command === "conductor.select") {
    return minimalRoleSelection({
      template: string(input.template),
      risk: choice(input.risk, ["low", "medium", "high"] as const),
      scopeByRole:
        input.scopeByRole === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(object(input.scopeByRole)).map(([role, scope]) => [
                role,
                scopeList(scope),
              ]),
            ),
    });
  }

  if (command.startsWith("handoff.")) {
    const handoffs = conductorHandoffs(sqliteHandoffs(db), randomUUID, clock);
    switch (command) {
      case "handoff.ask":
        return handoffs.ask({
          projectId: string(input.projectId),
          seshId: string(input.seshId),
          fromBriefId: string(input.fromBriefId),
          kind: choice(input.kind, [
            "clarify-goal",
            "design-decision",
            "verify-claim",
            "review-finding",
            "interface-decision",
          ] as const),
          question: string(input.question),
          parentHandoffId: optionalText(input.parentHandoffId) ?? null,
          ttlSeconds:
            input.ttlSeconds === undefined
              ? undefined
              : integer(input.ttlSeconds),
          idempotencyKey: string(input.idempotencyKey),
        });
      case "handoff.answer":
        return handoffs.answer({
          projectId: string(input.projectId),
          handoffId: string(input.handoffId),
          correlationId: string(input.correlationId),
          fromBriefId: string(input.fromBriefId),
          answer: string(input.answer),
        });
      case "handoff.get":
        return handoffs.get(string(input.projectId), string(input.handoffId));
      case "handoff.inbox":
        return handoffs.inbox(string(input.projectId), string(input.toRole));
      case "handoff.chain":
        return handoffs.chain(string(input.projectId), string(input.chainId));
      case "handoff.cancel":
        return handoffs.cancel(
          string(input.projectId),
          string(input.handoffId),
        );
      case "handoff.sweep":
        return {
          swept: handoffs.sweep(string(input.projectId), string(input.toRole)),
        };
    }
  }

  if (command.startsWith("merge.")) {
    const merge = conductorMerge(sqliteMerge(db), randomUUID, clock);
    switch (command) {
      case "merge.open":
        return merge.open(
          string(input.projectId),
          string(input.seshId),
          string(input.headDigest),
        );
      case "merge.head":
        return merge.head(string(input.projectId), string(input.seshId));
      case "merge.queue":
        return merge.queue({
          projectId: string(input.projectId),
          seshId: string(input.seshId),
          planRevision: integer(input.planRevision),
          briefId: string(input.briefId),
          taskId: string(input.taskId),
          candidateDigest: string(input.candidateDigest),
          baseDigest: string(input.baseDigest),
          scope: input.scope === undefined ? [] : scopeList(input.scope),
          dependsOn:
            input.dependsOn === undefined ? [] : array(input.dependsOn, string),
        });
      case "merge.list":
        return merge.list(string(input.projectId), string(input.seshId));
      case "merge.next":
        return merge.next(string(input.projectId), string(input.seshId));
      case "merge.begin":
        return merge.begin(string(input.projectId), string(input.mergeId));
      case "merge.complete":
        return merge.complete({
          projectId: string(input.projectId),
          mergeId: string(input.mergeId),
          integrationDigest: string(input.integrationDigest),
          recheckReceiptId: string(input.recheckReceiptId),
          recheckCandidateDigest: string(input.recheckCandidateDigest),
          // Stated by the caller, never assumed. There is deliberately no
          // default: a merge does not land because nobody said the check failed.
          recheckPassed: boolean(input.recheckPassed),
        });
      case "merge.reject":
        return merge.reject(
          string(input.projectId),
          string(input.mergeId),
          string(input.reason),
        );
      case "merge.overlaps":
        return merge.overlaps(string(input.projectId), string(input.seshId));
    }
  }

  if (command.startsWith("revision.")) {
    const revisions = conductorRevisions(
      sqliteRevisions(db),
      randomUUID,
      clock,
    );
    switch (command) {
      case "revision.assess":
        return revisions.assess({
          projectId: string(input.projectId),
          seshId: string(input.seshId),
          goalId: string(input.goalId),
          fromRevision: integer(input.fromRevision),
          toRevision: integer(input.toRevision),
          planRevision: integer(input.planRevision),
          tasks: array(input.tasks, (entry): RevisedTask => {
            const item = object(entry);
            return {
              taskId: string(item.taskId),
              goalId: string(item.goalId),
              goalRevision: integer(item.goalRevision),
              dependsOn:
                item.dependsOn === undefined
                  ? []
                  : array(item.dependsOn, string),
              inFlight:
                item.inFlight === undefined ? false : boolean(item.inFlight),
              merged: item.merged === undefined ? false : boolean(item.merged),
              approvedGoalRevision: nullableCount(item.approvedGoalRevision),
            };
          }),
        });
      case "revision.get":
        return revisions.get(
          string(input.projectId),
          string(input.seshId),
          string(input.goalId),
          integer(input.toRevision),
        );
      case "revision.list":
        return revisions.list(string(input.projectId), string(input.seshId));
    }
  }

  // B5-09. The recording path and the reading path are deliberately built from
  // different objects: a reader is handed `usageObserver`, which has no write
  // method at all, so "the observer remains read-only" holds at this boundary
  // too and not only inside the module.
  const store = sqliteUsage(db);
  switch (command) {
    case "usage.record": {
      const usage = providerUsage(store, randomUUID, clock);
      const report: UsageReport = {
        projectId: string(input.projectId),
        runId: string(input.runId),
        taskId: nullableText(input.taskId),
        attempt: integer(input.attempt),
        provider: choice(input.provider, ["claude", "codex"] as const),
        nativeThreadId: nullableText(input.nativeThreadId),
        nativeTurnId: string(input.nativeTurnId),
        // Unreported stays unreported all the way from the request.
        model: nullableText(input.model),
        effort: nullableText(input.effort),
        inputTokens: nullableCount(input.inputTokens),
        cachedInputTokens: nullableCount(input.cachedInputTokens),
        outputTokens: nullableCount(input.outputTokens),
        reasoningOutputTokens: nullableCount(input.reasoningOutputTokens),
        startedAt: nullableText(input.startedAt),
        endedAt: nullableText(input.endedAt),
      };
      void actor;
      return usage.record(report);
    }
    case "usage.metrics":
      return usageObserver(store).metrics(
        string(input.projectId),
        string(input.runId),
      );
    case "usage.history":
      return usageObserver(store).history(
        string(input.projectId),
        string(input.runId),
      );
    case "usage.current":
      return usageObserver(store).current(
        string(input.projectId),
        string(input.runId),
      );
  }
}
