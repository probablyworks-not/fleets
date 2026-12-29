import { createHash } from "node:crypto";
import {
  validateCriteria,
  type AcceptanceContract,
  type ProofBinding,
} from "./acceptance.ts";

export function evidenceJson(value: unknown): string {
  function canonical(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, item]) => [k, canonical(item)]),
      );
    return v;
  }
  return JSON.stringify(canonical(value));
}

export function evidenceDigest(value: unknown): string {
  return createHash("sha256").update(evidenceJson(value)).digest("hex");
}

export type CheckStatus =
  | "PASS"
  | "FAIL"
  | "BASELINE_FAIL"
  | "SETUP_ERROR"
  | "TIMEOUT"
  | "SKIPPED"
  | "STALE"
  | "TAMPERED"
  | "UNKNOWN";
export type CheckReceipt = Readonly<{
  id: string;
  binding: ProofBinding;
  candidateDigest: string;
  checkDigest: string;
  verifier: string;
  startedAt: string;
  endedAt: string;
  status: CheckStatus;
  expected: readonly string[];
  passed: readonly string[];
  failed: readonly string[];
  exitCode: number | null;
  outputDigest: string;
  actual: string;
}>;
export type Gate = Readonly<{
  scoreBps: number | null;
  ready: boolean;
  blockers: readonly string[];
  evidenceIds: readonly string[];
  digest: string;
}>;

export function sameBinding(a: ProofBinding, b: ProofBinding): boolean {
  return evidenceDigest(a) === evidenceDigest(b);
}

export function receiptPasses(receipt: CheckReceipt): boolean {
  return (
    receipt.status === "PASS" &&
    receipt.exitCode === 0 &&
    receipt.expected.length > 0 &&
    receipt.failed.length === 0 &&
    new Set(receipt.passed).size === receipt.expected.length &&
    evidenceDigest([...receipt.passed].sort()) ===
      evidenceDigest([...receipt.expected].sort()) &&
    receipt.checkDigest === receipt.binding.check.definition.digest &&
    receipt.candidateDigest === receipt.binding.candidate.digest
  );
}

export function assessEvidence(
  contract: AcceptanceContract | null,
  candidate: ProofBinding["candidate"],
  candidateDigest: string,
  receipts: readonly CheckReceipt[],
  isApproved: (contract: AcceptanceContract) => boolean,
): Gate {
  const blockers: string[] = [];
  const evidenceIds: string[] = [];
  const observedIds: string[] = [];
  let scoreBps: number | null = null;
  if (!contract) blockers.push("no approved rubric");
  else {
    const criteria = validateCriteria(contract.criteria);
    scoreBps = 0;
    if (!isApproved(contract)) blockers.push("contract approval missing");
    for (const criterion of criteria) {
      const binding: ProofBinding = {
        scope: {
          projectId: contract.projectId,
          seshId: contract.seshId,
          planRevision: contract.planRevision,
          taskId: contract.taskId,
        },
        contract: { revision: contract.revision, digest: contract.digest },
        candidate,
        criterionId: criterion.id,
        check: criterion.check,
      };
      // The append order is authoritative; a later failed check supersedes a prior pass.
      const matching = receipts.filter(
        (r) =>
          sameBinding(r.binding, binding) &&
          r.candidateDigest === candidateDigest &&
          r.binding.candidate.digest === candidateDigest,
      );
      const latest = matching.at(-1);
      if (latest) observedIds.push(latest.id);
      const pass =
        latest &&
        receiptPasses(latest) &&
        latest.checkDigest === criterion.check.definition.digest;
      if (pass && latest && isApproved(contract)) {
        scoreBps += criterion.weightBps;
        evidenceIds.push(latest.id);
      } else if (criterion.required)
        blockers.push(
          criterion.id + ": " + (latest?.status ?? "missing or stale"),
        );
    }
  }
  const result = {
    scoreBps,
    ready: blockers.length === 0,
    blockers,
    evidenceIds,
  };
  return {
    ...result,
    digest: evidenceDigest({
      contract,
      candidate,
      candidateDigest,
      observedIds,
      ...result,
    }),
  };
}

export type VerificationEvent = Readonly<{
  id: string;
  projectId: string;
  kind:
    | "receipt"
    | "repair"
    | "issue_open"
    | "issue_close"
    | "release_decision";
  key: string;
  at: string;
  payload: unknown;
}>;
export interface VerificationLedger {
  transaction<T>(work: () => T): T;
  append(event: VerificationEvent): void;
  history(
    projectId: string,
    kind: VerificationEvent["kind"],
    key: string,
  ): VerificationEvent[];
}

export type Issue = Readonly<{
  id: string;
  scope: ProofBinding["scope"];
  goalId: string;
  goalRevision: number;
  criterionId: string;
  owner: string;
  expected: string;
  actual: string;
  reproduction: string;
  failureReceipt: string;
  candidateDigest: string;
}>;

export function verificationService(
  ledger: VerificationLedger,
  createId: () => string,
  clock: () => Date,
  authorize: (
    actor: string,
    scope: ProofBinding["scope"],
    operation: "receipt" | "repair" | "feedback" | "release",
  ) => boolean,
  matchesProof: (binding: ProofBinding) => boolean,
  matchesGoal: (
    scope: ProofBinding["scope"],
    goalId: string,
    revision: number,
  ) => boolean,
) {
  const taskKey = (scope: ProofBinding["scope"]) => evidenceDigest(scope);
  function append(
    projectId: string,
    kind: VerificationEvent["kind"],
    key: string,
    payload: unknown,
    id = createId(),
  ) {
    ledger.append({
      id,
      projectId,
      kind,
      key,
      payload,
      at: clock().toISOString(),
    });
    return id;
  }
  function permit(
    actor: string,
    scope: ProofBinding["scope"],
    operation: Parameters<typeof authorize>[2],
  ) {
    if (!actor || !authorize(actor, scope, operation))
      throw new Error("Unauthorized verification action");
  }
  function receipts(scope: ProofBinding["scope"]): CheckReceipt[] {
    return ledger
      .history(scope.projectId, "receipt", taskKey(scope))
      .map((e) => e.payload as CheckReceipt);
  }
  function receipt(scope: ProofBinding["scope"], id: string): CheckReceipt {
    const found = receipts(scope).find((r) => r.id === id);
    if (!found) throw new Error("Receipt not found in task scope");
    return found;
  }
  return {
    recordReceipt(value: CheckReceipt): void {
      permit(value.verifier, value.binding.scope, "receipt");
      ledger.transaction(() => {
        if (
          !matchesProof(value.binding) ||
          (value.status === "PASS" && !receiptPasses(value)) ||
          value.checkDigest !== value.binding.check.definition.digest ||
          value.candidateDigest !== value.binding.candidate.digest ||
          !/^[a-f0-9]{64}$/.test(value.candidateDigest) ||
          !/^[a-f0-9]{64}$/.test(value.outputDigest)
        )
          throw new Error(
            "Receipt provenance does not match the current approved contract",
          );
        append(
          value.binding.scope.projectId,
          "receipt",
          taskKey(value.binding.scope),
          value,
          value.id,
        );
      });
    },
    receipts,
    requestRepair(
      scope: ProofBinding["scope"],
      failureId: string,
      owner: string,
      actor: string,
    ) {
      permit(actor, scope, "repair");
      return ledger.transaction(() => {
        const failed = receipt(scope, failureId);
        if (
          !["FAIL", "BASELINE_FAIL"].includes(failed.status) ||
          !owner ||
          !matchesProof(failed.binding)
        )
          throw new Error(
            "Repair requires a current failed behavioral check and owner",
          );
        const all = receipts(scope);
        if (
          all
            .filter((r) => r.binding.criterionId === failed.binding.criterionId)
            .at(-1)?.id !== failureId
        )
          throw new Error("Repair must refer to latest criterion evidence");
        const key = evidenceDigest({
          scope,
          contract: failed.binding.contract,
          criterionId: failed.binding.criterionId,
        });
        const history = ledger.history(scope.projectId, "repair", key);
        const existing = history.find(
          (e) =>
            (e.payload as { candidateDigest: string }).candidateDigest ===
            failed.candidateDigest,
        );
        if (existing)
          return existing.payload as {
            failureId: string;
            candidateDigest: string;
            owner: string;
            attempt: number;
            status: "repair" | "escalate";
          };
        const attempt =
          history.filter(
            (e) => (e.payload as { status: string }).status === "repair",
          ).length + 1;
        const result = {
          failureId,
          candidateDigest: failed.candidateDigest,
          owner,
          attempt: Math.min(attempt, 2),
          status: attempt > 2 ? ("escalate" as const) : ("repair" as const),
        };
        append(scope.projectId, "repair", key, result);
        return result;
      });
    },
    openIssue(
      input: Omit<Issue, "id" | "candidateDigest" | "criterionId">,
      actor: string,
    ): Issue {
      permit(actor, input.scope, "feedback");
      return ledger.transaction(() => {
        const failed = receipt(input.scope, input.failureReceipt);
        if (
          !["FAIL", "BASELINE_FAIL"].includes(failed.status) ||
          !matchesProof(failed.binding) ||
          !matchesGoal(input.scope, input.goalId, input.goalRevision) ||
          !input.goalId ||
          !Number.isSafeInteger(input.goalRevision) ||
          input.goalRevision < 1 ||
          !input.owner ||
          !input.expected.trim() ||
          !input.actual.trim() ||
          !input.reproduction.trim()
        )
          throw new Error("Issue requires a reproduced failure and ownership");
        const key = evidenceDigest({
          scope: input.scope,
          goalId: input.goalId,
          goalRevision: input.goalRevision,
          criterionId: failed.binding.criterionId,
          reproduction: input.reproduction,
        });
        const existing = ledger.history(
          input.scope.projectId,
          "issue_open",
          key,
        )[0];
        if (existing) return existing.payload as Issue;
        const issue = {
          ...input,
          id: key,
          criterionId: failed.binding.criterionId,
          candidateDigest: failed.candidateDigest,
        };
        append(input.scope.projectId, "issue_open", key, issue);
        return issue;
      });
    },
    closeIssue(
      scope: ProofBinding["scope"],
      issueId: string,
      passingId: string,
      actor: string,
    ) {
      permit(actor, scope, "feedback");
      return ledger.transaction(() => {
        const issue = ledger.history(scope.projectId, "issue_open", issueId)[0]
          ?.payload as Issue | undefined;
        if (!issue || taskKey(issue.scope) !== taskKey(scope))
          throw new Error("Issue not found in task scope");
        const pass = receipt(scope, passingId);
        const failure = receipt(scope, issue.failureReceipt);
        if (
          !matchesGoal(scope, issue.goalId, issue.goalRevision) ||
          !receiptPasses(pass) ||
          pass.candidateDigest === issue.candidateDigest ||
          pass.binding.criterionId !== issue.criterionId ||
          evidenceDigest(pass.binding.contract) !==
            evidenceDigest(failure.binding.contract) ||
          pass.checkDigest !== failure.checkDigest ||
          !matchesProof(pass.binding) ||
          receipts(scope)
            .filter((r) => r.binding.criterionId === issue.criterionId)
            .at(-1)?.id !== passingId
        )
          throw new Error(
            "Issue requires current verified regression on a new candidate",
          );
        const past = ledger.history(scope.projectId, "issue_close", issueId);
        if (past.length) return past[0]!.id;
        return append(scope.projectId, "issue_close", issueId, {
          passingId,
          actor,
        });
      });
    },
    assess(
      contract: AcceptanceContract,
      candidate: ProofBinding["candidate"],
      candidateDigest: string,
      approved: (contract: AcceptanceContract) => boolean,
    ) {
      const scope = {
        projectId: contract.projectId,
        seshId: contract.seshId,
        planRevision: contract.planRevision,
        taskId: contract.taskId,
      };
      return assessEvidence(
        contract,
        candidate,
        candidateDigest,
        receipts(scope).filter((r) => matchesProof(r.binding)),
        approved,
      );
    },
    decideRelease(
      scope: ProofBinding["scope"],
      gate: Gate,
      actor: string,
      decision: "approved" | "declined",
      currentGate: () => Gate,
    ) {
      permit(actor, scope, "release");
      if (decision !== "approved" && decision !== "declined")
        throw new Error("Invalid release decision");
      return ledger.transaction(() => {
        const current = currentGate();
        if (!current.ready || current.digest !== gate.digest || !gate.ready)
          throw new Error("Release evidence is stale or blocked");
        const key = evidenceDigest({ scope, gate: gate.digest });
        if (ledger.history(scope.projectId, "release_decision", key).length)
          throw new Error("Release already decided");
        return append(scope.projectId, "release_decision", key, {
          gateDigest: gate.digest,
          actor,
          decision,
        });
      });
    },
    releaseReady(scope: ProofBinding["scope"], current: Gate): boolean {
      return (
        current.ready &&
        (
          ledger.history(
            scope.projectId,
            "release_decision",
            evidenceDigest({ scope, gate: current.digest }),
          )[0]?.payload as { decision?: string } | undefined
        )?.decision === "approved"
      );
    },
  };
}
