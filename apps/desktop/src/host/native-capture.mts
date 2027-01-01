import type { BrowserWindow } from "electron";
import type { createProjectsFixture } from "./projects-fixture.mts";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fingerprintDesktopBuild } from "./native-evidence.mts";

const sizes = [
  [1440, 900],
  [1280, 800],
] as const;

type Shot = {
  name: string;
  reference: string;
  width: number;
  height: number;
  sha256: string;
  heading: string;
  selectedTabs: string[];
  horizontalOverflow: boolean;
  text: string;
};

// Opt-in screen capture for design comparison. Every record is a real record in
// a throwaway profile; no native host or provider is started. Each image is
// stored beside the DOM state it was taken from, so the two cannot drift.
export async function runNativeCapture(
  window: BrowserWindow,
  api: ReturnType<typeof createProjectsFixture>,
  fixture: string,
  desktop: string,
  out: string,
) {
  const target = join(fixture, "capture");
  mkdirSync(target, { mode: 0o700 });
  const build = fingerprintDesktopBuild(desktop, out);
  const shots: Shot[] = [];
  const failures: { step: string; reason: string }[] = [];
  const script = <T,>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source, true);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function wait(source: string, what: string) {
    for (let i = 0; i < 100; i++) {
      if (await script<boolean>(source)) return;
      await pause(100);
    }
    throw Error("Timed out waiting for " + what);
  }
  const textPresent = (value: string) =>
    wait(
      `document.body.innerText.includes(${JSON.stringify(value)})`,
      JSON.stringify(value),
    );
  async function click(pattern: string, scope = "document") {
    const found = await script<boolean>(
      `(()=>{const root=${scope === "document" ? "document" : `document.querySelector(${JSON.stringify(scope)})`};const b=root&&[...root.querySelectorAll('button,[role=tab]')].find(b=>new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()||b.getAttribute('aria-label')||'')&&b.getClientRects().length&&!b.disabled);if(!b)return false;b.click();return true;})()`,
    );
    if (!found) throw Error("No enabled control matching " + pattern);
    await pause(150);
  }
  async function type(target: string | { label: string }, value: string) {
    const element =
      typeof target === "string"
        ? `document.querySelector(${JSON.stringify(target)})`
        : `document.getElementById([...document.querySelectorAll('label')].find(l=>l.textContent.trim()===${JSON.stringify(target.label)})?.htmlFor??'')`;
    const found = await script<boolean>(
      `(()=>{const el=${element};if(!el)return false;const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`,
    );
    if (!found) throw Error("No field matching " + JSON.stringify(target));
    await pause(150);
  }
  async function shot(name: string, reference: string) {
    for (const [width, height] of sizes) {
      window.setContentSize(width, height);
      await pause(450);
      const image = await window.webContents.capturePage();
      const bytes = image.resize({ width, height, quality: "best" }).toPNG();
      writeFileSync(join(target, `${name}@${width}x${height}.png`), bytes);
      const state = await script<
        Pick<Shot, "heading" | "selectedTabs" | "horizontalOverflow" | "text">
      >(
        `({heading:document.querySelector('h1')?.textContent??'',selectedTabs:[...document.querySelectorAll('[role=tab][aria-selected=true]')].map(t=>t.textContent.trim()),horizontalOverflow:document.documentElement.scrollWidth>window.innerWidth,text:document.body.innerText.slice(0,6000)})`,
      );
      shots.push({
        name,
        reference,
        width,
        height,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        ...state,
      });
    }
  }
  // The host runs one command at a time and the screen on show is loading too.
  async function settled<T extends { ok: boolean }>(
    call: () => Promise<T>,
  ): Promise<T> {
    for (let i = 0; ; i++) {
      const reply = await call();
      const code = (reply as { error?: { code?: string } }).error?.code;
      if (reply.ok || code !== "busy" || i === 50) return reply;
      await pause(100);
    }
  }
  async function openProject() {
    // A Session's breadcrumb starts at its project, not at Home.
    if (
      await script<boolean>(`!!document.querySelector('[data-crumb=project]')`)
    )
      await click("^Captions$", ".titlebar");
    await click("^Home$", ".titlebar");
    await wait(
      `document.querySelector('.project-cards')?.innerText.includes('Captions')===true`,
      "project cards",
    );
    await click("Captions", ".project-cards");
    await wait(
      `!!document.querySelector('.session-rows button')`,
      "Session row",
    );
  }
  async function step(name: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      failures.push({
        step: name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Reading an existing workspace: nothing is seeded and no record is changed.
  async function records(title: string) {
    await step("records-open", async () => {
      await wait(
        `document.querySelector('.project-cards')?.innerText.includes('Captions')===true`,
        "project cards",
      );
      await click("Captions", ".project-cards");
      await wait(
        `!!document.querySelector('.session-rows button')`,
        "Session row",
      );
      await wait(
        `!document.querySelector('.session-board')?.innerText.includes('Not read')`,
        "team states on the board",
      );
      await shot("records-board", "F2-2-project-sessions");
      await click("^Runs$", ".titlebar");
      await wait(
        `!!document.querySelector('.run-rows')||document.body.innerText.includes('No runs yet')`,
        "project runs",
      );
      await shot("records-runs", "F2-12-project-runs");
      await click("^Session\\d*$", ".titlebar");
      await script(
        `(()=>{document.querySelector('[data-sidebar-action=toggle]').click();return true;})()`,
      );
      await wait(`!!document.querySelector('.side-panel')`, "sidebar");
      await pause(300);
      await shot("records-sidebar", "F3-1-session");
      await click("^Home$", ".side-panel");
      await wait(
        `!!document.querySelector('.card-count')`,
        "open Session count on Home",
      );
      await shot("records-home", "F2-1-home");
      await type({ label: "Search projects" }, "math");
      await wait(`!!document.querySelector('.result-rows')`, "search results");
      await shot("records-search", "F1-5-home-search");
      await type({ label: "Search projects" }, "");
      await click("Captions", ".project-cards");
      await wait(
        `!!document.querySelector('.session-rows button')`,
        "Session row",
      );
      await click(title, ".session-rows");
      await wait(
        `!!document.querySelector('.session-workspace')&&!document.body.innerText.includes('Loading the conversation')`,
        "Session records",
      );
      await pause(600);
    });
    const thread = (top: number) =>
      script(
        `(()=>{const b=document.querySelector('.thread-scroll');b.scrollTop=${top};return true;})()`,
      );
    await step("records-conversation", async () => {
      await thread(0);
      await shot("records-conversation-start", "F3-1-session");
      await thread(100000);
      await shot("records-conversation-end", "F3-1-session");
    });
    // A thread taller than the window: it scrolls, and the composer stays.
    await step("records-overflow", async () => {
      await thread(0);
      await click("^Run the team again$", ".thread");
      await click("Ran the backend task", ".thread");
      await click("Ran the reviewer task", ".thread");
      await pause(1500);
      await thread(100000);
      await thread(0);
      await pause(300);
      await shot("records-conversation-scrolled-up", "F3-1-session");
      await click("Jump to latest", ".thread-page");
      await shot("records-conversation-jumped", "F3-1-session");
      if (
        await script<boolean>(
          `(()=>{const c=document.querySelector('.session-composer').getBoundingClientRect();return c.bottom>window.innerHeight||c.top<0;})()`,
        )
      )
        throw Error("The composer left the window");
      await click("Ran the backend task", ".thread");
      await click("Ran the reviewer task", ".thread");
    });
    await step("records-reply", async () => {
      await thread(0);
      await click("^Reply to ", ".thread");
      await pause(300);
      await shot("records-composer-reply", "F3-17-attachments-draft");
      await type(".session-composer textarea", "");
      await click("^Choose an agent$", ".session-composer");
      await pause(300);
      await shot("records-composer-menu", "F3-14-mention-menu");
      window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
      await pause(300);
    });
    await step("records-run", async () => {
      await thread(0);
      await click("Ran the backend task", ".thread");
      await pause(1500);
      await shot("records-run-expanded", "F3-6-tool-calls");
      await click("Ran the backend task", ".thread");
    });
    await step("records-team", async () => {
      await click("^Team$");
      await wait(`!!document.querySelector('.team-map')`, "Team map");
      await pause(600);
      await shot("records-team-agent", "F3-3-team");
      await click("^Details$", ".agent-panel");
      await pause(400);
      await shot("records-team-details", "none: agent page is not built");
      await click("^Close$", '[data-slot="dialog-content"]');
      await pause(300);
      await click("^Conductor", ".team-map");
      await shot("records-team-conductor", "F3-19-team-conductor");
    });
    await step("records-checks", async () => {
      await click("^Checks$");
      await wait(
        `!!document.querySelector('.check-table')`,
        "the check results",
      );
      await shot("records-checks", "F3-4-checks");
      await click("^adds$", ".check-table");
      await wait(`!!document.querySelector('.receipt-pane')`, "the receipt");
      await shot("records-receipt", "F4-8-receipt");
      await click("^Workbench$", ".titlebar");
      await pause(300);
    });
    await step("records-header", async () => {
      await click(" verified$", ".titlebar");
      await pause(600);
      await wait(`!!document.querySelector('.plan-row')`, "plan steps");
      await shot("records-plan", "F3-2-plan");
    });
    await step("records-plan-step", async () => {
      await click("Backend", ".plan-list");
      await pause(1500);
      await shot("records-plan-step", "F3-18-plan-step-open");
      await click("^Open contract$", ".plan-detail:not([hidden])");
      await wait(
        `document.querySelector('.contract-pane')?.innerText.includes('Approved')===true`,
        "the contract",
      );
      await shot("records-contract", "F4-9-contract");
      await click("^Workbench$", ".titlebar");
      await pause(300);
    });
    await step("records-memory", async () => {
      await click("^Memory$", ".titlebar");
      await wait(
        `!!document.querySelector('.memory .file-row')`,
        "stored files",
      );
      await shot("records-memory-files", "F3-22-session-files");
      await click(".", ".memory .memory-rows");
      await wait(
        `!!document.querySelector('.goal-document-pane [aria-label="Exact artifact revision"]')`,
        "the stored file",
      );
      await shot("records-memory-file-open", "F3-22-session-files");
      await click("^Workbench$", ".titlebar");
      await pause(300);
      await click("^Instructions\\d*$", ".memory-bar");
      await wait(`!!document.querySelector('.memory .rule-new')`, "rules");
      await shot("records-memory-instructions", "F3-5-session-memory");
    });
    await step("records-agents", async () => {
      await click("^Captions$", ".titlebar");
      await click("Agents$", ".titlebar");
      await wait(`!!document.querySelector('.agent-cards')`, "agent cards");
      await shot("records-agents", "F5-1-agents");
      await click(".", ".agent-cards");
      await wait(
        `!!document.querySelector('.agent-page')&&!document.querySelector('.agent-page')?.innerText.includes('Runs have not been read')`,
        "the agent",
      );
      await shot("records-agent", "F5-2-agent");
      await click("^Edit$", ".agent-page");
      await wait(
        `!!document.querySelector('.agent-edit')`,
        "the settings form",
      );
      await shot("records-agent-edit", "F5-3-agent-edit");
      await click("^Cancel$", ".agent-edit");
      await wait(`!document.querySelector('.agent-edit')`, "the profile again");
    });
  }

  async function seeded() {
    // The earlier steps draw the routing card; the chat step comes last.
    api.previewChat(false);
    await step("home-empty", async () => {
      await textPresent("Point Pods at a checkout");
      await shot("home-empty", "F1-1-empty-home");
    });
    await step("new-project", async () => {
      await click("New project");
      await textPresent("Choose a folder");
      await shot("new-project", "F1-2-new-project");
      window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
      await pause(300);
    });

    const registered = new Map<string, string>();
    await step("register", async () => {
      for (const name of ["Captions", "Upstarts"]) {
        const chosen = await api.choose(async () =>
          join(fixture, "repositories", name),
        );
        if (!chosen.ok || !chosen.result)
          throw Error("Could not select " + name);
        const created = await api.register(chosen.result.token);
        if (!created.ok) throw Error(created.error.message);
        registered.set(name, created.result.id);
      }
    });
    const projectId = registered.get("Captions");
    if (projectId) {
      await step("home-projects", async () => {
        window.webContents.reload();
        await wait(
          `document.querySelector('.project-cards')?.innerText.includes('Captions')===true`,
          "project cards",
        );
        await shot("home-projects", "F2-1-home");
      });
      await step("project-empty", async () => {
        await click("Captions", ".project-cards");
        await textPresent("No sessions yet");
        await shot("project-empty", "F2-2-project-sessions");
      });
      await step("conductor", async () => {
        await click("^Conductor$", ".titlebar");
        await textPresent("Chat with the Conductor");
        await shot("conductor-empty", "F2-3-conductor-chat");
        await click("^Plan with a model$", ".conductor-dock");
        await textPresent("Plan with a model");
        await pause(800);
        await shot("conductor-planning-dialog", "none: relocated advisor form");
        await click("^Close$", '[data-slot="dialog-content"]');
        await pause(300);
        await type(
          ".conductor-dock textarea",
          "Fix the disposable math addition bug in src/math.ts",
        );
        await click("Send goal", ".conductor-dock");
        await textPresent("Goal to record");
        await shot("conductor-proposal", "F2-8-routing-proposal");
        await click("^(Confirm|Create|Attach)", ".routing-card");
        await textPresent("Open Session");
        await shot("conductor-confirmed", "F2-10-routed-new");
        await click("Open Session", ".routing-card");
      });
      await step("session-unplanned", async () => {
        await wait(
          `!!document.querySelector('.session-workspace')`,
          "Session workspace",
        );
        await textPresent("No agent has run yet");
        await shot("session-conversation-unplanned", "F3-1-session");
      });
      await step("seed-plan", async () => {
        const listed = await settled(() => api.sessions(projectId));
        if (!listed.ok) throw Error(listed.error.message);
        if (!listed.result[0]) throw Error("No Session to staff");
        const sessionId = listed.result[0].id;
        const goals = await settled(() => api.goals(projectId, sessionId));
        if (!goals.ok) throw Error(goals.error.message);
        if (!goals.result[0]) throw Error("No goal to staff");
        const { goalId, revision } = goals.result[0];
        const staffed = await settled(() =>
          api.staffPlan(projectId, sessionId, goalId, revision, [
            { role: "backend", path: "src/math.ts", access: "write" },
            { role: "reviewer", path: "src/math.ts", access: "read" },
          ]),
        );
        if (!staffed.ok) throw Error(staffed.error.message);
        const core = async (operation: string, input: object = {}) => {
          const reply = await settled(() =>
            api.core({ projectId, operation, input } as never),
          );
          if (!reply.ok) throw Error(operation + ": " + reply.error.message);
          return reply.result as Record<string, unknown>;
        };
        await core("atlas.build");
        const route = await core("atlas.propose", {
          idempotencyKey: randomUUID(),
          entry: {
            type: "route",
            title: "Correct addition",
            summary:
              "Inspect the math function and run the independent addition check",
            anchors: [{ path: "src/math.ts", symbol: "add" }],
          },
        });
        await core("memory.decide", {
          scope: { kind: "project", projectId },
          memoryId: route.memoryId,
          revision: route.revision,
          digest: route.digest,
          decision: "approved",
        });
      });
      await step("session-planned", async () => {
        await openProject();
        await shot("project-sessions", "F2-2-project-sessions");
        await click("^Runs$", ".titlebar");
        await textPresent("No runs yet");
        await shot("project-runs-empty", "F2-12-project-runs");
        await click("^Memory$", ".titlebar");
        await wait(`!!document.querySelector('.memory-bar')`, "memory");
        await wait(
          `!document.querySelector('.memory [role=status]')`,
          "stored files",
        );
        await shot("project-memory", "F2-7-memory");
        await click("^Session\\d*$", ".titlebar");
        await wait(
          `!!document.querySelector('.session-rows button')`,
          "Session row",
        );
        await click(".", ".session-rows");
        await textPresent("Fix the disposable math addition bug");
        await wait(
          `!document.body.innerText.includes('Loading the conversation')`,
          "the conversation records",
        );
        await shot("session-conversation", "F3-1-session");
      });
      const mapLoaded = () =>
        wait(
          `document.body.innerText.includes('Codebase memory map')&&!document.body.innerText.includes('unavailable or loading')`,
          "map results",
        );
      await step("session-plan", async () => {
        await click("^Plan$");
        await wait(`!!document.querySelector('.plan-row')`, "plan steps");
        await shot("session-plan", "F3-2-plan");
        await click("Backend", ".plan-list");
        await pause(600);
        await shot("session-plan-step", "F3-18-plan-step-open");
        await click("^Draft checks$", ".plan-detail:not([hidden])");
        await wait(`!!document.querySelector('.contract-pane')`, "contract");
        await shot("session-contract", "F4-9-contract");
        await click("^Workbench$", ".titlebar");
        await pause(300);
      });
      await step("session-team", async () => {
        await click("^Team$");
        await textPresent("Add agents");
        await shot("session-team", "F3-3-team");
        await click("Add agents$", ".agent-panel");
        await textPresent("No project agents");
        await shot("session-agents", "F5-1-agents");
        await click("^Close$", '[data-slot="dialog-content"]');
        await pause(300);
      });
      // Memory opens on Files (F3-22); a file opens in the Workbench.
      const section = async (name: string, ready: string) => {
        await click(`^${name}\\d*$`, ".memory-bar");
        await wait(ready, name);
      };
      await step("session-memory-files", async () => {
        await click("^Memory$");
        await section(
          "Files",
          `!!document.querySelector('.memory .file-row')||document.querySelector('.memory')?.innerText.includes('No files yet')`,
        );
        await shot("session-memory-files", "F3-22-session-files");
      });
      await step("session-memory-instructions", async () => {
        await section(
          "Instructions",
          `!!document.querySelector('.memory .rule-new')`,
        );
        await type(
          { label: "New rule" },
          "Keep the change inside src/math.ts.",
        );
        await click("^Add rule$", ".memory");
        await wait(
          `document.querySelector('.memory .rule-rows')?.innerText.includes('Keep the change inside src/math.ts.')&&!!document.querySelector('.memory button[aria-label^="Remove "]')`,
          "the approved rule",
        );
        await shot("session-memory-instructions", "F3-5-session-memory");
      });
      await step("session-memory-learnings", async () => {
        const listed = await settled(() => api.sessions(projectId));
        if (!listed.ok || !listed.result[0]) throw Error("No Session to seed");
        const sessionId = listed.result[0].id;
        const core = async (operation: string, input: object) => {
          const reply = await settled(() =>
            api.core({ projectId, sessionId, operation, input } as never),
          );
          if (!reply.ok) throw Error(operation + ": " + reply.error.message);
        };
        await core("memory.propose", {
          scope: { kind: "sesh", projectId, seshId: sessionId },
          kind: "learning",
          proposal: {
            content: {
              title: "Fixture learning: read the test before the fix",
              summary: "Seeded for this capture; no agent wrote it.",
              body: "Seeded for this capture; no agent wrote it.\n\nRead the failing test first, then change the function it names.",
              details: {},
            },
            subject: "fixture learning",
            author: "capture fixture",
            confidence: "reported",
            sources: [],
          },
        });
        // Keep stays off until the whole text a person would approve is shown.
        await section("Learnings", `!!document.querySelector('.memory-body')`);
        await shot("session-memory-learnings", "F3-21-session-learnings");
        await click("^Keep$", ".memory");
        await textPresent("Agents use these");
        await shot("session-memory-learning-kept", "F3-21-session-learnings");
        await click("^Make it a rule$", ".memory");
        await textPresent("Added to rules");
      });
      await step("session-memory-rule-edit", async () => {
        const row = `[...document.querySelectorAll('.memory .rule-rows li')].find(li=>li.innerText.includes('Fixture learning'))`;
        await section("Instructions", `!!${row}`);
        await script(
          `(()=>{const b=[...${row}.querySelectorAll('button')].find(b=>b.textContent.trim()==='Edit');b.click();return true})()`,
        );
        const full = `document.querySelector('.memory .rule-rows textarea')`;
        await wait(
          `!!${full}&&${full}.value.includes('Read the failing test first')`,
          "the whole rule text",
        );
        await shot("session-memory-rule-edit", "F3-5-session-memory");
        await type(
          { label: "Rule Fixture learning: read the test before the fix" },
          "Fixture rule: read the test before the fix",
        );
        await click("^Save$", ".memory .rule-rows");
        await wait(
          `!${full}&&document.querySelector('.memory .rule-rows').innerText.includes('Fixture rule: read the test')`,
          "the saved rule",
        );
        // The body the title edit did not touch is still what agents receive.
        await script(
          `(()=>{const li=[...document.querySelectorAll('.memory .rule-rows li')].find(li=>li.innerText.includes('Fixture rule'));[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Edit').click();return true})()`,
        );
        await wait(
          `!!${full}&&${full}.value.includes('Read the failing test first')`,
          "the untouched rule text",
        );
        await click("^Cancel$", ".memory .rule-rows");
      });
      await step("session-memory-map", async () => {
        await click("^Map$", ".memory-bar");
        await mapLoaded();
        await shot("session-memory-map", "F3-5-session-memory");
      });
      // UIR-03: the empty optional search must not reach the backend as a query.
      await step("memory-search", async () => {
        const field = { label: "Search this project" };
        await type(field, "math");
        await click("^Search map$", ".session-workspace");
        await mapLoaded();
        await shot("session-memory-search", "F2-7-memory");
        await type(field, "   ");
        await click("^Search map$", ".session-workspace");
        await mapLoaded();
        await shot("session-memory-search-blank", "F2-7-memory");
        if (
          await script<boolean>(
            `document.body.innerText.includes('Expected nonblank text')`,
          )
        )
          throw Error("Blank search still reaches the backend");
      });
      await step("session-memory-knowledge", async () => {
        await click("^Knowledge records$", ".memory-bar");
        await pause(600);
        await shot("session-memory-knowledge", "F2-13-memory-learnings");
        await click("^Close$", '[data-slot="dialog-content"]');
        await pause(300);
      });
      await step("agents-pages", async () => {
        await openProject();
        await click("Agents$", ".titlebar");
        await textPresent("No project agents");
        await shot("agents-empty", "F5-1-agents");
        await click("New agent$", ".titlebar");
        await wait(`!!document.querySelector('.agent-form')`, "the form");
        await textPresent("local host is not running");
        await shot("agent-new", "F5-6-new-agent");
        await click("^Cancel$", ".agent-form");
        await openProject();
        await click(".", ".session-rows");
        await wait(
          `!!document.querySelector('.session-workspace')`,
          "Session workspace",
        );
      });
      await step("session-checks", async () => {
        await click("^Checks$");
        await wait(`!!document.querySelector('.check-table')`, "check rows");
        await shot("session-checks", "F3-4-checks");
      });
    }
    // A written sample, not a model's answer: it shows how stored turns draw.
    await step("conductor-chat", async () => {
      if (!projectId) throw Error("No project to talk about");
      const db = new DatabaseSync(join(fixture, "store.sqlite"));
      const at = new Date().toISOString();
      const add = db.prepare(
        "INSERT INTO conductor_log (project_id,turn_key,type,payload,at) VALUES (?,?,?,?,?)",
      );
      const turn = (key: string, type: string, payload: object) =>
        add.run(projectId, key, type, JSON.stringify(payload), at);
      const started = (text: string) => ({
        text,
        instanceId: "claudeAgent",
        model: "sample (no model ran)",
      });
      turn("sample-1", "turn.started", started("What is this project about?"));
      turn("sample-1", "turn.failed", {
        reason: "Sample failure: the model's turn failed. Send it again",
      });
      turn("sample-2", "turn.started", started("The add function is wrong."));
      turn("sample-2", "turn.read", { paths: ["src/math.ts"], workdir: "" });
      turn("sample-2", "turn.reply", {
        reply: [
          "Sample reply written for this screenshot.",
          "",
          "## What is wrong",
          "**add() subtracts** instead of adding, in `src/math.ts`.",
          "",
          "1. **Fix the operator** – return `a + b`.",
          "2. **Cover it with a check**:",
          "   - positive numbers",
          "   - negative numbers",
          "",
          "| Call | Expected | Now |",
          "| --- | --- | --- |",
          "| `add(1, 2)` | 3 | -1 |",
          "",
          "```ts",
          "export const add = (a: number, b: number) => a + b;",
          "```",
          "",
          "I suggest one ticket.",
        ].join("\n"),
        tickets: [
          {
            title: "Make add() return the sum",
            goal: "add(a, b) in src/math.ts returns a + b.",
            doneWhen: ["add(1, 2) is 3", "The protected check passes"],
            roles: ["backend", "reviewer"],
          },
        ],
        dropped: 0,
        model: "sample (no model ran)",
      });
      db.close();
      api.previewChat(true);
      // A reload lands on Home, so the project is opened from its card.
      window.webContents.reload();
      await wait(
        `document.querySelector('.project-cards')?.innerText.includes('Captions')===true`,
        "project cards",
      );
      await click("Captions", ".project-cards");
      await wait(
        `!!document.querySelector('.session-rows button')`,
        "Session row",
      );
      await click("^Conductor$", ".titlebar");
      await wait(`!!document.querySelector('.chat-ticket')`, "the ticket");
      await shot("conductor-chat", "F2-3-conductor-chat");
      await script(
        `document.querySelector('.conductor-dock .markdown').scrollIntoView({block:'start'})`,
      );
      await shot("conductor-chat-reply", "F2-3-conductor-chat");
      await click("^Create ticket$", ".chat-ticket");
      await wait(
        `document.querySelector('.chat-ticket')?.innerText.includes('Open ticket')&&document.querySelector('.session-board')?.innerText.includes('Make add() return the sum')`,
        "the ticket on the board",
      );
      await wait(
        `!document.querySelector('.session-board')?.innerText.includes('Not read')`,
        "every ticket's team record",
      );
      await shot("conductor-chat-ticket", "F2-2-project-sessions");
      // The card a person approves a team on. Sample plan; no model ran.
      const saved = new DatabaseSync(join(fixture, "store.sqlite"));
      const made = saved
        .prepare(
          "SELECT json_extract(payload,'$.seshId') AS id FROM conductor_log WHERE type='ticket.created' ORDER BY seq DESC LIMIT 1",
        )
        .get();
      const seshId = String(made?.id);
      const insert = saved.prepare(
        "INSERT INTO conductor_log (project_id,turn_key,type,payload,at) VALUES (?,?,?,?,?)",
      );
      const now = new Date().toISOString();
      insert.run(
        projectId,
        "sample-3",
        "turn.started",
        JSON.stringify({
          text: 'Plan the team for "Make add() return the sum"',
          instanceId: "claudeAgent",
          model: "sample (no model ran)",
          seshId,
        }),
        now,
      );
      insert.run(
        projectId,
        "sample-3",
        "turn.reply",
        JSON.stringify({
          reply: "Sample plan written for this screenshot.",
          tickets: [],
          dropped: 0,
          model: "sample (no model ran)",
          team: {
            seshId,
            digest: "0".repeat(64),
            problem: null,
            planRevision: 0,
            plan: {
              tasks: [
                {
                  id: "build",
                  role: "backend",
                  result: "add(a, b) returns a + b",
                  write: ["src/math.ts"],
                  read: [],
                  after: [],
                },
                {
                  id: "review",
                  role: "reviewer",
                  result: "Accept only if it does what the ticket asks",
                  write: [],
                  read: ["src/math.ts"],
                  after: ["build"],
                },
              ],
              check: {
                about: "add(1, 2) is 3",
                tests: ["add returns the sum"],
                code: [
                  'import assert from "node:assert/strict";',
                  'import { join } from "node:path";',
                  'import test from "node:test";',
                  'import { pathToFileURL } from "node:url";',
                  'test("add returns the sum", async () => {',
                  "  const file = join(process.env.FLOCK_CANDIDATE_ROOT, 'src/math.ts');",
                  "  const { add } = await import(pathToFileURL(file));",
                  "  assert.equal(add(1, 2), 3);",
                  "});",
                ].join("\n"),
              },
            },
          },
        }),
        now,
      );
      saved.close();
      await click("^Close Conductor$");
      await click("^Conductor$", ".titlebar");
      await wait(`!!document.querySelector('.chat-code')`, "the team card");
      await shot("conductor-team", "F2-3-conductor-chat");
    });
  }

  const saved = process.env.PODS_CAPTURE_SESSION;
  if (saved) await records(saved);
  else await seeded();

  const stable = fingerprintDesktopBuild(desktop, out).sha256 === build.sha256;
  if (!stable)
    failures.push({ step: "build", reason: "Build changed during capture" });
  writeFileSync(
    join(target, "capture.json"),
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        desktopBuild: build,
        liveProviders: false,
        nativeHost: false,
        failures,
        shots,
      },
      null,
      2,
    ),
  );
  console.log(
    `[capture] ${shots.length} images, ${failures.length} failed steps`,
  );
  for (const failure of failures)
    console.error(`[capture] ${failure.step}: ${failure.reason}`);
  return failures.length === 0;
}
