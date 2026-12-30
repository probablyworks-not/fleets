import { prepareFixtureLinks } from "./fixture-links.mjs";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const eventsSpike = args.length === 1 && args[0] === "--events-spike";
const diffSpike = args.length === 1 && args[0] === "--diff-spike";
const smoke = args.length === 1 && args[0] === "--smoke";
const automated = smoke || eventsSpike || diffSpike;
const projectsSmoke = args.length === 1 && args[0] === "--projects-smoke";
const evidenceName = diffSpike
  ? "diff-spike"
  : eventsSpike
    ? "events-spike"
    : "native-smoke";
if (args.length && !automated && !projectsSmoke)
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
const fixture = realpathSync(
  mkdtempSync(join(realpathSync(tmpdir()), "pods-ui-fixture-")),
);
const node = realpathSync(process.execPath);
const cli = resolve(desktop, "../cli/src/main.ts");
const cleanup = () => rmSync(fixture, { recursive: true, force: true });
const init = spawnSync(
  node,
  ["--disable-warning=ExperimentalWarning", cli, fixture, "init", "{}"],
  {
    cwd: resolve(desktop, "../.."),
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
  mkdirSync(repositories, { mode: 0o700 });
  for (const name of ["Captions", "Upstarts", "Notlinear"]) {
    const root = join(repositories, name);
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
  }
}
const env = {
  HOME: process.env.HOME,
  TMPDIR: realpathSync(tmpdir()),
  PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
  TZ: "UTC",
  PODS_UI0_NODE: node,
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
