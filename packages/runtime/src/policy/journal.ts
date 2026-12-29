import {
  PolicyError,
  type ActionApproval,
  type ActionRecord,
  type ActionReceipt,
  type ActionStore,
  type ExternalAction,
  type PolicyScope,
} from "./contract.ts";
import { evaluate, summarize, type PathResolver } from "./policy.ts";

/** Looks up the approval bound to this exact action, if the user granted one. */
export type ApprovalLookup = (
  action: ExternalAction,
) => ActionApproval | undefined;

/** Performs the real effect. Returns the detail kept in the receipt. */
export type ActionEffect = () => Promise<string>;

/**
 * Asks the outside world whether the effect already exists, for reconciling an
 * uncertain action. It must answer null only when it is certain nothing
 * happened; anything less certain must stay uncertain.
 */
export type ActionProbe = () => Promise<ActionReceipt | null>;

export function externalActionJournal(
  store: ActionStore,
  policy: PolicyScope,
  approvals: ApprovalLookup,
  resolver: PathResolver,
  clock: () => Date,
  createId: () => string,
) {
  function record(
    action: ExternalAction,
    state: ActionRecord["state"],
    reason: string,
    targetDigest: string,
    now: string,
  ): ActionRecord {
    return {
      projectId: action.scope.projectId,
      actionId: createId(),
      idempotencyKey: action.idempotencyKey,
      scope: action.scope,
      contract: action.contract,
      operation: action.operation,
      actor: action.actor,
      targetDigest,
      summary: summarize(action),
      state,
      retryEpoch: 0,
      retryClaim: null,
      decisionReason: reason,
      receipt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  function reread(projectId: string, key: string): ActionRecord {
    const current = store.find(projectId, key);
    if (!current) {
      throw new PolicyError("not_found", "Action vanished from the journal");
    }
    return current;
  }

  return {
    /** Decide without performing anything. */
    check(action: ExternalAction) {
      return evaluate(
        action,
        policy,
        approvals(action),
        resolver,
        clock().toISOString(),
      );
    },

    /**
     * Record intent, perform the effect once, then record the receipt. A denial
     * is journaled as evidence and never executed. A repeat of the same key
     * returns the stored receipt instead of acting twice, and an unresolved
     * outcome refuses every retry until it is reconciled.
     */
    async perform(
      action: ExternalAction,
      effect: ActionEffect,
    ): Promise<ActionRecord> {
      const now = clock().toISOString();
      const decision = evaluate(
        action,
        policy,
        approvals(action),
        resolver,
        now,
      );

      if (decision.outcome !== "allow") {
        // Keep the refusal as auditable evidence, then refuse.
        const existing = store.find(
          action.scope.projectId,
          action.idempotencyKey,
        );
        if (!existing) {
          store.transaction(() =>
            store.insert(
              record(
                action,
                "denied",
                decision.reason,
                decision.targetDigest,
                now,
              ),
            ),
          );
        }
        throw new PolicyError(
          decision.outcome === "needs_approval" ? "needs_approval" : "denied",
          `Action ${action.operation} refused: ${decision.reason}`,
          decision.reason,
        );
      }

      // Claim the key and dispatch separately, so a concurrent caller finds the
      // claim and is refused rather than producing a second effect.
      const claim = store.transaction(
        (): { current: ActionRecord; mine: boolean } => {
          const previous = store.find(
            action.scope.projectId,
            action.idempotencyKey,
          );
          if (previous) {
            if (previous.targetDigest !== decision.targetDigest) {
              throw new PolicyError(
                "conflict",
                "Idempotency key was already used for a different action",
              );
            }
            return { current: previous, mine: false };
          }
          const fresh = record(
            action,
            "intended",
            decision.reason,
            decision.targetDigest,
            now,
          );
          store.insert(fresh);
          return { current: fresh, mine: true };
        },
      );

      const current = claim.current;
      if (current.state === "completed") return current;
      if (current.state === "denied") {
        throw new PolicyError(
          "denied",
          `Action ${action.operation} was already denied: ${current.decisionReason}`,
          current.decisionReason,
        );
      }
      if (!claim.mine) {
        throw new PolicyError(
          "uncertain",
          `Action ${current.actionId} is unresolved; reconcile before retrying`,
        );
      }

      let detail: string;
      try {
        detail = await effect();
      } catch (error) {
        // The effect may already have landed. Never repeat it blindly.
        store.settle(
          current.projectId,
          current.actionId,
          "uncertain",
          null,
          clock().toISOString(),
        );
        throw new PolicyError(
          "uncertain",
          `Outcome of ${action.operation} is unknown: ${(error as Error).message}`,
        );
      }

      const settledAt = clock().toISOString();
      store.settle(
        current.projectId,
        current.actionId,
        "completed",
        { ok: true, detail, observedAt: settledAt },
        settledAt,
      );
      return reread(current.projectId, current.idempotencyKey);
    },

    /**
     * Settle an uncertain action against the outside world. Only a definite
     * absence allows the effect to be performed again, and this method owns
     * that single retry.
     */
    async reconcile(
      projectId: string,
      idempotencyKey: string,
      probe: ActionProbe,
      retry?: { action: ExternalAction; effect: ActionEffect },
    ): Promise<ActionRecord> {
      const current = store.find(projectId, idempotencyKey);
      if (!current) throw new PolicyError("not_found", "No such action");
      if (current.state === "completed" || current.state === "denied") {
        return current;
      }

      let target = "";
      if (retry) {
        if (
          !retry.action ||
          typeof retry.action !== "object" ||
          typeof retry.effect !== "function"
        ) {
          throw new PolicyError(
            "invalid_input",
            "A retry needs the recorded action and an effect",
          );
        }
        // Validate the proposed action before probing, but do not use its
        // permission result yet: the probe may establish that the original
        // effect already happened, in which case no new approval is needed.
        const preflight = evaluate(
          retry.action,
          policy,
          approvals(retry.action),
          resolver,
          clock().toISOString(),
        );
        target = preflight.targetDigest;
        if (
          retry.action.idempotencyKey !== current.idempotencyKey ||
          retry.action.scope.projectId !== current.projectId ||
          retry.action.scope.seshId !== current.scope.seshId ||
          retry.action.scope.planRevision !== current.scope.planRevision ||
          retry.action.scope.taskId !== current.scope.taskId ||
          retry.action.contract.revision !== current.contract.revision ||
          retry.action.contract.digest !== current.contract.digest ||
          retry.action.actor !== current.actor ||
          target !== current.targetDigest ||
          retry.action.operation !== current.operation
        ) {
          throw new PolicyError(
            "conflict",
            "Retry action does not match the recorded action",
          );
        }
      }

      const found = await probe();
      if (found) {
        store.settle(
          projectId,
          current.actionId,
          "completed",
          found,
          clock().toISOString(),
        );
        return reread(projectId, idempotencyKey);
      }
      if (!retry) return current;

      const claimId = createId();
      if (
        !store.claimRetry(
          projectId,
          current.actionId,
          current.retryEpoch,
          claimId,
        )
      ) {
        const latest = reread(projectId, idempotencyKey);
        if (latest.state === "completed" || latest.state === "denied") {
          return latest;
        }
        throw new PolicyError(
          "uncertain",
          `Action ${current.actionId} is already being reconciled`,
        );
      }

      try {
        // Permission is checked after the read-only probe and after winning
        // the durable retry claim. A denial blocks a new effect but never
        // overwrites evidence that the original effect was already found.
        const decision = evaluate(
          retry.action,
          policy,
          approvals(retry.action),
          resolver,
          clock().toISOString(),
        );
        if (decision.outcome !== "allow") {
          const now = clock().toISOString();
          store.settle(projectId, current.actionId, "denied", null, now);
          throw new PolicyError(
            decision.outcome === "needs_approval" ? "needs_approval" : "denied",
            `Retry of ${current.operation} refused: ${decision.reason}`,
            decision.reason,
          );
        }

        let detail: string;
        try {
          detail = await retry.effect();
        } catch (error) {
          store.settle(
            projectId,
            current.actionId,
            "uncertain",
            null,
            clock().toISOString(),
          );
          throw new PolicyError(
            "uncertain",
            `Retry outcome for ${current.operation} is unknown: ${(error as Error).message}`,
          );
        }
        const settledAt = clock().toISOString();
        store.settle(
          projectId,
          current.actionId,
          "completed",
          { ok: true, detail, observedAt: settledAt },
          settledAt,
        );
        return reread(projectId, idempotencyKey);
      } finally {
        store.releaseRetry(projectId, current.actionId, claimId);
      }
    },

    history(projectId: string, limit = 50): ActionRecord[] {
      return store.list(projectId, limit);
    },
  };
}
