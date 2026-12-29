// Permission policy for managed external effects. Everything is denied unless a
// known operation, an approved scope and an explicit approval all line up. The
// policy never grants permission on model output, transcript text or anything
// else the trust model treats as untrusted.

export type PolicyErrorCode =
  | "invalid_input"
  | "denied"
  | "needs_approval"
  | "not_found"
  | "conflict"
  | "uncertain";

export class PolicyError extends Error {
  readonly code: PolicyErrorCode;
  readonly reason: string;
  constructor(code: PolicyErrorCode, message: string, reason: string = code) {
    super(message);
    this.name = "PolicyError";
    this.code = code;
    this.reason = reason;
  }
}

export type ActionCategory =
  | "filesystem"
  | "process"
  | "network"
  | "vcs"
  | "provider";

/** read and write stay inside scope; destructive and external need approval. */
export type ActionEffect = "read" | "write" | "destructive" | "external";

export type OperationRule = Readonly<{
  operation: string;
  category: ActionCategory;
  effect: ActionEffect;
}>;

/**
 * The closed registry of operations this version can perform. An operation that
 * is not listed is unknown and is denied, rather than being guessed into a
 * category. Adding one is a deliberate contract change.
 */
export const operationRules: Readonly<Record<string, OperationRule>> = {
  "fs.read": { operation: "fs.read", category: "filesystem", effect: "read" },
  "fs.write": {
    operation: "fs.write",
    category: "filesystem",
    effect: "write",
  },
  "fs.delete": {
    operation: "fs.delete",
    category: "filesystem",
    effect: "destructive",
  },
  "process.spawn": {
    operation: "process.spawn",
    category: "process",
    effect: "write",
  },
  "net.send": {
    operation: "net.send",
    category: "network",
    effect: "external",
  },
  "vcs.push": { operation: "vcs.push", category: "vcs", effect: "external" },
  "provider.start": {
    operation: "provider.start",
    category: "provider",
    effect: "external",
  },
};

export type TaskScopeRef = Readonly<{
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
}>;

export type ContractRef = Readonly<{ revision: number; digest: string }>;

/** The permission envelope a task runs inside, derived from approved scope. */
export type PolicyScope = Readonly<{
  scope: TaskScopeRef;
  contract: ContractRef;
  /** Canonical absolute roots the task may read and write inside. */
  writeRoots: readonly string[];
  /** Canonical absolute paths no task may write, such as protected checks. */
  protectedPaths: readonly string[];
  /** Exact argv[0] values an approved run profile permits. */
  allowedCommands: readonly string[];
  /** Environment names a spawned process may receive. Values are never kept. */
  allowedEnv: readonly string[];
}>;

export type FilesystemTarget = Readonly<{ kind: "path"; path: string }>;
export type ProcessTarget = Readonly<{
  kind: "process";
  argv: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
}>;
export type EndpointTarget = Readonly<{
  kind: "endpoint";
  url: string;
  summary: string;
}>;
export type ActionTarget = FilesystemTarget | ProcessTarget | EndpointTarget;

export type ExternalAction = Readonly<{
  scope: TaskScopeRef;
  contract: ContractRef;
  /** Idempotency key inside the project; one key is one effect, forever. */
  idempotencyKey: string;
  operation: string;
  actor: string;
  target: ActionTarget;
}>;

/**
 * An approval is bound to one scope, one contract revision and one exact
 * target. It never transfers to another action, revision or target.
 */
export type ActionApproval = Readonly<{
  scope: TaskScopeRef;
  contract: ContractRef;
  operation: string;
  /** Digest of the canonical target, so an approval cannot be reaimed. */
  targetDigest: string;
  decision: "approved" | "declined";
  actor: string;
  decidedAt: string;
  expiresAt: string | null;
}>;

export type PolicyDecision = Readonly<{
  outcome: "allow" | "deny" | "needs_approval";
  reason: string;
  rule: OperationRule | null;
  targetDigest: string;
}>;

export type ActionState = "denied" | "intended" | "completed" | "uncertain";

/** The redacted record of what was intended and what actually happened. */
export type ActionReceipt = Readonly<{
  ok: boolean;
  detail: string;
  observedAt: string;
}>;

export type ActionRecord = Readonly<{
  projectId: string;
  actionId: string;
  idempotencyKey: string;
  scope: TaskScopeRef;
  contract: ContractRef;
  operation: string;
  actor: string;
  targetDigest: string;
  /** Redacted, human-readable description. Never argv values or env values. */
  summary: string;
  state: ActionState;
  /** CAS epoch and owner for one uncertain-effect retry. */
  retryEpoch: number;
  retryClaim: string | null;
  decisionReason: string;
  receipt: ActionReceipt | null;
  createdAt: string;
  updatedAt: string;
}>;

export interface ActionStore {
  transaction<T>(work: () => T): T;
  find(projectId: string, idempotencyKey: string): ActionRecord | undefined;
  insert(record: ActionRecord): void;
  claimRetry(
    projectId: string,
    actionId: string,
    expectedEpoch: number,
    claimId: string,
  ): boolean;
  releaseRetry(projectId: string, actionId: string, claimId: string): void;
  settle(
    projectId: string,
    actionId: string,
    state: ActionState,
    receipt: ActionReceipt | null,
    updatedAt: string,
  ): void;
  list(projectId: string, limit: number): ActionRecord[];
}
