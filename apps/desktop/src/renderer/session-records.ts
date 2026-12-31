// What the Conversation and Team screens show, derived only from stored records.
// Nothing here invents a turn, a state or a receipt: an absent record stays absent.
import type { Json } from "../host/core-workspace.mts";

export type Row = Record<string, Json>;

export type Member = {
  agentId: string;
  name: string;
  role: string;
  model: string;
  effort: string;
  permission: string;
};
export type GoalRecord = { goalId: string; intent: string; createdAt?: string };
export type Party = {
  kind: "user" | "agent" | "conductor";
  id: string;
  name: string;
};
export type ThreadMessage = {
  id: string;
  kind: string;
  body: string;
  at: string;
  from: Party;
  to: Party;
  runKey: string | null;
  depth: number;
  delivery: "delivered" | "waiting" | "expired";
};
export type TurnState =
  | "working"
  | "passed"
  | "check_failed"
  | "rejected"
  | "inconclusive"
  | "check_error"
  | "failed"
  | "cancelled"
  | "uncertain"
  | "finished"
  /** Finished, and the latest team run says nothing about it. */
  | "unlisted";
export type ThreadItem =
  | { type: "goal"; id: string; at: string; intent: string }
  | {
      type: "turn";
      id: string;
      at: string;
      runKey: string;
      name: string;
      role: string;
      taskId: string;
      model: string;
      state: TurnState;
      messages: ThreadMessage[];
    }
  | { type: "message"; id: string; at: string; message: ThreadMessage }
  | {
      type: "notice";
      id: string;
      at: string;
      tone: "plain" | "attention";
      text: string;
    };

export const str = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;
export const obj = (value: unknown): Row =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
export const list = (value: unknown): Row[] =>
  Array.isArray(value) ? value.map(obj) : [];

export function readMember(row: Row): Member {
  return {
    agentId: str(row.agentId),
    name: str(row.name, "Unnamed agent"),
    role: str(row.role, "unknown role"),
    model: str(row.model, "model unknown"),
    effort: str(row.effort, "effort unknown"),
    permission: str(row.permission),
  };
}

export function readMessage(
  row: Row,
  members: readonly Member[],
): ThreadMessage {
  const party = (kind: unknown, id: unknown): Party => {
    if (kind === "user") return { kind: "user", id: str(id), name: "You" };
    if (kind === "conductor")
      return { kind: "conductor", id: str(id), name: "Conductor" };
    return {
      kind: "agent",
      id: str(id),
      // A removed member keeps its messages but no longer has a current name.
      name: members.find((m) => m.agentId === id)?.name ?? "Former member",
    };
  };
  return {
    id: str(row.messageId),
    kind: str(row.kind, "note"),
    body: str(row.body),
    at: str(row.createdAt),
    from: party(row.senderKind, row.senderId),
    to: party(row.recipientKind, row.recipientId),
    runKey: typeof row.sourceRunKey === "string" ? row.sourceRunKey : null,
    depth: typeof row.depth === "number" ? row.depth : 0,
    // Delivery only says the text was put in a launch. It is not an answer.
    delivery:
      Array.isArray(row.deliveries) && row.deliveries.length
        ? "delivered"
        : row.expired === true
          ? "expired"
          : "waiting",
  };
}

const outcomes: Record<string, TurnState> = {
  verified: "passed",
  check_failed: "check_failed",
  rejected: "rejected",
  inconclusive: "inconclusive",
  check_error: "check_error",
  failed: "failed",
};
const attempts: Record<string, TurnState> = {
  starting: "working",
  running: "working",
  succeeded: "finished",
  failed: "failed",
  cancelled: "cancelled",
  uncertain: "uncertain",
};

/** The run's outcome: the team's judgement first, else the attempt itself. */
export function turnState(run: Row, team: Row | undefined): TurnState {
  const judged = list(team?.events)
    .filter((e) => e.type === "run.processed" && e.runKey === run.runKey)
    .at(-1);
  const outcome = str(obj(judged?.payload).outcome);
  if (outcomes[outcome]) return outcomes[outcome];
  const attempt = attempts[str(run.attempt)] ?? "uncertain";
  // The team record covers only its latest run, so an older turn's result
  // is unread here rather than missing.
  const listed = list(team?.tasks).some(
    (t) => Array.isArray(t.runKeys) && t.runKeys.includes(run.runKey as Json),
  );
  return attempt === "finished" && typeof team?.grantId === "string" && !listed
    ? "unlisted"
    : attempt;
}

/**
 * A run completes only when every task has passed, including one it never had
 * to start. Such a task arrives as "pending" and must not read as unchecked.
 */
export function readTeam(team: Row): Row {
  if (team.state !== "complete") return team;
  return {
    ...team,
    tasks: list(team.tasks).map((t) =>
      t.state === "pending" ? { ...t, state: "verified" } : t,
    ),
  };
}

/**
 * The team record only while it speaks for the current plan. Task results of a
 * run authorized for another revision say nothing about these tasks.
 */
export function planTeam(team: Row | undefined, heads: Row | undefined) {
  const granted = team?.planRevision;
  const current = obj(heads?.plan).revision;
  return typeof granted === "number" &&
    typeof current === "number" &&
    granted !== current
    ? undefined
    : team;
}

const blockedReasons: Record<string, string> = {
  run_failed: "A run did not finish successfully.",
  repair_limit: "The repair limit is used up. This needs you.",
  run_limit: "The approved number of runs is used up.",
  plan_changed: "The plan was revised after you authorized the team.",
  contract_changed: "Required checks changed after you authorized the team.",
  check_error: "A protected check could not run.",
  review_inconclusive: "The reviewer gave no verdict.",
  review_rejected:
    "The reviewer asked for changes and nothing can repair them.",
  nothing_ready: "No task can start.",
  not_dispatched: "A run was never recorded.",
};

export function buildThread(input: {
  goals: readonly GoalRecord[];
  members: readonly Member[];
  messages: readonly Row[];
  runs: readonly Row[];
  team?: Row;
}): ThreadItem[] {
  const messages = input.messages.map((m) => readMessage(m, input.members));
  const items: ThreadItem[] = input.goals.map((g) => ({
    type: "goal",
    id: g.goalId,
    at: g.createdAt ?? "",
    intent: g.intent,
  }));
  const runKeys = new Set<string>();
  for (const run of input.runs) {
    const runKey = str(run.runKey);
    runKeys.add(runKey);
    const agent = obj(run.agent);
    items.push({
      type: "turn",
      id: runKey,
      at: str(run.createdAt),
      runKey,
      name: str(agent.name, "Unnamed worker"),
      role: str(agent.role, str(run.taskId)),
      taskId: str(run.taskId),
      model: str(run.model),
      state: turnState(run, input.team),
      messages: messages.filter((m) => m.runKey === runKey),
    });
  }
  for (const message of messages)
    if (!message.runKey || !runKeys.has(message.runKey))
      items.push({
        type: "message",
        id: message.id,
        at: message.at,
        message,
      });
  for (const event of list(input.team?.events)) {
    const id = `team-${String(event.sequence)}`;
    const at = str(event.at);
    const payload = obj(event.payload);
    if (event.type === "grant.completed")
      items.push({
        type: "notice",
        id,
        at,
        tone: "plain",
        text: "Every task passed its checks. The work stays on the worker branches; nothing was merged.",
      });
    else if (event.type === "grant.stopped")
      items.push({
        type: "notice",
        id,
        at,
        tone: "plain",
        text: "Stopped. Unfinished work is neither failed nor done; changes stay in each worktree.",
      });
    else if (event.type === "grant.blocked")
      items.push({
        type: "notice",
        id,
        at,
        tone: "attention",
        text: [
          blockedReasons[str(payload.reason)] ?? "The team is blocked.",
          str(payload.detail),
        ]
          .filter(Boolean)
          .join(" "),
      });
    else if (event.type === "repair.requested")
      items.push({
        type: "notice",
        id,
        at,
        tone: "attention",
        text: `Repair requested for ${str(event.taskId, "a task")}.`,
      });
  }
  // Records without a time keep their given order, ahead of timed ones.
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

export type Presence = "Working" | "Needs you" | "Waiting" | "Idle" | "Unknown";
export type PlanTask = {
  id: string;
  role: string;
  expectedResult: string;
  scope: { access: string; path: string }[];
  dependsOn?: string[];
};
export type TeamNode = Member & {
  presence: Presence;
  taskId?: string;
  task?: PlanTask;
  taskState?: string;
  runKeys: string[];
};

export function readPlanTasks(heads: Row | undefined): PlanTask[] {
  return list(obj(obj(heads?.plan).contract).tasks).map((t) => ({
    id: str(t.id),
    role: str(t.role),
    expectedResult: str(t.expectedResult),
    scope: list(t.scope).map((s) => ({
      access: str(s.access),
      path: str(s.path),
    })),
    dependsOn: Array.isArray(t.dependsOn)
      ? t.dependsOn.filter((d): d is string => typeof d === "string")
      : [],
  }));
}

export function teamNodes(input: {
  members: readonly Member[];
  tasks: readonly PlanTask[];
  assignments: readonly Row[];
  runs: readonly Row[];
  team?: Row;
  /** Run keys that are waiting for an answer to a permission request. */
  asking: readonly string[];
}): TeamNode[] {
  const teamTasks = list(input.team?.tasks);
  const granted = str(input.team?.state);
  return input.members.map((member) => {
    const assigned = input.assignments.filter(
      (a) => a.agentId === member.agentId,
    );
    const own = teamTasks.filter((t) => t.agentId === member.agentId);
    const current =
      own.find((t) => t.state === "running") ??
      own.find((t) => t.state !== "verified") ??
      own.at(-1);
    const taskId = str(current?.taskId) || str(assigned[0]?.taskId);
    const runs = input.runs.filter(
      (r) => obj(r.agent).agentId === member.agentId,
    );
    const runKeys = runs.map((r) => str(r.runKey));
    const running = runs.some((r) =>
      ["starting", "running"].includes(str(r.attempt)),
    );
    const presence: Presence = runKeys.some((k) => input.asking.includes(k))
      ? "Needs you"
      : running || (granted === "running" && current?.state === "running")
        ? "Working"
        : !input.team
          ? "Unknown"
          : ["ready", "running"].includes(granted) &&
              ["pending", "stale"].includes(str(current?.state))
            ? "Waiting"
            : "Idle";
    return {
      ...member,
      presence,
      taskId: taskId || undefined,
      task: input.tasks.find((t) => t.id === taskId),
      taskState: str(current?.state) || undefined,
      runKeys,
    };
  });
}

/** "@Name rest" names the recipient. The longest matching name wins. */
export function parseDraft(
  draft: string,
  members: readonly Member[],
): { recipient?: Member; body: string } {
  const recipient = [...members]
    .sort((a, b) => b.name.length - a.name.length)
    .find(
      (m) =>
        draft === `@${m.name}` ||
        draft.startsWith(`@${m.name} `) ||
        draft.startsWith(`@${m.name}\n`),
    );
  if (!recipient) return { body: draft.trim() };
  return { recipient, body: draft.slice(recipient.name.length + 1).trim() };
}

export function addressDraft(
  draft: string,
  name: string,
  members: readonly Member[],
): string {
  const { recipient, body } = parseDraft(draft, members);
  return `@${name} ${recipient ? body : draft.trim()}`;
}

export type StepState =
  | "Done"
  | "In progress"
  | "Waiting"
  | "Failed"
  | "Blocked"
  | "Unknown";
export type PlanStepView = {
  id: string;
  title: string;
  state: StepState;
  note?: string;
  expected: string;
  /** Set only for a current Session member, so it can be messaged. */
  owner?: string;
  after: string[];
  edits: string[];
  reads: string[];
  contract?: { revision: number; decision: string | null };
  goalCurrent: boolean;
};

const roleTitles: Record<string, string> = {
  pm: "Product scope",
  "tech-lead": "Technical design",
  backend: "Backend",
  design: "Design",
  qa: "QA",
  reviewer: "Review",
  verifier: "Verification",
  docs: "Documentation",
};
const failures: Record<string, string> = {
  check_failed: "A protected check failed.",
  rejected: "The reviewer asked for changes.",
  inconclusive: "The reviewer gave no verdict.",
  check_error: "A protected check could not run.",
  failed: "The run did not finish.",
};

/** One step per planned task. Only the team's judgement can make a step Done. */
export function planSteps(input: {
  heads?: Row;
  members: readonly Member[];
  assignments: readonly Row[];
  runs: readonly Row[];
  team?: Row;
  loaded: boolean;
}): { steps: PlanStepView[] | undefined; warning?: string } {
  if (!input.loaded || !input.heads) return { steps: undefined };
  const tasks = readPlanTasks(input.heads);
  const revision = obj(input.heads.plan).revision;
  const heads = list(input.heads.tasks);
  // A grant for another plan revision says nothing about these tasks.
  const granted = typeof input.team?.planRevision === "number";
  const current = granted && input.team?.planRevision === revision;
  const warning =
    granted && !current
      ? `The team run was authorized for plan r${String(input.team?.planRevision)}; the plan is now r${String(revision)}.`
      : undefined;
  const teamTasks = current ? list(input.team?.tasks) : [];
  const grant = current ? str(input.team?.state) : "none";
  const blocked = list(input.team?.events)
    .filter((e) => e.type === "grant.blocked")
    .at(-1);
  const title = (task: PlanTask) => taskTitle(tasks, task);
  const stateOf = (id: string) =>
    str(teamTasks.find((t) => t.taskId === id)?.state, "pending");
  const titleOf = (id: string) => {
    const found = tasks.find((t) => t.id === id);
    return found ? title(found) : id;
  };
  const steps = tasks.map((task): PlanStepView => {
    const head = heads.find((h) => h.taskId === task.id);
    const acceptance = obj(head?.acceptance);
    const contract =
      typeof acceptance.revision === "number"
        ? {
            revision: acceptance.revision,
            decision: str(acceptance.decision) || null,
          }
        : undefined;
    const run = teamTasks.find((t) => t.taskId === task.id);
    const agentId =
      str(run?.agentId) ||
      str(input.assignments.find((a) => a.taskId === task.id)?.agentId);
    const after = task.dependsOn ?? [];
    const waitingOn = after.filter((id) => stateOf(id) !== "verified");
    const raw = stateOf(task.id);
    let state: StepState = "Waiting";
    let note: string | undefined;
    if (raw === "verified") state = "Done";
    else if (failures[raw]) {
      state = grant === "blocked" ? "Blocked" : "Failed";
      note = failures[raw];
    } else if (raw === "running") {
      const repairs = typeof run?.repairs === "number" ? run.repairs : 0;
      if (grant === "running") {
        state = "In progress";
        note = repairs ? `Repairing, attempt ${repairs + 1}` : "Running";
      } else {
        state = "Blocked";
        note = "The team stopped before this run was judged.";
      }
    } else if (raw === "stale")
      note = "An earlier step was redone, so this runs again.";
    else if (grant === "blocked" && obj(blocked?.payload).taskId === task.id) {
      state = "Blocked";
      note =
        blockedReasons[str(obj(blocked?.payload).reason)] ??
        "The team is blocked.";
    } else if (waitingOn.length)
      note = `Waiting for ${waitingOn.map(titleOf).join(", ")}`;
    else if (contract?.decision !== "approved")
      note = contract ? "Checks are not approved" : "No checks drafted";
    else if (input.runs.some((r) => r.taskId === task.id) && !run)
      note = "Run by hand. The team has not verified it.";
    else note = "Not started";
    return {
      id: task.id,
      title: title(task),
      state,
      note,
      expected: task.expectedResult,
      owner: input.members.find((m) => m.agentId === agentId)?.name,
      after: after.map(titleOf),
      edits: task.scope.filter((s) => s.access === "write").map((s) => s.path),
      reads: task.scope.filter((s) => s.access !== "write").map((s) => s.path),
      contract,
      goalCurrent: head?.goalCurrent !== false,
    };
  });
  return { steps, warning };
}

/** A short name for a task: its role, plus the id when two share a role. */
export function taskTitle(tasks: readonly PlanTask[], task: PlanTask): string {
  const shared = tasks.filter((t) => t.role === task.role).length > 1;
  return (roleTitles[task.role] ?? task.role) + (shared ? ` · ${task.id}` : "");
}

export type CheckResult =
  | "Passed"
  | "Failed"
  | "Not run"
  | "Preexisting"
  | "Setup error"
  | "Unknown"
  | "Stale";
/** Everything stored about one task's checks, as read for the Checks screen. */
export type TaskProof = {
  taskId: string;
  title: string;
  decision: string | null;
  contract?: {
    revision: number;
    digest: string;
    criteria: { id: string; expected: string; required: boolean }[];
  };
  receipts: Row[];
  /** `candidate` is the build the backend was asked about. */
  gate?: { ready: boolean; blockers: string[]; candidate?: string };
  gateError?: { code: string; message: string };
};
export type CheckRow = {
  key: string;
  taskId: string;
  criterionId?: string;
  task: string;
  criterion: string;
  required: boolean;
  tests: string[];
  result: CheckResult;
  reason?: string;
  build?: string;
  verifier?: string;
  attempt: number;
  receipt?: Row;
};

const results: Record<string, CheckResult> = {
  PASS: "Passed",
  FAIL: "Failed",
  TAMPERED: "Failed",
  BASELINE_FAIL: "Preexisting",
  SETUP_ERROR: "Setup error",
  TIMEOUT: "Setup error",
  SKIPPED: "Not run",
  STALE: "Stale",
  UNKNOWN: "Unknown",
};

/** One row per criterion. A pass counts only while the backend says it is current. */
export function checkRows(proofs: readonly TaskProof[]): CheckRow[] {
  return proofs.flatMap((proof): CheckRow[] => {
    const base = { taskId: proof.taskId, task: proof.title };
    if (!proof.contract)
      return [
        {
          ...base,
          key: proof.taskId,
          criterion: "No checks drafted",
          required: true,
          tests: [],
          result: "Not run",
          reason: "This task has no acceptance contract.",
          attempt: 0,
        },
      ];
    const contract = proof.contract;
    return contract.criteria.map((criterion): CheckRow => {
      const own = proof.receipts
        .filter((r) => obj(r.binding).criterionId === criterion.id)
        .sort((a, b) => str(a.endedAt).localeCompare(str(b.endedAt)));
      const receipt = own.at(-1);
      const row = {
        ...base,
        key: `${proof.taskId}:${criterion.id}`,
        criterionId: criterion.id,
        criterion: criterion.expected,
        required: criterion.required,
        attempt: own.length,
        tests: Array.isArray(receipt?.expected)
          ? receipt.expected.filter((t): t is string => typeof t === "string")
          : [],
      };
      if (!receipt)
        return {
          ...row,
          result: "Not run",
          reason:
            proof.decision === "approved"
              ? undefined
              : "The checks are not approved yet.",
        };
      const recorded = results[str(receipt.status)] ?? "Unknown";
      const stored = {
        ...row,
        receipt,
        build: str(receipt.candidateDigest).slice(0, 8),
        verifier: str(receipt.verifier),
      };
      const bound = obj(obj(receipt.binding).contract).digest;
      if (bound !== contract.digest)
        return {
          ...stored,
          result: "Stale",
          reason: "The contract changed after this result.",
        };
      if (proof.gateError?.code === "stale_revision")
        return {
          ...stored,
          result: "Stale",
          reason: "The checked files changed after this result.",
        };
      // The backend confirms one build at a time, the newest one.
      const gated = proof.gate?.candidate;
      if (gated && str(receipt.candidateDigest) !== gated)
        return {
          ...stored,
          result: "Stale",
          reason: "A newer build has been checked since this result.",
        };
      if (recorded === "Passed" && !proof.gate)
        return {
          ...stored,
          result: "Unknown",
          reason: [
            "It passed when it ran, but it cannot be confirmed current.",
            proof.gateError?.message,
          ]
            .filter(Boolean)
            .join(" "),
        };
      return {
        ...stored,
        result: recorded,
        reason: recorded === "Passed" ? undefined : str(receipt.actual),
      };
    });
  });
}

/** Met only when every required check of every task is a current pass. */
export function releaseGate(
  proofs: readonly TaskProof[],
  rows: readonly CheckRow[],
): { met: boolean; unmet: CheckRow[] } {
  const unmet = rows.filter((r) => r.required && r.result !== "Passed");
  return {
    met:
      proofs.length > 0 &&
      !unmet.length &&
      proofs.every((p) => p.decision === "approved" && p.gate?.ready === true),
    unmet,
  };
}

export type Lane = "To do" | "In progress" | "Done";
export type BoardState = {
  lane: Lane;
  state: string;
  summary: string;
  tone: "plain" | "pass" | "attention";
};

/** Where a Session sits on the board, from its team record alone. */
export function boardState(
  status: "draft" | "canceled",
  team: Row | undefined,
  /** The plan's revision now, when it has been read. */
  planRevision?: number,
): BoardState {
  if (status === "canceled")
    return {
      lane: "Done",
      state: "Canceled",
      summary: "No further work",
      tone: "plain",
    };
  if (!team)
    return {
      lane: "To do",
      state: "Not read",
      summary: "The team record has not been read",
      tone: "plain",
    };
  const tasks = list(team.tasks);
  const verified = tasks.filter((t) => t.state === "verified").length;
  const summary = tasks.length
    ? `${verified} of ${tasks.length} tasks verified`
    : "No team run yet";
  const grant = str(team.state, "none");
  const granted = team.planRevision;
  if (
    typeof granted === "number" &&
    planRevision !== undefined &&
    granted !== planRevision
  )
    return {
      lane: "In progress",
      state: "Plan changed",
      summary: `Last team run was for plan r${granted}; now r${planRevision}`,
      tone: "attention",
    };
  if (grant === "complete")
    return { lane: "Done", state: "Verified", summary, tone: "pass" };
  if (grant === "blocked")
    return {
      lane: "In progress",
      state: "Waiting on you",
      summary,
      tone: "attention",
    };
  const words: Record<string, string> = {
    running: "Working",
    ready: "Ready to run",
    stopped: "Stopped",
    expired: "Consent expired",
  };
  if (words[grant])
    return {
      lane: "In progress",
      state: words[grant],
      summary,
      tone: "plain",
    };
  return { lane: "To do", state: "To do", summary, tone: "plain" };
}

/** "3m", "2h", "5d": how long ago a record changed. */
export function ago(at: string, now = Date.now()): string {
  const passed = Math.max(0, now - Date.parse(at));
  if (!Number.isFinite(passed)) return "";
  const minutes = Math.floor(passed / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 60 / 24)}d`;
}
