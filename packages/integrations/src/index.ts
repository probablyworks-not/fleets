import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { ProjectError } from "@flock/domain";
import type { RepositoryObservation } from "@flock/domain";

function git(root: string, args: string[]): string {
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
      ...args,
    ],
    {
      cwd: root,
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
      timeout: 5_000,
    },
  );
  if (result.status !== 0 || result.error) {
    throw new ProjectError(
      "repo_unavailable",
      "Local Git inspection did not complete",
    );
  }
  return result.stdout;
}

function identity(root: string): string {
  try {
    if (realpathSync(root) !== root) {
      throw new ProjectError(
        "outside_scope",
        "Repository path contains a symlink or alias",
      );
    }
    const directory = lstatSync(root, { bigint: true });
    const gitDir = lstatSync(join(root, ".git"), { bigint: true });
    const config = lstatSync(join(root, ".git", "config"), { bigint: true });
    const commonDir = lstatSync(join(root, ".git", "commondir"), {
      throwIfNoEntry: false,
    });
    if (
      !directory.isDirectory() ||
      !gitDir.isDirectory() ||
      !config.isFile() ||
      commonDir
    ) {
      throw new ProjectError(
        "wrong_repo",
        "Expected a repository root with local Git metadata",
      );
    }
    return [
      directory.dev,
      directory.ino,
      directory.birthtimeNs,
      gitDir.dev,
      gitDir.ino,
      gitDir.birthtimeNs,
    ].join(":");
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError(
      "wrong_repo",
      "Repository root or Git metadata is unavailable",
    );
  }
}

function safeOrigin(raw: string): string | null {
  if (!raw || /[\p{Cc}\s]/u.test(raw)) return null;
  if (!raw.includes("://")) {
    const scp = /^(?:[^@/:]+@)?([\w.-]+):([^?#]+)$/.exec(raw);
    return scp ? `ssh://${scp[1]}/${scp[2].replace(/^\/+/, "")}` : null;
  }
  try {
    const url = new URL(raw);
    if (
      !["https:", "http:", "ssh:", "git:"].includes(url.protocol) ||
      !url.hostname
    )
      return null;
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return null;
  }
}

export function inspectRepository(root: string): RepositoryObservation {
  if (!isAbsolute(root) || resolve(root) !== root || root.includes("\0")) {
    throw new ProjectError(
      "outside_scope",
      "Use an absolute canonical repository root",
    );
  }
  const repositoryIdentity = identity(root);
  const keys = git(root, [
    "config",
    "--file",
    join(root, ".git", "config"),
    "--no-includes",
    "--null",
    "--name-only",
    "--list",
  ]);
  if (
    keys
      .split("\0")
      .some((key) =>
        /^(include\.|includeif\.|filter\.|extensions\.worktreeconfig$|core\.worktree$|extensions\.partialclone$|remote\..*\.promisor$)/i.test(
          key,
        ),
      )
  ) {
    throw new ProjectError(
      "unsupported_repo",
      "Repository uses unsupported Git configuration",
    );
  }
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  if (top !== root + "\n") {
    throw new ProjectError(
      "wrong_repo",
      "Requested path is not the Git worktree root",
    );
  }
  const index = git(root, ["ls-files", "-v", "--stage", "-z"]).split("\0");
  if (index.some((entry) => entry.slice(2).startsWith("160000 "))) {
    throw new ProjectError(
      "unsupported_repo",
      "Repositories with indexed submodules are not supported",
    );
  }
  const origin = keys.split("\0").includes("remote.origin.url")
    ? git(root, [
        "config",
        "--file",
        join(root, ".git", "config"),
        "--no-includes",
        "--null",
        "--get",
        "remote.origin.url",
      ])
    : "";
  // A clean policy must fail closed when index flags hide worktree changes.
  const dirty =
    index.some((entry) => /^[a-zS] /.test(entry)) ||
    git(root, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=normal",
    ]) !== "";
  if (identity(root) !== repositoryIdentity) {
    throw new ProjectError(
      "wrong_repo",
      "Repository changed during inspection",
    );
  }
  return {
    canonicalRoot: root,
    repositoryIdentity,
    origin: safeOrigin(origin.split("\0")[0]),
    dirty,
  };
}

export * from "./worktree.ts";
export * from "./workspace.ts";
export * from "./build.ts";
export * from "./checks.ts";
export * from "./serial-integration.ts";
export { funesEvidence, parseFunesOneline } from "./funes.ts";
export * from "./atlas.ts";

/** Paths Git tracks, so ignored and untracked files are never offered. */
export function trackedFiles(root: string): string[] {
  return git(root, ["ls-files", "-z"]).split("\0").filter(Boolean);
}
