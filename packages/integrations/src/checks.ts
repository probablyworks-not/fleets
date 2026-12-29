import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import {
  evidenceDigest,
  type CheckReceipt,
  type CheckStatus,
  type ProofBinding,
} from "@flock/domain";
import {
  executableDigest,
  type CandidateIdentity,
  type CandidateInspector,
} from "./build.ts";

export type ProtectedFile = Readonly<{ path: string; digest: string }>;
export type FrozenCheck = Readonly<{
  version: 1;
  executionMode: "trusted_fixture";
  verifierRoot: string;
  entry: string;
  files: readonly ProtectedFile[];
  executable: string;
  executableDigest: string;
  timeoutMs: number;
  expectedTests: readonly string[];
  baseline?: Readonly<{ candidateDigest: string; failures: readonly string[] }>;
}>;
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const inside = (root: string, path: string) => {
  const rel = relative(root, path);
  return (
    rel !== "" && rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel)
  );
};

export function protectedFile(root: string, path: string): ProtectedFile {
  if (
    isAbsolute(path) ||
    path.includes("\0") ||
    path.split("/").some((p) => p === ".." || p === "." || !p)
  )
    throw new Error("Invalid protected path");
  const full = resolve(root, path);
  const stat = lstatSync(full);
  if (
    !inside(root, full) ||
    realpathSync(full) !== full ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 4 * 1024 * 1024
  )
    throw new Error(
      "Protected file must be a bounded regular file without aliases",
    );
  return { path, digest: hash(readFileSync(full)) };
}

export function verifyProtection(
  check: FrozenCheck,
  candidateRoot: string,
): boolean {
  try {
    if (
      realpathSync(check.verifierRoot) !== check.verifierRoot ||
      check.verifierRoot === candidateRoot ||
      inside(candidateRoot, check.verifierRoot) ||
      inside(check.verifierRoot, candidateRoot)
    )
      return false;
    if (
      !check.files.length ||
      check.files.length > 128 ||
      !check.files.some((f) => f.path === check.entry) ||
      new Set(check.files.map((f) => f.path)).size !== check.files.length
    )
      return false;
    return check.files.every(
      (f) => protectedFile(check.verifierRoot, f.path).digest === f.digest,
    );
  } catch {
    return false;
  }
}

/** Refuse lexical and existing symlink escapes before granting a writer scope.
 * This is a preflight guard; it is not a filesystem sandbox. */
export function assertWriterScope(
  candidateRoot: string,
  paths: readonly string[],
  check: FrozenCheck,
): void {
  if (!verifyProtection(check, candidateRoot) || paths.length === 0)
    throw new Error("Writer scope intersects protected or unauthorized paths");
  for (const path of paths) {
    if (
      !inside(candidateRoot, resolve(candidateRoot, path)) ||
      isAbsolute(path) ||
      path
        .split("/")
        .some(
          (p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git",
        )
    )
      throw new Error(
        "Writer scope intersects protected or unauthorized paths",
      );
    let current = candidateRoot;
    for (const component of path.split("/")) {
      current = resolve(current, component);
      const stat = lstatSync(current, { throwIfNoEntry: false });
      if (!stat) break;
      if (
        stat.isSymbolicLink() ||
        realpathSync(current) !== current ||
        (stat.isFile() && stat.nlink !== 1)
      )
        throw new Error("Writer path resolves through an alias");
    }
  }
}

// Only the flat, named Node TAP protocol used by the frozen fixture is accepted.
// Nested suites, filtered tests and incomplete output cannot grant a PASS.
export function classifyTap(
  output: string,
  exitCode: number | null,
  expected: readonly string[],
): {
  status: CheckStatus;
  passed: string[];
  failed: string[];
} {
  const passed: string[] = [],
    failed: string[] = [];
  const rows = output
    .split(/\r?\n/)
    .filter((line) => /^(?:not )?ok \d+ - /.test(line));
  if (rows.some((line) => /#\s*(?:SKIP|TODO)\b/i.test(line)))
    return { status: "SKIPPED", passed, failed };
  for (const [i, row] of rows.entries()) {
    const match = /^(ok|not ok) (\d+) - (.+)$/.exec(row);
    if (!match || Number(match[2]) !== i + 1)
      return { status: "SETUP_ERROR", passed, failed };
    (match[1] === "ok" ? passed : failed).push(match[3]!);
  }
  const counts = (name: string) => {
    const matches = [
      ...output.matchAll(new RegExp("^# " + name + " (\\d+)$", "gm")),
    ];
    return matches.length === 1 ? Number(matches[0]![1]) : -1;
  };
  if (counts("skipped") > 0 || counts("todo") > 0)
    return { status: "SKIPPED", passed, failed };
  const plan = [...output.matchAll(/^1\.\.(\d+)$/gm)];
  if (
    !expected.length ||
    new Set(expected).size !== expected.length ||
    evidenceDigest([...passed, ...failed].sort()) !==
      evidenceDigest([...expected].sort()) ||
    plan.length !== 1 ||
    Number(plan[0]![1]) !== expected.length ||
    counts("tests") !== expected.length ||
    counts("pass") !== passed.length ||
    counts("fail") !== failed.length ||
    counts("cancelled") !== 0 ||
    counts("skipped") !== 0 ||
    counts("todo") !== 0
  )
    return { status: "SETUP_ERROR", passed, failed };
  return {
    status:
      exitCode === 0 && failed.length === 0
        ? "PASS"
        : exitCode === 1 && failed.length > 0
          ? "FAIL"
          : "SETUP_ERROR",
    passed,
    failed,
  };
}

export function runFrozenCheck(input: {
  check: FrozenCheck;
  binding: ProofBinding;
  candidate: CandidateIdentity;
  verifier: string;
  inspect: CandidateInspector;
  authorize: (
    binding: ProofBinding,
    verifier: string,
    digest: string,
  ) => boolean;
}): CheckReceipt {
  const { check, binding, candidate, verifier, inspect, authorize } = input;
  const startedAt = new Date().toISOString();
  const checkDigest = evidenceDigest(check);
  const candidateDigest = evidenceDigest(candidate);
  let result: ReturnType<typeof classifyTap> = {
    status: "UNKNOWN",
    passed: [],
    failed: [],
  };
  let exitCode: number | null = null,
    outputDigest = hash(""),
    actual = "";
  const current = () =>
    evidenceDigest(inspect(candidate.projectId, candidate.canonicalRoot)) ===
    candidateDigest;
  if (
    binding.scope.projectId !== candidate.projectId ||
    binding.candidate.digest !== candidateDigest ||
    binding.check.definition.digest !== checkDigest ||
    !verifier ||
    !authorize(binding, verifier, checkDigest)
  )
    throw new Error("Check is not authorized for this candidate");
  try {
    if (!verifyProtection(check, candidate.canonicalRoot))
      result.status = "TAMPERED";
    else if (!current()) result.status = "STALE";
    else if (
      check.version !== 1 ||
      check.executionMode !== "trusted_fixture" ||
      !Number.isSafeInteger(check.timeoutMs) ||
      check.timeoutMs < 1 ||
      check.timeoutMs > 60000 ||
      executableDigest(check.executable) !== check.executableDigest ||
      !check.expectedTests.length ||
      check.expectedTests.length > 128
    )
      result.status = "SETUP_ERROR";
    else {
      const run = spawnSync(
        check.executable,
        [
          "--test",
          "--test-reporter=tap",
          "--test-isolation=none",
          resolve(check.verifierRoot, check.entry),
        ],
        {
          cwd: check.verifierRoot,
          env: {
            PATH: "/usr/bin:/bin",
            LC_ALL: "C",
            FLOCK_CANDIDATE_ROOT: candidate.canonicalRoot,
          },
          shell: false,
          timeout: check.timeoutMs,
          maxBuffer: 1024 * 1024,
          encoding: "utf8",
          killSignal: "SIGKILL",
        },
      );
      exitCode = run.status;
      outputDigest = evidenceDigest([run.stdout ?? "", run.stderr ?? ""]);
      if (run.error)
        result.status =
          (run.error as NodeJS.ErrnoException).code === "ETIMEDOUT"
            ? "TIMEOUT"
            : "SETUP_ERROR";
      else result = classifyTap(run.stdout, exitCode, check.expectedTests);
      if (!verifyProtection(check, candidate.canonicalRoot))
        result.status = "TAMPERED";
      else if (!current()) result.status = "STALE";
      else if (
        check.baseline?.candidateDigest === candidateDigest &&
        result.status === "FAIL" &&
        evidenceDigest([...result.failed].sort()) ===
          evidenceDigest([...check.baseline.failures].sort())
      )
        result.status = "BASELINE_FAIL";
    }
  } catch {
    result.status = "SETUP_ERROR";
  }
  actual =
    result.status +
    ": " +
    result.passed.length +
    " passed, " +
    result.failed.length +
    " failed";
  return {
    id: randomUUID(),
    binding,
    candidateDigest,
    checkDigest,
    verifier,
    startedAt,
    endedAt: new Date().toISOString(),
    status: result.status,
    expected: [...check.expectedTests],
    passed: result.passed,
    failed: result.failed,
    exitCode,
    outputDigest,
    actual,
  };
}
