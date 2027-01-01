// CON-04 over a stand-in T3: the real commands, store, git worktrees, checks,
// team run and gate. No model runs, so nothing here is evidence that a real
// Conductor plans well or writes a good check.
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
import {
  flockTaskWorkflowDigest,
  parseTeamReply,
  t3ProviderAdapter,
} from "@flock/runtime";
import { openStore } from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "../apps/cli/src/conductor-chat.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, any>;

const check = (wanted: string) =>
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

const plan = (wanted = "DONE\n") => ({
  reply: "One engineer finishes the notes, then a reviewer checks them.",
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
    code: check(wanted),
  },
});

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-ct-")));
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
  const call = async (command: string, input: Json): Promise<any> =>
    dispatch(
      db,
      join(dir, "objects"),
      join(dir, "memory-objects"),
      "local:test",
      command as Parameters<typeof dispatch>[4],
      input,
    );
  const { id: projectId } = await call("project.register", { root: repo });

  const fake = fakeT3();
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const chat = async (
    command: ConductorChatCommand,
    body: Json = {},
  ): Promise<any> =>
    conductorChatDispatch(
      db,
      dir,
      "local:test",
      command,
      { projectId, ...body },
      async () => host,
    );
  const model = {
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
  };
  /** The model finishes its turn with these words. */
  const says = async (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
    const seen = await chat("conductor.chat.status");
    fake.state.status = "running";
    fake.state.exists = false;
    return seen;
  };
  /** A ticket made from a suggestion, the way a person makes one. */
  const ticket = async () => {
    await chat("conductor.chat.send", {
      ...model,
      text: "Finish the notes",
      idempotencyKey: "ask",
    });
    const asked = await says({
      reply: "One ticket.",
      tickets: [{ title: "Finish notes", goal: "The notes say DONE" }],
    });
    const made = await chat("conductor.chat.ticket", {
      turnKey: asked.messages[0].turnKey,
      index: 0,
    });
    return made.messages[0].tickets[0].seshId as string;
  };
  const propose = async (seshId: string, reply: unknown, key = "team") => {
    fake.state.status = "running";
    await chat("conductor.team.propose", {
      ...model,
      seshId,
      idempotencyKey: key,
    });
    return (await says(reply)).messages.at(-1);
  };
  const advance = async (turnKey: string) => {
    const seen = await chat("conductor.team.advance", { turnKey });
    return seen.messages.at(-1).team;
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start")
      .length;
  return {
    fake,
    db,
    repo,
    dir,
    projectId,
    call,
    chat,
    ticket,
    propose,
    advance,
    starts,
  };
}

test("an approved proposal becomes a team run the Conductor reports", async (t) => {
  const s = await setup(t);
  const seshId = await s.ticket();
  const message = await s.propose(seshId, plan());
  assert.equal(message.seshId, seshId);
  assert.equal(message.team.problem, null);
  // The reviewer the proposal left out is added by code.
  assert.deepEqual(
    message.team.plan.tasks.map((task: Json) => [task.id, task.role]),
    [
      ["build", "backend"],
      ["review", "reviewer"],
    ],
  );
  const before = s.starts();
  assert.deepEqual(
    (await s.call("agent.list", { projectId: s.projectId })).agents,
    [],
    "a proposal creates nothing",
  );

  await assert.rejects(
    s.chat("conductor.team.start", {
      turnKey: message.turnKey,
      digest: "0".repeat(64),
    }),
    { code: "stale_revision" },
  );
  const approve = {
    turnKey: message.turnKey,
    digest: message.team.digest,
  };
  const started = (await s.chat("conductor.team.start", approve)).messages.at(
    -1,
  );
  assert.equal(started.team.run.state, "ready");
  assert.equal(s.starts(), before, "starting a team starts no agent by itself");
  await s.chat("conductor.team.start", approve);
  const { agents } = await s.call("agent.list", { projectId: s.projectId });
  assert.deepEqual(
    agents.map((agent: Json) => [agent.name, agent.permission]).sort(),
    [
      ["Backend engineer", "write"],
      [agents.find((a: Json) => a.role === "reviewer").name, "read"],
    ].sort(),
  );

  s.fake.state.status = "running";
  let team = await s.advance(message.turnKey);
  assert.equal(team.run.state, "running");
  assert.equal(s.starts(), before + 1);
  writeFileSync(
    join(String(s.fake.state.input.project), "src/notes.txt"),
    "DONE\n",
  );
  s.fake.state.reply = "finished";
  s.fake.state.status = "completed";
  team = await s.advance(message.turnKey);
  s.fake.state.status = "running";
  assert.equal(s.starts(), before + 2);
  s.fake.state.reply = "Looks right.\nVERDICT: accept";
  s.fake.state.status = "completed";
  team = await s.advance(message.turnKey);
  assert.equal(team.run.state, "complete");
  assert.deepEqual(
    team.run.tasks.map((task: Json) => task.state),
    ["verified", "verified"],
  );
  assert.equal(
    readFileSync(join(team.run.workspace, "src/notes.txt"), "utf8"),
    "DONE\n",
  );
  // Nothing is merged into the person's checkout.
  assert.equal(readFileSync(join(s.repo, "src/notes.txt"), "utf8"), "TODO\n");
});

test("a check that already passes starts nothing", async (t) => {
  const s = await setup(t);
  const seshId = await s.ticket();
  const message = await s.propose(seshId, plan("TODO\n"));
  const before = s.starts();
  await assert.rejects(
    s.chat("conductor.team.start", {
      turnKey: message.turnKey,
      digest: message.team.digest,
    }),
    /already passes/,
  );
  assert.equal(s.starts(), before);
  assert.equal(
    (await s.call("plan.heads", { projectId: s.projectId, seshId })).plan,
    null,
  );
});

test("BUG-090 a project with no commit yet cannot be started, and says why", async (t) => {
  const s = await setup(t);
  const seshId = await s.ticket();
  const message = await s.propose(seshId, plan());
  const before = s.starts();
  // Drop the baseline commit: the branch is unborn again, as in a project
  // that was initialised and staged but never committed.
  assert.equal(
    spawnSync("/usr/bin/git", ["update-ref", "-d", "refs/heads/main"], {
      cwd: s.repo,
      env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
    }).status,
    0,
  );
  await assert.rejects(
    s.chat("conductor.team.start", {
      turnKey: message.turnKey,
      digest: message.team.digest,
    }),
    (error: Error & { code?: string }) =>
      error.name === "BuildError" &&
      error.code === "stale_candidate" &&
      /no commit yet/.test(error.message) &&
      /Make a first commit/.test(error.message),
  );
  assert.equal(s.starts(), before);
});

test("an unusable plan is said so and cannot be started", async (t) => {
  const s = await setup(t);
  const seshId = await s.ticket();
  const bad = plan();
  bad.tasks[0]!.write = [".env"];
  const message = await s.propose(seshId, bad);
  assert.match(message.team.problem, /secrets file/);
  await assert.rejects(
    s.chat("conductor.team.start", {
      turnKey: message.turnKey,
      digest: message.team.digest,
    }),
    { code: "not_found" },
  );
});

test("plan rules", () => {
  const parse = (change: (value: Json) => void) => {
    const value: Json = plan();
    change(value);
    return parseTeamReply(JSON.stringify(value));
  };
  assert.equal(parse(() => {}).plan?.tasks.length, 2);
  for (const [change, why] of [
    [(v: Json) => (v.tasks[0].write = ["../out"]), /outside the project/],
    [(v: Json) => (v.tasks[0].write = ["/etc/x"]), /outside the project/],
    [(v: Json) => (v.tasks[0].role = "root"), /unknown role/],
    [(v: Json) => (v.tasks[0].role = "reviewer"), /does not write/],
    [(v: Json) => (v.tasks[0].after = ["missing"]), /not in the plan/],
    [(v: Json) => delete v.check, /no check/],
    [(v: Json) => (v.check.code += "\n// \u202E"), /hidden characters/],
    [(v: Json) => (v.check.tests = ["not there"]), /not in the check/],
  ] as const) {
    const result = parse(change);
    assert.equal(result.plan, null);
    assert.match(result.problem!, why);
  }
  const declined = parseTeamReply('{"reply":"Cannot be checked","tasks":[]}');
  assert.deepEqual([declined.plan, declined.problem], [null, null]);
});
