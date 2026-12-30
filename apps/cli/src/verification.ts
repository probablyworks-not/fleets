import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  AcceptanceError,
  acceptanceService,
  evidenceDigest,
  evidenceJson,
  projectService,
  scopesConflict,
  verificationService,
  type ArtifactRef,
  type ProofBinding,
  type TaskScope,
} from "@flock/domain";
import {
  captureCandidateIdentity,
  changedPaths,
  commitWorktree,
  executableDigest,
  inspectRepository,
  isDirty,
  protectedFile,
  requireWorktree,
  runFrozenCheck,
  verifyProtection,
  type CandidateIdentity,
  type FrozenCheck,
} from "@flock/integrations";
import {
  schemaVersion,
  sqliteAcceptance,
  sqliteArtifacts,
  sqliteAttempts,
  sqliteNativeRuns,
  sqliteProjects,
  sqlitePlans,
  sqliteRecovery,
  sqliteRuns,
  sqliteVerification,
} from "@flock/store";
import {
  array,
  boolean,
  choice,
  CliError,
  integer,
  object,
  string,
} from "./inputs.ts";

import {
  verificationIssueSummary,
  verificationTimeline,
} from "./verification-events.ts";

export const verificationCommands = [
  "candidate.capture",
  "check.freeze",
  "verification.run",
  "verification.history",
  "verification.events",
  "verification.gate",
  "repair.request",
  "feedback.open",
  "feedback.close",
  "release.decide",
  "docs.propose",
  "runtime.status",
  "run.get",
] as const;
type Command = (typeof verificationCommands)[number];

function ref(value: unknown): ArtifactRef {
  const obj = object(value);
  const digest = string(obj.digest);
  const revision = integer(obj.revision);
  if (!/^[a-f0-9]{64}$/.test(digest) || revision < 1)
    throw new CliError("invalid_input", "Invalid immutable reference");
  return { artifactId: string(obj.artifactId), revision, digest };
}
function trust(input: Record<string, unknown>) {
  if (input.trustedFixture !== true)
    throw new CliError(
      "needs_approval",
      "Explicit trustedFixture acknowledgement required; this is not an OS sandbox",
    );
}
function verificationAction<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    if (
      [
        "Receipt not found in task scope",
        "Issue not found in task scope",
      ].includes(error.message)
    )
      throw new CliError("not_found", error.message);
    if (
      [
        "Repair requires a current failed behavioral check and owner",
        "Repair must refer to latest criterion evidence",
        "Issue requires a reproduced failure and ownership",
        "Issue requires current verified regression on a new candidate",
        "Release already decided",
      ].includes(error.message)
    )
      throw new CliError("invalid_state", error.message);
    if (
      [
        "Release evidence is stale or blocked",
        "Receipt provenance does not match the current approved contract",
      ].includes(error.message)
    )
      throw new CliError("stale_revision", error.message);
    throw error;
  }
}
function uniqueNames(value: unknown) {
  const names = array(value, string);
  if (
    !names.length ||
    names.length > 128 ||
    new Set(names).size !== names.length ||
    names.some((n) => n.length > 256 || /[\r\n]/.test(n))
  )
    throw new CliError("invalid_input", "Expected unique bounded test names");
  return names;
}

export function verificationDispatch(
  db: DatabaseSync,
  objects: string,
  actor: string,
  command: Command,
  input: Record<string, unknown>,
): unknown {
  const clock = () => new Date();
  const projectId = string(input.projectId);
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  const registered = projects.get(projectId);
  if (!registered) throw new CliError("not_found", "Project not registered");
  const recoveryStatus = () => {
    const recovery = sqliteRecovery(db);
    const now = clock().toISOString();
    // Do not output provider responses, environment, action summaries, or absolute worktree paths.
    return {
      runs: recovery.unsettledRuns(projectId).length,
      actions: recovery.unsettledActions(projectId).length,
      attempts: recovery.liveAttempts(projectId).length,
      overdueApprovals: recovery.overdueApprovals(projectId, now).length,
      expiredLeases: recovery.expiredLeases(projectId, now).length,
    };
  };
  const requireNoUncertainty = () => {
    const counts = recoveryStatus();
    if (
      counts.runs ||
      counts.actions ||
      counts.attempts ||
      counts.expiredLeases ||
      counts.overdueApprovals
    )
      throw new CliError(
        "invalid_state",
        "Unresolved runtime state blocks verification and release",
      );
  };
  if (command === "runtime.status") {
    return {
      apiVersion: 0,
      schemaVersion,
      projectId,
      unresolved: recoveryStatus(),
      // Configured means a server descriptor exists, not that it is healthy.
      nativeDispatch: existsSync(join(dirname(objects), "t3", "server.json"))
        ? "configured"
        : "unavailable",
      providerAccount: "unverified",
      quota: "unknown",
      executionMode: "trusted_fixture",
      recoveryPerformed: false,
      ready: false,
      reason: "Dispatch is per task through run.prepare and run.start",
    };
  }
  if (command === "run.get") {
    const run = sqliteRuns(db).get(projectId, string(input.runId));
    if (!run) throw new CliError("not_found", "Run not found in project");
    // Only expose the documented checkpoint fields, not workflow input.
    return {
      projectId,
      runId: run.runId,
      taskId: run.taskId,
      dispatchState: run.dispatchState,
      scheduler: run.scheduler,
      checkpoint: {
        stage: run.checkpoint.stage,
        sequence: run.checkpoint.sequence,
        observedAt: run.checkpoint.observedAt,
      },
      cancelUncertain: run.cancelUncertain,
    };
  }
  const scope: TaskScope = {
    projectId,
    seshId: string(input.seshId),
    planRevision: integer(input.planRevision),
    taskId: string(input.taskId),
  };
  const records = sqliteAcceptance(db);
  const sesh = records.sesh(scope);
  // Historical read does not require the current goal or an active Sesh.
  if (command === "verification.history" || command === "verification.events") {
    const historic = sqlitePlans(db).get(scope.seshId, scope.planRevision);
    if (
      !sesh ||
      sesh.projectId !== projectId ||
      !historic?.contract.tasks.some((t) => t.id === scope.taskId)
    )
      throw new CliError("not_found", "Historical task not found in project");
    if (command === "verification.history")
      return sqliteVerification(db)
        .history(projectId, "receipt", evidenceDigest(scope))
        .map((event) => event.payload);
    const after =
      input.afterSequence === undefined ? 0 : integer(input.afterSequence);
    const limit = input.limit === undefined ? 100 : integer(input.limit);
    if (limit < 1 || limit > 200)
      throw new CliError("invalid_input", "Cursor scan limit must be 1–200");
    return verificationTimeline(db, scope, after, limit);
  }
  const plan = records.latestPlan(scope.seshId);
  const task = plan?.contract.tasks.find((t) => t.id === scope.taskId);
  if (
    !sesh ||
    sesh.projectId !== projectId ||
    sesh.status !== "draft" ||
    plan?.revision !== scope.planRevision ||
    !task ||
    records.latestGoal(scope.seshId, task.goalId)?.revision !==
      task.goalRevision
  )
    throw new CliError(
      "stale_revision",
      "Current project, plan and goal revision required",
    );

  const artifacts = sqliteArtifacts(db, objects, clock, inspectRepository);
  const acceptance = acceptanceService(
    records,
    (principal) => principal === actor,
    clock,
  );
  const matches = (binding: ProofBinding) => {
    try {
      return acceptance.matchesProof(
        scope,
        binding.contract,
        binding.candidate,
        binding,
      );
    } catch (err) {
      if (err instanceof AcceptanceError) return false;
      throw err;
    }
  };
  const service = verificationService(
    sqliteVerification(db),
    randomUUID,
    clock,
    (principal, s) =>
      principal === actor && evidenceDigest(s) === evidenceDigest(scope),
    matches,
    (s, id, revision) =>
      evidenceDigest(s) === evidenceDigest(scope) &&
      task.goalId === id &&
      task.goalRevision === revision &&
      records.latestGoal(scope.seshId, id)?.revision === revision,
  );
  const nativeRuns = sqliteNativeRuns(db);
  /** The native run that produced a worktree of this exact task, if any. */
  const producedBy = (root: string) =>
    nativeRuns.list(projectId).find((run) => {
      const launch = run.launch as { worktreePath?: string };
      return (
        launch.worktreePath === root &&
        run.seshId === scope.seshId &&
        run.planRevision === scope.planRevision &&
        run.taskId === scope.taskId
      );
    });
  const inspect = (id: string, root: string) => {
    if (root === registered.canonicalRoot) {
      projects.inspect(id, root);
      return captureCandidateIdentity(id, root, inspectRepository);
    }
    // Otherwise only a worktree Flock made for this task can be a candidate.
    const run = producedBy(root);
    if (id !== projectId || !run)
      throw new CliError(
        "stale_revision",
        "Candidate is outside the registered project or invalid",
      );
    const { branch } = run.launch as { branch: string };
    projects.inspect(id, registered.canonicalRoot);
    const repository = inspectRepository(registered.canonicalRoot);
    return captureCandidateIdentity(id, root, (path) => {
      requireWorktree(registered.canonicalRoot, path, branch);
      return { ...repository, canonicalRoot: path, dirty: isDirty(path) };
    });
  };
  const put = (kind: string, content: unknown) =>
    artifacts.put(
      scope,
      {
        artifactId: string(input.artifactId),
        expectedRevision: integer(input.expectedRevision),
        kind,
        author: actor,
      },
      Buffer.from(evidenceJson(content)),
    );
  const load = (reference: ArtifactRef, kind: string): unknown => {
    const found = artifacts.open(
      scope,
      reference.artifactId,
      reference.revision,
    );
    if (
      found.revision.digest !== reference.digest ||
      found.revision.kind !== kind
    )
      throw new CliError(
        "stale_revision",
        "Artifact digest or kind does not match",
      );
    try {
      return JSON.parse(found.bytes.toString("utf8"));
    } catch {
      throw new CliError("invalid_input", "Expected JSON artifact");
    }
  };
  if (command === "candidate.capture") {
    if (input.runKey === undefined)
      return put(
        "verification.candidate",
        inspect(projectId, registered.canonicalRoot),
      );
    return put("verification.candidate", produced(string(input.runKey)));
  }
  /** Commit what a finished, successful run left, and identify it. */
  function produced(runKey: string): CandidateIdentity {
    const run = nativeRuns.get(projectId, runKey);
    if (
      !run ||
      run.seshId !== scope.seshId ||
      run.planRevision !== scope.planRevision ||
      run.taskId !== scope.taskId
    )
      throw new CliError("not_found", "Run not found for this task");
    const attempt = sqliteAttempts(db)
      .attempts(projectId, run.assignmentId)
      .at(-1);
    if (attempt?.state !== "succeeded")
      throw new CliError(
        "invalid_state",
        "Only the worktree of a successfully finished run can be a candidate",
      );
    const launch = run.launch as {
      worktreePath: string;
      branch: string;
      baseCommit: string;
      writeScope: readonly string[];
    };
    requireWorktree(
      registered!.canonicalRoot,
      launch.worktreePath,
      launch.branch,
    );
    // It may have been edited since the run was last observed.
    const allowed = launch.writeScope.map((path) => ({
      path,
      access: "write" as const,
    }));
    const outside = changedPaths(launch.worktreePath, launch.baseCommit).filter(
      (path) =>
        !allowed.length ||
        !scopesConflict([{ path, access: "write" }], allowed),
    );
    if (outside.length)
      throw new CliError(
        "invalid_state",
        "The worktree has changes outside the approved scope",
      );
    commitWorktree(
      registered!.canonicalRoot,
      launch.worktreePath,
      launch.branch,
      `flock: task ${scope.taskId} candidate`,
    );
    return inspect(projectId, launch.worktreePath);
  }
  if (command === "check.freeze") {
    trust(input);
    const verifierRoot = string(input.verifierRoot);
    const entry = string(input.entry);
    const expectedTests = uniqueNames(input.expectedTests);
    const timeoutMs = integer(input.timeoutMs);
    if (timeoutMs < 1 || timeoutMs > 60000)
      throw new CliError("invalid_input", "Invalid check timeout");
    const paths = array(input.paths, string);
    if (!paths.length || paths.length > 128)
      throw new CliError("invalid_input", "Invalid protected manifest");
    const baseline =
      input.baseline === undefined ? undefined : object(input.baseline);
    const executable = realpathSync(process.execPath);
    let check: FrozenCheck;
    try {
      check = {
        version: 1,
        executionMode: "trusted_fixture",
        verifierRoot,
        entry,
        executable,
        executableDigest: executableDigest(executable),
        timeoutMs,
        expectedTests,
        files: paths.map((path) => protectedFile(verifierRoot, path)),
        ...(baseline
          ? {
              baseline: {
                candidateDigest: ref(baseline.candidate).digest,
                failures: uniqueNames(baseline.failures),
              },
            }
          : {}),
      };
      if (baseline) load(ref(baseline.candidate), "verification.candidate");
      if (
        !verifyProtection(check, registered.canonicalRoot) ||
        check.baseline?.failures.some((n) => !expectedTests.includes(n))
      )
        throw new Error("Invalid check manifest");
    } catch (err) {
      if (err instanceof CliError) throw err;
      throw new CliError("invalid_input", "Protected fixture manifest refused");
    }
    return put("verification.check", check);
  }
  if (command === "repair.request")
    return verificationAction(() =>
      service.requestRepair(
        scope,
        string(input.failureReceipt),
        task.role,
        actor,
      ),
    );
  if (command === "feedback.open")
    return verificationAction(() =>
      service.openIssue(
        {
          scope,
          goalId: task.goalId,
          goalRevision: task.goalRevision,
          owner: task.role,
          expected: string(input.expected),
          actual: string(input.actual),
          reproduction: string(input.reproduction),
          failureReceipt: string(input.failureReceipt),
        },
        actor,
      ),
    );
  if (command === "feedback.close")
    return {
      eventId: verificationAction(() =>
        service.closeIssue(
          scope,
          string(input.issueId),
          string(input.passingReceipt),
          actor,
        ),
      ),
    };

  const candidateRef = ref(input.candidate);
  const raw = object(load(candidateRef, "verification.candidate"));
  const candidate: CandidateIdentity = {
    projectId: string(raw.projectId),
    canonicalRoot: string(raw.canonicalRoot),
    repositoryIdentity: string(raw.repositoryIdentity),
    head: string(raw.head),
    treeDigest: string(raw.treeDigest),
    dirty: boolean(raw.dirty),
  };
  if (
    candidate.projectId !== projectId ||
    (candidate.canonicalRoot !== registered.canonicalRoot &&
      !producedBy(candidate.canonicalRoot)) ||
    candidate.repositoryIdentity !== registered.repositoryIdentity ||
    evidenceDigest(candidate) !== candidateRef.digest
  )
    throw new CliError(
      "stale_revision",
      "Candidate is outside the registered project or invalid",
    );
  const contract = records.latest(scope);
  const evidence = () =>
    service.receipts(scope).map((r) => ({
      receiptId: r.id,
      status: r.status,
      criterionId: r.binding.criterionId,
      candidateDigest: r.candidateDigest,
    }));
  const draft = (
    result: ReturnType<typeof service.assess> | null,
    reason: string | null,
  ) => {
    const issues = verificationIssueSummary(db, scope);
    if (issues.length > 1000)
      throw new CliError("invalid_state", "Issue summary exceeds draft limit");
    return put("documentation.draft", {
      version: 1,
      state: "draft",
      scope,
      goalId: task.goalId,
      goalRevision: task.goalRevision,
      contract: contract
        ? { revision: contract.revision, digest: contract.digest }
        : null,
      candidate: candidateRef,
      gate: result,
      blocker: reason,
      releaseReady: !!result && service.releaseReady(scope, result),
      observedAt: clock().toISOString(),
      issues,
      evidence: evidence(),
      limitations: [
        "Trusted local operator and fixture only",
        "Native execution and independent review not established",
      ],
    });
  };
  if (
    command === "docs.propose" &&
    (!contract || records.approval(scope, contract)?.decision !== "approved")
  )
    return draft(null, "Exact acceptance contract requires approval");
  if (!contract || records.approval(scope, contract)?.decision !== "approved")
    throw new CliError(
      "needs_approval",
      "Exact acceptance contract requires approval",
    );
  const approved = () => {
    const latest = records.latest(scope);
    return (
      latest?.digest === contract.digest &&
      records.approval(scope, contract)?.decision === "approved"
    );
  };
  const frozen = (definition: ArtifactRef): FrozenCheck => {
    const check = object(load(definition, "verification.check"));
    const node = realpathSync(process.execPath);
    // Only the current pinned Node binary may run, even if an operator stored a crafted generic artifact.
    if (
      check.version !== 1 ||
      check.executionMode !== "trusted_fixture" ||
      check.executable !== node ||
      check.executableDigest !== executableDigest(node)
    )
      throw new CliError(
        "invalid_input",
        "Unsupported or changed check executable",
      );
    const timeoutMs = integer(check.timeoutMs);
    if (timeoutMs < 1 || timeoutMs > 60000)
      throw new CliError("invalid_input", "Invalid check timeout");
    const expectedTests = uniqueNames(check.expectedTests);
    const files = array(check.files, (value) => {
      const obj = object(value);
      return { path: string(obj.path), digest: string(obj.digest) };
    });
    if (
      !files.length ||
      files.length > 128 ||
      files.some((f) => !/^[a-f0-9]{64}$/.test(f.digest))
    )
      throw new CliError("invalid_input", "Invalid check manifest");
    const baseline =
      check.baseline === undefined ? undefined : object(check.baseline);
    const parsed: FrozenCheck = {
      version: 1,
      executionMode: "trusted_fixture",
      verifierRoot: string(check.verifierRoot),
      entry: string(check.entry),
      executable: node,
      executableDigest: string(check.executableDigest),
      timeoutMs,
      expectedTests,
      files,
      ...(baseline
        ? {
            baseline: {
              candidateDigest: string(baseline.candidateDigest),
              failures: uniqueNames(baseline.failures),
            },
          }
        : {}),
    };
    if (evidenceDigest(parsed) !== definition.digest)
      throw new CliError(
        "invalid_input",
        "Unsupported check definition fields",
      );
    return parsed;
  };
  if (command === "verification.run") {
    trust(input);
    requireNoUncertainty();
    const criterion = contract.criteria.find(
      (value) => value.id === string(input.criterionId),
    );
    if (!criterion) throw new CliError("not_found", "Criterion not found");
    const binding: ProofBinding = {
      scope,
      contract: { revision: contract.revision, digest: contract.digest },
      candidate: candidateRef,
      criterionId: criterion.id,
      check: criterion.check,
    };
    const receipt = runFrozenCheck({
      check: frozen(criterion.check.definition),
      binding,
      candidate,
      verifier: actor,
      inspect,
      authorize: (proof, principal) => principal === actor && matches(proof),
    });
    verificationAction(() => service.recordReceipt(receipt));
    return receipt;
  }
  const gate = () => {
    const observed = inspect(projectId, candidate.canonicalRoot);
    if (
      observed.dirty ||
      candidate.dirty ||
      evidenceDigest(observed) !== candidateRef.digest
    )
      throw new CliError(
        "stale_revision",
        "Release review requires the current clean candidate",
      );
    if (
      !approved() ||
      !contract.criteria.every((c) =>
        verifyProtection(frozen(c.check.definition), candidate.canonicalRoot),
      )
    )
      throw new CliError(
        "needs_approval",
        "Current approved protected checks are required",
      );
    requireNoUncertainty();
    return service.assess(
      contract,
      candidateRef,
      candidateRef.digest,
      approved,
    );
  };
  if (command === "verification.gate") {
    const result = gate();
    return {
      ...result,
      executionMode: "trusted_fixture",
      releaseReady: service.releaseReady(scope, result),
    };
  }
  if (command === "release.decide") {
    const result = gate();
    if (result.digest !== string(input.gateDigest))
      throw new CliError("stale_revision", "Gate evidence changed");
    const decision = choice(input.decision, ["approved", "declined"] as const);
    if (!result.ready)
      throw new CliError(
        "needs_approval",
        "Mandatory evidence gate is blocked",
      );
    const eventId = verificationAction(() =>
      service.decideRelease(scope, result, actor, decision, gate),
    );
    return {
      eventId,
      executionMode: "trusted_fixture",
      decision,
      gateDigest: result.digest,
      releaseReady: service.releaseReady(scope, gate()),
    };
  }
  // Durable draft only: no source documentation write or fabricated completion.
  let result: ReturnType<typeof service.assess>;
  try {
    result = gate();
  } catch (error) {
    if (error instanceof CliError) return draft(null, error.message);
    throw error;
  }
  return draft(result, null);
}
