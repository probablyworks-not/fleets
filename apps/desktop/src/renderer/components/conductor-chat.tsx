// The person's conversation with the Conductor (ADR-024), in the F2.2 dock.
// Every line is a stored record. A suggested ticket is a Session only after the
// person creates it.
import { useEffect, useRef, useState } from "react";
import { Button, Icon } from "./primitives";
import { Inline, Markdown } from "./markdown";
import { record, rows, strings, text, useCore } from "./core-workspace";
import { HostState } from "./agents-pages";
import { ModelPicker, providerName } from "./model-picker";
import { modelName, newestFirst } from "../model-names";
import type { ContractConnection } from "./contract-workspace";
import { useKept } from "../drafts";
import type { Row } from "../session-records";

const clock = (at: unknown) =>
  typeof at === "string"
    ? new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
/**
 * Team runs this window is moving forward. Kept outside the component so that
 * closing and reopening the chat carries on; reopening the app asks again.
 */
const driven = new Set<string>();
const live = (state: unknown) => state === "ready" || state === "running";

/** Claude is the Conductor. Nothing else is chosen on the person's behalf. */
export function preferred(providers: Row[]): string {
  const claude = providers.find(
    (p) => p.provider === "claude" && p.launchable === true,
  );
  if (!claude) return "";
  const models = strings(claude.models).toSorted(newestFirst);
  const model = models.find((m) => m.includes("opus")) ?? models[0];
  return model ? `${text(claude.instanceId)}\n${model}` : "";
}

const taskState: Record<string, string> = {
  pending: "Not started",
  running: "Working",
  verified: "Passed",
  failed: "Failed",
  check_failed: "Check failed",
  check_error: "Check did not run",
  rejected: "Sent back by review",
  inconclusive: "Review gave no verdict",
  stale: "Needs to run again",
};
const runState: Record<string, string> = {
  ready: "Between steps",
  running: "Working",
  complete: "Done",
  blocked: "Blocked",
  stopped: "Stopped",
  expired: "Approval expired",
};

/** A proposed team before approval, and what it has done after. */
function Team({
  team,
  model,
  roleTitle,
  busy,
  driving,
  onStart,
  onContinue,
  onStop,
  onOpen,
}: {
  team: Row;
  model: string;
  roleTitle: (role: string) => string;
  busy: boolean;
  driving: boolean;
  onStart: () => void;
  onContinue: () => void;
  onStop: () => void;
  onOpen: () => void;
}) {
  const plan = record(team.plan);
  const tasks = rows(plan.tasks);
  const check = record(plan.check);
  const run = team.run === undefined ? undefined : record(team.run);
  if (team.problem)
    return (
      <p className="field-error" role="alert">
        {text(team.problem)}
      </p>
    );
  if (!team.plan) return null;
  if (run)
    return (
      <div className="chat-ticket" role="group" aria-label="Team run">
        <strong>
          Team: {runState[text(run.state)] ?? text(run.state, "Unknown")}
        </strong>
        <ul>
          {rows(run.tasks).map((task) => (
            <li key={text(task.taskId)}>
              {text(task.agent)} ·{" "}
              {taskState[text(task.state)] ?? text(task.state)}
            </li>
          ))}
        </ul>
        {Number(team.waiting) > 0 && (
          <p role="status">
            An agent is waiting for your permission. Open the ticket to answer.
          </p>
        )}
        {run.state === "complete" && (
          <p>
            Every task passed the check. The work is on branch{" "}
            {text(run.branch, "unknown")} in {text(run.workspace, "unknown")}.
            Nothing was merged into your checkout.
          </p>
        )}
        {run.state === "blocked" && (
          <p className="field-error">{text(run.detail, text(run.reason))}</p>
        )}
        <div className="chat-ticket-foot">
          <Button onClick={onOpen}>Open ticket</Button>
          {live(run.state) && (
            <span className="chat-ticket-actions">
              {!driving && (
                <Button variant="default" disabled={busy} onClick={onContinue}>
                  Continue
                </Button>
              )}
              <Button disabled={busy} onClick={onStop}>
                Stop team
              </Button>
            </span>
          )}
        </div>
        {live(run.state) && (
          <p className="chat-consent muted">
            {driving
              ? "Steps move on while this chat is open."
              : "Not moving on. Continue starts the next step under your earlier approval."}
          </p>
        )}
      </div>
    );
  return (
    <div className="chat-ticket" role="group" aria-label="Proposed team">
      <strong>Proposed team</strong>
      <ul>
        {tasks.map((task) => (
          <li key={text(task.id)}>
            {roleTitle(text(task.role))}: <Inline text={text(task.result)} />
            <span className="chat-files">
              {strings(task.write).length
                ? `changes ${strings(task.write).join(", ")}`
                : `reads ${strings(task.read).join(", ")}`}
              {strings(task.after).length
                ? ` · after ${strings(task.after).join(", ")}`
                : ""}
            </span>
          </li>
        ))}
      </ul>
      <p>
        Check:{" "}
        <Inline text={text(check.about, strings(check.tests).join(", "))} />
      </p>
      <pre className="chat-code" tabIndex={0} aria-label="Check code">
        {text(check.code)}
      </pre>
      <p className="chat-consent muted">
        Approving runs this check once on your project, then up to{" "}
        {tasks.length * (1 + Number(team.repairs))} agent runs on {model}, one
        at a time, {Number(team.runMinutes)} minutes each including your
        permission answers. The check and the agents’ code run on this Mac
        without a sandbox. Rules and learnings you approved are sent too.
        Nothing is merged.
      </p>
      <div className="chat-ticket-foot">
        <span className="muted" role="status">
          {busy ? "Checking and recording…" : ""}
        </span>
        <Button variant="default" disabled={busy} onClick={onStart}>
          Approve and start
        </Button>
      </div>
    </div>
  );
}

function Ticket({
  ticket,
  busy,
  onCreate,
  onOpen,
  onPlan,
}: {
  ticket: Row;
  busy: boolean;
  onCreate: () => void;
  onOpen: () => void;
  /** Absent while this ticket already has a plan or a team. */
  onPlan?: () => void;
}) {
  const done = strings(ticket.doneWhen);
  const roles = strings(ticket.roles);
  const created = typeof ticket.seshId === "string";
  return (
    <div className="chat-ticket">
      <strong>
        <Inline text={text(ticket.title)} />
      </strong>
      <p>
        <Inline text={text(ticket.goal)} />
      </p>
      {done.length > 0 && (
        <ul aria-label="Done when">
          {done.map((line) => (
            <li key={line}>
              <Inline text={line} />
            </li>
          ))}
        </ul>
      )}
      <div className="chat-ticket-foot">
        <span className="muted">{roles.join(" · ")}</span>
        {created ? (
          <span className="chat-ticket-actions">
            <Button onClick={onOpen}>
              <Icon name="check" size={12} /> Open ticket
            </Button>
            {onPlan && (
              <Button variant="default" disabled={busy} onClick={onPlan}>
                Plan the team
              </Button>
            )}
          </span>
        ) : (
          <Button variant="default" disabled={busy} onClick={onCreate}>
            Create ticket
          </Button>
        )}
      </div>
    </div>
  );
}

export function ConductorChat({
  connection,
  projectName,
  draft,
  onDraftChange,
  onTicket,
  onOpenTicket,
}: {
  connection: ContractConnection;
  projectName: string;
  draft: string;
  onDraftChange: (value: string) => void;
  /** A ticket was created, so the board has a new card. */
  onTicket: () => void;
  onOpenTicket: (seshId: string) => void;
}) {
  const reader = useCore(connection);
  const sender = useCore(connection);
  const maker = useCore(connection);
  const runner = useCore(connection);
  // Re-renders when the set of driven runs changes.
  const [, setDriving] = useState(0);
  const [conversation, setConversation] = useState<Row>();
  const [capabilities, setCapabilities] = useState<Row>();
  const [chosen, setChosen] = useKept(`conductor:${connection.projectId}`, "");
  const [effort, setEffort] = useKept(
    `conductor-effort:${connection.projectId}`,
    "medium",
  );
  const [seconds, setSeconds] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const messages = rows(conversation?.messages);
  const active = text(conversation?.active, "");
  const providers = rows(capabilities?.providers);
  const selection = chosen || preferred(providers);
  const [instanceId = "", model = ""] = selection.split("\n");
  const provider = providers.find((p) => p.instanceId === instanceId);
  const claude = providers.find((p) => p.provider === "claude");

  async function read(
    operation: "conductor.chat.get" | "conductor.chat.status",
  ) {
    const next = await reader.call(operation, {}, true);
    if (next !== undefined) setConversation(record(next));
  }
  async function readModels() {
    const next = await reader.call("agent.capabilities", {}, true);
    if (next !== undefined) setCapabilities(record(next));
  }
  useEffect(() => {
    box.current?.focus();
    void (async () => {
      await read("conductor.chat.get");
      await readModels();
    })();
  }, [connection.projectId]);

  // The latest closure, so the timer never polls with an old one.
  const poll = useRef(read);
  poll.current = read;
  useEffect(() => {
    if (!active) return;
    setSeconds(0);
    const timer = setInterval(() => {
      setSeconds((value) => value + 1);
    }, 1000);
    const status = setInterval(
      () => void poll.current("conductor.chat.status"),
      3000,
    );
    return () => {
      clearInterval(timer);
      clearInterval(status);
    };
  }, [active]);
  function drive(turnKey: string, on: boolean) {
    if (on) driven.add(turnKey);
    else driven.delete(turnKey);
    setDriving((value) => value + 1);
  }
  const moving = messages.find(
    (m) =>
      driven.has(text(m.turnKey)) && live(record(record(m.team).run).state),
  );
  const movingKey = text(moving?.turnKey, "");
  const step = useRef(async () => {});
  step.current = async () => {
    if (!movingKey || runner.pending) return;
    const next = await runner.call(
      "conductor.team.advance",
      { turnKey: movingKey },
      true,
    );
    if (next === undefined) drive(movingKey, false);
    else setConversation(record(next));
  };
  useEffect(() => {
    if (!movingKey) return;
    const timer = setInterval(() => void step.current(), 3000);
    return () => clearInterval(timer);
  }, [movingKey]);
  // A run that moved changes where its ticket sits on the board.
  const states = messages
    .map((m) => {
      const run = record(record(m.team).run);
      return `${text(run.state, "")}${rows(run.tasks)
        .map((t) => text(t.state))
        .join()}`;
    })
    .join("|");
  const seen = useRef("");
  useEffect(() => {
    if (seen.current && seen.current !== states) onTicket();
    seen.current = states;
  }, [states]);

  const last = messages.at(-1);
  const made = rows(last?.tickets).filter((t) => t.seshId).length;
  // The engine notice below the list shortens it, so that counts too.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, last?.state, made, capabilities?.host, states]);

  const ready = provider?.launchable === true && !!model;
  async function send() {
    const message = draft.trim();
    if (!message || !ready || active || sender.pending) return;
    const next = await sender.call(
      "conductor.chat.send",
      {
        text: message,
        instanceId,
        model,
        effort,
        idempotencyKey: crypto.randomUUID(),
      },
      true,
    );
    if (next === undefined) return;
    setConversation(record(next));
    onDraftChange("");
  }
  async function stop() {
    const next = await sender.call("conductor.chat.stop", {}, true);
    if (next !== undefined) setConversation(record(next));
  }
  async function create(turnKey: string, index: number) {
    const next = await maker.call(
      "conductor.chat.ticket",
      { turnKey, index },
      true,
    );
    if (next === undefined) return;
    setConversation(record(next));
    onTicket();
  }

  async function plan(seshId: string) {
    if (!ready || active || sender.pending) return;
    const next = await sender.call(
      "conductor.team.propose",
      {
        seshId,
        instanceId,
        model,
        effort,
        idempotencyKey: crypto.randomUUID(),
      },
      true,
    );
    if (next !== undefined) setConversation(record(next));
  }
  async function start(turnKey: string, digest: string) {
    const next = await runner.call(
      "conductor.team.start",
      { turnKey, digest },
      true,
    );
    if (next === undefined) return;
    drive(turnKey, true);
    setConversation(record(next));
    onTicket();
  }
  async function stopTeam(turnKey: string) {
    drive(turnKey, false);
    const next = await runner.call("conductor.team.stop", { turnKey }, true);
    if (next !== undefined) setConversation(record(next));
  }
  /** A ticket is planned again only when its last attempt led nowhere. */
  function plannable(seshId: string): boolean {
    const latest = messages.filter((m) => m.seshId === seshId).at(-1);
    if (!latest || latest.state === "failed") return true;
    if (latest.state !== "answered") return false;
    const team = record(latest.team);
    if (team.problem || !team.plan) return true;
    const state = record(team.run).state;
    return state !== undefined && state !== "complete" && !live(state);
  }
  const roleTitle = (role: string) =>
    text(rows(capabilities?.roles).find((r) => r.id === role)?.title, role);

  const failure = sender.error ?? maker.error ?? runner.error ?? reader.error;
  return (
    <div className="conductor-dock-body">
      <div className="conductor-dock-messages" aria-live="polite">
        {conversation?.older === true && (
          <p className="muted">Older messages are saved but not shown here.</p>
        )}
        {conversation && !messages.length && (
          <p className="conductor-bubble">
            I am your point of contact for <strong>{projectName}</strong>. Ask
            me about it, or tell me what you want done and I will turn it into
            tickets.
          </p>
        )}
        {messages.map((message) => (
          <div className="chat-turn" key={text(message.turnKey)}>
            <p className="chat-mine">{text(message.text)}</p>
            <div className="chat-reply">
              <span className="chat-who">
                <Icon name="crown" size={12} /> Conductor
                <span className="muted">
                  {modelName(text(message.model))} · {clock(message.at)}
                </span>
              </span>
              {strings(message.read).length > 0 && (
                <p className="muted">
                  Read{" "}
                  <span className="mono">
                    {strings(message.read).join(", ")}
                  </span>
                </p>
              )}
              {message.state === "waiting" && (
                <p className="muted" role="status">
                  Thinking… {seconds}s
                </p>
              )}
              {message.state === "failed" && (
                <div role="alert">
                  <p className="field-error">{text(message.reason)}</p>
                  <Button onClick={() => onDraftChange(text(message.text))}>
                    Use the message again
                  </Button>
                </div>
              )}
              {message.state === "answered" && (
                <Markdown text={text(message.reply)} />
              )}
              {message.state === "answered" && message.team !== undefined && (
                <Team
                  team={record(message.team)}
                  model={modelName(text(message.model))}
                  roleTitle={roleTitle}
                  busy={runner.pending}
                  driving={driven.has(text(message.turnKey))}
                  onStart={() =>
                    void start(
                      text(message.turnKey),
                      text(record(message.team).digest),
                    )
                  }
                  onContinue={() => drive(text(message.turnKey), true)}
                  onStop={() => void stopTeam(text(message.turnKey))}
                  onOpen={() => onOpenTicket(text(message.seshId))}
                />
              )}
              {rows(message.tickets).map((ticket) => (
                <Ticket
                  key={Number(ticket.index)}
                  ticket={ticket}
                  busy={maker.pending}
                  onCreate={() =>
                    void create(text(message.turnKey), Number(ticket.index))
                  }
                  onOpen={() => onOpenTicket(text(ticket.seshId))}
                  onPlan={
                    ready &&
                    !active &&
                    typeof ticket.seshId === "string" &&
                    plannable(ticket.seshId)
                      ? () => void plan(text(ticket.seshId))
                      : undefined
                  }
                />
              ))}
              {Number(message.dropped) > 0 && (
                <p className="muted">
                  {Number(message.dropped)} suggestion could not be read.
                </p>
              )}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <HostState
        connection={connection}
        capabilities={capabilities}
        onRetry={() => void readModels()}
      />
      {capabilities?.host === "ready" && claude?.launchable !== true && (
        <p className="chat-warning" role="status">
          <Icon name="circleAlert" size={12} />
          <span>
            Claude is not ready
            {claude?.reason ? `: ${text(claude.reason)}` : ""}. Choose another
            model to use for now.
          </span>
        </p>
      )}
      {failure && (
        <p role="alert" className="field-error">
          {failure}
        </p>
      )}
      <div className="goal-composer">
        <label htmlFor="conductor-message" className="sr-only">
          Message to the Conductor
        </label>
        <textarea
          id="conductor-message"
          ref={box}
          className="goal-textarea"
          rows={3}
          maxLength={8000}
          placeholder="Ask about the project, or say what you want done"
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="chat-controls">
          <ModelPicker
            capabilities={capabilities}
            value={selection}
            effort={effort}
            onChoose={setChosen}
            onEffort={setEffort}
            onRefresh={() => void readModels()}
            refreshing={reader.pending}
          />
          {active ? (
            <Button disabled={sender.pending} onClick={() => void stop()}>
              Stop
            </Button>
          ) : (
            <Button
              variant="default"
              aria-label="Send to the Conductor"
              disabled={!draft.trim() || !ready || sender.pending}
              onClick={() => void send()}
            >
              <Icon name="arrowUp" />
            </Button>
          )}
        </div>
        <p className="chat-consent muted">
          {ready
            ? `Sends your message, the file list, README, package.json and tickets to ${providerName(text(provider?.provider))}. It may read tracked files; secrets files are never sent.`
            : "Nothing is sent until a model is ready."}
        </p>
      </div>
    </div>
  );
}
