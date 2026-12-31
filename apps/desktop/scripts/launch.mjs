import {
  prepareTestWorkspace,
  defaultBackendCandidate,
} from "./test-workspace.mjs";
import { prepareFixtureLinks } from "./fixture-links.mjs";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const coreSmoke = args[0] === "--core-smoke";
const eventsSpike = args.length === 1 && args[0] === "--events-spike";
const diffSpike = args.length === 1 && args[0] === "--diff-spike";
const smoke = args.length === 1 && args[0] === "--smoke";
const automated = smoke || eventsSpike || diffSpike;
const persistent =
  (args[0] === "--test-workspace" || coreSmoke) &&
  (args.length === 1 || (args.length === 4 && args[1] === "--backend"));
const projectsSmoke = args.length === 1 && args[0] === "--projects-smoke";
const evidenceName = diffSpike
  ? "diff-spike"
  : eventsSpike
    ? "events-spike"
    : "native-smoke";
if (args.length && !automated && !projectsSmoke && !persistent)
  throw new Error("Unsupported launch argument");
const electronDir = join(desktop, "node_modules/electron/dist");
const binary = join(electronDir, "Electron.app/Contents/MacOS/Electron");
const version = join(electronDir, "version");
if (
  !existsSync(binary) ||
  !existsSync(version) ||
  readFileSync(version, "utf8").trim().replace(/^v/, "") !== "45.8.2"
) {
  console.error(
    "Pinned Electron binary missing. Complete the reviewed binary installation before launching.",
  );
  process.exit(1);
}
if (
  !existsSync(join(desktop, "dist/host/main.mjs")) ||
  !existsSync(
    join(
      desktop,
      "dist/renderer",
      diffSpike
        ? "diff-spike.html"
        : eventsSpike
          ? "events-spike.html"
          : automated
            ? "index.html"
            : "projects.html",
    ),
  )
) {
  console.error("Build the desktop candidate first.");
  process.exit(1);
}
prepareFixtureLinks();
const defaultBackend =
  persistent && !args[2]
    ? defaultBackendCandidate(resolve(desktop, "../.."))
    : null;
const profile = persistent
  ? prepareTestWorkspace(
      desktop,
      args[2] ?? defaultBackend?.root,
      args[3] ?? defaultBackend?.commit,
    )
  : null;
const fixture =
  profile?.state ??
  realpathSync(mkdtempSync(join(realpathSync(tmpdir()), "pods-ui-fixture-")));
const node = realpathSync(process.execPath);
const backendRoot = profile?.backend ?? resolve(desktop, "../..");
const cli = join(backendRoot, "apps/cli/src/main.ts");
const cleanup = () => {
  if (!persistent) rmSync(fixture, { recursive: true, force: true });
};
const init = spawnSync(
  node,
  ["--disable-warning=ExperimentalWarning", cli, fixture, "init", "{}"],
  {
    cwd: backendRoot,
    env: { TZ: "UTC" },
    encoding: "utf8",
    timeout: 10000,
  },
);
if (init.status !== 0) {
  cleanup();
  console.error("Could not initialize the isolated fixture.");
  process.exit(1);
}
if (!automated) {
  const repositories = join(fixture, "repositories");
  mkdirSync(repositories, { mode: 0o700, recursive: true });
  for (const name of ["Captions", "Upstarts", "Notlinear"]) {
    const root = join(repositories, name);
    if (existsSync(join(root, ".git"))) continue;
    const created = spawnSync(
      "/usr/bin/git",
      ["init", "-q", "--template=", root],
      {
        env: {
          PATH: "/usr/bin:/bin",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          TZ: "UTC",
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    if (created.status !== 0) {
      cleanup();
      throw new Error("Could not initialize disposable project repository");
    }
    if (persistent) {
      writeFileSync(
        join(root, "README.md"),
        "# Disposable backend test project\n\nFLOCK_DESKTOP_PRACTICE_MARKER\n",
        { mode: 0o600 },
      );
      const source = join(root, "src");
      mkdirSync(source, { recursive: true, mode: 0o700 });
      writeFileSync(
        join(source, "math.ts"),
        "// Disposable practice bug: add should return the sum.\nexport function add(a: number, b: number) { return a - b; }\n",
        { mode: 0o600 },
      );
      const verifier = join(fixture, "protected-checks", name);
      mkdirSync(verifier, { recursive: true, mode: 0o700 });
      writeFileSync(
        join(verifier, "check.test.ts"),
        'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { pathToFileURL } from "node:url";\nimport { join } from "node:path";\nconst { add } = await import(pathToFileURL(join(process.env.FLOCK_CANDIDATE_ROOT, "src/math.ts")).href);\ntest("adds positive integers", () => assert.equal(add(2, 3), 5));\n',
        { mode: 0o600 },
      );
      for (const argv of [
        ["-C", root, "add", "README.md", "src/math.ts"],
        [
          "-C",
          root,
          "-c",
          "user.name=Pods Fixture",
          "-c",
          "user.email=fixture@invalid",
          "commit",
          "-qm",
          "Disposable practice baseline",
        ],
      ]) {
        const result = spawnSync("/usr/bin/git", argv, {
          env: {
            PATH: "/usr/bin:/bin",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_SYSTEM: "/dev/null",
            TZ: "UTC",
          },
          encoding: "utf8",
          timeout: 10000,
        });
        if (result.status !== 0)
          throw Error("Could not commit the disposable practice baseline");
      }
    }
  }
}
if (persistent)
  console.log(
    `Core/local test workspace: ${fixture}\nBackend pin: ${profile?.commit ?? "none"}\nProtected practice checks: ${join(fixture, "protected-checks")}`,
  );
const env = {
  HOME: process.env.HOME,
  TMPDIR: realpathSync(tmpdir()),
  PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
  TZ: "UTC",
  PODS_UI0_NODE: node,
  PODS_CORE_SMOKE: coreSmoke ? "1" : "0",
  PODS_DESKTOP_TEST: persistent ? "1" : "0",
  PODS_DESKTOP_BACKEND: backendRoot,
  PODS_DESKTOP_COMMIT: profile?.commit ?? "",
  PODS_DESKTOP_SNAPSHOT: profile?.snapshot ?? "",
  PODS_DESKTOP_PATH: process.env.PATH ?? "/usr/bin:/bin",
  PODS_UI0_FIXTURE: fixture,
  PODS_UI0_SMOKE: automated ? "1" : "0",
  PODS_UI0_EVENTS_SPIKE: eventsSpike ? "1" : "0",
  PODS_UI0_DIFF_SPIKE: diffSpike ? "1" : "0",
};
if (projectsSmoke) {
  let passed = false;
  try {
    const run = (stage) =>
      spawnSync(binary, [desktop], {
        cwd: desktop,
        env: { ...env, PODS_UI1_SMOKE: stage },
        stdio: "inherit",
        timeout: 45000,
        killSignal: "SIGKILL",
      });
    const first = run("first");
    if (first.status !== 0)
      throw new Error("Project registration smoke did not pass");
    const report = JSON.parse(
      readFileSync(join(fixture, "projects-first.json"), "utf8"),
    );
    if (
      report.passed !== true ||
      typeof report.projectId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(report.projectId)
    )
      throw new Error("Missing validated project identity");
    if (
      typeof report.sessionId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(report.sessionId)
    )
      throw new Error("Missing validated Session identity");
    const second = run("reopen");
    const reopened = JSON.parse(
      readFileSync(join(fixture, "projects-reopen.json"), "utf8"),
    );
    passed =
      second.status === 0 &&
      reopened.passed === true &&
      reopened.projectId === report.projectId &&
      reopened.sessionId === report.sessionId &&
      reopened.desktopBuild.sha256 === report.desktopBuild.sha256;
  } catch (error) {
    console.error(`UI-1 smoke: ${error.message}`);
  }
  try {
    const cache = join(desktop, ".cache");
    if (!existsSync(cache)) mkdirSync(cache, { mode: 0o700 });
    if (realpathSync(cache) !== cache || !lstatSync(cache).isDirectory())
      throw new Error("Native smoke cache is aliased");
    const evidence = mkdtempSync(join(cache, "projects-smoke-"));
    for (const name of [
      "projects-first.json",
      "projects-first.png",
      "projects-reopen.json",
      "projects-reopen.png",
      "ui2-conductor.png",
      "ui2-session.png",
      "ui2-staffing.png",
    ]) {
      if (existsSync(join(fixture, name)))
        copyFileSync(join(fixture, name), join(evidence, name));
      else if (passed)
        throw new Error(`Missing required smoke evidence: ${name}`);
    }
    console.log(`UI-1 restart evidence: ${evidence}`);
  } catch (error) {
    passed = false;
    console.error(error.message);
  } finally {
    cleanup();
  }
  process.exit(passed ? 0 : 1);
}
if (automated)
  console.log("[native-smoke] fixture initialized; starting Electron");
const child = spawn(binary, [desktop], { cwd: desktop, env, stdio: "inherit" });
const smokeTimer = automated
  ? setTimeout(() => {
      console.error("Native smoke exceeded 30 seconds.");
      child.kill("SIGKILL");
    }, 30000)
  : undefined;
child.once("error", (error) => {
  clearTimeout(smokeTimer);
  console.error(
    `Electron could not be started: ${error.code ?? error.message}`,
  );
  cleanup();
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  clearTimeout(smokeTimer);
  if (signal || code !== 0)
    console.error(
      `Electron exited: code=${code ?? "none"} signal=${signal ?? "none"}`,
    );
  try {
    if (automated && existsSync(join(fixture, evidenceName + ".json"))) {
      const cache = join(desktop, ".cache");
      if (!existsSync(cache)) mkdirSync(cache, { mode: 0o700 });
      if (realpathSync(cache) !== cache || !lstatSync(cache).isDirectory())
        throw new Error("Native smoke cache is aliased");
      const evidence = mkdtempSync(join(cache, evidenceName + "-"));
      for (const name of [
        evidenceName + ".json",
        evidenceName + ".png",
        ...(diffSpike ? ["diff-spike-wide.png"] : []),
      ])
        if (existsSync(join(fixture, name)))
          copyFileSync(join(fixture, name), join(evidence, name));
      console.log(`Native smoke evidence: ${evidence}`);
    } else if (automated)
      console.error("Native smoke produced no report; launch is unverified.");
    process.exitCode = code ?? 1;
    if (automated && !existsSync(join(fixture, evidenceName + ".json")))
      process.exitCode = 1;
  } catch (error) {
    console.error(`Could not preserve native smoke evidence: ${error.message}`);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => child.kill(signal));
