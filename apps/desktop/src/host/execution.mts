import { readRunView } from "./run-view.mts";
export { readRunView } from "./run-view.mts";
import { readWorktreeDiff, type WorktreeDiff } from "./worktree-diff.mts";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Result } from "./projects-fixture.mts";

export type TaskRef = {
  projectId: string;
  sessionId: string;
  planRevision: number;
  taskId: string;
};
export type LaunchOptions = {
  agentId?: string;
  runKey: string;
  instanceId: string;
  model: string;
  effort: "low" | "medium" | "high";
  timeoutMinutes: number;
};
export type ExecutionRequest = TaskRef &
  (
    | { action: "info" }
    | { action: "proof" }
    | { action: "prepare"; options: LaunchOptions }
    | { action: "start"; runKey: string; digest: string }
    | { action: "status"; runKey: string }
    | { action: "stop"; runKey: string }
    | { action: "reconcile"; runKey: string }
    | { action: "launch"; runKey: string }
    | { action: "diff"; runKey: string }
    | { action: "events"; runKey: string; afterSequence: number }
    | {
        action: "respond";
        runKey: string;
        requestId: string;
        decision: "accept" | "decline";
      }
  );
export type PreparedLaunch = {
  knowledge?: { section: string; items: unknown[]; omissions: unknown[] };
  digest: string;
  launch: {
    version: number;
    projectId: string;
    seshId: string;
    planRevision: number;
    taskId: string;
    runKey: string;
    instanceId: string;
    model: string;
    effort: string;
    timeoutMinutes: number;
    repositoryRoot: string;
    baseCommit: string;
    worktreePath: string;
    branch: string;
    writeScope: string[];
    prompt: string;
    maxProviderTurns: number;
    runtimeMode: string;
    [key: string]: unknown;
  };
};
export type RunView = {
  runKey: string;
  deadlineAt?: string | null;
  repositoryUnchanged?: boolean | null;
  worktreeUnreadable?: boolean | null;
  requestedModel?: string | null;
  observedModel?: string | null;
  isolatedSettings?: boolean | null;
  stage: string;
  attempt: string | null;
  reply: string | null;
  detail: string | null;
  approvals: {
    id: string;
    kind: string;
    detail: string | null;
    acceptable: boolean;
    expiresAt: string | null;
    detailTruncated: boolean;
  }[];
  changed: string[];
  outOfScope: string[];
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
    cachedInputTokens: number | null;
  } | null;
  threadId: string | null;
  verified: false;
};
export type RunEvent = {
  sequence: number;
  type: string;
  observedAt: string;
  summary: string;
};
export type ReceiptView = {
  id: string;
  status: string;
  candidate: string;
  contract: string;
  verifier: string;
  expected: string[];
  actual: string;
  endedAt: string;
};
export type ExecutionInfo = {
  persistent: boolean;
  commit: string | null;
  native: boolean;
  statePath: string;
  reason: string;
};
export type ExecutionReply =
  | WorktreeDiff
  | ExecutionInfo
  | PreparedLaunch
  | RunView
  | RunEvent[]
  | ReceiptView[]
  | { acknowledged: true }
  | { prepared: PreparedLaunch; submitted: boolean };
export type ExecutionCommand = (
  operation: string,
  input: object,
) => Promise<Result<unknown>>;
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const str = (v: unknown, max = 4096): v is string =>
  typeof v === "string" && v.length <= max;
const uuid = (v: unknown): v is string =>
  str(v, 36) && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const key = (v: unknown): v is string =>
  str(v, 64) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v);
const digest = (v: unknown): v is string =>
  str(v, 64) && /^[a-f0-9]{64}$/.test(v);
const list = (v: unknown, max = 200): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((x) => str(x));
const fail = (code: string, message: string): Result<never> => ({
  ok: false,
  error: { code, message },
});
const ok = <T,>(result: T): Result<T> => ({ ok: true, result });
const invalid = () =>
  fail("invalid_input", "Invalid scoped execution request.");
const protocol = () =>
  fail(
    "unsupported_schema",
    "Backend result does not match desktop execution v1.",
  );
const same = (a: TaskRef, b: TaskRef) =>
  a.projectId === b.projectId &&
  a.sessionId === b.sessionId &&
  a.planRevision === b.planRevision &&
  a.taskId === b.taskId;
export function decodeExecutionRequest(
  value: unknown,
): ExecutionRequest | undefined {
  const r = obj(value);
  if (
    !r ||
    !uuid(r.projectId) ||
    !uuid(r.sessionId) ||
    !Number.isSafeInteger(r.planRevision) ||
    Number(r.planRevision) < 1 ||
    Number(r.planRevision) > 1000000 ||
    !key(r.taskId)
  )
    return;
  const shared = ["projectId", "sessionId", "planRevision", "taskId", "action"];
  const extras: Record<string, string[]> = {
    info: [],
    proof: [],
    prepare: ["options"],
    start: ["runKey", "digest"],
    status: ["runKey"],
    stop: ["runKey"],
    reconcile: ["runKey"],
    launch: ["runKey"],
    diff: ["runKey"],
    events: ["runKey", "afterSequence"],
    respond: ["runKey", "requestId", "decision"],
  };
  if (
    !str(r.action) ||
    !Object.hasOwn(extras, r.action) ||
    Object.keys(r).some(
      (k) => ![...shared, ...extras[r.action as string]].includes(k),
    )
  )
    return;
  if (!["info", "proof", "prepare"].includes(r.action) && !key(r.runKey))
    return;
  if (r.action === "start" && !digest(r.digest)) return;
  if (
    r.action === "events" &&
    (!Number.isSafeInteger(r.afterSequence) || Number(r.afterSequence) < 0)
  )
    return;
  if (
    r.action === "respond" &&
    (!str(r.requestId, 256) ||
      !r.requestId ||
      !["accept", "decline"].includes(String(r.decision)))
  )
    return;
  if (r.action === "prepare") {
    const o = obj(r.options);
    if (
      !o ||
      Object.keys(o)
        .filter((k) => k !== "agentId")
        .sort()
        .join(",") !== "effort,instanceId,model,runKey,timeoutMinutes" ||
      (o.agentId !== undefined && !uuid(o.agentId)) ||
      !key(o.runKey) ||
      !str(o.instanceId, 256) ||
      !o.instanceId ||
      !str(o.model, 256) ||
      !o.model ||
      !["low", "medium", "high"].includes(String(o.effort)) ||
      !Number.isInteger(o.timeoutMinutes) ||
      Number(o.timeoutMinutes) < 1 ||
      Number(o.timeoutMinutes) > 60
    )
      return;
  }
  return r as ExecutionRequest;
}
export function createExecutionBridge(
  state: string,
  info: ExecutionInfo,
  command: ExecutionCommand,
) {
  type Binding = {
    ref: TaskRef;
    options: LaunchOptions;
    prepared: PreparedLaunch;
    started: boolean;
  };
  const file = join(state, "desktop-launches.json");
  let bindings: Record<string, Binding> = {};
  if (existsSync(file)) {
    if (lstatSync(file).isSymbolicLink()) throw Error("Aliased launch journal");
    bindings = JSON.parse(readFileSync(file, "utf8"));
  }
  function save() {
    const temp = file + ".tmp";
    writeFileSync(temp, JSON.stringify(bindings), { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
  }
  return async (value: unknown): Promise<Result<ExecutionReply>> => {
    const r = decodeExecutionRequest(value);
    if (!r) return invalid();
    if (r.action === "info") return ok(info);
    const scope = {
      projectId: r.projectId,
      seshId: r.sessionId,
      planRevision: r.planRevision,
      taskId: r.taskId,
    };
    const p = await command("plan.get", {
      projectId: r.projectId,
      seshId: r.sessionId,
      revision: r.planRevision,
    });
    if (!p.ok) return p;
    const plan = obj(p.result),
      contract = obj(plan?.contract);
    if (
      plan?.seshId !== r.sessionId ||
      plan?.revision !== r.planRevision ||
      !Array.isArray(contract?.tasks) ||
      !contract.tasks.some((t: unknown) => obj(t)?.id === r.taskId)
    )
      return invalid();
    if (r.action === "proof") {
      const result = await command("verification.history", scope);
      if (!result.ok) return result;
      if (!Array.isArray(result.result) || result.result.length > 1000)
        return protocol();
      const views: ReceiptView[] = [];
      for (const v of result.result) {
        const e = obj(v),
          b = obj(e?.binding),
          bs = obj(b?.scope),
          c = obj(b?.contract);
        if (
          !e ||
          !b ||
          !bs ||
          bs.projectId !== r.projectId ||
          bs.seshId !== r.sessionId ||
          bs.planRevision !== r.planRevision ||
          bs.taskId !== r.taskId ||
          !str(e.id, 256) ||
          !str(e.status, 32) ||
          !digest(e.candidateDigest) ||
          !digest(c?.digest) ||
          !str(e.verifier, 256) ||
          !list(e.expected) ||
          !str(e.actual, 20000) ||
          !str(e.endedAt, 64)
        )
          return protocol();
        views.push({
          id: e.id,
          status: e.status,
          candidate: e.candidateDigest,
          contract: c.digest,
          verifier: e.verifier,
          expected: e.expected,
          actual: e.actual,
          endedAt: e.endedAt,
        });
      }
      return ok(views);
    }
    if (!info.native) return fail("unsupported", info.reason);
    const slot =
      r.projectId +
      ":" +
      (r.action === "prepare" ? r.options.runKey : r.runKey);
    if (r.action === "prepare") {
      if (bindings[slot]?.started)
        return fail(
          "invalid_state",
          "Run key already submitted. Inspect or reconcile it.",
        );
      const response = await command("run.prepare", { ...scope, ...r.options });
      if (!response.ok) return response;
      const v = obj(response.result),
        l = obj(v?.launch);
      const fields = [
        "version",
        "projectId",
        "seshId",
        "planRevision",
        "taskId",
        "runKey",
        "goal",
        "contract",
        "brief",
        "repositoryRoot",
        "baseCommit",
        "worktreePath",
        "branch",
        "writeScope",
        "environmentId",
        "instanceId",
        "driver",
        "model",
        "effort",
        "runtimeMode",
        "agentSettings",
        "timeoutMinutes",
        "maxProviderTurns",
        "workflowDigest",
        "prompt",
      ];
      if (l?.version === 2) {
        if (!r.options.agentId || !uuid(r.options.agentId)) return protocol();
        fields.push("agent", "knowledge");
        for (const optional of [
          "dependencies",
          "repositoryHead",
          "repairOf",
          "messages",
        ])
          if (Object.hasOwn(l, optional)) fields.push(optional);
        const agent = obj(l.agent),
          knowledge = obj(l.knowledge),
          contents = obj(v?.knowledge);
        if (
          !agent ||
          agent.agentId !== r.options.agentId ||
          !Number.isSafeInteger(agent.revision) ||
          !str(agent.name, 64) ||
          !str(agent.role, 64) ||
          !knowledge ||
          !digest(knowledge.sectionDigest) ||
          !digest(knowledge.payloadDigest) ||
          !Array.isArray(knowledge.items) ||
          knowledge.items.length > 200 ||
          !Number.isSafeInteger(knowledge.omitted) ||
          !contents ||
          !str(contents.section, 128000) ||
          !Array.isArray(contents.items) ||
          !Array.isArray(contents.omissions) ||
          createHash("sha256")
            .update([l.prompt, contents.section].filter(Boolean).join("\n\n"))
            .digest("hex") !== knowledge.payloadDigest
        )
          return protocol();
        if (
          l.dependencies !== undefined &&
          (!Array.isArray(l.dependencies) ||
            l.dependencies.length > 100 ||
            l.dependencies.some((d) => {
              const dependency = obj(d);
              return (
                !dependency ||
                !key(dependency.taskId) ||
                !key(dependency.runKey) ||
                !str(dependency.head, 64)
              );
            }))
        )
          return protocol();
        if (
          l.messages !== undefined &&
          (!Array.isArray(l.messages) ||
            l.messages.length > 200 ||
            l.messages.some((m) => {
              const message = obj(m);
              return (
                !message || !uuid(message.messageId) || !digest(message.digest)
              );
            }))
        )
          return protocol();
      }
      const goal = obj(l?.goal),
        acceptance = obj(l?.contract),
        brief = obj(l?.brief);
      const revision = (v: unknown) =>
        Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 1000000;
      if (
        !l ||
        Object.keys(l).sort().join(",") !== fields.sort().join(",") ||
        !goal ||
        Object.keys(goal).sort().join(",") !== "goalId,revision" ||
        !uuid(goal.goalId) ||
        !revision(goal.revision) ||
        !acceptance ||
        Object.keys(acceptance).sort().join(",") !== "digest,revision" ||
        !revision(acceptance.revision) ||
        !digest(acceptance.digest) ||
        !(
          l.brief === null ||
          (brief &&
            Object.keys(brief).sort().join(",") === "briefId,digest" &&
            uuid(brief.briefId) &&
            digest(brief.digest))
        ) ||
        !str(l.environmentId, 256) ||
        !l.environmentId ||
        !["claude", "codex"].includes(String(l.driver)) ||
        !digest(l.workflowDigest)
      )
        return protocol();

      if (
        !v ||
        !digest(v.digest) ||
        !l ||
        !(
          (l.version === 1 && !r.options.agentId) ||
          (l.version === 2 && r.options.agentId)
        ) ||
        l.projectId !== r.projectId ||
        l.seshId !== r.sessionId ||
        l.planRevision !== r.planRevision ||
        l.taskId !== r.taskId ||
        l.runKey !== r.options.runKey ||
        l.instanceId !== r.options.instanceId ||
        l.model !== r.options.model ||
        l.effort !== r.options.effort ||
        l.timeoutMinutes !== r.options.timeoutMinutes ||
        l.runtimeMode !== "approval-required" ||
        l.agentSettings !== "isolated" ||
        l.maxProviderTurns !== 2 ||
        !list(l.writeScope) ||
        !str(l.prompt, 40000) ||
        !str(l.repositoryRoot) ||
        !str(l.baseCommit) ||
        !str(l.worktreePath) ||
        !str(l.branch)
      )
        return protocol();
      const preimage = Object.fromEntries(
        Object.entries(l).sort(([a], [b]) => (a < b ? -1 : 1)),
      );
      if (
        createHash("sha256").update(JSON.stringify(preimage)).digest("hex") !==
        v.digest
      )
        return protocol();
      const prepared = v as PreparedLaunch;
      bindings[slot] = {
        ref: {
          projectId: r.projectId,
          sessionId: r.sessionId,
          planRevision: r.planRevision,
          taskId: r.taskId,
        },
        options: r.options,
        prepared,
        started: false,
      };
      save();
      return ok(prepared);
    }
    const binding = bindings[slot];
    if (!binding || !same(binding.ref, r))
      return fail(
        "outside_scope",
        "Run is not bound to this Session and task.",
      );
    if (r.action === "launch")
      return ok({ prepared: binding.prepared, submitted: binding.started });
    const ref = { projectId: r.projectId, runKey: r.runKey };
    if (r.action === "start") {
      if (binding.started || r.digest !== binding.prepared.digest)
        return fail(
          "stale_revision",
          "Launch was changed or submitted. Read status or reconcile; do not start again.",
        );
      binding.started = true;
      save(); // Intent before effect; transport loss never enables a second Start.
      const response = await command("run.start", {
        ...scope,
        ...binding.options,
        approvedDigest: r.digest,
      });
      if (!response.ok) return response;
      const ack = obj(response.result);
      return ack?.runKey === r.runKey &&
        ack?.digest === r.digest &&
        typeof ack?.dispatched === "boolean"
        ? ok({ acknowledged: true })
        : protocol();
    }
    if (r.action === "diff") {
      const result = await command("run.status", ref);
      if (!result.ok) return result;
      const row = obj(result.result);
      if (row?.worktreePath !== binding.prepared.launch.worktreePath)
        return protocol();
      try {
        return ok(
          await readWorktreeDiff(
            state,
            binding.prepared.launch.worktreePath,
            binding.prepared.launch.baseCommit,
          ),
        );
      } catch {
        return fail(
          "invalid_state",
          "Could not read the exact launch worktree diff. Nothing outside its scope was read.",
        );
      }
    }
    if (r.action === "status" || r.action === "reconcile") {
      const response = await command(
        r.action === "status" ? "run.status" : "run.reconcile",
        ref,
      );
      if (!response.ok) return response;
      const view = readRunView(response.result, r.runKey);
      return view ? ok(view) : protocol();
    }
    if (r.action === "events") {
      const result = await command("run.events", {
        ...ref,
        afterSequence: r.afterSequence,
        limit: 200,
      });
      if (!result.ok) return result;
      if (!Array.isArray(result.result) || result.result.length > 200)
        return protocol();
      let last = r.afterSequence;
      const events: RunEvent[] = [];
      for (const raw of result.result) {
        const e = obj(raw);
        if (
          !e ||
          !Number.isSafeInteger(e.sequence) ||
          Number(e.sequence) <= last ||
          !str(e.type, 128) ||
          !str(e.observedAt, 64)
        )
          return protocol();
        last = Number(e.sequence);
        const payload = obj(e.payload);
        const summary = [
          "stage",
          "step",
          "requestId",
          "decision",
          "threadId",
          "runId",
        ]
          .map((k) => (str(payload?.[k], 256) ? k + ": " + payload[k] : ""))
          .filter(Boolean)
          .join(" · ");
        events.push({
          sequence: last,
          type: e.type,
          observedAt: e.observedAt,
          summary,
        });
      }
      return ok(events);
    }
    const response =
      r.action === "stop"
        ? await command("run.stop", {
            ...ref,
            reason: "Explicit desktop stop request",
          })
        : await command("run.respond", {
            ...ref,
            requestId: r.requestId,
            decision: r.decision,
          });
    if (!response.ok) return response;
    if (r.action === "stop")
      return readRunView(response.result, r.runKey)
        ? ok({ acknowledged: true })
        : protocol();
    const decision = obj(response.result);
    return decision?.runKey === r.runKey &&
      decision?.requestId === r.requestId &&
      decision?.decision === r.decision
      ? ok({ acknowledged: true })
      : protocol();
  };
}
