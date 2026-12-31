import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Icon } from "./components/primitives";
import { TabSet } from "./components/navigation";
import { createSerialQueue, folderDropError } from "./interaction-contract";
import { Modal, ToastHost, notifyInfo } from "./components/overlays";
import { EmptyState, Skeleton } from "./components/surfaces";
import { SessionSidebar } from "./components/session-sidebar";
import {
  Home,
  ProjectRuns,
  SessionBoard,
  useTeamRecords,
} from "./components/project-pages";
import { MemoryWorkspace } from "./components/memory-workspace";
import type { ContractConnection } from "./components/contract-workspace";
import { record } from "./components/core-workspace";
import { readTeam } from "./session-records";
import {
  AgentForm,
  AgentPage,
  AgentRoster,
  type AgentView,
} from "./components/agents-pages";
import { ConductorChat } from "./components/conductor-chat";
import {
  ConductorWorkspace,
  SessionWorkspace,
  type ConductorFlow,
} from "./components/goal-workspace";
import type {
  ProjectsAPI,
  ProjectView,
  SessionView,
  GoalView,
  Selection,
  Result,
} from "../host/projects-fixture.mts";
import "./styles.css";
import "./projects.css";
import "./goal-workspace.css";

declare global {
  interface Window {
    podsProjects?: ProjectsAPI;
  }
}
const unavailable = {
  code: "backend_unavailable",
  message: "Could not read the fixture. Try again.",
};
const none: readonly SessionView[] = [];
async function request<T>(
  action: () => Promise<Result<T>> | undefined,
): Promise<Result<T>> {
  try {
    return (await action()) ?? { ok: false, error: unavailable };
  } catch {
    return { ok: false, error: unavailable };
  }
}
function ProjectsApp() {
  const [workspace, setWorkspace] = useState<{
    persistent: boolean;
    saved: boolean;
    chat: boolean;
    commit: string | null;
    reason: string;
    native: boolean;
    statePath: string;
  }>();
  useEffect(() => {
    void window.podsProjects?.workspaceInfo().then((r) => {
      if (r.ok) setWorkspace(r.result);
    });
  }, []);
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [active, setActive] = useState<ProjectView>();
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string>();
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Selection>();
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string>();
  const [query, setQuery] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [projectTab, setProjectTab] = useState("session");
  const [agentView, setAgentView] = useState<AgentView>();
  const [summaries, setSummaries] = useState<
    Record<string, SessionView[] | null>
  >({});
  const [searchWanted, setSearchWanted] = useState(false);
  const searchBox = useRef<HTMLDivElement>(null);
  const [conductorOpen, setConductorOpen] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const conductorToggle = useRef<HTMLButtonElement>(null);
  const [selectedSession, setSelectedSession] = useState<SessionView>();
  const [goalRows, setGoalRows] = useState<GoalView[]>();
  const [goalIdentity, setGoalIdentity] = useState<string>();
  const [goalLoading, setGoalLoading] = useState(false);
  const [goalError, setGoalError] = useState<string>();
  const [goalRetry, setGoalRetry] = useState(0);
  // Drafts belong to the active project/Session and remain in renderer memory.
  // No draft is transmitted, persisted to the backend or inserted into a transcript.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [flows, setFlows] = useState<Record<string, ConductorFlow>>({});
  const flowBusy = useRef(new Set<string>());
  function updateFlow(projectId: string, patch: Partial<ConductorFlow>) {
    setFlows((previous) => ({
      ...previous,
      [projectId]: { ...previous[projectId], ...patch },
    }));
  }
  function resetFlow(projectId: string) {
    if (flowBusy.current.has(projectId)) return;
    setFlows((previous) => ({ ...previous, [projectId]: {} }));
  }
  async function proposeGoal(projectId: string) {
    const intent = drafts[`project:${projectId}`] ?? "",
      flow = flows[projectId] ?? {};
    if (
      !intent.trim() ||
      intent.length > 2000 ||
      flow.proposal ||
      flowBusy.current.has(projectId)
    )
      return;
    const key =
      flow.requestIntent === intent && flow.requestKey
        ? flow.requestKey
        : crypto.randomUUID();
    flowBusy.current.add(projectId);
    updateFlow(projectId, {
      pending: true,
      error: undefined,
      requestKey: key,
      requestIntent: intent,
    });
    try {
      const result = await queue.current.run(() =>
        request(() => window.podsProjects?.propose(projectId, intent, key)),
      );
      updateFlow(
        projectId,
        result.ok
          ? { proposal: result.result, error: undefined }
          : { error: result.error },
      );
    } finally {
      flowBusy.current.delete(projectId);
      updateFlow(projectId, { pending: false });
    }
  }
  async function refreshProposal(projectId: string) {
    const flow = flows[projectId],
      p = flow?.proposal;
    if (
      !p ||
      flow.receipt ||
      flow.decisionAttempt ||
      flowBusy.current.has(projectId)
    )
      return;
    flowBusy.current.add(projectId);
    updateFlow(projectId, { pending: true, error: undefined });
    try {
      const result = await queue.current.run(() =>
        request(() =>
          window.podsProjects?.getProposal(projectId, p.proposalId),
        ),
      );
      updateFlow(
        projectId,
        result.ok ? { proposal: result.result } : { error: result.error },
      );
    } finally {
      flowBusy.current.delete(projectId);
      updateFlow(projectId, { pending: false });
    }
  }
  async function decideGoal(projectId: string, decision: "confirm" | "cancel") {
    const flow = flows[projectId],
      p = flow?.proposal;
    if (!p || flow.receipt || flowBusy.current.has(projectId)) return;
    // Unknown response: repeat only the exact decision/key, never create a second action.
    if (
      flow.decisionAttempt &&
      flow.error?.code === "backend_unavailable" &&
      flow.decisionAttempt.decision !== decision
    )
      return;
    if (decision === "confirm" && !p.confirmable && !flow.decisionAttempt)
      return;
    const key =
      flow.decisionAttempt?.decision === decision
        ? flow.decisionAttempt.key
        : crypto.randomUUID();
    flowBusy.current.add(projectId);
    updateFlow(projectId, {
      pending: true,
      error: undefined,
      decisionAttempt: { key, decision },
    });
    try {
      const result = await queue.current.run(() =>
        request(() =>
          window.podsProjects?.decideProposal(
            projectId,
            p.proposalId,
            p.digest,
            decision,
            key,
          ),
        ),
      );
      updateFlow(
        projectId,
        result.ok
          ? { receipt: result.result, error: undefined }
          : { error: result.error },
      );
    } finally {
      flowBusy.current.delete(projectId);
      updateFlow(projectId, { pending: false });
    }
  }
  function writeDraft(key: string, value: string) {
    setDrafts((previous) => ({ ...previous, [key]: value }));
  }
  function returnToSessions() {
    setAgentView(undefined);
    setSidebarOpen(false);
    setConductorOpen(false);
    setSelectedSession(undefined);
    if (active) void loadSessions(active);
  }
  const sessionGeneration = useRef(0);
  const queue = useRef(createSerialQueue());
  useEffect(() => {
    const projectId = active?.id,
      sessionId = selectedSession?.id;
    setGoalIdentity(
      projectId && sessionId ? `${projectId}:${sessionId}` : undefined,
    );
    setGoalRows(undefined);
    setGoalError(undefined);
    setGoalLoading(!!projectId && !!sessionId);
    if (!projectId || !sessionId) return;
    let current = true;
    void queue.current
      .latest(
        () => current,
        () => request(() => window.podsProjects?.goals(projectId, sessionId)),
      )
      .then((result) => {
        if (!current || !result) return;
        if (result.ok) setGoalRows(result.result);
        else setGoalError(`${result.error.message} (${result.error.code})`);
        setGoalLoading(false);
      });
    return () => {
      current = false;
    };
  }, [active?.id, selectedSession?.id, goalRetry]);
  async function refresh() {
    setLoading(true);
    setError(undefined);
    const result = await queue.current.run(() =>
      request(() => window.podsProjects?.list()),
    );
    if (result.ok) setProjects(result.result);
    else setError(`${result.error.message} (${result.error.code})`);
    setLoading(false);
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function loadSessions(project: ProjectView, afterId?: string) {
    const generation = ++sessionGeneration.current;
    setSessionLoading(true);
    setSessionError(undefined);
    if (!afterId) {
      setSessions([]);
      setMore(false);
    }
    const result = await queue.current.latest(
      () => generation === sessionGeneration.current,
      () => request(() => window.podsProjects?.sessions(project.id, afterId)),
    );
    if (!result || generation !== sessionGeneration.current) return;
    if (result.ok) {
      setSessions((previous) =>
        afterId ? [...previous, ...result.result] : result.result,
      );
      setMore(result.result.length === 50);
    } else setSessionError(`${result.error.message} (${result.error.code})`);
    setSessionLoading(false);
  }
  /** A ticket the Conductor made, opened as its Session. */
  async function openTicket(project: ProjectView, seshId: string) {
    let after: string | undefined;
    for (let page = 0; page < 20; page++) {
      const result = await queue.current.run(() =>
        request(() => window.podsProjects?.sessions(project.id, after)),
      );
      if (!result.ok) return setSessionError(result.error.message);
      const session = result.result.find((entry) => entry.id === seshId);
      if (session) {
        setConductorOpen(false);
        setSelectedSession(session);
        return void loadSessions(project);
      }
      after = result.result.at(-1)?.id;
      if (result.result.length < 50) return;
    }
  }
  function showProject(project: ProjectView) {
    setConductorOpen(false);
    setSelectedSession(undefined);
    setActive(project);
    setAgentView(undefined);
    setProjectTab("session");
    setQuery("");
    void loadSessions(project);
  }
  function showSession(project: ProjectView, session: SessionView) {
    if (project.id !== active?.id) showProject(project);
    else setConductorOpen(false);
    setSidebarOpen(false);
    setAgentView(undefined);
    setSelectedSession(session);
  }
  function openAgents(view: AgentView) {
    setConductorOpen(false);
    setSidebarOpen(false);
    setSelectedSession(undefined);
    setAgentView(view);
  }
  function home() {
    setAgentView(undefined);
    setSidebarOpen(false);
    setConductorOpen(false);
    setSelectedSession(undefined);
    sessionGeneration.current++;
    setActive(undefined);
    setQuery("");
    setSessionLoading(false);
  }
  function discardSelection() {
    if (selected)
      void queue.current.run(() =>
        request(() => window.podsProjects?.discard(selected.token)),
      );
    setSelected(undefined);
  }
  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    discardSelection();
    setFormError(undefined);
  }
  async function selectFolder(
    action: () => Promise<Result<Selection | null>> | undefined,
  ) {
    setPending(true);
    setFormError(undefined);
    setSelected(undefined);
    const result = await queue.current.run(() => request(action));
    if (result.ok) setSelected(result.result ?? undefined);
    else setFormError(`${result.error.message} (${result.error.code})`);
    setPending(false);
  }
  async function register() {
    if (!selected || pending) return;
    setPending(true);
    setFormError(undefined);
    const result = await queue.current.run(() =>
      request(() => window.podsProjects?.register(selected.token)),
    );
    if (result.ok) {
      setOpen(false);
      setSelected(undefined);
      notifyInfo("Project registered");
      home();
      await refresh();
    } else setFormError(`${result.error.message} (${result.error.code})`);
    setPending(false);
  }
  useEffect(
    () =>
      window.podsProjects?.onMenu((action) => {
        if (pending || open) return;
        if (action === "home") home();
        else if (action === "new-project") changeOpen(true);
        else if (action === "toggle-sidebar")
          setSidebarOpen((value) => !!active && !value);
        else if (action === "search") {
          // Search lives on Home, so ⌘K goes there first.
          if (active) home();
          setSearchWanted(true);
        }
      }),
    [pending, open, selected, active],
  );
  useEffect(() => {
    if (!searchWanted || active) return;
    const input = searchBox.current?.querySelector("input");
    if (!input) return;
    input.focus();
    setSearchWanted(false);
  }, [searchWanted, active, projects.length, loading]);
  // Home says what is open in each project, from that project's own records.
  useEffect(() => {
    if (active) return;
    let current = true;
    void (async () => {
      for (const project of projects) {
        const result = await queue.current.latest(
          () => current,
          () => request(() => window.podsProjects?.sessions(project.id)),
        );
        if (!current) return;
        if (result)
          setSummaries((previous) => ({
            ...previous,
            [project.id]: result.ok
              ? result.result
              : (previous[project.id] ?? null),
          }));
      }
    })();
    return () => {
      current = false;
    };
  }, [active?.id, projects]);
  const onBoard =
    !!active && !selectedSession && !agentView && projectTab === "session";
  const teams = useTeamRecords(
    onBoard ? sessions : none,
    async (sessionId) => {
      const projectId = active?.id;
      if (!projectId) return;
      const read = (operation: "team.status" | "plan.heads") =>
        queue.current.run(() =>
          request(() =>
            window.podsProjects?.core({
              projectId,
              sessionId,
              operation,
              input: {},
            }),
          ),
        );
      const result = await read("team.status");
      if (!result.ok) return;
      const team = readTeam(record(result.result));
      // A run that names a plan revision is compared with the plan as it is.
      if (typeof team.planRevision !== "number") return team;
      const heads = await read("plan.heads");
      const revision = heads.ok
        ? record(record(heads.result).plan).revision
        : undefined;
      return typeof revision === "number"
        ? { ...team, currentPlanRevision: revision }
        : team;
    },
    active?.id ?? "",
  );
  const sessionBoard = active && (
    <section className="projects-section">
      {sessionLoading && !sessions.length ? (
        <Skeleton label="Loading Sessions" />
      ) : sessionError ? (
        <div role="alert" className="project-error">
          {sessionError}
          <Button onClick={() => void loadSessions(active)}>Retry</Button>
        </div>
      ) : !sessions.length ? (
        <EmptyState
          title="No sessions yet"
          description="Tell the Conductor the outcome you want to start one."
        />
      ) : (
        <>
          <SessionBoard
            sessions={sessions}
            teams={teams}
            onOpen={setSelectedSession}
          />
          {more && (
            <Button
              disabled={sessionLoading}
              onClick={() => void loadSessions(active, sessions.at(-1)?.id)}
            >
              Load more
            </Button>
          )}
        </>
      )}
    </section>
  );
  const projectConnection: ContractConnection | undefined = active && {
    projectId: active.id,
    sessionId: "",
    run: (action) => queue.current.run(() => action(window.podsProjects!)),
  };
  const projectPage = active && projectConnection && (
    <TabSet
      key={active.id}
      label="Project"
      defaultValue="session"
      value={projectTab}
      onValueChange={(tab) => {
        setProjectTab(tab);
        // A proposal covers the page; choosing a tab goes back to the page.
        // The proposal is kept and returns with the Conductor.
        if (flows[active.id]?.proposal || flows[active.id]?.receipt)
          setConductorOpen(false);
      }}
      renderList={(list) =>
        headerSlot ? createPortal(list, headerSlot) : list
      }
      items={[
        {
          id: "session",
          label: "Session",
          count: sessions.length
            ? sessions.filter((s) => s.status === "draft").length
            : undefined,
          content: sessionBoard,
        },
        {
          id: "runs",
          label: "Runs",
          content: (
            <section className="projects-section">
              <ProjectRuns
                connection={projectConnection}
                sessions={sessions}
                onOpen={setSelectedSession}
              />
            </section>
          ),
        },
        {
          id: "memory",
          label: "Memory",
          content: (
            <section className="projects-section">
              <MemoryWorkspace
                connection={projectConnection}
                sessions={sessions}
              />
            </section>
          ),
        },
      ]}
    />
  );
  return (
    <Tooltip.Provider>
      <div
        className="projects-shell"
        data-sidebar-state={sidebarOpen ? "expanded" : "collapsed"}
      >
        <header className="titlebar">
          {!selectedSession && (
            <nav className="crumbs" aria-label="Breadcrumb">
              {active ? (
                <>
                  <button
                    type="button"
                    className="crumb"
                    data-crumb="home"
                    onClick={home}
                  >
                    Home
                  </button>
                  <span className="crumb-sep" aria-hidden="true">
                    /
                  </span>
                  {agentView ? (
                    <>
                      <button
                        type="button"
                        className="crumb"
                        data-crumb="project"
                        onClick={returnToSessions}
                      >
                        {active.name}
                      </button>
                      <span className="crumb-sep" aria-hidden="true">
                        /
                      </span>
                      {agentView.page === "roster" ? (
                        <h1>Agents</h1>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="crumb"
                            onClick={() => openAgents({ page: "roster" })}
                          >
                            Agents
                          </button>
                          <span className="crumb-sep" aria-hidden="true">
                            /
                          </span>
                          <h1>
                            {agentView.page === "new"
                              ? "New agent"
                              : (agentView.name ?? "Profile")}
                          </h1>
                        </>
                      )}
                    </>
                  ) : (
                    <h1>{active.name}</h1>
                  )}
                </>
              ) : (
                <h1>Home</h1>
              )}
            </nav>
          )}
          <div className="header-slot" ref={setHeaderSlot} />
          <div className="projects-ui2-actions">
            {active && !selectedSession && agentView?.page === "roster" && (
              <Button
                variant="default"
                onClick={() => openAgents({ page: "new" })}
              >
                <Icon name="plus" /> New agent
              </Button>
            )}
            {active && !selectedSession && !agentView && (
              <Button
                variant="ghost"
                onClick={() => openAgents({ page: "roster" })}
              >
                <Icon name="users" /> Agents
              </Button>
            )}
            {active && !selectedSession && !agentView && (
              <Button variant="ghost" onClick={() => setConductorOpen(true)}>
                <Icon name="plus" /> New session
              </Button>
            )}
            {active && !selectedSession && !agentView && (
              <Button
                ref={conductorToggle}
                variant={conductorOpen ? "default" : "outline"}
                aria-expanded={conductorOpen}
                onClick={() => {
                  if (conductorOpen) void loadSessions(active);
                  setConductorOpen((value) => !value);
                }}
              >
                <Icon name="crown" /> Conductor
              </Button>
            )}
            <Modal
              trigger="+ New project"
              hideTrigger={!!active}
              title="New project"
              description={
                workspace?.saved
                  ? "Choose a project folder that uses Git. Agents work on separate branches and nothing is merged into your checkout."
                  : workspace?.persistent
                    ? "Choose a local Git repository for explicit backend testing. Records persist; an agent requires separate launch consent."
                    : "Register a disposable Git checkout in this fixture workspace."
              }
              open={open}
              onOpenChange={changeOpen}
              submitting={pending}
              error={formError}
              confirm={{
                label: "Create project",
                disabled: !selected,
                shortcut: true,
                onClick: () => {
                  void register();
                },
              }}
            >
              <div
                className="project-folder"
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = pending ? "none" : "copy";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (pending) return;
                  const files = event.dataTransfer.files;
                  const item = Array.from(event.dataTransfer.items).find(
                    (item) => item.kind === "file",
                  );
                  const error = folderDropError(
                    files.length,
                    item?.webkitGetAsEntry()?.isFile === true,
                  );
                  if (error) {
                    setFormError(error);
                    return;
                  }
                  // Capture the File before leaving the synchronous drop event.
                  const file = files[0];
                  void selectFolder(() => window.podsProjects?.drop(file));
                }}
              >
                {selected ? (
                  <>
                    <Icon name="folderOpen" size={18} />
                    <div>
                      <strong>{selected.name}</strong>
                      <p className="muted">
                        {workspace?.saved
                          ? "Git repository on this Mac"
                          : workspace?.persistent
                            ? "Local Git repository · selected for testing"
                            : "Disposable Git repository"}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      onClick={discardSelection}
                      disabled={pending}
                      aria-label="Remove folder"
                    >
                      <Icon name="x" />
                    </Button>
                  </>
                ) : (
                  <>
                    <Icon name="folder" size={20} />
                    <span className="muted">
                      {workspace?.persistent
                        ? "Choose or drop a local Git repository"
                        : "Choose or drop a fixture repository"}
                    </span>
                  </>
                )}
              </div>
              <Button
                disabled={pending}
                onClick={() => {
                  void selectFolder(() => window.podsProjects?.choose());
                }}
              >
                <Icon name="folderOpen" />
                {selected ? "Choose another folder" : "Choose a folder"}
              </Button>
            </Modal>
            {workspace?.persistent && (
              <Modal
                trigger={workspace.saved ? "Saved data" : "Test workspace"}
                quiet
                title={workspace.saved ? "Saved data" : "Local test workspace"}
                description={
                  workspace.saved
                    ? "Kept when the app closes and across new builds."
                    : "Records are kept when the app closes."
                }
                open={workspaceOpen}
                onOpenChange={setWorkspaceOpen}
                dismissLabel="Close"
              >
                <div className="workspace-info">
                  <p>{workspace.reason}</p>
                  <p>
                    Backend:{" "}
                    <code>
                      {workspace.commit ??
                        "Frontend baseline; no native commands"}
                    </code>
                  </p>
                  <p>
                    State: <code>{workspace.statePath}</code>
                  </p>
                  {workspace.native && (
                    <>
                      <Button
                        onClick={() =>
                          // Queued so it cannot collide with a running command.
                          void queue.current
                            .run(() =>
                              request(() =>
                                window.podsProjects?.startNativeHost(),
                              ),
                            )
                            .then((r) =>
                              notifyInfo(r.ok ? r.result : r.error.message),
                            )
                        }
                      >
                        Start local native host
                      </Button>
                      <p className="muted">
                        No agent starts with this button. Prepare and approve a
                        launch in a Session separately.
                      </p>
                    </>
                  )}
                </div>
              </Modal>
            )}
          </div>
        </header>
        {active && (
          <SessionSidebar
            projectName={active.name}
            sessions={sessions}
            activeId={selectedSession?.id}
            open={sidebarOpen}
            onOpenChange={setSidebarOpen}
            onHome={home}
            onProject={returnToSessions}
            onOpen={(session) => showSession(active, session)}
          />
        )}
        <main
          className="projects-main"
          data-dock={
            active && conductorOpen && !selectedSession ? "open" : undefined
          }
        >
          {active && selectedSession ? (
            <section className="projects-section">
              <SessionWorkspace
                key={active.id + ":" + selectedSession.id}
                session={selectedSession}
                headerSlot={headerSlot}
                onOpenAgent={(agentId) =>
                  openAgents(
                    agentId ? { page: "agent", agentId } : { page: "new" },
                  )
                }
                projectName={active.name}
                onBack={returnToSessions}
                connection={{
                  projectId: active.id,
                  sessionId: selectedSession.id,
                  run: (action) =>
                    queue.current.run(() =>
                      request(() =>
                        window.podsProjects
                          ? action(window.podsProjects)
                          : undefined,
                      ),
                    ),
                }}
                goals={
                  goalIdentity === `${active.id}:${selectedSession.id}`
                    ? goalRows
                    : undefined
                }
                goalsLoading={
                  goalIdentity !== `${active.id}:${selectedSession.id}` ||
                  goalLoading
                }
                goalsError={
                  goalIdentity === `${active.id}:${selectedSession.id}`
                    ? goalError
                    : undefined
                }
                retryGoals={() => setGoalRetry((value) => value + 1)}
                draft={
                  drafts[`session:${active.id}:${selectedSession.id}`] ?? ""
                }
                onDraftChange={(value) =>
                  writeDraft(
                    `session:${active.id}:${selectedSession.id}`,
                    value,
                  )
                }
              />
            </section>
          ) : active && agentView && projectConnection ? (
            <section className="projects-section">
              {agentView.page === "roster" ? (
                <AgentRoster
                  connection={projectConnection}
                  projectName={active.name}
                  onView={openAgents}
                />
              ) : agentView.page === "agent" ? (
                <AgentPage
                  key={agentView.agentId}
                  connection={projectConnection}
                  agentId={agentView.agentId}
                  sessions={sessions}
                  onView={openAgents}
                  onOpenSession={(session) => showSession(active, session)}
                />
              ) : (
                <AgentForm
                  key={active.id}
                  connection={projectConnection}
                  projectName={active.name}
                  onView={openAgents}
                />
              )}
            </section>
          ) : active && conductorOpen ? (
            <section className="projects-section">
              <ConductorWorkspace
                key={active.id}
                persistent={workspace?.persistent}
                chat={
                  workspace?.chat && projectConnection ? (
                    <ConductorChat
                      connection={projectConnection}
                      projectName={active.name}
                      draft={drafts[`conductor:${active.id}`] ?? ""}
                      onDraftChange={(value) =>
                        writeDraft(`conductor:${active.id}`, value)
                      }
                      onTicket={() => void loadSessions(active)}
                      onOpenTicket={(seshId) => void openTicket(active, seshId)}
                    />
                  ) : undefined
                }
                connection={{
                  projectId: active.id,
                  sessionId: "",
                  run: (action) =>
                    queue.current.run(() => action(window.podsProjects!)),
                }}
                project={active}
                flow={flows[active.id] ?? {}}
                actions={{
                  propose: () => void proposeGoal(active.id),
                  refresh: () => void refreshProposal(active.id),
                  decide: (decision) => void decideGoal(active.id, decision),
                  reset: () => resetFlow(active.id),
                  openSession: (session) => {
                    setConductorOpen(false);
                    setSelectedSession(session);
                    void loadSessions(active);
                  },
                }}
                draft={drafts[`project:${active.id}`] ?? ""}
                onDraftChange={(value) =>
                  writeDraft(`project:${active.id}`, value)
                }
                onClose={() => {
                  setConductorOpen(false);
                  void loadSessions(active);
                  conductorToggle.current?.focus();
                }}
              >
                {projectPage}
              </ConductorWorkspace>
            </section>
          ) : active ? (
            projectPage
          ) : (
            <section className="projects-section">
              {loading ? (
                <Skeleton label="Loading projects" />
              ) : error ? (
                <div role="alert" className="project-error">
                  {error}
                  <Button onClick={() => void refresh()}>Retry</Button>
                </div>
              ) : projects.length === 0 ? (
                <div className="project-empty">
                  <Icon name="folder" size={28} />
                  <h2>Point Pods at a checkout</h2>
                  <p className="muted">
                    {workspace?.saved
                      ? "Start by adding a project folder that uses Git. Adding it changes nothing in it."
                      : "Start by registering a disposable Git repository. Nothing runs or changes in your real projects."}
                  </p>
                  <Button variant="default" onClick={() => changeOpen(true)}>
                    <Icon name="folderOpen" />
                    Choose a folder
                  </Button>
                </div>
              ) : (
                <Home
                  projects={projects}
                  summaries={summaries}
                  query={query}
                  onQuery={setQuery}
                  searchRef={searchBox}
                  onProject={showProject}
                  onSession={showSession}
                />
              )}
            </section>
          )}
        </main>
      </div>
      <ToastHost />
    </Tooltip.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<ProjectsApp />);
