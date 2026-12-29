import type { BrowserWindow } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { fingerprintDesktopBuild } from "./native-evidence.mjs";

// App-owned deterministic journey. The test launcher alone supplies the picker
// result; actual macOS picker and Finder drag still require human QA.
export async function runNativeProjects(
  window: BrowserWindow,
  fixture: string,
  desktop: string,
  stage: "first" | "reopen",
  node: string,
) {
  const contents = window.webContents;
  const initial = fingerprintDesktopBuild(desktop);
  const script = async <T,>(source: string): Promise<T> =>
    contents.executeJavaScript(source, true);
  async function wait(source: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await script<boolean>(source)) return true;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    return false;
  }
  const button = (name: string, scope = "body") =>
    `(() => { const button = [...document.querySelectorAll(${JSON.stringify(scope + " button")})].find(b => b.textContent.trim() === ${JSON.stringify(name)} && !b.disabled && b.getClientRects().length); if (!button) return false; button.click(); return true; })()`;
  const checks: Record<string, boolean> = {};
  let projectId: string | null = null;
  let sessionId: string | null = null;
  let screenshot: { width: number; height: number; sha256: string } | null =
    null;
  let failure: string | undefined;
  const ui2Screenshots: Record<
    string,
    { width: number; height: number; sha256: string }
  > = {};
  async function captureUI2(name: string) {
    const image = await contents.capturePage();
    const bytes = image.toPNG();
    const size = image.getSize();
    writeFileSync(join(fixture, name), bytes);
    ui2Screenshots[name] = {
      ...size,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    return bytes.length > 0 && size.width > 0;
  }
  try {
    checks.bridge = await wait(
      `typeof window.podsProjects?.list === 'function' && typeof window.require === 'undefined' && typeof window.process === 'undefined' && typeof window.podsFixture === 'undefined'`,
    );
    for (let i = 0; i < 100 && !window.isVisible(); i++)
      await new Promise((resolve) => setTimeout(resolve, 80));
    checks.windowVisible = window.isVisible();
    if (stage === "first") {
      checks.emptyHome = await wait(
        `document.body.innerText.includes('Point Pods at a checkout')`,
      );
      checks.openDialog =
        (await script<boolean>(button("Choose a folder"))) &&
        (await wait(`document.querySelector('[role=dialog]') !== null`));
      checks.chooseFixture =
        (await script<boolean>(button("Choose a folder", "[role=dialog]"))) &&
        (await wait(
          `document.querySelector('[role=dialog]')?.innerText.includes('Captions') === true`,
        ));
      // Focus a different dialog control so a plain Enter cannot accidentally
      // pass this as a default Create button click. Use native Chromium key input.
      checks.confirmKeyboardFocus = await script<boolean>(
        `(() => {const b = [...document.querySelectorAll('[role=dialog] button')].find(el => el.textContent.trim() === 'Choose another folder'); if (!b) return false; b.focus(); return document.activeElement === b;})()`,
      );
      if (checks.confirmKeyboardFocus) {
        contents.debugger.attach("1.3");
        try {
          const key = {
            key: "Enter",
            code: "Enter",
            windowsVirtualKeyCode: 13,
            modifiers: 4,
          };
          await contents.debugger.sendCommand("Input.dispatchKeyEvent", {
            ...key,
            type: "rawKeyDown",
          });
          await contents.debugger.sendCommand("Input.dispatchKeyEvent", {
            ...key,
            type: "keyUp",
          });
        } finally {
          contents.debugger.detach();
        }
      }
      checks.register =
        checks.confirmKeyboardFocus &&
        (await wait(
          `document.querySelector('.project-cards')?.innerText.includes('Captions') === true`,
        ));
      const result = await script<{
        ok: boolean;
        result?: { id: string; name: string }[];
      }>(`window.podsProjects.list()`);
      const project =
        result.ok && result.result?.find((row) => row.name === "Captions");
      projectId = project ? project.id : null;
      checks.realProjectIdentity = !!projectId && result.result?.length === 1;
      checks.invalidToken = await script<boolean>(
        `window.podsProjects.register('not-a-token').then(r => !r.ok && r.error.code === 'invalid_input')`,
      );
      if (projectId) {
        const { stdout, stderr } = await promisify(execFile)(
          node,
          [
            "--disable-warning=ExperimentalWarning",
            join(desktop, "../cli/src/main.ts"),
            fixture,
            "sesh.register",
            JSON.stringify({
              projectId,
              title: "Restart fixture Session",
              idempotencyKey: "ui1-restart-fixture",
            }),
          ],
          {
            cwd: join(desktop, "../.."),
            env: { TZ: "UTC" },
            encoding: "utf8",
            timeout: 10000,
            maxBuffer: 1024 * 1024,
          },
        );
        checks.seedSession = !stderr && JSON.parse(stdout).ok === true;
        const sessions = await script<{
          ok: boolean;
          result?: { id: string; title: string }[];
        }>(`window.podsProjects.sessions(${JSON.stringify(projectId)})`);
        sessionId = sessions.ok
          ? (sessions.result?.find(
              (row) => row.title === "Restart fixture Session",
            )?.id ?? null)
          : null;
        checks.realSessionIdentity = !!sessionId;
      }
    } else {
      const first = JSON.parse(
        readFileSync(join(fixture, "projects-first.json"), "utf8"),
      );
      checks.sameBuild = first.desktopBuild?.sha256 === initial.sha256;
      checks.projectRestored = await wait(
        `document.querySelector('.project-cards')?.innerText.includes('Captions') === true`,
      );
      const result = await script<{
        ok: boolean;
        result?: { id: string; name: string }[];
      }>(`window.podsProjects.list()`);
      const project =
        result.ok && result.result?.find((row) => row.name === "Captions");
      projectId = project ? project.id : null;
      checks.sameProjectIdentity = !!projectId && projectId === first.projectId;
      checks.openProject =
        (await script<boolean>(
          `(() => { const b = document.querySelector('.project-cards button'); if (!b) return false; b.click(); return true; })()`,
        )) &&
        (await wait(
          `document.querySelector('.session-rows')?.innerText.includes('Restart fixture Session') === true`,
        ));
      if (projectId) {
        const sessions = await script<{
          ok: boolean;
          result?: { id: string; title: string }[];
        }>(`window.podsProjects.sessions(${JSON.stringify(projectId)})`);
        sessionId = sessions.ok
          ? (sessions.result?.find(
              (row) => row.title === "Restart fixture Session",
            )?.id ?? null)
          : null;
        checks.sameSessionIdentity =
          !!sessionId && sessionId === first.sessionId;
      }
      checks.sidebarCollapse =
        (await script<boolean>(
          `(() => { const b = document.querySelector('[data-sidebar-action=toggle]'); if (!b) return false; b.click(); return true; })()`,
        )) &&
        (await wait(
          `document.querySelector('.projects-shell')?.getAttribute('data-sidebar-state') === 'collapsed'`,
        ));
      checks.sidebarRestore =
        (await script<boolean>(
          `(() => { const b = document.querySelector('[data-sidebar-action=toggle]'); if (!b) return false; b.click(); return true; })()`,
        )) &&
        (await wait(
          `document.querySelector('.projects-shell')?.getAttribute('data-sidebar-state') === 'expanded'`,
        ));
      // UI-2 real Conductor journey after the frozen UI-1 checks, only in
      // the disposable app fixture. No provider or scheduler dispatch.
      checks.conductorOpened =
        (await script<boolean>(button("Conductor"))) &&
        (await wait(`document.querySelector('.conductor-workspace') !== null`));
      checks.conductorGuards = await script<boolean>(`(() => {
        const root=document.querySelector('.conductor-workspace');
        const send=root?.querySelector('button[aria-label="Send goal"]');
        const confirmations=[...root?.querySelectorAll('.routing-card button') ?? []];
        return Boolean(send?.disabled && confirmations.length===0 && root.innerText.includes("Fixture routing only") && typeof window.podsProjects.propose==="function" && typeof window.podsProjects.getProposal==="function" && typeof window.podsProjects.decideProposal==="function" && !window.podsProjects.confirm);
      })()`);
      const draft = "Implement orchard telemetry";
      const focused = await script<boolean>(`(() => {
        const field=document.querySelector('.conductor-dock textarea'); if(!field) return false;
        field.focus(); return document.activeElement===field;
      })()`);
      if (focused) {
        contents.debugger.attach("1.3");
        try {
          await contents.debugger.sendCommand("Input.insertText", {
            text: draft,
          });
        } finally {
          contents.debugger.detach();
        }
      }
      checks.conductorDraft =
        focused &&
        (await wait(
          `document.querySelector('.conductor-dock textarea')?.value === ${JSON.stringify(draft)}`,
        ));
      checks.proposalCreated =
        (await script<boolean>(
          `(() => {const b=document.querySelector('button[aria-label="Send goal"]');if(!b||b.disabled)return false;b.click();return true;})()`,
        )) &&
        (await wait(
          `document.querySelector('.routing-card')?.innerText.includes("New Session") === true && document.querySelector('.routing-card')?.innerText.includes("Proposal digest") === true`,
        ));
      const beforeConfirmation = projectId
        ? await script<{ ok: boolean; result?: { id: string }[] }>(
            `window.podsProjects.sessions(${JSON.stringify(projectId)})`,
          )
        : undefined;
      checks.noPrematureSession =
        beforeConfirmation?.ok === true &&
        beforeConfirmation.result?.length === 1 &&
        beforeConfirmation.result[0]?.id === sessionId;
      checks.proposalRefresh =
        (await script<boolean>(button("Refresh proposal"))) &&
        (await wait(
          `[...document.querySelectorAll('.routing-card button')].some(b=>b.textContent.trim()==="Create Session" && !b.disabled)`,
        ));
      checks.conductorScreenshot = await captureUI2("ui2-conductor.png");
      const closed = await script<boolean>(
        `(() => {const b=document.querySelector('button[aria-label="Close Conductor"]'); if(!b)return false; b.click(); return true;})()`,
      );
      const reopened =
        closed &&
        (await wait(`document.querySelector('.session-rows')!==null`)) &&
        (await script<boolean>(button("Conductor")));
      checks.draftRetained =
        reopened &&
        (await wait(
          `document.querySelector('.conductor-dock textarea')?.value === ${JSON.stringify(draft)}`,
        ));
      checks.proposalRetained = await wait(
        `document.querySelector('.routing-card')?.innerText.includes("Proposal digest") === true`,
      );
      checks.confirmed =
        (await script<boolean>(button("Create Session"))) &&
        (await wait(
          `document.querySelector('.routing-card')?.innerText.includes("No agent dispatched.") === true`,
        ));
      const afterConfirmation = projectId
        ? await script<{
            ok: boolean;
            result?: { id: string; title: string }[];
          }>(`window.podsProjects.sessions(${JSON.stringify(projectId)})`)
        : undefined;
      const createdSession = afterConfirmation?.result?.find(
        (row) => row.title === draft,
      );
      checks.persistedNewSession =
        afterConfirmation?.ok === true &&
        afterConfirmation.result?.length === 2 &&
        !!createdSession &&
        createdSession.id !== sessionId;
      checks.sessionOpened =
        (await script<boolean>(button("Open Session"))) &&
        (await wait(
          `document.querySelector('.session-workspace-head h2')?.textContent === ${JSON.stringify(draft)}`,
        ));
      checks.persistedGoalVisible = await wait(
        `document.querySelector('.goal-record')?.innerText.includes(${JSON.stringify(draft)}) === true`,
      );
      checks.sessionGuards = await script<boolean>(`(() => {
        const root=document.querySelector('.session-workspace');
        const decisions=[...root?.querySelectorAll('.approval-card button')??[]];
        return Boolean(root?.querySelector('textarea')?.value==="" && decisions.length===2 && decisions.every(b=>b.disabled) && root.querySelector('button[aria-label="Send message"]')?.disabled && root.innerText.includes("Not reported"));
      })()`);
      const checksTab = await script<boolean>(
        `(() => {const b=[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==="Checks");if(!b)return false;b.click();return true;})()`,
      );
      checks.checksUnavailable =
        checksTab &&
        (await wait(
          `document.querySelector('.session-content')?.innerText.includes("Required checks unavailable") === true`,
        ));
      const conversationTab = await script<boolean>(
        `(() => {const b=[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==="Conversation");if(!b)return false;b.click();return true;})()`,
      );
      checks.documentsUnavailable =
        conversationTab &&
        (await script<boolean>(button("Workbench"))) &&
        (await wait(
          `document.querySelector('.goal-document-pane')?.innerText.includes("Documents unavailable") === true`,
        ));
      checks.sessionScreenshot = await captureUI2("ui2-session.png");
      const after = projectId
        ? await script<{ ok: boolean; result?: { id: string }[] }>(
            `window.podsProjects.sessions(${JSON.stringify(projectId)})`,
          )
        : undefined;
      checks.noAdditionalSessionCreated =
        after?.ok === true &&
        after.result?.length === 2 &&
        after.result.some((row) => row.id === sessionId) &&
        after.result.some((row) => row.id === createdSession?.id);
      checks.backToSessions =
        (await script<boolean>(button("Sessions"))) &&
        (await wait(
          `document.querySelector('.session-rows')?.innerText.includes('Restart fixture Session') === true`,
        ));
    }
    const image = await contents.capturePage();
    const bytes = image.toPNG();
    const size = image.getSize();
    writeFileSync(join(fixture, `projects-${stage}.png`), bytes);
    screenshot = {
      ...size,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    checks.screenshot = bytes.length > 0 && size.width > 0;
  } catch (error) {
    failure = error instanceof Error ? error.message : "Unknown test error";
  }
  checks.buildStable =
    fingerprintDesktopBuild(desktop).sha256 === initial.sha256;
  const passed =
    !failure &&
    Object.keys(checks).length === (stage === "first" ? 13 : 30) &&
    Object.values(checks).every(Boolean);
  const report = {
    passed,
    stage,
    checks,
    projectId,
    sessionId,
    screenshot,
    ...(stage === "reopen" ? { ui2Screenshots } : {}),
    desktopBuild: initial,
    failure,
    limitations:
      "App-owned deterministic UI smoke with test-only fixed picker result and scripted DOM clicks and Chromium command-return. UI-2 exercises real scoped Conductor proposal/read/confirm and actual Session identity in the disposable fixture. Plan/acceptance/artifact integration and live execution are not exercised. Actual macOS folder dialog, Finder drop, manual pointer/keyboard/VoiceOver, visual fidelity and independent QA are not established.",
  };
  writeFileSync(
    join(fixture, `projects-${stage}.json`),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  return passed;
}
