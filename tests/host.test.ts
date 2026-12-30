// Host ownership over the real native-server.ts with a stand-in `t3` on PATH:
// no T3 server, provider or network beyond a loopback port probe.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { openStore } from "@flock/store";
import { hostDispatch } from "../apps/cli/src/host.ts";
import { hostLiveness, writeHeartbeat } from "../apps/cli/src/host-control.ts";

type Json = Record<string, any>;

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-host-")));
  const state = join(root, "state");
  const bin = join(root, "bin");
  mkdirSync(join(state, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(bin);
  // Serves by waiting; exits when told to or when its parent has gone.
  writeFileSync(
    join(bin, "t3"),
    `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const base = args[args.indexOf("--base-dir") + 1];
if (args[0] !== "serve") process.exit(0);
// Late on purpose: a listing can succeed before the server has written this.
setTimeout(() => writeFileSync(base + "/userdata/environment-id", "env-fake"), 1500);
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent) process.exit(0); }, 200);
process.on("SIGTERM", () => process.exit(0));
`,
  );
  chmodSync(join(bin, "t3"), 0o755);
  const db = openStore(join(state, "store.sqlite"));
  chmodSync(join(state, "store.sqlite"), 0o600);
  const started: ChildProcess[] = [];
  t.after(async () => {
    for (const child of started)
      if (child.exitCode === null) child.kill("SIGTERM");
    db.close();
    await delay(300);
    rmSync(root, { recursive: true, force: true });
  });
  const serve = () => {
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        fileURLToPath(
          new URL("../apps/cli/src/native-server.ts", import.meta.url),
        ),
        state,
      ],
      {
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: root },
        stdio: "ignore",
      },
    );
    started.push(child);
    const exited = new Promise<number | null>((resolve) =>
      child.once("exit", resolve),
    );
    return { child, exited };
  };
  const call = (
    command: "host.status" | "host.shutdown",
    input: Json = {},
    skewMs = 0,
  ): Promise<any> =>
    hostDispatch(
      db,
      state,
      command,
      input,
      () => new Date(Date.now() + skewMs),
    );
  const until = async (wanted: string) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const status = await call("host.status");
      if (status.state === wanted) return status;
      await delay(100);
    }
    throw new Error(`host never became ${wanted}`);
  };
  return { root, state, serve, call, until, base: join(state, "t3") };
}

test("a state with no host says so, and there is nothing to stop", async (t) => {
  const s = setup(t);
  const status = await s.call("host.status");
  assert.equal(status.state, "not_configured");
  assert.equal(status.instanceId, null);
  assert.deepEqual(status.unsettled, { runs: [], advice: [] });
  assert.deepEqual(await s.call("host.shutdown", { instanceId: "x" }), {
    state: "not_running",
  });
});

test("only the named live instance is stopped, and only one can run", async (t) => {
  const s = setup(t);
  const first = s.serve();
  const ready = await s.until("ready");
  assert.equal(await s.serve().exited, 3, "a second host refuses to start");
  assert.equal((await s.call("host.status")).instanceId, ready.instanceId);
  await assert.rejects(
    s.call("host.shutdown", { instanceId: "another-instance" }),
    { code: "stale_revision" },
  );
  assert.equal(first.child.exitCode, null);
  const stopped = await s.call("host.shutdown", {
    instanceId: ready.instanceId,
  });
  assert.equal(stopped.state, "stopped");
  assert.equal(await first.exited, 0);
  assert.equal(existsSync(join(s.base, "server.json")), false);
  assert.equal((await s.call("host.status")).state, "not_configured");
});

test("a killed host leaves a stale record that is never trusted or signalled", async (t) => {
  const s = setup(t);
  const first = s.serve();
  const ready = await s.until("ready");
  first.child.kill("SIGKILL");
  await first.exited;
  const late = await s.call("host.status", {}, 20_000);
  assert.equal(late.state, "stale");
  assert.equal(late.instanceId, ready.instanceId);
  assert.deepEqual(
    await s.call("host.shutdown", { instanceId: ready.instanceId }, 20_000),
    { state: "not_running" },
  );
});

test("a descriptor without a heartbeat is stale, however it got there", (t) => {
  const s = setup(t);
  mkdirSync(s.base, { recursive: true });
  writeFileSync(join(s.base, "server.json"), '{"pid":1}');
  assert.equal(hostLiveness(s.base, new Date()).state, "stale");
  writeHeartbeat(s.base, {
    instanceId: "i",
    phase: "starting",
    startedAt: new Date().toISOString(),
    at: new Date().toISOString(),
  });
  assert.equal(hostLiveness(s.base, new Date()).state, "starting");
});
