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
} from "./components/goal-workspace";
import type {
  ProjectsAPI,
  ProjectView,
  SessionView,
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
  // Drafts belong to the active project/Session and remain in renderer memory.
  // No draft is transmitted, persisted to the backend or inserted into a transcript.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  function writeDraft(key: string, value: string) {
    setDrafts((previous) => ({ ...previous, [key]: value }));
  }
  function returnToSessions() {
    setConductorOpen(false);
    setSelectedSession(undefined);
  }
  const sessionGeneration = useRef(0);
  const queue = useRef(createSerialQueue());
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
    returnToSessions();
    setActive(project);
    setQuery("");
    void loadSessions(project);
  }
  function home() {
    returnToSessions();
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
            <span className="muted">Fixture workspace</span>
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
                  onClick={() => setConductorOpen((value) => !value)}
                >
                  <Icon name="crown" /> Conductor
                </Button>
              )}
              <Modal
                trigger="+ New project"
                title="New project"
                description="Register a disposable Git checkout in this fixture workspace."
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
                        <p className="muted">Disposable Git repository</p>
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
                        Choose or drop a fixture repository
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
                key={selectedSession.id}
                session={selectedSession}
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
                project={active}
                draft={drafts[`project:${active.id}`] ?? ""}
                onDraftChange={(value) =>
                  writeDraft(`project:${active.id}`, value)
                }
                onClose={() => {
                  setConductorOpen(false);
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
