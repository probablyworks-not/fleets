import assert from "node:assert/strict";
import { test } from "node:test";
import { Tooltip as GoalTooltip } from "@base-ui/react/tooltip";
import {
  ResizableSplit,
  parseSplitLayout,
} from "../src/renderer/components/resizable";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelPanel } from "../src/renderer/components/model-picker";
import { preferred } from "../src/renderer/components/conductor-chat";
import { modelName, newestFirst } from "../src/renderer/model-names";
import { Markdown } from "../src/renderer/components/markdown";
import { Button, Icon } from "../src/renderer/components/primitives";
import {
  InputField,
  CheckboxList,
  SearchInput,
  TextareaField,
} from "../src/renderer/components/forms";
import {
  Card,
  DataTable,
  EmptyState,
  Skeleton,
} from "../src/renderer/components/surfaces";
import {
  SegmentedControl,
  PanelTabs,
  Disclosure,
  closePanelTab,
  SidebarNav,
} from "../src/renderer/components/navigation";

test("button loading preserves its content box and disables the action", () => {
  const markup = renderToStaticMarkup(<Button loading>Save</Button>);
  assert.match(markup, /aria-busy="true"/);
  assert.match(markup, /disabled=""/);
  assert.match(markup, /button-content loading[^>]*>Save</);
  assert.match(markup, /button-spinner/);
});
test("fields have associated labels and error descriptions", () => {
  for (const markup of [
    renderToStaticMarkup(<InputField label="Name" error="Required" />),
    renderToStaticMarkup(<SearchInput label="Search" error="Required" />),
    renderToStaticMarkup(
      <TextareaField label="Description" error="Required" />,
    ),
  ]) {
    const id = markup.match(/<label for="([^"]+)"/)?.[1];
    assert.ok(id);
    assert.ok(markup.includes(`id="${id}"`));
    assert.ok(markup.includes(`aria-describedby="${id}-error"`));
    assert.ok(markup.includes(`id="${id}-error"`));
    assert.match(markup, /aria-invalid="true"/);
  }
});
test("clickable card is one button and table has an accessible caption", () => {
  const card = renderToStaticMarkup(
    <Card title="Choose" selected onClick={() => {}}>
      Fixture
    </Card>,
  );
  assert.equal((card.match(/<button\b/g) || []).length, 1);
  assert.match(card, /aria-pressed="true"/);
  const table = renderToStaticMarkup(
    <DataTable
      label="Fixtures"
      rows={[{ id: "R1" }]}
      rowKey={(r) => r.id}
      columns={[{ id: "id", label: "ID", cell: (r) => r.id }]}
    />,
  );
  assert.match(table, /<caption class="sr-only">Fixtures<\/caption>/);
  assert.match(table, /<th[^>]*scope="col"/);
  assert.match(table, /R1/);
});
test("navigation reports selected state and loading/empty states have separate semantics", () => {
  const nav = renderToStaticMarkup(
    <SidebarNav
      label="Catalogue"
      items={[
        { id: "one", title: "One" },
        { id: "two", title: "Two" },
      ]}
      activeId="two"
    />,
  );
  assert.equal((nav.match(/aria-current="location"/g) || []).length, 1);
  assert.match(nav, /<a\b[^>]*href="#two"[^>]*aria-current="location"/);
  const segmented = renderToStaticMarkup(
    <SegmentedControl
      label="Filter"
      value="one"
      onChange={() => {}}
      items={[
        { value: "one", label: "One" },
        { value: "two", label: "Two", disabled: true },
      ]}
    />,
  );
  assert.match(segmented, /aria-pressed="true"/);
  assert.match(segmented, /disabled=""/);
  assert.match(
    renderToStaticMarkup(<Skeleton label="Loading list" />),
    /role="status" aria-label="Loading list"/,
  );
  assert.match(
    renderToStaticMarkup(
      <EmptyState title="No items" description="Empty fixture" />,
    ),
    /No items/,
  );
  assert.match(
    renderToStaticMarkup(<Icon name="check" />),
    /aria-hidden="true"/,
  );
});

test("button classes do not collide with Tailwind size or outline utilities", () => {
  for (const size of [20, 24, 28] as const) {
    const markup = renderToStaticMarkup(
      <Button size={size} variant="outline">
        Save
      </Button>,
    );
    const classes = markup.match(/class="([^"]+)"/)?.[1]?.split(/\s+/) ?? [];
    assert.ok(!classes.includes(`size-${size}`));
    assert.ok(!classes.includes("outline"));
    assert.ok(classes.includes(`pods-size-${size}`));
    assert.ok(classes.includes("pods-variant-outline"));
  }
});

test("panel tab closure selects an adjacent tab or the empty state", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(closePanelTab(items, "b", "b"), {
    items: [items[0], items[2]],
    activeId: "c",
  });
  assert.deepEqual(closePanelTab(items, "c", "c"), {
    items: [items[0], items[1]],
    activeId: "b",
  });
  assert.equal(closePanelTab(items, "b", "a").activeId, "b");
  assert.deepEqual(closePanelTab([items[0]], "a", "a"), {
    items: [],
    activeId: null,
  });
  const markup = renderToStaticMarkup(
    <PanelTabs
      label="Documents"
      activeId="a"
      items={[{ id: "a", label: "A.md", content: "Document" }]}
      onChange={() => {}}
      onClose={() => {}}
    />,
  );
  assert.match(markup, /role="tab"/);
  assert.match(markup, /aria-label="Close A.md \(Delete\)"/);
  assert.equal((markup.match(/<button\b/g) || []).length, 2);
  assert.match(
    renderToStaticMarkup(
      <PanelTabs
        label="Documents"
        activeId={null}
        items={[]}
        onChange={() => {}}
        onClose={() => {}}
      />,
    ),
    /role="status"[^>]*>No tabs open/,
  );
});
test("checkbox list names its group and each independent choice", () => {
  const markup = renderToStaticMarkup(
    <CheckboxList
      label="Attachments"
      items={[
        { id: "a", label: "Files" },
        { id: "b", label: "Logs", disabled: true },
      ]}
      values={["a"]}
      onChange={() => {}}
    />,
  );
  assert.match(markup, /<legend>Attachments<\/legend>/);
  assert.match(markup, /aria-label="Files"/);
  assert.match(markup, /aria-label="Logs"/);
  assert.match(markup, /aria-checked="true"/);
  assert.match(markup, /aria-disabled="true"/);
});

test("reviewed registry adapters render stable component slots", () => {
  const button = renderToStaticMarkup(<Button>Save</Button>);
  assert.match(button, /data-slot="button"/);
  assert.match(
    renderToStaticMarkup(<InputField label="Name" />),
    /data-slot="input"/,
  );
  assert.match(
    renderToStaticMarkup(<TextareaField label="Description" />),
    /data-slot="textarea"/,
  );
  assert.match(
    renderToStaticMarkup(<Card title="Fixture">Test</Card>),
    /data-slot="card"/,
  );
  assert.match(renderToStaticMarkup(<Skeleton />), /data-slot="skeleton"/);
  assert.match(
    renderToStaticMarkup(
      <Disclosure label="Files" defaultOpen>
        Fixture
      </Disclosure>,
    ),
    /data-slot="collapsible-trigger"/,
  );
  assert.match(
    renderToStaticMarkup(
      <DataTable
        label="Rows"
        rows={[{ id: "1" }]}
        rowKey={(r) => r.id}
        columns={[{ id: "id", label: "ID", cell: (r) => r.id }]}
      />,
    ),
    /data-slot="table-cell"/,
  );
});

test("resizable panels have a bounded persisted layout and identifiable controls", () => {
  for (const raw of [
    null,
    "bad",
    "{}",
    '{"right":99,"expanded":40}',
    '{"right":0,"expanded":0}',
    '{"right":"40","expanded":40}',
  ]) {
    assert.deepEqual(parseSplitLayout(raw), { right: 40, expanded: 40 });
  }
  assert.deepEqual(parseSplitLayout('{"right":0,"expanded":35}'), {
    right: 0,
    expanded: 35,
  });
  assert.deepEqual(parseSplitLayout('{"right":45,"expanded":45}'), {
    right: 45,
    expanded: 45,
  });
  const markup = renderToStaticMarkup(
    <ResizableSplit
      id="test-split"
      label="Documents"
      primary="Workspace"
      secondary="Document"
    />,
  );
  assert.match(markup, /data-slot="resizable-panel-group"/);
  assert.match(markup, /data-slot="resizable-handle"/);
  assert.match(markup, /aria-label="Documents divider"/);
  assert.match(markup, /<button\b[^>]*data-resize-toggle="test-split"/);
  assert.match(markup, /aria-controls="test-split-secondary"/);
  assert.match(markup, /aria-expanded="true"/);
});

test("sidebar exposes controlled expansion and hides navigation in the collapsed rail", () => {
  const render = (collapsed: boolean) =>
    renderToStaticMarkup(
      <SidebarNav
        label="Catalogue"
        items={[{ id: "one", title: "One" }]}
        activeId="one"
        collapsed={collapsed}
        onCollapsedChange={() => {}}
      />,
    );
  const expanded = render(false);
  const collapsed = render(true);
  assert.match(expanded, /data-slot="sidebar" data-state="expanded"/);
  assert.match(
    expanded,
    /data-sidebar-action="toggle"[^>]*aria-label="Collapse sidebar"[^>]*aria-expanded="true"/,
  );
  assert.doesNotMatch(expanded, /data-sidebar-action="peek"/);
  assert.match(collapsed, /data-slot="sidebar" data-state="collapsed"/);
  assert.match(
    collapsed,
    /data-sidebar-action="toggle"[^>]*aria-label="Expand sidebar"[^>]*aria-expanded="false"/,
  );
  assert.match(
    collapsed,
    /data-sidebar-action="peek"[^>]*aria-label="Peek sidebar"/,
  );
  assert.match(collapsed, /<div[^>]*hidden=""[^>]*data-slot="sidebar-content"/);
});

// UI-2 presentation-only models; all sample content lives only in this test.
import {
  GoalComposer,
  RoutingCard,
  PlanStepper,
  ContractApproval,
  DocumentViewer,
  SessionWorkspace,
  ConductorWorkspace,
} from "../src/renderer/components/goal-workspace";

test("goal composer retains a local draft but exposes no enabled send", () => {
  const markup = renderToStaticMarkup(
    <GoalComposer
      context="Conductor"
      value="Draft a goal"
      onChange={() => {}}
    />,
  );
  assert.match(markup, /Draft a goal/);
  assert.match(
    markup,
    /<button[^>]*disabled=""[^>]*aria-label="Send goal"|<button[^>]*aria-label="Send goal"[^>]*disabled=""/,
  );
  assert.match(markup, /not connected/);
  assert.doesNotMatch(markup, /<form/);
});

test("routing card labels unknown scope and impact and disables both confirmations", () => {
  const markup = renderToStaticMarkup(<RoutingCard />);
  assert.equal((markup.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
  assert.match(markup, /Matched scope/);
  assert.match(markup, /Impact on contract/);
  assert.equal((markup.match(/Not reported/g) ?? []).length, 2);
  const stale = renderToStaticMarkup(
    <RoutingCard
      proposal={{
        target: "Test target",
        explanation: "Fixture only",
        matchedScope: ["src/**"],
        contractImpact: "Test impact",
        stale: true,
      }}
    />,
  );
  assert.match(stale, /Proposal is stale/);
  assert.equal((stale.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
});

test("plan distinguishes unavailable records and a reported empty plan", () => {
  assert.match(renderToStaticMarkup(<PlanStepper />), /Plan.*Unavailable/);
  assert.doesNotMatch(renderToStaticMarkup(<PlanStepper />), /0 steps/);
  assert.match(renderToStaticMarkup(<PlanStepper steps={[]} />), /0 steps/);
  assert.match(
    renderToStaticMarkup(
      <PlanStepper
        steps={[
          {
            id: "test",
            title: "Test step",
            state: "Waiting",
            scope: ["src/a"],
            checks: ["Test check"],
          },
        ]}
      />,
    ),
    /aria-expanded="false"/,
  );
});

test("contract decisions are disabled and revision and digest are never fabricated", () => {
  const missing = renderToStaticMarkup(<ContractApproval />);
  assert.equal((missing.match(/Not reported/g) ?? []).length, 2);
  assert.equal((missing.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
  const stale = renderToStaticMarkup(
    <ContractApproval
      contract={{ revision: "2", digest: "fixture-digest", state: "Stale" }}
    />,
  );
  assert.match(stale, /fixture-digest/);
  assert.match(stale, /This revision is stale/);
  assert.equal((stale.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
});

test("document viewer escapes untrusted text and does not fabricate a file", () => {
  const missing = renderToStaticMarkup(
    <GoalTooltip.Provider>
      <DocumentViewer onClose={() => {}} />
    </GoalTooltip.Provider>,
  );
  assert.match(missing, /Documents unavailable/);
  const text = renderToStaticMarkup(
    <GoalTooltip.Provider>
      <DocumentViewer
        document={{
          title: "Fixture",
          revision: "1",
          text: "<script>alert(1)</script>",
        }}
        onClose={() => {}}
      />
    </GoalTooltip.Provider>,
  );
  assert.match(text, /&lt;script&gt;/);
  assert.doesNotMatch(text, /<script>/);
});
test("Session and Conductor shells show actual input identity, not simulated results", () => {
  const session = renderToStaticMarkup(
    <SessionWorkspace
      session={{
        id: "fixture-id",
        title: "Actual Session title",
        status: "canceled",
        changedAt: "",
      }}
      draft=""
      onDraftChange={() => {}}
    />,
  );
  assert.match(session, /Actual Session title/);
  assert.match(session, /Canceled/);
  assert.match(session, /Conversation history is unavailable/);
  assert.doesNotMatch(session, /verified/);
  const conductor = renderToStaticMarkup(
    <GoalTooltip.Provider>
      <ConductorWorkspace
        project={{ id: "fixture", name: "Actual project title", dirty: null }}
        draft=""
        onDraftChange={() => {}}
        onClose={() => {}}
      />
    </GoalTooltip.Provider>,
  );
  assert.match(conductor, /Actual project title/);
  assert.match(conductor, /Conductor unavailable/);
});

test("connected conductor only enables a nonblank draft and explicit digest-bound review", () => {
  const actions = {
    propose: () => {},
    refresh: () => {},
    decide: () => {},
    reset: () => {},
    openSession: () => {},
  };
  const project = { id: "fixture-id", name: "Fixture project", dirty: null };
  const render = (
    draft: string,
    flow: Parameters<typeof ConductorWorkspace>[0]["flow"],
  ) =>
    renderToStaticMarkup(
      <GoalTooltip.Provider>
        <ConductorWorkspace
          project={project}
          draft={draft}
          onDraftChange={() => {}}
          onClose={() => {}}
          flow={flow}
          actions={actions}
        />
      </GoalTooltip.Provider>,
    );
  const idle = render("Real local draft", {});
  assert.match(idle, /Fixture routing only/);
  assert.doesNotMatch(idle, /Conductor unavailable/);
  const send = idle.match(/<button[^>]*aria-label="Send goal"[^>]*>/)?.[0];
  assert.ok(send);
  assert.doesNotMatch(send, /disabled=""/);
  const p = {
    schemaVersion: 2 as const,
    contextId: null,
    contextDigest: null,
    restatedIntent: null,
    questions: [],
    needsHuman: false,
    advice: null,
    refusals: [],
    proposalId: "proposal",
    digest: "a".repeat(64),
    projectId: project.id,
    state: "open" as const,
    title: "Fixture title",
    intent: "Real local draft",
    recommendation: "create" as const,
    targetSeshId: null,
    targetSeshVersion: null,
    reason: "No matching Session",
    confirmable: true,
    blockedReason: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
    candidates: [],
    assumptions: [],
    risks: ["Lexical only"],
  };
  const proposed = render("Real local draft", { proposal: p });
  assert.match(proposed, /Proposal digest/);
  assert.match(proposed, /Lexical only/);
  assert.match(proposed, /Create Session/);
  assert.match(proposed, /readonly=""/i);
  assert.match(proposed, /No model advice was supplied/);
  const advised = render("Real local draft", {
    proposal: {
      ...p,
      needsHuman: true,
      contextId: "context-id",
      contextDigest: "b".repeat(64),
      restatedIntent: "Advisor wording",
      questions: ["Which scope?"],
      advice: {
        model: "test advisor",
        effort: "none",
        promptDigest: "c".repeat(64),
        citations: ["memory-ref"],
      },
      refusals: [{ ordinal: 1, axis: "scope", detail: "Widening refused" }],
    },
  });
  assert.match(
    advised,
    /Suggested interpretation \(not recorded as the goal\)/,
  );
  assert.match(advised, /Human review required/);
  assert.match(advised, /Which scope\?/);
  assert.match(advised, /Widening refused/);
  assert.match(advised, /Real local draft/);
  const stale = render("Real local draft", {
    proposal: p,
    error: { code: "stale_revision", message: "Changed" },
  });
  assert.match(stale, /Revise goal/);
  assert.match(stale, /stale_revision/);
  const uncertain = render("Real local draft", {
    proposal: p,
    error: { code: "backend_unavailable", message: "Unknown result" },
    decisionAttempt: { key: "same", decision: "confirm" },
  });
  assert.match(uncertain, /Retry confirmation/);
  assert.doesNotMatch(uncertain, /Revise goal/);
});

test("connected acceptance only enables exact draft decisions, not approved or stale records", () => {
  const digest = "a".repeat(64);
  const draft = renderToStaticMarkup(
    <ContractApproval
      contract={{ revision: "1", digest, state: "Draft" }}
      onDecide={() => {}}
    />,
  );
  assert.match(draft, new RegExp(digest));
  assert.doesNotMatch(draft, /<button[^>]*disabled/);
  for (const state of ["Approved", "Declined", "Stale"] as const) {
    const html = renderToStaticMarkup(
      <ContractApproval
        contract={{ revision: "1", digest, state }}
        onDecide={() => {}}
      />,
    );
    assert.equal((html.match(/<button[^>]*disabled/g) || []).length, 2);
  }
});

import { LaunchReview } from "../src/renderer/components/execution-workspace";
import type { PreparedLaunch } from "../src/host/execution.mts";
test("native launch review binds visible scope/digest and requires explicit consent, with hostile prompt text escaped", () => {
  const prepared: PreparedLaunch = {
    digest: "d".repeat(64),
    launch: {
      version: 1,
      projectId: "project",
      seshId: "session",
      planRevision: 1,
      taskId: "read",
      runKey: "run",
      instanceId: "actual-instance",
      model: "actual-model",
      effort: "medium",
      timeoutMinutes: 2,
      repositoryRoot: "/fixture",
      baseCommit: "a".repeat(40),
      worktreePath: "/isolated/worktree",
      branch: "fixture",
      writeScope: [],
      prompt: "<script>not executed</script>",
      maxProviderTurns: 2,
      runtimeMode: "approval-required",
    },
  };
  const render = (consent: boolean, pending = false) =>
    renderToStaticMarkup(
      <LaunchReview
        prepared={prepared}
        consent={consent}
        pending={pending}
        onConsent={() => {}}
        onStart={() => {}}
      />,
    );
  const initial = render(false);
  assert.match(initial, /d{64}/);
  assert.match(initial, /Read-only/);
  assert.match(initial, /actual-instance/);
  assert.match(
    initial,
    /<button[^>]*disabled[^>]*>[\s\S]*Start approved launch/,
  );
  assert.doesNotMatch(initial, /<script>/);
  const approved = render(true);
  assert.doesNotMatch(approved, /<button[^>]*disabled/);
  assert.match(render(true, true), /<button[^>]*disabled/);
});

import {
  TaskStateList,
  RecordDetails,
} from "../src/renderer/components/core-workspace";
import {
  AtlasWorkspace,
  MemoryWorkspace,
} from "../src/renderer/components/memory-workspace";
import { AdviceWorkspace } from "../src/renderer/components/advice-workspace";
const coreConnection = {
  projectId: "11111111-1111-1111-1111-111111111111",
  sessionId: "22222222-2222-2222-2222-222222222222",
  run: async <T,>(): Promise<
    import("../src/host/projects-fixture.mts").Result<T>
  > => ({
    ok: false,
    error: { code: "fixture", message: "SSR fixture: no transport" },
  }),
};
test("core team projection distinguishes pending dependencies, current failures and repair counts without claiming completion", () => {
  const html = renderToStaticMarkup(
    <TaskStateList
      tasks={[
        {
          taskId: "write",
          role: "backend",
          agentId: "Ada",
          state: "check_failed",
          dependsOn: [],
          runKeys: ["run-1"],
          repairs: 1,
        },
        {
          taskId: "review",
          role: "reviewer",
          agentId: "Lin",
          state: "pending",
          dependsOn: ["write"],
          runKeys: [],
          repairs: 0,
        },
      ]}
      onSelectRun={() => {}}
    />,
  );
  assert.match(html, /check_failed/);
  assert.match(html, /pending/);
  assert.match(html, /dependencies write/);
  assert.match(html, /Inspect run run-1/);
  assert.doesNotMatch(html, /Done|Verified/);
});
test("memory workspace preserves Map, Knowledge and Context delivery navigation and exposes unsupported topology", () => {
  // Memory opens on Files (F2.7), so the map's own text is read from its view.
  const html =
    renderToStaticMarkup(<MemoryWorkspace connection={coreConnection} />) +
    renderToStaticMarkup(<AtlasWorkspace connection={coreConnection} />);
  for (const label of [
    "Files",
    "Learnings",
    "Instructions",
    "Map",
    "Knowledge",
    "Context delivery",
    "calls, data access",
    "source",
    "Build source map",
  ])
    assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /3 new facts|100%|Verified/);
});
test("untrusted agent and source text stays inert and advice requires explicit provider consent", () => {
  const html = renderToStaticMarkup(
    <RecordDetails
      value={{ body: '<img src=x onerror="bad()">', state: "uncertain" }}
    />,
  );
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img/);
  const advice = renderToStaticMarkup(
    <AdviceWorkspace connection={coreConnection} intent="Fix the fixture" />,
  );
  assert.match(advice, /separate, consented provider turn/);
  assert.match(advice, /Prepare advice and context/);
  assert.doesNotMatch(advice, /Start advisor/);
});

test("agent markdown is drawn as structure, never as HTML or links", () => {
  const markup = renderToStaticMarkup(
    <Markdown
      text={[
        "## Next milestones",
        "The next milestones are:",
        "**M12 - History mining** – passive capture.",
        "",
        "1. Scan `history.ts`",
        "2. Filter domains",
        "   - Gmail",
        "",
        "| Item | State |",
        "| --- | --- |",
        "| M13 | *planned* |",
        "",
        "```ts",
        "const a = **not bold**;",
        "```",
        "<img src=x onerror=alert(1)> [site](https://example.com) ![p](https://example.com/p.png)",
        "Read src/**/*.ts and tests/**/*.ts in my_file_name.ts.",
      ].join("\n")}
    />,
  );
  assert.match(markup, /<h4>Next milestones<\/h4>/);
  assert.match(markup, /<strong>M12 - History mining<\/strong>/);
  assert.match(markup, /<ol start="1"><li><p>Scan <code>history\.ts<\/code>/);
  assert.match(markup, /<ul><li><p>Gmail<\/p><\/li><\/ul>/);
  assert.match(markup, /<td><em>planned<\/em><\/td>/);
  assert.match(markup, /<code>const a = \*\*not bold\*\*;<\/code>/);
  assert.match(markup, /&lt;img src=x/);
  assert.match(
    markup,
    /src\/\*\*\/\*\.ts and tests\/\*\*\/\*\.ts in my_file_name/,
  );
  assert.doesNotMatch(markup, /<img|<a |href=/);
});
test("unfinished and deeply nested markdown stays readable", () => {
  const open = renderToStaticMarkup(<Markdown text={"**half\n```\nrest"} />);
  assert.match(open, /\*\*half/);
  assert.match(open, /<code>rest<\/code>/);
  const deep = renderToStaticMarkup(
    <Markdown text={`${">".repeat(5000)} end`} />,
  );
  assert.equal((deep.match(/<blockquote>/g) || []).length, 6);
  assert.match(deep, /end/);
});

const pickerProviders = [
  {
    instanceId: "claudeAgent",
    provider: "claude",
    // The host reports models in A to Z order.
    models: ["claude-opus-4-5", "claude-opus-5-6", "claude-sonnet-5-6"],
    launchable: true,
  },
  {
    instanceId: "codex",
    provider: "codex",
    models: [],
    auth: "unauthenticated",
    launchable: false,
  },
];
const panel = (initialTab: string) =>
  renderToStaticMarkup(
    <ModelPanel
      capabilities={{
        host: "ready",
        efforts: ["low", "medium", "high"],
        providers: pickerProviders,
        codexSignIn: { codexHome: "/tmp/codex-home" },
      }}
      value={"claudeAgent\nclaude-opus-5-6"}
      effort="medium"
      initialTab={initialTab}
      onChoose={() => {}}
      onEffort={() => {}}
      onRefresh={() => {}}
      refreshing={false}
    />,
  );

test("UI-BUG-089 the Conductor defaults to the newest Opus", () => {
  assert.equal(preferred(pickerProviders), "claudeAgent\nclaude-opus-5-6");
});
test("model slugs read as names, newest version first", () => {
  assert.equal(modelName("claude-opus-5-6"), "Opus 5.6");
  assert.equal(modelName("claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(modelName("gpt-5.5-codex"), "GPT-5.5 Codex");
  assert.equal(modelName("something-else"), "something-else");
  assert.deepEqual(
    ["claude-sonnet-5-6", "claude-opus-5", "claude-opus-5-6"].toSorted(
      newestFirst,
    ),
    ["claude-opus-5-6", "claude-sonnet-5-6", "claude-opus-5"],
  );
});
test("model panel offers only the effort levels the host reports", () => {
  const markup = panel("claude");
  const disabled = [...markup.matchAll(/<input[^>]*name="mp-effort"[^>]*>/g)]
    .filter(([input]) => input.includes('disabled=""'))
    .map(([input]) => input.match(/value="(\w+)"/)?.[1]);
  assert.deepEqual(disabled, ["xhigh", "max"]);
  assert.match(markup, /Extra and Max are not available/);
  assert.match(markup, /role="switch"[^>]*disabled=""/);
});
test("model panel explains the Codex sign-in and asks for no API key", () => {
  const markup = panel("codex");
  assert.match(markup, /Sign in to see Codex models/);
  assert.match(markup, /CODEX_HOME=&quot;\/tmp\/codex-home&quot; codex login/);
  assert.match(markup, /No API key/);
  assert.doesNotMatch(markup, /<input[^>]*type="password"/);
});
