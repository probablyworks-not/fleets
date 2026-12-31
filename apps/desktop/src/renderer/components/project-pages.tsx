// F2.2 board, F2.12 runs and F2.1/F1.5 Home. Every card is drawn from a stored
// record; a record that has not been read says so.
import { useEffect, useState, type RefObject } from "react";
import { Button, Icon } from "./primitives";
import { Card, EmptyState, Skeleton } from "./surfaces";
import { SearchInput } from "./forms";
import { record, rows, text, useCore } from "./core-workspace";
import type { ContractConnection } from "./contract-workspace";
import { ago, boardState, type Lane, type Row } from "../session-records";
import type { ProjectView, SessionView } from "../../host/projects-fixture.mts";
import type { PodsIconName } from "../../theme/icons";

const lanes: [Lane, PodsIconName][] = [
  ["To do", "circle"],
  ["In progress", "loader"],
  ["Done", "check"],
];
const toneMarks = {
  plain: "circle",
  pass: "check",
  attention: "alert",
} as const satisfies Record<string, PodsIconName>;

/** Each Session's team record, read one at a time while the board is shown. */
export function useTeamRecords(
  sessions: readonly SessionView[],
  read: (sessionId: string) => Promise<Row | undefined>,
  projectKey: string,
) {
  const [teams, setTeams] = useState<Record<string, Row>>({});
  useEffect(() => {
    setTeams({});
  }, [projectKey]);
  useEffect(() => {
    let current = true;
    void (async () => {
      for (const session of sessions) {
        if (session.status !== "draft") continue;
        // An earlier answer stays on screen until the newer one arrives.
        const team = await read(session.id);
        if (!current) return;
        if (team) setTeams((previous) => ({ ...previous, [session.id]: team }));
      }
    })();
    return () => {
      current = false;
    };
  }, [projectKey, sessions]);
  return teams;
}

export function SessionBoard({
  sessions,
  teams,
  onOpen,
}: {
  sessions: readonly SessionView[];
  teams: Record<string, Row>;
  onOpen: (session: SessionView) => void;
}) {
  const cards = sessions.map((session) => ({
    session,
    ...boardState(
      session.status,
      teams[session.id],
      teams[session.id]?.currentPlanRevision as number | undefined,
    ),
  }));
  return (
    <div className="session-rows session-board">
      {lanes.map(([lane, icon]) => {
        const own = cards.filter((c) => c.lane === lane);
        return (
          <section key={lane} className="lane" aria-label={lane}>
            <header>
              <Icon name={icon} size={12} />
              <h2>{lane}</h2>
              <span>{own.length}</span>
            </header>
            {own.map(({ session, state, summary, tone }) => (
              <button
                type="button"
                className="session-row work-card"
                data-session-id={session.id}
                key={session.id}
                onClick={() => onOpen(session)}
              >
                <strong>{session.title}</strong>
                <span className="muted">{summary}</span>
                <span className="work-foot">
                  <span className="work-state" data-tone={tone}>
                    <Icon name={toneMarks[tone]} size={12} /> {state}
                  </span>
                  <span className="mono muted">{ago(session.changedAt)}</span>
                </span>
              </button>
            ))}
            {!own.length && <p className="muted lane-empty">Nothing here.</p>}
          </section>
        );
      })}
    </div>
  );
}

export function ProjectRuns({
  connection,
  sessions,
  onOpen,
}: {
  connection: ContractConnection;
  sessions: readonly SessionView[];
  onOpen: (session: SessionView) => void;
}) {
  const api = useCore(connection);
  const [runs, setRuns] = useState<Row[]>();
  async function load() {
    const value = await api.call("run.list", {}, true);
    if (value !== undefined) setRuns(rows(value));
  }
  useEffect(() => {
    void load();
  }, []);
  if (api.error && !runs)
    return (
      <div role="alert" className="project-error">
        {api.error}
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    );
  if (!runs) return <Skeleton label="Loading runs" />;
  if (!runs.length)
    return (
      <EmptyState
        title="No runs yet"
        description="A run appears after you authorize one in a Session."
      />
    );
  return (
    <ul className="run-rows">
      {runs.map((run) => {
        const agent = record(run.agent);
        const session = sessions.find((s) => s.id === run.seshId);
        return (
          <li key={text(run.runKey)}>
            <button
              type="button"
              disabled={!session}
              onClick={() => session && onOpen(session)}
            >
              <strong>
                {text(agent.name, "Worker")} · {text(run.taskId)}
              </strong>
              <span className="muted">
                {session?.title ?? "Session not loaded"}
              </span>
              <span className="mono muted">{text(run.model, "")}</span>
              <span>{text(run.attempt, "unknown")}</span>
              <span className="mono muted">{ago(text(run.createdAt, ""))}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Home({
  projects,
  summaries,
  query,
  onQuery,
  searchRef,
  onProject,
  onSession,
}: {
  projects: readonly ProjectView[];
  /** Sessions per project: absent while being read, null if unreadable. */
  summaries: Record<string, SessionView[] | null | undefined>;
  query: string;
  onQuery: (value: string) => void;
  searchRef: RefObject<HTMLDivElement | null>;
  onProject: (project: ProjectView) => void;
  onSession: (project: ProjectView, session: SessionView) => void;
}) {
  const needle = query.trim().toLowerCase();
  const found = !needle
    ? []
    : projects.flatMap((project) => [
        ...(project.name.toLowerCase().includes(needle)
          ? [{ project, session: undefined as SessionView | undefined }]
          : []),
        ...(summaries[project.id] ?? [])
          .filter((s) => s.title.toLowerCase().includes(needle))
          .map((session) => ({ project, session })),
      ]);
  return (
    <div className="home">
      <div ref={searchRef} className="home-search">
        <SearchInput
          label="Search projects"
          placeholder="Search projects and Sessions  ⌘K"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onQuery("");
          }}
        />
      </div>
      {needle ? (
        <section aria-label="Results">
          <header className="home-head">
            <h2>Results</h2>
            <span className="muted">{found.length}</span>
          </header>
          {!found.length ? (
            <p className="muted">Nothing matches “{query.trim()}”.</p>
          ) : (
            <ul className="result-rows">
              {found.map(({ project, session }) => (
                <li key={project.id + (session?.id ?? "")}>
                  <button
                    type="button"
                    onClick={() =>
                      session ? onSession(project, session) : onProject(project)
                    }
                  >
                    <span className="result-main">
                      <strong>{session?.title ?? project.name}</strong>
                      {session && <span className="muted">{project.name}</span>}
                    </span>
                    <span className="muted result-kind">
                      {session ? "Session" : "Project"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section aria-label="Projects">
          <header className="home-head">
            <h2>Projects</h2>
          </header>
          <div className="project-cards">
            {projects.map((project) => {
              const sessions = summaries[project.id];
              const open = sessions?.filter((s) => s.status === "draft");
              return (
                <Card
                  title={project.name}
                  key={project.id}
                  onClick={() => onProject(project)}
                >
                  <span className="muted">
                    {sessions === null
                      ? "Sessions could not be read"
                      : !sessions
                        ? "Reading Sessions…"
                        : (open?.[0]?.title ?? "No open Sessions")}
                  </span>
                  {!!open?.length && (
                    <span className="card-count muted">{open.length} open</span>
                  )}
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
