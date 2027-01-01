// CON-10 — one run, one approval, over a stand-in T3. The real commands,
// store, git worktrees, frozen checks and team machinery execute; the model is
// a fixture, so nothing here is evidence that a real Conductor sizes or
// specifies well. What it does establish is the shape of the run: what happens
// without a click, what stops and waits for one, and what the one approval
// covers.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  flockTaskWorkflowDigest,
  prdCheckName,
  t3ProviderAdapter,
} from "@flock/runtime";
import {
  openStore,
  sqliteConductorLog,
  sqliteConductorRuns,
} from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import { driveOnce } from "../apps/cli/src/conductor-driver.ts";
import {
  conductorRunDispatch,
  type ConductorRunCommand,
} from "../apps/cli/src/conductor-run.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, any>;

const checkCode = (wanted: string) =>
  [
    'import assert from "node:assert/strict";',
    'import { readFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'import test from "node:test";',
    'test("notes are finished", () => {',
    '  const file = join(process.env.FLOCK_CANDIDATE_ROOT, "src/notes.txt");',
    `  assert.equal(readFileSync(file, "utf8"), ${JSON.stringify(wanted)});`,
    "});",
  ].join("\n");

/** What the Conductor proposes when asked to plan one ticket's team. */
const teamPlan = {
  reply: "One engineer finishes the notes.",
  tasks: [
    {
      id: "build",
      role: "backend",
      result: "Finish the notes",
      write: ["src/notes.txt"],
      read: [],
      after: [],
    },
  ],
  check: {
    about: "The notes say DONE",
    tests: ["notes are finished"],
    code: checkCode("DONE\n"),
  },
};

/** A specification that `parsePrd` accepts. */
const goodPrd = [
  "# Notes finish",
  "",
  "## Problem",
  "",
  "The notes still say TODO.",
  "",
  "## Users and stories",
  "",
  "- As a reader, I want the notes finished, so that I can trust them.",
  "",
  "## Flows",
  "",
  "- The reader opens the notes and sees they are finished.",
  "",
  "## Functional requirements",
  "",
  "### Backend",
  "",
  "#### The notes file says DONE",
  "",
  "Checks: 1",
  "",
  "- The file `src/notes.txt` holds the finished text.",
  "",
  "### Frontend",
  "",
  "#### The notes are shown as finished",
  "",
  "Checks: 2",
  "",
  "- The reader sees the finished text where the notes are shown.",
  "",
  "## Acceptance checks",
  "",
  "1. `src/notes.txt` reads DONE.",
  "2. The reader sees DONE where the notes are shown.",
  "",
  "## Out of scope",
  "",
  "Anything else about the notes.",
  "",
  "## Open questions",
  "",
  "None.",
  "",
].join("\n");

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-run-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "captions");
  const dir = join(root, "state");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  const env = {
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (...args: string[]) =>
    assert.equal(spawnSync("/usr/bin/git", args, { cwd: repo, env }).status, 0);
  git("init", "--quiet", "--initial-branch=main");
  writeFileSync(join(repo, "src/notes.txt"), "TODO\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => db.close());

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const call = async (command: string, input: Json): Promise<any> =>
    dispatch(
      db,
      join(dir, "objects"),
      join(dir, "memory-objects"),
      "local:test",
      command as Parameters<typeof dispatch>[4],
      input,
    );
  /**
   * The run commands, over the stand-in provider. They go through the same
   * dispatch the router calls; only the host is a fixture.
   */
  const run = async (
    command: ConductorRunCommand,
    body: Json = {},
  ): Promise<any> =>
    conductorRunDispatch(
      db,
      dir,
      "local:test",
      command,
      { projectId, ...body },
      async () => host,
    );
  const { id: projectId } = await call("project.register", { root: repo });

  const model = {
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
  };
  /** Puts words in the Conductor's mouth for exactly the next turn. */
  const says = (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
  };
  const quiet = () => {
    fake.state.status = "running";
    fake.state.exists = false;
  };

  let runKey = "";
  const start = async (text: string, key = "r1"): Promise<Json> => {
    const view = await run("conductor.run.start", {
      text,
      idempotencyKey: key,
      ...model,
    });
    runKey = view.run.runKey;
    return view;
  };
  /** One step of the machine, exactly as the host driver takes it. */
  const step = async (): Promise<Json> =>
    run("conductor.run.status", { runKey });
  /** Steps until the stage stops changing, feeding nothing in between. */
  const settle = async (limit = 8): Promise<Json> => {
    let view = await step();
    for (let i = 0; i < limit; i += 1) {
      const next = await step();
      if (next.run.stage === view.run.stage) return next;
      view = next;
    }
    return view;
  };

  const intake = (over: Json = {}) => ({
    reply: "I can do this.",
    size: "small",
    risk: "low",
    category: "quick",
    roles: ["backend"],
    tickets: [
      {
        title: "Finish the notes",
        goal: "The notes say DONE",
        doneWhen: ["src/notes.txt reads DONE"],
      },
    ],
    ...over,
  });

  /** Start, size and staff one small ticket, stopping where it stops. */
  const toApproval = async (): Promise<Json> => {
    await start("Finish the notes");
    says(intake());
    let view = await step();
    quiet();
    assert.equal(view.run.stage, "staffing");
    view = await step(); // the ticket's Session
    view = await step(); // its team is proposed
    says(teamPlan);
    view = await step();
    quiet();
    view = await step(); // nothing left unplanned: assemble and stop
    return view;
  };

  const driver = {
    db,
    stateDirectory: dir,
    actor: "local:test",
    hostFactory: async () => host,
  };
  /** Conductor turns started. A `turn.started` is a model being woken. */
  const turns = () =>
    sqliteConductorLog(db)
      .recent(projectId, 200)
      .filter((event) => event.type === "turn.started").length;
  const events = (): string[] =>
    sqliteConductorRuns(db)
      .events(projectId, runKey)
      .map((event) => event.type);

  return {
    db,
    dir,
    repo,
    projectId,
    call,
    run,
    fake,
    host,
    model,
    driver,
    says,
    quiet,
    start,
    step,
    settle,
    intake,
    toApproval,
    turns,
    events,
    key: () => runKey,
  };
}

test("CON-10: asking starts the work and nothing is clicked", async (t) => {
  const s = await setup(t);
  const view = await s.start("Finish the notes");
  // One command, and the Conductor is already reading the request. The four
  // buttons the screenshots showed are gone from this path entirely.
  assert.equal(view.run.stage, "sizing");
  assert.deepEqual(view.run.envelope, null);
  assert.deepEqual(s.events(), ["run.started", "intake.dispatched"]);
  assert.equal(s.turns(), 1, "the intake turn, and only that");

  // Asking twice with the same key is the same run, not a second one.
  const again = await s.start("Finish the notes");
  assert.equal(again.run.runKey, view.run.runKey);
  assert.equal(s.turns(), 1);
  // A different ask under a used key is refused rather than silently retitled.
  await assert.rejects(s.start("Something else entirely"), /another request/);
});

test("CON-10: the Conductor names no number; code owns the envelope", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  s.says({
    ...s.intake(),
    // A model trying to set its own budget. Every one of these is discarded.
    runMinutes: 600,
    maxTickets: 99,
    repairsPerTask: 9,
  });
  const view = await s.step();
  s.quiet();
  assert.equal(view.run.envelope.size, "small");
  assert.equal(view.run.envelope.runMinutes, 20);
  assert.equal(view.run.envelope.maxTickets, 1);
  assert.equal(view.run.envelope.repairsPerTask, 1);
});

test("CON-10: small work is built without a specification", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  s.says(s.intake());
  const sized = await s.step();
  s.quiet();
  assert.equal(sized.run.stage, "staffing");
  assert.equal(sized.run.envelope.prd, false);
  assert.equal(sized.run.prdPath, null);
  assert.equal(sized.tickets.length, 1);
  assert.equal(sized.tickets[0].title, "Finish the notes");
  // The checks came from the intake, named by the Conductor, because there is
  // no document for them to come from.
  assert.deepEqual(sized.tickets[0].doneWhen, ["src/notes.txt reads DONE"]);
  assert.ok(s.events().includes("tickets.derived"));
});

test("CON-10: it stops at one summary and waits", async (t) => {
  const s = await setup(t);
  const view = await s.toApproval();
  assert.equal(view.run.stage, "awaiting_approval");
  assert.equal(typeof view.run.digest, "string");
  assert.equal(view.run.digest.length, 64);
  assert.equal(view.run.approvedAt, null);

  // Everything the person is being asked about is in the summary, and the
  // summary is built from records.
  assert.match(view.said, /Finish the notes/);
  assert.match(view.said, /The notes say DONE/);
  assert.equal(view.summary.tickets.length, 1);
  assert.ok(view.summary.tickets[0].seshId);
  assert.deepEqual(view.summary.tickets[0].writes, ["src/notes.txt"]);

  // And nothing has started. This is the line the single approval draws.
  const { agents } = await s.call("agent.list", { projectId: s.projectId });
  assert.equal(
    agents.filter((agent: Json) => agent.state === "running").length,
    0,
  );
  const steady = await s.step();
  assert.equal(steady.run.stage, "awaiting_approval");
  assert.equal(
    steady.run.digest,
    view.run.digest,
    "stepping a waiting run changes nothing",
  );
});

test("CON-10: approval is of the plan that was shown", async (t) => {
  const s = await setup(t);
  const view = await s.toApproval();
  await assert.rejects(
    s.run("conductor.run.approve", {
      runKey: s.key(),
      digest: "0".repeat(64),
    }),
    /not the plan you were shown/,
  );
  const still = await s.step();
  assert.equal(still.run.stage, "awaiting_approval");

  const approved = await s.run("conductor.run.approve", {
    runKey: s.key(),
    digest: view.run.digest,
  });
  assert.equal(approved.run.stage, "running");
  assert.ok(approved.run.approvedAt);
  assert.equal(approved.tickets[0].approved, true);
});

test("CON-10: one ticket can be approved on its own", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  s.says(
    s.intake({
      tickets: [
        { title: "First", goal: "One thing is true", doneWhen: ["a"] },
        { title: "Second", goal: "Another thing is true", doneWhen: ["b"] },
      ],
    }),
  );
  const sized = await s.step();
  s.quiet();
  // Small work is one ticket's worth by the table, whatever is offered.
  assert.equal(sized.run.envelope.maxTickets, 1);
  assert.equal(sized.tickets.length, 1);

  await assert.rejects(
    s.run("conductor.run.approve", {
      runKey: s.key(),
      digest: "0".repeat(64),
      ticket: 7,
    }),
    /not waiting for approval/,
  );
});

test("CON-10: medium work is specified first, by a ticket like any other", async (t) => {
  const s = await setup(t);
  await s.start("Add a notes page");
  s.says(s.intake({ size: "medium", category: "feature", tickets: [] }));
  const sized = await s.step();
  s.quiet();
  assert.equal(sized.run.stage, "specifying");
  assert.equal(sized.run.envelope.prd, true);
  assert.match(sized.run.prdPath, /^docs\/prd\/.+\.md$/);
  assert.ok(s.events().includes("prd.requested"));
  assert.ok(s.events().includes("prd.started"));

  // The scoping ticket is an ordinary team run with a frozen check, and that
  // check had to fail before the product manager was launched: the document
  // does not exist yet.
  const seshes = (await s.call("sesh.list", {
    projectId: s.projectId,
  })) as Json[];
  const scope = seshes.find((sesh) => sesh.title.startsWith("Scope:"));
  assert.ok(scope, "a Session was created for the scoping work");

  // Nothing derived while it is still being written.
  const waiting = await s.step();
  assert.equal(waiting.run.stage, "specifying");
  assert.equal(waiting.tickets.length, 0);
});

test("CON-10: a document that is not a specification never gets past the check", async (t) => {
  const s = await setup(t);
  await s.start("Add a notes page");
  s.says(s.intake({ size: "medium", category: "feature", tickets: [] }));
  await s.step();
  s.quiet();

  // The product manager's agent is launched by the host, not by this run.
  await driveOnce(s.driver);
  const workspace = String(s.fake.state.input.project);
  const view = await s.step();
  assert.equal(view.run.stage, "specifying");
  const file = join(workspace, view.run.prdPath);
  mkdirSync(dirname(file), { recursive: true });
  // Notes about a feature, not a specification of one.
  writeFileSync(file, "# Notes page\n\nSome thoughts about notes.\n");

  // The agent says it finished, repeatedly. The check reads the file and
  // disagrees, a repair runs, and the work blocks. What the agent said never
  // enters the decision.
  for (let pass = 0; pass < 6; pass += 1) {
    s.says("written");
    await driveOnce(s.driver);
    s.quiet();
  }
  const after = await s.settle();
  assert.equal(after.run.stage, "failed");
  assert.match(after.run.reason, /could not write the specification/);
  assert.equal(after.tickets.length, 0, "and nothing was derived from it");
  // The check is named after what it proves, and that is the name the plan
  // declares, so a receipt for it cannot be mistaken for a receipt for
  // something else.
  assert.equal(prdCheckName, "the specification is written and readable");
});

test("CON-10: the parser refuses a document the check let through, and says why", async (t) => {
  const s = await setup(t);
  await s.start("Add a notes page");
  s.says(s.intake({ size: "medium", category: "feature", tickets: [] }));
  await s.step();
  s.quiet();
  await driveOnce(s.driver);
  const workspace = String(s.fake.state.input.project);
  const view = await s.step();
  const file = join(workspace, view.run.prdPath);
  mkdirSync(dirname(file), { recursive: true });
  // Every heading in order, a story, a numbered check — so the frozen check
  // passes — but no requirement under either group. The frozen check is a
  // coarse subset of the parser on purpose; this is the gap between them.
  writeFileSync(
    file,
    goodPrd
      .split("\n")
      .filter((line) => !line.startsWith("- The "))
      .join("\n"),
  );
  for (const reply of ["written", "Reads right.\nVERDICT: accept"]) {
    s.says(reply);
    await driveOnce(s.driver);
    s.quiet();
  }
  const after = await s.settle();
  assert.equal(after.run.stage, "failed");
  // The parser's own words, so the person can see what to fix rather than a
  // paraphrase of it.
  assert.match(after.run.reason, /The specification was refused/);
  assert.match(after.run.reason, /no requirement bullets/);
  assert.ok(
    s.events().includes("prd.rejected"),
    "the refusal is in the record",
  );
  assert.equal(after.tickets.length, 0);
});

test("CON-10: tickets come out of the specification's own numbered checks", async (t) => {
  const s = await setup(t);
  await s.start("Add a notes page");
  s.says(s.intake({ size: "medium", category: "feature", tickets: [] }));
  await s.step();
  s.quiet();
  await driveOnce(s.driver);
  const workspace = String(s.fake.state.input.project);
  const view = await s.step();
  const file = join(workspace, view.run.prdPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, goodPrd);

  // Walk the scoping run to completion: the PM finishes, its check passes, the
  // reviewer accepts.
  for (const reply of ["written", "Reads right.\nVERDICT: accept"]) {
    s.says(reply);
    await driveOnce(s.driver);
    s.quiet();
  }
  const derived = await s.settle();
  assert.equal(
    derived.run.stage,
    "staffing",
    `stage was ${derived.run.stage}: ${derived.run.reason ?? ""}`,
  );
  assert.equal(derived.tickets.length, 2, "one per requirement group");
  // Copied verbatim from the document, numbers kept, so a check traces back to
  // the line it came from instead of being re-invented.
  assert.deepEqual(derived.tickets[0].doneWhen, [
    "1. `src/notes.txt` reads DONE.",
  ]);
  assert.deepEqual(derived.tickets[1].doneWhen, [
    "2. The reader sees DONE where the notes are shown.",
  ]);
  assert.ok(s.events().includes("prd.accepted"));
  // The backend group is written by the backend engineer and the frontend
  // group by the frontend engineer; neither reviews its own work.
  assert.ok(derived.tickets[0].roles.includes("backend"));
  assert.ok(derived.tickets[1].roles.includes("frontend"));
  assert.ok(derived.tickets.every((t: Json) => t.roles.includes("reviewer")));
});

test("CON-10: a ticket nobody can write stops the run instead of looking staffed", async (t) => {
  const s = await setup(t);
  await s.start("Work out what the notes page should be");
  // "scope" staffs a product manager and a reviewer, and nobody who writes
  // code. A specification for it that splits into backend and frontend groups
  // is a specification this template cannot build.
  s.says(s.intake({ size: "medium", category: "scope", tickets: [] }));
  const sized = await s.step();
  s.quiet();
  assert.equal(sized.run.stage, "specifying");
  await driveOnce(s.driver);
  const workspace = String(s.fake.state.input.project);
  const file = join(workspace, (await s.step()).run.prdPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, goodPrd);
  for (const reply of ["written", "Reads right.\nVERDICT: accept"]) {
    s.says(reply);
    await driveOnce(s.driver);
    s.quiet();
  }
  const after = await s.settle();
  assert.equal(after.run.stage, "failed");
  assert.match(after.run.reason, /can write/);
  // The alternative this guard rules out: two tickets staffed with a reviewer
  // apiece, which would read as a complete team and build nothing.
  assert.equal(after.tickets.length, 0);
});

test("CON-10: a run moves with nobody watching, and stops where it should", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  s.says(s.intake());
  // No `conductor.run.status` from a window: the host's pass is the only thing
  // touching this run.
  const first = await driveOnce(s.driver);
  s.quiet();
  assert.equal(first.open, 1);
  assert.equal(first.stepped, 1);
  assert.deepEqual(first.runFailures, []);

  let stage = "";
  for (let pass = 0; pass < 3; pass += 1) {
    await driveOnce(s.driver);
    if (pass === 1) {
      s.says(teamPlan);
      await driveOnce(s.driver);
      s.quiet();
    }
    stage = (await s.run("conductor.run.status", { runKey: s.key() })).run
      .stage;
  }
  assert.equal(stage, "awaiting_approval");

  // And there it stays. The driver has nothing to contribute to a decision
  // that is the person's, so it stops reading the run at all.
  const waiting = await driveOnce(s.driver);
  assert.equal(waiting.open, 0, "a run awaiting approval is not stepped");
  assert.equal(waiting.stepped, 0);
});

test("CON-10: stopping a run ends it, and the driver lets it go", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  const stopped = await s.run("conductor.run.stop", { runKey: s.key() });
  assert.equal(stopped.run.stage, "stopped");
  assert.equal(stopped.run.reason, "You stopped it");
  const pass = await driveOnce(s.driver);
  assert.equal(pass.open, 0);
  // Stopping twice is not an error and does not rewrite why it stopped.
  const again = await s.run("conductor.run.stop", { runKey: s.key() });
  assert.equal(again.run.reason, "You stopped it");
});

test("CON-10: a step that fails is reported, never thrown", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  // The checkout disappears under the run. The driver runs inside a host
  // process that must outlive any one project's breakage.
  rmSync(s.repo, { recursive: true, force: true });
  const pass = await driveOnce(s.driver);
  assert.equal(pass.open, 1);
  assert.equal(pass.stepped + pass.runFailures.length, 1);
  const again = await driveOnce(s.driver);
  assert.equal(again.open, 1, "and a later pass still runs");
});

test("CON-10: an unreadable reply asks for more scoping, not less", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  s.says("I could not answer in the shape you asked for.");
  const view = await s.step();
  s.quiet();
  // Medium by fallback, so the work routes through a specification rather than
  // being built from a reply nobody could parse.
  assert.equal(view.run.envelope.size, "medium");
  assert.equal(view.run.stage, "specifying");
});

test("CON-17: a real run narrates itself from its own records", async (t) => {
  const s = await setup(t);
  const view = await s.toApproval();
  const said = (view.narration as Json[]).map((line) => line.text).join("\n");

  // The stand-up the person actually wanted: what was asked, what it was
  // judged to be, what the tickets are, and that nothing starts yet.
  assert.match(said, /You asked: "Finish the notes"/);
  assert.match(said, /small quick change work/);
  assert.match(said, /1 ticket from the request: "Finish the notes"/);
  assert.match(said, /Nothing starts until you say go/);
  // And no stage in it was invented: every line names the event it came from.
  const types = (view.narration as Json[]).map((line) => line.type);
  const recorded = s.events();
  assert.ok(types.every((type: string) => recorded.includes(type)));

  // Nothing the Conductor said about its own plan is in the account. The
  // fixture's reply is a marker precisely so this can be checked.
  assert.doesNotMatch(said, /I can do this/);

  const approved = await s.run("conductor.run.approve", {
    runKey: s.key(),
    digest: view.run.digest,
  });
  assert.match(
    (approved.narration as Json[]).map((line) => line.text).join("\n"),
    /You approved "Finish the notes"\. Starting\./,
  );
  // Once it is running, each ticket reports where it has got to, from the
  // team's own projection rather than from anything an agent said.
  const running = await s.step();
  assert.ok(Array.isArray(running.progress));
  const second = await s.step();
  assert.match(second.progress.join("\n"), /"Finish the notes" is \w+: \d+ of/);
});

test("CON-10: the run is listed and its history is kept", async (t) => {
  const s = await setup(t);
  await s.start("Finish the notes");
  const { runs } = await s.run("conductor.run.list");
  assert.equal(runs.length, 1);
  assert.equal(runs[0].ask, "Finish the notes");
  assert.equal(runs[0].stage, "sizing");

  s.says(s.intake());
  await s.step();
  s.quiet();
  // Every stage it passed through is still in the record afterwards.
  assert.deepEqual(s.events().slice(0, 3), [
    "run.started",
    "intake.dispatched",
    "run.sized",
  ]);
});
