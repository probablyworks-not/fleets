import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("the frozen synthetic fixture reproduces its known baseline", () => {
  const baseline = spawnSync(
    process.execPath,
    ["--test", "--test-reporter=tap", "protected/investors.test.ts"],
    {
      cwd: new URL("../spike/fixtures/foundation/", import.meta.url),
      encoding: "utf8",
      env: { TZ: "UTC" },
      timeout: 15_000,
    },
  );

  assert.ifError(baseline.error);
  assert.equal(baseline.signal, null);
  assert.equal(baseline.status, 1, baseline.stderr);
  const tests = baseline.stdout.match(/^(?:not )?ok \d+ - FIX-\d+.*$/gm);
  assert.deepEqual(
    tests?.map((line) => line.match(/^(?:not )?ok \d+ - FIX-\d+/)?.[0]),
    ["ok 1 - FIX-01", "not ok 2 - FIX-02", "ok 3 - FIX-03"],
  );
  for (const expected of [
    "tests 3",
    "pass 2",
    "fail 1",
    "cancelled 0",
    "skipped 0",
    "todo 0",
  ]) {
    assert.match(baseline.stdout, new RegExp(`^# ${expected}$`, "m"));
  }
});
