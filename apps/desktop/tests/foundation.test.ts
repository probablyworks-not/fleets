import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  createFixtureBridge,
  decodeFixtureRequest,
} from "../src/fixture-bridge.ts";

import {
  podsIconNames,
  podsIconPath,
  podsIconGeometry,
} from "../src/theme/icons.ts";

const id = "00000000-0000-4000-8000-000000000001";
test("fixture bridge accepts bounded reads only and rejects unknown fields", () => {
  assert.deepEqual(decodeFixtureRequest({ operation: "project.list" }), {
    operation: "project.list",
  });
  assert.equal(
    decodeFixtureRequest({ operation: "project.list", root: "/tmp" }),
    undefined,
  );
  for (const operation of [
    "project.register",
    "run.start",
    "release.decide",
    "artifact.open",
    "__proto__",
    "constructor",
  ])
    assert.equal(decodeFixtureRequest({ operation, projectId: id }), undefined);
  for (const limit of [0, -1, 101, NaN, 1.5, "1"])
    assert.equal(
      decodeFixtureRequest({ operation: "sesh.list", projectId: id, limit }),
      undefined,
    );
  assert.equal(
    decodeFixtureRequest({
      operation: "event.list",
      projectId: id,
      afterSequence: -1,
    }),
    undefined,
  );
  assert.equal(
    decodeFixtureRequest({ operation: "project.get", projectId: "../other" }),
    undefined,
  );
  assert.equal(
    decodeFixtureRequest({
      operation: "sesh.list",
      projectId: id,
      afterId: "invalid",
    }),
    undefined,
  );
  assert.equal(decodeFixtureRequest(null), undefined);
});

test("real CLI reads across process restart, rejects writes and preserves fixture state", async (t) => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-fixture-")));
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "pods-ui-repo-")));
  t.after(() => {
    rmSync(state, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  const entry = fileURLToPath(
    new URL("../../cli/src/main.ts", import.meta.url),
  );
  const cli = (operation: string, payload: unknown = {}) => {
    const child = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        entry,
        state,
        operation,
        JSON.stringify(payload),
      ],
      {
        env: { TZ: "UTC" },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout).result;
  };
  const git = spawnSync("/usr/bin/git", ["init", "-q", repo], {
    encoding: "utf8",
    timeout: 10000,
    env: { TZ: "UTC" },
  });
  assert.equal(git.status, 0, git.stderr);
  writeFileSync(join(repo, "sentinel.txt"), "untouched\n");
  cli("init");
  const reader = createFixtureBridge(state);
  assert.deepEqual(await reader.request({ operation: "project.list" }), {
    ok: true,
    result: [],
  });
  const project = cli("project.register", { root: repo });
  cli("sesh.register", {
    projectId: project.id,
    title: "Fixture session",
    idempotencyKey: "ui0-test",
  });
  const restarted = createFixtureBridge(state);
  assert.deepEqual(await restarted.request({ operation: "project.list" }), {
    ok: true,
    result: cli("project.list"),
  });
  assert.deepEqual(
    await restarted.request({
      operation: "sesh.list",
      projectId: project.id,
      limit: 10,
    }),
    {
      ok: true,
      result: cli("sesh.list", { projectId: project.id, limit: 10 }),
    },
  );
  assert.deepEqual(
    await restarted.request({
      operation: "event.list",
      projectId: project.id,
      afterSequence: 0,
      limit: 10,
    }),
    {
      ok: true,
      result: cli("event.list", {
        projectId: project.id,
        afterSequence: 0,
        limit: 10,
      }),
    },
  );
  assert.equal(
    (await restarted.request({ operation: "run.start", projectId: project.id }))
      .ok,
    false,
  );
  assert.deepEqual(
    await restarted.request({ operation: "sesh.list", projectId: id }),
    { ok: false, error: { code: "not_found", message: "Project not found" } },
  );
  const inFlight = restarted.request({ operation: "project.list" });
  assert.deepEqual(await restarted.request({ operation: "project.list" }), {
    ok: false,
    error: { code: "busy", message: "A fixture read is already running" },
  });
  assert.equal((await inFlight).ok, true);
  assert.equal(readFileSync(join(repo, "sentinel.txt"), "utf8"), "untouched\n");
  assert.equal(cli("project.list").length, 1);
  const alias = join(repo, "alias");
  symlinkSync(state, alias);
  assert.throws(() => createFixtureBridge(alias), /disposable fixture/);
  assert.throws(() => createFixtureBridge(repo), /disposable fixture/);
  const nonPrivate = join(state, "nested");
  mkdirSync(nonPrivate, { mode: 0o755 });
  assert.throws(() => createFixtureBridge(nonPrivate), /disposable fixture/);
});

test("Graphite theme matches exact handoff declarations and icon sources agree", () => {
  const design = readFileSync(
    new URL("../../../Docs/design/pods-ui/DESIGN.md", import.meta.url),
    "utf8",
  );
  const tokens = readFileSync(
    new URL("../src/theme/tokens.css", import.meta.url),
    "utf8",
  );
  const declarations = design.split("```css\n")[1].split("```")[0];
  const properties = (css: string) =>
    Object.fromEntries(
      Array.from(css.matchAll(/(--[\w-]+):([^;]+);/g), (m) => [
        m[1],
        m[2]
          .trim()
          .replace(/#[0-9a-f]{6}/gi, (hex) => hex.toLowerCase())
          .replace(/,\s*/g, ",")
          .replace(/,\./g, ",0."),
      ]),
    );
  assert.deepEqual(properties(tokens), properties(declarations));
  assert.match(tokens, /color-scheme:\s*dark/);
  const icons = JSON.parse(
    readFileSync(
      new URL(
        "../../../Docs/design/pods-ui/assets/pods-icons.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const svg = readFileSync(
    new URL(
      "../../../Docs/design/pods-ui/assets/pods-icons.svg",
      import.meta.url,
    ),
    "utf8",
  );
  assert.ok(Object.keys(icons).length > 50);
  assert.deepEqual(podsIconNames, Object.keys(icons));
  assert.equal(podsIconGeometry.viewBox, "0 0 24 24");
  assert.equal(podsIconPath("constructor"), undefined);
  assert.equal(podsIconPath("not-an-icon"), undefined);
  for (const [name, path] of Object.entries(icons)) {
    assert.equal(typeof path, "string");
    assert.equal(podsIconPath(name), path);
    assert.ok(svg.includes('id="' + name + '"'), name);
    assert.ok(svg.includes('d="' + path + '"'), name);
  }
});

test("bundled font assets match pinned source digests and local CSS", () => {
  const root = new URL("../", import.meta.url);
  const manifest = JSON.parse(
    readFileSync(new URL("src/theme/source-manifest.json", root), "utf8"),
  ) as {
    fonts: {
      package: string;
      version: string;
      license: string;
      files: { file: string; sha256: string }[];
    }[];
  };
  assert.deepEqual(
    manifest.fonts.map((f) => [f.package, f.version, f.license]),
    [
      ["@fontsource-variable/host-grotesk", "6.0.0", "OFL-1.1"],
      ["@fontsource-variable/geist-mono", "6.0.1", "OFL-1.1"],
    ],
  );
  assert.equal(manifest.fonts.flatMap((f) => f.files).length, 20);
  for (const font of manifest.fonts) {
    const slug = font.package.split("/")[1];
    const css = readFileSync(
      new URL(`src/theme/fonts/${slug}/font.css`, root),
      "utf8",
    );
    assert.doesNotMatch(css, /https?:|@import/);
    assert.match(
      readFileSync(new URL(`public/licenses/${slug}-OFL.txt`, root), "utf8"),
      /SIL Open Font License/,
    );
    for (const item of font.files) {
      const file = readFileSync(new URL(item.file, root));
      assert.equal(file.subarray(0, 4).toString(), "wOF2");
      assert.equal(
        createHash("sha256").update(file).digest("hex"),
        item.sha256,
      );
      assert.ok(css.includes(item.file.split("/").at(-1)!));
    }
  }
});
