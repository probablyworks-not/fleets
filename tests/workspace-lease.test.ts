import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { openStore, sqliteLeases } from "@flock/store";
import {
  createWorktree,
  isDirty,
  listWorktrees,
  removeWorktree,
  workspaceService,
  WorktreeError,
} from "@flock/integrations";
import type { Scope } from "@flock/domain";
import type { DatabaseSync } from "node:sqlite";

const bases: string[] = [];

after(async () => {
  for (const path of bases) await rm(path, { recursive: true, force: true });
});

function git(cwd: string, args: string[]): string {
  const result = spawnSync("/usr/bin/git", args, {
    cwd,
    encoding: "utf8",
    env: {
      PATH: "/usr/bin:/bin",
      LC_ALL: "C",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    },
  });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

/**
 * A disposable repository with a committed file, plus a sentinel file outside
 * the repository that nothing in this suite may touch.
 */
async function fixture() {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "flock-wt-")));
  bases.push(root);
  const repo = join(root, "repo");
  const trees = join(root, "trees");
  await mkdir(repo, { recursive: true });
  await mkdir(trees, { recursive: true });
  const sentinel = join(root, "SENTINEL.txt");
  await writeFile(sentinel, "do not touch\n");
  git(repo, ["init", "--quiet", "--initial-branch=main"]);
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(join(repo, "docs"), { recursive: true });
  await writeFile(join(repo, "src", "app.ts"), "export const a = 1;\n");
  await writeFile(join(repo, "docs", "readme.md"), "# docs\n");
  git(repo, ["add", "."]);
  git(repo, ["commit", "--quiet", "-m", "base"]);
  const head = git(repo, ["rev-parse", "HEAD"]).trim();
  return { root, repo, trees, sentinel, head };
}

function clockFrom(start: number): () => Date {
  let tick = start;
  return () => new Date((tick += 1000));
}

function ids(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    "/tmp/p",
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Workspace fixture", "2026-12-28T00:00:00.000Z");
}

async function harness() {
  const space = await fixture();
  const db = openStore(join(space.root, "store.db"));
  seed(db);
  const service = workspaceService(
    sqliteLeases(db),
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("lease"),
  );
  return { ...space, db, service };
}

const srcScope: Scope[] = [{ path: "src", access: "write" }];
const docsScope: Scope[] = [{ path: "docs", access: "write" }];

function acquireInput(
  space: Awaited<ReturnType<typeof fixture>>,
  name: string,
  scope: Scope[],
) {
  return {
    projectId: "p",
    seshId: "s",
    taskId: `task-${name}`,
    owner: name,
    scope,
    repoRoot: space.repo,
    worktreePath: join(space.trees, name),
    branch: `pods/${name}`,
    baseCommit: space.head,
    processIdentity: `pid-${name}:start`,
    ttlSeconds: 600,
  };
}

test("two disjoint writers each get a worktree and work in parallel", async () => {
  const space = await harness();
  const first = space.service.acquire(acquireInput(space, "alpha", srcScope));
  const second = space.service.acquire(acquireInput(space, "beta", docsScope));

  assert.equal(first.owner, "alpha");
  assert.equal(second.owner, "beta");
  assert.notEqual(first.fencingToken, second.fencingToken);
  assert.equal(space.service.active("p").length, 2);

  // Both worktrees are real, separate checkouts of the same repository.
  const paths = listWorktrees(space.repo).map((item) => item.path);
  assert.ok(paths.includes(join(space.trees, "alpha")));
  assert.ok(paths.includes(join(space.trees, "beta")));
  assert.equal(
    readFileSync(join(space.trees, "alpha", "src", "app.ts"), "utf8"),
    "export const a = 1;\n",
  );

  // A write in one does not appear in the other.
  await writeFile(
    join(space.trees, "alpha", "src", "app.ts"),
    "export const a = 2;\n",
  );
  assert.equal(
    readFileSync(join(space.trees, "beta", "src", "app.ts"), "utf8"),
    "export const a = 1;\n",
  );
  assert.equal(space.service.dirty(first), true);
  assert.equal(space.service.dirty(second), false);
});

test("overlapping write scope is refused and leaves no worktree", async () => {
  const space = await harness();
  space.service.acquire(acquireInput(space, "alpha", srcScope));

  for (const scope of [
    [{ path: "src", access: "write" }] as Scope[],
    // A child of a held path conflicts.
    [{ path: "src/deep", access: "write" }] as Scope[],
    // A reader of a written path conflicts.
    [{ path: "src", access: "read" }] as Scope[],
    // ASCII case aliases must not slip past, per BUG-005.
    [{ path: "SRC", access: "write" }] as Scope[],
  ]) {
    assert.throws(
      () => space.service.acquire(acquireInput(space, "rival", scope)),
      (error: WorktreeError) => error.code === "conflict",
    );
  }
  // A malformed scope is this boundary's own typed error, not a leaked
  // planning error, and the whole repository is not an expressible scope.
  for (const bad of [
    [{ path: ".", access: "write" }] as Scope[],
    [{ path: "../outside", access: "write" }] as Scope[],
    [{ path: "src/\u00e9", access: "write" }] as Scope[],
  ]) {
    assert.throws(
      () => space.service.acquire(acquireInput(space, "rival", bad)),
      (error: WorktreeError) =>
        error.name === "WorktreeError" && error.code === "invalid_input",
    );
  }

  assert.equal(space.service.active("p").length, 1);
  assert.equal(listWorktrees(space.repo).length, 2); // root plus alpha only

  // Two readers of the same path may share it.
  const readers = space.service.acquire({
    ...acquireInput(space, "reader", [{ path: "docs", access: "read" }]),
  });
  assert.equal(readers.owner, "reader");
});

test("a dirty worktree is preserved and the lease stays held", async () => {
  const space = await harness();
  const lease = space.service.acquire(acquireInput(space, "alpha", srcScope));
  const file = join(space.trees, "alpha", "src", "app.ts");
  await writeFile(file, "export const a = 99; // uncommitted\n");

  assert.throws(
    () =>
      space.service.release(
        "p",
        lease.leaseId,
        lease.fencingToken,
        space.repo,
        "done",
      ),
    (error: WorktreeError) => error.code === "dirty",
  );

  // The uncommitted change and the lease both survive the refusal.
  assert.equal(
    readFileSync(file, "utf8"),
    "export const a = 99; // uncommitted\n",
  );
  assert.equal(space.service.active("p").length, 1);

  // Abandoning releases ownership while leaving the work on disk.
  const abandoned = space.service.abandon(
    "p",
    lease.leaseId,
    lease.fencingToken,
    "preserving user work",
  );
  assert.equal(abandoned.releasedAt !== null, true);
  assert.equal(
    readFileSync(file, "utf8"),
    "export const a = 99; // uncommitted\n",
  );

  // A clean worktree releases normally and the directory is removed.
  const next = space.service.acquire(acquireInput(space, "beta", docsScope));
  const released = space.service.release(
    "p",
    next.leaseId,
    next.fencingToken,
    space.repo,
    "done",
  );
  assert.equal(released.releaseReason, "done");
  assert.equal(
    listWorktrees(space.repo).some(
      (item) => item.path === join(space.trees, "beta"),
    ),
    false,
  );
});

test("a stale fencing token cannot act even before expiry", async () => {
  const space = await harness();
  const lease = space.service.acquire(acquireInput(space, "alpha", srcScope));
  space.service.abandon("p", lease.leaseId, lease.fencingToken, "handover");
  const successor = space.service.acquire(
    acquireInput(space, "alpha2", srcScope),
  );
  assert.ok(successor.fencingToken > lease.fencingToken);

  // The superseded holder is refused although its lease had not expired.
  assert.throws(
    () => space.service.abandon("p", lease.leaseId, lease.fencingToken, "late"),
    (error: WorktreeError) => error.code === "conflict",
  );
  assert.throws(
    () =>
      space.service.release(
        "p",
        successor.leaseId,
        lease.fencingToken,
        space.repo,
        "wrong token",
      ),
    (error: WorktreeError) => error.code === "conflict",
  );

  // Authority needs the current token, the right process and an unexpired lease.
  assert.equal(
    space.service.authorizes(
      "p",
      successor.leaseId,
      successor.fencingToken,
      "pid-alpha2:start",
    ),
    true,
  );
  assert.equal(
    space.service.authorizes(
      "p",
      successor.leaseId,
      successor.fencingToken,
      "pid-other:start",
    ),
    false,
    "another process may not use this lease",
  );
  assert.equal(
    space.service.authorizes(
      "p",
      successor.leaseId,
      lease.fencingToken,
      "pid-alpha2:start",
    ),
    false,
  );
});

test("an expired lease does not by itself authorize work", async () => {
  const space = await fixture();
  const db = openStore(join(space.root, "store.db"));
  seed(db);
  let current = Date.UTC(2026, 11, 28);
  const service = workspaceService(
    sqliteLeases(db),
    () => new Date(current),
    ids("lease"),
  );
  const lease = service.acquire({
    ...acquireInput(space, "alpha", srcScope),
    ttlSeconds: 1,
  });
  assert.equal(
    service.authorizes(
      "p",
      lease.leaseId,
      lease.fencingToken,
      "pid-alpha:start",
    ),
    true,
  );

  current += 5000;
  assert.equal(
    service.authorizes(
      "p",
      lease.leaseId,
      lease.fencingToken,
      "pid-alpha:start",
    ),
    false,
    "an expired lease authorizes nothing",
  );
  // Expiry alone does not release it, so no one silently takes the scope over.
  assert.equal(service.active("p").length, 1);
  assert.throws(
    () => service.acquire(acquireInput(space, "rival", srcScope)),
    (error: WorktreeError) => error.code === "conflict",
  );
  db.close();
});

test("worktrees stay inside their own directory and never touch the sentinel", async () => {
  const space = await harness();
  const before = readFileSync(space.sentinel, "utf8");
  const lease = space.service.acquire(acquireInput(space, "alpha", srcScope));

  // A worktree may not be created inside the repository root.
  assert.throws(
    () =>
      createWorktree({
        repoRoot: space.repo,
        path: join(space.repo, "nested"),
        branch: "pods/nested",
        baseCommit: space.head,
      }),
    (error: WorktreeError) => error.code === "outside_scope",
  );
  // Nor may an argument smuggle in an option or a bad ref.
  for (const branch of ["--force", "pods/../escape", "pods/a b"]) {
    assert.throws(
      () =>
        createWorktree({
          repoRoot: space.repo,
          path: join(space.trees, "x"),
          branch,
          baseCommit: space.head,
        }),
      (error: WorktreeError) => error.code === "invalid_input",
    );
  }
  assert.throws(
    () =>
      createWorktree({
        repoRoot: space.repo,
        path: join(space.trees, "y"),
        branch: "pods/y",
        baseCommit: "HEAD",
      }),
    (error: WorktreeError) => error.code === "invalid_input",
  );

  // The repository root is never removable as a worktree.
  assert.throws(
    () => removeWorktree(space.repo, space.repo),
    (error: WorktreeError) => error.code === "outside_scope",
  );
  // A directory that is not a worktree of this repository is refused.
  assert.throws(
    () => removeWorktree(space.repo, space.root),
    (error: WorktreeError) => error.code === "not_found",
  );

  space.service.release(
    "p",
    lease.leaseId,
    lease.fencingToken,
    space.repo,
    "done",
  );
  assert.equal(readFileSync(space.sentinel, "utf8"), before);
});

test("ownership and lease history survive a restart and are retained", async () => {
  const space = await harness();
  const lease = space.service.acquire(acquireInput(space, "alpha", srcScope));
  const path = join(space.root, "store.db");
  space.db.close();

  const reopened = openStore(path);
  const store = sqliteLeases(reopened);
  const recovered = store.get("p", lease.leaseId);
  assert.equal(recovered?.owner, "alpha");
  assert.equal(recovered?.fencingToken, lease.fencingToken);
  assert.deepEqual(recovered?.scope, srcScope);
  assert.equal(store.active("p").length, 1);

  // A second process sees the live claim and is refused the same scope.
  const second = workspaceService(
    store,
    clockFrom(Date.UTC(2026, 11, 29)),
    ids("other"),
  );
  assert.throws(
    () => second.acquire(acquireInput(space, "rival", srcScope)),
    (error: WorktreeError) => error.code === "conflict",
  );

  // Lease history is evidence and cannot be deleted or rewritten.
  assert.throws(
    () => reopened.prepare("DELETE FROM workspace_leases").run(),
    /retained/,
  );
  assert.throws(
    () =>
      reopened.prepare("UPDATE workspace_leases SET fencing_token = 99").run(),
    /immutable/,
  );
  reopened.close();
});

test("a failed worktree creation does not leave the scope held", async () => {
  const space = await harness();
  // The branch already exists, so Git refuses to create the worktree.
  git(space.repo, ["branch", "pods/alpha"]);
  assert.throws(
    () => space.service.acquire(acquireInput(space, "alpha", srcScope)),
    (error: WorktreeError) => error.code === "unavailable",
  );
  assert.equal(
    space.service.active("p").length,
    0,
    "the claim is released when its worktree never appeared",
  );

  // The scope is free for the next owner.
  const retry = space.service.acquire({
    ...acquireInput(space, "alpha", srcScope),
    branch: "pods/alpha-2",
  });
  assert.equal(retry.owner, "alpha");
  assert.equal(isDirty(retry.worktreePath), false);
});
