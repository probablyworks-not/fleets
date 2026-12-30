import { createHash } from "node:crypto";
import {
  SchedulerError,
  type RunCheckpoint,
  type RunLookup,
  type RunStage,
  type SchedulerAdapter,
  type SchedulerIdentity,
  type WorkflowRef,
} from "./contract.ts";

/** Pinned T3 CLI transport. The caller supplies an isolated server/base command port. */
export interface T3WorkflowCommand {
  (
    argv: readonly string[],
  ): Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

// The old adapter used a different key scheme and unsupported command flags.
// Never silently adopt records made under that adapter version.
export const t3WorkflowIdentity: SchedulerIdentity = {
  namespace: "t3.workflows",
  version: "0.1.18/2",
};
const stageByState: Readonly<Record<string, RunStage>> = {
  running: "running",
  waiting: "waiting",
  paused: "waiting",
  completed: "completed",
  stopped: "failed",
  skipped: "failed",
  cancelled: "cancelled",
};

type Json = Record<string, unknown>;
function record(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SchedulerError("protocol", "Unexpected T3 workflow object");
  return value as Json;
}
function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.length)
    throw new SchedulerError("protocol", "T3 omitted " + field);
  return value;
}
export function t3WorkflowKey(lookup: RunLookup): string {
  return (
    "flock-" +
    createHash("sha256")
      .update(
        JSON.stringify([lookup.projectId, lookup.workflow, lookup.runKey]),
      )
      .digest("hex")
  );
}
const defaultTitle = (lookup: RunLookup) =>
  lookup.workflow + " " + t3WorkflowKey(lookup);
function validWorkflow(name: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name))
    throw new SchedulerError("invalid_input", "Unsupported workflow name");
}
function runRecord(value: unknown) {
  const reply = record(value),
    row = record(reply.run);
  return { reply, row, id: text(row.runId, "run ID") };
}
function owns(ref: WorkflowRef) {
  if (
    ref.scheduler.namespace !== t3WorkflowIdentity.namespace ||
    ref.scheduler.version !== t3WorkflowIdentity.version
  )
    throw new SchedulerError(
      "foreign_scheduler",
      "Reference belongs to another scheduler",
    );
}

export type T3RunStep = Readonly<{
  name: string;
  kind: string;
  status: string;
  detail: string | null;
  threadId: string | null;
  result: unknown;
  said: unknown;
}>;

/** The steps of one run, including the native thread an agent step launched. */
export async function t3RunSteps(
  run: T3WorkflowCommand,
  externalRunId: string,
): Promise<T3RunStep[]> {
  const outcome = await run(["workflow", "show", externalRunId, "--json"]);
  if (outcome.exitCode !== 0 || outcome.stdout.length > 8 * 1024 * 1024)
    throw new SchedulerError("unavailable", "T3 workflow show failed");
  let parsed: unknown;
  try {
    parsed = JSON.parse(outcome.stdout);
  } catch {
    throw new SchedulerError("protocol", "T3 returned invalid JSON");
  }
  const { reply, id } = runRecord(parsed);
  if (id !== externalRunId || !Array.isArray(reply.steps))
    throw new SchedulerError("protocol", "T3 returned another run");
  return reply.steps.map((value) => {
    const step = record(value);
    return {
      name: text(step.name, "step name"),
      kind: text(step.kind, "step kind"),
      status: text(step.status, "step status"),
      detail: typeof step.detail === "string" ? step.detail : null,
      threadId:
        typeof step.threadId === "string" && step.threadId
          ? step.threadId
          : null,
      result: step.result ?? null,
      said: step.said ?? null,
    };
  });
}

export function t3WorkflowScheduler(
  run: T3WorkflowCommand,
  _clock: () => Date,
): SchedulerAdapter {
  async function call(argv: readonly string[]): Promise<unknown> {
    let result: Awaited<ReturnType<T3WorkflowCommand>>;
    try {
      result = await run(argv);
    } catch {
      throw new SchedulerError("transport", "T3 workflow transport failed");
    }
    if (result.exitCode !== 0)
      throw new SchedulerError("unavailable", "T3 workflow command failed");
    if (result.stdout.length > 8 * 1024 * 1024)
      throw new SchedulerError("protocol", "T3 workflow response too large");
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new SchedulerError("protocol", "T3 returned invalid JSON");
    }
  }
  const ref = (id: string): WorkflowRef => ({
    scheduler: t3WorkflowIdentity,
    externalRunId: id,
  });

  async function locate(lookup: RunLookup): Promise<WorkflowRef | null> {
    validWorkflow(lookup.workflow);
    const found = new Set<string>();
    let ambiguous = false;
    // T3 list omits top-level skipped runs unless explicitly requested.
    for (const filter of [[], ["--status", "skipped"]]) {
      let before: string | undefined;
      const seen = new Set<string>();
      for (let page = 0; page < 20; page++) {
        const rows = await call([
          "workflow",
          "list",
          "--limit",
          "500",
          ...filter,
          ...(before ? ["--before", before] : []),
          "--json",
        ]);
        if (!Array.isArray(rows) || rows.length > 500)
          throw new SchedulerError("protocol", "Invalid T3 run list");
        for (const value of rows) {
          const row = record(value),
            id = text(row.runId, "run ID"),
            workflow = text(row.workflow, "workflow name"),
            title = text(row.title, "run title");
          if (seen.has(id))
            throw new SchedulerError(
              "uncertain",
              "T3 run listing changed during pagination",
            );
          seen.add(id);
          if (workflow !== lookup.workflow) continue;
          if (title === defaultTitle(lookup)) found.add(id);
          else if (
            !title.startsWith(workflow + " flock-") ||
            !/^[a-f0-9]{64}$/.test(title.slice((workflow + " flock-").length))
          )
            ambiguous = true;
        }
        if (rows.length < 500) break;
        before = text(record(rows.at(-1)).runId, "page cursor");
        if (page === 19)
          throw new SchedulerError(
            "uncertain",
            "T3 run listing exceeded reconciliation bound",
          );
      }
    }
    if (found.size > 1)
      throw new SchedulerError(
        "conflict",
        "Multiple T3 runs match the scoped key",
      );
    if (found.size === 1) return ref([...found][0]!);
    if (ambiguous)
      throw new SchedulerError(
        "uncertain",
        "Unable to prove absence among custom or legacy workflow titles",
      );
    return null;
  }

  return {
    identity: () => t3WorkflowIdentity,
    async dispatch(intent) {
      validWorkflow(intent.workflow);
      const { row, id } = runRecord(
        await call([
          "workflow",
          "start",
          intent.workflow,
          "--key",
          t3WorkflowKey(intent),
          "--input",
          JSON.stringify(intent.input),
          "--json",
        ]),
      );
      if (
        row.workflow !== intent.workflow ||
        row.title !== defaultTitle(intent)
      )
        throw new SchedulerError(
          "uncertain",
          "T3 did not echo the exact scoped workflow title",
        );
      return ref(id);
    },
    locate,
    async describe(reference): Promise<RunCheckpoint> {
      owns(reference);
      const { row, reply, id } = runRecord(
        await call(["workflow", "show", reference.externalRunId, "--json"]),
      );
      if (id !== reference.externalRunId)
        throw new SchedulerError("protocol", "T3 returned another run");
      const status = text(row.status, "run status");
      const stage = stageByState[status];
      if (!stage)
        throw new SchedulerError(
          "unavailable",
          "Unrecognized T3 workflow status",
        );
      const time = text(row.updatedAt, "run update time"),
        millis = Date.parse(time);
      if (
        !Number.isSafeInteger(millis) ||
        millis <= 0 ||
        new Date(millis).toISOString() !== time
      )
        throw new SchedulerError("protocol", "Invalid T3 update timestamp");
      if (!Array.isArray(reply.steps))
        throw new SchedulerError("protocol", "T3 omitted workflow steps");
      const steps = reply.steps.map(record);
      const active =
        steps.findLast((v) => v.status === "running") ?? steps.at(-1);
      // T3 exposes timestamps, not a sequence. Use its persisted update time,
      // never a local polling counter; terminal transitions in the same ms
      // rank above nonterminal observations. Same-ms nonterminal changes
      // cannot be resolved without a true scheduler revision.
      const sequence =
        millis * 2 +
        Number(["completed", "failed", "cancelled"].includes(stage));
      return {
        stage,
        step: active ? text(active.name, "step name") : null,
        sequence,
        observedAt: time,
      };
    },
    async cancel(reference, reason) {
      owns(reference);
      const { row, id } = runRecord(
        await call([
          "workflow",
          "cancel",
          reference.externalRunId,
          "--reason",
          reason,
          "--json",
        ]),
      );
      if (id !== reference.externalRunId || row.status !== "cancelled")
        throw new SchedulerError(
          "uncertain",
          "T3 did not confirm cancellation",
        );
    },
  };
}
