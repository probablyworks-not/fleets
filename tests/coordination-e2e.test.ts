// End-to-end over B5-01..B5-04 and B5-09, driven through the real CLI across
// fresh OS processes against one persisted store — the same way the B4 slice
// test drives the earlier rows. Nothing is imported from the runtime here on
// purpose: if a command is not wired, this test cannot reach the behaviour, and
// that is exactly what it is for.
//
// What this does NOT prove, and cannot: no provider is contacted, no agent does
// any work, and no git merge happens. Every digest is synthetic and every
// "result" is supplied by the test. This exercises Pods' own control plane end
// to end; live dispatch stays blocked behind B2-08 and B2-10.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import test from "node:test";

function tree(label: string): string {
  return createHash("sha256").update(`tree:${label}`).digest("hex");
}

type Harness = Readonly<{
  call: <T>(command: string, input?: object) => T;
  reject: (command: string, input: object, code: string) => string;
  repo: string;
  stateDir: string;
}>;

function openHarness(t: { after: (fn: () => void) => void }): Harness {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-coord-e2e-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const repo = join(root, "repo");
  for (const path of [state, repo]) mkdirSync(path, { mode: 0o700 });

  // A project is a real repository, so one is created rather than faked: the
  // registration path inspects it, and a fixture that skipped that would not
  // be exercising the command this test claims to exercise.
  function git(...args: string[]) {
    const outcome = spawnSync("/usr/bin/git", args, {
      cwd: repo,
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      },
    });
    assert.equal(outcome.status, 0, outcome.stderr);
  }
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(repo, "investors.mjs"), "export const names = [];\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
  const cli = fileURLToPath(
    new URL("../apps/cli/src/main.ts", import.meta.url),
  );

  function run(command: string, input: object) {
    return spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        cli,
        state,
        command,
        JSON.stringify(input),
      ],
      { env: { TZ: "UTC" }, encoding: "utf8", timeout: 20000 },
    );
  }

  function call<T>(command: string, input: object = {}): T {
    const result = run(command, input);
    assert.equal(result.status, 0, `${command}: ${result.stderr}`);
    return JSON.parse(result.stdout).result as T;
  }

  /** Asserts a command fails with a named error code, and returns its message. */
  function reject(command: string, input: object, code: string): string {
    const result = run(command, input);
    assert.notEqual(result.status, 0, `${command} should have failed`);
    const error = JSON.parse(result.stderr).error as {
      code: string;
      message: string;
    };
    // A refusal must arrive as a named code, not as an opaque internal error:
    // an operator has to be able to tell a bad request from a crash.
    assert.equal(error.code, code, `${command}: ${error.message}`);
    return error.message;
  }

  call("init");
  return { call, reject, repo, stateDir: state };
}

test("end to end: intake, staffing, a bounded question, a serial merge, a goal revision and recorded usage — all across fresh processes", async (t) => {
  const { call, reject, repo, stateDir } = openHarness(t);

  /* --- the Session exists, through the paths that already owned it --- */
  const project = call<{ id: string }>("project.register", { root: repo });
  const { event } = call<{ event: { seshId: string } }>("sesh.register", {
    projectId: project.id,
    title: "Investor dedup",
    idempotencyKey: "e2e",
  });
  const scope = { projectId: project.id, seshId: event.seshId };
  const goal = call<{ goalId: string; revision: number }>("goal.add", {
    ...scope,
    intent: "Dedup investors by name.",
  });
  assert.equal(goal.revision, 1);

  /* --- B5-01: the minimal selection for this work --- */
  const selection = call<{
    template: { id: string };
    assignments: readonly { role: { id: string } }[];
  }>("conductor.select", { template: "bug", risk: "medium" });
  assert.equal(selection.template.id, "bug");
  const roles = selection.assignments.map((entry) => entry.role.id).sort();
  // Medium risk on the bug template: the writer plus both assessors.
  assert.deepEqual(roles, ["backend", "qa", "reviewer"]);

  /* --- staffing turns it into briefs (B5-21/B5-22, already built) --- */
  const staffed = call<{
    plan: { revision: number };
    briefs: readonly {
      briefId: string;
      role: string;
      taskId: string;
      dependsOn: readonly string[];
      scope: readonly { path: string; access: string }[];
      contextDigest: string;
    }[];
  }>("conductor.staff", {
    ...scope,
    expectedRevision: 0,
    goalId: goal.goalId,
    goalRevision: goal.revision,
    intent: "Dedup investors by name.",
    template: "bug",
    assignments: [
      { role: "backend", scope: [{ path: "src", access: "write" }] },
      { role: "qa", scope: [] },
      { role: "reviewer", scope: [] },
    ],
  });
  assert.equal(staffed.plan.revision, 1);
  assert.equal(staffed.briefs.length, 3);
  const brief = (role: string) =>
    staffed.briefs.find((entry) => entry.role === role)!;
  // The read-only roles hold no write scope, through the real command path.
  for (const role of ["qa", "reviewer"]) {
    assert.ok(
      brief(role).scope.every((entry) => entry.access === "read"),
      `${role} must hold no write scope end to end`,
    );
  }

  /* --- B5-02: the backend asks the PM, and only the PM may answer --- */
  // The bug template staffs no PM, so there is no PM brief to answer with.
  // A question to a role nobody is staffed as is still recorded — the asker's
  // brief is what must exist — but it can never be answered here, which is a
  // real property worth seeing rather than a gap to hide.
  const asked = call<{
    handoff: {
      handoffId: string;
      correlationId: string;
      toRole: string;
      state: string;
      chainId: string;
      contextDigest: string;
    };
    replayed: boolean;
  }>("handoff.ask", {
    ...scope,
    fromBriefId: brief("backend").briefId,
    kind: "verify-claim",
    question: "Did the baseline check fail before the fix, on this candidate?",
    idempotencyKey: "ask-1",
  });
  assert.equal(asked.replayed, false);
  assert.equal(asked.handoff.toRole, "qa");
  // Context travelled by reference from the asking brief, across the process.
  assert.equal(asked.handoff.contextDigest, brief("backend").contextDigest);

  // The inbox is QA's, and the reviewer's is empty.
  const inbox = call<readonly { handoffId: string }[]>("handoff.inbox", {
    projectId: project.id,
    toRole: "qa",
  });
  assert.deepEqual(
    inbox.map((entry) => entry.handoffId),
    [asked.handoff.handoffId],
  );
  assert.equal(
    call<readonly unknown[]>("handoff.inbox", {
      projectId: project.id,
      toRole: "reviewer",
    }).length,
    0,
  );

  // The reviewer holds a real brief and quotes the right correlation id, and
  // still may not answer a question put to QA.
  reject(
    "handoff.answer",
    {
      projectId: project.id,
      handoffId: asked.handoff.handoffId,
      correlationId: asked.handoff.correlationId,
      fromBriefId: brief("reviewer").briefId,
      answer: "Answering on someone else's behalf.",
    },
    "unauthorized",
  );

  const answered = call<{ state: string; answeredBy: string }>(
    "handoff.answer",
    {
      projectId: project.id,
      handoffId: asked.handoff.handoffId,
      correlationId: asked.handoff.correlationId,
      fromBriefId: brief("qa").briefId,
      answer: "Baseline failed at commit 0f31ab2; the fix passes.",
    },
  );
  assert.equal(answered.state, "answered");
  assert.equal(answered.answeredBy, brief("qa").briefId);

  // One reply, across processes: the second is refused and the first stands.
  reject(
    "handoff.answer",
    {
      projectId: project.id,
      handoffId: asked.handoff.handoffId,
      correlationId: asked.handoff.correlationId,
      fromBriefId: brief("qa").briefId,
      answer: "Changed my mind.",
    },
    "already_decided",
  );
  assert.equal(
    call<{ answer: string }>("handoff.get", {
      projectId: project.id,
      handoffId: asked.handoff.handoffId,
    }).answer,
    "Baseline failed at commit 0f31ab2; the fix passes.",
  );

  // And the loop bound holds through the command surface: QA was already asked
  // a verify-claim in this exchange, so it cannot be asked another.
  reject(
    "handoff.ask",
    {
      projectId: project.id,
      seshId: event.seshId,
      fromBriefId: brief("reviewer").briefId,
      kind: "verify-claim",
      question: "And again?",
      parentHandoffId: asked.handoff.handoffId,
      idempotencyKey: "ask-loop",
    },
    "unauthorized",
  );

  /* --- B5-03: finished work lands serially, rechecked on the merged tree --- */
  call("merge.open", {
    ...scope,
    headDigest: tree("base"),
  });

  const queued = call<{ mergeId: string; state: string }>("merge.queue", {
    ...scope,
    planRevision: 1,
    briefId: brief("backend").briefId,
    taskId: brief("backend").taskId,
    candidateDigest: tree("worker-tree"),
    baseDigest: tree("base"),
    scope: [{ path: "src", access: "write" }],
    dependsOn: [],
  });
  assert.equal(queued.state, "queued");

  const next = call<{ mergeId: string }>("merge.next", {
    ...scope,
  });
  assert.equal(next.mergeId, queued.mergeId);
  call("merge.begin", { projectId: project.id, mergeId: queued.mergeId });

  // The mistake the row exists to catch, through the real command path: a
  // genuine passing receipt taken on the worker's own tree rather than on the
  // tree the merge produced.
  reject(
    "merge.complete",
    {
      projectId: project.id,
      mergeId: queued.mergeId,
      integrationDigest: tree("head-1"),
      recheckReceiptId: "receipt-worker",
      recheckCandidateDigest: tree("worker-tree"),
      recheckPassed: true,
    },
    "digest_mismatch",
  );
  // The head did not move, and the candidate did not land.
  assert.equal(
    call<{ headDigest: string; mergedCount: number }>("merge.head", {
      projectId: project.id,
      seshId: event.seshId,
    }).headDigest,
    tree("base"),
  );

  // Requeued and landed honestly: the recheck ran on the produced tree.
  const requeued = call<{ mergeId: string }>("merge.queue", {
    ...scope,
    planRevision: 2,
    briefId: brief("backend").briefId,
    taskId: brief("backend").taskId,
    candidateDigest: tree("worker-tree-2"),
    baseDigest: tree("base"),
    scope: [{ path: "src", access: "write" }],
    dependsOn: [],
  });
  call("merge.begin", { projectId: project.id, mergeId: requeued.mergeId });
  const landed = call<{
    state: string;
    mergeOrdinal: number;
    integrationDigest: string;
  }>("merge.complete", {
    projectId: project.id,
    mergeId: requeued.mergeId,
    integrationDigest: tree("head-1"),
    recheckReceiptId: "receipt-integration",
    recheckCandidateDigest: tree("head-1"),
    recheckPassed: true,
  });
  assert.equal(landed.state, "merged");
  assert.equal(landed.mergeOrdinal, 1);

  const head = call<{ headDigest: string; mergedCount: number }>("merge.head", {
    ...scope,
  });
  assert.equal(head.headDigest, tree("head-1"));
  assert.equal(head.mergedCount, 1);

  /* --- B5-04: the goal changes, and what that invalidated is recorded --- */
  const revised = call<{ revision: number }>("goal.revise", {
    ...scope,
    goalId: goal.goalId,
    expectedRevision: 1,
    intent: "Dedup investors by name, case-insensitively.",
    examples: [],
    exclusions: [],
  });
  assert.equal(revised.revision, 2);

  const invalidation = call<{
    staleTasks: readonly string[];
    affectedTasks: readonly string[];
    inFlightTasks: readonly string[];
    mergedTasks: readonly string[];
    voidedApprovals: readonly string[];
    needsReplan: boolean;
  }>("revision.assess", {
    ...scope,
    goalId: goal.goalId,
    fromRevision: 1,
    toRevision: 2,
    planRevision: 1,
    tasks: [
      {
        taskId: "backend",
        goalId: goal.goalId,
        goalRevision: 1,
        dependsOn: [],
        merged: true,
        approvedGoalRevision: 1,
      },
      {
        taskId: "qa",
        goalId: goal.goalId,
        goalRevision: 1,
        dependsOn: ["backend"],
        inFlight: true,
      },
      {
        taskId: "reviewer",
        goalId: goal.goalId,
        goalRevision: 1,
        dependsOn: ["qa"],
      },
    ],
  });

  // Everything downstream of the stale writer is stale, including the review.
  assert.deepEqual(invalidation.affectedTasks, ["backend", "qa", "reviewer"]);
  // The work that already landed is surfaced rather than quietly unlanded.
  assert.deepEqual(invalidation.mergedTasks, ["backend"]);
  // Live work is named, not cancelled.
  assert.deepEqual(invalidation.inFlightTasks, ["qa"]);
  // And the approval given for the old wording authorizes nothing now.
  assert.deepEqual(invalidation.voidedApprovals, ["backend"]);
  assert.equal(invalidation.needsReplan, true);

  // One answer per revision step: a contradiction is refused across processes.
  reject(
    "revision.assess",
    {
      projectId: project.id,
      seshId: event.seshId,
      goalId: goal.goalId,
      fromRevision: 1,
      toRevision: 2,
      planRevision: 1,
      tasks: [
        {
          taskId: "backend",
          goalId: goal.goalId,
          goalRevision: 1,
          dependsOn: [],
        },
      ],
    },
    "already_decided",
  );

  /* --- B5-09: usage observed for the work, deduped and corrected --- */
  for (let poll = 0; poll < 3; poll += 1) {
    const outcome = call<{ disposition: string }>("usage.record", {
      projectId: project.id,
      runId: "run-1",
      taskId: "backend",
      attempt: 1,
      provider: "codex",
      nativeThreadId: "thread-1",
      nativeTurnId: "turn-1",
      model: "gpt-6.2-sol",
      effort: "low",
      inputTokens: 6045,
      outputTokens: 120,
      // Deliberately unreported, as a real snapshot often leaves them.
      cachedInputTokens: null,
      reasoningOutputTokens: null,
      startedAt: "2026-12-30T11:59:00Z",
      endedAt: "2026-12-30T11:59:12Z",
    });
    // The first is recorded; every repeat of the same report is a duplicate.
    assert.equal(outcome.disposition, poll === 0 ? "recorded" : "duplicate");
  }

  // The provider revised its own count when the turn finished.
  assert.equal(
    call<{ disposition: string }>("usage.record", {
      projectId: project.id,
      runId: "run-1",
      taskId: "backend",
      attempt: 1,
      provider: "codex",
      nativeThreadId: "thread-1",
      nativeTurnId: "turn-1",
      model: "gpt-6.2-sol",
      effort: "low",
      inputTokens: 6045,
      outputTokens: 480,
      cachedInputTokens: null,
      reasoningOutputTokens: null,
      startedAt: "2026-12-30T11:59:00Z",
      endedAt: "2026-12-30T11:59:12Z",
    }).disposition,
    "correction",
  );

  const metrics = call<{
    turns: number;
    observations: number;
    corrections: number;
    attempts: number;
    models: readonly string[];
    effortUnknown: boolean;
    outputTokens: { total: number | null; reported: number; unknown: number };
    cachedInputTokens: {
      total: number | null;
      reported: number;
      unknown: number;
    };
    providerTimeMs: number | null;
  }>("usage.metrics", { projectId: project.id, runId: "run-1" });

  assert.equal(metrics.turns, 1);
  // Four accepted writes collapsed to two stored observations, one of them a
  // correction: three polls were not three events.
  assert.equal(metrics.observations, 2);
  assert.equal(metrics.corrections, 1);
  assert.equal(metrics.attempts, 1);
  assert.deepEqual(metrics.models, ["gpt-6.2-sol"]);
  assert.equal(metrics.effortUnknown, false);
  // The corrected figure, counted once.
  assert.deepEqual(metrics.outputTokens, {
    total: 480,
    reported: 1,
    unknown: 0,
  });
  // The unreported count is still unknown after a round trip through JSON,
  // the CLI and SQLite — never a zero.
  assert.deepEqual(metrics.cachedInputTokens, {
    total: null,
    reported: 0,
    unknown: 1,
  });
  assert.equal(metrics.providerTimeMs, 12_000);

  // A malformed report is a named refusal, not a crash and not a coerced number.
  reject(
    "usage.record",
    {
      projectId: project.id,
      runId: "run-1",
      attempt: 1,
      provider: "codex",
      nativeTurnId: "turn-2",
      inputTokens: -5,
    },
    "invalid_input",
  );

  /* --- the end state, read back, and nothing dispatched --- */
  // The merge queue's final story: one rejected candidate and one landed, in
  // that order, with the landed one carrying the receipt taken on the merged
  // tree. This is the record an integrator would be reviewed against.
  const queue = call<
    readonly {
      taskId: string;
      state: string;
      mergeOrdinal: number | null;
      rejectedReason: string | null;
      recheckCandidateDigest: string | null;
      stale: boolean;
    }[]
  >("merge.list", scope);
  assert.deepEqual(
    queue.map((entry) => [entry.state, entry.rejectedReason]),
    [
      ["rejected", "recheck_not_on_integration_tree"],
      ["merged", null],
    ],
  );
  assert.equal(
    queue.find((entry) => entry.state === "merged")!.recheckCandidateDigest,
    tree("head-1"),
  );

  // The exchange is one chain, settled, with its answer attached.
  const chain = call<readonly { state: string; answer: string | null }[]>(
    "handoff.chain",
    { projectId: project.id, chainId: asked.handoff.chainId },
  );
  assert.equal(chain.length, 1);
  assert.equal(chain[0]!.state, "answered");

  // And the invalidation survives as a record rather than a derived view.
  const recorded = call<{ needsReplan: boolean; digest: string }>(
    "revision.get",
    {
      projectId: project.id,
      seshId: event.seshId,
      goalId: goal.goalId,
      toRevision: 2,
    },
  );
  assert.equal(recorded.needsReplan, true);
  assert.ok(/^[0-9a-f]{64}$/.test(recorded.digest));

  // Nothing above dispatched anything. The store is read directly for this,
  // because absence is the claim: a `runs` or `external_actions` row is what a
  // real dispatch would have written, and none exists.
  {
    using db = new DatabaseSync(join(stateDir, "store.sqlite"), {
      readOnly: true,
    });
    for (const table of ["runs", "external_actions"]) {
      const exists = db
        .prepare("SELECT 1 AS ok FROM sqlite_schema WHERE name = ?")
        .get(table);
      assert.ok(exists, `${table} should exist in the schema`);
      assert.equal(
        db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,
        0,
        `coordination must not write ${table}`,
      );
    }
    // The work that was recorded, by contrast, is really there.
    for (const [table, expected] of [
      ["task_handoffs", 1],
      ["merge_queue", 2],
      ["goal_invalidations", 1],
      ["provider_usage_events", 2],
    ] as const) {
      assert.equal(
        db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,
        expected,
        `${table} should hold ${expected} rows`,
      );
    }
  }
});

test("the coordination commands are registered and reachable from --help", (t) => {
  const { call } = openHarness(t);
  const help = call<never>;
  void help;
  const cli = fileURLToPath(
    new URL("../apps/cli/src/main.ts", import.meta.url),
  );
  const result = spawnSync(process.execPath, [
    "--disable-warning=ExperimentalWarning",
    cli,
    "--help",
  ]);
  assert.equal(result.status, 0);
  const commands = (
    JSON.parse(result.stdout.toString()).result as { commands: string[] }
  ).commands;
  // A command that is not in this list cannot be invoked at all, which is how
  // these five rows were unreachable before the surface existed.
  for (const command of [
    "conductor.select",
    "handoff.ask",
    "handoff.answer",
    "merge.queue",
    "merge.complete",
    "revision.assess",
    "usage.record",
    "usage.metrics",
  ]) {
    assert.ok(commands.includes(command), `${command} must be registered`);
  }
});
