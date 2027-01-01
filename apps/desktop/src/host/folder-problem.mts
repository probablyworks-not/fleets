import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const elsewhere =
  "This folder keeps its Git data elsewhere, as a submodule does. Choose a folder with its own .git directory.";

/** The nearest folder at or above `from` that has a .git entry. */
function gitFolder(from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    // A Git home directory (dotfiles) is not the project someone meant.
    if (dir !== from && dir === homedir()) return;
    if (lstatSync(join(dir, ".git"), { throwIfNoEntry: false })) return dir;
    if (dir === dirname(dir)) return;
  }
}

/** The main project folder of a linked worktree, or nothing for other .git files. */
function worktreeMain(dir: string): string | undefined {
  const pointer = /^gitdir: (.+)/.exec(
    readFileSync(join(dir, ".git"), "utf8"),
  )?.[1];
  if (!pointer) return;
  return /^(.+)\/\.git\/worktrees\/[^/]+$/.exec(resolve(dir, pointer))?.[1];
}

/**
 * Why a chosen folder cannot be a saved project, or null when it can.
 * Messages name folders only, never full paths.
 */
export function folderProblem(root: string): string | null {
  try {
    if (realpathSync(root) !== root)
      return "This path goes through a shortcut or symlink. Choose the real folder.";
    if (!lstatSync(root).isDirectory()) return "Drop a folder.";
    const found = gitFolder(root);
    if (!found)
      return "This folder has no Git. Set up Git in it and make a first commit, then choose it again.";
    const entry = lstatSync(join(found, ".git"));
    if (entry.isFile()) {
      const main = worktreeMain(found);
      return main
        ? `This folder is in a Git worktree. Choose the main project folder “${basename(main)}” instead.`
        : elsewhere;
    }
    if (!entry.isDirectory()) return elsewhere;
    return found === root
      ? null
      : `This folder is inside the Git project “${basename(found)}”. Choose “${basename(found)}” instead.`;
  } catch {
    return "Pods could not read this folder. Check that it exists and that you have access.";
  }
}
