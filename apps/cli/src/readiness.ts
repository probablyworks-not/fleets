/**
 * Whether a task's produced work is proven right now. Derived from the current
 * worktree bytes, the approved checks and their receipts, so anything that has
 * changed since makes it false again. Nothing is stored.
 */
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ArtifactRef } from "@flock/domain";
import {
  sqliteAcceptance,
  sqliteArtifacts,
  sqliteAttempts,
  sqliteNativeRuns,
} from "@flock/store";
import { inspectRepository } from "@flock/integrations";
import { CliError } from "./inputs.ts";
import { verificationDispatch } from "./verification.ts";

export type VerifiedTask = Readonly<{
  taskId: string;
  runKey: string;
  head: string;
  candidate: ArtifactRef;
}>;

export type ReadinessContext = Readonly<{
  db: DatabaseSync;
  stateDirectory: string;
  actor: string;
  projectId: string;
  seshId: string;
  planRevision: number;
}>;

export function verifiedTask(
  context: ReadinessContext,
  taskId: string,
  seen: ReadonlySet<string> = new Set(),
): VerifiedTask | null {
  const { db, stateDirectory, actor, projectId, seshId, planRevision } =
    context;
  const plan = sqliteAcceptance(db).latestPlan(seshId);
  const task = plan?.contract.tasks.find((entry) => entry.id === taskId);
  if (plan?.revision !== planRevision || !task || seen.has(taskId)) return null;

  const dependencies: VerifiedTask[] = [];
  for (const id of task.dependsOn) {
    const found = verifiedTask(context, id, new Set([...seen, taskId]));
    if (!found) return null;
    dependencies.push(found);
  }

  const attempts = sqliteAttempts(db);
  const nativeRuns = sqliteNativeRuns(db);
  // Newest first: a repair supersedes what it repaired.
  const run = nativeRuns
    .list(projectId)
    .find(
      (entry) =>
        entry.seshId === seshId &&
        entry.planRevision === planRevision &&
        entry.taskId === taskId &&
        attempts.attempts(projectId, entry.assignmentId).at(-1)?.state ===
          "succeeded",
    );
  if (!run) return null;
  const launch = run.launch as {
    worktreePath: string;
    dependencies?: readonly { taskId: string; head: string }[];
  };
  // Work built on a dependency that has since changed is stale.
  if (
    dependencies.some(
      (dependency) =>
        launch.dependencies?.find((d) => d.taskId === dependency.taskId)
          ?.head !== dependency.head,
    )
  )
    return null;
  // A reviewer's checks passing is not the reviewer agreeing.
  if (
    task.role === "reviewer" &&
    nativeRuns
      .events(projectId, run.runKey)
      .filter((event) => event.type === "review.verdict")
      .map((event) => (event.payload as { verdict?: string }).verdict)
      .at(-1) !== "accept"
  )
    return null;

  const objects = join(stateDirectory, "objects");
  const scope = { projectId, seshId, planRevision, taskId };
  const receipts = verificationDispatch(
    db,
    objects,
    actor,
    "verification.history",
    scope,
  ) as readonly { binding: { candidate: ArtifactRef } }[];
  const artifacts = sqliteArtifacts(
    db,
    objects,
    () => new Date(),
    inspectRepository,
  );
  const tried = new Set<string>();
  for (const { binding } of [...receipts].reverse()) {
    const candidate = binding.candidate;
    const id = `${candidate.artifactId}@${candidate.revision}`;
    if (tried.has(id)) continue;
    tried.add(id);
    const content = JSON.parse(
      artifacts
        .open({ projectId, seshId }, candidate.artifactId, candidate.revision)
        .bytes.toString("utf8"),
    ) as { canonicalRoot?: string; head?: string };
    if (content.canonicalRoot !== launch.worktreePath || !content.head)
      continue;
    try {
      const gate = verificationDispatch(
        db,
        objects,
        actor,
        "verification.gate",
        { ...scope, candidate },
      ) as { ready: boolean };
      if (gate.ready)
        return { taskId, runKey: run.runKey, head: content.head, candidate };
    } catch (error) {
      // Stale, tampered or unapproved: not proven.
      if (!(error instanceof CliError)) throw error;
    }
  }
  return null;
}
