import { closeHidesWindow, safelyQuitHost } from "./host-lifecycle.mjs";
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  ipcMain,
  nativeTheme,
  session,
} from "electron";
import { execFile } from "node:child_process";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
const coreSmoke = process.env.PODS_CORE_SMOKE === "1";
const smoke = process.env.PODS_UI0_SMOKE === "1";
const eventsSpike = smoke && process.env.PODS_UI0_EVENTS_SPIKE === "1";
const diffSpike = smoke && process.env.PODS_UI0_DIFF_SPIKE === "1";
const spike = eventsSpike || diffSpike;
const projectsMode = !smoke;
const persistentTest = projectsMode && process.env.PODS_DESKTOP_TEST === "1";
const backendRoot = persistentTest
  ? process.env.PODS_DESKTOP_BACKEND!
  : resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const projectStage =
  projectsMode && ["first", "reopen"].includes(process.env.PODS_UI1_SMOKE ?? "")
    ? (process.env.PODS_UI1_SMOKE as "first" | "reopen")
    : undefined;
function trace(stage: string) {
  if (smoke) console.log(`[native-smoke] ${stage}`);
}
trace("main entry loaded");
const here = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(here, "../..");
// Resolved from this file so a build written elsewhere loads its own renderer.
const renderer = resolve(here, "../renderer");
const captureMode = process.env.PODS_CAPTURE === "1";
const page = pathToFileURL(
  join(
    renderer,
    diffSpike
      ? "diff-spike.html"
      : eventsSpike
        ? "events-spike.html"
        : projectsMode
          ? "projects.html"
          : "index.html",
  ),
).href;
const fixture = process.env.PODS_UI0_FIXTURE;
const node = process.env.PODS_UI0_NODE;
const unavailable = {
  ok: false,
  error: { code: "backend_unavailable", message: "Fixture read unavailable" },
} as const;
// The launcher is the trusted owner; the renderer never receives either path.
if (
  !fixture ||
  !node ||
  realpathSync(fixture) !== fixture ||
  // A temporary fixture, or the saved data folder the launcher named.
  (fixture !== process.env.PODS_DESKTOP_SAVED &&
    (dirname(fixture) !== realpathSync(tmpdir()) ||
      !/^pods-ui-fixture-[a-zA-Z0-9]+$/.test(
        fixture.slice(dirname(fixture).length + 1),
      ))) ||
  !lstatSync(fixture).isDirectory() ||
  lstatSync(fixture).uid !== process.getuid?.() ||
  (lstatSync(fixture).mode & 0o077) !== 0 ||
  realpathSync(node) !== node ||
  !lstatSync(node).isFile()
) {
  throw new Error("UI-0 requires the trusted fixture launcher");
}
const fixturePath: string = fixture;
const nodePath: string = node;
app.setName(projectsMode ? "Pods — Fixture" : "Pods UI-0");
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
const profile = join(fixturePath, "electron-profile");
mkdirSync(profile, { mode: 0o700, recursive: true });
if (realpathSync(profile) !== profile || !lstatSync(profile).isDirectory())
  throw new Error("Invalid fixture profile");
app.setPath("userData", profile);
app.setPath("sessionData", profile);
nativeTheme.themeSource = "dark";
const execute = promisify(execFile);
let window: BrowserWindow | undefined;
let busy = false;
let quitAllowed = false;
if (persistentTest) {
  if (!app.requestSingleInstanceLock()) app.exit(0);
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
  });
}
// Complete ESM entry evaluation before Electron emits ready.
// Pre-ready profile setup above stays synchronous.
trace("waiting for app ready");
void app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    console.error(
      "Electron startup failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    app.exit(1);
  });
async function start() {
  trace("app ready");
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    let local = false;
    try {
      const url = new URL(details.url);
      local =
        url.protocol === "file:" &&
        fileURLToPath(url).startsWith(renderer + sep);
    } catch {
      /* deny malformed URL */
    }
    callback({ cancel: !local });
  });
  trace("creating window");
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 800,
    show: false,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#111111",
    webPreferences: {
      ...(spike
        ? {}
        : {
            preload: join(
              here,
              projectsMode ? "projects-preload.cjs" : "preload.cjs",
            ),
          }),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      devTools: true,
      // A closed window keeps a team run advancing; a throttled timer would
      // slow each hand-off to about a minute.
      backgroundThrottling: false,
    },
  });
  trace("window created");
  const contents = window.webContents;
  contents.on("render-process-gone", (_event, details) => {
    if (smoke) console.error(`[native-smoke] renderer gone: ${details.reason}`);
  });
  contents.on("preload-error", (_event, _path, error) => {
    if (smoke) console.error(`[native-smoke] preload error: ${error.message}`);
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-attach-webview", (event) => event.preventDefault());
  ipcMain.handle("pods:fixture-summary", async (event, ...args: unknown[]) => {
    if (
      spike ||
      projectsMode ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame?.url.split("#")[0] !== page ||
      args.length
    )
      return {
        ok: false,
        error: { code: "invalid_input", message: "Fixture request denied" },
      };
    if (busy)
      return {
        ok: false,
        error: { code: "busy", message: "Fixture read already running" },
      };
    busy = true;
    try {
      const { stdout, stderr } = await execute(
        nodePath,
        [
          "--disable-warning=ExperimentalWarning",
          join(desktop, "scripts/fixture-read.ts"),
          fixturePath,
        ],
        {
          cwd: desktop,
          env: { TZ: "UTC", TMPDIR: realpathSync(tmpdir()) },
          encoding: "utf8",
          timeout: 10000,
          maxBuffer: 4096,
        },
      );
      if (stderr) return unavailable;
      const response: unknown = JSON.parse(stdout);
      if (typeof response !== "object" || !response) return unavailable;
      const data = response as Record<string, unknown>;
      if (
        data.ok === true &&
        typeof data.projectCount === "number" &&
        Number.isSafeInteger(data.projectCount) &&
        data.projectCount >= 0
      )
        return { ok: true, projectCount: data.projectCount };
      return unavailable;
    } catch {
      return unavailable;
    } finally {
      busy = false;
    }
  });
  let runCoreSmoke: (() => Promise<boolean>) | undefined;
  let runCapture: (() => Promise<boolean>) | undefined;
  if (projectsMode) {
    const { createProjectsFixture } = await import("./projects-fixture.mjs");
    const projects = createProjectsFixture(
      fixturePath,
      nodePath,
      join(backendRoot, "apps/cli/src/main.ts"),
      backendRoot,
      false,
      {
        persistent: persistentTest,
        saved: process.env.PODS_DESKTOP_SAVED === fixturePath,
        commit: process.env.PODS_DESKTOP_COMMIT || undefined,
        snapshot: process.env.PODS_DESKTOP_SNAPSHOT || undefined,
        home: process.env.HOME,
        path: process.env.PODS_DESKTOP_PATH,
      },
    );
    let quitChecking = false;
    app.on("before-quit", (event) => {
      if (quitAllowed || !persistentTest) return;
      event.preventDefault();
      if (quitChecking) return;
      quitChecking = true;
      void (async () => {
        const proceed = await safelyQuitHost({
          status: projects.hostStatus,
          shutdown: projects.shutdownHost,
          wait: () => new Promise((resolve) => setTimeout(resolve, 250)),
          confirm: async (active) => {
            const decision = await dialog.showMessageBox({
              type: "warning",
              title: "Stop active work?",
              message:
                "Quitting stops the local host and interrupts unsettled work.",
              detail: active.join("\n"),
              buttons: ["Cancel", "Stop and quit"],
              defaultId: 0,
              cancelId: 0,
            });
            return decision.response === 1;
          },
        });
        if (!proceed) return;
        quitAllowed = true;
        app.quit();
      })()
        .catch((error) =>
          dialog.showErrorBox(
            "Could not safely quit",
            error instanceof Error ? error.message : "Host status is unknown.",
          ),
        )
        .finally(() => {
          quitChecking = false;
        });
    });
    if (coreSmoke)
      runCoreSmoke = async () =>
        (await import("./native-core.mjs")).runNativeCore(
          window!,
          projects,
          fixturePath,
          desktop,
        );
    if (captureMode)
      runCapture = async () =>
        (await import("./native-capture.mjs")).runNativeCapture(
          window!,
          projects,
          fixturePath,
          desktop,
          basename(resolve(here, "..")),
        );
    const allowed = (event: Electron.IpcMainInvokeEvent) =>
      event.sender === contents &&
      event.senderFrame === contents.mainFrame &&
      event.senderFrame?.url.split("#")[0] === page;
    const denied = {
      ok: false,
      error: { code: "invalid_input", message: "Fixture request denied" },
    };
    ipcMain.handle("pods:produced-diff", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 1
        ? projects.producedDiff(args[0] as never)
        : denied,
    );
    ipcMain.handle("pods:freeze-check", async (event, ...args: unknown[]) => {
      if (!allowed(event) || args.length !== 1) return denied;
      const { decodeFreezeCheck } = await import("./protected-check.mjs");
      const request = decodeFreezeCheck(args[0]);
      if (!request) return denied;
      const selection = await dialog.showOpenDialog({
        title: "Choose independent protected verifier folder",
        defaultPath: join(fixturePath, "protected-checks"),
        properties: ["openDirectory"],
      });
      if (selection.canceled || selection.filePaths.length !== 1)
        return {
          ok: false,
          error: {
            code: "cancelled",
            message: "Protected check folder selection cancelled.",
          },
        };
      return projects.freezeCheck(request, selection.filePaths[0]);
    });
    ipcMain.handle("pods:current-plan", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 2
        ? projects.currentPlan(args[0] as string, args[1] as string)
        : denied,
    );
    ipcMain.handle("pods:core", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 1
        ? projects.core(args[0] as never)
        : denied,
    );
    ipcMain.handle("pods:start-native-host", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 0 ? projects.startNativeHost() : denied,
    );
    ipcMain.handle("pods:workspace-info", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 0 ? projects.workspaceInfo() : denied,
    );
    ipcMain.handle("pods:execution", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 1
        ? projects.execution(args[0])
        : denied,
    );
    ipcMain.handle("pods:projects-list", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 0 ? projects.list() : denied,
    );
    ipcMain.handle("pods:projects-choose", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 0
        ? projects.choose(async () => {
            if (projectStage === "first")
              return join(projects.pickerRoot, "Captions");
            if (!window) return null;
            const result = await dialog.showOpenDialog(window, {
              ...(process.env.PODS_DESKTOP_SAVED
                ? { title: "Choose a project folder", defaultPath: homedir() }
                : {
                    title: "Choose a disposable project",
                    defaultPath: projects.pickerRoot,
                  }),
              properties: ["openDirectory"],
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          })
        : denied,
    );
    ipcMain.handle("pods:projects-discard", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 1 ? projects.discard(args[0]) : denied,
    );
    ipcMain.handle("pods:projects-drop", (event, ...args: unknown[]) =>
      allowed(event) &&
      args.length === 1 &&
      typeof args[0] === "string" &&
      args[0].length > 0 &&
      args[0].length <= 4096
        ? projects.choose(async () => args[0] as string)
        : denied,
    );
    const send = (action: string) => {
      if (contents.isDestroyed()) return;
      // A menu command acts on a window the person can see.
      if (window && !window.isVisible()) window.show();
      contents.send("pods:projects-menu", action);
    };
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Pods",
          submenu: [
            { role: "about" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "unhide" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "File",
          submenu: [
            {
              label: "New Project…",
              accelerator: "CmdOrCtrl+N",
              click: () => send("new-project"),
            },
            { role: "close" },
          ],
        },
        { role: "editMenu" },
        {
          label: "View",
          submenu: [
            {
              label: "Home",
              accelerator: "CmdOrCtrl+1",
              click: () => send("home"),
            },
            {
              label: "Search",
              accelerator: "CmdOrCtrl+K",
              click: () => send("search"),
            },
            {
              label: "Toggle Sidebar",
              accelerator: "CmdOrCtrl+B",
              click: () => send("toggle-sidebar"),
            },
            { type: "separator" },
            { role: "togglefullscreen" },
          ],
        },
        { role: "windowMenu" },
      ]),
    );
    ipcMain.handle("pods:projects-register", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 1 ? projects.register(args[0]) : denied,
    );
    ipcMain.handle("pods:session-goals", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 2
        ? projects.goals(args[0], args[1])
        : denied,
    );
    ipcMain.handle("pods:conductor-propose", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 3
        ? projects.propose(args[0], args[1], args[2])
        : denied,
    );
    ipcMain.handle("pods:conductor-get", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 2
        ? projects.getProposal(args[0], args[1])
        : denied,
    );
    ipcMain.handle("pods:conductor-decide", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 5
        ? projects.decideProposal(args[0], args[1], args[2], args[3], args[4])
        : denied,
    );
    ipcMain.handle("pods:staff-plan", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 5
        ? projects.staffPlan(args[0], args[1], args[2], args[3], args[4])
        : denied,
    );
    ipcMain.handle("pods:list-briefs", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 3
        ? projects.listBriefs(args[0], args[1], args[2])
        : denied,
    );
    ipcMain.handle("pods:inspect-brief-context", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 4
        ? projects.inspectBriefContext(args[0], args[1], args[2], args[3])
        : denied,
    );
    ipcMain.handle("pods:read-plan", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 3
        ? projects.readPlan(args[0], args[1], args[2])
        : denied,
    );
    ipcMain.handle("pods:draft-plan", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 6
        ? projects.draftPlan(
            args[0],
            args[1],
            args[2],
            args[3],
            args[4],
            args[5],
          )
        : denied,
    );
    ipcMain.handle("pods:read-contract", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 5
        ? projects.readContract(args[0], args[1], args[2], args[3], args[4])
        : denied,
    );
    ipcMain.handle("pods:list-documents", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 2
        ? projects.listDocuments(args[0], args[1])
        : denied,
    );
    ipcMain.handle("pods:open-document", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 5
        ? projects.openDocument(args[0], args[1], args[2], args[3], args[4])
        : denied,
    );
    ipcMain.handle("pods:write-definition", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 4
        ? projects.writeDefinition(args[0], args[1], args[2], args[3])
        : denied,
    );
    ipcMain.handle("pods:draft-acceptance", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 8
        ? projects.draftAcceptance(
            args[0],
            args[1],
            args[2],
            args[3],
            args[4],
            args[5],
            args[6],
            args[7],
          )
        : denied,
    );
    ipcMain.handle("pods:decide-acceptance", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 7
        ? projects.decideAcceptance(
            args[0],
            args[1],
            args[2],
            args[3],
            args[4],
            args[5],
            args[6],
          )
        : denied,
    );
    ipcMain.handle("pods:projects-sessions", (event, ...args: unknown[]) =>
      allowed(event) && args.length === 2
        ? projects.sessions(args[0], args[1])
        : denied,
    );
  }
  // Capture must not take focus away from whatever the person is doing.
  window.once("ready-to-show", () =>
    captureMode ? window?.showInactive() : window?.show(),
  );
  window.on("close", (event) => {
    if (closeHidesWindow(persistentTest, quitAllowed, process.platform)) {
      event.preventDefault();
      // Hiding a full-screen window leaves an empty Space behind.
      if (window?.isFullScreen()) {
        window.once("leave-full-screen", () => window?.hide());
        window.setFullScreen(false);
      } else window?.hide();
    } else if (persistentTest && !quitAllowed) {
      event.preventDefault();
      app.quit();
    }
  });
  app.on("activate", () => window?.show());
  window.on("closed", () => {
    window = undefined;
  });
  app.on("window-all-closed", () => app.quit());
  trace("loading local renderer");
  await window.loadURL(page);
  trace("renderer load completed");

  if (runCapture) {
    const passed = await runCapture();
    app.exit(passed ? 0 : 1);
  } else if (coreSmoke && runCoreSmoke) {
    const passed = await runCoreSmoke();
    app.exit(passed ? 0 : 1);
  } else if (projectStage) {
    const { runNativeProjects } = await import("./native-projects.mjs");
    const passed = await runNativeProjects(
      window,
      fixturePath,
      desktop,
      projectStage,
      nodePath,
    );
    app.exit(passed ? 0 : 1);
  } else if (smoke) {
    const { runNativeSmoke } = await import("./native-smoke.mjs");
    const passed = diffSpike
      ? await (
          await import("./native-diff-spike.mjs")
        ).runNativeDiffSpike(window, fixturePath, desktop)
      : eventsSpike
        ? await (
            await import("./native-events-spike.mjs")
          ).runNativeEventsSpike(window, fixturePath, desktop)
        : await runNativeSmoke(window, fixturePath, desktop);
    app.exit(passed ? 0 : 1);
  }
}
