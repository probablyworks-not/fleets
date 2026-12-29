import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Button } from "../components/primitives";
import {
  appendBatch,
  fixtureBatch,
  TOTAL_EVENTS,
  virtualRange,
  type FixtureEvent,
} from "./event-model";
import "../styles.css";
import "./spikes.css";

const ROW_HEIGHT = 28;
const VIEW_HEIGHT = 560;
const frame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(resolve));
const heapUsed = () => {
  const value = (
    performance as Performance & { memory?: { usedJSHeapSize?: number } }
  ).memory?.usedJSHeapSize;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[
    Math.max(0, Math.ceil(values.length * p) - 1)
  ] ?? 0;

function EventsSpike() {
  const [events, setEvents] = useState<FixtureEvent[]>([]);
  const [scrollTop, setScrollTop] = useState(0);
  const [stage, setStage] = useState("Ready");
  const [report, setReport] = useState<object | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const running = useRef(false);
  const { first, end } = virtualRange(events.length, scrollTop, VIEW_HEIGHT);
  async function run() {
    if (running.current || !list.current) return;
    running.current = true;
    setReport(null);
    let current: FixtureEvent[] = [];
    let duplicates = 0,
      maxMounted = 0;
    let stoppedCursor = 0,
      stoppedStable = false,
      gapRejected = false;
    let topVisible = false,
      bottomVisible = false;
    const timings: number[] = [];
    const frameIntervals: number[] = [];
    const heapBefore = heapUsed();
    const start = performance.now();
    const viewport = list.current;
    async function render(next: FixtureEvent[], follow = true) {
      const t = performance.now();
      const target = follow
        ? Math.max(0, next.length * ROW_HEIGHT - VIEW_HEIGHT)
        : 0;
      flushSync(() => {
        setEvents(next);
        setScrollTop(target);
      });
      viewport.scrollTop = target;
      const firstFrame = await frame();
      const secondFrame = await frame();
      frameIntervals.push(secondFrame - firstFrame);
      maxMounted = Math.max(
        maxMounted,
        viewport.querySelectorAll("[data-sequence]").length,
      );
      timings.push(performance.now() - t);
    }
    try {
      setStage("Streaming fixture events");
      // Deliberate gap probe before starting; bad batch must leave prior cursor unchanged.
      try {
        appendBatch(current, fixtureBatch(1, 1));
      } catch {
        gapRejected = current.length === 0;
      }
      while (current.length < TOTAL_EVENTS) {
        const result = appendBatch(current, fixtureBatch(current.length));
        current = result.events;
        await render(current);
        if (current.length === 5000) {
          stoppedCursor = current.length;
          setStage("Stopped at cursor 5000");
          await pause(100);
          stoppedStable =
            current.length === stoppedCursor &&
            viewport.querySelector('[data-sequence="5000"]') !== null;
          setStage("Reconnecting from saved cursor");
          const replay = appendBatch(
            current,
            fixtureBatch(stoppedCursor - 20, 20),
          );
          current = replay.events;
          duplicates += replay.duplicates;
        }
      }
      await render(current, false);
      topVisible =
        viewport.scrollTop === 0 &&
        viewport.querySelector('[data-sequence="1"]') !== null;
      await render(current);
      bottomVisible =
        viewport.scrollTop > 0 &&
        viewport.querySelector('[data-sequence="10000"]') !== null;
      const exactOrder = current.every(
        (event, index) => event.sequence === index + 1,
      );
      const checks = {
        exactCount: current.length === TOTAL_EVENTS,
        exactOrder,
        stoppedStable,
        replayDeduplicated: duplicates === 20,
        gapRejected,
        cursorReached: current.at(-1)?.sequence === TOTAL_EVENTS,
        virtualized: maxMounted <= 32 && maxMounted > 0,
        topVisible,
        bottomVisible,
      };
      setReport({
        status: Object.values(checks).every(Boolean) ? "complete" : "failed",
        checks,
        metrics: {
          count: current.length,
          stoppedCursor,
          duplicates,
          maxMounted,
          elapsedMs: performance.now() - start,
          batchP95Ms: percentile(timings, 0.95),
          batchMaxMs: Math.max(...timings),
          samples: timings.length,
          frameP95Ms: percentile(frameIntervals, 0.95),
          framesOver50ms: frameIntervals.filter((ms) => ms > 50).length,
          heapBeforeBytes: heapBefore,
          heapAfterBytes: heapUsed(),
        },
      });
      setStage("Fixture benchmark finished");
    } catch (error) {
      setStage("Fixture benchmark failed");
      setReport({
        status: "failed",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      running.current = false;
    }
  }
  return (
    <main className="spike-page">
      <header className="spike-heading">
        <div>
          <h1>Event stream spike</h1>
          <p className="muted">
            Synthetic single-stream fixture · 10,000 ordered events
          </p>
        </div>
        <Button
          onClick={() => void run()}
          disabled={stage !== "Ready" && report === null}
          data-spike-action="run"
        >
          Run benchmark
        </Button>
      </header>
      <p role="status" className="spike-status">
        {stage} · {events.length.toLocaleString()} / 10,000
      </p>
      <div
        ref={list}
        className="spike-thread"
        aria-label="Virtualized fixture events"
        role="region"
        tabIndex={0}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div
          style={{ height: events.length * ROW_HEIGHT, position: "relative" }}
        >
          <div
            style={{
              position: "absolute",
              top: first * ROW_HEIGHT,
              left: 0,
              right: 0,
            }}
          >
            {events.slice(first, end).map((event) => (
              <div
                className="spike-event"
                key={event.sequence}
                data-sequence={event.sequence}
              >
                <span className="mono muted">
                  {String(event.sequence).padStart(5, "0")}
                </span>
                {event.text}
              </div>
            ))}
          </div>
        </div>
      </div>
      {report && (
        <pre className="spike-report" data-spike-report>
          {JSON.stringify(report, null, 2)}
        </pre>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<EventsSpike />);
