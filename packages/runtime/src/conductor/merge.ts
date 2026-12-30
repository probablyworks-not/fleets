/**
 * B5-03 — serial integration order over parallel work.
 *
 * B5-22/B5-23 gave parallel work its *start*: `validatePlan` refuses a plan
 * whose unordered tasks overlap on write scope, and `claim` refuses two briefs
 * that cannot be held at once. This is the other end — what happens when two
 * workers who legitimately ran in parallel both finish, and their work has to
 * land somewhere in some order.
 *
 * What it deliberately is not: **this does not perform a merge.** It does not
 * run git, touch a worktree or move a branch. It owns the *order* and the
 * *gate*: which candidate is next, that only one lands at a time, and that
 * nothing is recorded as merged without a check that ran on the tree the merge
 * actually produced. The git work is the integrator's, behind the worktree
 * boundary B2-04 already owns; claiming to merge here would be a second
 * implementation of it, and a less honest one.
 *
 * Four rules, each enforced in code and in the schema:
 *
 *  - **Serial.** One candidate of a Session is mid-merge at a time. A unique
 *    partial index makes a second one unwritable, so "the integrator owns the
 *    serial merge" is a property rather than a convention.
 *  - **Deterministic order.** The next candidate is decided by dependency
 *    order and then by task id — never by who asked first. Two callers reading
 *    the same queue get the same answer, which is what makes the order
 *    reviewable after the fact.
 *  - **Rechecked on the final tree.** Completing a merge requires a receipt
 *    whose candidate digest is the digest of the tree the merge *produced*. A
 *    receipt from the worker's own tree is evidence about a different tree, and
 *    is refused by digest comparison rather than trusted by provenance.
 *  - **Stale proof does not land.** A candidate proven on a base that is no
 *    longer the head is stale: whatever ran on it ran somewhere else. It must
 *    be requeued against the current head before it can be considered.
 *
 * Nothing here consults a model and nothing here dispatches.
 */

import { ConductorError } from "./contract.ts";
import { scopesConflict, type Scope } from "@flock/domain";

export const mergeSchemaVersion = 1;

export type MergeState = "queued" | "merging" | "merged" | "rejected";

/** The one tree a Session's next merge lands on. */
export type IntegrationHead = Readonly<{
  projectId: string;
  seshId: string;
  headDigest: string;
  /** How many merges have landed. Monotonic, and the serial order itself. */
  mergedCount: number;
  updatedAt: string;
}>;

/** One piece of finished work waiting to land. */
export type MergeCandidate = Readonly<{
  projectId: string;
  mergeId: string;
  seshId: string;
  planRevision: number;
  briefId: string;
  taskId: string;
  /** The tree the worker proved its own work on. */
  candidateDigest: string;
  /** The integration head it started from. */
  baseDigest: string;
  scope: readonly Scope[];
  dependsOn: readonly string[];
  state: MergeState;
  /** The position this merge actually took. Null until it lands. */
  mergeOrdinal: number | null;
  /** The tree the merge produced. Null until it lands. */
  integrationDigest: string | null;
  /** The recheck that ran on that produced tree. */
  recheckCandidateDigest: string | null;
  recheckReceiptId: string | null;
  rejectedReason: string | null;
  queuedAt: string;
  settledAt: string | null;
}>;

/**
 * A candidate with the queue's own reading of whether it may be considered.
 * `stale` is not a state in the table because it is not a decision anybody
 * made: it is what comparing a base against the current head says right now.
 */
export type QueuedCandidate = MergeCandidate &
  Readonly<{
    stale: boolean;
    /** Task ids this candidate waits on that have not merged yet. */
    waitingOn: readonly string[];
  }>;

/** What a completing merge must present. */
export type MergeCompletion = Readonly<{
  projectId: string;
  mergeId: string;
  /** The digest of the tree the merge produced. Becomes the new head. */
  integrationDigest: string;
  /**
   * The receipt proving the integration check ran. Its candidate digest must
   * be `integrationDigest`: evidence about any other tree is not evidence
   * about this one.
   */
  recheckReceiptId: string;
  recheckCandidateDigest: string;
  /** Whether that receipt passed. A failing recheck rejects the candidate. */
  recheckPassed: boolean;
}>;

export interface MergeStore {
  transaction<T>(work: () => T): T;
  getHead(projectId: string, seshId: string): IntegrationHead | undefined;
  setHead(head: IntegrationHead): void;
  findByTask(
    projectId: string,
    seshId: string,
    planRevision: number,
    taskId: string,
  ): MergeCandidate | undefined;
  getCandidate(projectId: string, mergeId: string): MergeCandidate | undefined;
  insertCandidate(candidate: MergeCandidate): void;
  /** Every candidate of a Session, oldest first. */
  listCandidates(projectId: string, seshId: string): readonly MergeCandidate[];
  /** Moves `queued` to `merging`. False when it was not queued. */
  beginMerge(projectId: string, mergeId: string): boolean;
  /** Settles a `merging` candidate. False when it was not merging. */
  settleMerge(
    projectId: string,
    mergeId: string,
    state: "merged" | "rejected",
    mergeOrdinal: number | null,
    integrationDigest: string | null,
    recheckReceiptId: string | null,
    recheckCandidateDigest: string | null,
    rejectedReason: string | null,
    settledAt: string,
  ): boolean;
}

const digestPattern = /^[0-9a-f]{64}$/;

function requireDigest(value: unknown, field: string): string {
  if (typeof value !== "string" || !digestPattern.test(value)) {
    throw new ConductorError(
      "invalid_input",
      `Expected ${field} as a lowercase SHA-256 digest`,
      `invalid_${field}`,
    );
  }
  return value;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function conductorMerge(
  store: MergeStore,
  createId: () => string,
  clock: () => Date,
) {
  function requireHead(projectId: string, seshId: string): IntegrationHead {
    const head = store.getHead(projectId, seshId);
    if (!head) {
      throw new ConductorError(
        "not_found",
        "Session has no integration head; open one before queueing work",
        "no_integration_head",
      );
    }
    return head;
  }

  function requireCandidate(
    projectId: string,
    mergeId: string,
  ): MergeCandidate {
    const candidate = store.getCandidate(projectId, mergeId);
    if (!candidate) {
      // A candidate in another project is refused exactly as one that does not
      // exist, so a refusal is never an existence oracle.
      throw new ConductorError(
        "not_found",
        "Merge candidate not found in project",
        "unknown_candidate",
      );
    }
    return candidate;
  }

  /** Decorates a candidate with what the current head says about it. */
  function decorate(
    candidate: MergeCandidate,
    head: IntegrationHead,
    mergedTasks: ReadonlySet<string>,
  ): QueuedCandidate {
    return Object.freeze({
      ...candidate,
      // Proven somewhere that is no longer where it would land.
      stale:
        candidate.state === "queued" &&
        candidate.baseDigest !== head.headDigest,
      waitingOn: Object.freeze(
        candidate.dependsOn.filter((taskId) => !mergedTasks.has(taskId)),
      ),
    });
  }

  return {
    /**
     * Opens a Session's integration head. The digest is the tree parallel work
     * will branch from, and every candidate records which head it started on.
     */
    open(
      projectId: string,
      seshId: string,
      headDigest: string,
    ): IntegrationHead {
      const digest = requireDigest(headDigest, "headDigest");
      return store.transaction(() => {
        const existing = store.getHead(projectId, seshId);
        if (existing) {
          // Reopening with the same digest is the same head, not a reset. A
          // different one would silently rebase every queued candidate.
          if (existing.headDigest === digest) return existing;
          throw new ConductorError(
            "already_decided",
            `Session ${seshId} already has integration head ${existing.headDigest}`,
            "head_already_open",
          );
        }
        const head: IntegrationHead = Object.freeze({
          projectId,
          seshId,
          headDigest: digest,
          mergedCount: 0,
          updatedAt: clock().toISOString(),
        });
        store.setHead(head);
        return head;
      });
    },

    head(projectId: string, seshId: string): IntegrationHead {
      return requireHead(projectId, seshId);
    },

    /**
     * Queue finished work. Records what the worker proved and where it proved
     * it; decides nothing about order and lands nothing.
     */
    queue(
      input: Readonly<{
        projectId: string;
        seshId: string;
        planRevision: number;
        briefId: string;
        taskId: string;
        candidateDigest: string;
        baseDigest: string;
        scope: readonly Scope[];
        dependsOn: readonly string[];
      }>,
    ): MergeCandidate {
      const candidateDigest = requireDigest(
        input.candidateDigest,
        "candidateDigest",
      );
      const baseDigest = requireDigest(input.baseDigest, "baseDigest");
      if (
        !Number.isSafeInteger(input.planRevision) ||
        input.planRevision < 1 ||
        typeof input.taskId !== "string" ||
        input.taskId.trim() === "" ||
        typeof input.briefId !== "string" ||
        input.briefId.trim() === ""
      ) {
        throw new ConductorError(
          "invalid_input",
          "Expected a brief, a task and a plan revision of at least one",
          "invalid_candidate",
        );
      }

      return store.transaction(() => {
        requireHead(input.projectId, input.seshId);
        const previous = store.findByTask(
          input.projectId,
          input.seshId,
          input.planRevision,
          input.taskId,
        );
        if (previous) {
          // Queueing the same finished work twice is one thing to merge, not
          // two. An identical requeue replays; a different candidate for the
          // same task is a conflict rather than a second entry.
          if (
            previous.candidateDigest === candidateDigest &&
            previous.baseDigest === baseDigest
          ) {
            return previous;
          }
          throw new ConductorError(
            "idempotency_conflict",
            `Task ${input.taskId} already has candidate ${previous.candidateDigest} queued`,
            "candidate_conflict",
          );
        }
        const candidate: MergeCandidate = Object.freeze({
          projectId: input.projectId,
          mergeId: createId(),
          seshId: input.seshId,
          planRevision: input.planRevision,
          briefId: input.briefId,
          taskId: input.taskId,
          candidateDigest,
          baseDigest,
          scope: Object.freeze(
            [...input.scope]
              .map((entry) => Object.freeze({ ...entry }))
              .sort((a, b) => compare(a.path, b.path)),
          ),
          dependsOn: Object.freeze([...input.dependsOn].sort(compare)),
          state: "queued",
          mergeOrdinal: null,
          integrationDigest: null,
          recheckCandidateDigest: null,
          recheckReceiptId: null,
          rejectedReason: null,
          queuedAt: clock().toISOString(),
          settledAt: null,
        });
        store.insertCandidate(candidate);
        return candidate;
      });
    },

    /** Every candidate of a Session, with staleness and waiting read live. */
    list(projectId: string, seshId: string): readonly QueuedCandidate[] {
      const head = requireHead(projectId, seshId);
      const candidates = store.listCandidates(projectId, seshId);
      const mergedTasks = new Set(
        candidates
          .filter((entry) => entry.state === "merged")
          .map((entry) => entry.taskId),
      );
      return Object.freeze(
        candidates.map((entry) => decorate(entry, head, mergedTasks)),
      );
    },

    /**
     * The one candidate that may merge next, or null.
     *
     * Order is dependency-first and then task id, so it does not depend on who
     * asked, when they asked, or the order the store happened to return. A
     * stale candidate is skipped rather than returned: it has to be requeued
     * against the current head before anybody can judge it.
     */
    next(projectId: string, seshId: string): QueuedCandidate | null {
      const head = requireHead(projectId, seshId);
      const candidates = store.listCandidates(projectId, seshId);
      // Serial: while one is mid-merge there is no next one.
      if (candidates.some((entry) => entry.state === "merging")) return null;
      const mergedTasks = new Set(
        candidates
          .filter((entry) => entry.state === "merged")
          .map((entry) => entry.taskId),
      );
      const ready = candidates
        .map((entry) => decorate(entry, head, mergedTasks))
        .filter(
          (entry) =>
            entry.state === "queued" &&
            !entry.stale &&
            entry.waitingOn.length === 0,
        )
        .sort((a, b) => compare(a.taskId, b.taskId));
      return ready[0] ?? null;
    },

    /**
     * Take the serial merge slot for one candidate. Only the candidate `next`
     * names may begin, so the queue's order is the order that happens rather
     * than a suggestion a caller may ignore.
     */
    begin(projectId: string, mergeId: string): MergeCandidate {
      return store.transaction(() => {
        const candidate = requireCandidate(projectId, mergeId);
        const head = requireHead(projectId, candidate.seshId);
        if (candidate.state !== "queued") {
          throw new ConductorError(
            "already_decided",
            `Merge candidate ${mergeId} is ${candidate.state}`,
            "not_queued",
          );
        }
        if (candidate.baseDigest !== head.headDigest) {
          throw new ConductorError(
            "stale_revision",
            `Candidate ${mergeId} was proven on ${candidate.baseDigest}, and the head is ${head.headDigest}`,
            "stale_candidate",
          );
        }
        const all = store.listCandidates(projectId, candidate.seshId);
        // The serial slot is checked before order, so a caller that arrives
        // while another candidate is mid-merge is told that rather than being
        // told it is out of order — which would be true but misleading.
        if (all.some((entry) => entry.state === "merging")) {
          throw new ConductorError(
            "already_decided",
            `Another candidate of Session ${candidate.seshId} is already merging`,
            "merge_in_progress",
          );
        }
        const mergedTasks = new Set(
          all
            .filter((entry) => entry.state === "merged")
            .map((entry) => entry.taskId),
        );
        const waiting = candidate.dependsOn.filter(
          (taskId) => !mergedTasks.has(taskId),
        );
        if (waiting.length > 0) {
          throw new ConductorError(
            "stale_revision",
            `Candidate ${mergeId} waits on ${waiting.join(", ")}`,
            "dependency_not_merged",
          );
        }
        // Order is the queue's, not the caller's. Beginning out of order would
        // make the recorded ordinal describe nothing.
        const ready = all
          .filter(
            (entry) =>
              entry.state === "queued" &&
              entry.baseDigest === head.headDigest &&
              entry.dependsOn.every((taskId) => mergedTasks.has(taskId)),
          )
          .sort((a, b) => compare(a.taskId, b.taskId));
        if (ready[0]?.mergeId !== candidate.mergeId) {
          throw new ConductorError(
            "invalid_input",
            `Candidate ${ready[0]?.mergeId ?? "(none)"} merges before ${mergeId}`,
            "out_of_order",
          );
        }
        if (!store.beginMerge(projectId, mergeId)) {
          // The unique partial index refused a second merging row, which is
          // the serial rule holding below the service as well as in it.
          throw new ConductorError(
            "already_decided",
            `Another candidate of Session ${candidate.seshId} is already merging`,
            "merge_in_progress",
          );
        }
        return Object.freeze({ ...candidate, state: "merging" as const });
      });
    },

    /**
     * Land a merge, or reject it. The recheck must have run on the tree the
     * merge produced — that comparison is the whole point of this method, and
     * it is a digest comparison rather than a claim about who ran what.
     */
    complete(completion: MergeCompletion): MergeCandidate {
      const integrationDigest = requireDigest(
        completion.integrationDigest,
        "integrationDigest",
      );
      const recheckCandidateDigest = requireDigest(
        completion.recheckCandidateDigest,
        "recheckCandidateDigest",
      );
      if (
        typeof completion.recheckReceiptId !== "string" ||
        completion.recheckReceiptId.trim() === ""
      ) {
        throw new ConductorError(
          "invalid_input",
          "Expected the receipt id of the integration recheck",
          "invalid_receipt",
        );
      }

      const candidate = requireCandidate(
        completion.projectId,
        completion.mergeId,
      );
      if (candidate.state !== "merging") {
        throw new ConductorError(
          "invalid_state",
          `Merge candidate ${completion.mergeId} is ${candidate.state}, not merging`,
          "not_merging",
        );
      }
      const head = requireHead(completion.projectId, candidate.seshId);
      const at = clock().toISOString();

      /**
       * Records a rejection in its own transaction and then reports it. The
       * rejection must outlive the refusal: committing it inside the
       * transaction this call goes on to abort would roll the record back with
       * the error, leaving a candidate stuck in `merging` and holding the
       * serial slot nobody could then take.
       */
      const rejectAndThrow = (
        reason: string,
        code: "digest_mismatch" | "invalid_state",
        message: string,
        withReceipt: boolean,
      ): never => {
        store.transaction(() =>
          store.settleMerge(
            completion.projectId,
            completion.mergeId,
            "rejected",
            null,
            null,
            withReceipt ? completion.recheckReceiptId : null,
            withReceipt ? recheckCandidateDigest : null,
            reason,
            at,
          ),
        );
        throw new ConductorError(code, message, reason);
      };

      // The rule this method exists for. A receipt taken on the worker's own
      // tree, or on the pre-merge head, describes a tree that is not the one
      // being landed. Provenance does not fix that; only the digest does.
      if (recheckCandidateDigest !== integrationDigest) {
        rejectAndThrow(
          "recheck_not_on_integration_tree",
          "digest_mismatch",
          `Recheck ran on ${recheckCandidateDigest}, and the merge produced ${integrationDigest}`,
          false,
        );
      }
      // A merge that produces the tree it started from changed nothing, and a
      // recheck of an unchanged tree proves nothing about the candidate.
      if (integrationDigest === head.headDigest) {
        rejectAndThrow(
          "merge_produced_no_change",
          "invalid_state",
          `Merge of ${completion.mergeId} produced the head it started from`,
          false,
        );
      }

      return store.transaction(() => {
        if (!completion.recheckPassed) {
          // A failing recheck rejects the candidate and leaves the head where
          // it was. No pass comes from a failed check, whatever else is true.
          if (
            !store.settleMerge(
              completion.projectId,
              completion.mergeId,
              "rejected",
              null,
              null,
              completion.recheckReceiptId,
              recheckCandidateDigest,
              "integration_recheck_failed",
              at,
            )
          ) {
            throw new ConductorError(
              "already_decided",
              `Merge candidate ${completion.mergeId} was settled concurrently`,
              "already_settled",
            );
          }
          return Object.freeze({
            ...candidate,
            state: "rejected" as const,
            recheckReceiptId: completion.recheckReceiptId,
            recheckCandidateDigest,
            rejectedReason: "integration_recheck_failed",
            settledAt: at,
          });
        }

        const ordinal = head.mergedCount + 1;
        if (
          !store.settleMerge(
            completion.projectId,
            completion.mergeId,
            "merged",
            ordinal,
            integrationDigest,
            completion.recheckReceiptId,
            recheckCandidateDigest,
            null,
            at,
          )
        ) {
          throw new ConductorError(
            "already_decided",
            `Merge candidate ${completion.mergeId} was settled concurrently`,
            "already_settled",
          );
        }
        // The head moves only now, and only here. Every still-queued candidate
        // becomes stale against it, which is correct: each was proven on a tree
        // that no longer exists, and has to be requeued before it can land.
        store.setHead({
          projectId: completion.projectId,
          seshId: candidate.seshId,
          headDigest: integrationDigest,
          mergedCount: ordinal,
          updatedAt: at,
        });
        return Object.freeze({
          ...candidate,
          state: "merged" as const,
          mergeOrdinal: ordinal,
          integrationDigest,
          recheckReceiptId: completion.recheckReceiptId,
          recheckCandidateDigest,
          settledAt: at,
        });
      });
    },

    /**
     * Withdraw a candidate that cannot land as it stands — most often a stale
     * one, whose worker must redo its work against the current head. The entry
     * stays as history; a new candidate is queued for the fresh attempt.
     */
    reject(projectId: string, mergeId: string, reason: string): MergeCandidate {
      if (typeof reason !== "string" || reason.trim() === "") {
        throw new ConductorError(
          "invalid_input",
          "Expected a reason for rejecting a candidate",
          "invalid_reason",
        );
      }
      return store.transaction(() => {
        const candidate = requireCandidate(projectId, mergeId);
        if (candidate.state === "merged" || candidate.state === "rejected") {
          throw new ConductorError(
            "already_decided",
            `Merge candidate ${mergeId} is already ${candidate.state}`,
            "already_settled",
          );
        }
        const at = clock().toISOString();
        store.settleMerge(
          projectId,
          mergeId,
          "rejected",
          null,
          null,
          null,
          null,
          reason,
          at,
        );
        return Object.freeze({
          ...candidate,
          state: "rejected" as const,
          rejectedReason: reason,
          settledAt: at,
        });
      });
    },

    get(projectId: string, mergeId: string): MergeCandidate {
      return requireCandidate(projectId, mergeId);
    },

    /**
     * Whether any two candidates still waiting to land overlap on write scope.
     *
     * The serial slot already prevents two from landing at once, so this does
     * not gate anything — it reports. An overlap here means two workers who
     * were allowed to run in parallel will land on each other, which is worth
     * seeing before the second one is rechecked and fails.
     */
    overlaps(
      projectId: string,
      seshId: string,
    ): readonly Readonly<{ left: string; right: string }>[] {
      const pending = store
        .listCandidates(projectId, seshId)
        .filter(
          (entry) => entry.state === "queued" || entry.state === "merging",
        )
        .sort((a, b) => compare(a.taskId, b.taskId));
      const found: Readonly<{ left: string; right: string }>[] = [];
      for (const [index, left] of pending.entries()) {
        for (const right of pending.slice(index + 1)) {
          // Judged by the domain's own rule, so the runtime and the plan agree
          // on what "cannot be held at once" means.
          if (
            left.scope.length > 0 &&
            right.scope.length > 0 &&
            scopesConflict(left.scope, right.scope)
          ) {
            found.push(
              Object.freeze({ left: left.taskId, right: right.taskId }),
            );
          }
        }
      }
      return Object.freeze(found);
    },
  };
}
