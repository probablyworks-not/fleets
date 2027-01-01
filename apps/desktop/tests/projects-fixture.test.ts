import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  createProjectsFixture,
  proposalView,
} from "../src/host/projects-fixture.mts";
const cli = fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url));
const cwd = fileURLToPath(new URL("../../../", import.meta.url));
const node = realpathSync(process.execPath);
const env = { TZ: "UTC", TMPDIR: realpathSync(tmpdir()) };
function run(state: string, operation: string, input: object = {}) {
  const result = spawnSync(
    node,
    [
      "--disable-warning=ExperimentalWarning",
      cli,
      state,
      operation,
      JSON.stringify(input),
    ],
    { cwd, env, encoding: "utf8", timeout: 10000 },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).result;
}
function git(root: string) {
  const result = spawnSync(
    "/usr/bin/git",
    ["init", "-q", "--template=", root],
    {
      env: {
        TZ: "UTC",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
      encoding: "utf8",
      timeout: 10000,
    },
  );
  assert.equal(result.status, 0, result.stderr);
}
test("UI-1 selects only owned disposable repos, registers once and reads actual scoped Sessions across bridge recreation", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-outside-")));
  t.after(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  const repos = join(state, "repositories");
  mkdirSync(repos);
  const captions = join(repos, "Captions");
  const upstarts = join(repos, "Upstarts");
  git(captions);
  git(upstarts);
  git(outside);
  writeFileSync(join(captions, "sentinel.txt"), "unchanged");
  symlinkSync(outside, join(repos, "Notlinear"));
  run(state, "init");
  const host = createProjectsFixture(state, node, cli, cwd);
  assert.deepEqual(await host.list(), { ok: true, result: [] });
  for (const root of [
    outside,
    repos,
    join(repos, "Notlinear"),
    join(captions, ".git"),
  ]) {
    const result = await host.choose(async () => root);
    assert.equal(result.ok, false);
  }
  assert.deepEqual(await host.choose(async () => null), {
    ok: true,
    result: null,
  });
  assert.equal((await host.register(captions)).ok, false);
  const discarded = await host.choose(async () => captions);
  assert.ok(discarded.ok && discarded.result);
  assert.deepEqual(await host.discard(discarded.result.token), {
    ok: true,
    result: null,
  });
  assert.equal((await host.register(discarded.result.token)).ok, false);
  const selection = await host.choose(async () => captions);
  assert.ok(selection.ok && selection.result);
  assert.equal(selection.result.name, "Captions");
  assert.equal(JSON.stringify(selection).includes(state), false);
  const registered = await host.register(selection.result.token);
  assert.ok(registered.ok);
  assert.equal(registered.result.name, "Captions");
  assert.equal(JSON.stringify(registered).includes(state), false);
  assert.equal((await host.register(selection.result.token)).ok, false);
  const duplicate = await host.choose(async () => captions);
  assert.ok(duplicate.ok && duplicate.result);
  assert.deepEqual(await host.register(duplicate.result.token), {
    ok: false,
    error: {
      code: "duplicate_project",
      message: "Repository root is already registered",
    },
  });
  const second = await host.choose(async () => upstarts);
  assert.ok(second.ok && second.result);
  const other = await host.register(second.result.token);
  assert.ok(other.ok);
  run(state, "sesh.register", {
    projectId: registered.result.id,
    title: "Implement captions",
    idempotencyKey: "ui1-captions",
  });
  run(state, "sesh.register", {
    projectId: other.result.id,
    title: "Other project",
    idempotencyKey: "ui1-upstarts",
  });
  const session = run(state, "sesh.list", {
    projectId: registered.result.id,
  })[0];
  const restarted = createProjectsFixture(state, node, cli, cwd);
  const projects = await restarted.list();
  assert.ok(projects.ok);
  assert.equal(projects.result.length, 2);
  const sessions = await restarted.sessions(registered.result.id);
  assert.ok(sessions.ok);
  assert.deepEqual(
    sessions.result.map((row) => row.title),
    ["Implement captions"],
  );
  assert.equal(sessions.result[0].id, session.id);
  assert.deepEqual(await restarted.sessions(registered.result.id, session.id), {
    ok: true,
    result: [],
  });
  assert.equal((await restarted.sessions("../../outside")).ok, false);
  assert.equal(
    (await restarted.sessions("00000000-0000-4000-8000-000000000000")).ok,
    false,
  );
  assert.equal((await restarted.sessions(registered.result.id, {})).ok, false);
  const inFlight = restarted.list();
  assert.equal((await restarted.list()).ok, false);
  assert.ok((await inFlight).ok);
  assert.equal(
    readFileSync(join(captions, "sentinel.txt"), "utf8"),
    "unchanged",
  );
  assert.equal(run(state, "project.list").length, 2);
  // A record inserted outside the host's permitted roots must not be exposed.
  run(state, "project.register", { root: outside });
  assert.equal((await restarted.list()).ok, false);
  assert.equal((await restarted.sessions(registered.result.id)).ok, false);
});

test("UI-2 real scoped proposal, cancel, creation and replay through the fixture bridge", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const repos = join(state, "repositories");
  mkdirSync(repos);
  const captions = join(repos, "Captions"),
    upstarts = join(repos, "Upstarts");
  git(captions);
  git(upstarts);
  run(state, "init");
  const host = createProjectsFixture(state, node, cli, cwd);
  async function register(root: string) {
    const chosen = await host.choose(async () => root);
    assert.ok(chosen.ok && chosen.result);
    const registered = await host.register(chosen.result.token);
    assert.ok(registered.ok);
    return registered.result.id;
  }
  const project = await register(captions),
    other = await register(upstarts);
  const key = randomUUID(),
    intent = "Implement orchard telemetry";
  assert.equal((await host.propose(project, "", key)).ok, false);
  assert.equal((await host.propose(project, "x".repeat(2001), key)).ok, false);
  const result = await host.propose(project, intent, key);
  assert.ok(result.ok);
  const p = result.result;
  assert.equal(p.schemaVersion, 2);
  assert.equal(p.advice, null);
  assert.deepEqual(p.questions, []);
  const wire = run(state, "conductor.get", {
    projectId: project,
    proposalId: p.proposalId,
  });
  assert.deepEqual(proposalView(wire, project), p);
  for (const malformed of [
    { schemaVersion: 1 },
    { schemaVersion: 3 },
    { questions: ["unbound"] },
    { contextId: randomUUID() },
    { needsHuman: "yes" },
    { advice: { model: "unbound" } },
  ]) {
    assert.equal(proposalView({ ...wire, ...malformed }, project), undefined);
  }
  assert.equal(p.recommendation, "create");
  assert.equal(p.confirmable, true);
  assert.deepEqual(await host.sessions(project), { ok: true, result: [] });
  const retry = await host.propose(project, intent, key);
  assert.ok(retry.ok);
  assert.equal(retry.result.proposalId, p.proposalId);
  assert.equal((await host.getProposal(other, p.proposalId)).ok, false);
  const fetched = await host.getProposal(project, p.proposalId);
  assert.ok(fetched.ok);
  assert.equal(fetched.result.digest, p.digest);
  const wrong = await host.decideProposal(
    project,
    p.proposalId,
    "0".repeat(64),
    "confirm",
    randomUUID(),
  );
  assert.ok(!wrong.ok);
  assert.equal(wrong.error.code, "digest_mismatch");
  assert.equal(
    (
      await host.decideProposal(
        other,
        p.proposalId,
        p.digest,
        "confirm",
        randomUUID(),
      )
    ).ok,
    false,
  );
  assert.deepEqual(await host.sessions(project), { ok: true, result: [] });
  const confirmationKey = randomUUID();
  const confirmed = await host.decideProposal(
    project,
    p.proposalId,
    p.digest,
    "confirm",
    confirmationKey,
  );
  assert.ok(confirmed.ok && confirmed.result.session && confirmed.result.goal);
  assert.equal(confirmed.result.dispatched, false);
  assert.equal(confirmed.result.goal.intent, intent);
  const session = confirmed.result.session;
  const replay = await host.decideProposal(
    project,
    p.proposalId,
    p.digest,
    "confirm",
    confirmationKey,
  );
  assert.ok(replay.ok);
  assert.equal(replay.result.replayed, true);
  assert.equal(replay.result.session?.id, session.id);
  const sessions = await host.sessions(project);
  assert.ok(sessions.ok);
  assert.equal(sessions.result.length, 1);
  assert.equal(
    run(state, "goal.list", { projectId: project, seshId: session.id })[0]
      .intent,
    intent,
  );
  const goals = await host.goals(project, session.id);
  assert.ok(goals.ok);
  assert.equal(goals.result[0].intent, intent);
  assert.equal((await host.goals(other, session.id)).ok, false);
  // The user explicitly authors a single read-only fixture task; no planner or provider is invoked.
  const goal = confirmed.result.goal;
  const beforePlan = await host.readPlan(project, session.id, 1);
  assert.ok(!beforePlan.ok && beforePlan.error.code === "not_found");
  assert.equal(
    (
      await host.draftPlan(
        project,
        session.id,
        goal.goalId,
        goal.revision,
        "../outside",
        "Inspect fixture",
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await host.draftPlan(
        other,
        session.id,
        goal.goalId,
        goal.revision,
        "fixture.txt",
        "Inspect fixture",
      )
    ).ok,
    false,
  );
  const plan = await host.draftPlan(
    project,
    session.id,
    goal.goalId,
    goal.revision,
    "fixture.txt",
    "Inspect fixture",
  );
  assert.ok(plan.ok, JSON.stringify(plan));
  assert.equal(plan.result.tasks[0].goalId, goal.goalId);
  assert.equal(plan.result.tasks[0].scope[0].access, "read");
  assert.deepEqual(await host.readPlan(project, session.id, 1), plan);
  assert.equal(
    (
      await host.draftPlan(
        project,
        session.id,
        goal.goalId,
        goal.revision,
        "fixture.txt",
        "Duplicate",
      )
    ).ok,
    false,
  );
  const documentId = randomUUID(),
    body =
      "Manual check definition: inspect exact fixture text. <script>inert</script>";
  const definition = await host.writeDefinition(
    project,
    session.id,
    documentId,
    body,
  );
  assert.ok(definition.ok, JSON.stringify(definition));
  const documents = await host.listDocuments(project, session.id);
  assert.ok(documents.ok);
  assert.deepEqual(documents.result, [definition.result]);
  const opened = await host.openDocument(
    project,
    session.id,
    documentId,
    1,
    definition.result.digest,
  );
  assert.ok(opened.ok, JSON.stringify(opened));
  assert.equal(opened.result.text, body);
  assert.equal(
    (
      await host.openDocument(
        project,
        session.id,
        documentId,
        1,
        "0".repeat(64),
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await host.openDocument(
        other,
        session.id,
        documentId,
        1,
        definition.result.digest,
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await host.draftAcceptance(
        project,
        session.id,
        1,
        "review",
        "Read exact bytes",
        documentId,
        1,
        "0".repeat(64),
      )
    ).ok,
    false,
  );
  const draft = await host.draftAcceptance(
    project,
    session.id,
    1,
    "review",
    "Read exact bytes",
    documentId,
    1,
    definition.result.digest,
  );
  assert.ok(draft.ok, JSON.stringify(draft));
  assert.equal(draft.result.state, "Draft");
  assert.deepEqual(
    await host.readContract(project, session.id, 1, "review", 1),
    draft,
  );
  assert.equal(
    (
      await host.decideAcceptance(
        project,
        session.id,
        1,
        "review",
        1,
        "0".repeat(64),
        "approved",
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await host.decideAcceptance(
        other,
        session.id,
        1,
        "review",
        1,
        draft.result.digest,
        "approved",
      )
    ).ok,
    false,
  );
  const approved = await host.decideAcceptance(
    project,
    session.id,
    1,
    "review",
    1,
    draft.result.digest,
    "approved",
  );
  assert.ok(approved.ok, JSON.stringify(approved));
  assert.equal(approved.result.state, "Approved");
  assert.equal(approved.result.digest, draft.result.digest);
  const fresh = createProjectsFixture(state, node, cli, cwd);
  assert.deepEqual(
    await fresh.readContract(project, session.id, 1, "review", 1),
    approved,
  );
  assert.equal(
    (
      await fresh.decideAcceptance(
        project,
        session.id,
        1,
        "review",
        1,
        draft.result.digest,
        "declined",
      )
    ).ok,
    false,
  );
  const revision2 = run(state, "acceptance.propose", {
    projectId: project,
    seshId: session.id,
    planRevision: 1,
    taskId: "review",
    expectedRevision: 1,
    criteria: draft.result.criteria,
  });
  const superseded = await fresh.readContract(
    project,
    session.id,
    1,
    "review",
    1,
  );
  assert.ok(superseded.ok);
  assert.equal(superseded.result.state, "Stale");
  const next = await fresh.readContract(project, session.id, 1, "review", 2);
  assert.ok(next.ok);
  assert.equal(next.result.state, "Draft");
  assert.equal(next.result.digest, revision2.digest);
  const declined = await fresh.decideAcceptance(
    project,
    session.id,
    1,
    "review",
    2,
    next.result.digest,
    "declined",
  );
  assert.ok(declined.ok, JSON.stringify(declined));
  assert.equal(declined.result.state, "Declined");
  const planRecord = run(state, "plan.get", {
    projectId: project,
    seshId: session.id,
    revision: 1,
  });
  run(state, "plan.propose", {
    projectId: project,
    seshId: session.id,
    expectedRevision: 1,
    contract: planRecord.contract,
  });
  const stale = await fresh.readContract(project, session.id, 1, "review", 2);
  assert.ok(stale.ok, JSON.stringify(stale));
  assert.equal(stale.result.state, "Stale");
  assert.equal(
    (
      await fresh.decideAcceptance(
        project,
        session.id,
        1,
        "review",
        1,
        draft.result.digest,
        "approved",
      )
    ).ok,
    false,
  );
  const attach = await host.propose(project, intent, randomUUID());
  assert.ok(attach.ok);
  assert.equal(attach.result.recommendation, "attach");
  assert.equal(attach.result.targetSeshId, session.id);
  const attached = await host.decideProposal(
    project,
    attach.result.proposalId,
    attach.result.digest,
    "confirm",
    randomUUID(),
  );
  assert.ok(attached.ok);
  assert.equal(attached.result.session?.id, session.id);
  assert.equal(attached.result.action, "attach");
  const cancel = await host.propose(
    project,
    "Build unrelated pineapple import",
    randomUUID(),
  );
  assert.ok(cancel.ok);
  const canceled = await host.decideProposal(
    project,
    cancel.result.proposalId,
    cancel.result.digest,
    "cancel",
    randomUUID(),
  );
  assert.ok(canceled.ok);
  assert.equal(canceled.result.session, null);
  // Only the test supplies deterministic advice; the app cannot invoke a model.
  const snapshot = run(state, "conductor.context", {
    projectId: project,
  }).context;
  const advised = run(state, "conductor.propose", {
    projectId: project,
    idempotencyKey: randomUUID(),
    intent: "Review unrelated mango inventory",
    contextId: snapshot.contextId,
    contextDigest: snapshot.digest,
    advice: {
      schemaVersion: 1,
      promptDigest: "b".repeat(64),
      contextDigest: snapshot.digest,
      model: "test-only",
      effort: "none",
      receivedAt: "1970-01-01T00:00:00.000Z",
      suggestion: {
        restatedIntent: "Suggested mango approach",
        routing: null,
        risks: ["Review scope"],
        questions: ["Which inventory?"],
        template: null,
        roles: [],
        plan: null,
        scope: null,
        maxTasks: null,
        citations: [],
      },
    },
  }).proposal;
  const reviewed = await host.getProposal(project, advised.proposalId);
  assert.ok(reviewed.ok, JSON.stringify(reviewed));
  assert.equal(reviewed.result.intent, "Review unrelated mango inventory");
  assert.equal(reviewed.result.restatedIntent, "Suggested mango approach");
  assert.deepEqual(reviewed.result.questions, ["Which inventory?"]);
  assert.equal(reviewed.result.contextDigest, snapshot.digest);
  assert.equal(reviewed.result.advice?.model, "test-only");
  assert.equal((await host.getProposal(other, advised.proposalId)).ok, false);
  assert.ok(
    (
      await host.decideProposal(
        project,
        advised.proposalId,
        advised.digest,
        "cancel",
        randomUUID(),
      )
    ).ok,
  );
  const final = await host.sessions(project);
  assert.ok(final.ok);
  assert.equal(final.result.length, 1);
  const untouched = await host.sessions(other);
  assert.ok(untouched.ok);
  assert.equal(untouched.result.length, 0);
});

test("UI-2 explicit staffing persists role briefs and scoped context references without dispatch", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const repos = join(state, "repositories");
  mkdirSync(repos);
  const captions = join(repos, "Captions"),
    upstarts = join(repos, "Upstarts");
  git(captions);
  git(upstarts);
  run(state, "init");
  const host = createProjectsFixture(state, node, cli, cwd);
  async function register(path: string) {
    const s = await host.choose(async () => path);
    assert.ok(s.ok && s.result);
    const p = await host.register(s.result.token);
    assert.ok(p.ok);
    return p.result.id;
  }
  const project = await register(captions),
    other = await register(upstarts);
  const proposal = await host.propose(
    project,
    "Implement orchard telemetry",
    randomUUID(),
  );
  assert.ok(proposal.ok);
  const confirmed = await host.decideProposal(
    project,
    proposal.result.proposalId,
    proposal.result.digest,
    "confirm",
    randomUUID(),
  );
  assert.ok(confirmed.ok && confirmed.result.session && confirmed.result.goal);
  const session = confirmed.result.session.id,
    goal = confirmed.result.goal;
  const selection = [
    { role: "backend", path: "src/telemetry", access: "write" },
    { role: "qa", path: "tests", access: "read" },
  ];
  for (const bad of [
    [],
    [{ role: "qa", path: "src", access: "write" }],
    [{ role: "random", path: "src", access: "read" }],
    [{ role: "backend", path: "../secrets", access: "read" }],
    [selection[0], selection[0]],
  ]) {
    assert.equal(
      (await host.staffPlan(project, session, goal.goalId, goal.revision, bad))
        .ok,
      false,
    );
  }
  assert.equal(
    (
      await host.staffPlan(
        project,
        session,
        goal.goalId,
        goal.revision + 1,
        selection,
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await host.staffPlan(
        other,
        session,
        goal.goalId,
        goal.revision,
        selection,
      )
    ).ok,
    false,
  );
  assert.equal((await host.readPlan(project, session, 1)).ok, false);
  const memoryScope = { kind: "sesh", projectId: project, seshId: session };
  const secret = "SYNTHETIC_MEMORY_BODY_NOT_FOR_RENDERER";
  const memory = run(state, "memory.propose", {
    scope: memoryScope,
    kind: "rule",
    proposal: {
      content: {
        title: "Telemetry checks",
        summary: "Check telemetry before approval",
        body: secret,
      },
      subject: "telemetry",
      author: "test",
      confidence: "verified",
    },
  });
  run(state, "memory.decide", {
    scope: memoryScope,
    memoryId: memory.entry.memoryId,
    revision: 1,
    decision: "approved",
    digest: memory.revision.digest,
  });
  const staffed = await host.staffPlan(
    project,
    session,
    goal.goalId,
    goal.revision,
    selection,
  );
  assert.ok(staffed.ok, JSON.stringify(staffed));
  assert.equal(staffed.result.plan.tasks.length, 2);
  assert.equal(staffed.result.briefs.length, 2);
  assert.equal(
    staffed.result.briefs.every((b) => b.assignmentId === null),
    true,
  );
  assert.deepEqual(
    staffed.result.briefs.find((b) => b.role === "backend")?.requiredCheckIds,
    ["typecheck", "lint", "unit"],
  );
  const fresh = createProjectsFixture(state, node, cli, cwd);
  assert.deepEqual(await fresh.readPlan(project, session, 1), {
    ok: true,
    result: staffed.result.plan,
  });
  const briefs = await fresh.listBriefs(project, session, 1);
  assert.ok(briefs.ok);
  assert.deepEqual(briefs.result, staffed.result.briefs);
  for (const b of briefs.result) {
    const context = await fresh.inspectBriefContext(
      project,
      session,
      1,
      b.briefId,
    );
    assert.ok(context.ok, JSON.stringify(context));
    assert.equal(context.result.packId, b.contextId);
    assert.equal(context.result.digest, b.contextDigest);
    assert.ok(
      context.result.items.some((i) => i.memoryId === memory.entry.memoryId),
    );
    assert.ok(!JSON.stringify(context.result).includes(secret));
    assert.ok(
      context.result.items.every(
        (i) => !Object.hasOwn(i, "body") && !Object.hasOwn(i, "summary"),
      ),
    );

    assert.equal(
      (await fresh.inspectBriefContext(other, session, 1, b.briefId)).ok,
      false,
    );
    assert.equal(
      (await fresh.inspectBriefContext(project, randomUUID(), 1, b.briefId)).ok,
      false,
    );
    assert.equal(
      (await fresh.inspectBriefContext(project, session, 1, randomUUID())).ok,
      false,
    );
  }
  assert.equal(
    (
      await fresh.staffPlan(
        project,
        session,
        goal.goalId,
        goal.revision,
        selection,
      )
    ).ok,
    false,
  );
  assert.equal((await fresh.readPlan(project, session, 2)).ok, false);
  assert.deepEqual(await fresh.listBriefs(project, session, 1), briefs);
  // Approve a human-authored acceptance criterion for a staffed QA task.
  // This proves approval persistence, not execution or role-check success.
  const qa = briefs.result.find((b) => b.role === "qa");
  assert.ok(qa);
  const definition = await fresh.writeDefinition(
    project,
    session,
    randomUUID(),
    "Read telemetry fixture evidence; no check run.",
  );
  assert.ok(definition.ok);
  const contract = await fresh.draftAcceptance(
    project,
    session,
    1,
    qa.taskId,
    "Review exact fixture evidence",
    definition.result.artifactId,
    definition.result.revision,
    definition.result.digest,
  );
  assert.ok(contract.ok, JSON.stringify(contract));
  const approved = await fresh.decideAcceptance(
    project,
    session,
    1,
    qa.taskId,
    contract.result.revision,
    contract.result.digest,
    "approved",
  );
  assert.ok(approved.ok, JSON.stringify(approved));
  assert.equal(approved.result.state, "Approved");
  assert.deepEqual(
    await host.readContract(project, session, 1, qa.taskId, 1),
    approved,
  );
  const proof = await fresh.execution({
    projectId: project,
    sessionId: session,
    planRevision: 1,
    taskId: qa.taskId,
    action: "proof",
  });
  assert.deepEqual(proof, { ok: true, result: [] });
  assert.equal(
    (
      await fresh.execution({
        projectId: other,
        sessionId: session,
        planRevision: 1,
        taskId: qa.taskId,
        action: "proof",
      })
    ).ok,
    false,
  );

  assert.deepEqual(await host.listBriefs(project, session, 1), briefs);
});

test("persistent test workspace registers only picker-selected local Git roots and restores scoped records", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-"))),
    outside = realpathSync(mkdtempSync(join(tmpdir(), "pods-user-project-")));
  t.after(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  mkdirSync(join(state, "repositories"));
  git(outside);
  writeFileSync(join(outside, "sentinel.txt"), "unchanged");
  run(state, "init");
  const host = createProjectsFixture(state, node, cli, cwd, false, {
    persistent: true,
  });
  assert.equal((await host.register("forged-token")).ok, false);
  assert.equal(
    (await host.choose(async () => join(outside, "sentinel.txt"))).ok,
    false,
  );
  const selection = await host.choose(async () => outside);
  assert.ok(selection.ok && selection.result);
  const result = await host.register(selection.result.token);
  assert.ok(result.ok);
  const reopened = createProjectsFixture(state, node, cli, cwd, false, {
    persistent: true,
  });
  assert.deepEqual(await reopened.list(), {
    ok: true,
    result: [result.result],
  });
  assert.equal((await reopened.startNativeHost()).ok, false);
  assert.equal(
    readFileSync(join(outside, "sentinel.txt"), "utf8"),
    "unchanged",
  );
});

test("UI-BUG-087 a refused folder names the reason it was refused", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-outside-")));
  t.after(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  mkdirSync(join(state, "repositories"));
  run(state, "init");
  const host = createProjectsFixture(state, node, cli, cwd, false, {
    persistent: true,
  });

  const main = join(outside, "Main");
  git(main);
  const committed = spawnSync(
    "/usr/bin/git",
    [
      "-C",
      main,
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "first",
    ],
    { env: { GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" },
  );
  assert.equal(committed.status, 0, committed.stderr);
  const worktree = join(outside, "side");
  const added = spawnSync(
    "/usr/bin/git",
    ["-C", main, "worktree", "add", "-q", "-b", "side", worktree],
    { env: { GIT_CONFIG_GLOBAL: "/dev/null" }, encoding: "utf8" },
  );
  assert.equal(added.status, 0, added.stderr);

  mkdirSync(join(main, "src"));
  mkdirSync(join(worktree, "src"));
  mkdirSync(join(outside, "plain"));
  writeFileSync(join(outside, "file.txt"), "x");
  symlinkSync(main, join(outside, "alias"));
  mkdirSync(join(outside, "separate"));
  writeFileSync(
    join(outside, "separate", ".git"),
    "gitdir: ../Main/.git/modules/separate\n",
  );
  mkdirSync(join(outside, "linked"));
  symlinkSync(join(main, ".git"), join(outside, "linked", ".git"));

  const cases: [string, RegExp][] = [
    [join(outside, "plain"), /has no Git/],
    [join(main, "src"), /inside the Git project “Main”/],
    [worktree, /Git worktree\. Choose the main project folder “Main”/],
    [join(worktree, "src"), /Git worktree\. Choose the main project folder/],
    [join(outside, "file.txt"), /Drop a folder/],
    [join(outside, "missing"), /could not read/],
    [join(outside, "alias"), /shortcut or symlink/],
    [join(outside, "separate"), /keeps its Git data elsewhere/],
    [join(outside, "linked"), /keeps its Git data elsewhere/],
  ];
  for (const [root, expected] of cases) {
    const result = await host.choose(async () => root);
    assert.ok(!result.ok, root);
    assert.equal(result.error.code, "wrong_repo");
    assert.match(result.error.message, expected, root);
    assert.equal(result.error.message.includes(outside), false, root);
  }
  assert.equal((await host.choose(async () => main)).ok, true);
});
