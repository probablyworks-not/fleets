import type { RunView } from "./execution.mts";
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const str = (v: unknown, max = 4096): v is string =>
  typeof v === "string" && v.length <= max;
const list = (v: unknown, max = 200): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((x) => str(x));
export function readRunView(
  value: unknown,
  runKey: string,
): RunView | undefined {
  const r = obj(value);
  if (!r || r.runKey !== runKey) return;
  if (r.state === "never_dispatched")
    return {
      runKey,
      stage: "never_dispatched",
      attempt: null,
      reply: null,
      detail: "Backend reconciled that no dispatch occurred.",
      approvals: [],
      changed: [],
      outOfScope: [],
      usage: null,
      threadId: null,
      verified: false,
    };
  if (r.state === "dispatch_unresolved")
    return {
      runKey,
      stage: "dispatch_unresolved",
      attempt: str(r.attempt) ? r.attempt : null,
      reply: null,
      detail: "Reconcile before any new launch.",
      approvals: [],
      changed: [],
      outOfScope: [],
      usage: null,
      threadId: null,
      verified: false,
    };
  if (
    !str(r.stage, 64) ||
    !(r.attempt === null || str(r.attempt, 64)) ||
    r.verified !== false ||
    !list(r.changed) ||
    !list(r.outOfScope) ||
    !Array.isArray(r.approvals) ||
    r.approvals.length > 50 ||
    !(r.reply === null || str(r.reply, 20000)) ||
    !(r.detail === null || str(r.detail, 20000))
  )
    return;
  const approvals = [];
  for (const value of r.approvals) {
    const a = obj(value);
    if (
      !a ||
      !str(a.id, 256) ||
      !a.id ||
      !str(a.kind, 256) ||
      !(a.detail === undefined || str(a.detail, 64000))
    )
      return;
    approvals.push({
      id: a.id,
      kind: a.kind,
      detail: typeof a.detail === "string" ? a.detail : null,
      acceptable:
        a.acceptable === true &&
        a.detailTruncated === false &&
        typeof a.detail === "string" &&
        a.detail.trim().length > 0 &&
        typeof a.expiresAt === "string" &&
        Date.parse(a.expiresAt) > Date.now(),
      expiresAt: typeof a.expiresAt === "string" ? a.expiresAt : null,
      detailTruncated: a.detailTruncated !== false,
    });
  }
  const u = obj(r.usage);
  const count = (v: unknown) =>
    v === null || (typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
  if (
    r.usage !== null &&
    (!u ||
      !count(u.inputTokens) ||
      !count(u.outputTokens) ||
      !count(u.cachedInputTokens))
  )
    return;
  const thread = obj(r.thread);
  return {
    runKey,
    deadlineAt: str(r.deadlineAt, 64) ? r.deadlineAt : null,
    repositoryUnchanged:
      typeof r.repositoryUnchanged === "boolean" ? r.repositoryUnchanged : null,
    worktreeUnreadable:
      typeof r.worktreeUnreadable === "boolean" ? r.worktreeUnreadable : null,
    requestedModel: str(obj(r.requested)?.model, 256)
      ? (obj(r.requested)!.model as string)
      : null,
    observedModel: str(obj(r.thread)?.model, 256)
      ? (obj(r.thread)!.model as string)
      : null,
    isolatedSettings:
      obj(r.requested)?.agentSettings === "isolated" ? true : null,
    stage: r.stage,
    attempt: r.attempt as string | null,
    reply: r.reply as string | null,
    detail: r.detail as string | null,
    approvals,
    changed: r.changed,
    outOfScope: r.outOfScope,
    usage: u
      ? {
          inputTokens: u.inputTokens as number | null,
          outputTokens: u.outputTokens as number | null,
          cachedInputTokens: u.cachedInputTokens as number | null,
        }
      : null,
    threadId: str(thread?.threadId, 256) ? thread.threadId : null,
    verified: false,
  };
}
