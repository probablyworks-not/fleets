// Explicit manual integration probe; never run by the unattended test suite.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  schedulerService,
  t3WorkflowScheduler,
  type RunIntent,
} from "@flock/runtime";
import { openStore, sqliteRuns } from "@flock/store";
import { nativeCapabilities } from "../../apps/cli/src/native-capabilities.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "flock-b4-scheduler-")));
const fixture = join(base, "fixture"),
  data = join(base, "t3");
mkdirSync(fixture, { mode: 0o700 });
mkdirSync(join(data, "userdata"), { recursive: true, mode: 0o700 });
mkdirSync(join(data, "workflows"), { mode: 0o700 });
writeFileSync(
  join(data, "userdata", "settings.json"),
  JSON.stringify({
    workflowsEnabled: true,
    defaultRuntimeMode: "approval-required",
    enableProviderUpdateChecks: false,
  }),
  { mode: 0o600 },
);
copyFileSync(
  new URL("./foundation.ts", import.meta.url),
  join(data, "workflows", "foundation.ts"),
);
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  USER: process.env.USER,
  TMPDIR: tmpdir(),
  T3CODE_HOME: data,
  DO_NOT_TRACK: "1",
  T3CODE_TELEMETRY_ENABLED: "false",
  T3CODE_TELEMETRY_TIER: "off",
  OTEL_SDK_DISABLED: "true",
};
const port = await new Promise<number>((resolve, reject) => {
  const s = createServer();
  s.once("error", reject);
  s.listen(0, "127.0.0.1", () => {
    const a = s.address();
    if (!a || typeof a === "string") {
      s.close();
      reject(new Error("No port"));
      return;
    }
    s.close(() => resolve(a.port));
  });
});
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
    data,
    "--no-browser",
    fixture,
  ],
  { cwd: fixture, env, stdio: "ignore" },
);
try {
  const clock = () => new Date();
  const adapter = t3WorkflowScheduler(async (argv) => {
    const r = spawnSync("t3", [...argv, "--base-dir", data], {
      cwd: fixture,
      env,
      encoding: "utf8",
      timeout: 15000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return {
      exitCode: r.status ?? 1,
      stdout: r.stdout ?? "",
      stderr: r.stderr ?? "",
    };
  }, clock);
  let ready = false;
  for (let i = 0; i < 30; i++) {
    if (server.exitCode !== null) break;
    try {
      const res = await fetch("http://127.0.0.1:" + port, {
        signal: AbortSignal.timeout(500),
      });
      if (res) {
        ready = true;
        break;
      }
    } catch {}
    await delay(250);
  }
  assert.ok(ready, "T3 loopback not reachable");
  await delay(1800);
  const dbPath = join(base, "store.sqlite");
  const intent: RunIntent = {
    projectId: "fixture-project",
    seshId: "fixture-sesh",
    planRevision: 1,
    taskId: "task",
    runKey: "probe-1",
    workflow: "foundation",
    input: { key: "synthetic", early: false },
  };
  let id: string, externalId: string;
  {
    using db = openStore(dbPath);
    db.prepare("INSERT INTO projects(id,canonical_root) VALUES (?,?)").run(
      intent.projectId,
      fixture,
    );
    db.prepare(
      "INSERT INTO seshes(id,project_id,title,status,version,changed_at) VALUES (?,?,?,'draft',1,?)",
    ).run(intent.seshId, intent.projectId, "Fixture", clock().toISOString());
    const service = schedulerService(
      sqliteRuns(db),
      adapter,
      clock,
      randomUUID,
    );
    const first = await service.start(intent);
    assert.equal(first.dispatched, true);
    id = first.record.runId;
    externalId = first.record.externalRunId!;
    const replay = await service.start(intent);
    assert.equal(replay.dispatched, false);
    assert.equal(replay.record.externalRunId, externalId);
    const observed = await adapter.locate(intent);
    assert.equal(observed?.externalRunId, externalId);
    assert.equal(
      await adapter.locate({ ...intent, projectId: "different" }),
      null,
    );
    console.log("Actual T3 start, replay and scope lookup passed", externalId);
  }
  {
    using db = openStore(dbPath);
    const service = schedulerService(
      sqliteRuns(db),
      adapter,
      clock,
      randomUUID,
    );
    let run = await service.refresh(intent.projectId, id);
    for (let i = 0; i < 10 && run.checkpoint.stage !== "waiting"; i++) {
      await delay(250);
      run = await service.refresh(intent.projectId, id);
    }
    assert.equal(run.checkpoint.stage, "waiting");
    assert.equal(run.checkpoint.step, "approval");
    const stopped = await service.cancel(
      intent.projectId,
      id,
      "scope probe completed",
    );
    assert.equal(stopped.checkpoint.stage, "cancelled");
    const actual = await adapter.describe({
      scheduler: adapter.identity(),
      externalRunId: externalId,
    });
    assert.equal(actual.stage, "cancelled");
    console.log(
      "Reopen, actual waiting checkpoint and confirmed cancellation passed",
    );
    // Short-lived, read-only auth minted only for this isolated T3 server.
    // Never print or persist the bearer in Flock's state or receipts.
    const tokenResult = spawnSync(
      "t3",
      [
        "auth",
        "session",
        "issue",
        "--base-dir",
        data,
        "--scope",
        "orchestration:read",
        "--ttl",
        "2m",
        "--token-only",
      ],
      { cwd: fixture, env, encoding: "utf8", timeout: 15000, maxBuffer: 16384 },
    );
    assert.equal(tokenResult.status, 0, "Read-only session issuance failed");
    const bearer = tokenResult.stdout.trim();
    const environmentId = readFileSync(
      join(data, "userdata", "environment-id"),
      "utf8",
    ).trim();
    const result = await nativeCapabilities(
      db,
      {
        projectId: intent.projectId,
        origin: "http://127.0.0.1:" + port,
        environmentId,
      },
      { FLOCK_T3_RPC_BEARER: bearer, FLOCK_T3_MCP_BEARER: bearer },
    );
    assert.equal(result.dispatchReady, false);
    console.log(
      "Actual read-only provider capabilities:",
      JSON.stringify(
        result.providers.map((p) => ({
          driver: p.driver,
          auth: p.auth,
          subscription: p.subscription,
          supervised: p.supervised,
          available: p.available,
          health: p.health,
        })),
      ),
    );
  }
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
  for (let i = 0; i < 40 && server.exitCode === null; i++) await delay(100);
  if (server.exitCode === null) server.kill("SIGKILL");
  for (
    let i = 0;
    i < 20 && server.exitCode === null && server.signalCode === null;
    i++
  )
    await delay(100);
  if (server.exitCode !== null || server.signalCode !== null)
    rmSync(base, { recursive: true, force: true });
  console.log("Owned T3 server stopped", server.exitCode, server.signalCode);
}
