import assert from "node:assert/strict";
import { test } from "node:test";
import {
  closeHidesWindow,
  safelyQuitHost,
} from "../src/host/host-lifecycle.mts";

const health = (state: string, instanceId: string | null, runs = 0) => ({
  ok: true as const,
  result: {
    protocol: 1,
    state,
    instanceId,
    unsettled: {
      runs: Array.from({ length: runs }, (_, i) => ({
        runKey: `run-${i}`,
        model: "fixture-model",
      })),
      advice: [],
    },
  },
});

function host(replies: ReturnType<typeof health>[]) {
  const calls: unknown[] = [];
  return {
    calls,
    deps: (agree: boolean) => ({
      status: async () => (replies.length > 1 ? replies.shift()! : replies[0]!),
      shutdown: async (id: string, interrupt: boolean) => {
        calls.push([id, interrupt]);
        return { ok: true as const, result: null };
      },
      confirm: async (lines: string[]) => {
        calls.push(lines);
        return agree;
      },
      wait: async () => {},
    }),
  };
}

test("closing the window hides it while the app keeps running", () => {
  assert.equal(closeHidesWindow(true, false, "darwin"), true);
  assert.equal(closeHidesWindow(true, true, "darwin"), false);
  assert.equal(closeHidesWindow(false, false, "darwin"), false);
  assert.equal(closeHidesWindow(true, false, "linux"), false);
});

test("quit with active runs asks, and cancel stops nothing", async () => {
  const active = host([health("ready", "one", 1)]);
  assert.equal(await safelyQuitHost(active.deps(false)), false);
  assert.deepEqual(active.calls, [["run-0 · fixture-model"]]);
});

test("stop and quit interrupts only the host that was asked about", async () => {
  const stopped = host([
    health("ready", "one", 1),
    health("not_configured", null),
  ]);
  assert.equal(await safelyQuitHost(stopped.deps(true)), true);
  assert.deepEqual(stopped.calls.at(-1), ["one", true]);
  const replaced = host([health("ready", "one"), health("ready", "two")]);
  await assert.rejects(
    safelyQuitHost(replaced.deps(true)),
    /Another host instance is running/,
  );
});

test("quit is cancelled while the host is starting or unreadable", async () => {
  await assert.rejects(
    safelyQuitHost(host([health("starting", null)]).deps(true)),
    /still starting/,
  );
  await assert.rejects(
    safelyQuitHost(host([health("ready", null)]).deps(true)),
    /Unknown host health/,
  );
});
