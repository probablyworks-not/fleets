import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runDemo } from "../apps/cli/src/demo.ts";
import { schemaVersion } from "@flock/store";

function cli(...args: string[]) {
  const entry = fileURLToPath(
    new URL("../apps/cli/src/main.ts", import.meta.url),
  );
  return spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", entry, ...args],
    {
      env: { TZ: "UTC" },
      encoding: "utf8",
      timeout: 15_000,
    },
  );
}

test("headless CLI completes a deterministic fixture demo over process restarts", () => {
  const expected = {
    schemaVersion,
    projectPersisted: true,
    status: "draft",
    goalRevision: 1,
    planRevision: 1,
    artifactDigest: createHash("sha256")
      .update("synthetic fixture\n")
      .digest("hex"),
    contractRevision: 1,
    approval: "approved",
    requiredChecks: ["exact-bytes"],
    readyTasks: ["check-fixture"],
    commandReplayed: true,
    projection: "draft",
    pendingEvents: 0,
  };
  assert.deepEqual(runDemo(), expected);
  assert.deepEqual(runDemo(), expected);
});

test("CLI errors are typed, keep stdout clean, and reject redirected state", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-cli-errors-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state, { mode: 0o700 });
  const alias = join(root, "alias");
  symlinkSync(state, alias);
  const sentinel = join(root, "sentinel");
  writeFileSync(sentinel, "untouched", { mode: 0o600 });

  function failure(code: string, ...args: string[]) {
    const result = cli(...args);
    assert.ifError(result.error);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(JSON.parse(result.stderr).error.code, code);
  }
  failure("invalid_input", state, "unknown-command");
  failure("invalid_input", state, "init", "{");
  failure("invalid_state_path", alias, "init");
  const initialized = cli(state, "init");
  assert.equal(initialized.status, 0, initialized.stderr);
  assert.equal(
    JSON.parse(initialized.stdout).result.schemaVersion,
    schemaVersion,
  );
  failure("invalid_input", state, "sesh.register", "{}");
  failure(
    "not_found",
    state,
    "sesh.get",
    '{"projectId":"missing","seshId":"unknown"}',
  );
  symlinkSync(sentinel, join(state, "store.sqlite-wal"));
  failure("invalid_state_path", state, "project.list");
  assert.equal(readFileSync(sentinel, "utf8"), "untouched");
});
