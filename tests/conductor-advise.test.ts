// The live advisor over a fake T3. The real commands, store, adapters,
// validator, reducer and proposal path run; no model does, so nothing here is
// evidence that real advice is any good.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { flockTaskWorkflowDigest, t3ProviderAdapter } from "@flock/runtime";
import { openStore } from "@flock/store";
import { adviseDispatch, type AdviseCommand } from "../apps/cli/src/advise.ts";
import { dispatch } from "../apps/cli/src/commands.ts";
import type { NativeHost } from "../apps/cli/src/native-host.ts";
import { fakeT3 } from "./fake-t3.ts";

type Json = Record<string, unknown>;

const good = {
  restatedIntent: "Add CSV export to the investor list",
  routing: null,
  risks: ["Export may include private columns"],
  questions: ["Which columns are exported?"],
  template: "quick",
  roles: ["backend", "reviewer"],
  maxTasks: 2,
};

async function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-advise-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const dir = join(root, "state");
  mkdirSync(repo);
  mkdirSync(join(dir, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "memory-objects"), { mode: 0o700 });
  spawnSync("/usr/bin/git", ["init", "--quiet"], { cwd: repo });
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
  const context = await call("conductor.context", { projectId: project.id });

  const fake = fakeT3();
  fake.state.reply = JSON.stringify(good);
  const host: NativeHost = {
    environmentId: "env-1",
    workflowDigest: flockTaskWorkflowDigest,
    isolated: true,
    t3: fake.command,
    provider: t3ProviderAdapter(fake.wire, "env-1"),
  };
  const input = {
    projectId: project.id,
    adviceKey: "advice-1",
    intent: "add csv export to investors",
    contextId: context.context.contextId,
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
  };
  const advise = async (
    command: AdviseCommand,
    body: Json = input,
  ): Promise<any> =>
    adviseDispatch(db, dir, "local:test", command, body, async () => host);
  const start = async () => {
    const { digest } = await advise("conductor.advise.prepare");
    return advise("conductor.advise.start", {
      ...input,
      approvedDigest: digest,
    });
  };
  const starts = () =>
    fake.state.calls.filter((c) => c[0] === "workflow" && c[1] === "start");
  const sessions = async () =>
    (await call("sesh.list", { projectId: project.id })).length;
  return { ...fake, call, advise, start, starts, sessions, input, project };
}

test("advice is asked once, validated, and confirmed by a person", async (t) => {
  const s = await setup(t);
  const prepared = await s.advise("conductor.advise.prepare");
  assert.equal(s.state.calls.length, 0, "prepare dispatches nothing");
  assert.match(prepared.launch.prompt, /untrusted record text/);
  await assert.rejects(s.advise("conductor.advise.start"), {
    code: "needs_approval",
  });
  await assert.rejects(
    s.advise("conductor.advise.start", {
      ...s.input,
      approvedDigest: "0".repeat(64),
    }),
    { code: "stale_revision" },
  );
  await s.start();
  const again = await s.advise("conductor.advise.start", {
    ...s.input,
    approvedDigest: prepared.digest,
  });
  assert.equal(again.dispatched, false);
  assert.equal(s.starts().length, 1);
  assert.equal((await s.advise("conductor.advise.status")).state, "running");

  s.state.status = "completed";
  const ready = await s.advise("conductor.advise.status");
  assert.equal(ready.state, "ready");
  assert.deepEqual(ready.staffing, {
    template: "quick",
    roles: ["backend", "reviewer"],
  });
  assert.equal(ready.propose.advice.model, "claude-sonnet-5-6");
  assert.equal(await s.sessions(), 0, "advice creates nothing");

  const proposed = await s.call("conductor.propose", {
    ...ready.propose,
    idempotencyKey: "p1",
  });
  assert.equal(proposed.proposal.advice.model, "claude-sonnet-5-6");
  assert.ok(
    proposed.proposal.questions.includes("Which columns are exported?"),
  );
  assert.equal(await s.sessions(), 0, "a proposal creates nothing");
});

test("approved project knowledge is sent with the advice request", async (t) => {
  const s = await setup(t);
  const scope = { kind: "project", projectId: s.project.id };
  const record = await s.call("memory.propose", {
    scope,
    kind: "rule",
    proposal: {
      content: {
        title: "Exports",
        summary: "Exports",
        body: "Never export private columns.",
      },
      subject: "exports",
      author: "user",
      confidence: "verified",
    },
  });
  await s.call("memory.decide", {
    scope,
    memoryId: record.entry.memoryId,
    revision: 1,
    decision: "approved",
    digest: record.revision.digest,
  });
  const input = { ...s.input, includeKnowledge: true };
  const plain = await s.advise("conductor.advise.prepare");
  assert.equal(plain.launch.version, 1);
  assert.equal(plain.knowledge, undefined);
  const prepared = await s.advise("conductor.advise.prepare", input);
  assert.equal(prepared.launch.version, 2);
  assert.match(prepared.knowledge.section, /Never export private columns/);
  assert.ok(!JSON.stringify(prepared.launch).includes("Never export"));

  await s.advise("conductor.advise.start", {
    ...input,
    approvedDigest: prepared.digest,
  });
  assert.equal(
    s.state.input.brief,
    `${prepared.launch.prompt}\n\n${prepared.knowledge.section}`,
  );
  const { deliveries } = await s.call("context.delivery.list", {
    projectId: s.project.id,
    adviceKey: "advice-1",
  });
  assert.equal(deliveries[0].state, "sent");
  assert.equal(deliveries[0].items[0].memoryId, record.entry.memoryId);

  s.state.status = "completed";
  const ready = await s.advise("conductor.advise.status");
  assert.equal(ready.state, "ready");
  assert.equal(
    ready.propose.advice.promptDigest,
    prepared.launch.knowledge.payloadDigest,
  );
});

test("a reply that is malformed or oversteps is discarded", async (t) => {
  const bad = [
    "Sure! Here is my advice.",
    JSON.stringify({ ...good, grantPermission: true }),
    JSON.stringify({ ...good, roles: ["root"] }),
    JSON.stringify({
      ...good,
      routing: { outcome: "attach", seshId: "invented", reason: "trust me" },
    }),
    JSON.stringify({ ...good, scope: [{ path: "src", access: "write" }] }),
  ];
  for (const reply of bad) {
    const s = await setup(t);
    await s.start();
    Object.assign(s.state, { status: "completed", reply });
    const result = await s.advise("conductor.advise.status");
    assert.equal(result.state, "refused", reply);
    assert.equal(result.propose, undefined);
    assert.deepEqual(await s.advise("conductor.advise.status"), result);
  }
});

test("an advisor that reaches for a tool is stopped", async (t) => {
  const s = await setup(t);
  await s.start();
  s.state.status = "waiting";
  s.state.approvals = [
    {
      id: "req-1",
      providerTurnId: "turn-1",
      status: "pending",
      kind: "command",
      responseCapability: { type: "live" },
      nativeRequestRef: null,
    },
  ];
  const result = await s.advise("conductor.advise.status");
  assert.equal(result.state, "refused");
  assert.equal(s.state.status, "cancelled");
  assert.equal(s.state.dispatched.length, 0, "nothing is approved");
});

test("a written file or another model discards the advice", async (t) => {
  const wrote = await setup(t);
  const { launch } = await wrote.advise("conductor.advise.prepare");
  await wrote.start();
  writeFileSync(join(launch.workdir, "note.txt"), "x");
  wrote.state.status = "completed";
  assert.match(
    (await wrote.advise("conductor.advise.status")).reason,
    /wrote a file/,
  );

  const other = await setup(t);
  await other.start();
  Object.assign(other.state, { status: "completed", model: "claude-opus-5-6" });
  assert.match(
    (await other.advise("conductor.advise.status")).reason,
    /unexpected model/,
  );
});

test("a lost dispatch is found again and never repeated", async (t) => {
  for (const [start, expected] of [
    ["lost-after", "ready"],
    ["lost-before", "refused"],
  ] as const) {
    const s = await setup(t);
    s.state.start = start;
    await assert.rejects(s.start(), { code: "invalid_state" });
    s.state.status = "completed";
    assert.equal((await s.advise("conductor.advise.status")).state, expected);
    assert.equal(s.starts().length, 1);
  }
});

test("plan heads give the current plan and each task's decision", async (t) => {
  const s = await setup(t);
  const projectId = s.project.id;
  const { event } = await s.call("sesh.register", {
    projectId,
    title: "Heads",
    idempotencyKey: "h",
  });
  const sesh = { projectId, seshId: event.seshId };
  assert.deepEqual(await s.call("plan.heads", sesh), {
    plan: null,
    tasks: [],
  });
  const goal = await s.call("goal.add", { ...sesh, intent: "Read notes" });
  const scope = [{ path: "notes.txt", access: "read" }];
  await s.call("plan.propose", {
    ...sesh,
    expectedRevision: 0,
    contract: {
      scope,
      tasks: [
        {
          id: "T",
          role: "backend",
          goalId: goal.goalId,
          goalRevision: goal.revision,
          expectedResult: "Read notes",
          risk: "low",
          scope,
          dependsOn: [],
        },
      ],
    },
  });
  const heads = await s.call("plan.heads", sesh);
  assert.equal(heads.plan.revision, 1);
  assert.deepEqual(heads.tasks, [
    { taskId: "T", goalCurrent: true, acceptance: null },
  ]);
  await s.call("goal.revise", {
    ...sesh,
    goalId: goal.goalId,
    expectedRevision: 1,
    intent: "Read other notes",
  });
  assert.equal((await s.call("plan.heads", sesh)).tasks[0].goalCurrent, false);
  await assert.rejects(s.call("plan.heads", { projectId, seshId: "missing" }));
});
