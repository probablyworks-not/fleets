import { createHash } from "node:crypto";
import type { ProviderDriver } from "../provider/contract.ts";
import type { EffortLevel } from "../routing/contract.ts";

/**
 * Claude otherwise loads the person's own settings, whose allow rules answer
 * permission requests before anyone is asked. No user, project or local
 * settings, and only the MCP servers the server itself passes.
 */
export const claudeLaunchArgs = "--setting-sources= --strict-mcp-config";

/** The settings of a Flock-owned T3 server. */
export function nativeServerSettings() {
  return {
    workflowsEnabled: true,
    defaultRuntimeMode: "approval-required",
    enableProviderUpdateChecks: false,
    providerInstances: {
      claudeAgent: {
        driver: "claudeAgent",
        config: { launchArgs: claudeLaunchArgs },
      },
    },
  };
}

/**
 * Everything one launch will do. Its digest is what a person consents to, so a
 * change to any field, the prompt included, needs a new consent.
 */
export type NativeLaunch = Readonly<{
  version: 1;
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  runKey: string;
  goal: Readonly<{ goalId: string; revision: number }>;
  contract: Readonly<{ revision: number; digest: string }>;
  brief: Readonly<{ briefId: string; digest: string }> | null;
  repositoryRoot: string;
  baseCommit: string;
  worktreePath: string;
  branch: string;
  writeScope: readonly string[];
  environmentId: string;
  instanceId: string;
  driver: ProviderDriver;
  model: string;
  effort: EffortLevel;
  runtimeMode: "approval-required";
  /** The agent loads none of the person's own settings or connectors. */
  agentSettings: "isolated";
  timeoutMinutes: number;
  /** T3 retries a failed turn once, so this is the real turn bound. */
  maxProviderTurns: 2;
  workflowDigest: string;
  prompt: string;
}>;

export function launchDigest(launch: object): string {
  const sorted = Object.fromEntries(
    Object.entries(launch).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

export function effortOption(driver: ProviderDriver): string {
  return driver === "claude" ? "effort" : "reasoningEffort";
}

/** The task as the agent reads it. Built only from approved, current records. */
export function taskPrompt(
  input: Readonly<{
    goal: string;
    exclusions: readonly string[];
    taskId: string;
    role: string;
    expectedResult: string;
    criteria: readonly Readonly<{ id: string; expected: string }>[];
    readScope: readonly string[];
    writeScope: readonly string[];
  }>,
): string {
  const list = (values: readonly string[]) =>
    values.length ? values.map((value) => `- ${value}`).join("\n") : "- none";
  return [
    "You are working on one task in an isolated git worktree (your current directory).",
    `Goal:\n${input.goal}`,
    `Excluded from this goal:\n${list(input.exclusions)}`,
    `Task ${input.taskId} (role: ${input.role})\nExpected result: ${input.expectedResult}`,
    `Acceptance criteria:\n${list(input.criteria.map((c) => `${c.id}: ${c.expected}`))}`,
    `You may read:\n${list(input.readScope)}`,
    input.writeScope.length
      ? `You may change only:\n${list(input.writeScope)}`
      : "This task is read-only. Do not create, change or delete any file.",
    "Rules: stay inside this directory. Do not commit, push, install dependencies or contact external services. Finish by stating what you changed and what you checked.",
  ].join("\n\n");
}
