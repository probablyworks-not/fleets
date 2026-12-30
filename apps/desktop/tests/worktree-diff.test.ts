import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readWorktreeDiff } from "../src/host/worktree-diff.mts";
test("launch-scoped diff reads actual Git changes, refuses foreign/symlink roots and bounds large output", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-diff-real-")));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const worktree = join(state, "worktrees", "one");
  mkdirSync(worktree, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("/usr/bin/git", ["-C", worktree, ...args], {
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
    });
  git("init", "-q", "--template=");
  writeFileSync(join(worktree, "fixture.txt"), "before\n");
  git("add", "fixture.txt");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@invalid",
    "commit",
    "-qm",
    "baseline",
  );
  const head = git("rev-parse", "HEAD").trim();
  writeFileSync(join(worktree, "fixture.txt"), "after\n");
  const diff = await readWorktreeDiff(state, worktree, head);
  assert.match(diff.text, /-before/);
  assert.match(diff.text, /\+after/);
  assert.equal(diff.summaryOnly, false);
  assert.match(diff.digest, /^[a-f0-9]{64}$/);
  await assert.rejects(readWorktreeDiff(state, state, head), /outside/);
  symlinkSync(worktree, join(state, "worktrees", "alias"));
  await assert.rejects(
    readWorktreeDiff(state, join(state, "worktrees", "alias"), head),
    /outside/,
  );
  writeFileSync(join(worktree, "fixture.txt"), "long line\n".repeat(6000));
  const big = await readWorktreeDiff(state, worktree, head);
  assert.equal(big.summaryOnly, true);
  assert.equal(big.text, "");
});
