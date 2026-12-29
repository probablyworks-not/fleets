import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
import { createProjectsFixture } from "../src/host/projects-fixture.mts";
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
      message: "This repository is already registered.",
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
