import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { openStore, sqliteExternalActions } from "@flock/store";
import {
  evaluate,
  externalActionJournal,
  PolicyError,
  summarize,
  targetDigest,
  type ActionApproval,
  type ExternalAction,
  type PolicyScope,
} from "@flock/runtime";
import type { DatabaseSync } from "node:sqlite";

const bases: string[] = [];

after(async () => {
  for (const base of bases) await rm(base, { recursive: true, force: true });
});

async function base(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "flock-policy-"));
  bases.push(path);
  return realpathSync(path);
}

const digest = "a".repeat(64);
const scope = {
  projectId: "project-a",
  seshId: "sesh-a",
  planRevision: 1,
  taskId: "task-a",
};
const contract = { revision: 2, digest };

function clockFrom(start: number): () => Date {
  let tick = start;
  return () => new Date((tick += 1000));
}

function ids(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    scope.projectId,
    `/tmp/${scope.projectId}`,
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?, ?, ?, 'draft', 1, ?)",
  ).run(
    scope.seshId,
    scope.projectId,
    "Policy fixture",
    "2026-12-28T00:00:00.000Z",
  );
}

/** A workspace with an approved root, a protected path and an outside area. */
async function workspace() {
  const root = await base();
  const approved = join(root, "repo");
  const protectedPath = join(approved, "verification");
  const outside = join(root, "elsewhere");
  await mkdir(approved, { recursive: true });
  await mkdir(protectedPath, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(approved, "src.ts"), "export {};\n");
  await writeFile(join(outside, "secret.txt"), "sentinel\n");
  await writeFile(join(protectedPath, "checks.json"), "{}\n");
  // A symlink inside the approved root that points outside it.
  await symlink(join(outside, "secret.txt"), join(approved, "escape.txt"));
  // A symlinked directory inside the approved root that points outside it.
  await mkdir(join(outside, "dir"), { recursive: true });
  await symlink(join(outside, "dir"), join(approved, "linkdir"));
  return { root, approved, protectedPath, outside };
}

function policyFor(space: Awaited<ReturnType<typeof workspace>>): PolicyScope {
  return {
    scope,
    contract,
    writeRoots: [space.approved],
    protectedPaths: [space.protectedPath],
    allowedCommands: ["/usr/bin/git"],
    allowedEnv: ["PATH", "HOME"],
  };
}

function action(overrides: Partial<ExternalAction> = {}): ExternalAction {
  return {
    scope,
    contract,
    idempotencyKey: "action-1",
    operation: "fs.write",
    actor: "writer",
    target: { kind: "path", path: "/tmp/placeholder" },
    ...overrides,
  };
}

const now = "2026-12-28T00:00:00.000Z";
const resolver = realpathSync;

function decide(
  input: ExternalAction,
  policy: PolicyScope,
  approval?: ActionApproval,
) {
  return evaluate(input, policy, approval, resolver, now);
}

/**
 * Asserts the decision is an actual refusal and returns its reason. Checking
 * the reason alone would pass a policy that allowed the action while labelling
 * it, so the outcome is asserted here too.
 */
function denial(
  input: ExternalAction,
  policy: PolicyScope,
  approval?: ActionApproval,
): string {
  const decision = decide(input, policy, approval);
  assert.equal(
    decision.outcome,
    "deny",
    `expected a denial, got ${decision.outcome} (${decision.reason})`,
  );
  return decision.reason;
}

test("unknown operations and foreign scopes are denied by default", async () => {
  const space = await workspace();
  const policy = policyFor(space);
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;

  assert.equal(
    denial(action({ operation: "fs.obliterate", target }), policy),
    "unknown_operation",
  );
  assert.equal(
    denial(action({ operation: "deploy.production", target }), policy),
    "unknown_operation",
  );
  assert.equal(
    denial(action({ scope: { ...scope, taskId: "task-b" }, target }), policy),
    "outside_task_scope",
  );
  assert.equal(
    denial(action({ contract: { revision: 3, digest }, target }), policy),
    "stale_contract",
  );
  // An operation whose target is the wrong shape is refused, not coerced.
  assert.equal(
    denial(action({ operation: "net.send", target }), policy),
    "target_kind_mismatch",
  );
});

test("writes outside the approved scope are denied, symlinks included", async () => {
  const space = await workspace();
  const policy = policyFor(space);

  const cases: Array<[string, string]> = [
    [join(space.outside, "secret.txt"), "path_outside_scope"],
    // A symlink inside the root that resolves outside it must not escape.
    [join(space.approved, "escape.txt"), "path_outside_scope"],
    [
      `${space.approved}/../elsewhere/secret.txt`,
      "path_not_absolute_canonical",
    ],
    ["relative/path.txt", "path_not_absolute_canonical"],
    [join(space.protectedPath, "checks.json"), "protected_path"],
  ];
  for (const [path, reason] of cases) {
    assert.equal(
      denial(action({ target: { kind: "path", path } }), policy),
      reason,
      `expected ${reason} for ${path}`,
    );
  }

  // A file that does not exist yet is the normal create case and is allowed,
  // but only when its real parent is genuinely inside the approved root.
  assert.equal(
    decide(
      action({
        target: { kind: "path", path: join(space.approved, "new/file.ts") },
      }),
      policy,
    ).outcome,
    "allow",
  );
  assert.equal(
    denial(
      action({
        target: { kind: "path", path: join(space.approved, "linkdir/new.ts") },
      }),
      policy,
    ),
    "path_outside_scope",
  );

  // The ordinary in-scope write is allowed, so the suite is not vacuous.
  const allowed = decide(
    action({ target: { kind: "path", path: join(space.approved, "src.ts") } }),
    policy,
  );
  assert.equal(allowed.outcome, "allow");

  // A protected path stays readable; only writing to it is refused.
  const read = decide(
    action({
      operation: "fs.read",
      target: { kind: "path", path: join(space.protectedPath, "checks.json") },
    }),
    policy,
  );
  assert.equal(read.outcome, "allow");
});

test("processes need an allowlisted command, scoped cwd and known env", async () => {
  const space = await workspace();
  const policy = policyFor(space);
  const ok = {
    kind: "process",
    argv: ["/usr/bin/git", "status"],
    cwd: space.approved,
    env: { PATH: "/usr/bin" },
  } as const;

  assert.equal(
    decide(action({ operation: "process.spawn", target: ok }), policy).outcome,
    "allow",
  );
  assert.equal(
    denial(
      action({
        operation: "process.spawn",
        target: { ...ok, argv: ["/bin/sh", "-c", "rm -rf /"] },
      }),
      policy,
    ),
    "command_not_allowlisted",
  );
  assert.equal(
    denial(
      action({
        operation: "process.spawn",
        target: { ...ok, cwd: space.outside },
      }),
      policy,
    ),
    "cwd_outside_scope",
  );
  assert.equal(
    denial(
      action({
        operation: "process.spawn",
        target: { ...ok, env: { AWS_SECRET_ACCESS_KEY: "s3cret" } },
      }),
      policy,
    ),
    "env_not_allowlisted",
  );
  assert.equal(
    denial(
      action({ operation: "process.spawn", target: { ...ok, argv: [] } }),
      policy,
    ),
    "argv_invalid",
  );
});

test("external sends need an approval bound to this exact action", async () => {
  const space = await workspace();
  const policy = policyFor(space);
  const target = {
    kind: "endpoint",
    url: "https://example.test/webhook?token=secret",
    summary: "notify",
  } as const;
  const send = action({ operation: "net.send", target });
  const bound: ActionApproval = {
    scope,
    contract,
    operation: "net.send",
    targetDigest: targetDigest("net.send", target),
    decision: "approved",
    actor: "user",
    decidedAt: "2026-12-27T00:00:00.000Z",
    expiresAt: null,
  };

  // Without an approval an external send is never performed.
  assert.equal(decide(send, policy).outcome, "needs_approval");
  assert.equal(decide(send, policy, bound).outcome, "allow");

  const refusals: Array<[ActionApproval, string]> = [
    [{ ...bound, decision: "declined" }, "approval_declined"],
    [
      { ...bound, scope: { ...scope, taskId: "task-b" } },
      "approval_other_scope",
    ],
    [{ ...bound, contract: { revision: 3, digest } }, "approval_other_scope"],
    [{ ...bound, operation: "vcs.push" }, "approval_other_operation"],
    [
      {
        ...bound,
        targetDigest: targetDigest("net.send", {
          kind: "endpoint",
          url: "https://evil.test/",
          summary: "notify",
        }),
      },
      "approval_other_target",
    ],
    [{ ...bound, expiresAt: "2026-12-27T12:00:00.000Z" }, "approval_expired"],
  ];
  for (const [approval, reason] of refusals) {
    assert.equal(denial(send, policy, approval), reason);
  }

  // Destructive filesystem work is approval-gated the same way.
  const destroy = action({
    operation: "fs.delete",
    target: { kind: "path", path: join(space.approved, "src.ts") },
  });
  assert.equal(decide(destroy, policy).outcome, "needs_approval");
});

test("summaries keep no argument, environment or query values", () => {
  const processSummary = summarize(
    action({
      operation: "process.spawn",
      target: {
        kind: "process",
        argv: ["/usr/bin/git", "push", "--token", "ghp_secretvalue"],
        cwd: "/repo",
        env: { AWS_SECRET_ACCESS_KEY: "s3cret" },
      },
    }),
  );
  assert.ok(!processSummary.includes("ghp_secretvalue"));
  assert.ok(!processSummary.includes("s3cret"));
  assert.ok(processSummary.includes("AWS_SECRET_ACCESS_KEY"));
  assert.ok(processSummary.includes("3 args"));

  const endpointSummary = summarize(
    action({
      operation: "net.send",
      target: {
        kind: "endpoint",
        url: "https://example.test/hook?token=secret",
        summary: "notify",
      },
    }),
  );
  assert.ok(!endpointSummary.includes("secret"));
  assert.equal(endpointSummary, "net.send https://example.test");
});

async function journalHarness() {
  const space = await workspace();
  const db = openStore(join(await base(), "store.db"));
  seed(db);
  const approvals = new Map<string, ActionApproval>();
  const journal = externalActionJournal(
    sqliteExternalActions(db),
    policyFor(space),
    (input) => approvals.get(input.operation),
    resolver,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("action"),
  );
  return { space, db, journal, approvals };
}

test("a denied action is journaled as evidence and never performed", async () => {
  const { space, journal, db } = await journalHarness();
  let ran = 0;
  const effect = async () => {
    ran += 1;
    return "did it";
  };

  await assert.rejects(
    () =>
      journal.perform(
        action({
          target: { kind: "path", path: join(space.outside, "secret.txt") },
        }),
        effect,
      ),
    (error: PolicyError) =>
      error.code === "denied" && error.reason === "path_outside_scope",
  );
  assert.equal(ran, 0);

  const history = journal.history(scope.projectId);
  assert.equal(history.length, 1);
  assert.equal(history[0]?.state, "denied");
  assert.equal(history[0]?.decisionReason, "path_outside_scope");
  assert.equal(history[0]?.receipt, null);

  // The refusal is retained; history is evidence, not a cache to clear.
  assert.throws(
    () => db.prepare("DELETE FROM external_actions").run(),
    /retained/,
  );
});

test("intent is recorded before the effect and the receipt after it", async () => {
  const { space, journal } = await journalHarness();
  const observed: string[] = [];
  const path = join(space.approved, "src.ts");

  const completed = await journal.perform(
    action({ target: { kind: "path", path } }),
    async () => {
      // While the effect runs, the intent is already durable.
      const pending = journal.history(scope.projectId)[0];
      observed.push(`${pending?.state}:${pending?.receipt === null}`);
      return "wrote src.ts";
    },
  );

  assert.deepEqual(observed, ["intended:true"]);
  assert.equal(completed.state, "completed");
  assert.equal(completed.receipt?.ok, true);
  assert.equal(completed.receipt?.detail, "wrote src.ts");
  assert.equal(completed.summary, `fs.write ${path}`);
});

test("a repeated key returns the receipt instead of acting twice", async () => {
  const { space, journal } = await journalHarness();
  let ran = 0;
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  const effect = async () => {
    ran += 1;
    return `run ${ran}`;
  };

  const first = await journal.perform(action({ target }), effect);
  const second = await journal.perform(action({ target }), effect);
  assert.equal(ran, 1);
  assert.equal(second.actionId, first.actionId);
  assert.equal(second.receipt?.detail, "run 1");

  // The same key aimed at a different target is a conflict, not a new effect.
  await assert.rejects(
    () =>
      journal.perform(
        action({
          target: { kind: "path", path: join(space.approved, "other.ts") },
        }),
        effect,
      ),
    (error: PolicyError) => error.code === "conflict",
  );
  assert.equal(ran, 1);
});

test("an uncertain effect blocks every retry until it is reconciled", async () => {
  const { space, journal } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  let ran = 0;

  await assert.rejects(
    () =>
      journal.perform(action({ target }), async () => {
        ran += 1;
        throw new Error("write interrupted");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );
  assert.equal(journal.history(scope.projectId)[0]?.state, "uncertain");

  // No blind retry, even with an effect that would now succeed.
  await assert.rejects(
    () => journal.perform(action({ target }), async () => "second attempt"),
    (error: PolicyError) => error.code === "uncertain",
  );
  assert.equal(ran, 1);

  // The effect had in fact landed, so reconcile adopts it without repeating.
  const settled = await journal.reconcile(
    scope.projectId,
    "action-1",
    async () => ({
      ok: true,
      detail: "found on disk",
      observedAt: "2026-12-28T00:05:00.000Z",
    }),
    { action: action({ target }), effect: async () => "should not run" },
  );
  assert.equal(settled.state, "completed");
  assert.equal(settled.receipt?.detail, "found on disk");
  assert.equal(ran, 1);
});

test("reconcile performs the one safe retry when absence is certain", async () => {
  const { space, journal } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  let ran = 0;

  await assert.rejects(
    () =>
      journal.perform(action({ target }), async () => {
        ran += 1;
        throw new Error("interrupted");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );

  const retried = await journal.reconcile(
    scope.projectId,
    "action-1",
    async () => null,
    {
      action: action({ target }),
      effect: async () => {
        ran += 1;
        return "retried once";
      },
    },
  );
  assert.equal(retried.state, "completed");
  assert.equal(retried.receipt?.detail, "retried once");
  assert.equal(ran, 2);

  // Once completed, reconcile is a read and never performs the effect again.
  const again = await journal.reconcile(
    scope.projectId,
    "action-1",
    async () => null,
    {
      action: action({ target }),
      effect: async () => {
        ran += 1;
        return "must not run";
      },
    },
  );
  assert.equal(again.receipt?.detail, "retried once");
  assert.equal(ran, 2);
});

test("a concurrent caller never produces a second effect", async () => {
  const { space, journal } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  let ran = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const first = journal.perform(action({ target }), async () => {
    await gate;
    ran += 1;
    return "only once";
  });
  const second = journal.perform(action({ target }), async () => {
    ran += 1;
    return "duplicate";
  });
  release();
  const [winner, loser] = await Promise.allSettled([first, second]);

  assert.equal(winner.status, "fulfilled");
  assert.equal(loser.status, "rejected");
  assert.equal(
    loser.status === "rejected" && (loser.reason as PolicyError).code,
    "uncertain",
  );
  assert.equal(ran, 1);
});

test("the journal survives a restart with its decisions intact", async () => {
  const { space, journal, db } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  await journal.perform(action({ target }), async () => "wrote it");
  const path = db.prepare("PRAGMA database_list").get()?.file as string;
  db.close();

  const reopened = openStore(path);
  const recovered = sqliteExternalActions(reopened).find(
    scope.projectId,
    "action-1",
  );
  assert.equal(recovered?.state, "completed");
  assert.equal(recovered?.receipt?.detail, "wrote it");
  assert.equal(recovered?.operation, "fs.write");

  // A settled action cannot be rewritten, even by a direct statement.
  assert.throws(
    () =>
      reopened.prepare("UPDATE external_actions SET state = 'intended'").run(),
    /settled action/,
  );
  assert.throws(
    () =>
      reopened
        .prepare("UPDATE external_actions SET operation = 'net.send'")
        .run(),
    /immutable/,
  );
  reopened.close();
});

// BUG-009 regression. A retry is a fresh external effect, so it needs a fresh
// permission decision; an approval revoked after the uncertain outcome must
// stop it, and the action must be the one recorded.
test("a retry re-checks permission and a revoked approval stops it", async () => {
  const space = await workspace();
  const db = openStore(join(await base(), "store.db"));
  seed(db);
  const endpoint = {
    kind: "endpoint",
    url: "https://example.test/hook",
    summary: "notify",
  } as const;
  const send = action({ operation: "net.send", target: endpoint });
  let approval: ActionApproval | undefined = {
    scope,
    contract,
    operation: "net.send",
    targetDigest: targetDigest("net.send", endpoint),
    decision: "approved",
    actor: "user",
    decidedAt: "2026-12-27T00:00:00.000Z",
    expiresAt: null,
  };
  const journal = externalActionJournal(
    sqliteExternalActions(db),
    policyFor(space),
    () => approval,
    resolver,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("action"),
  );

  let sends = 0;
  await assert.rejects(
    () =>
      journal.perform(send, async () => {
        sends += 1;
        throw new Error("timeout");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );
  assert.equal(sends, 1);

  // The user revokes the approval before reconciliation.
  approval = { ...approval, decision: "declined" };
  await assert.rejects(
    () =>
      journal.reconcile(
        scope.projectId,
        send.idempotencyKey,
        async () => null,
        {
          action: send,
          effect: async () => {
            sends += 1;
            return "sent anyway";
          },
        },
      ),
    (error: PolicyError) =>
      error.code === "denied" && error.reason === "approval_declined",
  );
  assert.equal(sends, 1, "the revoked approval must stop the retry");
  assert.equal(
    journal.history(scope.projectId)[0]?.state,
    "denied",
    "the refusal is recorded",
  );
});

test("a retry cannot substitute a different action", async () => {
  const space = await workspace();
  const db = openStore(join(await base(), "store.db"));
  seed(db);
  const journal = externalActionJournal(
    sqliteExternalActions(db),
    policyFor(space),
    () => undefined,
    resolver,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("action"),
  );
  const original = action({
    target: { kind: "path", path: join(space.approved, "src.ts") },
  });
  let ran = 0;
  await assert.rejects(
    () =>
      journal.perform(original, async () => {
        ran += 1;
        throw new Error("interrupted");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );

  // Same key, different target: the retry must not carry a substituted action.
  const substituted = action({
    target: { kind: "path", path: join(space.approved, "other.ts") },
  });
  await assert.rejects(
    () =>
      journal.reconcile(
        scope.projectId,
        original.idempotencyKey,
        async () => null,
        {
          action: substituted,
          effect: async () => {
            ran += 1;
            return "substituted";
          },
        },
      ),
    (error: PolicyError) => error.code === "conflict",
  );
  assert.equal(ran, 1);

  // The matching action still retries, so the guard is not blanket refusal.
  const settled = await journal.reconcile(
    scope.projectId,
    original.idempotencyKey,
    async () => null,
    {
      action: original,
      effect: async () => {
        ran += 1;
        return "retried";
      },
    },
  );
  assert.equal(settled.receipt?.detail, "retried");
  assert.equal(ran, 2);
});

test("concurrent reconciliations perform one safe retry (BUG-017)", async () => {
  const { space, journal } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  const pending = action({ target });
  await assert.rejects(
    () =>
      journal.perform(pending, async () => {
        throw new Error("outcome unknown");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );

  let probeCount = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const probe = async () => {
    probeCount += 1;
    if (probeCount === 2) release();
    await gate;
    return null;
  };
  let retries = 0;
  const results = await Promise.allSettled([
    journal.reconcile(scope.projectId, pending.idempotencyKey, probe, {
      action: pending,
      effect: async () => {
        retries += 1;
        return "retried once";
      },
    }),
    journal.reconcile(scope.projectId, pending.idempotencyKey, probe, {
      action: pending,
      effect: async () => {
        retries += 1;
        return "duplicate retry";
      },
    }),
  ]);
  assert.equal(probeCount, 2);
  assert.equal(retries, 1);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const refused = results.find((result) => result.status === "rejected");
  assert.ok(refused && refused.status === "rejected");
  assert.equal((refused.reason as PolicyError).code, "uncertain");
  assert.equal(journal.history(scope.projectId)[0]?.state, "completed");
});

test("a retry key cannot be re-aimed across task scope (BUG-018)", async () => {
  const { space, db, journal } = await journalHarness();
  const target = {
    kind: "path",
    path: join(space.approved, "src.ts"),
  } as const;
  const original = action({ target });
  await assert.rejects(
    () =>
      journal.perform(original, async () => {
        throw new Error("outcome unknown");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );

  const otherScope = { ...scope, taskId: "task-b" };
  const otherPolicy = { ...policyFor(space), scope: otherScope };
  const otherJournal = externalActionJournal(
    sqliteExternalActions(db),
    otherPolicy,
    () => undefined,
    resolver,
    clockFrom(Date.UTC(2026, 11, 28)),
    ids("other-action"),
  );
  let ran = 0;
  await assert.rejects(
    () =>
      otherJournal.reconcile(
        scope.projectId,
        original.idempotencyKey,
        async () => null,
        {
          action: action({ scope: otherScope, target }),
          effect: async () => {
            ran += 1;
            return "re-aimed";
          },
        },
      ),
    (error: PolicyError) => error.code === "conflict",
  );
  assert.equal(ran, 0);
  assert.equal(journal.history(scope.projectId)[0]?.state, "uncertain");
});

test("a revoked approval does not hide a receipt found by the probe (BUG-019)", async () => {
  const { journal, approvals } = await journalHarness();
  const endpoint = {
    kind: "endpoint",
    url: "https://example.test/hook",
    summary: "notify",
  } as const;
  const send = action({ operation: "net.send", target: endpoint });
  approvals.set("net.send", {
    scope,
    contract,
    operation: "net.send",
    targetDigest: targetDigest("net.send", endpoint),
    decision: "approved",
    actor: "user",
    decidedAt: "2026-12-27T00:00:00.000Z",
    expiresAt: null,
  });
  await assert.rejects(
    () =>
      journal.perform(send, async () => {
        throw new Error("outcome unknown");
      }),
    (error: PolicyError) => error.code === "uncertain",
  );
  approvals.set("net.send", {
    ...approvals.get("net.send")!,
    decision: "declined",
  });

  let retries = 0;
  const settled = await journal.reconcile(
    scope.projectId,
    send.idempotencyKey,
    async () => ({
      ok: true,
      detail: "found already delivered",
      observedAt: "2026-12-28T00:05:00.000Z",
    }),
    {
      action: send,
      effect: async () => {
        retries += 1;
        return "must not retry";
      },
    },
  );
  assert.equal(retries, 0);
  assert.equal(settled.state, "completed");
  assert.equal(settled.receipt?.detail, "found already delivered");
});
