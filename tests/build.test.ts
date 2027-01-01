import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  BuildError,
  captureCandidateIdentity,
  executableDigest,
  inspectRepository,
  runProfileDigest,
  runProfileService,
  type CandidateIdentity,
  type ProfileRun,
  type RunProfile,
} from "@flock/integrations";

const candidate: CandidateIdentity = {
  projectId: "project-a",
  canonicalRoot: "",
  repositoryIdentity: "repo-inode-1",
  head: "a".repeat(40),
  treeDigest: "b".repeat(64),
  dirty: false,
};

async function fixture() {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "flock-build-")));
  const current = { ...candidate, canonicalRoot: root };
  const draft: RunProfile = {
    contractVersion: 1,
    revision: 1,
    profileId: "dev-server",
    projectId: current.projectId,
    canonicalRoot: root,
    repositoryIdentity: current.repositoryIdentity,
    cwd: root,
    command: realpathSync(process.execPath),
    executableDigest: executableDigest(realpathSync(process.execPath)),
    args: ["-e", "setTimeout(() => {}, 60000)"],
    env: {},
    candidate: current,
    approval: {
      approvalId: "approval-1",
      actor: "local-owner",
      approvedAt: "2026-12-28T00:00:00.000Z",
      profileDigest: "0".repeat(64),
    },
  };
  const profile: RunProfile = {
    ...draft,
    approval: {
      ...draft.approval,
      profileDigest: runProfileDigest(draft),
    },
  };
  return {
    root,
    current,
    profile,
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function approvedWithArgs(
  profile: RunProfile,
  args: readonly string[],
): RunProfile {
  const draft: RunProfile = {
    ...profile,
    args,
    approval: { ...profile.approval, profileDigest: "0".repeat(64) },
  };
  return {
    ...draft,
    approval: {
      ...draft.approval,
      profileDigest: runProfileDigest(draft),
    },
  };
}

test("an approved profile starts, reports its candidate and stops only its owned process", async () => {
  const f = await fixture();
  try {
    const service = runProfileService([f.profile], () => f.current);
    const started = await service.start("run-1", f.profile.profileId);
    assert.equal(started.state, "running");
    assert.equal(started.health, "process_alive");
    assert.equal(started.candidate.treeDigest, f.current.treeDigest);
    assert.match(started.processIdentity, new RegExp(`^${started.pid}:`));
    assert.equal(service.status("run-1").checkpoint.sequence, 1);

    const stopped = await service.stop("run-1");
    assert.equal(stopped.state, "exited");
    assert.equal(stopped.health, "process_exited");
    assert.equal(stopped.checkpoint.sequence, 2);
    assert.equal(stopped.checkpoint.signal, "SIGTERM");
  } finally {
    await f.close();
  }
});

test("a changed candidate or wrong repository never starts the approved command", async () => {
  const f = await fixture();
  try {
    const changed = runProfileService([f.profile], () => ({
      ...f.current,
      treeDigest: "c".repeat(64),
    }));
    await assert.rejects(
      () => changed.start("run-stale", f.profile.profileId),
      (error: BuildError) => error.code === "stale_candidate",
    );

    const foreign = runProfileService([f.profile], () => ({
      ...f.current,
      repositoryIdentity: "another-repository",
    }));
    await assert.rejects(
      () => foreign.start("run-foreign", f.profile.profileId),
      (error: BuildError) => error.code === "wrong_project",
    );
  } finally {
    await f.close();
  }
});

/**
 * Polls until the run reaches `state`, or throws once the deadline passes.
 * Replaces a fixed sleep: the test asserts the same thing, it just stops
 * guessing how long the operating system needs to reap a child process.
 */
async function waitForState(
  service: { status: (runId: string) => ProfileRun },
  runId: string,
  state: ProfileRun["state"],
  timeoutMs = 5000,
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const status = service.status(runId);
    if (status.state === state) return status;
    if (Date.now() >= deadline) {
      throw new Error(
        `run ${runId} was ${status.state}, not ${state}, after ${timeoutMs} ms`,
      );
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}

test("a profile process that exits at launch retains its terminal checkpoint", async () => {
  const f = await fixture();
  try {
    const service = runProfileService(
      [approvedWithArgs(f.profile, ["-e", "process.exit(0)"])],
      () => f.current,
    );
    await service.start("run-fast-exit", f.profile.profileId);
    // BUG-035: this waited a fixed 50 ms for the child to exit and then asserted
    // it had. Under concurrent load it had not, so the suite failed roughly one
    // run in five, clustered. Waiting for the observed state instead removes the
    // timing assumption without weakening the assertion: the deadline only
    // bounds how long a genuine failure takes to report.
    const status = await waitForState(service, "run-fast-exit", "exited");
    assert.equal(status.state, "exited");
    assert.equal(status.health, "process_exited");
    assert.equal(status.checkpoint.exitCode, 0);
    assert.equal(status.checkpoint.sequence, 2);
  } finally {
    await f.close();
  }
});

test("profile input is explicit, bounded and cannot pass secret-shaped environment keys", async () => {
  const f = await fixture();
  try {
    assert.throws(
      () =>
        runProfileService(
          [{ ...f.profile, env: { API_TOKEN: "never" } }],
          () => f.current,
        ),
      (error: BuildError) => error.code === "invalid_profile",
    );
    assert.throws(
      () =>
        runProfileService(
          [{ ...f.profile, args: ["-e", "process.exit(0)"] }],
          () => f.current,
        ),
      (error: BuildError) => error.code === "invalid_profile",
    );
    const service = runProfileService([f.profile], () => f.current);
    await assert.rejects(
      () => service.stop("unowned-run"),
      (error: BuildError) => error.code === "not_found",
    );
  } finally {
    await f.close();
  }
});

test("candidate capture pins the exact Git tree and flags local changes", async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "flock-candidate-")));
  const env = {
    PATH: "/usr/bin:/bin",
    LC_ALL: "C",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args: string[]) => {
    const result = spawnSync("/usr/bin/git", args, {
      cwd: root,
      env,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  try {
    git(["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(root, "app.js"), "process.exit(0);\n");
    git(["add", "app.js"]);
    git([
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "base",
    ]);

    const clean = captureCandidateIdentity(
      "project-a",
      root,
      inspectRepository,
    );
    assert.equal(clean.dirty, false);
    assert.match(clean.treeDigest, /^[a-f0-9]{64}$/);

    await writeFile(join(root, "app.js"), "process.exit(1);\n");
    const trackedChange = captureCandidateIdentity(
      "project-a",
      root,
      inspectRepository,
    );
    assert.equal(trackedChange.dirty, true);
    assert.notEqual(trackedChange.treeDigest, clean.treeDigest);

    await writeFile(join(root, "notes.txt"), "untracked candidate bytes\n");
    const untrackedChange = captureCandidateIdentity(
      "project-a",
      root,
      inspectRepository,
    );
    assert.equal(untrackedChange.dirty, true);
    assert.notEqual(untrackedChange.treeDigest, trackedChange.treeDigest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("BUG-090 a checkout with no commit yet is refused with its own reason", async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "flock-unborn-")));
  const git = (args: string[]) =>
    spawnSync("/usr/bin/git", args, {
      cwd: root,
      env: {
        PATH: "/usr/bin:/bin",
        LC_ALL: "C",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
      encoding: "utf8",
    });
  try {
    assert.equal(git(["init", "--quiet", "--initial-branch=main"]).status, 0);
    await writeFile(join(root, "app.js"), "process.exit(0);\n");
    assert.equal(git(["add", "app.js"]).status, 0);

    // Staged but never committed: `rev-parse HEAD` fails here, and before
    // BUG-090 that became "Git candidate inspection did not complete".
    assert.throws(
      () => captureCandidateIdentity("project-a", root, inspectRepository),
      (error: BuildError) =>
        error instanceof BuildError &&
        error.code === "stale_candidate" &&
        /no commit yet/.test(error.message) &&
        /Make a first commit/.test(error.message),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("BUG-021 profile cwd allows a nested directory and refuses an outside sibling", async () => {
  const f = await fixture();
  const sibling = realpathSync(await mkdtemp(join(tmpdir(), "flock-outside-")));
  try {
    const { mkdir } = await import("node:fs/promises");
    const nested = join(f.root, "src");
    await mkdir(nested);
    const profileAt = (cwd: string): RunProfile => {
      const draft = { ...f.profile, cwd };
      return {
        ...draft,
        approval: { ...draft.approval, profileDigest: runProfileDigest(draft) },
      };
    };
    assert.throws(
      () => runProfileService([profileAt(sibling)], () => f.current),
      { code: "invalid_profile" },
    );
    const service = runProfileService([profileAt(nested)], () => f.current);
    await service.start("nested", f.profile.profileId);
    await service.stop("nested");
  } finally {
    await f.close();
    await rm(sibling, { recursive: true, force: true });
  }
});

test("BUG-022 concurrent start calls reserve one run ID before spawning", async () => {
  const f = await fixture();
  try {
    const service = runProfileService([f.profile], () => f.current);
    const first = service.start("same", f.profile.profileId);
    await assert.rejects(() => service.start("same", f.profile.profileId), {
      code: "duplicate_run",
    });
    await first;
    assert.equal((await service.stop("same")).state, "exited");
  } finally {
    await f.close();
  }
});
