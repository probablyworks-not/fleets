import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { prepareTestWorkspace } from "../scripts/test-workspace.mjs";
test("persistent test workspace keeps identity and exports only a committed backend, excluding dirty source", (t) => {
  const desktop = realpathSync(
    mkdtempSync(join(tmpdir(), "pods-profile-test-")),
  );
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const commit = execFileSync(
    "/usr/bin/git",
    ["-C", repo, "rev-parse", "HEAD"],
    { encoding: "utf8" },
  ).trim();
  const profile = prepareTestWorkspace(desktop, repo, commit);
  t.after(() => {
    rmSync(profile.state, { recursive: true, force: true });
    rmSync(desktop, { recursive: true, force: true });
  });
  assert.deepEqual(prepareTestWorkspace(desktop, repo, commit), profile);
  assert.equal(profile.commit, commit);
  assert.equal(profile.backend, join(profile.state, "backend"));
  assert.match(profile.snapshot, /^[a-f0-9]{64}$/);
  const expected = execFileSync(
    "/usr/bin/git",
    ["-C", repo, "show", commit + ":apps/cli/src/main.ts"],
    { encoding: "utf8" },
  );
  assert.equal(
    readFileSync(join(profile.backend, "apps/cli/src/main.ts"), "utf8"),
    expected,
  );
  assert.throws(
    () => prepareTestWorkspace(desktop, repo, "HEAD"),
    /full committed/,
  );
  writeFileSync(
    join(profile.backend, "apps/cli/src/main.ts"),
    "changed after export",
  );
  assert.throws(
    () => prepareTestWorkspace(desktop, repo, commit),
    /source changed/,
  );
});

test("unified checkout selects its own committed backend instead of a legacy fixture profile", async () => {
  const { defaultBackendCandidate } = await import(
    "../scripts/test-workspace.mjs"
  );
  assert.equal(typeof defaultBackendCandidate, "function");
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const expected = execFileSync(
    "/usr/bin/git",
    ["-C", repo, "rev-parse", "HEAD"],
    { encoding: "utf8" },
  ).trim();
  assert.deepEqual(defaultBackendCandidate(repo), {
    root: realpathSync(repo),
    commit: expected,
  });
});
