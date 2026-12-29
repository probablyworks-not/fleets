import { scopesConflict, type Scope } from "@flock/domain";
import {
  createWorktree,
  isDirty,
  removeWorktree,
  WorktreeError,
} from "./worktree.ts";

/**
 * Ownership of a repository worktree. One writer holds a scope at a time;
 * disjoint writers may work in parallel. A lease carries a fencing token so a
 * holder that has been superseded cannot still act, which is why an expiry
 * alone is never treated as permission to take over.
 */
export type WorkspaceLease = Readonly<{
  projectId: string;
  leaseId: string;
  seshId: string;
  taskId: string;
  owner: string;
  scope: readonly Scope[];
  worktreePath: string;
  branch: string;
  baseCommit: string;
  fencingToken: number;
  /** Identity of the process that holds it, as pid and start marker. */
  processIdentity: string;
  acquiredAt: string;
  expiresAt: string;
  releasedAt: string | null;
  releaseReason: string | null;
}>;

export interface LeaseStore {
  transaction<T>(work: () => T): T;
  active(projectId: string): WorkspaceLease[];
  get(projectId: string, leaseId: string): WorkspaceLease | undefined;
  nextToken(projectId: string): number;
  insert(lease: WorkspaceLease): void;
  release(
    projectId: string,
    leaseId: string,
    releasedAt: string,
    reason: string,
  ): void;
}

export type AcquireInput = Readonly<{
  projectId: string;
  seshId: string;
  taskId: string;
  owner: string;
  scope: readonly Scope[];
  repoRoot: string;
  worktreePath: string;
  branch: string;
  baseCommit: string;
  processIdentity: string;
  /** Lease lifetime in whole seconds. */
  ttlSeconds: number;
}>;

export function workspaceService(
  store: LeaseStore,
  clock: () => Date,
  createId: () => string,
) {
  function requireCurrent(
    projectId: string,
    leaseId: string,
    fencingToken: number,
  ): WorkspaceLease {
    const lease = store.get(projectId, leaseId);
    if (!lease) throw new WorktreeError("not_found", "No such lease");
    if (lease.releasedAt) {
      throw new WorktreeError("conflict", "Lease was already released");
    }
    // The token, not the clock, decides authority. A stale holder is refused
    // even while its lease looks unexpired.
    if (lease.fencingToken !== fencingToken) {
      throw new WorktreeError("conflict", "Stale fencing token");
    }
    return lease;
  }

  return {
    /**
     * Take ownership of a scope and create its worktree. Overlapping write
     * scope is refused; disjoint scopes proceed in parallel. The lease is
     * recorded before the worktree exists, so a crash leaves a visible claim
     * rather than an unowned directory.
     */
    acquire(input: AcquireInput): WorkspaceLease {
      if (
        !Number.isSafeInteger(input.ttlSeconds) ||
        input.ttlSeconds < 1 ||
        input.ttlSeconds > 86_400
      ) {
        throw new WorktreeError("invalid_input", "Expected a 1s to 24h TTL");
      }
      if (!input.owner || !input.processIdentity) {
        throw new WorktreeError(
          "invalid_input",
          "A lease needs an owner and a process identity",
        );
      }
      const now = clock();
      const lease = store.transaction((): WorkspaceLease => {
        for (const held of store.active(input.projectId)) {
          let conflict: boolean;
          try {
            conflict = scopesConflict(held.scope, input.scope);
          } catch (error) {
            // A malformed scope is this boundary's invalid input, not a leaked
            // planning error.
            throw new WorktreeError(
              "invalid_input",
              `Invalid write scope: ${(error as Error).message}`,
            );
          }
          if (conflict) {
            throw new WorktreeError(
              "conflict",
              `Scope overlaps the active lease held by ${held.owner}`,
            );
          }
        }
        const candidate: WorkspaceLease = {
          projectId: input.projectId,
          leaseId: createId(),
          seshId: input.seshId,
          taskId: input.taskId,
          owner: input.owner,
          scope: input.scope,
          worktreePath: input.worktreePath,
          branch: input.branch,
          baseCommit: input.baseCommit,
          fencingToken: store.nextToken(input.projectId),
          processIdentity: input.processIdentity,
          acquiredAt: now.toISOString(),
          expiresAt: new Date(
            now.getTime() + input.ttlSeconds * 1000,
          ).toISOString(),
          releasedAt: null,
          releaseReason: null,
        };
        store.insert(candidate);
        return candidate;
      });

      try {
        createWorktree({
          repoRoot: input.repoRoot,
          path: input.worktreePath,
          branch: input.branch,
          baseCommit: input.baseCommit,
        });
      } catch (error) {
        // The claim is recorded, so release it rather than leaving it held.
        store.release(
          input.projectId,
          lease.leaseId,
          clock().toISOString(),
          "worktree creation failed",
        );
        throw error;
      }
      return lease;
    },

    /**
     * Give up ownership. Uncommitted work is preserved: a dirty worktree is
     * refused and the lease stays held, so a cancel never destroys changes the
     * user or an agent has not committed.
     */
    release(
      projectId: string,
      leaseId: string,
      fencingToken: number,
      repoRoot: string,
      reason: string,
    ): WorkspaceLease {
      const lease = requireCurrent(projectId, leaseId, fencingToken);
      removeWorktree(repoRoot, lease.worktreePath);
      store.release(projectId, leaseId, clock().toISOString(), reason);
      const released = store.get(projectId, leaseId);
      if (!released) throw new WorktreeError("not_found", "Lease vanished");
      return released;
    },

    /**
     * Release a lease without touching the filesystem, for a worktree whose
     * work must survive. The directory and its changes are left in place.
     */
    abandon(
      projectId: string,
      leaseId: string,
      fencingToken: number,
      reason: string,
    ): WorkspaceLease {
      requireCurrent(projectId, leaseId, fencingToken);
      store.release(projectId, leaseId, clock().toISOString(), reason);
      const released = store.get(projectId, leaseId);
      if (!released) throw new WorktreeError("not_found", "Lease vanished");
      return released;
    },

    /** Whether the lease still authorizes work right now. */
    authorizes(
      projectId: string,
      leaseId: string,
      fencingToken: number,
      processIdentity: string,
    ): boolean {
      const lease = store.get(projectId, leaseId);
      return (
        !!lease &&
        !lease.releasedAt &&
        lease.fencingToken === fencingToken &&
        lease.processIdentity === processIdentity &&
        lease.expiresAt > clock().toISOString()
      );
    },

    dirty(leaseOrPath: WorkspaceLease | string): boolean {
      return isDirty(
        typeof leaseOrPath === "string"
          ? leaseOrPath
          : leaseOrPath.worktreePath,
      );
    },

    active(projectId: string): WorkspaceLease[] {
      return store.active(projectId);
    },
  };
}
