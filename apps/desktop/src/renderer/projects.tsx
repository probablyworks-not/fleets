import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Icon } from "./components/primitives";
import { SidebarNav } from "./components/navigation";
import { createSerialQueue, folderDropError } from "./interaction-contract";
import { SearchInput } from "./components/forms";
import { Modal, ToastHost, notifyInfo } from "./components/overlays";
import { Card, EmptyState, Skeleton } from "./components/surfaces";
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
  const [collapsed, setCollapsed] = useState(false);
  const [conductorOpen, setConductorOpen] = useState(false);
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
  function showProject(project: ProjectView) {
    setConductorOpen(false);
    setSelectedSession(undefined);
    setActive(project);
    setQuery("");
    void loadSessions(project);
  }
  function home() {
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
        else if (action === "toggle-sidebar") setCollapsed((value) => !value);
        else if (action === "search")
          document
            .querySelector<HTMLInputElement>(
              ".projects-section input[type=search]",
            )
            ?.focus();
      }),
    [pending, open, selected],
  );
  const matches = (value: string) =>
    value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  return (
    <Tooltip.Provider>
      <div
        className="projects-shell"
        data-sidebar-state={collapsed ? "collapsed" : "expanded"}
      >
        <header className="titlebar">
          <div className="titlebar-left">
            <strong>Pods</strong>
            <span className="muted">
              {workspace?.persistent
                ? "Local backend test workspace"
                : "Fixture workspace"}
            </span>
          </div>
        </header>
        <SidebarNav
          label="Workspace"
          activeId={active?.id ?? "home"}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          items={[
            { id: "home", title: "Home", icon: "layoutGrid" },
            ...projects.map((project) => ({
              id: project.id,
              title: project.name,
              icon: "folder" as const,
            })),
          ]}
          onSelect={(id) => {
            if (id === "home") home();
            else {
              const project = projects.find((row) => row.id === id);
              if (project) showProject(project);
            }
          }}
        />
        <main className="projects-main">
          {workspace?.persistent && (
            <section
              className="test-workspace-banner"
              aria-label="Backend connection"
            >
              <strong>Local test workspace · data retained on close</strong>
              <p>{workspace.reason}</p>
              <p>
                Backend:{" "}
                <code>
                  {workspace.commit ?? "Frontend baseline; no native commands"}
                </code>
              </p>
              <p>
                State: <code>{workspace.statePath}</code>
              </p>
              {workspace.native && (
                <>
                  <Button
                    onClick={() =>
                      void window.podsProjects
                        ?.startNativeHost()
                        .then((r) =>
                          notifyInfo(r.ok ? r.result : r.error.message),
                        )
                    }
                  >
                    Start local native host
                  </Button>
                  <p>
                    No agent starts with this button. Prepare and approve a
                    launch in a Session separately.
                  </p>
                </>
              )}
            </section>
          )}

          <div className="projects-header">
            <div>
              {active ? (
                <>
                  <Button size={24} variant="ghost" onClick={home}>
                    <Icon name="chevronLeft" />
                    Home
                  </Button>
                  <h1>{active.name}</h1>
                  {(conductorOpen || selectedSession) && (
                    <Button
                      size={24}
                      variant="ghost"
                      onClick={returnToSessions}
                    >
                      <Icon name="chevronLeft" /> Sessions
                    </Button>
                  )}
                </>
              ) : (
                <h1>Home</h1>
              )}
            </div>
            <div className="projects-ui2-actions">
              {active && !selectedSession && (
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
                title="New project"
                description={
                  workspace?.persistent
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
                          {workspace?.persistent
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
            </div>
          </div>
          {active && selectedSession ? (
            <section className="projects-section">
              <SessionWorkspace
                key={active.id + ":" + selectedSession.id}
                session={selectedSession}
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
          ) : active && conductorOpen ? (
            <section className="projects-section">
              <ConductorWorkspace
                key={active.id}
                persistent={workspace?.persistent}
                connection={{
                  projectId: active.id,
                  sessionId: "",
                  run: (action) => action(window.podsProjects!),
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
              />
            </section>
          ) : active ? (
            <section className="projects-section">
              <div className="projects-section-head">
                <h2>Sessions</h2>
                <SearchInput
                  label="Search loaded Sessions"
                  placeholder="Search Sessions"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {sessionLoading && !sessions.length ? (
                <Skeleton label="Loading Sessions" />
              ) : sessionError ? (
                <div role="alert" className="project-error">
                  {sessionError}
                  <Button onClick={() => void loadSessions(active)}>
                    Retry
                  </Button>
                </div>
              ) : !sessions.length ? (
                <EmptyState
                  title="No sessions yet"
                  description="This repository has no registered Sessions."
                />
              ) : (
                <div className="session-rows">
                  {sessions
                    .filter((row) => matches(row.title))
                    .map((row) => (
                      <button
                        type="button"
                        className="session-row"
                        data-session-id={row.id}
                        key={row.id}
                        onClick={() => setSelectedSession(row)}
                      >
                        <Icon name="message" />
                        <strong>{row.title}</strong>
                        <span className="muted">
                          {row.status === "draft" ? "Draft" : "Canceled"}
                        </span>
                        <Icon name="chevronRight" />
                      </button>
                    ))}
                  {!sessions.some((row) => matches(row.title)) && (
                    <p className="muted">Nothing matches your search.</p>
                  )}
                  {more && (
                    <Button
                      disabled={sessionLoading}
                      onClick={() =>
                        void loadSessions(active, sessions.at(-1)?.id)
                      }
                    >
                      Load more
                    </Button>
                  )}
                </div>
              )}
            </section>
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
                    Start by registering a disposable Git repository. Nothing
                    runs or changes in your real projects.
                  </p>
                  <Button variant="default" onClick={() => changeOpen(true)}>
                    <Icon name="folderOpen" />
                    Choose a folder
                  </Button>
                </div>
              ) : (
                <>
                  <div className="projects-section-head">
                    <h2>Projects</h2>
                    <SearchInput
                      label="Search projects"
                      placeholder="Search projects"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <div className="project-cards">
                    {projects
                      .filter((project) => matches(project.name))
                      .map((project) => (
                        <Card
                          title={project.name}
                          key={project.id}
                          onClick={() => showProject(project)}
                        >
                          <Icon name="folder" /> Disposable repository
                        </Card>
                      ))}
                  </div>
                  {!projects.some((project) => matches(project.name)) && (
                    <p className="muted">Nothing matches your search.</p>
                  )}
                </>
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
