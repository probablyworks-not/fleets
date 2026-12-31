import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addressDraft,
  ago,
  boardState,
  buildThread,
  checkRows,
  releaseGate,
  parseDraft,
  planSteps,
  planTeam,
  readTeam,
  readMember,
  teamNodes,
  turnState,
} from "../src/renderer/session-records.ts";

const members = [
  { agentId: "a1", name: "Codex", role: "backend", permission: "write" },
  { agentId: "a2", name: "Codex reviewer", role: "reviewer" },
].map(readMember);
const run = (runKey: string, agentId: string, at: string, attempt: string) => ({
  runKey,
  taskId: agentId === "a1" ? "backend" : "reviewer",
  createdAt: at,
  model: "m",
  attempt,
  agent: { agentId, name: agentId, role: "backend" },
});
const message = (id: string, over: object) => ({
  messageId: id,
  kind: "handoff",
  body: id,
  createdAt: "2026-01-01T10:02:00.000Z",
  senderKind: "agent",
  senderId: "a1",
  recipientKind: "agent",
  recipientId: "a2",
  sourceRunKey: "run-1",
  deliveries: [],
  expired: false,
  ...over,
});
const team = (state: string, events: object[], tasks: object[] = []) =>
  ({ state, events, tasks }) as never;

test("no records produce no conversation", () => {
  assert.deepEqual(
    buildThread({ goals: [], members: [], messages: [], runs: [] }),
    [],
  );
});

test("the thread orders stored records and keeps a run's messages inside it", () => {
  const items = buildThread({
    goals: [
      { goalId: "g", intent: "Fix it", createdAt: "2026-01-01T10:00:00.000Z" },
    ],
    members,
    runs: [run("run-1", "a1", "2026-01-01T10:01:00.000Z", "succeeded")],
    messages: [
      message("from-run", { deliveries: [{ runKey: "run-2" }] }),
      message("from-you", {
        senderKind: "user",
        senderId: "local:1",
        sourceRunKey: null,
        createdAt: "2026-01-01T10:03:00.000Z",
      }),
    ],
    team: team("complete", [
      {
        sequence: 2,
        type: "run.processed",
        runKey: "run-1",
        at: "2026-01-01T10:02:30.000Z",
        payload: { outcome: "verified" },
      },
      {
        sequence: 3,
        type: "grant.completed",
        at: "2026-01-01T10:04:00.000Z",
      },
    ]),
  });
  assert.deepEqual(
    items.map((i) => i.type),
    ["goal", "turn", "message", "notice"],
  );
  const turn = items[1]!;
  assert.ok(turn.type === "turn");
  assert.equal(turn.state, "passed");
  assert.equal(turn.messages[0]!.delivery, "delivered");
  const sent = items[2]!;
  assert.ok(sent.type === "message");
  assert.equal(sent.message.from.name, "You");
  assert.equal(sent.message.delivery, "waiting");
});

test("a finished attempt is not a passed check", () => {
  const finished = run("run-1", "a1", "", "succeeded");
  assert.equal(turnState(finished, undefined), "finished");
  assert.equal(
    turnState(finished, team("blocked", [])),
    "finished",
    "no judgement recorded",
  );
  assert.equal(
    turnState(
      finished,
      team("blocked", [
        {
          type: "run.processed",
          runKey: "run-1",
          payload: { outcome: "check_failed" },
        },
      ]),
    ),
    "check_failed",
  );
  assert.equal(turnState({ runKey: "x" }, undefined), "uncertain");
});

test("presence comes from runs and pending requests, and unknown stays unknown", () => {
  const base = { members, tasks: [], assignments: [], runs: [], asking: [] };
  assert.deepEqual(
    teamNodes(base).map((n) => n.presence),
    ["Unknown", "Unknown"],
  );
  assert.deepEqual(
    teamNodes({
      ...base,
      runs: [run("run-1", "a1", "", "running")],
      team: team(
        "running",
        [],
        [
          { agentId: "a1", taskId: "backend", state: "running" },
          { agentId: "a2", taskId: "reviewer", state: "pending" },
        ],
      ),
    }).map((n) => n.presence),
    ["Working", "Waiting"],
  );
  assert.deepEqual(
    teamNodes({
      ...base,
      runs: [run("run-1", "a1", "", "running")],
      team: team("running", []),
      asking: ["run-1"],
    }).map((n) => n.presence),
    ["Needs you", "Idle"],
  );
});

test("a draft names one recipient, preferring the longest name", () => {
  assert.equal(
    parseDraft("@Codex reviewer look again", members).recipient?.agentId,
    "a2",
  );
  assert.equal(parseDraft("@Codex look", members).body, "look");
  assert.equal(parseDraft("@Codexer look", members).recipient, undefined);
  assert.equal(
    addressDraft("@Codex look", "Codex reviewer", members),
    "@Codex reviewer look",
  );
  assert.equal(addressDraft("look", "Codex", members), "@Codex look");
});

const heads = {
  plan: {
    revision: 2,
    contract: {
      tasks: [
        {
          id: "backend",
          role: "backend",
          expectedResult: "Fix",
          dependsOn: [],
          scope: [{ path: "src/a.ts", access: "write" }],
        },
        {
          id: "reviewer",
          role: "reviewer",
          expectedResult: "Review",
          dependsOn: ["backend"],
          scope: [{ path: "src/a.ts", access: "read" }],
        },
      ],
    },
  },
  tasks: [
    {
      taskId: "backend",
      goalCurrent: true,
      acceptance: { revision: 1, decision: "approved" },
    },
    { taskId: "reviewer", goalCurrent: true, acceptance: null },
  ],
} as never;
const steps = (over: object = {}) =>
  planSteps({
    heads,
    members,
    assignments: [{ taskId: "backend", agentId: "a1" }],
    runs: [],
    loaded: true,
    ...over,
  });

test("a plan without records is unavailable, not empty", () => {
  assert.equal(steps({ loaded: false }).steps, undefined);
  assert.equal(steps({ heads: undefined }).steps, undefined);
});

test("without a team run a step waits and says why", () => {
  const [first, second] = steps().steps!;
  assert.equal(first.state, "Waiting");
  assert.equal(first.note, "Not started");
  assert.equal(first.owner, "Codex");
  assert.deepEqual(first.edits, ["src/a.ts"]);
  assert.equal(second.note, "Waiting for Backend");
  assert.deepEqual(second.reads, ["src/a.ts"]);
  assert.equal(second.owner, undefined);
});

test("a run made by hand never completes a step", () => {
  const [first] = steps({
    runs: [{ taskId: "backend", attempt: "succeeded" }],
  }).steps!;
  assert.equal(first.state, "Waiting");
  assert.match(first.note!, /not verified/);
});

test("only the team judgement for this plan revision marks steps", () => {
  const verified = {
    state: "ready",
    planRevision: 2,
    events: [],
    tasks: [{ taskId: "backend", agentId: "a1", state: "verified" }],
  };
  assert.equal(steps({ team: verified }).steps![0].state, "Done");
  const old = steps({ team: { ...verified, planRevision: 1 } });
  assert.equal(old.steps![0].state, "Waiting");
  assert.match(old.warning!, /r1; the plan is now r2/);
});

test("failures, repairs and a stopped team are told apart", () => {
  const team = (state: string, task: string, repairs = 0) => ({
    state,
    planRevision: 2,
    events: [],
    tasks: [{ taskId: "backend", state: task, repairs }],
  });
  const first = (value: object) => steps({ team: value }).steps![0];
  assert.equal(first(team("ready", "check_failed")).state, "Failed");
  assert.equal(first(team("blocked", "check_failed")).state, "Blocked");
  assert.equal(first(team("running", "running")).state, "In progress");
  assert.match(first(team("running", "running", 1)).note!, /attempt 2/);
  assert.equal(first(team("stopped", "running")).state, "Blocked");
});

const receipt = (status: string, over: object = {}) => ({
  binding: { criterionId: "adds", contract: { digest: "c1" } },
  candidateDigest: "abcdef0123456789",
  verifier: "local:501",
  endedAt: "2026-01-01T10:00:00.000Z",
  status,
  expected: ["adds positive integers"],
  actual: "FAIL: 0 passed, 1 failed",
  ...over,
});
const proof = (over: object = {}) => ({
  taskId: "backend",
  title: "Backend",
  decision: "approved",
  contract: {
    revision: 1,
    digest: "c1",
    criteria: [{ id: "adds", expected: "Adds", required: true }],
  },
  receipts: [receipt("PASS")],
  gate: { ready: true, blockers: [] },
  ...over,
});
const row = (over: object = {}) => checkRows([proof(over)])[0];

test("a current pass meets the gate and keeps its evidence", () => {
  assert.equal(row().result, "Passed");
  assert.equal(row().build, "abcdef01");
  assert.equal(releaseGate([proof()], checkRows([proof()])).met, true);
});

test("an old or unconfirmed pass never counts", () => {
  const other = { digest: "c0" };
  assert.equal(
    row({
      receipts: [
        receipt("PASS", { binding: { criterionId: "adds", contract: other } }),
      ],
    }).result,
    "Stale",
  );
  const changed = {
    gate: undefined,
    gateError: { code: "stale_revision", message: "changed" },
  };
  assert.equal(row(changed).result, "Stale");
  const unread = {
    gate: undefined,
    gateError: { code: "invalid_state", message: "Unresolved state" },
  };
  assert.equal(row(unread).result, "Unknown");
  assert.equal(
    releaseGate([proof(unread)], checkRows([proof(unread)])).met,
    false,
  );
});

test("missing, failed and preexisting results are each named", () => {
  assert.equal(row({ receipts: [] }).result, "Not run");
  assert.equal(row({ receipts: [] }).attempt, 0);
  assert.equal(row({ receipts: [receipt("FAIL")] }).result, "Failed");
  assert.equal(
    row({ receipts: [receipt("BASELINE_FAIL")] }).result,
    "Preexisting",
  );
  assert.equal(row({ receipts: [receipt("TIMEOUT")] }).result, "Setup error");
  assert.equal(row({ receipts: [receipt("NEW_KIND")] }).result, "Unknown");
  const none = proof({ contract: undefined, decision: null, receipts: [] });
  assert.equal(releaseGate([none], checkRows([none])).met, false);
  assert.equal(releaseGate([], []).met, false);
});

test("the latest of several attempts decides", () => {
  const repaired = row({
    receipts: [
      receipt("PASS", { endedAt: "2026-01-01T12:00:00.000Z" }),
      receipt("FAIL"),
    ],
  });
  assert.equal(repaired.result, "Passed");
  assert.equal(repaired.attempt, 2);
});

test("a Session's lane follows its team record, never a guess", () => {
  const team = (state: string, tasks: object[] = []) =>
    ({ state, tasks }) as never;
  assert.equal(boardState("draft", team("none")).lane, "To do");
  assert.equal(boardState("draft", undefined).state, "Not read");
  assert.equal(boardState("draft", team("running")).state, "Working");
  assert.equal(boardState("draft", team("blocked")).tone, "attention");
  const done = boardState(
    "draft",
    team("complete", [{ state: "verified" }, { state: "verified" }]),
  );
  assert.deepEqual(
    [done.lane, done.state, done.summary],
    ["Done", "Verified", "2 of 2 tasks verified"],
  );
  assert.equal(boardState("canceled", undefined).state, "Canceled");
});

test("age is short and never negative", () => {
  const now = Date.parse("2026-01-02T00:00:00.000Z");
  assert.equal(ago("2026-01-01T23:59:40.000Z", now), "now");
  assert.equal(ago("2026-01-01T23:00:00.000Z", now), "1h");
  assert.equal(ago("2025-12-30T00:00:00.000Z", now), "3d");
  assert.equal(ago("2026-02-01T00:00:00.000Z", now), "now");
  assert.equal(ago("not a time", now), "");
});

test("a run the latest team run does not hold is not called unchecked", () => {
  const old = run("r1", "a1", "2026-01-01T10:00:00.000Z", "succeeded");
  const later = {
    grantId: "g2",
    tasks: [{ runKeys: ["r2"] }],
    events: [],
  } as never;
  assert.equal(turnState(old, later), "unlisted");
  assert.equal(turnState({ ...old, runKey: "r2" }, later), "finished");
  assert.equal(turnState(old, { state: "none", tasks: [] }), "finished");
});

test("results of a run for another plan revision are not shown as current", () => {
  const team = { planRevision: 1, state: "complete", tasks: [] } as never;
  assert.equal(planTeam(team, { plan: { revision: 1 } } as never), team);
  assert.equal(planTeam(team, { plan: { revision: 2 } } as never), undefined);
  assert.equal(planTeam(team, undefined), team);
  const changed = boardState("draft", team, 2);
  assert.deepEqual(
    [changed.lane, changed.state, changed.tone],
    ["In progress", "Plan changed", "attention"],
  );
  assert.equal(boardState("draft", team, 1).state, "Verified");
});

test("a pass on an older build than the gated one is stale", () => {
  const gated = (candidate: string) =>
    row({
      receipts: [receipt("PASS", { candidateDigest: "a".repeat(64) })],
      gate: { ready: false, blockers: [], candidate },
    });
  assert.equal(gated("a".repeat(64)).result, "Passed");
  assert.equal(gated("b".repeat(64)).result, "Stale");
});

test("a completed run counts tasks it never had to start as passed", () => {
  const tasks = [{ taskId: "backend", state: "pending", runKeys: [] }];
  const done = readTeam({ state: "complete", tasks } as never);
  assert.equal((done.tasks as { state: string }[])[0]!.state, "verified");
  assert.equal(boardState("draft", done).summary, "1 of 1 tasks verified");
  const ready = readTeam({ state: "ready", tasks } as never);
  assert.equal((ready.tasks as { state: string }[])[0]!.state, "pending");
});
