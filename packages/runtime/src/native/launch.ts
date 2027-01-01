import { createHash } from "node:crypto";
import { roleContractSection } from "../conductor/role-contracts.ts";
import { roleCatalogue, type RoleId } from "../conductor/roles.ts";
import type { ProviderDriver } from "../provider/contract.ts";
import type { EffortLevel } from "../routing/contract.ts";

/**
 * Claude otherwise loads the person's own settings, whose allow rules answer
 * permission requests before anyone is asked. No user, project or local
 * settings, and only the MCP servers the server itself passes.
 */
export const claudeLaunchArgs = "--setting-sources= --strict-mcp-config";

/**
 * Codex keeps its settings, rules, instructions and sign-in under CODEX_HOME.
 * Flock gives it a home of its own, so none of the person's configuration,
 * MCP servers or execpolicy rules can answer a permission request. The person
 * signs in there once themselves; Flock never reads or copies a credential.
 */
export const codexConfigToml = `# Installed by Flock. Flock rewrites this file; do not edit it.
# approval_policy is not set here: the server passes it on every turn.
sandbox_mode = "read-only"
web_search = "disabled"
project_doc_max_bytes = 0
check_for_update_on_startup = false

[analytics]
enabled = false

[features]
apps = false
browser_use = false
browser_use_external = false
browser_use_full_cdp_access = false
computer_use = false
external_agent_memory_import = false
guardian_approval = false
hooks = false
image_generation = false
in_app_browser = false
in_app_local_automation = false
memories = false
multi_agent = false
plugin_sharing = false
plugins = false
remote_plugin = false
skill_mcp_dependency_install = false
tool_suggest = false
`;

/** The settings of a Flock-owned T3 server. */
export function nativeServerSettings(codexHome?: string) {
  return {
    workflowsEnabled: true,
    defaultRuntimeMode: "approval-required",
    enableProviderUpdateChecks: false,
    providerInstances: {
      claudeAgent: {
        driver: "claudeAgent",
        config: { launchArgs: claudeLaunchArgs },
      },
      ...(codexHome === undefined
        ? {}
        : { codex: { driver: "codex", config: { homePath: codexHome } } }),
    },
  };
}

/**
 * Everything one launch will do. Its digest is what a person consents to, so a
 * change to any field, the prompt included, needs a new consent.
 */
export type NativeLaunch = Readonly<{
  /** 2 when a named agent is launched; 1 is unchanged for every other run. */
  version: 1 | 2;
  /** Version 2 only. */
  agent?: Readonly<{
    agentId: string;
    revision: number;
    name: string;
    role: string;
  }>;
  /** The verified work this run starts from, when the task depends on any. */
  dependencies?: readonly Readonly<{
    taskId: string;
    runKey: string;
    head: string;
  }>[];
  /** The earlier run of this task whose failed work is being repaired. */
  repairOf?: Readonly<{ runKey: string; head: string }>;
  /** The checkout's commit, when `baseCommit` is built on top of it. */
  repositoryHead?: string;
  /** Messages included in what is sent, by id and body digest. */
  messages?: readonly Readonly<{ messageId: string; digest: string }>[];
  /**
   * Version 2 only: what is sent after `prompt`. References and digests, never
   * bodies, so the consent record does not keep a forgotten memory alive.
   */
  knowledge?: Readonly<{
    items: readonly Readonly<{
      memoryId: string;
      revision: number;
      revisionDigest: string;
      bodyDigest: string;
    }>[];
    omitted: number;
    sectionDigest: string;
    payloadDigest: string;
  }>;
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
    // CON-07: the role arrives as its declared contract, not as a bare word.
    // An unrecognised role still names itself rather than silently becoming a
    // generic engineer, because a wrong contract is worse than none.
    Object.hasOwn(roleCatalogue, input.role)
      ? `Task ${input.taskId}\n${roleContractSection(input.role as RoleId)}\nExpected result: ${input.expectedResult}`
      : `Task ${input.taskId} (role: ${input.role})\nExpected result: ${input.expectedResult}`,
    `Acceptance criteria:\n${list(input.criteria.map((c) => `${c.id}: ${c.expected}`))}`,
    `You may read:\n${list(input.readScope)}`,
    input.writeScope.length
      ? `You may change only:\n${list(input.writeScope)}`
      : "This task is read-only. Do not create, change or delete any file.",
    "Rules: stay inside this directory. Do not commit, push, install dependencies or contact external services. Finish by stating what you changed and what you checked.",
  ].join("\n\n");
}
