import type { Result } from "./projects-fixture.mts";
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
export type CoreRequest = {
  projectId: string;
  sessionId?: string;
  operation: CoreOperation;
  input: Record<string, Json>;
};
// Explicit transport allowlist. No shell, raw database, auth, release or global settings operations.
export const coreFields = {
  "agent.capabilities": "",
  "agent.list": "",
  "agent.get": "agentId",
  "agent.create":
    "name role provider instanceId model effort permission idempotencyKey",
  "agent.update":
    "name role provider instanceId model effort permission agentId expectedRevision idempotencyKey status",
  "agent.disable": "agentId expectedRevision idempotencyKey",
  "session.member.list": "",
  "session.member.add": "agentId idempotencyKey",
  "session.member.remove": "agentId idempotencyKey",
  "task.assignments": "planRevision",
  "task.assign": "planRevision taskId agentId idempotencyKey",
  "plan.heads": "",
  "candidate.capture": "planRevision taskId artifactId expectedRevision runKey",
  "verification.history": "planRevision taskId",
  "verification.run":
    "planRevision taskId candidate criterionId trustedFixture",
  "verification.gate": "planRevision taskId candidate",
  "repair.request": "planRevision taskId failureReceipt",
  "run.list": "",
  "run.status": "runKey",
  "run.respond": "runKey requestId decision",
  "run.stop": "runKey reason",
  "run.reconcile": "runKey",
  "team.prepare":
    "planRevision executeCandidateChecks timeoutMinutes maxRepairs",
  "team.authorize":
    "planRevision executeCandidateChecks timeoutMinutes maxRepairs approvedDigest idempotencyKey",
  "team.advance": "grantId",
  "team.status": "grantId",
  "team.stop": "grantId",
  "message.list": "afterSequence limit",
  "message.send": "agentId body kind replyTo idempotencyKey",
  "context.delivery.list": "runKey adviceKey limit",
  "conductor.chat.get": "",
  "conductor.chat.send": "text instanceId model effort idempotencyKey",
  "conductor.chat.status": "",
  "conductor.chat.stop": "",
  "conductor.chat.ticket": "turnKey index",
  "conductor.team.propose": "seshId instanceId model effort idempotencyKey",
  "conductor.team.start": "turnKey digest",
  "conductor.team.advance": "turnKey",
  "conductor.team.stop": "turnKey",
  "conductor.context": "",
  "conductor.propose":
    "intent examples exclusions title contextId contextDigest advice authorizedScope idempotencyKey",
  "conductor.advise.prepare":
    "adviceKey intent contextId instanceId model effort includeKnowledge examples exclusions authorizedScope",
  "conductor.advise.start":
    "adviceKey intent contextId instanceId model effort includeKnowledge examples exclusions authorizedScope approvedDigest",
  "conductor.advise.status": "adviceKey",
  "conductor.advise.stop": "adviceKey reason",
  "atlas.snapshot": "",
  "atlas.build": "roots",
  "atlas.neighbourhood": "path depth limit",
  "atlas.search": "lens query status limit",
  "atlas.entry": "memoryId",
  "atlas.freshness": "",
  "atlas.propose": "idempotencyKey entry",
  "atlas.revise": "memoryId expectedRevision entry",
  "memory.list": "scope afterId limit",
  "memory.effective": "scope afterId limit",
  "memory.get": "scope memoryId",
  "memory.history": "scope memoryId",
  "memory.render": "scope memoryId",
  "memory.propose": "scope kind proposal",
  "memory.revise": "scope memoryId expectedRevision proposal",
  "memory.decide": "scope memoryId revision decision digest reason",
  "memory.revoke": "scope memoryId expectedRevision reason",
  "memory.forget": "scope memoryId reason",
} as const;
export type CoreOperation = keyof typeof coreFields;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function boundedJson(v: unknown, depth = 0): v is Json {
  if (depth > 16) return false;
  if (v === null || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") return v.length <= 128000;
  if (Array.isArray(v))
    return v.length <= 2000 && v.every((x) => boundedJson(x, depth + 1));
  return (
    object(v) &&
    Object.keys(v).length <= 100 &&
    Object.entries(v).every(
      ([k, x]) =>
        !["__proto__", "constructor", "prototype"].includes(k) &&
        boundedJson(x, depth + 1),
    )
  );
}
const sessionOperations =
  /^(session\.|task\.|plan\.|team\.|message\.|candidate\.|verification\.|repair\.)/;
export function decodeCoreRequest(v: unknown): CoreRequest | undefined {
  if (
    !object(v) ||
    Object.keys(v).some(
      (k) => !["projectId", "sessionId", "operation", "input"].includes(k),
    ) ||
    !id(v.projectId) ||
    (v.sessionId !== undefined && !id(v.sessionId)) ||
    typeof v.operation !== "string" ||
    !Object.hasOwn(coreFields, v.operation) ||
    !object(v.input) ||
    !boundedJson(v.input) ||
    JSON.stringify(v.input).length > 160000
  )
    return;
  const operation = v.operation as CoreOperation;
  if (sessionOperations.test(operation) && !id(v.sessionId)) return;
  const fields = coreFields[operation].split(" ");
  if (Object.keys(v.input).some((k) => !fields.includes(k))) return;
  if (operation.startsWith("memory.")) {
    const s = v.input.scope;
    if (
      !object(s) ||
      !["global", "project", "sesh", "agent"].includes(String(s.kind))
    )
      return;
    const allowed =
      s.kind === "global"
        ? ["kind"]
        : s.kind === "project"
          ? ["kind", "projectId"]
          : s.kind === "sesh"
            ? ["kind", "projectId", "seshId"]
            : ["kind", "projectId", "role"];
    if (
      Object.keys(s).some((k) => !allowed.includes(k)) ||
      (s.kind !== "global" && s.projectId !== v.projectId) ||
      (s.kind === "sesh" && (!id(v.sessionId) || s.seshId !== v.sessionId)) ||
      (s.kind === "agent" &&
        (typeof s.role !== "string" || !s.role || s.role.length > 64))
    )
      return;
  }
  return v as CoreRequest;
}
export function coreResultMatches(
  operation: CoreOperation,
  value: unknown,
): boolean {
  if (!object(value))
    return (
      [
        "run.list",
        "memory.list",
        "memory.effective",
        "memory.history",
        "verification.history",
      ].includes(operation) && Array.isArray(value)
    );
  const array = (v: unknown, max: number) =>
    Array.isArray(v) && v.length <= max;
  if (operation === "atlas.neighbourhood")
    return (
      typeof value.center === "string" &&
      array(value.nodes, 40) &&
      array(value.edges, 80) &&
      array(value.landmarks, 20) &&
      typeof value.truncated === "boolean"
    );
  if (operation === "atlas.search")
    return (
      typeof value.lens === "string" &&
      array(value.results, 50) &&
      typeof value.truncated === "boolean"
    );
  if (operation === "agent.capabilities")
    return (
      value.protocol === 1 &&
      ["ready", "unavailable"].includes(String(value.host)) &&
      array(value.roles, 50) &&
      array(value.providers, 50) &&
      array(value.efforts, 20) &&
      array(value.permissions, 20)
    );
  if (
    operation.startsWith("conductor.chat.") ||
    operation.startsWith("conductor.team.")
  )
    return array(value.messages, 100);
  if (operation === "agent.list") return array(value.agents, 2000);
  if (operation === "session.member.list") return array(value.members, 2000);
  if (operation === "message.list")
    return (
      array(value.messages, 200) &&
      (value.nextAfterSequence === null ||
        Number.isSafeInteger(value.nextAfterSequence))
    );
  if (operation === "context.delivery.list")
    return array(value.deliveries, 200);
  if (["team.status", "team.stop"].includes(operation))
    return (
      [
        "none",
        "ready",
        "running",
        "complete",
        "blocked",
        "stopped",
        "expired",
      ].includes(String(value.state)) && array(value.tasks, 100)
    );
  if (operation === "team.advance")
    return [
      "none",
      "started",
      "running",
      "needs_reconcile",
      "busy",
      "complete",
      "expired",
      "stopped",
      "blocked",
    ].includes(String(value.state));
  if (operation === "team.prepare")
    return (
      typeof value.digest === "string" &&
      /^[a-f0-9]{64}$/.test(value.digest) &&
      object(value.grant) &&
      array(value.grant.tasks, 100) &&
      array(value.covers, 100)
    );
  if (operation === "conductor.propose")
    return (
      object(value.proposal) &&
      typeof value.proposal.proposalId === "string" &&
      typeof value.proposal.digest === "string"
    );
  return true;
}

export function createCoreBridge(
  command: (
    operation: CoreOperation,
    input: object,
  ) => Promise<Result<unknown>>,
  checkScope: (p: string, s?: string) => Promise<Result<unknown>>,
) {
  return async (value: unknown): Promise<Result<Json>> => {
    const request = decodeCoreRequest(value);
    if (!request)
      return {
        ok: false,
        error: {
          code: "invalid_input",
          message: "Invalid scoped core workspace request.",
        },
      };
    const scoped = await checkScope(request.projectId, request.sessionId);
    if (!scoped.ok) return scoped;
    const input: Record<string, unknown> = {
      ...request.input,
      projectId: request.projectId,
    };
    if (
      request.sessionId &&
      (sessionOperations.test(request.operation) ||
        request.operation.startsWith("atlas.") ||
        request.operation === "context.delivery.list")
    )
      input.seshId = request.sessionId;
    if (
      request.operation.startsWith("run.") &&
      request.operation !== "run.list" &&
      request.sessionId
    ) {
      const runs = await command("run.list", { projectId: request.projectId });
      if (!runs.ok) return runs;
      if (
        !Array.isArray(runs.result) ||
        !runs.result.some(
          (r) =>
            object(r) &&
            r.runKey === input.runKey &&
            r.seshId === request.sessionId,
        )
      )
        return {
          ok: false,
          error: {
            code: "outside_scope",
            message: "Run is not bound to this Session.",
          },
        };
    }
    if (
      request.operation === "atlas.search" &&
      typeof input.query === "string" &&
      !input.query.trim()
    )
      delete input.query;
    const response = await command(request.operation, input);
    if (!response.ok) return response;
    if (
      !coreResultMatches(request.operation, response.result) ||
      !boundedJson(response.result) ||
      JSON.stringify(response.result).length > 1500000
    )
      return {
        ok: false,
        error: {
          code: "unsupported_schema",
          message: "Core response exceeds the supported schema or size.",
        },
      };
    if (
      object(response.result) &&
      ((response.result.projectId !== undefined &&
        response.result.projectId !== request.projectId) ||
        (response.result.seshId !== undefined &&
          request.sessionId &&
          response.result.seshId !== request.sessionId))
    )
      return {
        ok: false,
        error: {
          code: "outside_scope",
          message: "Backend returned another workspace's record.",
        },
      };
    return { ok: true, result: response.result };
  };
}
