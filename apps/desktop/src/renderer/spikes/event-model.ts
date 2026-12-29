// Synthetic single-stream fixture. Its contiguous sequence is NOT a production
// cursor contract (Sesh, verification and memory ledgers remain separate).
export type FixtureEvent = { sequence: number; text: string };
export const TOTAL_EVENTS = 10000;
export const BATCH_SIZE = 100;
export function fixtureEvent(sequence: number): FixtureEvent {
  return { sequence, text: `Fixture event ${sequence}` };
}
export function fixtureBatch(after: number, limit = BATCH_SIZE) {
  return Array.from(
    { length: Math.max(0, Math.min(limit, TOTAL_EVENTS - after)) },
    (_, i) => fixtureEvent(after + i + 1),
  );
}
export function appendBatch(
  current: readonly FixtureEvent[],
  batch: readonly FixtureEvent[],
) {
  const next = [...current];
  let duplicates = 0;
  for (const event of batch) {
    if (
      !Number.isInteger(event.sequence) ||
      event.sequence < 1 ||
      event.sequence > TOTAL_EVENTS ||
      event.text !== fixtureEvent(event.sequence).text
    )
      throw new Error("Invalid fixture event");
    if (event.sequence <= next.length) {
      if (next[event.sequence - 1].text !== event.text)
        throw new Error("Conflicting replay");
      duplicates++;
    } else if (event.sequence === next.length + 1) {
      next.push(event);
    } else throw new Error("Fixture cursor gap");
  }
  return { events: next, duplicates };
}
export function virtualRange(
  count: number,
  scrollTop: number,
  height: number,
  rowHeight = 28,
  overscan = 5,
) {
  const first = Math.max(
    0,
    Math.min(count, Math.floor(scrollTop / rowHeight) - overscan),
  );
  const end = Math.max(
    first,
    Math.min(count, Math.ceil((scrollTop + height) / rowHeight) + overscan),
  );
  return { first, end };
}
