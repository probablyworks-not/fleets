import { createHash } from "node:crypto";

/**
 * The one T3 workflow Flock dispatches. It is installed into the Flock-owned T3
 * data directory and its digest is part of every launch consent, so an edited
 * copy is refused. T3 Workflows stays the only scheduler: this launches a single
 * supervised agent turn and reports how it ended.
 *
 * T3 0.1.18 retries a *failed* agent turn once by itself (not a stopped,
 * unstarted or usage-limited one). One run can therefore be two provider turns.
 */
export const flockTaskWorkflowName = "flock-task";

export const flockTaskWorkflowSource = `// Installed by Flock. Do not edit: Flock refuses to dispatch a changed copy.
const { workflow, agent, stop } = T3;

export default workflow(
  "flock-task",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      brief: Schema.String,
      instanceId: Schema.String,
      model: Schema.String,
      effortOption: Schema.String,
      effort: Schema.String,
      timeoutMinutes: Schema.Number,
    }),
  },
  Effect.fn(function* (input) {
    const outcome = yield* agent.try("work", {
      brief: input.brief,
      project: input.project,
      model: {
        instanceId: input.instanceId,
        model: input.model,
        options: [{ id: input.effortOption, value: input.effort }],
      },
      runtimeMode: "approval-required",
      timeout: input.timeoutMinutes + " minutes",
    });
    if (outcome.outcome !== "done") return yield* stop(outcome.reason);
    return { threadId: outcome.thread.threadId };
  }),
);
`;

export const flockTaskWorkflowDigest = createHash("sha256")
  .update(flockTaskWorkflowSource)
  .digest("hex");
