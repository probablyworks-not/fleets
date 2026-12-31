// The Conductor conversation over a fake T3. The real commands, store, adapters,
// brief and reply rules run; no model does, so nothing here is evidence that a
// real Conductor answers well.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  flockTaskWorkflowDigest,
  isSecretPath,
  parseChatReply,
  t3ProviderAdapter,
} from "@flock/runtime";
import { openStore, sqliteConductorLog } from "@flock/store";
import { dispatch } from "../apps/cli/src/commands.ts";
import {
  conductorChatDispatch,
  type ConductorChatCommand,
} from "../apps/cli/src/conductor-chat.ts";
import { unsettledWork } from "../apps/cli/src/host.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, unknown>;

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-chat-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "captions");
  const dir = join(root, "state");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  const git = (...args: string[]) =>
    spawnSync("/usr/bin/git", args, { cwd: repo });
  git("init", "--quiet");
  writeFileSync(join(repo, "README.md"), "Captions makes subtitles.\n");
  writeFileSync(join(repo, "src/math.ts"), "export const marker = 41;\n");
  writeFileSync(join(repo, ".env"), "TOKEN=do-not-send\n");
  writeFileSync(join(repo, "untracked.txt"), "not tracked\n");
  writeFileSync(join(root, "outside.txt"), "outside-the-project\n");
  symlinkSync(join(root, "outside.txt"), join(repo, "link.txt"));
  git("add", "README.md", "src/math.ts", ".env", "link.txt");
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
  const project = await call("project.register", { root: repo });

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
      { projectId: project.id, ...body },
      async () => host,
    );
  const send = (text: string, idempotencyKey = text) =>
    chat("conductor.chat.send", {
      text,
      idempotencyKey: idempotencyKey.replace(/[^A-Za-z0-9]/g, "-"),
      instanceId: "claudeAgent",
      model: "claude-sonnet-5-6",
      effort: "low",
    });
  const answer = async (reply: unknown) => {
    fake.state.reply =
      typeof reply === "string" ? reply : JSON.stringify(reply);
    fake.state.status = "completed";
    const seen = await chat("conductor.chat.status");
    fake.state.status = "running";
    fake.state.exists = false;
    return seen;
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start");
  const brief = () => String(fake.state.input.brief);
  const sessions = async () =>
    (await call("sesh.list", { projectId: project.id })) as Json[];
  return {
    fake,
    call,
    chat,
    send,
    answer,
    starts,
    brief,
    sessions,
    project,
    db,
  };
}

test("a message is one turn, and a ticket exists only after a click", async (t) => {
  const s = await setup(t);
  const sent = await s.send("What is the project about", "m1");
  assert.equal(sent.messages[0].state, "waiting");
  assert.equal(sent.active, sent.messages[0].turnKey);
  assert.match(s.brief(), /You are the Conductor of the project "captions"/);
  assert.match(s.brief(), /Captions makes subtitles/);
  assert.match(s.brief(), /src\/math\.ts/);
  for (const hidden of ["do-not-send", ".env", "untracked.txt"])
    assert.ok(!s.brief().includes(hidden), hidden);
  assert.ok(!s.brief().includes("outside-the-project"));
  assert.equal(unsettledWork(s.db).advice.length, 1);

  await assert.rejects(s.send("another one", "m2"), { code: "invalid_state" });
  await s.send("What is the project about", "m1");
  assert.equal(s.starts().length, 1, "a repeat sends nothing");
  assert.equal((await s.chat("conductor.chat.status")).active, sent.active);

  const answered = await s.answer({
    reply: "It makes subtitles.",
    tickets: [
      {
        title: "Fix add",
        goal: "add() returns the sum",
        doneWhen: ["add(1, 2) is 3"],
        roles: ["backend", "root"],
      },
      { title: "", goal: "dropped" },
    ],
    read: [],
  });
  const message = answered.messages[0];
  assert.equal(message.state, "answered");
  assert.equal(message.reply, "It makes subtitles.");
  assert.deepEqual(message.tickets[0].roles, ["backend"]);
  assert.equal(message.tickets.length, 1);
  assert.equal(message.dropped, 1);
  assert.equal(answered.active, null);
  assert.equal(unsettledWork(s.db).advice.length, 0);
  assert.deepEqual(await s.sessions(), [], "a suggestion creates nothing");

  const made = await s.chat("conductor.chat.ticket", {
    turnKey: message.turnKey,
    index: 0,
  });
  const seshId = made.messages[0].tickets[0].seshId;
  await s.chat("conductor.chat.ticket", {
    turnKey: message.turnKey,
    index: 0,
  });
  const sessions = await s.sessions();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]!.id, seshId);
  assert.equal(sessions[0]!.title, "Fix add");
  const goals = await s.call("goal.list", {
    projectId: s.project.id,
    seshId,
  });
  assert.equal(goals.length, 1);
  assert.deepEqual(goals[0].examples, ["add(1, 2) is 3"]);
  await assert.rejects(
    s.chat("conductor.chat.ticket", { turnKey: message.turnKey, index: 4 }),
    { code: "not_found" },
  );

  await s.send("and now?", "m3");
  assert.match(s.brief(), /- Fix add \[not started\]: add\(\) returns the sum/);
  assert.match(s.brief(), /conductor: It makes subtitles/);
  assert.match(s.brief(), /suggested ticket: Fix add, created/);
});

test("files are read on request, once, and never a secret", async (t) => {
  const s = await setup(t);
  await s.send("what does add return", "m1");
  const asked = await s.answer({
    reply: "",
    read: ["src/math.ts", ".env", "link.txt", "../outside.txt"],
  });
  assert.equal(asked.messages[0].state, "waiting");
  assert.equal(asked.messages[0].read.length, 4);
  assert.equal(s.starts().length, 2);
  assert.match(s.brief(), /export const marker = 41/);
  assert.ok(!s.brief().includes("do-not-send"));
  assert.ok(!s.brief().includes("outside-the-project"));

  const done = await s.answer({ reply: "41.", read: ["src/math.ts"] });
  assert.equal(done.messages[0].reply, "41.");
  assert.equal(s.starts().length, 2, "one request per message");
});

test("a turn that oversteps or fails is discarded and said so", async (t) => {
  const s = await setup(t);
  await s.send("one", "m1");
  s.fake.state.status = "waiting";
  s.fake.state.approvals = [
    {
      id: "r1",
      providerTurnId: "turn-1",
      status: "pending",
      kind: "command",
      responseCapability: { type: "live" },
    },
  ];
  let seen = await s.chat("conductor.chat.status");
  assert.equal(seen.messages[0].state, "failed");
  assert.match(seen.messages[0].reason, /use a tool/);
  s.fake.state.approvals = [];
  s.fake.state.exists = false;

  s.fake.state.status = "running";
  await s.send("two", "m2");
  seen = await s.chat("conductor.chat.stop");
  assert.equal(seen.messages[1].reason, "You stopped it");

  s.fake.state.exists = false;
  s.fake.state.status = "running";
  await s.send("three", "m3");
  seen = await s.answer("Plain words, not an object.");
  assert.equal(seen.messages[2].reply, "Plain words, not an object.");
  assert.deepEqual(seen.messages[2].tickets, []);

  s.fake.state.status = "running";
  s.fake.state.start = "lost-before";
  await s.send("four", "m4");
  s.fake.state.start = "ok";
  seen = await s.chat("conductor.chat.status");
  assert.match(seen.messages[3].reason, /never reached the model/);
  assert.equal(s.starts().length, 4, "nothing is resent on its own");
  assert.deepEqual(await s.sessions(), []);
});

test("a provider that is not eligible gets no message", async (t) => {
  const s = await setup(t);
  s.fake.state.auth = { status: "unauthenticated" };
  await assert.rejects(s.send("hello", "m1"), { code: "invalid_state" });
  assert.equal(s.starts().length, 0);
  assert.deepEqual((await s.chat("conductor.chat.get")).messages, []);
});

test("a long history sends back the newest turns that fit", async (t) => {
  const s = await setup(t);
  const log = sqliteConductorLog(s.db);
  const at = "2026-01-01T00:00:00.000Z";
  for (let i = 0; i < 80; i++) {
    log.append(s.project.id, `turn-${i}`, "turn.started", { text: `${i}` }, at);
    log.append(
      s.project.id,
      `turn-${i}`,
      "turn.reply",
      { reply: "x".repeat(12_000), tickets: [], dropped: 0, model: "m" },
      at,
    );
  }
  const seen = await s.chat("conductor.chat.get");
  assert.equal(seen.older, true);
  assert.equal(seen.messages.at(-1).text, "79");
  assert.ok(seen.messages.length < 80);
  assert.ok(Buffer.byteLength(JSON.stringify(seen)) < 1024 * 1024);
});

test("reply and path rules", () => {
  assert.equal(parseChatReply('```json\n{"reply":"hi"}\n```').reply, "hi");
  assert.equal(parseChatReply('{"reply":1}').reply, '{"reply":1}');
  assert.deepEqual(parseChatReply("{oops").tickets, []);
  for (const path of [
    ".env",
    "a/.env.local",
    "key.pem",
    "deploy/server.key",
    "secrets/x.txt",
    "config/credentials.json",
    ".ssh/config",
  ])
    assert.ok(isSecretPath(path), path);
  for (const path of ["src/env.ts", "README.md", "src/keys.ts"])
    assert.ok(!isSecretPath(path), path);
});
