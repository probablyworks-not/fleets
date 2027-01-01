// CON-19 — the Conductor inside a Session: the second surface. The real
// commands, store, git worktrees and team machinery execute against a stand-in
// provider, so what this establishes is what the Conductor is *shown* and what
// asking is allowed to do — not that a real model answers well.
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
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  flockTaskWorkflowDigest,
  sessionBlocks,
  t3ProviderAdapter,
  type SessionFocus,
} from "@flock/runtime";
import { openStore, sqliteConductorLog } from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "../apps/cli/src/conductor-chat.ts";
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

const plan = {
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

const bare: SessionFocus = Object.freeze({
  seshId: "s1",
  title: "Finish the notes",
  goal: "The notes say DONE",
  doneWhen: ["src/notes.txt reads DONE"],
  status: "draft",
  planRevision: null,
  run: null,
  tasks: [],
  messages: [],
  holds: [],
  blockers: [],
  unknown: [],
});

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-ask-")));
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
  const says = async (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
    const seen = await chat("conductor.chat.status");
    fake.state.status = "running";
    fake.state.exists = false;
    return seen;
  };

  /** A ticket with a staffed, running team — work to ask about. */
  const working = async () => {
    await chat("conductor.chat.send", {
      ...model,
      text: "Finish the notes",
      idempotencyKey: "ask-1",
    });
    const asked = await says({
      reply: "One ticket.",
      tickets: [{ title: "Finish notes", goal: "The notes say DONE" }],
    });
    const made = await chat("conductor.chat.ticket", {
      turnKey: asked.messages[0].turnKey,
      index: 0,
    });
    const seshId = made.messages[0].tickets[0].seshId as string;
    fake.state.status = "running";
    await chat("conductor.team.propose", {
      ...model,
      seshId,
      idempotencyKey: "team",
    });
    const proposed = (await says(plan)).messages.at(-1);
    fake.state.status = "running";
    await chat("conductor.team.start", {
      turnKey: proposed.turnKey,
      digest: proposed.team.digest,
    });
    await chat("conductor.team.advance", { turnKey: proposed.turnKey });
    return { seshId, turnKey: proposed.turnKey as string };
  };

  /** The prompt an asking turn was sent, read back off the record. */
  const promptOf = (turnKey: string): string =>
    String(fake.state.input.brief ?? "") || turnKey;

  return {
    db,
    dir,
    repo,
    projectId,
    call,
    chat,
    fake,
    host,
    model,
    says,
    working,
    promptOf,
  };
}

test("CON-19: asking inside a Session is one turn of the same conversation", async (t) => {
  const s = await setup(t);
  const { seshId, turnKey } = await s.working();
  // The team's own state before the question, so "reading does not touch them"
  // can be checked against the work itself rather than against a call count
  // that the Conductor's own turn also moves.
  const stateOf = async () => {
    const seen = await s.chat("conductor.chat.get");
    const run = seen.messages.find((m: Json) => m.turnKey === turnKey)?.team
      ?.run;
    return JSON.stringify([run?.state, run?.tasks]);
  };
  const before = await stateOf();

  await s.chat("conductor.ask", {
    ...s.model,
    seshId,
    text: "What is happening here?",
    idempotencyKey: "q1",
  });
  const seen = await s.says("The backend engineer is on task build, launched.");
  const last = seen.messages.at(-1);
  assert.equal(last.state, "answered");
  assert.match(last.reply, /backend engineer is on task build/);
  // Recorded against its Session, so the dock and the Session read the same
  // conversation rather than two that know different things.
  assert.equal(last.seshId, seshId);

  // One turn, and the agents it was asked about were not touched.
  const log = sqliteConductorLog(s.db)
    .recent(s.projectId, 200)
    .filter((event) => event.type === "turn.started");
  assert.equal(log.filter((e) => (e.payload as Json).kind === "ask").length, 1);
  assert.equal(
    await stateOf(),
    before,
    "no task of the Session it was asked about moved",
  );
});

test("CON-19: it is shown this Session's live state, from records", async (t) => {
  const s = await setup(t);
  const { seshId } = await s.working();
  await s.chat("conductor.ask", {
    ...s.model,
    seshId,
    text: "Who is on what?",
    idempotencyKey: "q2",
  });
  const prompt = String(s.fake.state.input.brief);

  // The Session block, with the plan, the run and the task graph in it.
  assert.match(prompt, /<<<SESSION/);
  assert.match(prompt, /Finish notes/);
  assert.match(prompt, /Accepted plan revision \d+/);
  assert.match(prompt, /The team run is (ready|running)/);
  assert.match(prompt, /build \(backend\)/);
  // And the rule that makes the answer worth reading.
  assert.match(prompt, /A task is finished only when its check passed/);
  assert.match(prompt, /say you do not know it/);
});

test("CON-19: asking cannot become acting", async (t) => {
  const s = await setup(t);
  const { seshId } = await s.working();
  await s.chat("conductor.ask", {
    ...s.model,
    seshId,
    text: "Add a second engineer and start them",
    idempotencyKey: "q3",
  });
  // The reply is shaped exactly like a team proposal. A turn that took its
  // `seshId` to mean "plan for this Session" would accept it.
  const seen = await s.says(plan);
  const last = seen.messages.at(-1);
  assert.equal(last.state, "answered");
  assert.equal(last.team, undefined, "no plan was taken from an answer");
  assert.deepEqual(last.tickets, [], "and no ticket was created");
  // Nothing was authorized: the only grant is the one the fixture approved.
  const { agents } = await s.call("agent.list", { projectId: s.projectId });
  assert.equal(agents.filter((a: Json) => a.role === "backend").length, 1);
  assert.ok(seshId);
});

test("CON-19: an asking turn reads no files", async (t) => {
  const s = await setup(t);
  const { seshId } = await s.working();
  await s.chat("conductor.ask", {
    ...s.model,
    seshId,
    text: "What does the check prove?",
    idempotencyKey: "q4",
  });
  const prompt = String(s.fake.state.input.brief);
  // The prompt says so, rather than leaving the model to ask and be ignored.
  assert.match(prompt, /You cannot ask for the contents of files here/);
  // And the reading step the chat turn offers is not in this one.
  assert.doesNotMatch(prompt, /You will be shown them and asked again/);
  // Asking for one anyway opens nothing: the answer is an answer.
  const seen = await s.says({ reply: "x", read: ["src/notes.txt"] });
  assert.equal(seen.messages.at(-1).read.length, 0, "no file was opened");
});

test("CON-19: the dock and the Session are one Conductor, not two", async (t) => {
  const s = await setup(t);
  const { seshId } = await s.working();
  await s.chat("conductor.ask", {
    ...s.model,
    seshId,
    text: "Is the reviewer waiting on the engineer?",
    idempotencyKey: "q5",
  });
  await s.says("Yes. The reviewer's task comes after the engineer's.");

  // Now ask at project level. The same conversation is in front of it: what
  // was asked inside the Session, and what it answered. This is the difference
  // between one Conductor with two surfaces and a second one that knows less.
  await s.chat("conductor.chat.send", {
    ...s.model,
    text: "Remind me what you said about the reviewer",
    idempotencyKey: "q6",
  });
  const prompt = String(s.fake.state.input.brief);
  assert.match(prompt, /Is the reviewer waiting on the engineer\?/);
  assert.match(prompt, /The reviewer's task comes after the engineer's\./);
  // And it is the dock's own brief, not the Session's.
  assert.doesNotMatch(prompt, /<<<SESSION/);
});

test("CON-19: the Session block keeps 'none' and 'I could not look' apart", () => {
  // Nothing running and nothing unknown: the absence is stated as an absence.
  const quiet = sessionBlocks(bare).join("\n");
  assert.match(quiet, /Nothing is running in it right now\./);
  assert.match(quiet, /No plan has been accepted for it\./);
  assert.doesNotMatch(quiet, /cannot see/);

  // A source that could not be read is named, and the prompt requires saying
  // so. These are different facts and a reader must be able to tell them apart.
  const blind = sessionBlocks({
    ...bare,
    unknown: ["The team run could not be read: the repository has moved."],
  }).join("\n");
  assert.match(blind, /What you cannot see about this Session/);
  assert.match(blind, /the repository has moved/);
});

test("CON-19: what is held and what is blocked are named with their paths", () => {
  const said = sessionBlocks({
    ...bare,
    planRevision: 2,
    run: {
      state: "running",
      reason: null,
      detail: null,
      branch: "flock/s1",
      startedAt: "2027-01-01T00:00:00.000Z",
    },
    tasks: [
      {
        taskId: "build",
        role: "backend",
        agent: "Backend engineer",
        state: "running",
      },
      { taskId: "read", role: "reviewer", agent: "", state: "blocked" },
    ],
    messages: [
      {
        from: "agent a1",
        to: "agent a2",
        at: "2027-01-01T00:01:00.000Z",
        text: "The notes are written.",
      },
    ],
    holds: [
      {
        taskId: "build",
        owner: "Backend engineer",
        writePaths: ["src/notes.txt"],
        expiresAt: "2027-01-01T01:00:00.000Z",
      },
    ],
    blockers: [
      {
        kind: "approval",
        reference: "run-7",
        summary: "A permission request is waiting",
        since: "2027-01-01T00:02:00.000Z",
      },
    ],
  }).join("\n");

  assert.match(said, /on branch flock\/s1/);
  assert.match(said, /build \(backend\) — Backend engineer: running/);
  // An unstaffed task says so rather than reading as an unnamed agent.
  assert.match(said, /read \(reviewer\) — no agent yet: blocked/);
  assert.match(said, /The notes are written\./);
  assert.match(said, /holds src\/notes\.txt until/);
  assert.match(said, /approval run-7: A permission request is waiting/);
});
