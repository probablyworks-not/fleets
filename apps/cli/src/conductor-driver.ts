/**
 * CON-16 — the run loop moves out of the window.
 *
 * Until this module the loop that advanced a team run was a React
 * `setInterval` in the Conductor dock, keyed off a `driven` Set in renderer
 * module scope. Close the dock and the UI said "Not moving on." Reopen the app
 * and every run silently stopped, which the renderer's own comment admitted.
 * The person was the scheduler.
 *
 * The loop belongs in the long-lived host process, beside the heartbeat that
 * is already there. It is pure code: it reads which grants are live, advances
 * each one step, and records what happened. No model is consulted — that is
 * the whole point of CON-16's transition table, and
 * `tests/conductor-driver.test.ts` asserts it by giving the driver a provider
 * that throws if it is ever asked to run a turn.
 *
 * Four properties are deliberate.
 *
 *  - **Driven by records, not by a set in memory.** What is live is a query
 *    (`liveGrants`), so a restart resumes exactly what was running. There is
 *    no state to lose and nothing to re-approve.
 *  - **One step per pass.** A pass advances each run once and returns. It does
 *    not loop until a run finishes, so one slow project cannot starve the
 *    others and the host's shutdown check is never more than a step away.
 *  - **A failure is recorded and skipped, never fatal.** One project whose
 *    repository has moved must not stop the driver from advancing the rest,
 *    and must not crash the host it runs inside.
 *  - **It advances; it does not approve.** Everything it calls went through
 *    the person's approval when the grant was issued. The driver holds no
 *    authority of its own: an expired or stopped grant simply stops appearing
 *    in the query.
 */

import { sqliteConductorRuns, sqliteProjects, sqliteTeam } from "@flock/store";
import type { DatabaseSync } from "node:sqlite";
import { conductorRunDispatch } from "./conductor-run.ts";
import { teamRun, teamStep, type TeamContext } from "./conductor-team.ts";
import { nativeHost } from "./native-host.ts";
import type { NativeHostFactory } from "./native-host.ts";

/** Runs advanced in one pass. A bound, so a pass is always short. */
export const maxDrivenRuns = 20;
/**
 * Conductor runs stepped in one pass. Separately bounded from the team runs
 * above because a Conductor step may consult the model once — at `staffing`,
 * one turn per ticket — whereas a team step never does.
 */
export const maxDrivenConductorRuns = 8;
/**
 * How often the host drives. Slower than its heartbeat on purpose: a pass
 * reads records and may wait on a provider, and nothing is gained by asking
 * more often than a run can change. This is also what the renderer used.
 */
export const driveEveryMs = 3000;

/** What one pass did, for the host's log and for the tests. */
export type DriveReport = Readonly<{
  /** Live grants the records held at the start of the pass. */
  live: number;
  /** Runs this pass advanced by one step. */
  advanced: number;
  /** Runs that needed no step because they had already finished. */
  settled: number;
  /** Runs whose step threw, with the reason. Recorded, never fatal. */
  failures: readonly Readonly<{
    projectId: string;
    seshId: string;
    reason: string;
  }>[];
  /**
   * Conductor runs this pass could move: unsettled, and not the ones standing
   * at `awaiting_approval`, which are waiting on a person and not on time.
   */
  open: number;
  /** Conductor runs this pass stepped. */
  stepped: number;
  /** Conductor runs whose step threw. Recorded, never fatal. */
  runFailures: readonly Readonly<{
    projectId: string;
    runKey: string;
    reason: string;
  }>[];
}>;

export type DriverContext = Readonly<{
  db: DatabaseSync;
  stateDirectory: string;
  actor: string;
  hostFactory?: NativeHostFactory;
  clock?: () => Date;
}>;

/** A run is worth stepping while its own state says it is still going. */
const moving = (state: string) => state === "ready" || state === "running";

/**
 * Advances every live run by one step.
 *
 * Returns rather than throws. The caller is a heartbeat inside a host process
 * that must outlive any single project's problem, so a pass reports its
 * failures as data and the host decides what to say about them.
 */
export async function driveOnce(context: DriverContext): Promise<DriveReport> {
  const clock = context.clock ?? (() => new Date());
  const hostFactory = context.hostFactory ?? nativeHost;
  const projects = sqliteProjects(context.db);
  const grants = sqliteTeam(context.db).liveGrants(
    clock().toISOString(),
    maxDrivenRuns,
  );
  const failures: { projectId: string; seshId: string; reason: string }[] = [];
  let advanced = 0;
  let settled = 0;
  for (const grant of grants) {
    const project = projects.get(grant.projectId);
    if (!project) {
      // A grant whose project is gone cannot be advanced and must not be
      // retried forever in silence.
      failures.push({
        projectId: grant.projectId,
        seshId: grant.seshId,
        reason: "The project that grant belongs to is no longer registered",
      });
      continue;
    }
    const team: TeamContext = {
      db: context.db,
      stateDirectory: context.stateDirectory,
      actor: context.actor,
      projectId: grant.projectId,
      root: project.canonicalRoot,
      hostFactory,
      clock,
    };
    try {
      // Read before stepping: a run that has already finished is left alone,
      // so a grant that outlives its run does not provoke pointless work.
      const run = await teamRun(team, grant.seshId, grant.grantId);
      if (!moving(run.state)) {
        settled += 1;
        continue;
      }
      await teamStep(team, "team.advance", {
        seshId: grant.seshId,
        grantId: grant.grantId,
      });
      advanced += 1;
    } catch (error) {
      failures.push({
        projectId: grant.projectId,
        seshId: grant.seshId,
        reason: error instanceof Error ? error.message : "unknown error",
      });
    }
  }
  // Conductor runs, after the team runs and in the same pass. A run that is
  // waiting for approval is skipped rather than stepped: `conductor.run.status`
  // would hand back the same summary unchanged, and the driver has nothing to
  // contribute to a decision that is the person's.
  const runFailures: { projectId: string; runKey: string; reason: string }[] =
    [];
  let stepped = 0;
  const open = sqliteConductorRuns(context.db)
    .unsettled(maxDrivenConductorRuns * 4)
    .filter((run) => run.stage !== "awaiting_approval")
    .slice(0, maxDrivenConductorRuns);
  for (const run of open) {
    try {
      await conductorRunDispatch(
        context.db,
        context.stateDirectory,
        context.actor,
        "conductor.run.status",
        { projectId: run.projectId, runKey: run.runKey },
        hostFactory,
        clock,
      );
      stepped += 1;
    } catch (error) {
      runFailures.push({
        projectId: run.projectId,
        runKey: run.runKey,
        reason: error instanceof Error ? error.message : "unknown error",
      });
    }
  }
  return Object.freeze({
    live: grants.length,
    advanced,
    settled,
    failures: Object.freeze(failures),
    open: open.length,
    stepped,
    runFailures: Object.freeze(runFailures),
  });
}

/**
 * Runs `driveOnce` on an interval until stopped.
 *
 * Passes never overlap: the next one is scheduled after the previous has
 * returned, so a slow step delays the loop instead of racing itself. The
 * team store's own advance lock would refuse a concurrent step anyway; not
 * relying on that is what keeps the driver's behaviour readable from here.
 */
export function startDriver(
  context: DriverContext,
  everyMs: number,
  onPass: (report: DriveReport) => void = () => {},
  /**
   * The pass itself. Injectable so a test can hold one open and stop the loop
   * while it is in flight — the case the `stopped` flag guards and a bare
   * `clearTimeout` does not, and one that cannot be reached reliably by
   * racing real passes against a timer.
   */
  drive: (context: DriverContext) => Promise<DriveReport> = driveOnce,
): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const pass = async () => {
    if (stopped) return;
    try {
      const report = await drive(context);
      // Checked again after awaiting: the loop may have been stopped while
      // this pass was running, and a pass that reschedules after being told to
      // stop is a loop that never ends.
      if (stopped) return;
      onPass(report);
    } catch (error) {
      // driveOnce reports failures as data; reaching here means the records
      // themselves could not be read. The loop must still survive it.
      onPass(
        Object.freeze({
          live: 0,
          advanced: 0,
          settled: 0,
          failures: Object.freeze([
            {
              projectId: "",
              seshId: "",
              reason: error instanceof Error ? error.message : "unknown error",
            },
          ]),
          open: 0,
          stepped: 0,
          runFailures: Object.freeze([]),
        }),
      );
    }
    if (!stopped) timer = setTimeout(() => void pass(), everyMs);
  };
  timer = setTimeout(() => void pass(), everyMs);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
