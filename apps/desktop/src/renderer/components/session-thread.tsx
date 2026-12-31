// F3.1 Session conversation, with the F3.7, F3.9 and F3.13 states that stored
// records can support. Agent text is shown as text; none of it grants anything.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Menu } from "@base-ui/react/menu";
import { Button, Icon } from "./primitives";
import { AgentMark, RunDetail } from "./session-parts";
import { CheckField, InputField } from "./forms";
import { RecordDetails, record, strings, text } from "./core-workspace";
import {
  addressDraft,
  buildThread,
  parseDraft,
  readPlanTasks,
  type Member,
  type ThreadItem,
  type ThreadMessage,
  type TurnState,
} from "../session-records";
import type { SessionTeam } from "./use-session-team";
import type { GoalView } from "../../host/projects-fixture.mts";
import type { PodsIconName } from "../../theme/icons";
import "../session.css";

function clock(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

/** Inline code, bold and link labels only. No HTML and nothing navigates. */
function Prose({ body }: { body: string }) {
  const parts = body.split(
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\))/g,
  );
  return (
    <p className="thread-prose">
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        if (part.startsWith("`"))
          return <code key={i}>{part.slice(1, -1)}</code>;
        if (part.startsWith("**"))
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        const [, label, path] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)!;
        return (
          <code key={i} title={path}>
            {label}
          </code>
        );
      })}
    </p>
  );
}

// The sandbox refuses every permission, including the async clipboard.
function copyText(value: string): boolean {
  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  return copied;
}

const delivery = {
  delivered: "included in their next run",
  waiting: "arrives when their next run starts",
  expired: "expired before delivery",
};

function Message({
  message,
  onReply,
  showSender,
}: {
  message: ThreadMessage;
  onReply?: () => void;
  showSender: boolean;
}) {
  const [copied, setCopied] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="thread-message">
      <Prose body={message.body} />
      <div className="thread-message-meta">
        <span className="muted">
          {showSender && `${message.from.name} · `}
          {message.kind} to {message.to.name}
          {message.to.kind === "agent" && ` · ${delivery[message.delivery]}`}
        </span>
        <span className="thread-actions">
          <Button
            ref={trigger}
            variant="ghost"
            size={20}
            aria-label={`Copy message from ${message.from.name}`}
            onClick={() => {
              setCopied(copyText(message.body) ? "Copied" : "Copy failed");
              trigger.current?.focus();
              setTimeout(() => setCopied(undefined), 1400);
            }}
          >
            <Icon name={copied === "Copied" ? "check" : "copy"} />
            {copied}
          </Button>
          {onReply && (
            <Button
              variant="ghost"
              size={20}
              aria-label={`Reply to ${message.from.name}`}
              onClick={onReply}
            >
              <Icon name="reply" />
            </Button>
          )}
        </span>
      </div>
    </div>
  );
}

const states: Record<TurnState, [PodsIconName, string, string]> = {
  working: ["loader", "run", "Working"],
  passed: ["check", "pass", "Passed its protected checks"],
  check_failed: ["x", "fail", "Failed a required check"],
  rejected: ["x", "fail", "Asked for changes"],
  inconclusive: ["help", "attn", "Gave no verdict"],
  check_error: ["alert", "attn", "A check could not run"],
  failed: ["x", "fail", "Run failed"],
  cancelled: ["ban", "idle", "Stopped"],
  uncertain: ["help", "attn", "Outcome unknown. Reconcile before retrying."],
  finished: ["circle", "idle", "Finished. No check result is recorded for it."],
  unlisted: [
    "circle",
    "idle",
    "Finished. The latest team run holds no result for it.",
  ],
};

function Turn({
  item,
  team,
  reply,
}: {
  item: Extract<ThreadItem, { type: "turn" }>;
  team?: SessionTeam;
  reply: (message: ThreadMessage) => (() => void) | undefined;
}) {
  const [icon, tone, words] = states[item.state];
  const [open, setOpen] = useState(false);
  const opened = team?.inspected[item.runKey];
  // The running worker is polled; any other run is what was read on opening.
  const detail = team?.run?.runKey === item.runKey ? team.run : opened?.run;
  return (
    <article className="thread-turn" aria-label={`${item.name}, ${item.role}`}>
      <AgentMark />
      <div className="thread-turn-body">
        <header>
          <strong>{item.name}</strong>
          <span className="muted">{item.role}</span>
          <time dateTime={item.at}>{clock(item.at)}</time>
        </header>
        <button
          type="button"
          className="thread-line"
          aria-expanded={open}
          onClick={() => {
            if (!open) void team?.inspectRun(item.runKey);
            setOpen(!open);
          }}
        >
          <Icon name="terminal" />{" "}
          {item.state === "working" ? "Running" : "Ran"} the {item.taskId} task
          <span className="mono">{item.model}</span>
          <Icon name={open ? "chevronDown" : "chevronRight"} size={12} />
        </button>
        {open &&
          (team && detail ? (
            <RunDetail team={team} run={detail} />
          ) : (
            <p role="status" className="muted">
              {opened?.error ?? "Reading the run…"}
            </p>
          ))}
        {item.messages.map((m) => (
          <Message
            key={m.id}
            message={m}
            showSender={false}
            onReply={reply(m)}
          />
        ))}
        <p className="thread-state" data-tone={tone}>
          <Icon name={icon} />
          {item.state === "passed" && item.role === "reviewer"
            ? "Accepted the work and passed its protected checks"
            : words}
        </p>
      </div>
    </article>
  );
}

function PermissionCards({ team }: { team: SessionTeam }) {
  const run = team.runs.find((r) => r.runKey === team.run?.runKey);
  const name = text(record(run?.agent).name, "The worker");
  return (
    <>
      {team.approvals.map((a) => (
        <section
          className="permission-card"
          key={a.id}
          aria-label="Permission request"
        >
          <AgentMark icon="shield" />
          <div>
            <strong>
              {name} asks for permission: {a.kind}
            </strong>
            <pre>{a.detail ?? "Details unavailable; decline only."}</pre>
            <span className="muted">
              For this run only · expires{" "}
              {a.expiresAt ? clock(a.expiresAt) : "unknown"}
            </span>
          </div>
          <div className="permission-actions">
            <Button
              disabled={team.pending}
              onClick={() => void team.respond(a.id, "decline")}
            >
              Deny
            </Button>
            <Button
              variant="default"
              disabled={
                team.pending ||
                !a.acceptable ||
                !a.expiresAt ||
                Date.parse(a.expiresAt) <= Date.now()
              }
              onClick={() => void team.respond(a.id, "accept")}
            >
              Approve
            </Button>
          </div>
        </section>
      ))}
    </>
  );
}

const teamStates: Record<string, string> = {
  none: "Not authorized",
  ready: "Authorized",
  running: "Running",
  complete: "Complete",
  blocked: "Blocked",
  stopped: "Stopped",
  expired: "Expired",
};

/** The consent to run a plan's tasks. Nothing runs without it. */
function TeamRunCard({
  team,
  onOpenTeam,
}: {
  team: SessionTeam;
  onOpenTeam: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const [again, setAgain] = useState(false);
  const heading = useId();
  useEffect(() => setConsent(false), [team.prepared]);
  const state = text(team.team?.state, "none");
  const tasks = readPlanTasks(team.heads);
  const unassigned = tasks.filter(
    (t) => !team.assignments.some((a) => a.taskId === t.id),
  ).length;
  const granted = team.team?.planRevision;
  const historical = granted !== undefined && granted !== team.planRevision;
  const grant = record(team.prepared?.grant);
  // A finished run folds away until another one is asked for.
  const folded =
    ["complete", "stopped", "blocked", "expired"].includes(state) &&
    !again &&
    !team.prepared &&
    !team.auto;
  return (
    <section className="decision-card" aria-labelledby={heading}>
      <header>
        <Icon name="users" />
        <h3 id={heading}>Team run</h3>
        <span className="muted">
          {team.auto
            ? "Running"
            : state === "running"
              ? "Not advancing"
              : (teamStates[state] ?? state)}
        </span>
      </header>
      {historical && (
        <p className="thread-state" data-tone="attn" role="alert">
          <Icon name="alert" />
          The last team run was for plan r{text(granted)}. Its evidence does not
          apply to the current plan.
        </p>
      )}
      {team.notice && <p role="status">{team.notice}</p>}
      {state === "complete" && !historical && (
        <p className="muted">
          Every task has passed. Another run starts no agent until the plan or
          its checks change.
        </p>
      )}
      {state === "running" && !team.auto && (
        <p className="thread-state" data-tone="attn">
          <Icon name="alert" />
          Nothing is advancing this team run. Choose Run ready tasks to
          continue.
        </p>
      )}
      {folded ? (
        <div className="decision-actions">
          <Button onClick={() => setAgain(true)}>Run the team again</Button>
        </div>
      ) : (
        <>
          <p>
            {tasks.length} {tasks.length === 1 ? "task" : "tasks"} in plan r
            {team.planRevision}, run one after another. Work stays on worker
            branches; nothing is merged into your checkout.
          </p>
          {unassigned > 0 && (
            <p className="thread-state" data-tone="attn">
              <Icon name="alert" />
              {unassigned} {unassigned === 1 ? "task has" : "tasks have"} no
              agent.
              <Button variant="ghost" onClick={onOpenTeam}>
                Open Team
              </Button>
            </p>
          )}
          <div className="decision-fields">
            <InputField
              label="Time limit (minutes)"
              type="number"
              min={1}
              max={60}
              value={team.minutes}
              onChange={(e) => team.setMinutes(e.target.value)}
            />
            <InputField
              label="Repairs per task"
              type="number"
              min={0}
              max={2}
              value={team.repairs}
              onChange={(e) => team.setRepairs(e.target.value)}
            />
          </div>
          {team.prepared && (
            <div className="decision-consent">
              <ul>
                {strings(team.prepared.covers).map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <details>
                <summary>Exact grant</summary>
                <p className="mono">{text(team.prepared.digest)}</p>
                <RecordDetails value={grant} />
              </details>
              <p>
                Protected checks execute agent-written code without an OS
                sandbox. Authorize only for a disposable repository.
              </p>
              <CheckField
                label="I authorize this exact team, provider models, task scopes and protected checks"
                checked={consent}
                onChange={setConsent}
              />
            </div>
          )}
          <div className="decision-actions">
            {team.prepared ? (
              <Button
                variant="default"
                disabled={team.pending || !consent || team.auto}
                onClick={() => void team.authorize()}
              >
                Authorize team
              </Button>
            ) : (
              <Button
                disabled={team.pending || team.auto}
                onClick={() => void team.prepare()}
              >
                Prepare team consent
              </Button>
            )}
            <Button
              variant={state === "ready" ? "default" : "outline"}
              disabled={team.auto || !["ready", "running"].includes(state)}
              onClick={team.start}
            >
              Run ready tasks
            </Button>
            {team.auto && (
              <Button variant="ghost" onClick={team.pause}>
                Stop advancement
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Composer({
  members,
  draft,
  onDraftChange,
  onSend,
  onStop,
  running = false,
  pending = false,
  stopping = false,
  membersKnown = true,
  membersFailed = false,
}: {
  members: readonly Member[];
  membersKnown?: boolean;
  membersFailed?: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend?: (agentId: string, body: string) => void;
  onStop?: () => void;
  running?: boolean;
  pending?: boolean;
  stopping?: boolean;
}) {
  const id = useId();
  const [menu, setMenu] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { recipient, body } = parseDraft(draft, members);
  const sendable = !!(onSend && recipient && body && !pending);
  useLayoutEffect(() => {
    const area = input.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
  }, [draft]);
  // Before the records arrive, an empty list does not mean there is no agent.
  const reason = membersFailed
    ? "The agents in this Session could not be read. Your draft is kept."
    : !membersKnown
      ? "Loading the agents in this Session…"
      : !members.length
        ? "Add an agent to this Session in Team to send a message. Your draft is kept."
        : !recipient
          ? "Press @ to choose an agent. A message to the whole Session is not supported yet."
          : `${recipient.name} receives this when their next run starts, not during a run.`;
  return (
    <div className="session-composer-area">
      <div className="session-composer">
        <button
          type="button"
          className="composer-button"
          aria-label="Add attachment"
          title="Attachments are not supported yet"
          disabled
        >
          <Icon name="plus" />
        </button>
        <Menu.Root open={menu} onOpenChange={setMenu}>
          <Menu.Trigger
            className="composer-button"
            aria-label="Choose an agent"
            title="Choose an agent"
            disabled={!members.length}
          >
            <Icon name="at" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="top" align="start" sideOffset={8}>
              <Menu.Popup className="popup">
                {members.map((m) => (
                  <Menu.Item
                    key={m.agentId}
                    className="menu-item"
                    onClick={() => {
                      onDraftChange(addressDraft(draft, m.name, members));
                      requestAnimationFrame(() => input.current?.focus());
                    }}
                  >
                    <AgentMark />
                    {m.name}
                    <span className="muted">{m.role}</span>
                    {recipient?.agentId === m.agentId && <Icon name="check" />}
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <label className="sr-only" htmlFor={id}>
          Session draft
        </label>
        <textarea
          ref={input}
          id={id}
          rows={1}
          value={draft}
          readOnly={pending}
          maxLength={8000}
          placeholder="Message an agent, or press @ to choose"
          aria-describedby={`${id}-reason`}
          onChange={(e) => {
            if (e.target.value === "@" && members.length) setMenu(true);
            else onDraftChange(e.target.value);
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.altKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (sendable) onSend!(recipient!.agentId, body);
            }
          }}
        />
        {recipient && (
          <span className="composer-model mono" title="Set on the agent">
            {recipient.model} · {recipient.effort}
          </span>
        )}
        {running && !draft.trim() ? (
          <button
            type="button"
            className="composer-send"
            aria-label="Stop team"
            title="Stop team"
            aria-busy={stopping || undefined}
            disabled={stopping}
            onClick={onStop}
          >
            <Icon name="square" />
          </button>
        ) : (
          <button
            type="button"
            className="composer-send"
            aria-label="Send message"
            aria-busy={pending || undefined}
            disabled={!sendable}
            onClick={() => onSend!(recipient!.agentId, body)}
          >
            <Icon name="arrowUp" />
          </button>
        )}
      </div>
      <p
        className="composer-reason"
        id={`${id}-reason`}
        data-show={
          draft.trim() || (membersKnown && !members.length) ? "" : undefined
        }
      >
        {reason}
      </p>
    </div>
  );
}

export function SessionThread({
  team,
  goals,
  goalsLoading = false,
  goalsError,
  retryGoals,
  draft,
  onDraftChange,
  onOpenTeam,
}: {
  /** Absent without a backend connection. */
  team?: SessionTeam;
  goals?: readonly GoalView[];
  goalsLoading?: boolean;
  goalsError?: string;
  retryGoals?: () => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onOpenTeam?: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const latest = useRef(draft);
  latest.current = draft;
  const atEnd = useRef(true);
  const [away, setAway] = useState(false);
  const [replyTo, setReplyTo] = useState<{ id: string; name: string }>();
  const members = team?.members ?? [];
  const items = buildThread({
    goals: goals ?? [],
    members,
    messages: team?.messages ?? [],
    runs: team?.runs ?? [],
    team: team?.team,
  });
  const end = () => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  };
  // New entries follow you only when you are already at the end.
  useLayoutEffect(() => {
    if (atEnd.current) end();
  }, [items.length, team?.approvals.length, team?.prepared]);
  const reply = (message: ThreadMessage) => {
    const sender = members.find((m) => m.agentId === message.from.id);
    if (!sender || message.delivery === "expired" || message.depth >= 3) return;
    return () => {
      setReplyTo({ id: message.id, name: sender.name });
      onDraftChange(addressDraft(draft, sender.name, members));
    };
  };
  const recipient = parseDraft(draft, members).recipient;
  // Changing the recipient drops the reply link; the draft text stays.
  const linked = replyTo && recipient?.name === replyTo.name ? replyTo : null;
  const plan = !!team?.planRevision;
  let note: ReactNode = null;
  if (!team) note = "Conversation history is unavailable for this Session.";
  else if (
    team.loaded &&
    team.runsRead &&
    team.messagesRead &&
    !items.some((i) => i.type !== "goal")
  )
    note = plan
      ? "No agent has run yet."
      : "No agent has run yet. Write the plan in Plan.";
  return (
    <div className="thread-page">
      <div
        className="thread-scroll"
        ref={scroller}
        onScroll={(e) => {
          const box = e.currentTarget;
          atEnd.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 40;
          setAway(!atEnd.current);
        }}
      >
        <div className="thread" role="log" aria-label="Session conversation">
          {team?.error && (
            <p role="alert" className="field-error">
              {team.error}{" "}
              <Button onClick={() => void team.refresh()}>Retry</Button>
            </p>
          )}
          {goalsError && (
            <p role="alert" className="field-error">
              {goalsError}{" "}
              {retryGoals && <Button onClick={retryGoals}>Retry goals</Button>}
            </p>
          )}
          {(goalsLoading || (team && !team.loaded && !team.error)) && (
            <p role="status" className="muted">
              Loading the conversation…
            </p>
          )}
          {items.map((item) =>
            item.type === "goal" ? (
              <div className="thread-goal goal-record" key={item.id}>
                <div className="thread-divider">
                  <span>Goal{item.at && ` · ${clock(item.at)}`}</span>
                </div>
                <span className="muted">To the Session</span>
                <p className="thread-bubble">{item.intent}</p>
              </div>
            ) : item.type === "turn" ? (
              <Turn key={item.id} item={item} team={team} reply={reply} />
            ) : item.type === "notice" ? (
              <p className="thread-divider" data-tone={item.tone} key={item.id}>
                <span>
                  <Icon name={item.tone === "attention" ? "alert" : "flag"} />
                  {item.text}
                </span>
              </p>
            ) : item.message.from.kind === "user" ? (
              <div className="thread-goal" key={item.id}>
                <span className="muted">
                  To {item.message.to.name} · {clock(item.at)}
                </span>
                <p className="thread-bubble">{item.message.body}</p>
                <span className="muted">{delivery[item.message.delivery]}</span>
              </div>
            ) : (
              <article
                className="thread-turn"
                key={item.id}
                aria-label={item.message.from.name}
              >
                <AgentMark
                  icon={
                    item.message.from.kind === "conductor" ? "crown" : "bot"
                  }
                />
                <div className="thread-turn-body">
                  <header>
                    <strong>{item.message.from.name}</strong>
                    <time dateTime={item.at}>{clock(item.at)}</time>
                  </header>
                  <Message
                    message={item.message}
                    showSender={false}
                    onReply={reply(item.message)}
                  />
                </div>
              </article>
            ),
          )}
          {note && <p className="muted thread-note">{note}</p>}
          {team && <PermissionCards team={team} />}
          {team && plan && (
            <TeamRunCard team={team} onOpenTeam={() => onOpenTeam?.()} />
          )}
        </div>
      </div>
      {away && (
        <Button
          className="thread-jump"
          onClick={() => {
            atEnd.current = true;
            setAway(false);
            end();
          }}
        >
          <Icon name="arrowDown" /> Jump to latest
        </Button>
      )}
      <Composer
        members={members}
        membersKnown={!team || team.membersRead}
        membersFailed={!!team && team.teamLoaded && !team.membersRead}
        draft={draft}
        onDraftChange={onDraftChange}
        running={team?.running}
        pending={team?.pending}
        stopping={team?.stopping}
        onStop={team && (() => void team.stop())}
        onSend={
          team &&
          ((agentId, body) => {
            const posted = draft;
            void team.send(agentId, body, linked?.id).then((stored) => {
              if (!stored) return;
              setReplyTo(undefined);
              // Anything typed since sending is the next message.
              if (latest.current === posted) onDraftChange("");
              atEnd.current = true;
            });
          })
        }
      />
    </div>
  );
}
