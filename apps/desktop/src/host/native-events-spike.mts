import type { BrowserWindow } from "electron";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprintDesktopBuild } from "./native-evidence.mjs";

export async function runNativeEventsSpike(
  window: BrowserWindow,
  fixture: string,
  desktop: string,
) {
  const checks: Record<string, boolean> = {};
  const build = fingerprintDesktopBuild(desktop);
  let result: unknown = null;
  let screenshot: { width: number; height: number; sha256: string } | null =
    null;
  try {
    if (!window.isVisible()) window.show();
    const contents = window.webContents;
    // Fixed app-owned DOM action, no arbitrary scripts or fixture data from caller.
    const observation = await contents.executeJavaScript(`(async () => {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline && !document.querySelector('[data-spike-action="run"]'))
        await new Promise(resolve => setTimeout(resolve, 50));
      const button = document.querySelector('[data-spike-action="run"]');
      if (!button) throw new Error('Benchmark control absent');
      button.click();
      while (Date.now() < deadline && !document.querySelector('[data-spike-report]'))
        await new Promise(resolve => setTimeout(resolve, 50));
      const text = document.querySelector('[data-spike-report]')?.textContent;
      if (!text) throw new Error('Benchmark timed out');
      return { report: JSON.parse(text), lastMounted: !!document.querySelector('[data-sequence="10000"]'),
        mounted: document.querySelectorAll('[data-sequence]').length,
        noBridge: typeof globalThis.podsFixture === 'undefined',
        noNode: typeof globalThis.require === 'undefined' && typeof globalThis.process === 'undefined' };
    })()`);
    result = observation;
    const expected = [
      "exactCount",
      "exactOrder",
      "stoppedStable",
      "replayDeduplicated",
      "gapRejected",
      "cursorReached",
      "virtualized",
      "topVisible",
      "bottomVisible",
    ];
    for (const key of expected)
      checks[key] = observation.report?.checks?.[key] === true;
    checks.rendererNoBridge =
      observation.noBridge === true && observation.noNode === true;
    checks.finalMounted =
      observation.lastMounted === true &&
      observation.mounted > 0 &&
      observation.mounted <= 32;
    const metrics = observation.report?.metrics;
    checks.measurements =
      metrics?.count === 10000 &&
      metrics?.stoppedCursor === 5000 &&
      metrics?.duplicates === 20 &&
      metrics?.samples === 102 &&
      Number.isFinite(metrics?.elapsedMs) &&
      metrics.elapsedMs > 0 &&
      Number.isFinite(metrics?.batchP95Ms) &&
      metrics.batchP95Ms > 0 &&
      Number.isFinite(metrics?.batchMaxMs) &&
      metrics.batchMaxMs >= metrics.batchP95Ms;
    checks.buildStable =
      fingerprintDesktopBuild(desktop).sha256 === build.sha256;
    const image = await contents.capturePage();
    const png = image.toPNG();
    if (!image.isEmpty() && png.length) {
      screenshot = {
        ...image.getSize(),
        sha256: createHash("sha256").update(png).digest("hex"),
      };
      writeFileSync(join(fixture, "events-spike.png"), png, { flag: "wx" });
    }
    checks.screenshot = screenshot !== null;
  } catch (error) {
    result = {
      error: error instanceof Error ? error.message : "Unknown benchmark error",
    };
    checks.unexpectedFailure = false;
  }
  const passed =
    Object.keys(checks).length === 14 && Object.values(checks).every(Boolean);
  const report = {
    passed,
    checks,
    result,
    screenshot,
    desktopBuild: build,
    electron: process.versions.electron,
    node: process.versions.node,
    limitations:
      "Synthetic fixed-height single-stream baseline. Stop/reconnect is a renderer fixture simulation, not backend delivery or IPC. Batch timing includes two animation frames; no comparative virtualizer, real variable-height messages or production performance claim.",
  };
  writeFileSync(
    join(fixture, "events-spike.json"),
    JSON.stringify(report, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(JSON.stringify(report, null, 2));
  return passed;
}
