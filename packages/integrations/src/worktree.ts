import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

export type WorktreeErrorCode =
  | "invalid_input"
  | "outside_scope"
  | "conflict"
  | "dirty"
  | "not_found"
  | "unavailable";

export class WorktreeError extends Error {
  readonly code: WorktreeErrorCode;
  constructor(code: WorktreeErrorCode, message: string) {
    super(message);
    this.name = "WorktreeError";
    this.code = code;
  }
}

export type WorktreeObservation = Readonly<{
  path: string;
  branch: string | null;
  head: string | null;
  dirty: boolean;
}>;

const commitPattern = /^[0-9a-f]{40}$/;
// A deliberately narrow branch grammar. Nothing here may start with a dash or
// carry a Git refspec character, so no argument can turn into an option.
const branchPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;

function validBranch(branch: string): boolean {
  // Git would reject some of these itself, but the boundary must not depend on
  // the tool it is guarding: no traversal segment, no empty or dot-edged part.
  return (
    branchPattern.test(branch) &&
    !branch.endsWith("/") &&
    !branch.endsWith(".lock") &&
    branch
      .split("/")
      .every(
        (part) =>
          part.length > 0 &&
          part !== "." &&
          part !== ".." &&
          !part.startsWith(".") &&
          !part.endsWith("."),
      )
  );
}

/**
 * Runs Git with an explicit argv, a scoped cwd and a minimal environment.
 * Local configuration, hooks and prompts are disabled so repository content
 * cannot influence the command, and output and time are bounded.
 */
function git(cwd: string, args: readonly string[]): string {
  if (args.some((arg) => typeof arg !== "string" || arg.includes("\0"))) {
    throw new WorktreeError("invalid_input", "Invalid Git argument");
  }
  const result = spawnSync(
    "/usr/bin/git",
    [
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.excludesFile=/dev/null",
      "-c",
      "core.attributesFile=/dev/null",
      "-c",
      "protocol.allow=never",
      ...args,
    ],
    {
      cwd,
      env: {
        PATH: "/usr/bin:/bin",
        LC_ALL: "C",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        GIT_NO_LAZY_FETCH: "1",
      },
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      timeout: 15_000,
    },
  );
  if (result.error || result.status !== 0) {
    throw new WorktreeError(
      "unavailable",
      `Git did not complete: ${(result.stderr || "").trim().slice(0, 200)}`,
    );
  }
  return result.stdout;
}

function canonicalDirectory(path: string, what: string): string {
  if (!isAbsolute(path) || resolve(path) !== path || path.includes("\0")) {
    throw new WorktreeError(
      "invalid_input",
      `Use an absolute canonical ${what}`,
    );
  }
  let real: string;
  try {
    real = realpathSync(path);
  } catch {
    throw new WorktreeError("not_found", `${what} does not exist`);
  }
  if (real !== path) {
    throw new WorktreeError(
      "outside_scope",
      `${what} resolves through a symlink`,
    );
  }
  if (!lstatSync(path).isDirectory()) {
    throw new WorktreeError("invalid_input", `${what} is not a directory`);
  }
  return real;
}

/** True when the tree has staged, unstaged, hidden-index or untracked work. */
export function isDirty(worktree: string): boolean {
  const index = git(worktree, ["ls-files", "-v", "--stage", "-z"]).split("\0");
  // Hidden index flags must not mask a modified file; this is BUG-004's lesson.
  if (index.some((entry) => /^[a-zS] /.test(entry))) return true;
  return (
    git(worktree, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=normal",
    ]) !== ""
  );
}

export function listWorktrees(repoRoot: string): WorktreeObservation[] {
  const root = canonicalDirectory(repoRoot, "repository root");
  const out = git(root, ["worktree", "list", "--porcelain", "-z"]);
  const observations: WorktreeObservation[] = [];
  let current: { path?: string; branch?: string | null; head?: string } = {};
  for (const field of out.split("\0")) {
    if (field === "") {
      if (current.path) {
        observations.push({
          path: current.path,
          branch: current.branch ?? null,
          head: current.head ?? null,
          dirty: false,
        });
      }
      current = {};
      continue;
    }
    if (field.startsWith("worktree ")) current.path = field.slice(9);
    else if (field.startsWith("HEAD ")) current.head = field.slice(5);
    else if (field.startsWith("branch "))
      current.branch = field.slice(7).replace(/^refs\/heads\//, "");
    else if (field === "detached") current.branch = null;
  }
  if (current.path) {
    observations.push({
      path: current.path,
      branch: current.branch ?? null,
      head: current.head ?? null,
      dirty: false,
    });
  }
  return observations;
}

export type CreateWorktreeInput = Readonly<{
  repoRoot: string;
  /** Directory to create. Its parent must already exist and be canonical. */
  path: string;
  branch: string;
  baseCommit: string;
}>;

/**
 * Creates a linked worktree on a new branch. The path must be outside the
 * repository root, so a worktree can never nest inside the user's checkout.
 */
export function createWorktree(input: CreateWorktreeInput): string {
  const root = canonicalDirectory(input.repoRoot, "repository root");
  if (!validBranch(input.branch)) {
    throw new WorktreeError("invalid_input", "Invalid worktree branch name");
  }
  if (!commitPattern.test(input.baseCommit)) {
    throw new WorktreeError("invalid_input", "Expected a full base commit");
  }
  if (
    !isAbsolute(input.path) ||
    resolve(input.path) !== input.path ||
    input.path.includes("\0")
  ) {
    throw new WorktreeError(
      "invalid_input",
      "Use an absolute canonical worktree path",
    );
  }
  if (input.path === root || input.path.startsWith(root + "/")) {
    throw new WorktreeError(
      "outside_scope",
      "A worktree may not be created inside the repository root",
    );
  }
  if (lstatSync(input.path, { throwIfNoEntry: false })) {
    throw new WorktreeError("conflict", "Worktree path already exists");
  }
  const parent = canonicalDirectory(
    input.path.slice(0, input.path.lastIndexOf("/")) || "/",
    "worktree parent",
  );
  git(root, [
    "worktree",
    "add",
    "--quiet",
    "-b",
    input.branch,
    "--",
    join(parent, input.path.slice(input.path.lastIndexOf("/") + 1)),
    input.baseCommit,
  ]);
  return input.path;
}

/**
 * Removes a worktree Pods created. Uncommitted work is never discarded: a
 * dirty tree is refused so the user's changes survive, and the caller must
 * resolve it deliberately.
 */
export function removeWorktree(repoRoot: string, path: string): void {
  const root = canonicalDirectory(repoRoot, "repository root");
  const target = canonicalDirectory(path, "worktree path");
  if (target === root) {
    throw new WorktreeError(
      "outside_scope",
      "The repository root is not a removable worktree",
    );
  }
  const known = listWorktrees(root).some(
    (observation) => observation.path === target,
  );
  if (!known) {
    throw new WorktreeError("not_found", "Not a worktree of this repository");
  }
  if (isDirty(target)) {
    throw new WorktreeError(
      "dirty",
      "Worktree has uncommitted work and was preserved",
    );
  }
  git(root, ["worktree", "remove", "--", target]);
}

/** Whether a commit holds that path, so a worktree made from it would too. */
export function commitHasPath(
  repoRoot: string,
  commit: string,
  path: string,
): boolean {
  const root = canonicalDirectory(repoRoot, "repository root");
  if (!commitPattern.test(commit)) {
    throw new WorktreeError("invalid_input", "Expected a full base commit");
  }
  return git(root, ["ls-tree", "-z", "--name-only", commit, "--", path]) !== "";
}

/**
 * The path only if this repository still lists it on that branch and its own
 * Git pointer still leads back here. An agent that rewrote the pointer would
 * otherwise redirect every command run inside it.
 */
export function requireWorktree(
  repoRoot: string,
  path: string,
  branch: string,
): string {
  const root = canonicalDirectory(repoRoot, "repository root");
  const target = canonicalDirectory(path, "worktree path");
  const listed = listWorktrees(root).some(
    (entry) => entry.path === target && entry.branch === branch,
  );
  if (!listed || target === root) {
    throw new WorktreeError("not_found", "Not that worktree of the repository");
  }
  const common = git(target, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]).trim();
  if (common !== join(root, ".git")) {
    throw new WorktreeError(
      "outside_scope",
      "The worktree no longer belongs to the repository",
    );
  }
  return target;
}

/**
 * Records everything in a Flock worktree as a commit on its own branch, so a
 * check runs against exactly identified bytes. Ignored files would not be part
 * of that commit yet could still decide a check, so their presence refuses it.
 * No hook runs and nothing is signed.
 */
export function commitWorktree(
  repoRoot: string,
  path: string,
  branch: string,
  message: string,
): string {
  const target = requireWorktree(repoRoot, path, branch);
  if (
    git(target, [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "-z",
    ]) !== ""
  ) {
    throw new WorktreeError(
      "dirty",
      "The worktree holds ignored files that a commit would not capture",
    );
  }
  if (isDirty(target)) {
    git(target, ["add", "--all"]);
    git(target, [
      "-c",
      "user.name=Flock",
      "-c",
      "user.email=flock@localhost.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "--no-verify",
      "-m",
      message,
    ]);
  }
  // A hidden index flag keeps a change out of the commit (BUG-004).
  if (isDirty(target)) {
    throw new WorktreeError(
      "dirty",
      "The worktree could not be fully captured",
    );
  }
  return git(target, ["rev-parse", "HEAD"]).trim();
}

/** True when `ancestor` is in the history of `descendant`, or is it. */
export function isAncestor(
  repoRoot: string,
  ancestor: string,
  descendant: string,
): boolean {
  const root = canonicalDirectory(repoRoot, "repository root");
  if (!commitPattern.test(ancestor) || !commitPattern.test(descendant)) {
    throw new WorktreeError("invalid_input", "Expected full commits");
  }
  return git(root, ["merge-base", ancestor, descendant]).trim() === ancestor;
}

/** Tracked and unignored files of a checkout, relative to its root. */
export function listFiles(worktree: string): string[] {
  const root = canonicalDirectory(worktree, "worktree path");
  return git(root, [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "-z",
  ])
    .split("\0")
    .filter(Boolean)
    .sort();
}

export function currentCommit(repoRoot: string): string {
  const root = canonicalDirectory(repoRoot, "repository root");
  return git(root, ["rev-parse", "HEAD"]).trim();
}

/**
 * Every path that differs from the base commit, whether committed, staged,
 * unstaged or untracked. A rename reports both names.
 */
export function changedPaths(worktree: string, baseCommit: string): string[] {
  const root = canonicalDirectory(worktree, "worktree path");
  if (!commitPattern.test(baseCommit)) {
    throw new WorktreeError("invalid_input", "Expected a full base commit");
  }
  const split = (out: string) => out.split("\0").filter(Boolean);
  return [
    ...new Set([
      ...split(
        git(root, [
          "diff",
          "--no-renames",
          "--no-ext-diff",
          "--no-textconv",
          "--name-only",
          "-z",
          baseCommit,
          "--",
        ]),
      ),
      ...split(git(root, ["ls-files", "--others", "-z"])),
      // A hidden index flag makes diff skip the file, so report it (BUG-004).
      ...split(git(root, ["ls-files", "-v", "-z"]))
        .filter((entry) => /^[a-zS] /.test(entry))
        .map((entry) => entry.slice(2)),
    ]),
  ].sort();
}
