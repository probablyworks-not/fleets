import {
  SignalError,
  terminalRequestStates,
  type ApprovalRequest,
  type RequestState,
  type Signal,
  type SignalDisposition,
  type SignalKind,
  type SignalStore,
} from "./contract.ts";

const label = /^[\x20-\x7e]{1,200}$/;
const text = /^[\x20-\x7e]{1,500}$/;
const digest = /^[0-9a-f]{64}$/;
const signalKinds: readonly SignalKind[] = ["approve", "decline", "cancel"];

function isTerminal(state: RequestState): boolean {
  return terminalRequestStates.includes(state);
}

export type RequestInput = Readonly<{
  projectId: string;
  requestKey: string;
  seshId: string;
  planRevision: number;
  taskId: string;
  assignmentId?: string | null;
  operation: string;
  targetDigest: string;
  contractVersion: number;
  summary: string;
  requestedBy: string;
  /** Seconds a person has to decide. */
  deadlineSeconds: number;
  /** Seconds an approval authorizes the effect for, once given. */
  validForSeconds: number;
}>;

export type RaiseOutcome = Readonly<{
  request: ApprovalRequest;
  /** False when an identical request was already open. */
  created: boolean;
  /**
   * Signals that arrived before this request existed. They are retained for
   * the record and are deliberately never applied, so the request stays
   * pending and the person is asked about the real question.
   */
  earlySignals: readonly Signal[];
}>;

export type GateState = "paused" | "open" | "refused";

export type GateDecision = Readonly<{
  state: GateState;
  reason: string;
  request: ApprovalRequest;
}>;

export function signalService(
  store: SignalStore,
  clock: () => Date,
  createId: () => string,
) {
  function requestById(projectId: string, requestId: string): ApprovalRequest {
    const found = store.getRequest(projectId, requestId);
    if (!found) throw new SignalError("not_found", "No such approval request");
    return found;
  }

  function requestByKey(
    projectId: string,
    requestKey: string,
  ): ApprovalRequest {
    const found = store.findRequestByKey(projectId, requestKey);
    if (!found) throw new SignalError("not_found", "No such approval request");
    return found;
  }

  function record(
    input: Readonly<{
      projectId: string;
      signalKey: string;
      requestKey: string;
      requestId: string | null;
      kind: SignalKind;
      actor: string;
      contractVersion: number;
      disposition: SignalDisposition;
      note: string | null;
    }>,
  ): Signal {
    const signal: Signal = {
      projectId: input.projectId,
      signalId: createId(),
      signalKey: input.signalKey,
      requestKey: input.requestKey,
      requestId: input.requestId,
      kind: input.kind,
      actor: input.actor,
      contractVersion: input.contractVersion,
      receivedAt: clock().toISOString(),
      disposition: input.disposition,
      note: input.note,
    };
    store.insertSignal(signal);
    return signal;
  }

  /**
   * Read the gate without changing anything. `open` is the only state under
   * which a gated effect may run.
   */
  function gateOf(request: ApprovalRequest, nowIso: string): GateDecision {
    if (request.state === "pending") {
      if (nowIso >= request.expiresAt) {
        return {
          state: "refused",
          reason: "timed_out",
          request,
        };
      }
      return { state: "paused", reason: "awaiting_decision", request };
    }
    if (request.state !== "approved") {
      return { state: "refused", reason: request.state, request };
    }
    if (request.validUntil && nowIso >= request.validUntil) {
      return { state: "refused", reason: "approval_expired", request };
    }
    return { state: "open", reason: "approved", request };
  }

  return {
    /**
     * Raise a request and pause. Idempotent on `requestKey`: a repeat returns
     * the open request rather than asking again. Nothing is ever performed
     * here; the caller must pass the gate afterwards.
     */
    raise(input: RequestInput): RaiseOutcome {
      for (const [field, value] of [
        ["projectId", input.projectId],
        ["requestKey", input.requestKey],
        ["seshId", input.seshId],
        ["taskId", input.taskId],
        ["operation", input.operation],
        ["requestedBy", input.requestedBy],
      ] as const) {
        if (typeof value !== "string" || !label.test(value)) {
          throw new SignalError("invalid_input", `A request needs ${field}`);
        }
      }
      if (typeof input.summary !== "string" || !text.test(input.summary)) {
        throw new SignalError(
          "invalid_input",
          "A request needs a printable summary of what is being asked",
        );
      }
      if (
        typeof input.targetDigest !== "string" ||
        !digest.test(input.targetDigest)
      ) {
        throw new SignalError(
          "invalid_input",
          "A request needs a sha256 target digest",
        );
      }
      if (
        input.assignmentId !== undefined &&
        input.assignmentId !== null &&
        (typeof input.assignmentId !== "string" ||
          !label.test(input.assignmentId))
      ) {
        throw new SignalError("invalid_input", "Invalid assignment reference");
      }
      for (const [field, value] of [
        ["planRevision", input.planRevision],
        ["contractVersion", input.contractVersion],
      ] as const) {
        if (!Number.isSafeInteger(value) || value < 1) {
          throw new SignalError("invalid_input", `A request needs ${field}`);
        }
      }
      for (const [field, value] of [
        ["deadlineSeconds", input.deadlineSeconds],
        ["validForSeconds", input.validForSeconds],
      ] as const) {
        if (!Number.isSafeInteger(value) || value < 1 || value > 604800) {
          throw new SignalError(
            "invalid_input",
            `${field} must be between 1 second and 7 days`,
          );
        }
      }

      const now = clock();
      const nowIso = now.toISOString();
      return store.transaction(() => {
        const existing = store.findRequestByKey(
          input.projectId,
          input.requestKey,
        );
        if (existing) {
          // A repeat of a decided question is a conflict, not a new question:
          // re-asking under the same key would let a decline be retried until
          // someone says yes.
          // The key pins the whole question, scope included. Without the
          // scope an approval given for one task would authorize another.
          if (
            existing.contractVersion !== input.contractVersion ||
            existing.targetDigest !== input.targetDigest ||
            existing.operation !== input.operation ||
            existing.seshId !== input.seshId ||
            existing.planRevision !== input.planRevision ||
            existing.taskId !== input.taskId
          ) {
            throw new SignalError(
              "conflict",
              `Request key ${input.requestKey} is already in use for a different question`,
            );
          }
          return {
            request: existing,
            created: false,
            earlySignals: store
              .signals(input.projectId, input.requestKey)
              .filter((item) => item.disposition === "early"),
          };
        }
        const request: ApprovalRequest = {
          projectId: input.projectId,
          requestId: createId(),
          requestKey: input.requestKey,
          seshId: input.seshId,
          planRevision: input.planRevision,
          taskId: input.taskId,
          assignmentId: input.assignmentId ?? null,
          operation: input.operation,
          targetDigest: input.targetDigest,
          contractVersion: input.contractVersion,
          summary: input.summary,
          requestedBy: input.requestedBy,
          createdAt: nowIso,
          expiresAt: new Date(
            now.getTime() + input.deadlineSeconds * 1000,
          ).toISOString(),
          validForSeconds: input.validForSeconds,
          state: "pending",
          decidedAt: null,
          decidedBy: null,
          decisionReason: null,
          validUntil: null,
        };
        store.insertRequest(request);
        const early = store
          .signals(input.projectId, input.requestKey)
          .filter((item) => item.disposition === "early");
        return { request, created: true, earlySignals: early };
      });
    },

    /**
     * Deliver one signal. Every delivery is recorded with its disposition.
     * At most one delivery per `signalKey` ever has an effect, a signal for a
     * request that does not exist yet is retained but never applied, and a
     * signal carrying a different contract version is refused as stale.
     */
    deliver(
      input: Readonly<{
        projectId: string;
        signalKey: string;
        requestKey: string;
        kind: SignalKind;
        actor: string;
        contractVersion: number;
        note?: string | null;
      }>,
    ): Readonly<{ signal: Signal; request: ApprovalRequest | null }> {
      for (const [field, value] of [
        ["projectId", input.projectId],
        ["signalKey", input.signalKey],
        ["requestKey", input.requestKey],
        ["actor", input.actor],
      ] as const) {
        if (typeof value !== "string" || !label.test(value)) {
          throw new SignalError("invalid_input", `A signal needs ${field}`);
        }
      }
      if (!signalKinds.includes(input.kind)) {
        throw new SignalError("invalid_input", `Unknown signal kind`);
      }
      if (
        !Number.isSafeInteger(input.contractVersion) ||
        input.contractVersion < 1
      ) {
        throw new SignalError(
          "invalid_input",
          "A signal needs the contract version it answers",
        );
      }
      const note =
        input.note === undefined || input.note === null ? null : input.note;
      if (note !== null && (typeof note !== "string" || !text.test(note))) {
        throw new SignalError("invalid_input", "Invalid signal note");
      }

      return store.transaction(() => {
        const seen = store.getSignalByKey(input.projectId, input.signalKey);
        if (seen && seen.requestKey !== input.requestKey) {
          // A signal key identifies one delivery. Reusing it for another
          // question is a caller mistake, not a duplicate: returning the
          // earlier signal would report a decision that was never delivered
          // for this request.
          throw new SignalError(
            "conflict",
            `Signal key ${input.signalKey} was already delivered for request ${seen.requestKey}`,
          );
        }
        if (seen) {
          // Deduplicated. The first delivery stands; this one does nothing.
          return {
            signal: seen,
            request: seen.requestId
              ? (store.getRequest(input.projectId, seen.requestId) ?? null)
              : null,
          };
        }

        const target = store.findRequestByKey(
          input.projectId,
          input.requestKey,
        );
        if (!target) {
          return {
            signal: record({
              ...input,
              requestId: null,
              disposition: "early",
              note,
            }),
            request: null,
          };
        }

        const nowIso = clock().toISOString();
        if (isTerminal(target.state)) {
          return {
            signal: record({
              ...input,
              requestId: target.requestId,
              disposition: "refused",
              note: note ?? `already ${target.state}`,
            }),
            request: target,
          };
        }
        if (target.contractVersion !== input.contractVersion) {
          return {
            signal: record({
              ...input,
              requestId: target.requestId,
              disposition: "stale",
              note:
                note ??
                `answers version ${input.contractVersion}, asked at ${target.contractVersion}`,
            }),
            request: target,
          };
        }
        if (nowIso >= target.expiresAt) {
          // The deadline passed before the answer arrived. Record the timeout
          // rather than honouring a late approval.
          store.settleRequest(
            input.projectId,
            target.requestId,
            "timed_out",
            null,
            "decision deadline passed",
            nowIso,
            null,
          );
          return {
            signal: record({
              ...input,
              requestId: target.requestId,
              disposition: "refused",
              note: note ?? "arrived after the decision deadline",
            }),
            request: requestById(input.projectId, target.requestId),
          };
        }

        const state: RequestState =
          input.kind === "approve"
            ? "approved"
            : input.kind === "decline"
              ? "declined"
              : "cancelled";
        const validUntil =
          state === "approved"
            ? new Date(
                clock().getTime() + target.validForSeconds * 1000,
              ).toISOString()
            : null;
        store.settleRequest(
          input.projectId,
          target.requestId,
          state,
          input.actor,
          note,
          nowIso,
          validUntil,
        );
        return {
          signal: record({
            ...input,
            requestId: target.requestId,
            disposition: "applied",
            note,
          }),
          request: requestById(input.projectId, target.requestId),
        };
      });
    },

    /** Read the gate for a request key without changing anything. */
    gate(projectId: string, requestKey: string): GateDecision {
      return gateOf(requestByKey(projectId, requestKey), clock().toISOString());
    },

    /**
     * Run a gated effect, and only if the gate is open. This is the boundary
     * that keeps a paused, declined, timed-out, cancelled or expired request
     * from performing anything: the effect is not called at all.
     */
    async resume<T>(
      projectId: string,
      requestKey: string,
      effect: (request: ApprovalRequest) => Promise<T> | T,
    ): Promise<T> {
      if (typeof effect !== "function") {
        throw new SignalError("invalid_input", "A gated effect is required");
      }
      const decision = gateOf(
        requestByKey(projectId, requestKey),
        clock().toISOString(),
      );
      if (decision.state !== "open") {
        throw new SignalError(
          decision.reason === "approval_expired" ||
          decision.reason === "timed_out"
            ? "expired"
            : "not_approved",
          `Request ${requestKey} is ${decision.state}: ${decision.reason}`,
          decision.reason,
        );
      }
      return await effect(decision.request);
    },

    /**
     * Settle pending requests whose deadline has passed. Timing out is a
     * refusal: it never becomes an approval.
     */
    expire(projectId: string): ApprovalRequest[] {
      const nowIso = clock().toISOString();
      return store.transaction(() => {
        const due = store.dueRequests(projectId, nowIso);
        const settled: ApprovalRequest[] = [];
        for (const request of due) {
          store.settleRequest(
            projectId,
            request.requestId,
            "timed_out",
            null,
            "decision deadline passed",
            nowIso,
            null,
          );
          settled.push(requestById(projectId, request.requestId));
        }
        return settled;
      });
    },

    /** Withdraw a pending request. A decided request is left as it is. */
    cancel(
      projectId: string,
      requestKey: string,
      reason: string,
    ): ApprovalRequest {
      if (typeof reason !== "string" || !text.test(reason)) {
        throw new SignalError("invalid_input", "Cancelling needs a reason");
      }
      return store.transaction(() => {
        const target = requestByKey(projectId, requestKey);
        if (isTerminal(target.state)) return target;
        store.settleRequest(
          projectId,
          target.requestId,
          "cancelled",
          null,
          reason,
          clock().toISOString(),
          null,
        );
        return requestById(projectId, target.requestId);
      });
    },

    read(projectId: string, requestKey: string): ApprovalRequest {
      return requestByKey(projectId, requestKey);
    },

    history(projectId: string, requestKey: string): Signal[] {
      return store.signals(projectId, requestKey);
    },
  };
}
