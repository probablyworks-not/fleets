import type { RunEvent } from "../host/execution.mts";
export function mergeRunEvents(
  previous: RunEvent[],
  incoming: RunEvent[],
): RunEvent[] {
  const map = new Map(previous.map((e) => [e.sequence, e]));
  for (const event of incoming) {
    const old = map.get(event.sequence);
    if (old && JSON.stringify(old) !== JSON.stringify(event))
      throw Error("Event sequence changed. Reload authoritative history.");
    map.set(event.sequence, event);
  }
  return [...map.values()].sort((a, b) => a.sequence - b.sequence).slice(-1000);
}
