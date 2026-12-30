import type { BrowserWindow } from "electron";
import { createHash } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprintDesktopBuild } from "./native-evidence.mjs";
import { checkNativeInteractions } from "./native-interactions.mjs";

// App-owned, opt-in fixture check; no renderer-provided script or path.
export async function runNativeSmoke(
  window: BrowserWindow,
  fixture: string,
  desktop: string,
): Promise<boolean> {
  const checks: Record<string, boolean> = {};
  let details: unknown = null;
  let build: ReturnType<typeof fingerprintDesktopBuild> | null = null;
  let screenshot: { width: number; height: number; sha256: string } | null =
    null;
  try {
    build = fingerprintDesktopBuild(desktop);
    if (!window.isVisible()) window.show();
    checks.windowVisible = window.isVisible();
    const contents = window.webContents;
    // Fixed read-only observation of this app's own renderer and allowlisted fixture bridge.
    console.log("[native-smoke] checking catalogue and fixture");
    const result = await contents.executeJavaScript(`(async () => {
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline && !document.querySelector('.connection')?.textContent?.includes('Fixture connected')) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const bridge = globalThis.podsFixture;
      let summary = null;
      if (bridge && typeof bridge.summary === 'function') summary = await bridge.summary();
      const fontLoads = await Promise.all([
        document.fonts.load('400 13.5px "Host Grotesk"', 'Pods'),
        document.fonts.load('400 12px "Geist Mono"', 'UI-0')
      ]);
      await document.fonts.ready;
      const fontFamilies = [getComputedStyle(document.body).fontFamily, getComputedStyle(document.querySelector('.titlebar .mono')).fontFamily];
      const bundledFonts = fontLoads.map(faces => faces.map(face => ({family: face.family, status: face.status})));
      const sizes = [20, 24, 28].map(size => {
        const button = [...document.querySelectorAll('#buttons button')].find(el => el.textContent.trim() === size + ' px');
        if (!button) return null;
        const css = getComputedStyle(button);
        return { size, height: button.getBoundingClientRect().height,
          width: button.getBoundingClientRect().width, outline: css.outlineStyle,
          focused: button.matches(':focus-visible') };
      });
      const fixtureButton = document.querySelector('.page-heading button');
      const fixtureContent = fixtureButton?.querySelector('.button-content');
      return {
        buttonSizes: sizes,
        fontFamilies,
        bundledFonts,
        fixtureButtonFits: !!fixtureButton && !!fixtureContent &&
          fixtureContent.getBoundingClientRect().width + 16 <= fixtureButton.getBoundingClientRect().width,
        title: document.querySelector('h1')?.textContent ?? null,
        fixture: document.querySelector('.connection')?.textContent ?? null,
        summary,
        bridgeKeys: bridge ? Object.keys(bridge) : [],
        requireType: typeof globalThis.require,
        processType: typeof globalThis.process,
        background: getComputedStyle(document.body).backgroundColor,
        sectionCount: document.querySelectorAll('.catalogue-grid > section').length,
        iconCount: document.querySelectorAll('.icon-grid > div').length,
      };
    })()`);
    details = result;
    checks.catalogueRendered =
      result.title === "Component catalogue" &&
      result.sectionCount === 7 &&
      result.iconCount === 63;
    checks.noRendererNode =
      result.requireType === "undefined" && result.processType === "undefined";
    checks.fixedBridgeOnly =
      Array.isArray(result.bridgeKeys) &&
      result.bridgeKeys.length === 1 &&
      result.bridgeKeys[0] === "summary";
    checks.fixtureRead =
      result.summary?.ok === true &&
      result.summary.projectCount === 0 &&
      typeof result.fixture === "string" &&
      result.fixture.includes("Fixture connected");
    checks.graphite = result.background === "rgb(17, 17, 17)";
    checks.bundledFonts = ["Host Grotesk", "Geist Mono"].every(
      (family, index) =>
        typeof result.fontFamilies?.[index] === "string" &&
        result.fontFamilies[index].includes(family) &&
        Array.isArray(result.bundledFonts?.[index]) &&
        result.bundledFonts[index].some(
          (face: { family: string; status: string }) =>
            face.family.replaceAll('"', "").replaceAll("'", "") === family &&
            face.status === "loaded",
        ),
    );
    checks.buttonSizing =
      Array.isArray(result.buttonSizes) &&
      result.buttonSizes.length === 3 &&
      result.buttonSizes.every(
        (
          button: null | {
            size: number;
            height: number;
            width: number;
            outline: string;
            focused: boolean;
          },
        ) =>
          button !== null &&
          button.height === button.size &&
          button.width < button.size * 4 &&
          (button.focused || button.outline === "none"),
      ) &&
      result.fixtureButtonFits === true;
    console.log("[native-smoke] capturing renderer");
    const image = await contents.capturePage();
    const png = image.toPNG();
    if (!image.isEmpty() && png.length > 0) {
      screenshot = {
        ...image.getSize(),
        sha256: createHash("sha256").update(png).digest("hex"),
      };
      writeFileSync(join(fixture, "native-smoke.png"), png, { flag: "wx" });
    }
    checks.screenshotCaptured = screenshot !== null;
    console.log("[native-smoke] checking keyboard and pointer interactions");
    const interactions = await checkNativeInteractions(window);
    Object.assign(checks, interactions.checks);
    details = { ...result, interactionSnapshots: interactions.snapshots };
    checks.desktopBuildStable =
      fingerprintDesktopBuild(desktop).sha256 === build.sha256;
  } catch (error) {
    details = {
      error: error instanceof Error ? error.message : "Native smoke failed",
    };
    checks.unexpectedFailure = false;
  }
  const passed =
    Object.values(checks).length === 31 && Object.values(checks).every(Boolean);
  const report = {
    passed,
    status: passed ? "implementation_smoke_pass" : "failed",
    checks,
    details,
    screenshot,
    desktopBuild: build,
    electron: process.versions.electron,
    node: process.versions.node,
    lockSha256: createHash("sha256")
      .update(readFileSync(join(desktop, "pnpm-lock.yaml")))
      .digest("hex"),
    limitations:
      "Automated app-owned smoke only, not a complete security audit, independent QA, screenshot comparison, full pointer coverage, full keyboard traversal or VoiceOver verification. Selected keyboard and pointer actions are checked in the disposable catalogue.",
  };
  writeFileSync(
    join(fixture, "native-smoke.json"),
    JSON.stringify(report, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(JSON.stringify(report, null, 2));
  return passed;
}
