import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TestContext } from "node:test";
import { projectService } from "@flock/domain";
import { inspectRepository } from "@flock/integrations";
import {
  backupStore,
  openStore,
  restoreStore,
  schemaVersion,
  sqliteProjects,
} from "@flock/store";

function git(root: string, ...args: string[]): void {
  execFileSync("/usr/bin/git", args, {
    cwd: root,
    env: {
      PATH: "/usr/bin:/bin",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    },
    stdio: "pipe",
  });
}

function fixture(t: TestContext) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "flock-project-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return (name: string) => join(base, name);
}

function makeRepo(root: string): void {
  mkdirSync(root);
  git(root, "init", "--quiet", "--template=");
}

test("registers an unborn root, sanitizes origin, and preserves identity across reopen", (t) => {
  const path = fixture(t);
  const root = path("repo space");
  makeRepo(root);
  git(
    root,
    "remote",
    "add",
    "origin",
    "https://synthetic-token@example.test/team/repo.git?token=hidden#secret",
  );
  const dbPath = path("projects.sqlite");
  let registered;
  {
    using db = openStore(dbPath);
    const projects = projectService(
      sqliteProjects(db),
      inspectRepository,
      randomUUID,
    );
    registered = projects.register(root);
    assert.match(registered.id, /^[0-9a-f-]{36}$/);
    assert.equal(registered.canonicalRoot, root);
    assert.equal(registered.origin, "https://example.test/team/repo.git");
    assert.equal(registered.dirty, false);
    assert.throws(() => projects.register(root), { code: "duplicate_project" });
  }
  using reopened = openStore(dbPath);
  const projects = projectService(
    sqliteProjects(reopened),
    inspectRepository,
    randomUUID,
  );
  assert.deepEqual(projects.get(registered.id), registered);
  assert.deepEqual(projects.list(), [registered]);
  git(root, "remote", "set-url", "origin", "git@example.test:team/renamed.git");
  writeFileSync(join(root, "untracked.txt"), "local work");
  const current = projects.inspect(registered.id, root);
  assert.equal(current.id, registered.id);
  assert.equal(current.origin, "ssh://example.test/team/renamed.git");
  assert.equal(current.dirty, true);
  assert.throws(
    () => projects.inspect(registered.id, root, { requireClean: true }),
    { code: "dirty_repo" },
  );
  assert.deepEqual(projects.get(registered.id), registered);
});

test("rejects symlinks, nested paths, wrong roots and replacement repositories", (t) => {
  const path = fixture(t);
  const root = path("repo");
  makeRepo(root);
  makeRepo(path("other"));
  symlinkSync(root, path("alias"));
  mkdirSync(join(root, "child"));
  using db = openStore(":memory:");
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  assert.throws(() => projects.register(path("alias")), {
    code: "outside_scope",
  });
  assert.throws(() => projects.register(join(root, "child")), {
    code: "wrong_repo",
  });
  assert.throws(() => projects.register(root + "/child/.."), {
    code: "outside_scope",
  });
  const project = projects.register(root);
  assert.throws(() => projects.inspect(project.id, path("other")), {
    code: "wrong_repo",
  });
  assert.throws(() => projects.inspect("missing", root), {
    code: "project_not_found",
  });
  renameSync(root, path("preserved"));
  makeRepo(root);
  assert.throws(() => projects.inspect(project.id, root), {
    code: "wrong_repo",
  });
});

test("rejects redirected Git metadata and unsupported repository configuration", (t) => {
  const path = fixture(t);
  const root = path("repo");
  makeRepo(root);
  git(root, "config", "include.path", "/never/read/this");
  assert.throws(() => inspectRepository(root), { code: "unsupported_repo" });
  git(root, "config", "--local", "--unset", "include.path");
  git(root, "config", "filter.synthetic.clean", "not-a-command");
  assert.throws(() => inspectRepository(root), { code: "unsupported_repo" });
  mkdirSync(path("redirect"));
  symlinkSync(join(root, ".git"), join(path("redirect"), ".git"));
  assert.throws(() => inspectRepository(path("redirect")), {
    code: "wrong_repo",
  });
});

test("version two project survives migration and backup without silently acquiring an identity", async (t) => {
  const path = fixture(t);
  const root = path("repo");
  makeRepo(root);
  const dbPath = path("v2.sqlite");
  {
    using old = new DatabaseSync(dbPath);
    old.exec(`
      PRAGMA application_id = 1179406147;
      PRAGMA user_version = 2;
      CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, canonical_root TEXT NOT NULL) STRICT;
      CREATE UNIQUE INDEX projects_canonical_root ON projects(canonical_root);
    `);
    old.prepare("INSERT INTO projects VALUES (?, ?)").run("prior", root);
  }
  using db = openStore(dbPath);
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  assert.equal(
    db.prepare("PRAGMA user_version").get()?.user_version,
    schemaVersion,
  );
  assert.deepEqual(projects.get("prior"), {
    id: "prior",
    canonicalRoot: root,
    repositoryIdentity: null,
    origin: null,
    dirty: null,
  });
  assert.throws(() => projects.inspect("prior", root), { code: "wrong_repo" });
  assert.throws(() => projects.register(root), { code: "duplicate_project" });
  const snapshot = path("snapshot.sqlite");
  const receipt = await backupStore(db, snapshot);
  const restored = path("restored.sqlite");
  await restoreStore(snapshot, restored, receipt.sha256);
  using recovered = openStore(restored);
  assert.deepEqual(sqliteProjects(recovered).list(), projects.list());
});

test("index flags cannot hide tracked changes from the clean policy", (t) => {
  const path = fixture(t);
  const root = path("repo");
  makeRepo(root);
  const tracked = join(root, "tracked.txt");
  writeFileSync(tracked, "baseline\n");
  git(root, "add", "tracked.txt");
  git(
    root,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-qm",
    "baseline",
  );

  using db = openStore(":memory:");
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  const project = projects.register(root);
  assert.equal(project.dirty, false);
  for (const flag of ["assume-unchanged", "skip-worktree"]) {
    git(root, "update-index", `--${flag}`, "tracked.txt");
    writeFileSync(tracked, "changed\n");
    assert.equal(projects.inspect(project.id, root).dirty, true);
    assert.throws(
      () => projects.inspect(project.id, root, { requireClean: true }),
      {
        code: "dirty_repo",
      },
    );
    writeFileSync(tracked, "baseline\n");
    git(root, "update-index", `--no-${flag}`, "tracked.txt");
  }
  assert.equal(
    projects.inspect(project.id, root, { requireClean: true }).dirty,
    false,
  );
});
