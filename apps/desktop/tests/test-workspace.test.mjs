import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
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

test("a throwaway profile neither reuses nor overwrites the saved test workspace", (t) => {
  const desktop = realpathSync(
    mkdtempSync(join(tmpdir(), "pods-profile-test-")),
  );
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const commit = execFileSync(
    "/usr/bin/git",
    ["-C", repo, "rev-parse", "HEAD"],
    { encoding: "utf8" },
  ).trim();
  const pointer = join(desktop, ".cache", `test-workspace-${commit}.json`);
  const states = [];
  t.after(() => {
    for (const state of states) rmSync(state, { recursive: true, force: true });
    rmSync(desktop, { recursive: true, force: true });
  });
  const open = (options) => {
    const profile = prepareTestWorkspace(desktop, repo, commit, options);
    states.push(profile.state);
    return profile;
  };
  const first = open({ ephemeral: true });
  assert.equal(existsSync(pointer), false);
  const saved = open();
  const written = readFileSync(pointer, "utf8");
  const second = open({ ephemeral: true });
  assert.equal(new Set([first.state, saved.state, second.state]).size, 3);
  assert.equal(second.commit, commit);
  assert.equal(readFileSync(pointer, "utf8"), written);
});

test("saved data stays in place when the backend version changes, with the database copied first", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pods-saved-test-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  // Two versions of the committed backend, in a throwaway repository.
  const source = join(root, "source");
  execFileSync("/usr/bin/git", ["init", "-q", "--template=", source]);
  const archive = execFileSync(
    "/usr/bin/git",
    [
      "-C",
      repo,
      "archive",
      "HEAD",
      "package.json",
      "pnpm-lock.yaml",
      "packages",
      "apps/cli",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  execFileSync("/usr/bin/tar", ["-x", "-f", "-", "-C", source], {
    input: archive,
  });
  const commit = (message) => {
    const git = (...args) =>
      execFileSync(
        "/usr/bin/git",
        [
          "-C",
          source,
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@invalid",
          ...args,
        ],
        { encoding: "utf8" },
      ).trim();
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const first = commit("one");
  writeFileSync(join(source, "apps/cli/src/later.ts"), "export {};\n");
  const second = commit("two");

  const desktop = join(root, "desktop");
  const durable = join(root, "Saved Data");
  const open = (version) =>
    prepareTestWorkspace(desktop, source, version, { durable });
  const profile = open(first);
  assert.equal(profile.state, join(durable, "workspace"));
  const db = new DatabaseSync(join(profile.state, "store.sqlite"));
  db.exec("CREATE TABLE history (line TEXT); INSERT INTO history VALUES ('a')");
  db.close();

  const upgraded = open(second);
  assert.equal(upgraded.state, profile.state);
  assert.equal(upgraded.commit, second);
  assert.equal(
    readFileSync(join(upgraded.backend, "apps/cli/src/later.ts"), "utf8"),
    "export {};\n",
  );
  const rows = (path) => {
    const store = new DatabaseSync(path, { readOnly: true });
    try {
      return store.prepare("SELECT line FROM history").all().length;
    } finally {
      store.close();
    }
  };
  assert.equal(rows(join(upgraded.state, "store.sqlite")), 1);
  const [backup] = readdirSync(join(upgraded.state, "backups"));
  assert.equal(rows(join(upgraded.state, "backups", backup)), 1);
  assert.deepEqual(open(second), upgraded);
});
