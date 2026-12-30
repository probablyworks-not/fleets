/**
 * Runs the Flock-owned local T3 server in the foreground:
 *   node apps/cli/src/native-server.ts <state-directory>
 * Loopback only, its own data directory inside the state directory, Supervised
 * by default, telemetry off. Ctrl-C stops it. It dispatches nothing itself.
 */
import { spawn } from "node:child_process";
import {
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  flockTaskWorkflowName,
  flockTaskWorkflowSource,
  nativeServerSettings,
} from "@flock/runtime";
import { serverDirectory, t3Command, t3Environment } from "./native-host.ts";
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
mkdirSync(join(baseDir, "userdata"), { recursive: true, mode: 0o700 });
mkdirSync(join(baseDir, "workflows"), { recursive: true, mode: 0o700 });
writeFileSync(
  join(baseDir, "userdata", "settings.json"),
  JSON.stringify(nativeServerSettings()),
  { mode: 0o600 },
);
writeFileSync(
  join(baseDir, "workflows", `${flockTaskWorkflowName}.ts`),
  flockTaskWorkflowSource,
  { mode: 0o600 },
);
rmSync(descriptor, { force: true });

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
const stop = () => {
  rmSync(descriptor, { force: true });
  server.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => {
  rmSync(descriptor, { force: true });
  console.log("Native server stopped");
  process.exit(code ?? 0);
});

const t3 = t3Command(baseDir);
let ready = false;
for (let attempt = 0; attempt < 60 && !ready; attempt += 1) {
  await delay(500);
  ready = (await t3(["workflow", "list", "--json"])).exitCode === 0;
}
if (!ready) {
  console.error(`Server did not become ready; see ${baseDir}/server.log`);
  stop();
} else {
  writeFileSync(
    descriptor,
    JSON.stringify({
      origin: `http://127.0.0.1:${port}`,
      environmentId: readFileSync(
        join(baseDir, "userdata", "environment-id"),
        "utf8",
      ).trim(),
      pid: server.pid,
      startedAt: new Date().toISOString(),
    }),
    { mode: 0o600 },
  );
  console.log(`Native server ready on 127.0.0.1:${port}. Ctrl-C to stop.`);
}
