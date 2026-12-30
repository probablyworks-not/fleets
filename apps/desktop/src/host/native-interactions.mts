import type { BrowserWindow } from "electron";

type SmokeKey =
  | "Enter"
  | "Escape"
  | "Space"
  | "ArrowRight"
  | "ArrowDown"
  | "Tab"
  | "Backspace";
const KEYS: Record<
  SmokeKey,
  { key: string; code: string; windowsVirtualKeyCode: number; text?: string }
> = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
  ArrowRight: {
    key: "ArrowRight",
    code: "ArrowRight",
    windowsVirtualKeyCode: 39,
  },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
};
export function smokeKeyEvents(name: SmokeKey) {
  const { text, ...key } = KEYS[name];
  return [
    {
      ...key,
      type: text === undefined ? "rawKeyDown" : "keyDown",
      ...(text === undefined ? {} : { text, unmodifiedText: text }),
    },
    { ...key, type: "keyUp" },
  ];
}

// App-owned disposable catalogue only. Explicit DOM key/code values, local debugger transport,
// no remote debug port or arbitrary commands, and detach on every completion path.
export async function checkNativeInteractions(window: BrowserWindow) {
  const contents = window.webContents;
  const checks: Record<string, boolean> = {};
  const snapshots: Record<string, unknown> = {};
  window.focus();
  contents.focus();
  const waitFor = async (expression: string) => {
    const deadline = Date.now() + 1800;
    do {
      if (await contents.executeJavaScript(`Boolean(${expression})`))
        return true;
      await new Promise((resolve) => setTimeout(resolve, 60));
    } while (Date.now() < deadline);
    return false;
  };
  const focus = (expression: string) =>
    contents.executeJavaScript(
      `(() => {const target = ${expression}; if (!target) return false; target.focus(); return document.activeElement === target;})()`,
    );
  const snapshot = async (stage: string, focused: boolean) => {
    snapshots[stage] = {
      focused,
      state: await contents.executeJavaScript(
        `({activeTag: document.activeElement?.tagName, activeRole: document.activeElement?.getAttribute('role'), activeLabel: document.activeElement?.getAttribute('aria-label'), activeText: document.activeElement?.textContent?.slice(0,80), activeSelected: document.activeElement?.getAttribute('aria-selected'), dialogPresent: !!document.querySelector('[role="dialog"]'), panelTabs: [...document.querySelectorAll('.panel-tab-list [role="tab"]')].map(el => ({text: el.textContent, selected: el.getAttribute('aria-selected')}))})`,
      ),
    };
  };
  const press = async (key: SmokeKey) => {
    for (const event of smokeKeyEvents(key))
      await contents.debugger.sendCommand("Input.dispatchKeyEvent", event);
  };
  if (contents.debugger.isAttached())
    throw new Error("Native smoke requires an unattached debugger");
  contents.debugger.attach("1.3");
  try {
    const dialog = `[...document.querySelectorAll('#overlays button')].find(el => el.textContent.trim() === 'Open dialog')`;
    const focusDialog = await focus(dialog);
    if (focusDialog) await press("Enter");
    checks.dialogOpened =
      focusDialog &&
      (await waitFor(
        `document.querySelector('[role="dialog"]')?.contains(document.activeElement)`,
      ));
    await snapshot("dialogOpened", focusDialog);
    checks.dialogFocusContained = checks.dialogOpened;
    if (checks.dialogOpened) {
      for (let i = 0; i < 5; i++) {
        await press("Tab");
        if (
          !(await waitFor(
            `document.querySelector('[role="dialog"]')?.contains(document.activeElement)`,
          ))
        ) {
          checks.dialogFocusContained = false;
          break;
        }
      }
    }
    await snapshot("dialogFocusContained", focusDialog);
    // Escape even if focus was misplaced but dialog opened, so failures do not cascade.
    if (
      await contents.executeJavaScript(
        `!!document.querySelector('[role="dialog"]')`,
      )
    )
      await press("Escape");
    checks.dialogFocusReturned =
      checks.dialogOpened &&
      (await waitFor(
        `!document.querySelector('[role="dialog"]') && document.activeElement === (${dialog})`,
      ));
    await snapshot("dialogFocusReturned", focusDialog);
    const checkbox = `document.querySelector('.checkbox-list [role="checkbox"][aria-label="Checks"]')`;
    const focusCheckbox = await focus(checkbox);
    if (focusCheckbox) await press("Space");
    checks.checkboxToggled =
      focusCheckbox &&
      (await waitFor(`(${checkbox})?.getAttribute('aria-checked') === 'true'`));
    await snapshot("checkboxToggled", focusCheckbox);
    const first = `document.querySelector('.panel-tab-list [role="tab"]')`;
    const focusTab = await focus(first);
    if (focusTab) await press("ArrowRight");
    checks.panelTabArrow =
      focusTab &&
      (await waitFor(
        `document.activeElement?.textContent === 'TASKS.md' && document.activeElement?.getAttribute('aria-selected') === 'true'`,
      ));
    await snapshot("panelTabArrow", focusTab);
    // Exercise closing independently from arrow navigation to isolate individual failures.
    const second = `[...document.querySelectorAll('.panel-tab-list [role="tab"]')].find(el => el.textContent === 'TASKS.md')`;
    const focusClose = await focus(second);
    if (focusClose) await press("Backspace");
    checks.panelTabClose =
      focusClose &&
      (await waitFor(
        `document.querySelectorAll('.panel-tab-list [role="tab"]').length === 1 && document.activeElement?.textContent === 'CONTRACT.md' && document.activeElement?.getAttribute('aria-selected') === 'true'`,
      ));
    await snapshot("panelTabClose", focusClose);
    const menu = `document.querySelector('[data-slot="dropdown-menu-trigger"]')`;
    const focusMenu = await focus(menu);
    if (focusMenu) await press("Enter");
    checks.menuOpened =
      focusMenu &&
      (await waitFor(
        `(${menu})?.getAttribute('aria-expanded') === 'true' && !!document.querySelector('[role="menu"]')`,
      ));
    await snapshot("menuOpened", focusMenu);
    if (
      await contents.executeJavaScript(
        `!!document.querySelector('[role="menu"]')`,
      )
    )
      await press("Escape");
    checks.menuFocusReturned =
      checks.menuOpened &&
      (await waitFor(
        `(${menu})?.getAttribute('aria-expanded') === 'false' && document.activeElement === (${menu})`,
      ));
    await snapshot("menuFocusReturned", focusMenu);
    const select = `document.querySelector('[data-slot="select-trigger"]')`;
    const focusSelect = await focus(select);
    if (focusSelect) await press("Enter");
    checks.selectOpened =
      focusSelect &&
      (await waitFor(
        `(${select})?.getAttribute('aria-expanded') === 'true' && !!document.querySelector('[role="listbox"]')`,
      ));
    await snapshot("selectOpened", focusSelect);
    const outlineFocused =
      checks.selectOpened &&
      (await waitFor(
        `document.activeElement?.getAttribute('role') === 'option' && document.activeElement?.textContent?.trim() === 'Outline'`,
      ));
    if (outlineFocused) await press("ArrowDown");
    const ghostFocused =
      outlineFocused &&
      (await waitFor(
        `document.activeElement?.getAttribute('role') === 'option' && document.activeElement?.textContent?.trim() === 'Ghost'`,
      ));
    if (ghostFocused) await press("Enter");
    snapshots.selectHandoff = { outlineFocused, ghostFocused };
    checks.selectKeyboardChoice =
      ghostFocused &&
      (await waitFor(
        `(${select})?.getAttribute('aria-expanded') === 'false' && (${select})?.textContent?.includes('Ghost')`,
      ));
    await snapshot("selectKeyboardChoice", focusSelect);
    if (
      await contents.executeJavaScript(
        `!!document.querySelector('[role="listbox"]')`,
      )
    )
      await press("Escape");
    const handle = `document.querySelector('[data-slot="resizable-handle"]')`;
    const toggle = `document.querySelector('button[data-resize-toggle="catalogue-split"]')`;
    const width = `document.getElementById('catalogue-split-secondary')?.getBoundingClientRect().width ?? 0`;
    const stored = `JSON.parse(sessionStorage.getItem('pods:split:catalogue-split') ?? 'null')`;
    const focusHandle = await focus(handle);
    const originalWidth = Number(await contents.executeJavaScript(width));
    if (focusHandle) await press("ArrowRight");
    checks.resizeKeyboard =
      focusHandle &&
      originalWidth > 0 &&
      (await waitFor(`(${width}) < ${originalWidth} - 1 && (${width}) > 0`));
    const resizedWidth = Number(await contents.executeJavaScript(width));
    checks.resizePersisted =
      checks.resizeKeyboard &&
      (await waitFor(
        `(${stored})?.right >= 25 && (${stored})?.right < 40 && (${stored})?.right === (${stored})?.expanded`,
      ));
    const focusToggle = await focus(toggle);
    if (focusToggle) await press("Enter");
    checks.resizeCollapsed =
      focusToggle &&
      (await waitFor(
        `(${width}) < 1 && (${toggle})?.getAttribute('aria-expanded') === 'false' && (${stored})?.right === 0`,
      ));
    const collapsedWidth = await contents.executeJavaScript(width);
    const collapsedSaved = await contents.executeJavaScript(stored);
    if (checks.resizeCollapsed) await press("Enter");
    checks.resizeRestored =
      checks.resizeCollapsed &&
      (await waitFor(
        `Math.abs((${width}) - ${resizedWidth}) < 2 && (${toggle})?.getAttribute('aria-expanded') === 'true' && (${stored})?.right > 0`,
      ));
    snapshots.resize = {
      focusHandle,
      focusToggle,
      originalWidth,
      resizedWidth,
      collapsedWidth,
      collapsedSaved,
      restoredWidth: await contents.executeJavaScript(width),
      saved: await contents.executeJavaScript(stored),
    };
    const sidebar = `document.querySelector('[data-slot="sidebar"]')`;
    const sidebarToggle = `document.querySelector('button[data-sidebar-action="toggle"]')`;
    const peekTrigger = `document.querySelector('button[data-sidebar-action="peek"]')`;
    const peek = `document.querySelector('[data-slot="sidebar-peek"]')`;
    const sidebarWidth = `(${sidebar})?.getBoundingClientRect().width ?? 0`;
    const beforeSidebar = await contents.executeJavaScript(sidebarWidth);
    const focusedSidebar = await focus(sidebarToggle);
    if (focusedSidebar) await press("Enter");
    checks.sidebarCollapsed =
      focusedSidebar &&
      beforeSidebar === 216 &&
      (await waitFor(
        `(${sidebarWidth}) === 44 && (${sidebar})?.getAttribute('data-state') === 'collapsed' && (${sidebarToggle})?.getAttribute('aria-expanded') === 'false'`,
      ));
    const focusedPeek = await focus(peekTrigger);
    if (focusedPeek) await press("Enter");
    checks.sidebarPeek =
      focusedPeek &&
      (await waitFor(
        `!!(${peek}) && (${peek})?.contains(document.activeElement) && (${sidebarWidth}) === 44 && (${peek})?.querySelectorAll('nav a').length === 7`,
      ));
    if (await contents.executeJavaScript(`!!(${peek})`)) await press("Escape");
    checks.sidebarPeekDismissed =
      checks.sidebarPeek &&
      (await waitFor(
        `!(${peek}) && document.activeElement === (${peekTrigger})`,
      ));
    const focusedExpand = await focus(sidebarToggle);
    if (focusedExpand) await press("Enter");
    checks.sidebarExpanded =
      checks.sidebarCollapsed &&
      focusedExpand &&
      (await waitFor(
        `(${sidebarWidth}) === 216 && (${sidebarToggle})?.getAttribute('aria-expanded') === 'true' && (${sidebar})?.querySelector('nav a[aria-current="location"]') !== null`,
      ));
    snapshots.sidebar = {
      beforeSidebar,
      focusedSidebar,
      focusedPeek,
      focusedExpand,
      finalWidth: await contents.executeJavaScript(sidebarWidth),
    };
    // CDP pointer events are restricted to this disposable WebContents. Scroll
    // the actual control into view and verify it is hit-testable before input.
    type Point = { x: number; y: number };
    const point = async (expression: string): Promise<Point | null> =>
      contents.executeJavaScript(`(async () => {
        const el = ${expression};
        if (!el) return null;
        el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
      })()`);
    const mouse = async (
      type: "mouseMoved" | "mousePressed" | "mouseReleased",
      p: Point,
      down = false,
    ) => {
      await contents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        ...p,
        button: type === "mouseMoved" && !down ? "none" : "left",
        buttons: down ? 1 : 0,
        ...(type !== "mouseMoved" ? { clickCount: 1 } : {}),
      });
    };
    const click = async (p: Point) => {
      await mouse("mouseMoved", p);
      await mouse("mousePressed", p, true);
      await mouse("mouseReleased", p);
    };
    const beforeDrag = Number(await contents.executeJavaScript(width));
    const origin = await point(handle);
    if (origin && beforeDrag > 0) {
      await mouse("mouseMoved", origin);
      await mouse("mousePressed", origin, true);
      try {
        for (const dx of [8, 16, 24, 32])
          await mouse("mouseMoved", { x: origin.x - dx, y: origin.y }, true);
      } finally {
        await mouse("mouseReleased", { x: origin.x - 32, y: origin.y });
      }
    }
    checks.resizePointerDrag =
      !!origin &&
      beforeDrag > 0 &&
      (await waitFor(
        `(${width}) > ${beforeDrag} + 8 && (${stored})?.right > 0 && (${stored})?.right === (${stored})?.expanded`,
      ));
    const afterDrag = Number(await contents.executeJavaScript(width));
    const beforeCollapse = await point(toggle);
    if (beforeCollapse && afterDrag > 0) await click(beforeCollapse);
    checks.resizePointerCollapse =
      !!beforeCollapse &&
      afterDrag > 0 &&
      (await waitFor(
        `(${width}) < 1 && (${toggle})?.getAttribute('aria-expanded') === 'false' && (${stored})?.right === 0`,
      ));
    const beforeRestore = await point(toggle);
    if (checks.resizePointerCollapse && beforeRestore)
      await click(beforeRestore);
    checks.resizePointerRestore =
      checks.resizePointerCollapse &&
      !!beforeRestore &&
      (await waitFor(
        `Math.abs((${width}) - ${afterDrag}) < 2 && (${toggle})?.getAttribute('aria-expanded') === 'true' && (${stored})?.right > 0`,
      ));
    snapshots.pointer = {
      hitDivider: !!origin,
      hitCollapse: !!beforeCollapse,
      hitRestore: !!beforeRestore,
      beforeDrag,
      afterDrag,
      restoredWidth: await contents.executeJavaScript(width),
      saved: await contents.executeJavaScript(stored),
    };
    return { checks, snapshots };
  } finally {
    if (contents.debugger.isAttached()) contents.debugger.detach();
  }
}
