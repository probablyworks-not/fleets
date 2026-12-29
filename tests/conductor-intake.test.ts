// Conductor proposal intake and confirmation. Every assertion reads actual
// persisted state from a real SQLite store; no fixture stands in for storage.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { ConductorError, conductorIntake } from "@flock/runtime";
import { openStore, sqliteConductor, sqliteSeshes } from "@flock/store";

const start = Date.parse("2026-12-29T12:00:00Z");

function openFixture(t: TestContext, mayConfirmAnyone = false) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-conductor-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic'), ('other', '/other')",
  );
  let offset = 0;
  let counter = 0;
  const clock = () => new Date(start + offset);
  const createId = () => `id-${String(++counter).padStart(3, "0")}`;
  const intake = conductorIntake(
    sqliteConductor(db, clock, createId),
    createId,
    clock,
    (actor, proposedBy) => mayConfirmAnyone || actor === proposedBy,
  );
  return {
    db,
    intake,
    seshes: sqliteSeshes(db),
    advance(seconds: number) {
      offset += seconds * 1000;
    },
  };
}

/** Registers a draft Sesh with one goal, without going through the Conductor. */
function seedSesh(
  db: ReturnType<typeof openStore>,
  seshId: string,
  title: string,
  intent: string | null,
): void {
  db.exec(
    `INSERT INTO seshes (id, project_id, title, status, version, changed_at)
     VALUES ('${seshId}', 'project', '${title}', 'draft', 1, '2026-12-29T11:00:00Z')`,
  );
  if (intent === null) return;
  db.exec(
    `INSERT INTO goals (id, sesh_id) VALUES ('${seshId}-goal', '${seshId}');
     INSERT INTO goal_revisions (goal_id, sesh_id, revision, intent, examples, exclusions, created_at)
     VALUES ('${seshId}-goal', '${seshId}', 1, '${intent}', '[]', '[]', '2026-12-29T11:00:00Z')`,
  );
}

function counts(db: ReturnType<typeof openStore>) {
  const one = (sql: string) => Object.values(db.prepare(sql).get() ?? {})[0];
  return {
    seshes: one("SELECT count(*) FROM seshes"),
    goals: one("SELECT count(*) FROM goal_revisions"),
    plans: one("SELECT count(*) FROM plan_revisions"),
    runs: one("SELECT count(*) FROM runs"),
    assignments: one("SELECT count(*) FROM assignments"),
    leases: one("SELECT count(*) FROM workspace_leases"),
  };
}

test("a proposal explains its routing and creates no Session or goal", (t) => {
  const { db, intake } = openFixture(t);
  seedSesh(db, "sesh-login", "Login", "Fix the login redirect loop");
  const before = counts(db);

  const { proposal, replayed } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Fix the login redirect loop on expired sessions",
    examples: ["A user returning after a week is bounced to /login twice"],
  });

  assert.equal(replayed, false);
  assert.equal(proposal.recommendation, "attach");
  assert.equal(proposal.targetSeshId, "sesh-login");
  assert.equal(proposal.targetSeshVersion, 1);
  assert.equal(proposal.state, "open");
  assert.equal(proposal.confirmable, true);
  assert.equal(proposal.blockedReason, null);
  assert.match(proposal.digest, /^[0-9a-f]{64}$/);
  assert.equal(proposal.expiresAt, "2026-12-29T12:30:00.000Z");
  assert.equal(proposal.candidates[0]?.seshId, "sesh-login");
  assert.equal(proposal.candidates[0]?.comparedOn, "goal");
  assert.ok(proposal.candidates[0]?.score >= 0.6);
  // Narration is derived from the same scores the caller can see.
  assert.ok(proposal.assumptions.some((line) => line.includes("sesh-login")));
  assert.ok(
    proposal.risks.some((line) =>
      line.includes("does not read the repository"),
    ),
    "the wording-only limitation is stated",
  );
  assert.ok(
    proposal.assumptions.some((line) =>
      line.includes("Examples and exclusions"),
    ),
    "example content is recorded but excluded from routing",
  );

  // Nothing but the proposal row itself was written.
  assert.deepEqual(counts(db), before);
  assert.equal(
    Object.values(
      db.prepare("SELECT count(*) FROM conductor_proposals").get() ?? {},
    )[0],
    1,
  );
});

test("an unrelated goal routes to create and names its near miss honestly", (t) => {
  const { db, intake } = openFixture(t);
  seedSesh(db, "sesh-login", "Login", "Fix the login redirect loop");
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  assert.equal(proposal.recommendation, "create");
  assert.equal(proposal.targetSeshId, null);
  assert.equal(proposal.targetSeshVersion, null);
  assert.equal(proposal.confirmable, true);
  assert.equal(counts(db).seshes, 1);
});

test("an ambiguous goal is reported as a conflict and cannot be confirmed", (t) => {
  const { db, intake } = openFixture(t);
  seedSesh(db, "sesh-a", "A", "Fix the login redirect loop");
  seedSesh(db, "sesh-b", "B", "Fix the login redirect loop");
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Fix the login redirect loop",
  });
  assert.equal(proposal.recommendation, "conflict");
  assert.equal(proposal.confirmable, false);
  assert.match(String(proposal.blockedReason), /ambiguous/);

  assert.throws(
    () =>
      intake.confirm("local:1", {
        projectId: "project",
        proposalId: proposal.proposalId,
        digest: proposal.digest,
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "needs_decision",
  );
  assert.equal(counts(db).seshes, 2);
});

test("a Session with no goal yet is matched on its title and said to be", (t) => {
  const { db, intake } = openFixture(t);
  seedSesh(db, "sesh-empty", "Improve search ranking for archives", null);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Improve search ranking for archives",
  });
  assert.equal(proposal.recommendation, "attach");
  assert.equal(proposal.candidates[0]?.comparedOn, "title");
  assert.ok(proposal.risks.some((line) => line.includes("no goal yet")));
});

test("confirming a create registers one Session and one goal, and dispatches nothing", (t) => {
  const { db, intake } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
    title: "Pipeline migration",
  });

  const outcome = intake.confirm("local:1", {
    projectId: "project",
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "confirm-1",
    decision: "confirm",
  });

  assert.equal(outcome.state, "confirmed");
  assert.equal(outcome.action, "create");
  assert.equal(outcome.dispatched, false);
  assert.equal(outcome.replayed, false);
  assert.equal(outcome.sesh?.title, "Pipeline migration");
  assert.equal(outcome.sesh?.status, "draft");
  assert.equal(outcome.goal?.intent, proposal.goal.intent);
  assert.equal(outcome.goal?.revision, 1);
  assert.equal(outcome.event?.type, "sesh.registered");

  const after = counts(db);
  assert.equal(after.seshes, 1);
  assert.equal(after.goals, 1);
  // Confirmation persists identity only: no plan, run, assignment or lease.
  assert.equal(after.plans, 0);
  assert.equal(after.runs, 0);
  assert.equal(after.assignments, 0);
  assert.equal(after.leases, 0);

  // The recorded proposal is now closed and read back as such.
  const stored = intake.get("project", proposal.proposalId);
  assert.equal(stored.state, "confirmed");
  assert.equal(stored.confirmable, false);
  assert.equal(stored.digest, proposal.digest);
});

test("confirming an attach adds a goal to the named Session only", (t) => {
  const { db, intake, seshes } = openFixture(t);
  seedSesh(db, "sesh-login", "Login", "Fix the login redirect loop");
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Fix the login redirect loop on expired sessions",
  });
  const outcome = intake.confirm("local:1", {
    projectId: "project",
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "confirm-1",
    decision: "confirm",
  });
  assert.equal(outcome.action, "attach");
  assert.equal(outcome.sesh?.id, "sesh-login");
  assert.equal(outcome.event, null);
  assert.equal(counts(db).seshes, 1);
  assert.equal(counts(db).goals, 2);
  // Attaching touches the Session's version, which the read-back reflects.
  assert.equal(seshes.getSesh("project", "sesh-login")?.version, 2);
});

test("cancelling decides the proposal and writes no Session or goal", (t) => {
  const { db, intake } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  const outcome = intake.confirm("local:1", {
    projectId: "project",
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "confirm-1",
    decision: "cancel",
  });
  assert.equal(outcome.state, "canceled");
  assert.equal(outcome.action, null);
  assert.equal(outcome.sesh, null);
  assert.equal(counts(db).seshes, 0);
  assert.equal(counts(db).goals, 0);
  assert.equal(intake.get("project", proposal.proposalId).state, "canceled");
});

test("a stale proposal is refused rather than reapplied", async (t) => {
  await t.test("the target Session moved on", (t) => {
    const { db, intake, seshes } = openFixture(t);
    seedSesh(db, "sesh-login", "Login", "Fix the login redirect loop");
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Fix the login redirect loop on expired sessions",
    });
    // Someone else adds a goal to the same Session in the meantime.
    db.exec(
      "UPDATE seshes SET version = 2, changed_at = '2026-12-29T12:10:00Z' WHERE id = 'sesh-login'",
    );
    assert.throws(
      () =>
        intake.confirm("local:1", {
          projectId: "project",
          proposalId: proposal.proposalId,
          digest: proposal.digest,
          idempotencyKey: "confirm-1",
          decision: "confirm",
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "stale_revision" &&
        /version 1 to 2/.test(error.message),
    );
    assert.equal(counts(db).goals, 1);
    assert.equal(seshes.getSesh("project", "sesh-login")?.version, 2);
    assert.equal(intake.get("project", proposal.proposalId).state, "open");
  });

  await t.test("routing no longer resolves the same way", (t) => {
    const { db, intake } = openFixture(t);
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Fix the login redirect loop on expired sessions",
    });
    assert.equal(proposal.recommendation, "create");
    // A Session covering the same work appears before confirmation.
    seedSesh(
      db,
      "sesh-late",
      "Login",
      "Fix the login redirect loop on expired sessions",
    );
    assert.throws(
      () =>
        intake.confirm("local:1", {
          projectId: "project",
          proposalId: proposal.proposalId,
          digest: proposal.digest,
          idempotencyKey: "confirm-1",
          decision: "confirm",
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "stale_revision" &&
        /now resolves to attach on sesh-late/.test(error.message),
    );
    assert.equal(counts(db).seshes, 1);
    assert.equal(counts(db).goals, 1);
  });

  await t.test("the target Session was canceled", (t) => {
    const { db, intake } = openFixture(t);
    seedSesh(db, "sesh-login", "Login", "Fix the login redirect loop");
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Fix the login redirect loop on expired sessions",
    });
    db.exec("UPDATE seshes SET status = 'canceled' WHERE id = 'sesh-login'");
    assert.throws(
      () =>
        intake.confirm("local:1", {
          projectId: "project",
          proposalId: proposal.proposalId,
          digest: proposal.digest,
          idempotencyKey: "confirm-1",
          decision: "confirm",
        }),
      (error: unknown) =>
        error instanceof ConductorError && error.code === "stale_revision",
    );
    assert.equal(counts(db).goals, 1);
  });

  await t.test("the proposal expired", (t) => {
    const { db, intake, advance } = openFixture(t);
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Migrate the deployment pipeline to a new runner",
      ttlSeconds: 60,
    });
    advance(61);
    assert.equal(intake.get("project", proposal.proposalId).confirmable, false);
    assert.throws(
      () =>
        intake.confirm("local:1", {
          projectId: "project",
          proposalId: proposal.proposalId,
          digest: proposal.digest,
          idempotencyKey: "confirm-1",
          decision: "confirm",
        }),
      (error: unknown) =>
        error instanceof ConductorError && error.code === "expired",
    );
    assert.equal(counts(db).seshes, 0);
  });
});

test("a confirmation must quote the exact proposal digest", (t) => {
  const { db, intake } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  assert.throws(
    () =>
      intake.confirm("local:1", {
        projectId: "project",
        proposalId: proposal.proposalId,
        digest: "0".repeat(64),
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "digest_mismatch",
  );
  assert.equal(counts(db).seshes, 0);
  // The digest covers content, so editing stored content invalidates it.
  db.exec(
    "UPDATE conductor_proposals SET state = 'open' WHERE id = '" +
      proposal.proposalId +
      "'",
  );
  assert.throws(
    () =>
      db.exec(
        `UPDATE conductor_proposals SET content = '{"tampered":true}' WHERE id = '${proposal.proposalId}'`,
      ),
    /immutable once written/,
  );
});

test("a proposal is invisible and unusable from another project", (t) => {
  const { db, intake } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  // The same refusal as a proposal that does not exist: no existence oracle.
  for (const act of [
    () => intake.get("other", proposal.proposalId),
    () =>
      intake.confirm("local:1", {
        projectId: "other",
        proposalId: proposal.proposalId,
        digest: proposal.digest,
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    () => intake.get("project", "id-does-not-exist"),
  ]) {
    assert.throws(
      act,
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "not_found" &&
        error.message === "Proposal not found in project",
    );
  }
  assert.equal(counts(db).seshes, 0);
  assert.equal(intake.get("project", proposal.proposalId).state, "open");
});

test("an unknown project is refused before any routing happens", (t) => {
  const { intake } = openFixture(t);
  assert.throws(
    () =>
      intake.propose("local:1", {
        projectId: "absent",
        idempotencyKey: "key-1",
        intent: "Migrate the deployment pipeline to a new runner",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "not_found",
  );
});

test("duplicate requests replay rather than duplicating effect", async (t) => {
  await t.test("the same proposal request returns the same proposal", (t) => {
    const { db, intake } = openFixture(t);
    const request = {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Migrate the deployment pipeline to a new runner",
    };
    const first = intake.propose("local:1", request);
    const second = intake.propose("local:1", request);
    assert.equal(second.replayed, true);
    assert.equal(second.proposal.proposalId, first.proposal.proposalId);
    assert.equal(second.proposal.digest, first.proposal.digest);
    assert.equal(
      Object.values(
        db.prepare("SELECT count(*) FROM conductor_proposals").get() ?? {},
      )[0],
      1,
    );
  });

  await t.test("the same key over different text is a conflict", (t) => {
    const { intake } = openFixture(t);
    intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Migrate the deployment pipeline to a new runner",
    });
    assert.throws(
      () =>
        intake.propose("local:1", {
          projectId: "project",
          idempotencyKey: "key-1",
          intent: "Something else entirely",
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "idempotency_conflict",
    );
  });

  await t.test("a replayed confirmation creates nothing twice", (t) => {
    const { db, intake } = openFixture(t);
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Migrate the deployment pipeline to a new runner",
    });
    const confirmation = {
      projectId: "project",
      proposalId: proposal.proposalId,
      digest: proposal.digest,
      idempotencyKey: "confirm-1",
      decision: "confirm" as const,
    };
    const first = intake.confirm("local:1", confirmation);
    const second = intake.confirm("local:1", confirmation);
    assert.equal(first.replayed, false);
    assert.equal(second.replayed, true);
    assert.equal(second.sesh?.id, first.sesh?.id);
    assert.equal(second.goal?.goalId, first.goal?.goalId);
    assert.equal(counts(db).seshes, 1);
    assert.equal(counts(db).goals, 1);
  });

  await t.test(
    "a second confirmation under a new key is already decided",
    (t) => {
      const { db, intake } = openFixture(t);
      const { proposal } = intake.propose("local:1", {
        projectId: "project",
        idempotencyKey: "key-1",
        intent: "Migrate the deployment pipeline to a new runner",
      });
      const confirmation = {
        projectId: "project",
        proposalId: proposal.proposalId,
        digest: proposal.digest,
        decision: "confirm" as const,
      };
      intake.confirm("local:1", {
        ...confirmation,
        idempotencyKey: "confirm-1",
      });
      assert.throws(
        () =>
          intake.confirm("local:1", {
            ...confirmation,
            idempotencyKey: "confirm-2",
          }),
        (error: unknown) =>
          error instanceof ConductorError && error.code === "already_decided",
      );
      assert.equal(counts(db).seshes, 1);
      assert.equal(counts(db).goals, 1);
    },
  );

  await t.test("one key cannot carry two different confirmations", (t) => {
    const { intake } = openFixture(t);
    const { proposal } = intake.propose("local:1", {
      projectId: "project",
      idempotencyKey: "key-1",
      intent: "Migrate the deployment pipeline to a new runner",
    });
    intake.confirm("local:1", {
      projectId: "project",
      proposalId: proposal.proposalId,
      digest: proposal.digest,
      idempotencyKey: "confirm-1",
      decision: "confirm",
    });
    assert.throws(
      () =>
        intake.confirm("local:1", {
          projectId: "project",
          proposalId: proposal.proposalId,
          digest: proposal.digest,
          idempotencyKey: "confirm-1",
          decision: "cancel",
        }),
      (error: unknown) =>
        error instanceof ConductorError &&
        error.code === "idempotency_conflict",
    );
  });
});

test("only the actor that raised a proposal may confirm it", (t) => {
  const { db, intake } = openFixture(t);
  const { proposal } = intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  });
  assert.throws(
    () =>
      intake.confirm("local:2", {
        projectId: "project",
        proposalId: proposal.proposalId,
        digest: proposal.digest,
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "unauthorized",
  );
  assert.equal(counts(db).seshes, 0);
  assert.equal(intake.get("project", proposal.proposalId).state, "open");

  // The check is authorization, not identity: a permitting policy allows it.
  const permissive = openFixture(t, true);
  const raised = permissive.intake.propose("local:1", {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  }).proposal;
  const outcome = permissive.intake.confirm("local:2", {
    projectId: "project",
    proposalId: raised.proposalId,
    digest: raised.digest,
    idempotencyKey: "confirm-1",
    decision: "confirm",
  });
  assert.equal(outcome.decidedBy, "local:2");
});

test("input is validated before anything is recorded", (t) => {
  const { db, intake } = openFixture(t);
  const base = {
    projectId: "project",
    idempotencyKey: "key-1",
    intent: "Migrate the deployment pipeline to a new runner",
  };
  const bad: Record<string, unknown>[] = [
    { ...base, intent: "   " },
    { ...base, intent: "x".repeat(2001) },
    { ...base, idempotencyKey: "" },
    { ...base, ttlSeconds: 0 },
    { ...base, ttlSeconds: 86_401 },
    { ...base, ttlSeconds: 1.5 },
    { ...base, examples: "not a list" },
    { ...base, examples: Array.from({ length: 51 }, () => "x") },
    { ...base, title: "x".repeat(201) },
  ];
  for (const request of bad) {
    assert.throws(
      () => intake.propose("local:1", request as never),
      (error: unknown) =>
        error instanceof ConductorError && error.code === "invalid_input",
      `expected a refusal for ${JSON.stringify(request).slice(0, 80)}`,
    );
  }
  assert.equal(
    Object.values(
      db.prepare("SELECT count(*) FROM conductor_proposals").get() ?? {},
    )[0],
    0,
  );

  assert.throws(
    () =>
      intake.confirm("local:1", {
        projectId: "project",
        proposalId: "id-001",
        digest: "not-a-digest",
        idempotencyKey: "confirm-1",
        decision: "confirm",
      }),
    (error: unknown) =>
      error instanceof ConductorError && error.code === "invalid_input",
  );
});

test("the headless CLI runs goal to confirmed Session end to end", (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "flock-conductor-cli-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  const repo = join(root, "repo");
  mkdirSync(repo, { mode: 0o700 });
  execFileSync("/usr/bin/git", ["init", "--quiet", "--template="], {
    cwd: repo,
    env: {
      PATH: "/usr/bin:/bin",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    },
    stdio: "pipe",
  });

  const entry = fileURLToPath(
    new URL("../apps/cli/src/main.ts", import.meta.url),
  );
  function cli(command: string, payload?: unknown) {
    const args = [
      "--disable-warning=ExperimentalWarning",
      entry,
      state,
      command,
    ];
    if (payload !== undefined) args.push(JSON.stringify(payload));
    const run = spawnSync(process.execPath, args, {
      env: { TZ: "UTC" },
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.ifError(run.error);
    return {
      status: run.status,
      body: JSON.parse((run.stdout || run.stderr).trim()) as {
        ok: boolean;
        result?: Record<string, never>;
        error?: { code: string; message: string };
      },
    };
  }

  assert.equal(cli("init").body.ok, true);
  const project = cli("project.register", { root: repo });
  assert.equal(project.body.ok, true, JSON.stringify(project.body));
  const projectId = (project.body.result as unknown as { id: string }).id;

  // conductor.propose is reachable from --help, so a client can discover it.
  const help = JSON.parse(
    spawnSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", entry, "--help"],
      { env: { TZ: "UTC" }, encoding: "utf8" },
    ).stdout,
  ) as { result: { commands: string[] } };
  for (const name of [
    "conductor.propose",
    "conductor.get",
    "conductor.confirm",
  ]) {
    assert.ok(help.result.commands.includes(name), `${name} is listed`);
  }

  const proposed = cli("conductor.propose", {
    projectId,
    idempotencyKey: "cli-propose-1",
    intent: "Add a monthly invoice export to the billing page",
  });
  assert.equal(proposed.body.ok, true, JSON.stringify(proposed.body));
  const proposal = (
    proposed.body.result as unknown as {
      proposal: { proposalId: string; digest: string; recommendation: string };
    }
  ).proposal;
  assert.equal(proposal.recommendation, "create");
  // No Session yet: the proposal alone changed no product state.
  assert.deepEqual(
    (cli("sesh.list", { projectId }).body.result as unknown as unknown[])
      .length,
    0,
  );

  const confirmed = cli("conductor.confirm", {
    projectId,
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "cli-confirm-1",
    decision: "confirm",
  });
  assert.equal(confirmed.body.ok, true, JSON.stringify(confirmed.body));
  const outcome = confirmed.body.result as unknown as {
    action: string;
    dispatched: boolean;
    sesh: { id: string };
    goal: { intent: string };
  };
  assert.equal(outcome.action, "create");
  assert.equal(outcome.dispatched, false);
  assert.equal(
    outcome.goal.intent,
    "Add a monthly invoice export to the billing page",
  );

  const listed = cli("sesh.list", { projectId }).body.result as unknown as {
    id: string;
  }[];
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.id, outcome.sesh.id);

  // A typed refusal crosses the process boundary with its code intact.
  const again = cli("conductor.confirm", {
    projectId,
    proposalId: proposal.proposalId,
    digest: proposal.digest,
    idempotencyKey: "cli-confirm-2",
    decision: "confirm",
  });
  assert.equal(again.status, 2);
  assert.equal(again.body.ok, false);
  assert.equal(again.body.error?.code, "already_decided");
  assert.equal(
    (cli("sesh.list", { projectId }).body.result as unknown as unknown[])
      .length,
    1,
  );
});
