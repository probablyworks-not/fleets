import assert from "node:assert/strict";
import { test } from "node:test";
import { handleFailedTurn } from "./quota-probe.ts";

test("matrix F pauses on a native quota error without dispatching", () => {
  const dispatches: string[] = [];
  // Shape from the pinned T3 Codex rate-limit snapshot regression fixture.
  const terminalTurn = { error: { codexErrorInfo: "usageLimitExceeded" } };
  const status = handleFailedTurn(terminalTurn, () => dispatches.push("same-provider retry"));

  assert.equal(status, "waiting_quota");
  assert.deepEqual(dispatches, []);
});

test("a non-quota control can invoke the retry port", () => {
  const dispatches: string[] = [];
  const terminalTurn = { error: { codexErrorInfo: "transport_error" } };
  const status = handleFailedTurn(terminalTurn, () => dispatches.push("same-provider retry"));

  assert.equal(status, "retry_requested");
  assert.deepEqual(dispatches, ["same-provider retry"]);
});
