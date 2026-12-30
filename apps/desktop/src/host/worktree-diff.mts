import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
export type WorktreeDiff = {
  baseCommit: string;
  text: string;
  summaryOnly: boolean;
  reason: string | null;
  digest: string;
};
import { createHash } from "node:crypto";
const execute = promisify(execFile);
export async function readWorktreeDiff(
  state: string,
  worktree: string,
  baseCommit: string,
): Promise<WorktreeDiff> {
  const allowed = join(realpathSync(state), "worktrees");
  if (
    !/^[a-f0-9]{40,64}$/.test(baseCommit) ||
    !worktree.startsWith(allowed + "/") ||
    realpathSync(worktree) !== worktree ||
    realpathSync(allowed) !== allowed
  )
    throw Error("Worktree is outside the launch scope");
  const args = [
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.hooksPath=/dev/null",
    "-C",
    worktree,
  ];
  const env = {
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_OPTIONAL_LOCKS: "0",
    TZ: "UTC",
  };
  const top = await execute(
    "/usr/bin/git",
    [...args, "rev-parse", "--show-toplevel"],
    { env, timeout: 5000, encoding: "utf8", maxBuffer: 8192 },
  );
  if (top.stdout.trim() !== worktree) throw Error("Wrong worktree identity");
  try {
    const { stdout } = await execute(
      "/usr/bin/git",
      [
        ...args,
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--unified=3",
        baseCommit,
        "--",
      ],
      { env, timeout: 10000, encoding: "utf8", maxBuffer: 256 * 1024 },
    );
    const tooLarge =
      Buffer.byteLength(stdout) > 64 * 1024 || stdout.split("\n").length > 5000;
    return {
      baseCommit,
      text: tooLarge ? "" : stdout,
      summaryOnly: tooLarge,
      reason: tooLarge
        ? "Diff exceeds the 64 KiB / 5,000-line viewer limit."
        : null,
      digest: createHash("sha256").update(stdout).digest("hex"),
    };
  } catch (error) {
    if (
      (error as { code?: string }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
    )
      return {
        baseCommit,
        text: "",
        summaryOnly: true,
        reason: "Diff exceeds the bounded host output limit.",
        digest: "",
      };
    throw error;
  }
}
