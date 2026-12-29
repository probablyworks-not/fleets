import { terminalStages } from "../scheduler/contract.ts";
import {
  terminalAssignmentStates,
  terminalAttemptStates,
} from "../attempts/contract.ts";
import {
  RecoveryError,
  type AttemptRecovery,
  type Finding,
  type RecoveryReport,
  type RecoveryStore,
  type Resolution,
  type SchedulerRecovery,
  type SignalRecovery,
} from "./contract.ts";

const label = /^[\x20-\x7e]{1,200}$/;

function reason(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 300) : "unknown error";
}

/** Narrow a thrown error to the uncertainty the boundaries agree on. */
function isUncertain(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "uncertain"
  );
}

export function recoveryService(
  store: RecoveryStore,
  boundaries: Readonly<{
    scheduler: SchedulerRecovery;
    attempts: AttemptRecovery;
    signals: SignalRecovery;
  }>,
  clock: () => Date,
) {
  function requireProject(projectId: string): void {
    if (typeof projectId !== "string" || !label.test(projectId)) {
      throw new RecoveryError("invalid_input", "A project id is required");
    }
  }

  /**
   * Look at what a crash left behind. This writes nothing: a scan may be run
   * safely before anything else, and it is the same read the report uses.
   */
  function scan(projectId: string): Finding[] {
    requireProject(projectId);
    const nowIso = clock().toISOString();
    const findings: Finding[] = [];

    for (const run of store.unsettledRuns(projectId)) {
      if (run.cancelUncertain) {
        findings.push({
          kind: "run_cancel_unresolved",
          subject: run.runId,
          detail: `Run ${run.runKey} has an unresolved cancel; whether it stopped is unknown`,
          blocking: true,
        });
      }
      if (
        run.dispatchState !== "confirmed" &&
        !terminalStages.includes(run.checkpoint.stage)
      ) {
        findings.push({
          kind: "run_dispatch_unconfirmed",
          subject: run.runId,
          detail:
            run.dispatchState === "uncertain"
              ? `Run ${run.runKey} was dispatched with an unknown outcome`
              : `Run ${run.runKey} recorded an intent that was never confirmed`,
          // Both hold the project, for different reasons. An uncertain
          // dispatch may or may not exist at the scheduler. A plain recorded
          // intent is not uncertain, but it is stalled: start() refuses any
          // claim it did not create, so only re-offering the recorded intent
          // through reconcile can launch it.
          blocking: true,
        });
      }
    }

    for (const action of store.unsettledActions(projectId)) {
      findings.push({
        kind: "action_without_receipt",
        subject: action.actionId,
        detail: `${action.operation} was intended as ${action.state} with no receipt: ${action.summary}`,
        blocking: true,
      });
    }

    for (const { assignment, attempt } of store.liveAttempts(projectId)) {
      if (terminalAttemptStates.includes(attempt.state)) continue;
      if (terminalAssignmentStates.includes(assignment.state)) {
        // The assignment already ended, so this attempt cannot be live. A
        // crash between the two writes that end them leaves exactly this.
        findings.push({
          kind: "attempt_orphaned",
          subject: `${assignment.assignmentId}/${attempt.attemptNo}`,
          detail: `Attempt ${attempt.attemptNo} is ${attempt.state} under assignment ${assignment.assignmentId}, which already ended as ${assignment.state}`,
          blocking: true,
        });
        continue;
      }
      findings.push({
        kind: "attempt_in_flight",
        subject: assignment.assignmentId,
        detail: `Attempt ${attempt.attemptNo} of ${assignment.taskId} is ${attempt.state} under process ${assignment.processIdentity}`,
        blocking: true,
      });
    }

    for (const request of store.overdueApprovals(projectId, nowIso)) {
      findings.push({
        kind: "approval_overdue",
        subject: request.requestId,
        detail: `Approval for ${request.operation} passed its deadline at ${request.expiresAt}`,
        // A missed deadline is a refusal, not an ambiguity: settling it is safe
        // and it does not hold the project back.
        blocking: false,
      });
    }

    for (const lease of store.expiredLeases(projectId, nowIso)) {
      findings.push({
        kind: "lease_expired",
        subject: lease.leaseId,
        detail: `Lease on ${lease.worktreePath} for ${lease.taskId} expired at ${lease.expiresAt} and is not released`,
        blocking: true,
      });
    }

    return findings;
  }

  return {
    scan,

    /**
     * Resolve what observation can resolve, and leave the rest explicitly
     * uncertain. Nothing here performs an external effect, retries a mutation
     * or completes a record: a finding becomes `settled` only when the owning
     * boundary established the truth of it.
     */
    async recover(projectId: string): Promise<RecoveryReport> {
      requireProject(projectId);
      const findings = scan(projectId);
      const resolutions: Resolution[] = [];
      let sweptApprovals = false;

      for (const finding of findings) {
        if (finding.kind === "run_dispatch_unconfirmed") {
          const run = store
            .unsettledRuns(projectId)
            .find((item) => item.runId === finding.subject);
          if (!run) {
            resolutions.push({
              finding,
              disposition: "settled",
              detail: "the run settled before recovery reached it",
            });
            continue;
          }
          let failure: string | null = null;
          try {
            // Ask the scheduler. Present means adopt; certain absence returns
            // the run to a plain intent that the normal path may dispatch;
            // anything unknown stays uncertain. Recovery never supplies an
            // intent, so it can never cause a redispatch itself.
            await boundaries.scheduler.reconcile(projectId, run.runKey);
          } catch (error) {
            failure = reason(error);
          }
          // Judge by what is durably true afterwards, not by what was returned
          // or thrown: the record is the evidence.
          const after = store
            .unsettledRuns(projectId)
            .find((item) => item.runId === run.runId);
          if (!after || after.dispatchState === "confirmed") {
            resolutions.push({
              finding,
              disposition: "settled",
              detail: failure
                ? `the dispatch is confirmed despite ${failure}`
                : "the scheduler holds this run",
            });
          } else if (after.dispatchState === "intended") {
            resolutions.push({
              finding,
              disposition: "needs_decision",
              detail:
                "the scheduler certainly never received this run; re-offer the recorded intent through reconcile to launch it, because start() will not dispatch an existing claim",
            });
          } else {
            resolutions.push({
              finding,
              disposition: "uncertain",
              detail:
                failure ??
                `dispatch is ${after.dispatchState}, stage ${after.checkpoint.stage}`,
            });
          }
          continue;
        }

        if (finding.kind === "run_cancel_unresolved") {
          try {
            const settled = await boundaries.scheduler.reconcileCancel(
              projectId,
              finding.subject,
            );
            resolutions.push({
              finding,
              disposition: settled.cancelUncertain ? "uncertain" : "settled",
              detail: `stage ${settled.checkpoint.stage}`,
            });
          } catch (error) {
            resolutions.push({
              finding,
              disposition: isUncertain(error) ? "uncertain" : "needs_decision",
              detail: reason(error),
            });
          }
          continue;
        }

        if (finding.kind === "attempt_orphaned") {
          // The truth is already recorded on the assignment; settling the
          // attempt to match invents nothing, and the attempt boundary owns
          // the write.
          const [assignmentId, attemptNo] = finding.subject.split("/");
          try {
            boundaries.attempts.settle(
              projectId,
              assignmentId ?? "",
              Number(attemptNo),
              "cancelled",
              "the assignment had already ended",
            );
            resolutions.push({
              finding,
              disposition: "settled",
              detail: "the attempt was closed to match its ended assignment",
            });
          } catch (error) {
            resolutions.push({
              finding,
              disposition: "needs_decision",
              detail: reason(error),
            });
          }
          continue;
        }

        if (finding.kind === "attempt_in_flight") {
          try {
            const outcome = boundaries.attempts.reconcileSurvivor(
              projectId,
              finding.subject,
            );
            resolutions.push({
              finding,
              disposition: outcome.reclaimed ? "settled" : "unchanged",
              detail: outcome.reclaimed
                ? "the owning process is gone and the assignment was abandoned"
                : `the assignment still holds its lease and is ${outcome.assignment.state}`,
            });
          } catch (error) {
            // Alive, or unknown. Neither is evidence the work has stopped, so
            // the attempt is left exactly as it is.
            resolutions.push({
              finding,
              disposition: isUncertain(error) ? "uncertain" : "needs_decision",
              detail: reason(error),
            });
          }
          continue;
        }

        if (finding.kind === "approval_overdue") {
          if (!sweptApprovals) {
            // One sweep settles every overdue request in the project.
            boundaries.signals.expire(projectId);
            sweptApprovals = true;
          }
          resolutions.push({
            finding,
            disposition: "settled",
            detail: "the request was timed out, which is a refusal",
          });
          continue;
        }

        if (finding.kind === "action_without_receipt") {
          // Deliberately not retried. Whether the effect happened is unknown,
          // the recorded action and its effect live with the caller, and
          // re-performing an external mutation on a guess is the one thing
          // recovery must never do.
          resolutions.push({
            finding,
            disposition: "needs_decision",
            detail:
              "the external effect may or may not have happened; a person must reconcile it through the action journal",
          });
          continue;
        }

        // An expired lease may still hold uncommitted work, and releasing it
        // would be a destructive act on a user's files.
        resolutions.push({
          finding,
          disposition: "needs_decision",
          detail:
            "the lease is expired but its worktree may hold uncommitted work; releasing it is a person's decision",
        });
      }

      // Re-read rather than assume: the report states what is true after the
      // reconciliations ran, not what was expected of them.
      const remaining = scan(projectId);
      const settledKinds = new Set(
        resolutions
          .filter((item) => item.disposition === "settled")
          .map((item) => `${item.finding.kind}:${item.finding.subject}`),
      );
      const outstanding = remaining.filter(
        (finding) =>
          finding.blocking &&
          !settledKinds.has(`${finding.kind}:${finding.subject}`),
      );
      return {
        projectId,
        observedAt: clock().toISOString(),
        resolutions,
        outstanding,
        ready: outstanding.length === 0,
      };
    },

    /**
     * Whether work may start. A project with outstanding uncertainty is not
     * ready, and this never settles anything on its own.
     */
    readiness(
      projectId: string,
    ): Readonly<{ ready: boolean; blocking: readonly Finding[] }> {
      const blocking = scan(projectId).filter((finding) => finding.blocking);
      return { ready: blocking.length === 0, blocking };
    },
  };
}
