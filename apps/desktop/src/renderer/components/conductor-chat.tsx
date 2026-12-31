// The person's conversation with the Conductor (ADR-024), in the F2.2 dock.
// Every line is a stored record. A suggested ticket is a Session only after the
// person creates it.
import { useEffect, useRef, useState } from "react";
import { Button, Icon } from "./primitives";
import { record, rows, strings, text, useCore } from "./core-workspace";
import { HostState } from "./agents-pages";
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
const providerName = (id: string) =>
  id === "claude" ? "Claude" : id === "codex" ? "Codex" : id;

/** Claude is the Conductor. Nothing else is chosen on the person's behalf. */
function preferred(providers: Row[]): string {
  const claude = providers.find(
    (p) => p.provider === "claude" && p.launchable === true,
  );
  if (!claude) return "";
  const models = strings(claude.models);
  const model = models.find((m) => m.includes("opus")) ?? models[0];
  return model ? `${text(claude.instanceId)}\n${model}` : "";
}

function Ticket({
  ticket,
  busy,
  onCreate,
  onOpen,
}: {
  ticket: Row;
  busy: boolean;
  onCreate: () => void;
  onOpen: () => void;
}) {
  const done = strings(ticket.doneWhen);
  const roles = strings(ticket.roles);
  const created = typeof ticket.seshId === "string";
  return (
    <div className="chat-ticket">
      <strong>{text(ticket.title)}</strong>
      <p>{text(ticket.goal)}</p>
      {done.length > 0 && (
        <ul aria-label="Done when">
          {done.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="chat-ticket-foot">
        <span className="muted">{roles.join(" · ")}</span>
        {created ? (
          <Button onClick={onOpen}>
            <Icon name="check" size={12} /> Open ticket
          </Button>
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
  const [conversation, setConversation] = useState<Row>();
  const [capabilities, setCapabilities] = useState<Row>();
  const [chosen, setChosen] = useKept(`conductor:${connection.projectId}`, "");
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
  const last = messages.at(-1);
  const made = rows(last?.tickets).filter((t) => t.seshId).length;
  // The engine notice below the list shortens it, so that counts too.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, last?.state, made, capabilities?.host]);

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
        effort: "medium",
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

  const failure = sender.error ?? maker.error ?? reader.error;
  return (
    <div className="conductor-dock-body">
      <div className="conductor-dock-messages" aria-live="polite">
        {conversation?.older === true && (
          <p className="muted">Older messages are saved but not shown here.</p>
        )}
        {conversation && !messages.length && (
          <p className="conductor-bubble">
            I am your point of contact for {projectName}. Ask me about it, or
            tell me what you want done and I will turn it into tickets.
          </p>
        )}
        {messages.map((message) => (
          <div className="chat-turn" key={text(message.turnKey)}>
            <p className="chat-mine">{text(message.text)}</p>
            <div className="chat-reply">
              <span className="chat-who">
                <Icon name="crown" size={12} /> Conductor
                <span className="muted">
                  {text(message.model)} · {clock(message.at)}
                </span>
              </span>
              {strings(message.read).length > 0 && (
                <p className="muted">Read {strings(message.read).join(", ")}</p>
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
                <p className="chat-words">{text(message.reply)}</p>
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
          <label className="sr-only" htmlFor="conductor-model">
            Conductor model
          </label>
          <select
            id="conductor-model"
            value={selection}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="" disabled>
              Choose a model
            </option>
            {providers.flatMap((p) =>
              strings(p.models).map((name) => (
                <option
                  key={`${text(p.instanceId)}/${name}`}
                  value={`${text(p.instanceId)}\n${name}`}
                  disabled={p.launchable !== true}
                >
                  {providerName(text(p.provider))} · {name}
                </option>
              )),
            )}
          </select>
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
