import {
  AttemptError,
  terminalAssignmentStates,
  terminalAttemptStates,
  type Assignment,
  type AssignmentState,
  type Attempt,
  type AttemptScheduler,
  type AttemptStore,
  type LeaseAuthority,
  type ProcessProbe,
} from "./contract.ts";
import { SchedulerError } from "../scheduler/contract.ts";

const label = /^[\x20-\x7e]{1,200}$/;

function isTerminalAssignment(state: AssignmentState): boolean {
  return terminalAssignmentStates.includes(state);
}

export type AssignInput = Readonly<{
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  owner: string;
  role: string;
  workflow: string;
  leaseId: string;
  fencingToken: number;
  processIdentity: string;
  maxAttempts: number;
}>;

export function attemptService(
  store: AttemptStore,
  scheduler: AttemptScheduler,
  leases: LeaseAuthority,
  processAlive: ProcessProbe,
  clock: () => Date,
  createId: () => string,
) {
  function assignment(projectId: string, assignmentId: string): Assignment {
    const found = store.getAssignment(projectId, assignmentId);
    if (!found) throw new AttemptError("not_found", "No such assignment");
    return found;
  }

  /** The lease must still authorize this exact holder, every time. */
  function requireLease(current: Assignment): void {
    if (
      !leases.authorizes(
        current.projectId,
        current.leaseId,
        current.fencingToken,
        current.processIdentity,
      )
    ) {
      throw new AttemptError(
        "lease_lost",
        `Assignment ${current.assignmentId} no longer holds its lease`,
      );
    }
  }

  function requireOpen(current: Assignment): void {
    if (isTerminalAssignment(current.state)) {
      throw new AttemptError(
        "terminal",
        `Assignment ${current.assignmentId} is ${current.state} and cannot run again`,
      );
    }
  }

  /** Deterministic, so a repeat start maps to the same scheduler run key. */
  function runKeyFor(current: Assignment, attemptNo: number): string {
    return `${current.assignmentId}/attempt-${attemptNo}`;
  }

  return {
    assign(input: AssignInput): Assignment {
      for (const [field, value] of [
        ["projectId", input.projectId],
        ["seshId", input.seshId],
        ["taskId", input.taskId],
        ["owner", input.owner],
        ["role", input.role],
        ["workflow", input.workflow],
        ["leaseId", input.leaseId],
        ["processIdentity", input.processIdentity],
      ] as const) {
        if (typeof value !== "string" || !label.test(value)) {
          throw new AttemptError("invalid_input", `Assignment needs ${field}`);
        }
      }
      if (
        !Number.isSafeInteger(input.maxAttempts) ||
        input.maxAttempts < 1 ||
        input.maxAttempts > 10
      ) {
        throw new AttemptError(
          "invalid_input",
          "Expected an attempt cap between 1 and 10",
        );
      }
      if (
        !Number.isSafeInteger(input.planRevision) ||
        input.planRevision < 1 ||
        !Number.isSafeInteger(input.fencingToken) ||
        input.fencingToken < 1
      ) {
        throw new AttemptError(
          "invalid_input",
          "Assignment needs a plan revision and fencing token",
        );
      }
      const now = clock().toISOString();
      return store.transaction(() => {
        const existing = store.findAssignmentByTask(
          input.projectId,
          input.seshId,
          input.planRevision,
          input.taskId,
        );
        // One owner per task, as long as that assignment is still open.
        if (existing && !isTerminalAssignment(existing.state)) {
          throw new AttemptError(
            "conflict",
            `Task ${input.taskId} is already assigned to ${existing.owner}`,
          );
        }
        const record: Assignment = {
          projectId: input.projectId,
          assignmentId: createId(),
          seshId: input.seshId,
          planRevision: input.planRevision,
          taskId: input.taskId,
          owner: input.owner,
          role: input.role,
          workflow: input.workflow,
          leaseId: input.leaseId,
          fencingToken: input.fencingToken,
          processIdentity: input.processIdentity,
          maxAttempts: input.maxAttempts,
          cancelRequested: false,
          state: "open",
          stateReason: null,
          createdAt: now,
          updatedAt: now,
        };
        store.insertAssignment(record);
        return record;
      });
    },

    /**
     * Start the next attempt. The cap is enforced before anything is
     * dispatched, a terminal assignment can never relaunch, and the lease must
     * still authorize this holder. Dispatch goes through the scheduler with a
     * deterministic run key, so a repeated start maps to the same run instead
     * of producing a duplicate.
     */
    async start(
      projectId: string,
      assignmentId: string,
      input: Readonly<Record<string, unknown>>,
    ): Promise<Attempt> {
      const current = assignment(projectId, assignmentId);
      requireOpen(current);
      requireLease(current);
      if (current.cancelRequested) {
        throw new AttemptError(
          "uncertain",
          `Cancellation of assignment ${assignmentId} is still being reconciled`,
        );
      }

      const history = store.attempts(projectId, assignmentId);
      const live = history.find(
        (item) => !terminalAttemptStates.includes(item.state),
      );
      if (live) {
        // An attempt already in flight is never duplicated; the caller may
        // observe it or settle it first.
        if (live.state === "uncertain") {
          throw new AttemptError(
            "uncertain",
            `Attempt ${live.attemptNo} is unresolved; reconcile before retrying`,
          );
        }
        return live;
      }
      if (history.length >= current.maxAttempts) {
        throw new AttemptError(
          "retry_exhausted",
          `Assignment ${assignmentId} reached its cap of ${current.maxAttempts} attempts`,
        );
      }

      const attemptNo = history.length + 1;
      const now = clock().toISOString();
      const runKey = runKeyFor(current, attemptNo);
      const attempt: Attempt = {
        projectId,
        assignmentId,
        attemptNo,
        runId: null,
        runKey,
        state: "starting",
        stateReason: null,
        startedAt: now,
        endedAt: null,
      };
      store.transaction(() => store.insertAttempt(attempt));

      let outcome;
      try {
        outcome = await scheduler.start({
          projectId,
          seshId: current.seshId,
          planRevision: current.planRevision,
          taskId: current.taskId,
          runKey,
          workflow: current.workflow,
          input,
        });
      } catch (error) {
        const uncertain =
          error instanceof SchedulerError && error.code === "uncertain";
        store.transaction(() => {
          const latestAssignment = assignment(projectId, assignmentId);
          store.setAttemptState(
            projectId,
            assignmentId,
            attemptNo,
            uncertain
              ? "uncertain"
              : latestAssignment.cancelRequested
                ? "cancelled"
                : "failed",
            uncertain
              ? (error as Error).message.slice(0, 500)
              : latestAssignment.cancelRequested
                ? "cancel requested before dispatch completed"
                : (error as Error).message.slice(0, 500),
            uncertain ? null : clock().toISOString(),
          );
          if (latestAssignment.cancelRequested && !uncertain) {
            store.setAssignmentState(
              projectId,
              assignmentId,
              "cancelled",
              "cancel requested before dispatch completed",
              clock().toISOString(),
            );
          }
        });
        throw uncertain
          ? new AttemptError(
              "uncertain",
              `Attempt ${attemptNo} outcome is unknown: ${(error as Error).message}`,
            )
          : error;
      }

      const cancelAfterStart = store.transaction(() => {
        const latestAssignment = assignment(projectId, assignmentId);
        store.bindAttemptRun(
          projectId,
          assignmentId,
          attemptNo,
          outcome.record.runId,
        );
        if (latestAssignment.cancelRequested) return true;
        store.setAttemptState(
          projectId,
          assignmentId,
          attemptNo,
          "running",
          null,
          null,
        );
        return false;
      });
      if (cancelAfterStart) {
        try {
          await scheduler.cancel(
            projectId,
            outcome.record.runId,
            "assignment cancellation requested while dispatch was in flight",
          );
        } catch (error) {
          store.setAttemptState(
            projectId,
            assignmentId,
            attemptNo,
            "uncertain",
            (error as Error).message.slice(0, 500),
            null,
          );
          throw new AttemptError(
            "uncertain",
            `Cancellation of attempt ${attemptNo} is unresolved: ${(error as Error).message}`,
          );
        }
        const cancelledAt = clock().toISOString();
        store.transaction(() => {
          store.setAttemptState(
            projectId,
            assignmentId,
            attemptNo,
            "cancelled",
            "cancel requested while dispatch was in flight",
            cancelledAt,
          );
          store.setAssignmentState(
            projectId,
            assignmentId,
            "cancelled",
            "cancel requested while dispatch was in flight",
            cancelledAt,
          );
        });
      }
      const started = store.getAttempt(projectId, assignmentId, attemptNo);
      if (!started) throw new AttemptError("not_found", "Attempt vanished");
      return started;
    },

    /** Record how an attempt ended. Terminal attempts are never rewritten. */
    settle(
      projectId: string,
      assignmentId: string,
      attemptNo: number,
      state: "succeeded" | "failed" | "cancelled",
      reason: string | null,
    ): Attempt {
      return store.transaction(() => {
        const attempt = store.getAttempt(projectId, assignmentId, attemptNo);
        if (!attempt) throw new AttemptError("not_found", "No such attempt");
        if (terminalAttemptStates.includes(attempt.state)) {
          throw new AttemptError(
            "terminal",
            `Attempt ${attemptNo} already ended as ${attempt.state}`,
          );
        }
        const now = clock().toISOString();
        store.setAttemptState(
          projectId,
          assignmentId,
          attemptNo,
          state,
          reason,
          now,
        );
        if (state === "succeeded") {
          store.setAssignmentState(
            projectId,
            assignmentId,
            "completed",
            reason,
            now,
          );
        } else if (state === "failed") {
          // Exhausting the cap closes the assignment; a human decides next.
          const history = store.attempts(projectId, assignmentId);
          const current = assignment(projectId, assignmentId);
          if (history.length >= current.maxAttempts) {
            store.setAssignmentState(
              projectId,
              assignmentId,
              "failed",
              `attempt cap of ${current.maxAttempts} reached`,
              now,
            );
          }
        }
        const settled = store.getAttempt(projectId, assignmentId, attemptNo);
        if (!settled) throw new AttemptError("not_found", "Attempt vanished");
        return settled;
      });
    },

    /**
     * Cancel the assignment and any live run. The assignment becomes terminal,
     * so nothing can relaunch it afterwards.
     */
    async cancel(
      projectId: string,
      assignmentId: string,
      reason: string,
    ): Promise<Assignment> {
      const claim = store.transaction(() => {
        const current = assignment(projectId, assignmentId);
        if (isTerminalAssignment(current.state)) {
          return { kind: "done", current } as const;
        }
        if (current.cancelRequested) {
          throw new AttemptError(
            "uncertain",
            `Cancellation of assignment ${assignmentId} is already pending`,
          );
        }
        const live = store
          .attempts(projectId, assignmentId)
          .find((item) => !terminalAttemptStates.includes(item.state));
        const now = clock().toISOString();
        if (!live) {
          store.requestCancellation(projectId, assignmentId, now);
          store.setAssignmentState(
            projectId,
            assignmentId,
            "cancelled",
            reason,
            now,
          );
          return {
            kind: "done",
            current: assignment(projectId, assignmentId),
          } as const;
        }
        store.requestCancellation(projectId, assignmentId, now);
        if (!live.runId) return { kind: "waiting" } as const;
        return { kind: "run", live } as const;
      });
      if (claim.kind === "done") return claim.current;
      if (claim.kind === "waiting") {
        throw new AttemptError(
          "uncertain",
          `Cancellation of assignment ${assignmentId} is recorded and waiting for its in-flight start to resolve`,
        );
      }

      try {
        await scheduler.cancel(projectId, claim.live.runId as string, reason);
      } catch (error) {
        throw new AttemptError(
          "uncertain",
          `Cancellation of attempt ${claim.live.attemptNo} is unresolved: ${(error as Error).message}`,
        );
      }
      const now = clock().toISOString();
      store.transaction(() => {
        store.setAttemptState(
          projectId,
          assignmentId,
          claim.live.attemptNo,
          "cancelled",
          reason,
          now,
        );
        store.setAssignmentState(
          projectId,
          assignmentId,
          "cancelled",
          reason,
          now,
        );
      });
      return assignment(projectId, assignmentId);
    },

    /**
     * Decide whether an assignment whose lease no longer authorizes it may be
     * released. A process that is still running keeps its work: only a
     * certainly-gone process allows the assignment to be abandoned, and an
     * unknown probe leaves it alone.
     */
    reconcileSurvivor(
      projectId: string,
      assignmentId: string,
    ): Readonly<{ assignment: Assignment; reclaimed: boolean }> {
      const current = assignment(projectId, assignmentId);
      if (isTerminalAssignment(current.state)) {
        return { assignment: current, reclaimed: false };
      }
      if (
        leases.authorizes(
          projectId,
          current.leaseId,
          current.fencingToken,
          current.processIdentity,
        )
      ) {
        return { assignment: current, reclaimed: false };
      }
      const alive = processAlive(current.processIdentity);
      if (alive !== false) {
        // Alive, or unknown. Neither is evidence that the work has stopped.
        throw new AttemptError(
          "uncertain",
          alive === null
            ? `Process ${current.processIdentity} state is unknown; the assignment is not reclaimed`
            : `Process ${current.processIdentity} is still running; the assignment is not reclaimed`,
        );
      }
      const now = clock().toISOString();
      const live = store
        .attempts(projectId, assignmentId)
        .find((item) => !terminalAttemptStates.includes(item.state));
      // One transaction, for the same reason as cancel().
      store.transaction(() => {
        if (live) {
          store.setAttemptState(
            projectId,
            assignmentId,
            live.attemptNo,
            "cancelled",
            "owner process is gone",
            now,
          );
        }
        store.setAssignmentState(
          projectId,
          assignmentId,
          "abandoned",
          "owner process is gone",
          now,
        );
      });
      return {
        assignment: assignment(projectId, assignmentId),
        reclaimed: true,
      };
    },

    read(projectId: string, assignmentId: string): Assignment {
      return assignment(projectId, assignmentId);
    },

    history(projectId: string, assignmentId: string): Attempt[] {
      return store.attempts(projectId, assignmentId);
    },
  };
}
