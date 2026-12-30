// A two-agent team over the real commands, store, git worktrees, checks and
// gate, with a stand-in T3. No provider, socket or server runs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { flockTaskWorkflowDigest, t3ProviderAdapter } from "@flock/runtime";
import { openStore } from "@flock/store";
import { agentDispatch } from "../apps/cli/src/agents.ts";
import { dispatch } from "../apps/cli/src/commands.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { teamDispatch, type TeamCommand } from "../apps/cli/src/team.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, any>;
const wanted = "DONE MARKER-123\n";

async function setup(
  t: TestContext,
  options: { maxRepairs?: number; conductor?: boolean } = {},
) {
  const file = options.conductor ? "src/notes.txt" : "notes.txt";
  const ids = options.conductor
    ? (["backend", "reviewer"] as const)
    : (["build", "review"] as const);
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-team-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const dir = join(root, "state");
  const verifierRoot = join(root, "verifier");
  mkdirSync(repo);
  mkdirSync(verifierRoot, { mode: 0o700 });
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
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, file), "MARKER-123\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
  writeFileSync(
    join(verifierRoot, "check.test.ts"),
    [
      'import assert from "node:assert/strict";',
      'import { readFileSync } from "node:fs";',
      'import test from "node:test";',
      'test("notes hold the marker", () => {',
      `  const notes = process.env.FLOCK_CANDIDATE_ROOT + "/${file}";`,
      `  assert.equal(readFileSync(notes, "utf8"), ${JSON.stringify(wanted)});`,
      "});",
    ].join("\n"),
  );

  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => db.close());
  const call = async (command: string, input: Json): Promise<any> =>
    dispatch(
      db,
      join(dir, "objects"),
      join(dir, "memory-objects"),
      "local:test",
      command as never,
      input,
    );
  const { id: projectId } = await call("project.register", { root: repo });
  const staffed = async () => {
    const proposed = await call("conductor.propose", {
      projectId,
      idempotencyKey: "goal",
      intent: "Finish the notes",
    });
    const confirmed = await call("conductor.confirm", {
      projectId,
      proposalId: proposed.proposal.proposalId,
      digest: proposed.proposal.digest,
      idempotencyKey: "confirm",
      decision: "confirm",
    });
    const sesh = { projectId, seshId: confirmed.sesh.id as string };
    const { plan } = await call("conductor.staff", {
      ...sesh,
      expectedRevision: 0,
      goalId: confirmed.goal.goalId,
      goalRevision: confirmed.goal.revision,
      intent: confirmed.goal.intent,
      template: "quick",
      assignments: [
        { role: "backend", scope: [{ path: "src", access: "write" }] },
        { role: "reviewer", scope: [{ path: "src", access: "read" }] },
      ],
    });
    return { sesh, plan };
  };
  const manual = async () => {
    const { event } = await call("sesh.register", {
      projectId,
      title: "Team",
      idempotencyKey: "team",
    });
    const sesh = { projectId, seshId: event.seshId as string };
    const goal = await call("goal.add", {
      ...sesh,
      intent: "Finish the notes",
    });
    const write = [{ path: file, access: "write" }];
    const read = [{ path: file, access: "read" }];
    const task = (
      id: string,
      role: string,
      scope: Json,
      dependsOn: string[],
    ) => ({
      id,
      role,
      goalId: goal.goalId,
      goalRevision: goal.revision,
      expectedResult: `${id} the notes`,
      risk: "low",
      scope,
      dependsOn,
    });
    const plan = await call("plan.propose", {
      ...sesh,
      expectedRevision: 0,
      contract: {
        scope: write,
        tasks: [
          task("build", "backend", write, []),
          task("review", "reviewer", read, ["build"]),
        ],
      },
    });
    return { sesh, plan };
  };
  const { sesh, plan } = await (options.conductor ? staffed() : manual());
  for (const taskId of ids) {
    const at = { ...sesh, planRevision: plan.revision, taskId };
    const definition = await call("check.freeze", {
      ...at,
      artifactId: `check-${taskId}`,
      expectedRevision: 0,
      trustedFixture: true,
      verifierRoot,
      entry: "check.test.ts",
      paths: ["check.test.ts"],
      expectedTests: ["notes hold the marker"],
      timeoutMs: 20000,
    });
    const contract = await call("acceptance.propose", {
      ...at,
      expectedRevision: 0,
      criteria: [
        {
          id: "marker",
          required: true,
          weightBps: 10000,
          expected: "Notes hold the marker",
          check: { id: "node", version: 1, definition },
        },
      ],
    });
    await call("acceptance.decide", {
      ...at,
      revision: contract.revision,
      digest: contract.digest,
      decision: "approved",
    });
  }

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const factory = async () => host;
  const agent = async (name: string, role: string, permission: string) => {
    const made: any = await agentDispatch(
      db,
      dir,
      "local:test",
      "agent.create",
      {
        projectId,
        idempotencyKey: name,
        name,
        role,
        provider: "claude",
        instanceId: "claudeAgent",
        model: "claude-sonnet-5-6",
        effort: "low",
        permission,
      },
      factory,
    );
    await call("session.member.add", {
      ...sesh,
      agentId: made.agentId,
      idempotencyKey: `join-${name}`,
    });
    await call("task.assign", {
      ...sesh,
      planRevision: plan.revision,
      taskId: role === "backend" ? ids[0] : ids[1],
      agentId: made.agentId,
      idempotencyKey: `assign-${name}`,
    });
    return made.agentId as string;
  };
  const ada = await agent("Ada", "backend", "write");
  const rex = await agent("Rex", "reviewer", "read");

  const time = { skewMs: 0 };
  const team = async (command: TeamCommand, input: Json = {}): Promise<any> =>
    teamDispatch(
      db,
      dir,
      "local:test",
      command,
      { ...sesh, ...input },
      factory,
      () => new Date(Date.now() + time.skewMs),
    );
  const request = {
    planRevision: plan.revision,
    executeCandidateChecks: true,
    ...(options.maxRepairs === undefined
      ? {}
      : { maxRepairs: options.maxRepairs }),
  };
  const authorize = async () => {
    const prepared = await team("team.prepare", request);
    return team("team.authorize", {
      ...request,
      approvedDigest: prepared.digest,
      idempotencyKey: "go",
    });
  };
  /** Advance once; a newly started fake run begins as running. */
  const advance = async () => {
    const result = await team("team.advance");
    if (result.state === "started") fake.state.status = "running";
    return result;
  };
  const worktree = () => fake.state.input.project as string;
  const brief = () => fake.state.input.brief as string;
  /** The fake agent leaves this file and says this. */
  const finish = (content: string | null, reply: string) => {
    if (content !== null) writeFileSync(join(worktree(), file), content);
    fake.state.reply = reply;
    fake.state.status = "completed";
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start")
      .length;
  return {
    ...fake,
    db,
    repo,
    call,
    sesh,
    ada,
    rex,
    team,
    request,
    authorize,
    advance,
    worktree,
    brief,
    finish,
    starts,
    time,
  };
}

const taskStates = (status: Json) =>
  status.tasks.map((task: Json) => [task.taskId, task.state]);

test("a failed check is repaired, handed to a reviewer and accepted", async (t) => {
  const s = await setup(t);
  await assert.rejects(
    s.team("team.prepare", { ...s.request, executeCandidateChecks: false }),
    { code: "needs_approval" },
  );
  await assert.rejects(
    s.team("team.authorize", {
      ...s.request,
      approvedDigest: "0".repeat(64),
      idempotencyKey: "no",
    }),
    { code: "stale_revision" },
  );
  assert.equal(s.starts(), 0);
  await s.authorize();

  const first = await s.advance();
  assert.deepEqual([first.state, first.taskId], ["started", "build"]);
  assert.match(s.brief(), /Your teammates: "Rex" \(reviewer\)/);
  assert.equal((await s.advance()).state, "running");
  assert.equal(s.starts(), 1);

  s.finish("wrong\n", "done\nMESSAGE-TO Rex: check the trailing newline");
  const wrongTree = s.worktree();
  const repair = await s.advance();
  assert.deepEqual([repair.state, repair.taskId], ["started", "build"]);
  assert.match(s.brief(), /Independent checks failed on your work/);
  assert.notEqual(s.worktree(), wrongTree);
  // The repair starts from the failed work, not from the checkout.
  assert.equal(
    readFileSync(join(s.worktree(), "notes.txt"), "utf8"),
    "wrong\n",
  );

  s.finish(wanted, "fixed the file");
  const review = await s.advance();
  assert.deepEqual([review.state, review.taskId], ["started", "review"]);
  assert.equal(readFileSync(join(s.worktree(), "notes.txt"), "utf8"), wanted);
  assert.match(s.brief(), /question from "Ada" \(backend\)/);
  assert.match(s.brief(), /check the trailing newline/);
  // Only the report of the run that passed, not of the one that failed.
  assert.equal(s.brief().match(/Task build passed its checks/g)?.length, 1);
  assert.match(s.brief(), /fixed the file/);
  assert.match(s.brief(), /"VERDICT: accept"/);

  s.finish(null, "Looks right.\nVERDICT: accept");
  assert.equal((await s.advance()).state, "complete");
  const status = await s.team("team.status");
  assert.equal(status.state, "complete");
  assert.deepEqual(taskStates(status), [
    ["build", "verified"],
    ["review", "verified"],
  ]);
  assert.equal(s.starts(), 3);
  // The person's checkout is untouched.
  assert.equal(readFileSync(join(s.repo, "notes.txt"), "utf8"), "MARKER-123\n");
  const { messages } = await s.call("message.list", s.sesh);
  assert.ok(messages.every((m: Json) => m.deliveries.length <= 1));
});

test("a review that requests changes sends the writer back, once", async (t) => {
  const s = await setup(t);
  await s.authorize();
  await s.advance();
  s.finish(wanted, "done");
  assert.equal((await s.advance()).taskId, "review");
  s.finish(null, "Name the file better.\nVERDICT: changes-requested");
  const repair = await s.advance();
  assert.equal(repair.taskId, "build");
  assert.match(s.brief(), /The review of task build requests changes/);
  assert.match(s.brief(), /Name the file better/);

  s.finish(wanted, "renamed nothing, explained");
  const again = await s.advance();
  assert.equal(again.taskId, "review");
  s.finish(null, "Still no.\nVERDICT: changes-requested");
  const blocked = await s.advance();
  assert.deepEqual(
    [blocked.state, blocked.reason],
    ["blocked", "repair_limit"],
  );
  assert.equal((await s.advance()).state, "blocked");
  assert.equal(s.starts(), 4);
});

test("no verdict, no repairs left and a failed run all stop for a person", async (t) => {
  const s = await setup(t, { maxRepairs: 0 });
  await s.authorize();
  await s.advance();
  s.finish("wrong\n", "done");
  assert.deepEqual(await s.advance().then((r) => [r.state, r.reason]), [
    "blocked",
    "repair_limit",
  ]);

  const other = await setup(t);
  await other.authorize();
  await other.advance();
  other.finish(wanted, "done");
  await other.advance();
  other.finish(null, "I looked at it.");
  assert.deepEqual(await other.advance().then((r) => [r.state, r.reason]), [
    "blocked",
    "review_inconclusive",
  ]);
});

test("knowledge added after consent blocks the next start", async (t) => {
  const s = await setup(t);
  await s.authorize();
  await s.advance();
  const record = await s.call("memory.propose", {
    scope: { kind: "project", projectId: s.sesh.projectId },
    kind: "rule",
    proposal: {
      content: { title: "new", summary: "new", body: "A new rule." },
      subject: "new",
      author: "user",
      confidence: "verified",
    },
  });
  await s.call("memory.decide", {
    scope: { kind: "project", projectId: s.sesh.projectId },
    memoryId: record.entry.memoryId,
    revision: 1,
    decision: "approved",
    digest: record.revision.digest,
  });
  s.finish(wanted, "done");
  assert.deepEqual(await s.advance().then((r) => [r.state, r.reason]), [
    "blocked",
    "knowledge_changed",
  ]);
  assert.equal(s.starts(), 1);
});

test("stop cancels the running agent and nothing starts afterwards", async (t) => {
  const s = await setup(t);
  await s.authorize();
  await s.advance();
  await assert.rejects(
    s.team("team.authorize", {
      ...s.request,
      approvedDigest: (await s.team("team.status")).digest,
      idempotencyKey: "second",
    }),
    { code: "invalid_state" },
  );
  const stopped = await s.team("team.stop");
  assert.equal(stopped.state, "stopped");
  assert.equal(s.state.status, "cancelled");
  assert.equal((await s.advance()).state, "stopped");
  assert.equal(s.starts(), 1);
});

test("a user's message reaches the agent in its next run only", async (t) => {
  const s = await setup(t);
  const sent = await s.call("message.send", {
    ...s.sesh,
    agentId: s.ada,
    body: "Keep the newline.",
    idempotencyKey: "m1",
  });
  assert.equal(sent.deliveries.length, 0);
  assert.equal(
    (
      await s.call("message.send", {
        ...s.sesh,
        agentId: s.ada,
        body: "Keep the newline.",
        idempotencyKey: "m1",
      })
    ).messageId,
    sent.messageId,
  );
  await assert.rejects(
    s.call("message.send", {
      ...s.sesh,
      agentId: s.ada,
      body: "Something else.",
      idempotencyKey: "m1",
    }),
    { code: "invalid_state" },
  );
  await s.authorize();
  await s.advance();
  assert.match(s.brief(), /note from the person/);
  s.finish(wanted, `ANSWER ${sent.messageId}: kept`);
  await s.advance();
  const { messages } = await s.call("message.list", s.sesh);
  const answer = messages.find((m: Json) => m.kind === "answer");
  assert.equal(answer.recipientKind, "user");
  assert.equal(answer.replyTo, sent.messageId);
  assert.equal(answer.depth, 1);
  assert.equal(messages[0].deliveries.length, 1);
});

test("a confirmed goal is staffed, run by named agents and verified", async (t) => {
  const s = await setup(t, { conductor: true });
  await s.authorize();
  const first = await s.advance();
  assert.deepEqual([first.state, first.taskId], ["started", "backend"]);
  s.finish(wanted, "done");
  const review = await s.advance();
  assert.deepEqual([review.state, review.taskId], ["started", "reviewer"]);
  s.finish(null, "VERDICT: accept");
  assert.equal((await s.advance()).state, "complete");
  assert.equal(s.starts(), 2);
});
