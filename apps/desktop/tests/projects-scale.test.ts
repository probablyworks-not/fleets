import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  createProjectsFixture,
  scaleFixtureNames,
} from "../src/host/projects-fixture.mts";
const node = realpathSync(process.execPath);
const cli = fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url));
const cwd = fileURLToPath(new URL("../../../", import.meta.url));
test("100 actual disposable projects are returned without a raw path, and Session paging preserves 51 distinct rows", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const repositories = join(state, "repositories");
  mkdirSync(repositories);
  const exec = (operation: string, input: object = {}) => {
    const r = spawnSync(
      node,
      [
        "--disable-warning=ExperimentalWarning",
        cli,
        state,
        operation,
        JSON.stringify(input),
      ],
      { cwd, env: { TZ: "UTC" }, encoding: "utf8", timeout: 10000 },
    );
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).result;
  };
  exec("init");
  let firstId = "";
  for (const name of scaleFixtureNames) {
    const root = join(repositories, name);
    const r = spawnSync("/usr/bin/git", ["init", "-q", "--template=", root], {
      env: {
        TZ: "UTC",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
    const record = exec("project.register", { root });
    if (!firstId) firstId = record.id;
  }
  const host = createProjectsFixture(state, node, cli, cwd, true);
  const projects = await host.list();
  assert.ok(projects.ok);
  assert.equal(projects.result.length, 100);
  assert.equal(new Set(projects.result.map((row) => row.id)).size, 100);
  assert.deepEqual(projects.result.map((row) => row.name).sort(), [
    ...scaleFixtureNames,
  ]);
  assert.equal(JSON.stringify(projects).includes(state), false);
  assert.equal(
    (await createProjectsFixture(state, node, cli, cwd).list()).ok,
    false,
  );
  for (let index = 0; index < 51; index++)
    exec("sesh.register", {
      projectId: firstId,
      title: `Long Session ${index} ${"x".repeat(180)}`,
      idempotencyKey: `ui1-scale-${index}`,
    });
  const page = await host.sessions(firstId);
  assert.ok(page.ok);
  assert.equal(page.result.length, 50);
  const next = await host.sessions(firstId, page.result.at(-1)!.id);
  assert.ok(next.ok);
  assert.equal(next.result.length, 1);
  assert.equal(
    new Set([...page.result, ...next.result].map((row) => row.id)).size,
    51,
  );
  assert.ok(page.result.every((row) => row.title.length > 180));
});
