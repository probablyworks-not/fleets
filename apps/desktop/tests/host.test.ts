import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";
const helper = fileURLToPath(
  new URL("../scripts/fixture-read.ts", import.meta.url),
);
const cli = fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url));
const run = (...args: string[]) =>
  spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", ...args],
    {
      encoding: "utf8",
      env: { TZ: "UTC", TMPDIR: realpathSync(tmpdir()) },
      timeout: 10000,
    },
  );
test("UI-0 host helper exposes only a bounded count from the real private CLI fixture", (t) => {
  const fixture = realpathSync(
    mkdtempSync(join(realpathSync(tmpdir()), "pods-ui-fixture-")),
  );
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const init = run(cli, fixture, "init", "{}");
  assert.equal(init.status, 0, init.stderr);
  const summary = run(helper, fixture);
  assert.equal(summary.status, 0, summary.stderr);
  assert.deepEqual(JSON.parse(summary.stdout), { ok: true, projectCount: 0 });
  for (const args of [
    [helper, fixture, "run.start"],
    [helper, realpathSync(tmpdir())],
    [helper],
  ]) {
    const denied = run(...args);
    assert.equal(denied.status, 0);
    assert.deepEqual(JSON.parse(denied.stdout), {
      ok: false,
      error: {
        code: "backend_unavailable",
        message: "Fixture read unavailable",
      },
    });
  }
});

test("Electron ESM entry finishes evaluation without waiting for app readiness", () => {
  const source = ts.createSourceFile(
    "main.mts",
    readFileSync(new URL("../src/host/main.mts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const entryAwaits: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node)) return;
    if (
      ts.isAwaitExpression(node) ||
      (ts.isForOfStatement(node) && node.awaitModifier)
    ) {
      entryAwaits.push(node.getText(source));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.deepEqual(
    entryAwaits,
    [],
    "Electron must finish evaluating the entry module before emitting ready",
  );
});

test("native keyboard driver defines explicit Chromium key and code values", async () => {
  const { smokeKeyEvents } = await import(
    "../src/host/native-interactions.mts"
  );
  assert.deepEqual(smokeKeyEvents("ArrowRight"), [
    {
      type: "rawKeyDown",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    },
    {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    },
  ]);
  assert.deepEqual(smokeKeyEvents("Enter")[0], {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    text: "\r",
    unmodifiedText: "\r",
  });
  assert.equal(smokeKeyEvents("Space")[0].key, " ");
  assert.equal(smokeKeyEvents("Backspace")[0].code, "Backspace");
});

test("native build fingerprint pins only declared desktop artifacts and rejects aliases", async (t) => {
  const { fingerprintDesktopBuild } = await import(
    "../src/host/native-evidence.mts"
  );
  const fixture = mkdtempSync(
    join(realpathSync(tmpdir()), "pods-evidence-test-"),
  );
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  for (const path of ["scripts", "dist/host", "dist/renderer"])
    mkdirSync(join(fixture, path), { recursive: true });
  for (const path of [
    "package.json",
    "pnpm-lock.yaml",
    "scripts/launch.mjs",
    "scripts/fixture-links.mjs",
    "scripts/test-workspace.mjs",
    "scripts/core-candidate.mjs",
    "scripts/core-launch.mjs",
    "scripts/fixture-read.ts",
    "dist/host/main.mjs",
    "dist/renderer/index.html",
  ])
    writeFileSync(join(fixture, path), path);
  const initial = fingerprintDesktopBuild(fixture);
  assert.equal(initial.fileCount, 10);
  assert.match(initial.sha256, /^[a-f0-9]{64}$/);
  writeFileSync(join(fixture, "unrelated.txt"), "ignored");
  assert.deepEqual(fingerprintDesktopBuild(fixture), initial);
  writeFileSync(join(fixture, "dist/renderer/index.html"), "changed renderer");
  assert.notEqual(fingerprintDesktopBuild(fixture).sha256, initial.sha256);
  symlinkSync(
    join(fixture, "unrelated.txt"),
    join(fixture, "dist/renderer/alias"),
  );
  assert.throws(
    () => fingerprintDesktopBuild(fixture),
    /Aliased desktop evidence input/,
  );
});

test("project smoke validates all 14 first-stage and 42 reopen assertion identities", async () => {
  const { projectStageChecks, projectsStagePassed } = await import(
    "../src/host/projects-smoke-contract.mts"
  );
  for (const stage of ["first", "reopen"] as const) {
    const checks = Object.fromEntries(
      projectStageChecks[stage].map((key) => [key, true]),
    );
    assert.equal(Object.keys(checks).length, stage === "first" ? 14 : 42);
    assert.equal(projectsStagePassed(stage, checks), true);
    assert.equal(projectsStagePassed(stage, checks, "failure"), false);
    for (const key of projectStageChecks[stage]) {
      const missing = { ...checks };
      delete missing[key];
      assert.equal(projectsStagePassed(stage, missing), false);
      assert.equal(
        projectsStagePassed(stage, { ...missing, unexpected: true }),
        false,
      );
      assert.equal(
        projectsStagePassed(stage, { ...checks, [key]: false }),
        false,
      );
    }
    assert.equal(
      projectsStagePassed(stage, { ...checks, unexpected: true }),
      false,
    );
  }
});
