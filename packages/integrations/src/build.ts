import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

export type CandidateIdentity = Readonly<{
  projectId: string;
  canonicalRoot: string;
  repositoryIdentity: string;
  head: string;
  treeDigest: string;
  dirty: boolean;
}>;

export type RunProfile = Readonly<{
  contractVersion: 1;
  revision: number;
  profileId: string;
  projectId: string;
  canonicalRoot: string;
  repositoryIdentity: string;
  cwd: string;
  command: string;
  executableDigest: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  candidate: CandidateIdentity;
  approval: Readonly<{
    approvalId: string;
    actor: string;
    approvedAt: string;
    profileDigest: string;
  }>;
}>;

export type ProfileRunState = "starting" | "running" | "stopping" | "exited";

export type ProfileRun = Readonly<{
  runId: string;
  profileId: string;
  profileDigest: string;
  candidate: CandidateIdentity;
  processIdentity: string;
  pid: number;
  state: ProfileRunState;
  health: "process_alive" | "process_exited" | "unknown";
  checkpoint: Readonly<{
    sequence: number;
    observedAt: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
  }>;
}>;

export type BuildErrorCode =
  | "invalid_profile"
  | "wrong_project"
  | "stale_candidate"
  | "duplicate_run"
  | "not_found"
  | "process_start_failed"
  | "process_stop_uncertain";

export class BuildError extends Error {
  readonly code: BuildErrorCode;
  constructor(code: BuildErrorCode, message: string) {
    super(message);
    this.name = "BuildError";
    this.code = code;
  }
}

export type CandidateInspector = (
  projectId: string,
  canonicalRoot: string,
) => CandidateIdentity;

export type RepositoryObserver = (canonicalRoot: string) => Readonly<{
  canonicalRoot: string;
  repositoryIdentity: string;
  dirty: boolean;
}>;

type OwnedRun = {
  profile: RunProfile;
  process: ChildProcess;
  record: ProfileRun;
};

const envKey = /^[A-Z_][A-Z0-9_]{0,63}$/;
const sha256 = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40,64}$/;

function canonicalDirectory(value: string): boolean {
  try {
    return (
      isAbsolute(value) &&
      resolve(value) === value &&
      realpathSync(value) === value &&
      lstatSync(value).isDirectory()
    );
  } catch {
    return false;
  }
}

export function runProfileDigest(profile: RunProfile): string {
  const serialized = JSON.stringify({
    contractVersion: profile.contractVersion,
    revision: profile.revision,
    profileId: profile.profileId,
    projectId: profile.projectId,
    canonicalRoot: profile.canonicalRoot,
    repositoryIdentity: profile.repositoryIdentity,
    cwd: profile.cwd,
    command: profile.command,
    executableDigest: profile.executableDigest,
    args: [...profile.args],
    env: Object.fromEntries(
      Object.entries(profile.env).sort(([a], [b]) => a.localeCompare(b)),
    ),
    candidate: profile.candidate,
  });
  return createHash("sha256").update(serialized).digest("hex");
}

function cloneProfile(profile: RunProfile): RunProfile {
  return Object.freeze({
    ...profile,
    args: Object.freeze([...profile.args]),
    env: Object.freeze({ ...profile.env }),
    candidate: Object.freeze({ ...profile.candidate }),
    approval: Object.freeze({ ...profile.approval }),
  });
}

export function executableDigest(command: string): string {
  try {
    if (
      !isAbsolute(command) ||
      resolve(command) !== command ||
      realpathSync(command) !== command ||
      !lstatSync(command).isFile()
    ) {
      throw new Error("non-canonical executable");
    }
    return createHash("sha256").update(readFileSync(command)).digest("hex");
  } catch {
    throw new BuildError(
      "invalid_profile",
      "Profile executable must be a canonical local file",
    );
  }
}

function validateProfile(profile: RunProfile): void {
  if (
    profile.contractVersion !== 1 ||
    !Number.isSafeInteger(profile.revision) ||
    profile.revision < 1 ||
    !profile.profileId ||
    !profile.projectId ||
    !profile.repositoryIdentity ||
    !canonicalDirectory(profile.canonicalRoot) ||
    !canonicalDirectory(profile.cwd) ||
    (profile.cwd !== profile.canonicalRoot &&
      (relative(profile.canonicalRoot, profile.cwd) === ".." ||
        relative(profile.canonicalRoot, profile.cwd).startsWith("../") ||
        isAbsolute(relative(profile.canonicalRoot, profile.cwd)))) ||
    !isAbsolute(profile.command) ||
    profile.command.includes("\0") ||
    !sha256.test(profile.executableDigest) ||
    !Array.isArray(profile.args) ||
    profile.args.length > 128 ||
    profile.args.some(
      (arg) =>
        typeof arg !== "string" || arg.includes("\0") || arg.length > 4096,
    )
  ) {
    throw new BuildError(
      "invalid_profile",
      "Run profile fields are invalid or outside the registered root",
    );
  }
  if (executableDigest(profile.command) !== profile.executableDigest) {
    throw new BuildError(
      "invalid_profile",
      "Profile executable digest does not match its file",
    );
  }
  if (
    profile.candidate.projectId !== profile.projectId ||
    profile.candidate.canonicalRoot !== profile.canonicalRoot ||
    profile.candidate.repositoryIdentity !== profile.repositoryIdentity ||
    !commit.test(profile.candidate.head) ||
    !sha256.test(profile.candidate.treeDigest) ||
    typeof profile.candidate.dirty !== "boolean"
  ) {
    throw new BuildError(
      "invalid_profile",
      "Run profile candidate identity is malformed",
    );
  }
  if (
    !profile.env ||
    typeof profile.env !== "object" ||
    Array.isArray(profile.env)
  ) {
    throw new BuildError(
      "invalid_profile",
      "Run profile needs an explicit environment map",
    );
  }
  for (const [key, value] of Object.entries(profile.env)) {
    if (
      !envKey.test(key) ||
      /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY)/i.test(key) ||
      typeof value !== "string" ||
      value.includes("\0") ||
      value.length > 4096
    ) {
      throw new BuildError(
        "invalid_profile",
        `Run profile environment key ${key} is not allowed`,
      );
    }
  }
  if (
    !profile.approval ||
    typeof profile.approval.approvalId !== "string" ||
    profile.approval.approvalId.length === 0 ||
    typeof profile.approval.actor !== "string" ||
    profile.approval.actor.length === 0 ||
    !Number.isFinite(Date.parse(profile.approval.approvedAt)) ||
    !sha256.test(profile.approval.profileDigest) ||
    profile.approval.profileDigest !== runProfileDigest(profile)
  ) {
    throw new BuildError(
      "invalid_profile",
      "Run profile approval does not match its frozen content",
    );
  }
}

function sameCandidate(a: CandidateIdentity, b: CandidateIdentity): boolean {
  return (
    a.projectId === b.projectId &&
    a.canonicalRoot === b.canonicalRoot &&
    a.repositoryIdentity === b.repositoryIdentity &&
    a.head === b.head &&
    a.treeDigest === b.treeDigest &&
    a.dirty === b.dirty
  );
}

function gitRun(root: string, args: readonly string[]) {
  return spawnSync(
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
      encoding: "buffer",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 5_000,
    },
  );
}

/**
 * HEAD as a commit, or undefined when the branch has no commit yet.
 *
 * BUG-090: `rev-parse HEAD` fails with exit 128 on an unborn branch, which
 * gitBytes can only report as a generic inspection failure, so a project that
 * was initialised but never committed looked like a broken install. With
 * `--verify --quiet` an unborn branch is exit 1 and no output, which is
 * distinguishable from any other Git failure, and the caller can be told what
 * to do about it.
 */
function headCommit(root: string): string | undefined {
  const result = gitRun(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD^{commit}",
  ]);
  if (!result.error && result.status === 1 && !result.stdout?.length)
    return undefined;
  if (result.error || result.status !== 0 || !result.stdout)
    throw new BuildError(
      "stale_candidate",
      "Git candidate inspection did not complete",
    );
  return result.stdout.toString("utf8").trim();
}

function gitBytes(root: string, args: readonly string[]): Buffer {
  const result = gitRun(root, args);
  if (result.error || result.status !== 0 || !result.stdout) {
    throw new BuildError(
      "stale_candidate",
      "Git candidate inspection did not complete",
    );
  }
  return result.stdout;
}

function appendPart(
  hash: ReturnType<typeof createHash>,
  value: Buffer | string,
): void {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(bytes.length));
  hash.update(length).update(bytes);
}

function untrackedBytes(
  root: string,
  relativePath: string,
): { mode: number; bytes: Buffer } {
  const path = resolve(root, relativePath);
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) {
    return {
      mode: stat.mode,
      bytes: Buffer.from(readlinkSync(path), "utf8"),
    };
  }
  if (!stat.isFile()) {
    throw new BuildError("stale_candidate", "Unsupported untracked file type");
  }
  let descriptor: number;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    throw new BuildError(
      "stale_candidate",
      "Untracked file changed during capture",
    );
  }
  try {
    const opened = fstatSync(descriptor);
    if (
      !opened.isFile() ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino
    ) {
      throw new BuildError(
        "stale_candidate",
        "Untracked file changed during capture",
      );
    }
    return { mode: opened.mode, bytes: readFileSync(descriptor) };
  } finally {
    closeSync(descriptor);
  }
}

/** Capture HEAD, tracked changes and non-ignored untracked file bytes locally. */
export function captureCandidateIdentity(
  projectId: string,
  canonicalRoot: string,
  observeRepository: RepositoryObserver,
): CandidateIdentity {
  const before = observeRepository(canonicalRoot);
  if (before.canonicalRoot !== canonicalRoot) {
    throw new BuildError(
      "wrong_project",
      "Repository observer returned another checkout",
    );
  }
  const headBefore = headCommit(canonicalRoot);
  if (headBefore === undefined) {
    throw new BuildError(
      "stale_candidate",
      "This checkout has no commit yet, so there is no base to pin the work to. Make a first commit, then try again",
    );
  }
  if (!commit.test(headBefore)) {
    throw new BuildError(
      "stale_candidate",
      "Checkout has no supported committed base",
    );
  }
  const trackedDiff = gitBytes(canonicalRoot, [
    "diff",
    "--binary",
    "HEAD",
    "--",
  ]);
  const index = gitBytes(canonicalRoot, ["ls-files", "-v", "--stage", "-z"]);
  const untracked = gitBytes(canonicalRoot, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ])
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .sort();

  const tree = createHash("sha256");
  const untrackedSnapshot: Array<{
    path: string;
    mode: number;
    bytes: Buffer;
  }> = [];
  appendPart(tree, headBefore);
  appendPart(tree, trackedDiff);
  appendPart(tree, index);
  for (const relativePath of untracked) {
    if (
      relativePath.startsWith("/") ||
      relativePath.split("/").some((part) => part === ".." || part === "")
    ) {
      throw new BuildError(
        "stale_candidate",
        "Git returned an unsafe untracked path",
      );
    }
    const path = resolve(canonicalRoot, relativePath);
    if (relative(canonicalRoot, path).startsWith("..")) {
      throw new BuildError(
        "stale_candidate",
        "Untracked path escaped the registered root",
      );
    }
    const { mode, bytes } = untrackedBytes(canonicalRoot, relativePath);
    appendPart(tree, relativePath);
    appendPart(tree, String(mode));
    appendPart(tree, bytes);
    untrackedSnapshot.push({ path: relativePath, mode, bytes });
  }

  const trackedDiffAfter = gitBytes(canonicalRoot, [
    "diff",
    "--binary",
    "HEAD",
    "--",
  ]);
  const indexAfter = gitBytes(canonicalRoot, [
    "ls-files",
    "-v",
    "--stage",
    "-z",
  ]);
  const untrackedAfter = gitBytes(canonicalRoot, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ])
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .sort();
  const untrackedUnchanged = untrackedSnapshot.every(
    ({ path, mode, bytes }) => {
      const current = untrackedBytes(canonicalRoot, path);
      return current.mode === mode && current.bytes.equals(bytes);
    },
  );
  // Same probe as before the capture: a branch that became unborn mid-capture
  // is a changed checkout, not a failed inspection.
  const headAfter = headCommit(canonicalRoot);
  const after = observeRepository(canonicalRoot);
  if (
    headAfter !== headBefore ||
    before.repositoryIdentity !== after.repositoryIdentity ||
    before.dirty !== after.dirty ||
    !trackedDiff.equals(trackedDiffAfter) ||
    !index.equals(indexAfter) ||
    untracked.join("\0") !== untrackedAfter.join("\0") ||
    !untrackedUnchanged
  ) {
    throw new BuildError(
      "stale_candidate",
      "Checkout changed during candidate capture",
    );
  }
  return {
    projectId,
    canonicalRoot,
    repositoryIdentity: before.repositoryIdentity,
    head: headBefore,
    treeDigest: tree.digest("hex"),
    dirty: before.dirty,
  };
}

/** Runs only frozen profiles supplied by the trusted local configuration. */
export function runProfileService(
  profiles: readonly RunProfile[],
  inspectCandidate: CandidateInspector,
  clock: () => Date = () => new Date(),
) {
  const approved = new Map<string, RunProfile>();
  for (const raw of profiles) {
    validateProfile(raw);
    if (approved.has(raw.profileId)) {
      throw new BuildError("invalid_profile", "Run profile IDs must be unique");
    }
    approved.set(raw.profileId, cloneProfile(raw));
  }
  const owned = new Map<string, OwnedRun>();
  const pending = new Set<string>();

  function snapshot(run: OwnedRun): ProfileRun {
    return run.record;
  }

  return {
    async start(runId: string, profileId: string): Promise<ProfileRun> {
      if (!runId || runId.length > 200) {
        throw new BuildError("invalid_profile", "Run ID is invalid");
      }
      if (owned.has(runId) || pending.has(runId)) {
        throw new BuildError(
          "duplicate_run",
          "Run ID is already owned by this manager",
        );
      }
      const profile = approved.get(profileId);
      if (!profile)
        throw new BuildError("not_found", "No approved run profile");
      const candidate = inspectCandidate(
        profile.projectId,
        profile.canonicalRoot,
      );
      if (
        candidate.projectId !== profile.projectId ||
        candidate.canonicalRoot !== profile.canonicalRoot ||
        candidate.repositoryIdentity !== profile.repositoryIdentity
      ) {
        throw new BuildError(
          "wrong_project",
          "Current repository identity differs from the approved profile",
        );
      }
      if (!sameCandidate(candidate, profile.candidate)) {
        throw new BuildError(
          "stale_candidate",
          "Current checkout differs from the approved candidate",
        );
      }
      if (executableDigest(profile.command) !== profile.executableDigest) {
        throw new BuildError(
          "invalid_profile",
          "Approved executable changed after profile approval",
        );
      }

      pending.add(runId);
      let child: ChildProcess;
      try {
        child = spawn(profile.command, [...profile.args], {
          cwd: profile.cwd,
          env: { ...profile.env },
          shell: false,
          detached: false,
          windowsHide: true,
          stdio: "ignore",
        });
      } catch {
        pending.delete(runId);
        throw new BuildError(
          "process_start_failed",
          "Approved process could not be started",
        );
      }
      let run: OwnedRun | undefined;
      let earlyExit:
        | { exitCode: number | null; signal: NodeJS.Signals | null }
        | undefined;
      child.once("exit", (exitCode, signal) => {
        const observedAt = clock().toISOString();
        if (!run) {
          earlyExit = { exitCode, signal };
          return;
        }
        run.record = {
          ...run.record,
          state: "exited",
          health: "process_exited",
          checkpoint: {
            sequence: run.record.checkpoint.sequence + 1,
            observedAt,
            exitCode,
            signal,
          },
        };
      });
      const pid = await new Promise<number>((resolvePid, reject) => {
        child.once("spawn", () => {
          if (!child.pid) reject(new Error("process has no PID"));
          else resolvePid(child.pid);
        });
        child.once("error", reject);
      }).catch(() => {
        pending.delete(runId);
        throw new BuildError(
          "process_start_failed",
          "Approved process failed to start",
        );
      });
      const startedAt = clock().toISOString();
      const record: ProfileRun = {
        runId,
        profileId,
        profileDigest: runProfileDigest(profile),
        candidate,
        processIdentity: `${pid}:${startedAt}:${randomUUID()}`,
        pid,
        state: "running",
        health: "process_alive",
        checkpoint: {
          sequence: 1,
          observedAt: startedAt,
          exitCode: null,
          signal: null,
        },
      };
      run = { profile, process: child, record };
      owned.set(runId, run);
      pending.delete(runId);
      if (earlyExit) {
        run.record = {
          ...run.record,
          state: "exited",
          health: "process_exited",
          checkpoint: {
            sequence: run.record.checkpoint.sequence + 1,
            observedAt: clock().toISOString(),
            exitCode: earlyExit.exitCode,
            signal: earlyExit.signal,
          },
        };
      }
      return snapshot(run);
    },

    status(runId: string): ProfileRun {
      const run = owned.get(runId);
      if (!run)
        throw new BuildError("not_found", "Run is not owned by this manager");
      return snapshot(run);
    },

    async stop(runId: string, graceMs = 2_000): Promise<ProfileRun> {
      const run = owned.get(runId);
      if (!run)
        throw new BuildError("not_found", "Run is not owned by this manager");
      if (run.record.state === "exited") return snapshot(run);
      if (!Number.isSafeInteger(graceMs) || graceMs < 1 || graceMs > 30_000) {
        throw new BuildError(
          "invalid_profile",
          "Stop grace must be between 1ms and 30s",
        );
      }
      run.record = { ...run.record, state: "stopping" };
      if (!run.process.kill("SIGTERM")) {
        throw new BuildError(
          "process_stop_uncertain",
          "Owned process did not accept SIGTERM",
        );
      }
      await new Promise<void>((resolveStop) => {
        if (run.record.state === "exited") {
          resolveStop();
          return;
        }
        const timeout = setTimeout(() => resolveStop(), graceMs);
        run.process.once("exit", () => {
          clearTimeout(timeout);
          resolveStop();
        });
      });
      if (run.record.state !== "exited") {
        throw new BuildError(
          "process_stop_uncertain",
          "Owned process did not exit before the stop deadline",
        );
      }
      return snapshot(run);
    },
  };
}
