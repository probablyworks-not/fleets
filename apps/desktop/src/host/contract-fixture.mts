import { createHash } from "node:crypto";
import type { Result } from "./projects-fixture.mts";

export type ArtifactView = {
  artifactId: string;
  revision: number;
  digest: string;
  kind: string;
  byteLength: number;
};
export type DocumentView = ArtifactView & { text: string };
export type TaskView = {
  id: string;
  role: string;
  goalId: string;
  goalRevision: number;
  expectedResult: string;
  risk: string;
  scope: { path: string; access: string }[];
  dependsOn: string[];
};
export type CurrentPlanView = {
  plan: PlanView | null;
  tasks: {
    taskId: string;
    goalCurrent: boolean;
    acceptance: {
      revision: number;
      digest: string;
      decision: string | null;
    } | null;
  }[];
};
export type PlanView = { revision: number; digest: string; tasks: TaskView[] };
// Pinned to the B5-17 catalogue; the backend remains authoritative.
export const staffingRoles = [
  "pm",
  "tech-lead",
  "backend",
  "design",
  "qa",
  "reviewer",
  "docs",
] as const;
export type StaffingSelection = {
  role: (typeof staffingRoles)[number];
  path: string;
  access: "read" | "write";
};
export type BriefView = {
  briefId: string;
  taskId: string;
  role: string;
  digest: string;
  contextId: string;
  contextDigest: string;
  requiredCheckIds: string[];
  dependsOn: string[];
  scope: TaskView["scope"];
  assignmentId: string | null;
};
export type StaffedPlanView = { plan: PlanView; briefs: BriefView[] };
export type ContextInspection = {
  briefId: string;
  packId: string;
  digest: string;
  usedBytes: number;
  budgetBytes: number;
  items: {
    memoryId: string;
    revision: number;
    kind: string;
    bodyDigest: string;
    reason: string;
  }[];
  omissions: {
    memoryId: string | null;
    revision: number | null;
    reason: string;
  }[];
};
export type CriterionView = {
  id: string;
  expected: string;
  required: boolean;
  weightBps: number;
  check: {
    id: string;
    version: number;
    definition: { artifactId: string; revision: number; digest: string };
  };
};
export type ContractView = {
  revision: number;
  digest: string;
  criteria: CriterionView[];
  state: "Draft" | "Approved" | "Declined" | "Stale";
};
export type ContractOperation =
  | "goal.list"
  | "conductor.staff"
  | "conductor.briefs"
  | "context.get"
  | "plan.heads"
  | "plan.get"
  | "plan.propose"
  | "plan.ready"
  | "artifact.list"
  | "artifact.open"
  | "artifact.put"
  | "acceptance.get"
  | "acceptance.propose"
  | "acceptance.decide"
  | "acceptance.required";
type Command = (
  command: ContractOperation,
  input: object,
) => Promise<Result<unknown>>;
type Scope = { projectId: string; seshId: string };
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const str = (v: unknown, max = 256): v is string =>
  typeof v === "string" && v.length <= max && !!v.trim();
const digest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const rev = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 1_000_000;
const token = (v: unknown): v is string => str(v) && !/\p{Cc}/u.test(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const invalid = (): Result<never> => ({
  ok: false,
  error: {
    code: "invalid_input",
    message: "Invalid contract or document request.",
  },
});
const unavailable = (): Result<never> => ({
  ok: false,
  error: {
    code: "backend_unavailable",
    message: "Could not verify the stored record. Refresh before retrying.",
  },
});
const ok = <T,>(result: T): Result<T> => ({ ok: true, result });
function artifact(value: unknown, scope: Scope): ArtifactView | undefined {
  const v = obj(value);
  if (
    !v ||
    v.projectId !== scope.projectId ||
    v.seshId !== scope.seshId ||
    !token(v.artifactId) ||
    !rev(v.revision) ||
    !digest(v.digest) ||
    !token(v.kind) ||
    typeof v.byteLength !== "number" ||
    !Number.isSafeInteger(v.byteLength) ||
    v.byteLength < 0
  )
    return;
  return {
    artifactId: v.artifactId,
    revision: v.revision,
    digest: v.digest,
    kind: v.kind,
    byteLength: v.byteLength,
  };
}
function plan(
  value: unknown,
  scope: Scope,
  revision: number,
): PlanView | undefined {
  const v = obj(value),
    c = obj(v?.contract);
  if (
    !v ||
    v.seshId !== scope.seshId ||
    v.revision !== revision ||
    !digest(v.digest) ||
    !Array.isArray(c?.tasks) ||
    c.tasks.length > 250
  )
    return;
  const tasks: TaskView[] = [];
  for (const raw of c.tasks) {
    const t = obj(raw);
    if (
      !t ||
      !token(t.id) ||
      !token(t.role) ||
      !uuid(t.goalId) ||
      !rev(t.goalRevision) ||
      !str(t.expectedResult, 4096) ||
      !str(t.risk) ||
      !Array.isArray(t.scope) ||
      t.scope.length > 64 ||
      !Array.isArray(t.dependsOn) ||
      t.dependsOn.length > 250 ||
      !t.dependsOn.every(token)
    )
      return;
    const scopeEntries: TaskView["scope"] = [];
    for (const rawScope of t.scope) {
      const s = obj(rawScope);
      if (
        !s ||
        !str(s.path, 4096) ||
        (s.access !== "read" && s.access !== "write")
      )
        return;
      scopeEntries.push({ path: s.path, access: s.access });
    }
    tasks.push({
      id: t.id,
      role: t.role,
      goalId: t.goalId,
      goalRevision: t.goalRevision,
      expectedResult: t.expectedResult,
      risk: t.risk,
      scope: scopeEntries,
      dependsOn: t.dependsOn,
    });
  }
  return { revision, digest: v.digest, tasks };
}
function briefList(
  raw: unknown,
  scope: Scope,
  p: PlanView,
): BriefView[] | undefined {
  if (
    !Array.isArray(raw) ||
    (raw.length !== 0 && raw.length !== p.tasks.length)
  )
    return;
  const rows: BriefView[] = [];
  for (const value of raw) {
    const b = obj(value),
      t = p.tasks.find((t) => t.id === b?.taskId);
    if (
      !b ||
      !t ||
      b.projectId !== scope.projectId ||
      b.seshId !== scope.seshId ||
      b.planRevision !== p.revision ||
      !uuid(b.briefId) ||
      b.role !== t.role ||
      b.risk !== t.risk ||
      !digest(b.digest) ||
      !uuid(b.contextId) ||
      !digest(b.contextDigest) ||
      !Array.isArray(b.requiredCheckIds) ||
      b.requiredCheckIds.length > 64 ||
      !b.requiredCheckIds.every(token) ||
      JSON.stringify(b.dependsOn) !== JSON.stringify(t.dependsOn) ||
      !Array.isArray(b.scope) ||
      b.scope.length !== t.scope.length ||
      b.scope.some(
        (x, i) =>
          obj(x)?.path !== t.scope[i]?.path ||
          obj(x)?.access !== t.scope[i]?.access,
      ) ||
      (b.assignmentId !== null && !uuid(b.assignmentId)) ||
      rows.some((r) => r.briefId === b.briefId || r.taskId === t.id)
    )
      return;
    rows.push({
      briefId: b.briefId,
      taskId: t.id,
      role: t.role,
      digest: b.digest,
      contextId: b.contextId,
      contextDigest: b.contextDigest,
      requiredCheckIds: b.requiredCheckIds,
      dependsOn: t.dependsOn,
      scope: t.scope,
      assignmentId: b.assignmentId,
    });
  }
  return rows;
}
function inspectContext(
  raw: unknown,
  scope: Scope,
  b: BriefView,
): ContextInspection | undefined {
  const v = obj(raw),
    p = obj(v?.pack),
    s = obj(p?.scope),
    c = obj(p?.consumer);
  if (
    !v ||
    !p ||
    p.packId !== b.contextId ||
    p.digest !== b.contextDigest ||
    s?.kind !== "sesh" ||
    s.projectId !== scope.projectId ||
    s.seshId !== scope.seshId ||
    c?.kind !== "assignment" ||
    c.id !== b.briefId ||
    c.role !== b.role ||
    !Array.isArray(v.items) ||
    v.items.length > 50 ||
    v.items.length !== p.itemCount ||
    !Array.isArray(v.omissions) ||
    v.omissions.length > 1000 ||
    v.omissions.length !== p.omissionCount ||
    typeof p.usedBytes !== "number" ||
    !Number.isSafeInteger(p.usedBytes) ||
    p.usedBytes < 0 ||
    typeof p.budgetBytes !== "number" ||
    !Number.isSafeInteger(p.budgetBytes) ||
    p.budgetBytes < p.usedBytes
  )
    return;
  const items: ContextInspection["items"] = [],
    omissions: ContextInspection["omissions"] = [];
  for (const rawItem of v.items) {
    const i = obj(rawItem);
    if (
      !i ||
      !token(i.memoryId) ||
      !rev(i.revision) ||
      !token(i.kind) ||
      !digest(i.bodyDigest) ||
      !str(i.reason, 4096)
    )
      return;
    items.push({
      memoryId: i.memoryId,
      revision: i.revision,
      kind: i.kind,
      bodyDigest: i.bodyDigest,
      reason: i.reason,
    });
  }
  for (const rawOmission of v.omissions) {
    const o = obj(rawOmission);
    if (
      !o ||
      (o.memoryId !== null && !token(o.memoryId)) ||
      (o.revision !== null && !rev(o.revision)) ||
      !token(o.reason)
    )
      return;
    omissions.push({
      memoryId: o.memoryId,
      revision: o.revision,
      reason: o.reason,
    });
  }
  return {
    briefId: b.briefId,
    packId: b.contextId,
    digest: b.contextDigest,
    usedBytes: p.usedBytes,
    budgetBytes: p.budgetBytes,
    items,
    omissions,
  };
}
function contract(
  value: unknown,
  scope: Scope,
  planRevision: number,
  taskId: string,
  revision: number,
): ContractView | undefined {
  const wrapper = obj(value),
    c = obj(wrapper?.contract);
  if (
    !c ||
    c.projectId !== scope.projectId ||
    c.seshId !== scope.seshId ||
    c.planRevision !== planRevision ||
    c.taskId !== taskId ||
    c.revision !== revision ||
    !digest(c.digest) ||
    !Array.isArray(c.criteria) ||
    c.criteria.length > 250
  )
    return;
  const criteria: CriterionView[] = [];
  for (const raw of c.criteria) {
    const row = obj(raw),
      check = obj(row?.check),
      ref = obj(check?.definition);
    if (
      !row ||
      !check ||
      !ref ||
      !token(row.id) ||
      !str(row.expected, 4096) ||
      typeof row.required !== "boolean" ||
      typeof row.weightBps !== "number" ||
      !Number.isSafeInteger(row.weightBps) ||
      row.weightBps < 0 ||
      row.weightBps > 10000 ||
      !token(check.id) ||
      !rev(check.version) ||
      !token(ref.artifactId) ||
      !rev(ref.revision) ||
      !digest(ref.digest)
    )
      return;
    criteria.push({
      id: row.id,
      expected: row.expected,
      required: row.required,
      weightBps: row.weightBps,
      check: {
        id: check.id,
        version: check.version,
        definition: {
          artifactId: ref.artifactId,
          revision: ref.revision,
          digest: ref.digest,
        },
      },
    });
  }
  let state: ContractView["state"] = "Draft";
  if (wrapper?.approval !== undefined && wrapper.approval !== null) {
    const a = obj(wrapper.approval);
    if (
      !a ||
      a.projectId !== scope.projectId ||
      a.seshId !== scope.seshId ||
      a.taskId !== taskId ||
      a.planRevision !== planRevision ||
      a.revision !== revision ||
      a.digest !== c.digest ||
      (a.decision !== "approved" && a.decision !== "declined")
    )
      return;
    state = a.decision === "approved" ? "Approved" : "Declined";
  }
  return { revision, digest: c.digest, criteria, state };
}
// Fixed operations only. The enclosing host validates the disposable project and
// serializes each request; every CLI command also checks Session/task scope.
export function contractFixture(command: Command, scope: Scope) {
  async function readPlan(revision: unknown): Promise<Result<PlanView>> {
    if (!rev(revision)) return invalid();
    const r = await command("plan.get", { ...scope, revision });
    if (!r.ok) return r;
    const view = plan(r.result, scope, revision);
    return view ? ok(view) : unavailable();
  }
  async function readContract(
    planRevision: unknown,
    taskId: unknown,
    revision: unknown,
  ): Promise<Result<ContractView>> {
    if (!rev(planRevision) || !token(taskId) || !rev(revision))
      return invalid();
    const coordinates = { ...scope, planRevision, taskId };
    const r = await command("acceptance.get", { ...coordinates, revision });
    if (!r.ok) return r;
    const view = contract(r.result, scope, planRevision, taskId, revision);
    if (!view) return unavailable();
    // get is historical. Probe the next immutable revision and validate the
    // selected plan against current goals before presenting any current action.
    const next = await command("acceptance.get", {
      ...coordinates,
      revision: revision + 1,
    });
    if (next.ok) return ok({ ...view, state: "Stale" });
    if (next.error.code !== "not_found") return next;
    const current = await command("plan.ready", {
      ...scope,
      planRevision,
      tasks: [],
    });
    if (!current.ok) {
      if (
        ["stale_revision", "invalid_state", "not_found"].includes(
          current.error.code,
        )
      )
        return ok({ ...view, state: "Stale" });
      return current;
    }
    if (view.state === "Approved") {
      const required = await command("acceptance.required", {
        ...coordinates,
        revision,
        digest: view.digest,
      });
      if (!required.ok) {
        if (required.error.code === "stale_revision")
          return ok({ ...view, state: "Stale" });
        return required;
      }
      if (!Array.isArray(required.result)) return unavailable();
    }
    return ok(view);
  }
  async function listBriefs(revision: unknown): Promise<Result<BriefView[]>> {
    const p = await readPlan(revision);
    if (!p.ok) return p;
    const r = await command("conductor.briefs", {
      ...scope,
      planRevision: p.result.revision,
    });
    if (!r.ok) return r;
    const rows = briefList(r.result, scope, p.result);
    return rows ? ok(rows) : unavailable();
  }
  return {
    async readCurrent(): Promise<Result<CurrentPlanView>> {
      const response = await command("plan.heads", scope);
      if (!response.ok) return response;
      const r = obj(response.result),
        p = obj(r?.plan);
      if (!r || !Array.isArray(r.tasks) || r.tasks.length > 100)
        return unavailable();
      const parsed =
        r.plan === null
          ? null
          : p && rev(p.revision)
            ? plan(p, scope, p.revision)
            : undefined;
      if (parsed === undefined) return unavailable();
      const tasks: CurrentPlanView["tasks"] = [];
      for (const value of r.tasks) {
        const t = obj(value),
          a = obj(t?.acceptance);
        if (
          !t ||
          !token(t.taskId) ||
          typeof t.goalCurrent !== "boolean" ||
          !(
            t.acceptance === null ||
            (a &&
              rev(a.revision) &&
              digest(a.digest) &&
              [null, "approved", "declined"].includes(
                a.decision as null | string,
              ))
          )
        )
          return unavailable();
        tasks.push({
          taskId: t.taskId,
          goalCurrent: t.goalCurrent,
          acceptance: a
            ? {
                revision: a.revision as number,
                digest: a.digest as string,
                decision: a.decision as string | null,
              }
            : null,
        });
      }
      return ok({ plan: parsed, tasks });
    },
    readPlan,
    readContract,
    listBriefs,
    async staffPlan(
      goalId: unknown,
      goalRevision: unknown,
      selection: unknown,
    ): Promise<Result<StaffedPlanView>> {
      if (
        !uuid(goalId) ||
        !rev(goalRevision) ||
        !Array.isArray(selection) ||
        !selection.length ||
        selection.length > staffingRoles.length
      )
        return invalid();
      const assignments: { role: string; scope: TaskView["scope"] }[] = [];
      for (const raw of selection) {
        const r = obj(raw);
        if (
          !r ||
          Object.keys(r).length !== 3 ||
          typeof r.role !== "string" ||
          !staffingRoles.some((role) => role === r.role) ||
          assignments.some((a) => a.role === r.role) ||
          typeof r.path !== "string" ||
          r.path.length > 256 ||
          (r.path !== "" &&
            (!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(r.path) ||
              r.path
                .split("/")
                .some((p) => [".", "..", ".git"].includes(p)))) ||
          (r.access !== "read" && r.access !== "write") ||
          (r.access === "write" &&
            (!r.path || ["pm", "qa", "reviewer"].includes(r.role)))
        )
          return invalid();
        assignments.push({
          role: r.role,
          scope: r.path ? [{ path: r.path, access: r.access }] : [],
        });
      }
      const goals = await command("goal.list", { ...scope, limit: 50 });
      if (!goals.ok) return goals;
      if (!Array.isArray(goals.result) || goals.result.length > 50)
        return unavailable();
      const goal = goals.result
        .map(obj)
        .find((g) => g?.goalId === goalId && g.seshId === scope.seshId);
      if (!goal || goal.revision !== goalRevision || !str(goal.intent, 2000))
        return {
          ok: false,
          error: {
            code: "stale_revision",
            message: "Goal revision not available. Refresh the Session.",
          },
        };
      const result = await command("conductor.staff", {
        ...scope,
        expectedRevision: 0,
        goalId,
        goalRevision,
        intent: goal.intent,
        assignments,
      });
      if (!result.ok) return result;
      const v = obj(result.result),
        p = plan(v?.plan, scope, 1);
      if (
        !p ||
        p.tasks.length !== assignments.length ||
        p.tasks.some(
          (t) =>
            t.goalId !== goalId ||
            t.goalRevision !== goalRevision ||
            !assignments.some(
              (a) =>
                a.role === t.role &&
                JSON.stringify(a.scope) === JSON.stringify(t.scope),
            ),
        )
      )
        return unavailable();
      const briefs = briefList(v?.briefs, scope, p);
      return briefs &&
        briefs.length === p.tasks.length &&
        briefs.every((b) => b.assignmentId === null)
        ? ok({ plan: p, briefs })
        : unavailable();
    },
    async inspectBriefContext(
      revision: unknown,
      briefId: unknown,
    ): Promise<Result<ContextInspection>> {
      if (!uuid(briefId)) return invalid();
      const rows = await listBriefs(revision);
      if (!rows.ok) return rows;
      const b = rows.result.find((b) => b.briefId === briefId);
      if (!b) return invalid();
      const r = await command("context.get", {
        scope: { kind: "sesh", ...scope },
        packId: b.contextId,
      });
      if (!r.ok) return r;
      const view = inspectContext(r.result, scope, b);
      return view ? ok(view) : unavailable();
    },
    async draftPlan(
      goalId: unknown,
      goalRevision: unknown,
      path: unknown,
      expected: unknown,
    ): Promise<Result<PlanView>> {
      if (
        !uuid(goalId) ||
        !rev(goalRevision) ||
        !str(path, 256) ||
        !/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(path) ||
        path.split("/").some((p) => p === "." || p === ".." || p === ".git") ||
        !str(expected, 256)
      )
        return invalid();
      // Explicit human input, initial revision only; no generation, execution or filesystem read.
      const entry = { path, access: "read" };
      const result = await command("plan.propose", {
        ...scope,
        expectedRevision: 0,
        contract: {
          scope: [entry],
          tasks: [
            {
              id: "review",
              role: "verifier",
              goalId,
              goalRevision,
              expectedResult: expected,
              risk: "low",
              scope: [entry],
              dependsOn: [],
            },
          ],
        },
      });
      if (!result.ok) return result;
      const view = plan(result.result, scope, 1);
      return view ? ok(view) : unavailable();
    },
    async listDocuments(): Promise<Result<ArtifactView[]>> {
      const r = await command("artifact.list", { ...scope, limit: 50 });
      if (!r.ok) return r;
      if (!Array.isArray(r.result) || r.result.length > 50)
        return unavailable();
      const views: ArtifactView[] = [];
      for (const raw of r.result) {
        const view = artifact(raw, scope);
        if (!view) return unavailable();
        views.push(view);
      }
      return ok(views);
    },
    async openDocument(
      artifactId: unknown,
      revision: unknown,
      expectedDigest: unknown,
    ): Promise<Result<DocumentView>> {
      if (!token(artifactId) || !rev(revision) || !digest(expectedDigest))
        return invalid();
      const r = await command("artifact.open", {
        ...scope,
        artifactId,
        revision,
      });
      if (!r.ok) return r;
      const wrapper = obj(r.result),
        v = artifact(wrapper?.revision, scope);
      if (
        !v ||
        v.artifactId !== artifactId ||
        v.revision !== revision ||
        v.digest !== expectedDigest
      )
        return unavailable();
      if (
        v.byteLength > 64 * 1024 ||
        typeof wrapper?.bytesBase64 !== "string" ||
        wrapper.bytesBase64.length > 90000
      )
        return {
          ok: false,
          error: {
            code: "too_large",
            message: "Document exceeds the 64 KiB text viewer limit.",
          },
        };
      const bytes = Buffer.from(wrapper.bytesBase64, "base64");
      if (
        bytes.length !== v.byteLength ||
        createHash("sha256").update(bytes).digest("hex") !== v.digest
      )
        return unavailable();
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (text.includes("\u0000")) return invalid();
        return ok({ ...v, text });
      } catch {
        return invalid();
      }
    },
    async writeDefinition(
      artifactId: unknown,
      body: unknown,
    ): Promise<Result<ArtifactView>> {
      if (!uuid(artifactId) || !str(body, 8000)) return invalid();
      const r = await command("artifact.put", {
        ...scope,
        artifactId,
        expectedRevision: 0,
        kind: "check-definition",
        text: body,
      });
      if (!r.ok) return r;
      const v = artifact(r.result, scope);
      return v &&
        v.artifactId === artifactId &&
        v.revision === 1 &&
        v.digest === createHash("sha256").update(body).digest("hex")
        ? ok(v)
        : unavailable();
    },
    async draftAcceptance(
      planRevision: unknown,
      taskId: unknown,
      expected: unknown,
      artifactId: unknown,
      revision: unknown,
      definitionDigest: unknown,
    ): Promise<Result<ContractView>> {
      if (
        !rev(planRevision) ||
        !token(taskId) ||
        !str(expected, 256) ||
        !token(artifactId) ||
        !rev(revision) ||
        !digest(definitionDigest)
      )
        return invalid();
      const heads = await command("plan.heads", scope);
      if (!heads.ok) return heads;
      const head = obj(heads.result),
        currentPlan = obj(head?.plan);
      if (currentPlan?.revision !== planRevision || !Array.isArray(head?.tasks))
        return unavailable();
      const taskHead = obj(
        head.tasks.find((t: unknown) => obj(t)?.taskId === taskId),
      );
      const previous =
        taskHead?.acceptance === null ? 0 : obj(taskHead?.acceptance)?.revision;
      if (previous !== 0 && !rev(previous)) return unavailable();
      const r = await command("acceptance.propose", {
        ...scope,
        planRevision,
        taskId,
        expectedRevision: previous,
        criteria: [
          {
            id: "required-check",
            expected,
            required: true,
            weightBps: 10000,
            check: {
              id: "manual-review",
              version: 1,
              definition: { artifactId, revision, digest: definitionDigest },
            },
          },
        ],
      });
      if (!r.ok) return r;
      const view = contract(
        { contract: r.result },
        scope,
        planRevision,
        taskId,
        Number(previous) + 1,
      );
      return view ? ok(view) : unavailable();
    },
    async decideAcceptance(
      planRevision: unknown,
      taskId: unknown,
      revision: unknown,
      expectedDigest: unknown,
      decision: unknown,
    ): Promise<Result<ContractView>> {
      if (
        !rev(planRevision) ||
        !token(taskId) ||
        !rev(revision) ||
        !digest(expectedDigest) ||
        (decision !== "approved" && decision !== "declined")
      )
        return invalid();
      const r = await command("acceptance.decide", {
        ...scope,
        planRevision,
        taskId,
        revision,
        digest: expectedDigest,
        decision,
      });
      if (!r.ok) return r;
      const receipt = obj(r.result);
      if (
        !receipt ||
        receipt.projectId !== scope.projectId ||
        receipt.seshId !== scope.seshId ||
        receipt.planRevision !== planRevision ||
        receipt.taskId !== taskId ||
        receipt.revision !== revision ||
        receipt.digest !== expectedDigest ||
        receipt.decision !== decision
      )
        return unavailable();
      return readContract(planRevision, taskId, revision);
    },
  };
}
