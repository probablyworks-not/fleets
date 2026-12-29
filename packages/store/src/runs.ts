import type {
  DispatchState,
  RunCheckpoint,
  RunRecord,
  RunStage,
  RunStore,
} from "@flock/runtime";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { immediateTransaction } from "./transaction.ts";

type Row = Record<string, SQLOutputValue>;

const stages: readonly RunStage[] = [
  "pending",
  "dispatched",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
];

const dispatchStates: readonly DispatchState[] = [
  "intended",
  "confirmed",
  "uncertain",
];

export function decodeRun(row: Row): RunRecord {
  const {
    project_id,
    run_id,
    sesh_id,
    plan_revision,
    task_id,
    run_key,
    workflow,
    intent_fingerprint,
    scheduler_namespace,
    scheduler_version,
    external_run_id,
    dispatch_state,
    stage,
    step,
    checkpoint_seq,
    observed_at,
    created_at,
    updated_at,
    cancel_uncertain,
    dispatch_epoch,
    dispatch_claim,
  } = row;
  if (
    typeof project_id !== "string" ||
    typeof run_id !== "string" ||
    typeof sesh_id !== "string" ||
    typeof plan_revision !== "number" ||
    !Number.isSafeInteger(plan_revision) ||
    typeof task_id !== "string" ||
    typeof run_key !== "string" ||
    typeof workflow !== "string" ||
    typeof intent_fingerprint !== "string" ||
    typeof scheduler_namespace !== "string" ||
    typeof scheduler_version !== "string" ||
    (external_run_id !== null && typeof external_run_id !== "string") ||
    !dispatchStates.includes(dispatch_state as DispatchState) ||
    !stages.includes(stage as RunStage) ||
    (step !== null && typeof step !== "string") ||
    typeof checkpoint_seq !== "number" ||
    !Number.isSafeInteger(checkpoint_seq) ||
    typeof observed_at !== "string" ||
    typeof created_at !== "string" ||
    typeof updated_at !== "string" ||
    typeof dispatch_epoch !== "number" ||
    !Number.isSafeInteger(dispatch_epoch) ||
    dispatch_epoch < 0 ||
    (dispatch_claim !== null && typeof dispatch_claim !== "string") ||
    (cancel_uncertain !== 0 && cancel_uncertain !== 1)
  ) {
    throw new Error("Invalid stored run record");
  }
  return {
    projectId: project_id,
    runId: run_id,
    seshId: sesh_id,
    planRevision: plan_revision,
    taskId: task_id,
    runKey: run_key,
    workflow,
    intentFingerprint: intent_fingerprint,
    scheduler: {
      namespace: scheduler_namespace,
      version: scheduler_version,
    },
    externalRunId: external_run_id,
    dispatchState: dispatch_state as DispatchState,
    dispatchEpoch: dispatch_epoch,
    dispatchClaim: dispatch_claim,
    cancelUncertain: cancel_uncertain === 1,
    checkpoint: {
      stage: stage as RunStage,
      step,
      sequence: checkpoint_seq,
      observedAt: observed_at,
    },
    createdAt: created_at,
    updatedAt: updated_at,
  };
}

export function sqliteRuns(db: DatabaseSync): RunStore {
  const insert = db.prepare(`
    INSERT INTO runs (
      project_id, run_id, sesh_id, plan_revision, task_id, run_key, workflow,
      intent_fingerprint, scheduler_namespace, scheduler_version,
      external_run_id, dispatch_state, stage, step, checkpoint_seq,
      observed_at, created_at, updated_at, dispatch_epoch, dispatch_claim
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const byKey = db.prepare(
    "SELECT * FROM runs WHERE project_id = ? AND run_key = ?",
  );
  const byId = db.prepare(
    "SELECT * FROM runs WHERE project_id = ? AND run_id = ?",
  );
  const bindRun = db.prepare(`
    UPDATE runs SET external_run_id = ?, dispatch_state = ?, updated_at = ?,
      dispatch_claim = NULL, dispatch_epoch = dispatch_epoch + 1
    WHERE project_id = ? AND run_id = ?
  `);
  const uncertain = db.prepare(`
    UPDATE runs SET dispatch_state = 'uncertain', updated_at = ?
    WHERE project_id = ? AND run_id = ? AND external_run_id IS NULL
  `);
  const claim = db.prepare(`
    UPDATE runs SET dispatch_claim = ?, dispatch_epoch = dispatch_epoch + 1,
      updated_at = ?
    WHERE project_id = ? AND run_id = ? AND dispatch_epoch = ?
      AND dispatch_claim IS NULL AND external_run_id IS NULL
  `);
  const releaseClaim = db.prepare(`
    UPDATE runs SET dispatch_claim = NULL, dispatch_epoch = dispatch_epoch + 1,
      updated_at = ?
    WHERE project_id = ? AND run_id = ? AND dispatch_claim = ?
  `);
  const clear = db.prepare(`
    UPDATE runs SET dispatch_state = 'intended', updated_at = ?,
      dispatch_epoch = dispatch_epoch + 1
    WHERE project_id = ? AND run_id = ? AND external_run_id IS NULL
      AND dispatch_claim IS NULL AND dispatch_epoch = ?
  `);
  const cancelFlag = db.prepare(`
    UPDATE runs SET cancel_uncertain = ?, updated_at = ?
    WHERE project_id = ? AND run_id = ?
  `);
  // The guard keeps a late or duplicated observation from rewinding the run.
  const advanceRun = db.prepare(`
    UPDATE runs SET stage = ?, step = ?, checkpoint_seq = ?, observed_at = ?,
      updated_at = ?
    WHERE project_id = ? AND run_id = ? AND ? > checkpoint_seq
  `);

  return {
    transaction<T>(work: () => T): T {
      return immediateTransaction(db, work);
    },
    find(projectId, runKey) {
      const row = byKey.get(projectId, runKey);
      return row && decodeRun(row);
    },
    get(projectId, runId) {
      const row = byId.get(projectId, runId);
      return row && decodeRun(row);
    },
    insertIntent(run) {
      insert.run(
        run.projectId,
        run.runId,
        run.seshId,
        run.planRevision,
        run.taskId,
        run.runKey,
        run.workflow,
        run.intentFingerprint,
        run.scheduler.namespace,
        run.scheduler.version,
        run.dispatchState,
        run.checkpoint.stage,
        run.checkpoint.step,
        run.checkpoint.sequence,
        run.checkpoint.observedAt,
        run.createdAt,
        run.updatedAt,
        run.dispatchEpoch,
        run.dispatchClaim,
      );
    },
    bind(projectId, runId, externalRunId, dispatchState, updatedAt) {
      bindRun.run(externalRunId, dispatchState, updatedAt, projectId, runId);
    },
    claimDispatch(projectId, runId, expectedEpoch, claimId, updatedAt) {
      return (
        claim.run(claimId, updatedAt, projectId, runId, expectedEpoch)
          .changes === 1
      );
    },
    releaseDispatchClaim(projectId, runId, claimId, updatedAt) {
      releaseClaim.run(updatedAt, projectId, runId, claimId);
    },
    markUncertain(projectId, runId, updatedAt) {
      uncertain.run(updatedAt, projectId, runId);
    },
    clearDispatch(projectId, runId, expectedEpoch, updatedAt) {
      return (
        clear.run(updatedAt, projectId, runId, expectedEpoch).changes === 1
      );
    },
    setCancelUncertain(projectId, runId, uncertain, updatedAt) {
      cancelFlag.run(uncertain ? 1 : 0, updatedAt, projectId, runId);
    },
    advance(
      projectId: string,
      runId: string,
      checkpoint: RunCheckpoint,
      updatedAt: string,
    ): boolean {
      return (
        advanceRun.run(
          checkpoint.stage,
          checkpoint.step,
          checkpoint.sequence,
          checkpoint.observedAt,
          updatedAt,
          projectId,
          runId,
          checkpoint.sequence,
        ).changes === 1
      );
    },
  };
}
