/**
 * Runs the Flock-owned local T3 server in the foreground:
 *   node apps/cli/src/native-server.ts <state-directory>
 * Loopback only, its own data directory inside the state directory, Supervised
 * by default, telemetry off. Ctrl-C stops it. It dispatches nothing itself.
 */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  codexConfigToml,
  flockTaskWorkflowName,
  flockTaskWorkflowSource,
  nativeServerSettings,
} from "@flock/runtime";
import {
  clearHostFiles,
  hostHeartbeatMs,
  hostLiveness,
  shutdownRequested,
  writeHeartbeat,
} from "./host-control.ts";
import {
  codexHomeDirectory,
  serverDirectory,
  t3Command,
  t3Environment,
} from "./native-host.ts";
import { statePaths } from "./state.ts";

const [state] = process.argv.slice(2);
const uid = process.getuid?.();
if (!state || uid === undefined) {
  console.error("Usage: node apps/cli/src/native-server.ts <state-directory>");
  process.exit(2);
}
process.umask(0o077);
statePaths(state, uid, false);
const baseDir = serverDirectory(state);
const descriptor = join(baseDir, "server.json");
const running = hostLiveness(baseDir, new Date()).state;
if (running === "ready" || running === "starting") {
  console.error("A native host is already running for this state directory");
  process.exit(3);
}
mkdirSync(join(baseDir, "userdata"), { recursive: true, mode: 0o700 });
mkdirSync(join(baseDir, "workflows"), { recursive: true, mode: 0o700 });
const codexHome = codexHomeDirectory(baseDir);
mkdirSync(codexHome, { recursive: true, mode: 0o700 });
writeFileSync(join(codexHome, "config.toml"), codexConfigToml, { mode: 0o600 });
writeFileSync(
  join(baseDir, "userdata", "settings.json"),
  JSON.stringify(nativeServerSettings(codexHome)),
  { mode: 0o600 },
);
writeFileSync(
  join(baseDir, "workflows", `${flockTaskWorkflowName}.ts`),
  flockTaskWorkflowSource,
  { mode: 0o600 },
);
clearHostFiles(baseDir);
const instanceId = randomUUID();
const startedAt = new Date().toISOString();
let phase: "starting" | "ready" = "starting";
const beat = () =>
  writeHeartbeat(baseDir, {
    instanceId,
    phase,
    startedAt,
    at: new Date().toISOString(),
  });
beat();

const port = await new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    if (!address || typeof address === "string") reject(new Error("No port"));
    else probe.close(() => resolve(address.port));
  });
});
const log = openSync(join(baseDir, "server.log"), "w", 0o600);
const server = spawn(
  "t3",
  [
    "serve",
    "--mode",
    "desktop",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--base-dir",
    baseDir,
    "--no-browser",
    baseDir,
  ],
  { cwd: baseDir, env: t3Environment(baseDir), stdio: ["ignore", log, log] },
);
// Only this process, which spawned the server, ever signals it.
const stop = () => {
  server.kill("SIGTERM");
};
const heart = setInterval(() => {
  beat();
  if (shutdownRequested(baseDir, instanceId)) stop();
}, hostHeartbeatMs);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => {
  clearInterval(heart);
  clearHostFiles(baseDir);
  console.log("Native server stopped");
  process.exit(code ?? 0);
});

const t3 = t3Command(baseDir);
const environmentFile = join(baseDir, "userdata", "environment-id");
let ready = false;
for (let attempt = 0; attempt < 60 && !ready; attempt += 1) {
  await delay(500);
  // Both: a listing can succeed before the server has named its environment.
  ready =
    (await t3(["workflow", "list", "--json"])).exitCode === 0 &&
    existsSync(environmentFile);
}
if (!ready) {
  console.error(`Server did not become ready; see ${baseDir}/server.log`);
  stop();
} else {
  writeFileSync(
    descriptor,
    JSON.stringify({
      origin: `http://127.0.0.1:${port}`,
      environmentId: readFileSync(environmentFile, "utf8").trim(),
      instanceId,
      startedAt,
    }),
    { mode: 0o600 },
  );
  phase = "ready";
  beat();
  console.log(`Native server ready on 127.0.0.1:${port}. Ctrl-C to stop.`);
}
