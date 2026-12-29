import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appendBatch,
  fixtureBatch,
  TOTAL_EVENTS,
  virtualRange,
} from "../src/renderer/spikes/event-model.ts";

test("synthetic 10k stream stops, replays and resumes in exact order", () => {
  let events = appendBatch([], fixtureBatch(0, 5000)).events;
  const stopped = events.length;
  const replay = appendBatch(events, fixtureBatch(stopped - 20, 20));
  assert.equal(replay.duplicates, 20);
  assert.equal(replay.events.length, stopped);
  events = replay.events;
  while (events.length < TOTAL_EVENTS)
    events = appendBatch(events, fixtureBatch(events.length)).events;
  assert.equal(events.length, TOTAL_EVENTS);
  assert.ok(events.every((event, index) => event.sequence === index + 1));
  assert.equal(events.at(-1)?.sequence, 10000);
});
test("fixture gap and malformed replay reject atomically", () => {
  const original = appendBatch([], fixtureBatch(0, 3)).events;
  for (const invalid of [
    fixtureBatch(4, 1),
    [{ sequence: 2, text: "different" }],
    [{ sequence: 0, text: "Fixture event 0" }],
    [...fixtureBatch(3, 1), ...fixtureBatch(6, 1)],
  ]) {
    assert.throws(() => appendBatch(original, invalid));
    assert.equal(original.length, 3);
  }
});
test("virtual window covers boundaries with bounded row count", () => {
  for (const offset of [0, 28, 500, 10000, 279440, 280000]) {
    const { first, end } = virtualRange(10000, offset, 560);
    assert.ok(end - first <= 31 && end >= first);
    assert.ok(first >= 0 && end <= 10000);
  }
  assert.equal(virtualRange(10000, 0, 560).first, 0);
  assert.equal(virtualRange(10000, 279440, 560).end, 10000);
  assert.deepEqual(virtualRange(0, 0, 560), { first: 0, end: 0 });
});
