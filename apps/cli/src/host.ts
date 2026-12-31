/**
 * `host.status` and `host.shutdown`: what a client needs before it quits or
 * starts the native host. Both are state-wide, not project-scoped.
 */
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import {
  sqliteAdvisoryRuns,
  sqliteConductorLog,
  sqliteNativeRuns,
} from "@flock/store";
import { boolean, CliError, string } from "./inputs.ts";
import { hostLiveness, requestShutdown } from "./host-control.ts";

export const hostCommands = ["host.status", "host.shutdown"] as const;
export type HostCommand = (typeof hostCommands)[number];

/** Runs and advice this store has not seen end. A host stop interrupts them. */
export function unsettledWork(db: DatabaseSync) {
  return {
    runs: sqliteNativeRuns(db)
      .unsettled()
      .map((run) => {
        const launch = run.launch as {
          instanceId: string;
          model: string;
          timeoutMinutes: number;
        };
        return {
          projectId: run.projectId,
          runKey: run.runKey,
          seshId: run.seshId,
          taskId: run.taskId,
          instanceId: launch.instanceId,
          model: launch.model,
          deadlineAt: new Date(
            Date.parse(run.createdAt) + launch.timeoutMinutes * 60_000,
          ).toISOString(),
        };
      }),
    advice: [
      ...sqliteAdvisoryRuns(db).unsettled(),
      // A Conductor answer still on its way is interrupted by a stop too.
      ...sqliteConductorLog(db)
        .unsettled()
        .map((turn) => ({
          projectId: turn.projectId,
          adviceKey: `chat-${turn.turnKey}`,
        })),
    ],
  };
}

export async function hostDispatch(
  db: DatabaseSync,
  stateDirectory: string,
  command: HostCommand,
  input: Record<string, unknown>,
  clock: () => Date = () => new Date(),
  wait: (ms: number) => Promise<unknown> = delay,
): Promise<unknown> {
  const base = join(realpathSync(stateDirectory), "t3");
  const liveness = hostLiveness(base, clock());

  if (command === "host.status") {
    return {
      protocol: 1,
      state: liveness.state,
      instanceId:
        liveness.state === "not_configured" ? null : liveness.instanceId,
      startedAt:
        liveness.state === "ready" || liveness.state === "starting"
          ? liveness.startedAt
          : null,
      heartbeatAt: liveness.state === "not_configured" ? null : liveness.at,
      unsettled: unsettledWork(db),
    };
  }

  const instanceId = string(input.instanceId);
  const interrupt =
    input.interruptActiveRuns === undefined
      ? false
      : boolean(input.interruptActiveRuns);
  if (liveness.state !== "ready" && liveness.state !== "starting")
    return { state: "not_running" };
  if (liveness.instanceId !== instanceId)
    throw new CliError(
      "stale_revision",
      "A different host instance is running; read host.status again",
    );
  const unsettled = unsettledWork(db);
  const open = unsettled.runs.length + unsettled.advice.length;
  if (open && !interrupt)
    throw new CliError(
      "invalid_state",
      `${open} run(s) are unsettled and stopping the host would interrupt them; confirm with interruptActiveRuns`,
    );
  requestShutdown(base, instanceId);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await wait(250);
    const now = hostLiveness(base, clock());
    if (now.state === "not_configured")
      return { state: "stopped", interrupted: unsettled };
  }
  return { state: "requested", interrupted: unsettled };
}
