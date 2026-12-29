import type { BrowserWindow } from "electron";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprintDesktopBuild } from "./native-evidence.mjs";

type Layout = {
  width: number;
  document: number;
  files: boolean;
  viewport: number;
  height: number;
  firstPaint: number;
  added: number;
  removed: number;
  firstHunkLines: number;
  noBridge: boolean;
};
export async function runNativeDiffSpike(
  window: BrowserWindow,
  fixture: string,
  desktop: string,
) {
  const checks: Record<string, boolean> = {};
  const details: Record<string, unknown> = {};
  const screenshots: Record<
    string,
    { width: number; height: number; sha256: string }
  > = {};
  const build = fingerprintDesktopBuild(desktop);
  const contents = window.webContents;
  let attached = false;
  const read = (): Promise<Layout> =>
    contents.executeJavaScript(`(() => {
    const panel = document.querySelector('[data-diff-workbench]');
    const doc = document.querySelector('[data-diff-document]');
    const files = document.querySelector('[data-diff-files]');
    return { width: panel?.getBoundingClientRect().width ?? 0, document: doc?.getBoundingClientRect().width ?? 0,
      files: !!files && getComputedStyle(files).display !== 'none', viewport: innerWidth, height: innerHeight,
      firstPaint: Number(panel?.dataset.firstPaint || 0), added: document.querySelectorAll('[data-kind="add"]').length,
      removed: document.querySelectorAll('[data-kind="remove"]').length,
      firstHunkLines: document.querySelectorAll('[data-hunk="0"] .diff-line').length,
      noBridge: typeof globalThis.podsFixture === 'undefined' && typeof globalThis.require === 'undefined' && typeof globalThis.process === 'undefined' };
  })()`);
  const wait = async (predicate: (layout: Layout) => boolean) => {
    const deadline = Date.now() + 1600;
    let value = await read();
    while (!predicate(value) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      value = await read();
    }
    return value;
  };
  const capture = async (name: string) => {
    const image = await contents.capturePage();
    const png = image.toPNG();
    if (image.isEmpty() || !png.length) return false;
    screenshots[name] = {
      ...image.getSize(),
      sha256: createHash("sha256").update(png).digest("hex"),
    };
    writeFileSync(join(fixture, name), png, { flag: "wx" });
    return true;
  };
  type DragResult = { hit: boolean; intervals: number[]; elapsedMs: number };
  const drag = async (destination: "left" | "right"): Promise<DragResult> => {
    const point = await contents.executeJavaScript(`(() => {
      const el = document.querySelector('[data-diff-divider]');
      if (!el) return null;
      const r = el.getBoundingClientRect(), x = r.left+r.width/2, y=r.top+r.height/2;
      return el.contains(document.elementFromPoint(x,y)) ? {x,y,viewport:innerWidth} : null;
    })()`);
    if (!point) return { hit: false, intervals: [], elapsedMs: 0 };
    const start = performance.now();
    const end = destination === "left" ? 20 : point.viewport - 20;
    const intervals: number[] = [];
    await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: point.x,
      y: point.y,
      button: "none",
    });
    await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: point.x,
      y: point.y,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    try {
      for (let step = 1; step <= 12; step++) {
        const x = point.x + ((end - point.x) * step) / 12;
        await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x,
          y: point.y,
          button: "left",
          buttons: 1,
        });
        const interval = await contents.executeJavaScript(
          "new Promise(resolve => requestAnimationFrame(a => requestAnimationFrame(b => resolve(b-a))))",
        );
        intervals.push(Number(interval));
      }
    } finally {
      await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: end,
        y: point.y,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
    }
    return { hit: true, intervals, elapsedMs: performance.now() - start };
  };
  try {
    if (!window.isVisible()) window.show();
    window.focus();
    const initial = await wait((v) => v.firstPaint > 0 && v.width > 0);
    details.initial = initial;
    checks.firstPaint =
      Number.isFinite(initial.firstPaint) && initial.firstPaint > 0;
    checks.initialLayout =
      initial.width >= 580 &&
      initial.width <= 761 &&
      initial.files &&
      initial.document >= 419;
    checks.wideViewport = initial.viewport >= 1430 && initial.height >= 850;
    checks.fixtureRows =
      initial.added === 40 &&
      initial.removed === 40 &&
      initial.firstHunkLines === 6;
    checks.noRendererBridge = initial.noBridge;
    await contents.executeJavaScript(
      "document.querySelector('[data-fold=\"0\"]')?.click()",
    );
    const unfolded = await wait((v) => v.firstHunkLines === 22);
    await contents.executeJavaScript(
      "document.querySelector('[data-fold=\"0\"]')?.click()",
    );
    const folded = await wait((v) => v.firstHunkLines === 6);
    checks.foldRestore =
      unfolded.firstHunkLines === 22 && folded.firstHunkLines === 6;
    const scroll = await contents.executeJavaScript(`(async () => {
      const doc = document.querySelector('[data-diff-document]');
      const last = document.querySelector('[data-hunk="39"]');
      const t = performance.now();
      doc.scrollTop = doc.scrollHeight;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const a = doc.getBoundingClientRect(), b = last.getBoundingClientRect();
      const bottom = doc.scrollTop > 0 && b.bottom <= a.bottom + 2 && b.bottom >= a.top;
      const elapsedMs = performance.now() - t;
      doc.scrollTop = 0;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {bottom, top: doc.scrollTop === 0, elapsedMs};
    })()`);
    details.scroll = scroll;
    checks.scrollMeasured =
      scroll.bottom === true &&
      scroll.top === true &&
      Number.isFinite(scroll.elapsedMs) &&
      scroll.elapsedMs > 0;
    checks.screenshotWide = await capture("diff-spike-wide.png");
    if (contents.debugger.isAttached())
      throw new Error("Unexpected attached debugger");
    contents.debugger.attach("1.3");
    attached = true;
    const shrink = await drag("right");
    const narrow = await wait((v) => v.width <= 341 && !v.files);
    details.narrow = narrow;
    checks.minWidth = shrink.hit && Math.abs(narrow.width - 340) <= 1;
    checks.fileColumnCollapsed =
      !narrow.files && Math.abs(narrow.document - narrow.width) <= 1;
    const grow = await drag("left");
    const wide = await wait((v) => v.width >= 759 && v.files);
    details.expanded = wide;
    checks.maxWidth = grow.hit && Math.abs(wide.width - 760) <= 1;
    checks.fileColumnRestored = wide.files && wide.document >= 420;
    const samples = [...shrink.intervals, ...grow.intervals].sort(
      (a, b) => a - b,
    );
    details.drag = {
      shrink,
      grow,
      frameP95Ms:
        samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)] ?? null,
    };
    checks.dragMeasured =
      samples.length === 24 &&
      samples.every((n) => Number.isFinite(n) && n > 0);
    window.setSize(1280, 800);
    const small = await wait((v) => v.viewport <= 1280 && v.width >= 339);
    details.small = small;
    checks.minimumViewport =
      small.viewport >= 1270 &&
      small.viewport <= 1280 &&
      small.height >= 750 &&
      small.width >= 339 &&
      small.width <= 761 &&
      small.document > 0 &&
      (!small.files || small.document >= 419) &&
      small.added === 40 &&
      small.removed === 40;
    checks.screenshot = await capture("diff-spike.png");
    checks.buildStable =
      fingerprintDesktopBuild(desktop).sha256 === build.sha256;
  } catch (error) {
    details.error =
      error instanceof Error ? error.message : "Unknown diff benchmark error";
    checks.unexpectedFailure = false;
  } finally {
    if (attached && contents.debugger.isAttached()) contents.debugger.detach();
  }
  const passed =
    Object.keys(checks).length === 16 && Object.values(checks).every(Boolean);
  const report = {
    passed,
    checks,
    details,
    screenshots,
    desktopBuild: build,
    electron: process.versions.electron,
    node: process.versions.node,
    limitations:
      "Synthetic unified diff baseline, not Git parsing, real artifact access, Pierre Diffs evaluation or production workbench. Two-frame sample intervals are diagnostic, not continuous drag FPS. No independent visual or accessibility review.",
  };
  writeFileSync(
    join(fixture, "diff-spike.json"),
    JSON.stringify(report, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(JSON.stringify(report, null, 2));
  return passed;
}
