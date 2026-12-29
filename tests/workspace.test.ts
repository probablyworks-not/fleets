import assert from "node:assert/strict";
import test from "node:test";

test("the workspace resolves the domain package entry point", async () => {
  const domain = await import("@flock/domain");
  assert.equal(Object.prototype.toString.call(domain), "[object Module]");
});
