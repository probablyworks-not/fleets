// F3.3, F3.19 and F3.20: the Conductor and this Session's agents, with the
// selected one beside them. Presence comes from stored runs; there is no
// presence record, so nothing moves and unknown is said as unknown.
import { useState } from "react";
import type { CSSProperties } from "react";
import { Button, Icon } from "./primitives";
import { Modal } from "./overlays";
import { Disclosure } from "./navigation";
import {
  AgentsWorkspace,
  RecordDetails,
  TaskStateList,
  rows,
  text,
} from "./core-workspace";
import { AgentMark, RunDetail } from "./session-parts";
import {
  planTeam,
  readPlanTasks,
  teamNodes,
  type TeamNode,
} from "../session-records";
import type { ContractConnection } from "./contract-workspace";
import type { SessionTeam } from "./use-session-team";
import "../session.css";

const hub = "conductor";

/** Positions around the Conductor, as percentages of the map. */
export function placeAround(count: number): { x: number; y: number }[] {
  const start = count <= 2 ? -90 : 0;
  return Array.from({ length: count }, (_, i) => {
    const angle = ((start + (i * 360) / count) * Math.PI) / 180;
    return {
      x: Math.round(50 + 36 * Math.sin(angle)),
      y: Math.round(50 - 34 * Math.cos(angle)),
    };
  });
}

const taskWords: Record<string, string> = {
  pending: "not started",
  running: "running",
  verified: "passed its checks",
  stale: "needs to run again",
  failed: "run failed",
  check_failed: "failed a required check",
  rejected: "changes requested",
  inconclusive: "no verdict",
  check_error: "a check could not run",
};

function Node({
  id,
  icon,
  name,
  role,
  presence,
  selected,
  at,
  onSelect,
}: {
  id: string;
  icon: "bot" | "crown";
  name: string;
  role: string;
  presence?: string;
  selected: boolean;
  at: { x: number; y: number };
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="team-node"
      aria-pressed={selected}
      data-presence={presence}
      style={{ "--x": `${at.x}%`, "--y": `${at.y}%` } as CSSProperties}
      onClick={() => onSelect(id)}
    >
      <AgentMark icon={icon} size={22} />
      <strong>{name}</strong>
      <span className="muted">{role}</span>
      {presence && <span className="team-presence">{presence}</span>}
    </button>
  );
}

export function TeamScreen({
  team,
  connection,
  onMessage,
  onOpenAgent,
}: {
  team: SessionTeam;
  connection: ContractConnection;
  onMessage: (name: string) => void;
  onOpenAgent?: (agentId?: string) => void;
}) {
  const [chosen, setChosen] = useState<string>();
  const [details, setDetails] = useState(false);
  const [managing, setManaging] = useState(false);
  const [openRun, setOpenRun] = useState<string>();
  const tasks = readPlanTasks(team.heads);
  const asking = team.approvals.length ? [text(team.run?.runKey)] : [];
  const current = planTeam(team.team, team.heads);
  const nodes = teamNodes({
    members: team.members,
    tasks,
    assignments: team.assignments,
    runs: team.runs,
    team: current,
    asking,
  });
  const selected =
    chosen ??
    (
      nodes.find((n) => n.presence === "Needs you") ??
      nodes.find((n) => n.presence === "Working") ??
      nodes[0]
    )?.agentId ??
    hub;
  const agent = nodes.find((n) => n.agentId === selected);
  const inspect = (key: string) => {
    setOpenRun(key);
    void team.inspectRun(key);
  };
  const shownKey =
    openRun && (!agent || agent.runKeys.includes(openRun))
      ? openRun
      : undefined;
  const shown = shownKey ? team.inspected[shownKey] : undefined;
  const detail = shownKey && (
    <>
      {shown?.error && (
        <p role="alert" className="field-error">
          {shown.error}
        </p>
      )}
      {shown?.run ? (
        <RunDetail team={team} run={shown.run} />
      ) : (
        !shown && (
          <p role="status" className="muted">
            Reading the run…
          </p>
        )
      )}
    </>
  );
  const places = placeAround(nodes.length);
  const placed = [
    { id: hub, at: { x: 50, y: 50 }, node: undefined as TeamNode | undefined },
    ...nodes.map((node, i) => ({ id: node.agentId, at: places[i]!, node })),
    // Focus moves in reading order: down the map, then across.
  ].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
  const working = nodes.filter((n) => n.presence === "Working").length;
  const needs = nodes.filter((n) => n.presence === "Needs you").length;
  const teamTasks = rows(current?.tasks);
  const outdated = !!team.team && !current;
  const passed = teamTasks.filter((t) => t.state === "verified").length;
  const unassigned = tasks.filter(
    (t) => !team.assignments.some((a) => a.taskId === t.id),
  );

  if (!team.teamLoaded)
    return team.error ? (
      <p role="alert" className="field-error">
        {team.error} <Button onClick={() => void team.refresh()}>Retry</Button>
      </p>
    ) : (
      <p role="status" className="muted">
        Loading the team…
      </p>
    );
  return (
    <div className="team-screen">
      {team.error && (
        <p role="alert" className="field-error team-error">
          {team.error}{" "}
          <Button onClick={() => void team.refresh()}>Retry</Button>
        </p>
      )}
      <div className="team-map" role="group" aria-label="Team">
        {placed.map((p) =>
          p.node ? (
            <Node
              key={p.id}
              id={p.id}
              icon="bot"
              name={p.node.name}
              role={p.node.role}
              presence={p.node.presence}
              selected={selected === p.id}
              at={p.at}
              onSelect={setChosen}
            />
          ) : (
            <Node
              key={p.id}
              id={hub}
              icon="crown"
              name="Conductor"
              role="Routing and gates"
              selected={selected === hub}
              at={p.at}
              onSelect={setChosen}
            />
          ),
        )}
      </div>
      <aside className="agent-panel" aria-label="Selected team member">
        <header>
          <AgentMark icon={agent ? "bot" : "crown"} size={22} />
          <div>
            <h3>{agent?.name ?? "Conductor"}</h3>
            <span className="muted">
              {agent?.role ?? "Routing and gates"}
              {agent && (
                <>
                  {" · "}
                  <span
                    className="team-presence"
                    data-presence={agent.presence}
                  >
                    {agent.presence}
                  </span>
                </>
              )}
            </span>
          </div>
        </header>
        {agent ? (
          <>
            <p className="agent-task">
              {agent.task
                ? agent.task.expectedResult
                : "No task in the current plan."}
            </p>
            {agent.taskState && (
              <p className="muted">
                {agent.taskId}: {taskWords[agent.taskState] ?? agent.taskState}
              </p>
            )}
            <p className="agent-scope mono">
              {agent.task?.scope.length
                ? agent.task.scope
                    .map((s) => `${s.path} · ${s.access}`)
                    .join("\n")
                : agent.permission === "read"
                  ? "read-only"
                  : "writes only inside its task"}
            </p>
          </>
        ) : (
          <>
            <p className="agent-task">
              {teamTasks.length
                ? `Runs the team in dependency order. ${passed} of ${teamTasks.length} tasks have passed their checks.`
                : "Plans and routes work. Nothing runs until you authorize it."}
            </p>
            <p className="agent-scope mono">no write access</p>
          </>
        )}
        <div className="agent-actions">
          <Button
            variant="default"
            disabled={!agent}
            title={
              agent
                ? undefined
                : "Session messages reach agents only. Use the Conductor on the project."
            }
            onClick={() => agent && onMessage(agent.name)}
          >
            Message
          </Button>
          <Button
            onClick={() => {
              setOpenRun(undefined);
              setDetails(true);
            }}
          >
            Details
          </Button>
        </div>
        <hr />
        <p className="muted">
          {!team.membersRead
            ? "The agents in this Session could not be read."
            : !nodes.length
              ? "No agents in this Session yet."
              : working || needs
                ? `${working} working · ${needs} needs you`
                : "No one is working."}
        </p>
        {outdated && (
          <p className="muted">
            The last team run was for plan r{text(team.team?.planRevision)}. Its
            results are not shown for the current plan.
          </p>
        )}
        {unassigned.length > 0 && (
          <div className="muted">
            {unassigned.length}{" "}
            {unassigned.length === 1 ? "task has" : "tasks have"} no agent
            <ul>
              {unassigned.map((t) => (
                <li key={t.id} className="mono">
                  {t.role} · {t.scope.map((s) => s.path).join(", ")}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Button
          variant={nodes.length ? "ghost" : "outline"}
          onClick={() => setManaging(true)}
        >
          <Icon name="plus" /> {nodes.length ? "Manage agents" : "Add agents"}
        </Button>
      </aside>
      <Modal
        hideTrigger
        trigger="Details"
        title={agent ? agent.name : "Conductor"}
        description={
          agent
            ? "Stored configuration and runs for this agent."
            : "The team run this Session authorized."
        }
        open={details}
        onOpenChange={setDetails}
        dismissLabel="Close"
      >
        {agent ? (
          <>
            <dl className="agent-facts">
              {[
                ["Role", agent.role],
                ["Model", agent.model],
                ["Effort", agent.effort],
                ["Permission", agent.permission],
                ["Status", presenceLine(agent)],
              ].map(([term, value]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {agent.runKeys.length === 0 && (
              <p className="muted">No runs recorded in this Session.</p>
            )}
            <div className="agent-actions">
              {agent.runKeys.map((key) => (
                <Button key={key} onClick={() => inspect(key)}>
                  Inspect run {key}
                </Button>
              ))}
            </div>
            {detail}
          </>
        ) : rows(team.team?.tasks).length ? (
          <>
            {outdated && (
              <p className="muted">
                This run was authorized for plan r
                {text(team.team?.planRevision)}, not the current plan.
              </p>
            )}
            <TaskStateList tasks={team.team?.tasks} onSelectRun={inspect} />
            {detail}
            <Disclosure label="Team events and repair history">
              <RecordDetails value={team.team?.events} />
            </Disclosure>
            <p className="mono muted">
              Grant {text(team.team?.grantId)} · expires{" "}
              {text(team.team?.expiresAt)}
            </p>
          </>
        ) : (
          <p className="muted">No team run has been authorized.</p>
        )}
      </Modal>
      <Modal
        hideTrigger
        trigger="Manage agents"
        title="Agents in this Session"
        description="Saving an agent starts no worker."
        open={managing}
        onOpenChange={(open) => {
          setManaging(open);
          if (!open) void team.refresh();
        }}
        dismissLabel="Close"
      >
        <AgentsWorkspace connection={connection} onOpenAgent={onOpenAgent} />
      </Modal>
    </div>
  );
}

function presenceLine(node: TeamNode): string {
  return node.taskState
    ? `${node.presence} · ${node.taskId}: ${taskWords[node.taskState] ?? node.taskState}`
    : node.presence;
}
