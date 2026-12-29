import { spawnSync } from "node:child_process";
import { mkdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { evidenceDigest } from "@flock/domain";
import {
  captureCandidateIdentity,
  type CandidateIdentity,
  type RepositoryObserver,
} from "./build.ts";

export type IntegrationPlan = Readonly<{
  projectId: string;
  canonicalRoot: string;
  repositoryIdentity: string;
  baseHead: string;
  commits: readonly string[];
}>;
/** Only a clean, dedicated integration checkout and an explicitly approved
 * ordered fast-forward chain. Divergent branches require a separate integration plan.
 * No push, reset, forced checkout, auto-resolve, or deployment. */
export function integrateSerial(
  plan: IntegrationPlan,
  observe: RepositoryObserver,
  authorize: (digest: string) => boolean,
): CandidateIdentity {
  if (
    !authorize(evidenceDigest(plan)) ||
    !plan.commits.length ||
    plan.commits.length > 32 ||
    ![plan.baseHead, ...plan.commits].every((v) => /^[a-f0-9]{40}$/.test(v))
  )
    throw new Error("Integration plan is unapproved or invalid");
  const git = (args: string[]) => {
    const r = spawnSync(
      "/usr/bin/git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "protocol.allow=never",
        ...args,
      ],
      {
        cwd: plan.canonicalRoot,
        env: {
          PATH: "/usr/bin:/bin",
          LC_ALL: "C",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_TERMINAL_PROMPT: "0",
          GIT_NO_LAZY_FETCH: "1",
        },
        timeout: 10000,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
      },
    );
    if (r.error || r.status !== 0)
      throw new Error("Integration command refused or incomplete");
    return r.stdout.trim();
  };
  const check = (head: string) => {
    const observed = captureCandidateIdentity(
      plan.projectId,
      plan.canonicalRoot,
      observe,
    );
    if (
      observed.repositoryIdentity !== plan.repositoryIdentity ||
      observed.head !== head ||
      observed.dirty
    )
      throw new Error("Integration checkout is stale, dirty or foreign");
    return observed;
  };
  check(plan.baseHead);
  const lock = join(plan.canonicalRoot, ".git", "flock-integration.lock");
  mkdirSync(lock, { mode: 0o700 });
  try {
    check(plan.baseHead);
    // Preflight every ancestry edge before mutating the checkout.
    let head = plan.baseHead;
    for (const commit of plan.commits) {
      git(["merge-base", "--is-ancestor", head, commit]);
      if (git(["rev-parse", commit + "^{commit}"]) !== commit)
        throw new Error("Invalid integration commit");
      head = commit;
    }
    head = plan.baseHead;
    for (const commit of plan.commits) {
      if (!authorize(evidenceDigest(plan)))
        throw new Error("Integration authorization revoked");
      check(head);
      git(["merge", "--ff-only", "--no-edit", "--", commit]);
      head = commit;
      check(head);
    }
    return check(head);
  } finally {
    rmdirSync(lock);
  }
}
