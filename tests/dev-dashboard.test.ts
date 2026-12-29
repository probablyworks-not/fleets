import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Bench } from "../apps/dev-dashboard/bench.ts";

test(
  "developer bench exercises persisted fixture evidence and refuses invalid actions",
  { timeout: 60000 },
  async () => {
    const bench = new Bench();
    const run = async (action: string) => {
      assert.equal(bench.start(action), true);
      while (bench.working) await delay(50);
      const state = bench.snapshot();
      assert.equal(state.error, null);
      assert.equal(
        state.records.some((r) => r.name === "Inspection error"),
        false,
      );
      return state;
    };
    try {
      assert.equal(bench.start("tamper"), false);
      assert.equal(bench.start("arbitrary-command"), false);
      assert.equal(bench.start("next"), true);
      assert.equal(bench.start("reset"), false);
      while (bench.working) await delay(50);
      assert.equal(bench.snapshot().phase, 1);
      for (let i = 0; i < 3; i++) await run("next");
      assert.equal(bench.snapshot().phase, 4);
      await run("tamper");
      await run("stale");
      const end = await run("all");
      assert.equal(end.phase, 6);
      assert.equal(end.gate?.releaseReady, true);
      assert.deepEqual(
        end.records
          .find((r) => r.name === "Verification receipts")
          ?.rows.map((r) => r.status),
        ["BASELINE_FAIL", "TAMPERED", "PASS"],
      );
      assert.equal(
        end.records.find((r) => r.name === "Agent runs")?.rows.length,
        0,
      );
      assert.equal(end.nativeDispatch, "unavailable");
      assert.equal(bench.start("reset"), true);
      assert.equal(bench.snapshot().phase, 0);
      assert.equal(bench.snapshot().records.length, 0);
    } finally {
      bench.close();
    }
  },
);
