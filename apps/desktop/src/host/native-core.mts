import type { BrowserWindow } from "electron";
import type { createProjectsFixture } from "./projects-fixture.mts";
import { randomUUID, createHash } from "node:crypto";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fingerprintDesktopBuild } from "./native-evidence.mts";
// Opt-in native test. All records are real disposable CLI records; no provider is started.
export async function runNativeCore(
  window: BrowserWindow,
  host: ReturnType<typeof createProjectsFixture>,
  fixture: string,
  desktop: string,
) {
  // The host runs one command at a time and the screen on show is loading too.
  const api = new Proxy(host, {
    get(target, key) {
      const member = Reflect.get(target, key);
      if (typeof member !== "function") return member;
      return async (...args: unknown[]) => {
        for (let i = 0; ; i++) {
          const reply = await member(...args);
          if (reply?.error?.code !== "busy" || i === 50) return reply;
          await new Promise((r) => setTimeout(r, 100));
        }
      };
    },
  });
  const checks: Record<string, boolean> = {},
    build = fingerprintDesktopBuild(desktop);
  let failure: string | undefined;
  const evidence: Record<string, unknown> = {};
  const script = <T,>(s: string): Promise<T> =>
    window.webContents.executeJavaScript(s, true);
  async function wait(s: string) {
    for (let i = 0; i < 100; i++) {
      if (await script<boolean>(s)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }
  const click = (label: string) =>
    script<boolean>(
      `(()=>{const b=[...document.querySelectorAll('button,[role=tab]')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&b.getClientRects().length&&!b.disabled);if(!b)return false;b.click();return true;})()`,
    );
  const assert = (name: string, value: boolean) => {
    checks[name] = value;
    if (!value) throw Error(name);
  };
  async function capture(name: string) {
    await new Promise((r) => setTimeout(r, 300)); // let the change paint
    // A window covered by another app is not painting, so the first request
    // can fail with UnknownVizError; asking wakes it. One retry, no more.
    const image = await window.webContents.capturePage().catch(async () => {
      await new Promise((r) => setTimeout(r, 700));
      return window.webContents.capturePage();
    });
    const bytes = image.toPNG();
    writeFileSync(join(fixture, name + ".png"), bytes);
    evidence[name] = {
      ...image.getSize(),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  }
  try {
    assert(
      "typedBridge",
      await wait(
        `typeof window.podsProjects?.core==='function' && typeof window.require==='undefined'`,
      ),
    );
    const roots = await api.list();
    if (!roots.ok) throw Error(roots.error.message);
    let project = roots.result.find((p) => p.name === "Captions");
    if (!project) {
      const chosen = await api.choose(async () =>
        join(fixture, "repositories/Captions"),
      );
      if (!chosen.ok || !chosen.result) throw Error("fixture choose");
      const created = await api.register(chosen.result.token);
      if (!created.ok) throw Error(created.error.message);
      project = created.result;
    }
    const p = await api.propose(
      project.id,
      "Fix the disposable math addition bug in src/math.ts",
      randomUUID(),
    );
    if (!p.ok) throw Error(p.error.message);
    const confirmed = await api.decideProposal(
      project.id,
      p.result.proposalId,
      p.result.digest,
      "confirm",
      randomUUID(),
    );
    if (!confirmed.ok || !confirmed.result.session || !confirmed.result.goal)
      throw Error("fixture confirm");
    const session = confirmed.result.session,
      goal = confirmed.result.goal;
    const staffed = await api.staffPlan(
      project.id,
      session.id,
      goal.goalId,
      goal.revision,
      [
        { role: "backend", path: "src/math.ts", access: "write" },
        { role: "reviewer", path: "src/math.ts", access: "read" },
      ],
    );
    assert(
      "staffedDependentPlan",
      staffed.ok && staffed.result.plan.tasks.length === 2,
    );
    if (!staffed.ok) throw Error(staffed.error.message);
    const core = (operation: string, input: object = {}) =>
      api.core({ projectId: project!.id, operation, input } as never);
    const built = await core("atlas.build");
    assert("realSourceMap", built.ok);
    const proposed = await core("atlas.propose", {
      idempotencyKey: randomUUID(),
      entry: {
        type: "route",
        title: "Correct addition",
        summary:
          "Inspect the math function and run the independent addition check",
        anchors: [{ path: "src/math.ts", symbol: "add" }],
      },
    });
    assert("realCandidateRoute", proposed.ok);
    if (proposed.ok) {
      const route = proposed.result as Record<string, unknown>;
      const approved = await core("memory.decide", {
        scope: { kind: "project", projectId: project.id },
        memoryId: route.memoryId,
        revision: route.revision,
        digest: route.digest,
        decision: "approved",
      });
      assert("approvedExactRoute", approved.ok);
    }
    window.webContents.reload();
    assert(
      "projectVisible",
      await wait(
        `document.querySelector('.project-cards')?.innerText.includes('Captions')===true`,
      ),
    );
    assert(
      "openProject",
      await script<boolean>(
        `(()=>{const b=[...document.querySelectorAll('.project-cards button')].find(b=>b.textContent.startsWith('Captions'));if(!b)return false;b.click();return true;})()`,
      ),
    );
    assert(
      "sessionVisible",
      await wait(
        `document.querySelector('.session-rows')?.innerText.includes(${JSON.stringify(session.title)})===true`,
      ),
    );
    assert(
      "openSession",
      await script<boolean>(
        `(()=>{const row=[...document.querySelectorAll('.session-rows button')].find(b=>b.textContent.includes(${JSON.stringify(session.title)}));if(!row)return false;row.click();return true;})()`,
      ),
    );
    assert(
      "sessionWorkspace",
      await wait(`!!document.querySelector('.session-workspace')`),
    );
    // Agent management is a dialog opened from the Team screen.
    // Opening a Session reads its records one command at a time, so on a busy
    // machine the team takes longer than a single ten second wait to appear.
    const teamShown = async () => {
      for (let i = 0; i < 3; i++)
        if (await wait(`document.body.innerText.includes('Add agents')`))
          return true;
      return false;
    };
    assert(
      "agentsTab",
      (await click("Team")) &&
        (await teamShown()) &&
        (await click("Add agents")),
    );
    assert(
      "agentsLoadingSettled",
      await wait(`document.body.innerText.includes('No project agents')`),
    );
    assert(
      "unavailableCapabilitiesHonest",
      await wait(`document.body.innerText.includes('Host: unavailable')`),
    );
    await capture("core-agents");
    assert("teamTab", (await click("Close")) && (await click("Team")));
    assert(
      "teamPlanCurrent",
      await wait(
        `document.body.innerText.includes('src/math.ts')||document.body.innerText.includes('Current plan')`,
      ),
    );
    await capture("core-team");
    // Consent to run the team is a decision in the conversation.
    await click("Conversation");
    assert(
      "teamConsentExplicit",
      await script<boolean>(
        `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Run ready tasks');return !!b&&b.disabled;})()`,
      ),
    );
    await capture("core-conversation");
    assert("memoryTab", await click("Memory"));
    assert("mapSection", await click("Map"));
    assert(
      "atlasSnapshot",
      await wait(`document.body.innerText.includes('Current topology')`),
    );
    assert(
      "mapPlace",
      await wait(`document.body.innerText.includes('src/math.ts')`),
    );
    await capture("core-memory");
    assert("knowledgeTab", await click("Knowledge records"));
    assert(
      "knowledgeScope",
      await wait(`document.body.innerText.includes('Shared knowledge')`),
    );
    await capture("core-knowledge");
    window.setSize(1280, 800);
    assert(
      "minimumWidth",
      await script<boolean>(
        `document.documentElement.scrollWidth<=window.innerWidth`,
      ),
    );
    // MAC-07: Close window must leave the app and its work running.
    window.close();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert(
      "closeKeepsAppRunning",
      !window.isDestroyed() && !window.isVisible(),
    );
    window.show();
    assert(
      "buildStable",
      fingerprintDesktopBuild(desktop).sha256 === build.sha256,
    );
    evidence.projectId = project.id;
    evidence.sessionId = session.id;
    evidence.planRevision = staffed.result.plan.revision;
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  }
  const passed = !failure && Object.values(checks).every(Boolean);
  writeFileSync(
    join(fixture, "core-smoke.json"),
    JSON.stringify(
      {
        passed,
        checks,
        failure,
        desktopBuild: build,
        evidence,
        liveProviders: false,
        nativePicker: false,
        voiceOver: false,
      },
      null,
      2,
    ),
  );
  console.log(`Core native evidence: ${fixture}/core-smoke.json`);
  if (failure) console.error(`Core native failure: ${failure}`);
  return passed;
}
