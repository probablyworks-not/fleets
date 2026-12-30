import {
  createExecutionBridge,
  type ExecutionRequest,
  type ExecutionReply,
} from "./execution.mts";
import {
  contractFixture,
  type ContractOperation,
  type PlanView,
  type ContractView,
  type ArtifactView,
  type DocumentView,
  type StaffingSelection,
  type StaffedPlanView,
  type BriefView,
  type ContextInspection,
} from "./contract-fixture.mts";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import {
  lstatSync,
  realpathSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

export const fixtureNames = ["Captions", "Upstarts", "Notlinear"] as const;
export const scaleFixtureNames = Array.from(
  { length: 100 },
  (_, index) => `Fixture-${String(index + 1).padStart(3, "0")}`,
);
export type ProjectView = { id: string; name: string; dirty: boolean | null };
export type SessionView = {
  id: string;
  title: string;
  status: "draft" | "canceled";
  changedAt: string;
};
export type ProposalView = {
  schemaVersion: 2;
  contextId: string | null;
  contextDigest: string | null;
  restatedIntent: string | null;
  questions: string[];
  needsHuman: boolean;
  advice: {
    model: string;
    effort: string;
    promptDigest: string;
    citations: string[];
  } | null;
  refusals: {
    ordinal: number;
    axis: "routing" | "scope" | "maxTasks" | "needsHuman";
    detail: string;
  }[];
  proposalId: string;
  digest: string;
  projectId: string;
  state: "open" | "confirmed" | "canceled";
  title: string;
  intent: string;
  recommendation: "attach" | "create" | "conflict";
  targetSeshId: string | null;
  targetSeshVersion: number | null;
  reason: string;
  confirmable: boolean;
  blockedReason: string | null;
  expiresAt: string;
  candidates: {
    seshId: string;
    title: string;
    score: number;
    comparedOn: "goal" | "title";
  }[];
  assumptions: string[];
  risks: string[];
};
export type GoalView = { goalId: string; revision: number; intent: string };
export type ConfirmationView = {
  proposalId: string;
  decision: "confirm" | "cancel";
  action: "attach" | "create" | null;
  session: SessionView | null;
  goal: GoalView | null;
  dispatched: false;
  replayed: boolean;
};
export type Selection = { token: string; name: string };
export type Result<T> =
  | { ok: true; result: T }
  | { ok: false; error: { code: string; message: string } };
export type ProjectMenuAction =
  | "home"
  | "new-project"
  | "search"
  | "toggle-sidebar";
export type ProjectsAPI = {
  execution: (request: ExecutionRequest) => Promise<Result<ExecutionReply>>;
  startNativeHost: () => Promise<Result<string>>;
  workspaceInfo: () => Promise<
    Result<{
      persistent: boolean;
      commit: string | null;
      native: boolean;
      statePath: string;
      reason: string;
    }>
  >;
  list: () => Promise<Result<ProjectView[]>>;
  choose: () => Promise<Result<Selection | null>>;
  register: (token: string) => Promise<Result<ProjectView>>;
  discard: (token: string) => Promise<Result<null>>;
  drop: (file: File) => Promise<Result<Selection | null>>;
  onMenu: (callback: (action: ProjectMenuAction) => void) => () => void;
  staffPlan: (
    p: string,
    s: string,
    goal: string,
    revision: number,
    selection: StaffingSelection[],
  ) => Promise<Result<StaffedPlanView>>;
  listBriefs: (
    p: string,
    s: string,
    revision: number,
  ) => Promise<Result<BriefView[]>>;
  inspectBriefContext: (
    p: string,
    s: string,
    revision: number,
    briefId: string,
  ) => Promise<Result<ContextInspection>>;
  readPlan: (
    project: string,
    session: string,
    revision: number,
  ) => Promise<Result<PlanView>>;
  draftPlan: (
    project: string,
    session: string,
    goal: string,
    revision: number,
    path: string,
    expected: string,
  ) => Promise<Result<PlanView>>;
  readContract: (
    project: string,
    session: string,
    plan: number,
    task: string,
    revision: number,
  ) => Promise<Result<ContractView>>;
  listDocuments: (
    project: string,
    session: string,
  ) => Promise<Result<ArtifactView[]>>;
  openDocument: (
    project: string,
    session: string,
    artifact: string,
    revision: number,
    digest: string,
  ) => Promise<Result<DocumentView>>;
  writeDefinition: (
    project: string,
    session: string,
    artifact: string,
    body: string,
  ) => Promise<Result<ArtifactView>>;
  draftAcceptance: (
    project: string,
    session: string,
    plan: number,
    task: string,
    expected: string,
    artifact: string,
    revision: number,
    digest: string,
  ) => Promise<Result<ContractView>>;
  decideAcceptance: (
    project: string,
    session: string,
    plan: number,
    task: string,
    revision: number,
    digest: string,
    decision: "approved" | "declined",
  ) => Promise<Result<ContractView>>;
  goals: (projectId: string, sessionId: string) => Promise<Result<GoalView[]>>;
  propose: (
    projectId: string,
    intent: string,
    key: string,
  ) => Promise<Result<ProposalView>>;
  getProposal: (
    projectId: string,
    proposalId: string,
  ) => Promise<Result<ProposalView>>;
  decideProposal: (
    projectId: string,
    proposalId: string,
    digest: string,
    decision: "confirm" | "cancel",
    key: string,
  ) => Promise<Result<ConfirmationView>>;
  sessions: (
    projectId: string,
    afterId?: string,
  ) => Promise<Result<SessionView[]>>;
};
const execute = promisify(execFile);
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const fail = (code: string, message: string): Result<never> => ({
  ok: false,
  error: { code, message },
});
const unavailable = () =>
  fail("backend_unavailable", "Could not read the fixture. Try again.");
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const errors: Record<string, string> = {
  duplicate_project: "This repository is already registered.",
  wrong_repo: "Choose a Git repository root.",
  repo_unavailable: "Could not inspect the selected repository.",
  unsupported_repo: "This repository configuration is not supported.",
  outside_scope: "Choose a disposable fixture repository.",
  not_found: "Project not found.",
  project_not_found: "Project not found.",
  invalid_input: "The request was not valid.",
  unauthorized: "This proposal cannot be confirmed by this actor.",
  needs_decision: "Routing is ambiguous. Revise the goal.",
  digest_mismatch: "Proposal digest does not match. Review a fresh proposal.",
  expired: "This proposal expired. Request a new proposal.",
  stale_revision: "The Session or routing changed. Review a new proposal.",
  already_decided: "This proposal has already been decided.",
  idempotency_conflict:
    "This request key already belongs to a different action.",
  invalid_state: "The Session or contract is no longer current.",
  needs_approval: "The exact contract requires approval.",
  invalid_scope: "The proposed scope is invalid.",
  integrity_error: "The document failed integrity verification.",
  too_large: "The document exceeds the supported size.",
  invalid_proposal: "The backend refused the proposal.",
};

const text = (value: unknown, max = 4096): value is string =>
  typeof value === "string" && value.length <= max;
const digestValue = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const timestamp = (value: unknown): value is string =>
  text(value, 64) && Number.isFinite(Date.parse(value));
const boundedStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 250 && value.every((v) => text(v));
function sessionView(
  value: unknown,
  projectId: string,
): SessionView | undefined {
  const row = object(value);
  if (
    !row ||
    !id(row.id) ||
    row.projectId !== projectId ||
    !text(row.title) ||
    (row.status !== "draft" && row.status !== "canceled") ||
    !timestamp(row.changedAt)
  )
    return;
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    changedAt: row.changedAt,
  };
}
export function proposalView(
  value: unknown,
  projectId: string,
): ProposalView | undefined {
  const row = object(value);
  const goal = object(row?.goal);
  if (
    !row ||
    row.schemaVersion !== 2 ||
    row.projectId !== projectId ||
    !id(row.proposalId) ||
    !digestValue(row.digest) ||
    (row.state !== "open" &&
      row.state !== "confirmed" &&
      row.state !== "canceled") ||
    !text(row.title, 200) ||
    !text(goal?.intent, 2000) ||
    (row.recommendation !== "attach" &&
      row.recommendation !== "create" &&
      row.recommendation !== "conflict") ||
    (row.targetSeshId !== null && !id(row.targetSeshId)) ||
    (row.targetSeshVersion !== null &&
      (typeof row.targetSeshVersion !== "number" ||
        !Number.isSafeInteger(row.targetSeshVersion))) ||
    !text(row.reason) ||
    typeof row.confirmable !== "boolean" ||
    (row.blockedReason !== null && !text(row.blockedReason)) ||
    !timestamp(row.expiresAt) ||
    !boundedStrings(row.assumptions) ||
    !boundedStrings(row.risks) ||
    !boundedStrings(row.questions) ||
    typeof row.needsHuman !== "boolean" ||
    (row.restatedIntent !== null && !text(row.restatedIntent)) ||
    (row.contextId !== null && !id(row.contextId)) ||
    (row.contextDigest !== null && !digestValue(row.contextDigest)) ||
    (row.contextId === null) !== (row.contextDigest === null) ||
    !Array.isArray(row.refusals) ||
    row.refusals.length > 250 ||
    !Array.isArray(row.candidates) ||
    row.candidates.length > 250
  )
    return;
  if (
    row.confirmable &&
    (row.state !== "open" ||
      row.recommendation === "conflict" ||
      row.blockedReason !== null)
  )
    return;
  if (
    row.recommendation === "attach" &&
    (!row.targetSeshId || row.targetSeshVersion === null)
  )
    return;
  let advice: ProposalView["advice"] = null;
  if (row.advice !== null) {
    const a = object(row.advice);
    if (
      !a ||
      !row.contextId ||
      !row.contextDigest ||
      !text(a.model, 256) ||
      !text(a.effort, 256) ||
      !digestValue(a.promptDigest) ||
      !boundedStrings(a.citations)
    )
      return;
    advice = {
      model: a.model,
      effort: a.effort,
      promptDigest: a.promptDigest,
      citations: a.citations,
    };
  } else if (
    row.restatedIntent !== null ||
    row.questions.length ||
    row.refusals.length
  ) {
    // The deterministic floor does not invent advisor suggestions.
    return;
  }
  const refusals: ProposalView["refusals"] = [];
  for (const raw of row.refusals) {
    const r = object(raw);
    if (
      !r ||
      typeof r.ordinal !== "number" ||
      !Number.isSafeInteger(r.ordinal) ||
      r.ordinal < 0 ||
      (r.axis !== "routing" &&
        r.axis !== "scope" &&
        r.axis !== "maxTasks" &&
        r.axis !== "needsHuman") ||
      !text(r.detail)
    )
      return;
    refusals.push({ ordinal: r.ordinal, axis: r.axis, detail: r.detail });
  }
  const candidates: ProposalView["candidates"] = [];
  for (const value of row.candidates) {
    const candidate = object(value);
    if (
      !candidate ||
      !id(candidate.seshId) ||
      !text(candidate.title) ||
      typeof candidate.score !== "number" ||
      !Number.isFinite(candidate.score) ||
      candidate.score < 0 ||
      candidate.score > 1 ||
      (candidate.comparedOn !== "goal" && candidate.comparedOn !== "title")
    )
      return;
    candidates.push({
      seshId: candidate.seshId,
      title: candidate.title,
      score: candidate.score,
      comparedOn: candidate.comparedOn,
    });
  }
  return {
    schemaVersion: 2,
    contextId: row.contextId,
    contextDigest: row.contextDigest,
    restatedIntent: row.restatedIntent,
    questions: row.questions,
    needsHuman: row.needsHuman,
    advice,
    refusals,
    proposalId: row.proposalId,
    digest: row.digest,
    projectId,
    state: row.state,
    title: row.title,
    intent: goal.intent,
    recommendation: row.recommendation,
    targetSeshId: row.targetSeshId,
    targetSeshVersion: row.targetSeshVersion,
    reason: row.reason,
    confirmable: row.confirmable,
    blockedReason: row.blockedReason,
    expiresAt: row.expiresAt,
    candidates,
    assumptions: row.assumptions,
    risks: row.risks,
  };
}

// Only the trusted launcher may supply state and executable paths. The renderer
// receives opaque tokens, never a state path, raw repository path or CLI payload.
export function createProjectsFixture(
  state: string,
  node: string,
  cli: string,
  cwd: string,
  scaleTest = false,
  options: {
    persistent?: boolean;
    commit?: string;
    path?: string;
    home?: string;
    snapshot?: string;
  } = {},
) {
  const info = lstatSync(state);
  if (
    realpathSync(state) !== state ||
    dirname(state) !== realpathSync(tmpdir()) ||
    !/^pods-ui-fixture-[a-zA-Z0-9]+$/.test(basename(state)) ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0
  )
    throw new Error("Invalid fixture state");
  const repositories = join(state, "repositories");
  // The normal app never opts in to the generated scale-test names.
  const allowedNames = scaleTest ? scaleFixtureNames : fixtureNames;
  const rootsFile = join(state, "desktop-roots.json");
  const authorizedRoots = new Set<string>(
    options.persistent && existsSync(rootsFile)
      ? JSON.parse(readFileSync(rootsFile, "utf8"))
      : [],
  );
  function authorize(root: string) {
    authorizedRoots.add(root);
    writeFileSync(rootsFile, JSON.stringify([...authorizedRoots]), {
      mode: 0o600,
    });
  }
  let selection: { token: string; root: string } | undefined;
  let busy = false;
  function safeRoot(root: string): boolean {
    try {
      return (
        (options.persistent
          ? authorizedRoots.has(root)
          : allowedNames.some((name) => root === join(repositories, name))) &&
        realpathSync(root) === root &&
        lstatSync(root).isDirectory() &&
        realpathSync(join(root, ".git")) === join(root, ".git") &&
        lstatSync(join(root, ".git")).isDirectory()
      );
    } catch {
      return false;
    }
  }
  function project(value: unknown): ProjectView | undefined {
    const row = object(value);
    if (
      !row ||
      !id(row.id) ||
      typeof row.canonicalRoot !== "string" ||
      !safeRoot(row.canonicalRoot) ||
      (row.dirty !== null && typeof row.dirty !== "boolean")
    )
      return;
    return { id: row.id, name: basename(row.canonicalRoot), dirty: row.dirty };
  }
  async function command(
    operation:
      | "run.prepare"
      | "run.start"
      | "run.status"
      | "run.respond"
      | "run.stop"
      | "run.reconcile"
      | "run.events"
      | "verification.history"
      | "project.list"
      | "project.register"
      | "sesh.list"
      | "conductor.propose"
      | "conductor.get"
      | "conductor.confirm"
      | "goal.list"
      | ContractOperation,
    input: object,
  ): Promise<Result<unknown>> {
    try {
      if (options.snapshot) {
        const manifest = readFileSync(
          join(cwd, "desktop-snapshot.json"),
          "utf8",
        );
        if (
          createHash("sha256").update(manifest).digest("hex") !==
          options.snapshot
        )
          return fail("stale_revision", "Pinned backend manifest changed.");
        for (const entry of JSON.parse(manifest) as {
          path: string;
          sha256: string;
        }[]) {
          const path = join(cwd, entry.path);
          if (
            realpathSync(path) !== path ||
            createHash("sha256").update(readFileSync(path)).digest("hex") !==
              entry.sha256
          )
            return fail(
              "stale_revision",
              "Pinned backend source changed. Relaunch the committed candidate.",
            );
        }
      }
      const { stdout, stderr } = await execute(
        node,
        [
          "--disable-warning=ExperimentalWarning",
          cli,
          state,
          operation,
          JSON.stringify(input),
        ],
        {
          cwd,
          env: {
            TZ: "UTC",
            TMPDIR: realpathSync(tmpdir()),
            ...(options.persistent
              ? { HOME: options.home, PATH: options.path }
              : {}),
          },
          encoding: "utf8",
          timeout: 45000,
          maxBuffer: 1024 * 1024,
        },
      );
      const result = object(JSON.parse(stdout));
      return !stderr && result?.ok === true && Object.hasOwn(result, "result")
        ? { ok: true, result: result.result }
        : unavailable();
    } catch (error) {
      const e = error as { code?: unknown; stderr?: unknown; stdout?: unknown };
      if (e.code === 2 && e.stdout === "" && typeof e.stderr === "string") {
        try {
          const result = object(JSON.parse(e.stderr));
          const detail = object(result?.error);
          if (
            result?.ok === false &&
            typeof detail?.code === "string" &&
            Object.hasOwn(errors, detail.code)
          )
            return fail(detail.code, errors[detail.code]);
        } catch {
          /* fail closed */
        }
      }
      return unavailable();
    }
  }
  async function exclusive<T>(
    action: () => Promise<Result<T>>,
  ): Promise<Result<T>> {
    if (busy) return fail("busy", "A fixture request is already running.");
    busy = true;
    try {
      return await action();
    } catch {
      return unavailable();
    } finally {
      busy = false;
    }
  }
  async function list(): Promise<Result<ProjectView[]>> {
    const response = await command("project.list", {});
    if (!response.ok) return response;
    if (!Array.isArray(response.result) || response.result.length > 100)
      return unavailable();
    const rows = response.result.map(project);
    if (
      rows.some((row) => !row) ||
      new Set(rows.map((row) => row?.id)).size !== rows.length
    )
      return unavailable();
    return { ok: true, result: rows as ProjectView[] };
  }
  async function scope(projectId: unknown): Promise<Result<string>> {
    if (!id(projectId)) return fail("invalid_input", errors.invalid_input);
    const projects = await list();
    if (!projects.ok) return projects;
    return projects.result.some((row) => row.id === projectId)
      ? { ok: true, result: projectId }
      : fail("not_found", errors.not_found);
  }
  function contractRequest<T>(
    projectId: unknown,
    sessionId: unknown,
    action: (api: ReturnType<typeof contractFixture>) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    return exclusive(async () => {
      if (!id(sessionId)) return fail("invalid_input", errors.invalid_input);
      const scoped = await scope(projectId);
      if (!scoped.ok) return scoped;
      return action(
        contractFixture(command, {
          projectId: scoped.result,
          seshId: sessionId,
        }),
      );
    });
  }
  if (options.persistent)
    for (const name of fixtureNames)
      authorizedRoots.add(join(repositories, name));
  const native = Boolean(
    options.persistent &&
      options.commit &&
      existsSync(join(cwd, "apps/cli/src/native-run.ts")),
  );
  const workspaceInfo = {
    persistent: Boolean(options.persistent),
    commit: options.commit ?? null,
    native,
    statePath: options.persistent ? state : "Disposable workspace",
    reason: native
      ? "Committed native-run v1 candidate. Host setup and explicit launch consent still required."
      : "Native execution requires a pinned committed backend containing native-run v1.",
  };
  const executeRequest = createExecutionBridge(
    state,
    workspaceInfo,
    (operation, input) =>
      command(operation as Parameters<typeof command>[0], input),
  );
  let nativeServer: ChildProcess | undefined;
  let nativeServerError = false;
  return {
    startNativeHost: () =>
      exclusive(async (): Promise<Result<string>> => {
        if (!native) return fail("unsupported", workspaceInfo.reason);
        const guard = await command("project.list", {});
        if (!guard.ok) return guard;
        if (existsSync(join(state, "t3/server.json")))
          return {
            ok: true,
            result:
              "Native host is configured. Prepare a launch to check readiness.",
          };
        if (
          nativeServer &&
          nativeServer.exitCode === null &&
          !nativeServerError
        )
          return {
            ok: true,
            result:
              "Native host is still starting. Prepare will check readiness.",
          };
        nativeServerError = false;
        nativeServer = spawn(
          node,
          [
            "--disable-warning=ExperimentalWarning",
            join(cwd, "apps/cli/src/native-server.ts"),
            state,
          ],
          {
            cwd,
            env: {
              HOME: options.home,
              PATH: options.path,
              TMPDIR: realpathSync(tmpdir()),
              TZ: "UTC",
            },
            stdio: "ignore",
          },
        );
        nativeServer.once("error", () => {
          nativeServerError = true;
        });
        return {
          ok: true,
          result:
            "Native host startup requested. No agent was launched. Prepare checks host readiness; inspect local server logs if it fails.",
        };
      }),
    workspaceInfo: async () => ({ ok: true as const, result: workspaceInfo }),
    execution: (request: unknown) =>
      exclusive(async () => {
        const r = object(request);
        const scoped = await scope(r?.projectId);
        if (!scoped.ok) return scoped;
        return executeRequest(request);
      }),
    pickerRoot: repositories,
    staffPlan: (
      p: unknown,
      s: unknown,
      goal: unknown,
      revision: unknown,
      selection: unknown,
    ) => contractRequest(p, s, (a) => a.staffPlan(goal, revision, selection)),
    listBriefs: (p: unknown, s: unknown, revision: unknown) =>
      contractRequest(p, s, (a) => a.listBriefs(revision)),
    inspectBriefContext: (
      p: unknown,
      s: unknown,
      revision: unknown,
      brief: unknown,
    ) => contractRequest(p, s, (a) => a.inspectBriefContext(revision, brief)),
    readPlan: (p: unknown, s: unknown, revision: unknown) =>
      contractRequest(p, s, (a) => a.readPlan(revision)),
    draftPlan: (
      p: unknown,
      s: unknown,
      goal: unknown,
      revision: unknown,
      path: unknown,
      expected: unknown,
    ) =>
      contractRequest(p, s, (a) => a.draftPlan(goal, revision, path, expected)),
    readContract: (
      p: unknown,
      s: unknown,
      plan: unknown,
      task: unknown,
      revision: unknown,
    ) => contractRequest(p, s, (a) => a.readContract(plan, task, revision)),
    listDocuments: (p: unknown, s: unknown) =>
      contractRequest(p, s, (a) => a.listDocuments()),
    openDocument: (
      p: unknown,
      s: unknown,
      artifact: unknown,
      revision: unknown,
      digest: unknown,
    ) =>
      contractRequest(p, s, (a) => a.openDocument(artifact, revision, digest)),
    writeDefinition: (
      p: unknown,
      s: unknown,
      artifact: unknown,
      body: unknown,
    ) => contractRequest(p, s, (a) => a.writeDefinition(artifact, body)),
    draftAcceptance: (
      p: unknown,
      s: unknown,
      plan: unknown,
      task: unknown,
      expected: unknown,
      artifact: unknown,
      revision: unknown,
      digest: unknown,
    ) =>
      contractRequest(p, s, (a) =>
        a.draftAcceptance(plan, task, expected, artifact, revision, digest),
      ),
    decideAcceptance: (
      p: unknown,
      s: unknown,
      plan: unknown,
      task: unknown,
      revision: unknown,
      digest: unknown,
      decision: unknown,
    ) =>
      contractRequest(p, s, (a) =>
        a.decideAcceptance(plan, task, revision, digest, decision),
      ),

    goals(projectId: unknown, sessionId: unknown): Promise<Result<GoalView[]>> {
      return exclusive(async () => {
        if (!id(sessionId)) return fail("invalid_input", errors.invalid_input);
        const scoped = await scope(projectId);
        if (!scoped.ok) return scoped;
        const response = await command("goal.list", {
          projectId: scoped.result,
          seshId: sessionId,
          limit: 50,
        });
        if (!response.ok) return response;
        if (!Array.isArray(response.result) || response.result.length > 50)
          return unavailable();
        const goals: GoalView[] = [];
        for (const value of response.result) {
          const row = object(value);
          if (
            !row ||
            !id(row.goalId) ||
            row.seshId !== sessionId ||
            typeof row.revision !== "number" ||
            !Number.isSafeInteger(row.revision) ||
            row.revision < 1 ||
            !text(row.intent, 2000)
          )
            return unavailable();
          goals.push({
            goalId: row.goalId,
            revision: row.revision,
            intent: row.intent,
          });
        }
        return { ok: true, result: goals };
      });
    },
    propose(
      projectId: unknown,
      intent: unknown,
      key: unknown,
    ): Promise<Result<ProposalView>> {
      return exclusive(async () => {
        if (!text(intent, 2000) || !intent.trim() || !id(key))
          return fail("invalid_input", errors.invalid_input);
        const scoped = await scope(projectId);
        if (!scoped.ok) return scoped;
        const result = await command("conductor.propose", {
          projectId: scoped.result,
          intent,
          idempotencyKey: key,
        });
        if (!result.ok) return result;
        const row = proposalView(
          object(result.result)?.proposal,
          scoped.result,
        );
        return row ? { ok: true, result: row } : unavailable();
      });
    },
    getProposal(
      projectId: unknown,
      proposalId: unknown,
    ): Promise<Result<ProposalView>> {
      return exclusive(async () => {
        if (!id(proposalId)) return fail("invalid_input", errors.invalid_input);
        const scoped = await scope(projectId);
        if (!scoped.ok) return scoped;
        const result = await command("conductor.get", {
          projectId: scoped.result,
          proposalId,
        });
        if (!result.ok) return result;
        const row = proposalView(result.result, scoped.result);
        return row && row.proposalId === proposalId
          ? { ok: true, result: row }
          : unavailable();
      });
    },
    decideProposal(
      projectId: unknown,
      proposalId: unknown,
      digest: unknown,
      decision: unknown,
      key: unknown,
    ): Promise<Result<ConfirmationView>> {
      return exclusive<ConfirmationView>(async () => {
        if (
          !id(proposalId) ||
          !digestValue(digest) ||
          !id(key) ||
          (decision !== "confirm" && decision !== "cancel")
        )
          return fail("invalid_input", errors.invalid_input);
        const scoped = await scope(projectId);
        if (!scoped.ok) return scoped;
        const result = await command("conductor.confirm", {
          projectId: scoped.result,
          proposalId,
          digest,
          decision,
          idempotencyKey: key,
        });
        if (!result.ok) return result;
        const row = object(result.result);
        if (
          !row ||
          row.proposalId !== proposalId ||
          row.decision !== decision ||
          row.dispatched !== false ||
          typeof row.replayed !== "boolean"
        )
          return unavailable();
        if (decision === "cancel") {
          if (
            row.state !== "canceled" ||
            row.action !== null ||
            row.sesh !== null ||
            row.goal !== null
          )
            return unavailable();
          return {
            ok: true,
            result: {
              proposalId,
              decision,
              action: null,
              session: null,
              goal: null,
              dispatched: false,
              replayed: row.replayed,
            },
          };
        }
        const session = sessionView(row.sesh, scoped.result),
          goal = object(row.goal);
        if (
          row.state !== "confirmed" ||
          (row.action !== "attach" && row.action !== "create") ||
          !session ||
          !goal ||
          !id(goal.goalId) ||
          goal.seshId !== session.id ||
          typeof goal.revision !== "number" ||
          !Number.isSafeInteger(goal.revision) ||
          goal.revision < 1 ||
          !text(goal.intent, 2000)
        )
          return unavailable();
        return {
          ok: true,
          result: {
            proposalId,
            decision,
            action: row.action,
            session,
            goal: {
              goalId: goal.goalId,
              revision: goal.revision,
              intent: goal.intent,
            },
            dispatched: false,
            replayed: row.replayed,
          },
        };
      });
    },
    list: () => exclusive(list),
    async choose(
      pick: () => Promise<string | null>,
    ): Promise<Result<Selection | null>> {
      return exclusive(async () => {
        selection = undefined;
        const root = await pick();
        if (root === null) return { ok: true, result: null };
        if (options.persistent) {
          try {
            if (
              realpathSync(root) !== root ||
              !lstatSync(root).isDirectory() ||
              realpathSync(join(root, ".git")) !== join(root, ".git") ||
              !lstatSync(join(root, ".git")).isDirectory()
            )
              return fail("wrong_repo", errors.wrong_repo);
            authorize(root);
          } catch {
            return fail("wrong_repo", errors.wrong_repo);
          }
        }
        if (!safeRoot(root)) return fail("outside_scope", errors.outside_scope);
        const token = randomUUID();
        selection = { token, root };
        return { ok: true, result: { token, name: basename(root) } };
      });
    },
    discard(token: unknown): Promise<Result<null>> {
      return exclusive(async () => {
        if (!id(token) || token !== selection?.token)
          return fail("invalid_input", "No matching folder selection.");
        selection = undefined;
        return { ok: true, result: null };
      });
    },
    register(token: unknown): Promise<Result<ProjectView>> {
      return exclusive(async () => {
        if (
          !id(token) ||
          token !== selection?.token ||
          !safeRoot(selection.root)
        )
          return fail("invalid_input", "Choose a fixture repository again.");
        const response = await command("project.register", {
          root: selection.root,
        });
        if (!response.ok) return response;
        const row = project(response.result);
        if (!row) return unavailable();
        selection = undefined;
        return { ok: true, result: row };
      });
    },
    sessions(
      projectId: unknown,
      afterId?: unknown,
    ): Promise<Result<SessionView[]>> {
      return exclusive(async () => {
        if (!id(projectId) || (afterId !== undefined && !id(afterId)))
          return fail("invalid_input", errors.invalid_input);
        const projects = await list();
        if (!projects.ok) return projects;
        if (!projects.result.some((row) => row.id === projectId))
          return fail("not_found", errors.not_found);
        const response = await command("sesh.list", {
          projectId,
          afterId,
          limit: 50,
        });
        if (!response.ok) return response;
        if (!Array.isArray(response.result) || response.result.length > 50)
          return unavailable();
        const rows: SessionView[] = [];
        for (const value of response.result) {
          const row = object(value);
          if (
            !row ||
            !id(row.id) ||
            row.projectId !== projectId ||
            typeof row.title !== "string" ||
            row.title.length > 4096 ||
            (row.status !== "draft" && row.status !== "canceled") ||
            typeof row.changedAt !== "string" ||
            row.changedAt.length > 64 ||
            !Number.isFinite(Date.parse(row.changedAt))
          )
            return unavailable();
          rows.push({
            id: row.id,
            title: row.title,
            status: row.status,
            changedAt: row.changedAt,
          });
        }
        if (new Set(rows.map((row) => row.id)).size !== rows.length)
          return unavailable();
        return { ok: true, result: rows };
      });
    },
  };
}
