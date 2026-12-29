import type { ArtifactRevision, ArtifactScope } from "./artifacts.ts";
import type { PlanRevision } from "./plan.ts";
import type { GoalRevision, Sesh } from "./sesh.ts";

export type ArtifactRef = Readonly<
  Pick<ArtifactRevision, "artifactId" | "revision" | "digest">
>;
export type CheckDefinition = Readonly<{
  id: string;
  version: number;
  definition: ArtifactRef;
}>;
export type Criterion = Readonly<{
  id: string;
  expected: string;
  required: boolean;
  weightBps: number;
  check: CheckDefinition;
}>;

export type TaskScope = ArtifactScope &
  Readonly<{ planRevision: number; taskId: string }>;
export type ContractRef = Readonly<{ revision: number; digest: string }>;
export type AcceptanceContract = TaskScope &
  ContractRef &
  Readonly<{
    criteria: readonly Criterion[];
    author: string;
    createdAt: string;
  }>;
export type ContractApproval = TaskScope &
  ContractRef &
  Readonly<{
    decision: "approved" | "declined";
    actor: string;
    decidedAt: string;
  }>;

export type ProofBinding = Readonly<{
  scope: TaskScope;
  contract: ContractRef;
  candidate: ArtifactRef;
  criterionId: string;
  check: CheckDefinition;
}>;

type ErrorCode =
  | "invalid_input"
  | "not_found"
  | "unauthorized"
  | "stale_revision"
  | "invalid_state"
  | "already_decided"
  | "needs_approval";

export class AcceptanceError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "AcceptanceError";
    this.code = code;
  }
}

export type AcceptanceRepository = {
  transaction<T>(work: () => T): T;
  sesh(scope: ArtifactScope): Sesh | undefined;
  latestPlan(seshId: string): PlanRevision | undefined;
  latestGoal(seshId: string, goalId: string): GoalRevision | undefined;
  hasArtifact(scope: ArtifactScope, reference: ArtifactRef): boolean;
  latest(scope: TaskScope): AcceptanceContract | undefined;
  get(scope: TaskScope, revision: number): AcceptanceContract | undefined;
  append(contract: Omit<AcceptanceContract, "digest">): AcceptanceContract;
  approval(scope: TaskScope, ref: ContractRef): ContractApproval | undefined;
  decide(approval: ContractApproval): void;
};

function label(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 256 &&
    !!value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}

function version(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function artifact(value: ArtifactRef): ArtifactRef {
  if (
    !value ||
    !label(value.artifactId) ||
    !version(value.revision) ||
    typeof value.digest !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.digest)
  ) {
    throw new AcceptanceError("invalid_input", "Invalid artifact reference");
  }
  return {
    artifactId: value.artifactId,
    revision: value.revision,
    digest: value.digest,
  };
}

export function validateCriteria(input: readonly Criterion[]): Criterion[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 64) {
    throw new AcceptanceError(
      "invalid_input",
      "Expected 1 to 64 acceptance criteria",
    );
  }
  const ids = new Set<string>();
  const criteria = Array.from(input, (criterion) => {
    if (
      !criterion ||
      !label(criterion.id) ||
      ids.has(criterion.id) ||
      typeof criterion.expected !== "string" ||
      !criterion.expected.trim() ||
      criterion.expected.length > 4096 ||
      typeof criterion.required !== "boolean" ||
      !version(criterion.weightBps) ||
      !criterion.check ||
      !label(criterion.check.id) ||
      !version(criterion.check.version)
    ) {
      throw new AcceptanceError(
        "invalid_input",
        "Invalid or duplicate acceptance criterion",
      );
    }
    ids.add(criterion.id);
    return {
      id: criterion.id,
      expected: criterion.expected,
      required: criterion.required,
      weightBps: criterion.weightBps,
      check: {
        id: criterion.check.id,
        version: criterion.check.version,
        definition: artifact(criterion.check.definition),
      },
    };
  });
  if (
    !criteria.some((criterion) => criterion.required) ||
    criteria.reduce((sum, criterion) => sum + criterion.weightBps, 0) !== 10_000
  ) {
    throw new AcceptanceError(
      "invalid_input",
      "Criteria require a mandatory check and weights totaling 10000 basis points",
    );
  }
  return criteria.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function sameArtifact(a: ArtifactRef, b: ArtifactRef): boolean {
  return (
    a.artifactId === b.artifactId &&
    a.revision === b.revision &&
    a.digest === b.digest
  );
}

export type AcceptanceAuthorization = (
  actor: string,
  scope: TaskScope,
  action: "propose" | "revise" | "decide",
) => boolean;

export function acceptanceService(
  records: AcceptanceRepository,
  authorize: AcceptanceAuthorization,
  clock: () => Date,
) {
  function scopeExists(scope: TaskScope): Sesh {
    const sesh = records.sesh(scope);
    if (!sesh)
      throw new AcceptanceError("not_found", "Sesh not found in project");
    return sesh;
  }

  function requireCurrent(scope: TaskScope) {
    const sesh = scopeExists(scope);
    if (sesh.status !== "draft")
      throw new AcceptanceError("invalid_state", "Sesh is canceled");
    const plan = records.latestPlan(scope.seshId);
    if (!plan || plan.revision !== scope.planRevision) {
      throw new AcceptanceError(
        "stale_revision",
        "Acceptance contract is outside the current plan revision",
      );
    }
    const task = plan.contract.tasks.find((item) => item.id === scope.taskId);
    if (!task) throw new AcceptanceError("not_found", "Task not found in plan");
    if (
      records.latestGoal(scope.seshId, task.goalId)?.revision !==
      task.goalRevision
    ) {
      throw new AcceptanceError("stale_revision", "Task goal revision changed");
    }
  }

  function permitted(
    actor: string,
    scope: TaskScope,
    action: "propose" | "revise" | "decide",
  ) {
    if (!label(actor))
      throw new AcceptanceError("invalid_input", "Expected an actor identity");
    if (!authorize(actor, scope, action))
      throw new AcceptanceError(
        "unauthorized",
        "Actor cannot change this contract",
      );
  }

  function currentContract(
    scope: TaskScope,
    ref: ContractRef,
  ): AcceptanceContract {
    requireCurrent(scope);
    const stored = records.latest(scope);
    if (
      !stored ||
      stored.revision !== ref.revision ||
      stored.digest !== ref.digest
    ) {
      throw new AcceptanceError(
        "stale_revision",
        "Acceptance contract revision or digest changed",
      );
    }
    return stored;
  }

  function approved(scope: TaskScope, ref: ContractRef): AcceptanceContract {
    const stored = currentContract(scope, ref);
    if (records.approval(scope, ref)?.decision !== "approved") {
      throw new AcceptanceError(
        "needs_approval",
        "Exact acceptance contract requires explicit approval",
      );
    }
    return stored;
  }

  return {
    propose(
      scope: TaskScope,
      actor: string,
      expectedRevision: number,
      input: readonly Criterion[],
    ): AcceptanceContract {
      return records.transaction(() => {
        requireCurrent(scope);
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
          throw new AcceptanceError(
            "invalid_input",
            "Expected a nonnegative contract revision",
          );
        }
        const current = records.latest(scope)?.revision ?? 0;
        permitted(actor, scope, current === 0 ? "propose" : "revise");
        if (expectedRevision !== current)
          throw new AcceptanceError(
            "stale_revision",
            "Contract revision changed",
          );
        const criteria = validateCriteria(input);
        if (
          criteria.some(
            (criterion) =>
              !records.hasArtifact(scope, criterion.check.definition),
          )
        ) {
          throw new AcceptanceError(
            "not_found",
            "Check definition artifact not found in Sesh",
          );
        }
        return records.append({
          projectId: scope.projectId,
          seshId: scope.seshId,
          planRevision: scope.planRevision,
          taskId: scope.taskId,
          revision: current + 1,
          criteria,
          author: actor,
          createdAt: clock().toISOString(),
        });
      });
    },
    get(scope: TaskScope, revision: number) {
      scopeExists(scope);
      const result = records.get(scope, revision);
      if (!result)
        throw new AcceptanceError("not_found", "Acceptance contract not found");
      return { contract: result, approval: records.approval(scope, result) };
    },
    decide(
      scope: TaskScope,
      ref: ContractRef,
      actor: string,
      decision: ContractApproval["decision"],
    ): ContractApproval {
      return records.transaction(() => {
        currentContract(scope, ref);
        permitted(actor, scope, "decide");
        if (decision !== "approved" && decision !== "declined") {
          throw new AcceptanceError(
            "invalid_input",
            "Expected approve or decline",
          );
        }
        if (records.approval(scope, ref))
          throw new AcceptanceError(
            "already_decided",
            "Version already decided",
          );
        const approval = {
          projectId: scope.projectId,
          seshId: scope.seshId,
          planRevision: scope.planRevision,
          taskId: scope.taskId,
          revision: ref.revision,
          digest: ref.digest,
          decision,
          actor,
          decidedAt: clock().toISOString(),
        };
        records.decide(approval);
        return approval;
      });
    },
    requiredChecks(scope: TaskScope, ref: ContractRef): Criterion[] {
      return records.transaction(() =>
        approved(scope, ref).criteria.filter((criterion) => criterion.required),
      );
    },
    matchesProof(
      scope: TaskScope,
      ref: ContractRef,
      candidate: ArtifactRef,
      proof: ProofBinding,
    ): boolean {
      return records.transaction(() => {
        const contract = approved(scope, ref);
        const target = artifact(candidate);
        if (!records.hasArtifact(scope, target)) {
          throw new AcceptanceError(
            "not_found",
            "Candidate artifact not found in Sesh",
          );
        }
        const criterion = contract.criteria.find(
          (item) => item.id === proof.criterionId,
        );
        return (
          !!criterion &&
          proof.scope.projectId === scope.projectId &&
          proof.scope.seshId === scope.seshId &&
          proof.scope.planRevision === scope.planRevision &&
          proof.scope.taskId === scope.taskId &&
          proof.contract.revision === ref.revision &&
          proof.contract.digest === ref.digest &&
          sameArtifact(target, proof.candidate) &&
          proof.check.id === criterion.check.id &&
          proof.check.version === criterion.check.version &&
          sameArtifact(proof.check.definition, criterion.check.definition)
        );
      });
    },
  };
}
