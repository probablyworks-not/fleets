// F5-1, F5-2, F5-3, F5-6: the agent roster, one agent (edited in place) and
// the form for a new one.
// Agents belong to a project. Saving one stores its identity; nothing runs.
import { useEffect, useRef, useState } from "react";
import type { Json } from "../../host/core-workspace.mts";
import type { SessionView } from "../../host/projects-fixture.mts";
import type { ContractConnection } from "./contract-workspace";
import { record, rows, strings, text, useCore } from "./core-workspace";
import { Button, Icon } from "./primitives";
import { InputField, SelectField } from "./forms";
import { Disclosure } from "./navigation";
import { Card, EmptyState, Skeleton } from "./surfaces";
import { AgentMark } from "./session-parts";
import { ago, type Row } from "../session-records";
import "../session.css";

export type AgentView =
  | { page: "roster" }
  | { page: "agent"; agentId: string; name?: string }
  | { page: "new" };

type Draft = {
  name: string;
  role: string;
  instanceId: string;
  model: string;
  effort: string;
  permission: string;
  /** The stored revision an edit started from. */
  revision?: number;
};
const blank: Draft = {
  name: "",
  role: "backend",
  instanceId: "",
  model: "",
  effort: "medium",
  permission: "read",
};
// An unsaved agent is kept until it is saved or cancelled.
const drafts = new Map<string, Draft>();

export function useAgents(connection: ContractConnection) {
  const api = useCore(connection);
  const [agents, setAgents] = useState<Row[]>();
  const [capabilities, setCapabilities] = useState<Row>();
  const [runs, setRuns] = useState<Row[]>();
  async function load() {
    const list = await api.call("agent.list", {}, true);
    if (list !== undefined) setAgents(rows(record(list).agents));
    const cap = await api.call("agent.capabilities", {}, true);
    if (cap !== undefined) setCapabilities(record(cap));
    const started = await api.call("run.list", {}, true);
    if (started !== undefined) setRuns(rows(started));
  }
  useEffect(() => {
    void load();
  }, [connection.projectId]);
  return { api, agents, capabilities, runs, load };
}

const roleTitle = (capabilities: Row | undefined, id: string) =>
  text(rows(capabilities?.roles).find((r) => r.id === id)?.title, id);
const runsOf = (runs: Row[] | undefined, agentId: string) =>
  (runs ?? [])
    .filter((run) => record(run.agent).agentId === agentId)
    .sort((a, b) => text(b.createdAt, "").localeCompare(text(a.createdAt, "")));

export function HostState({
  connection,
  capabilities,
  onRetry,
}: {
  connection: ContractConnection;
  capabilities: Row | undefined;
  onRetry: () => void;
}) {
  const [note, setNote] = useState<string>();
  if (!capabilities || capabilities.host === "ready") return null;
  return (
    <div className="agent-host" role="status">
      <p>
        <Icon name="circleAlert" size={12} />
        <span>
          The local host is not running, so providers and models cannot be read.
        </span>
      </p>
      <div className="agent-actions">
        <Button
          onClick={() =>
            // Queued like every command: the host runs one at a time.
            void connection
              .run((api) => api.startNativeHost())
              .then((result) => {
                setNote(result.ok ? result.result : result.error.message);
                if (result.ok) onRetry();
              })
          }
        >
          Start local native host
        </Button>
        <Button variant="ghost" onClick={onRetry}>
          Try again
        </Button>
      </div>
      {note && <p className="muted">{note}</p>}
    </div>
  );
}

function CodexSignIn({ capabilities }: { capabilities: Row | undefined }) {
  const home = record(capabilities?.codexSignIn).codexHome;
  if (!home) return null;
  return (
    <Disclosure label="Codex sign-in">
      <p>
        Run this yourself in a terminal. The desktop does not sign in or read
        credentials.
      </p>
      <pre>CODEX_HOME={JSON.stringify(home)} codex login</pre>
    </Disclosure>
  );
}

export function AgentRoster({
  connection,
  projectName,
  onView,
}: {
  connection: ContractConnection;
  projectName: string;
  onView: (view: AgentView) => void;
}) {
  const { api, agents, capabilities, load } = useAgents(connection);
  if (!agents)
    return api.error ? (
      <div role="alert" className="project-error">
        {api.error}
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    ) : (
      <Skeleton label="Loading agents" />
    );
  return (
    <div className="agent-roster">
      <p className="muted">
        Agents of {projectName}. Creating one saves its identity; it starts no
        worker.
      </p>
      <HostState
        connection={connection}
        capabilities={capabilities}
        onRetry={() => void load()}
      />
      {!agents.length ? (
        <EmptyState
          title="No project agents"
          description="Create an implementer and a reviewer, then add them to a Session."
          action={{
            label: "New agent",
            onClick: () => onView({ page: "new" }),
          }}
        />
      ) : (
        <div className="agent-cards">
          {agents.map((agent) => (
            <Card
              key={text(agent.agentId)}
              title={text(agent.name)}
              onClick={() =>
                onView({
                  page: "agent",
                  agentId: text(agent.agentId),
                  name: text(agent.name),
                })
              }
            >
              <span>{roleTitle(capabilities, text(agent.role))}</span>
              <span className="mono">
                {text(agent.provider)} · {text(agent.model)} ·{" "}
                {text(agent.effort)}
              </span>
              {agent.status !== "active" && <span>Disabled</span>}
            </Card>
          ))}
        </div>
      )}
      <CodexSignIn capabilities={capabilities} />
    </div>
  );
}

/** The agent being typed, what stops it being saved, and saving it. */
function useAgentDraft(
  connection: ContractConnection,
  agentId: string | undefined,
  { api, agents, capabilities }: ReturnType<typeof useAgents>,
) {
  const slot = `${connection.projectId}:${agentId ?? "new"}`;
  const [held, setHeld] = useState(() => ({ slot, draft: drafts.get(slot) }));
  const draft = held.slot === slot ? held.draft : drafts.get(slot);
  const intent = useRef(crypto.randomUUID());
  const existing = agents?.find((a) => a.agentId === agentId);
  const form: Draft =
    draft ??
    (existing
      ? {
          name: text(existing.name, ""),
          role: text(existing.role, "backend"),
          instanceId: text(existing.instanceId, ""),
          model: text(existing.model, ""),
          effort: text(existing.effort, "medium"),
          permission: text(existing.permission, "read"),
          revision: Number(existing.revision ?? 0),
        }
      : blank);
  function change(patch: Partial<Draft>) {
    const next = { ...form, ...patch };
    drafts.set(slot, next);
    setHeld({ slot, draft: next });
    intent.current = crypto.randomUUID();
  }
  function discard() {
    drafts.delete(slot);
    setHeld({ slot, draft: undefined });
  }
  const roles = rows(capabilities?.roles);
  const role = roles.find((r) => r.id === form.role);
  const providers = rows(capabilities?.providers);
  const models = providers.flatMap((provider) =>
    strings(provider.models).map((model) => ({
      value: `${text(provider.instanceId)}\n${model}`,
      label: `${text(provider.provider)} · ${model}${providers.filter((p) => p.provider === provider.provider).length > 1 ? ` · ${text(provider.instanceId)}` : ""}${provider.launchable === true ? "" : " · launch unavailable"}`,
    })),
  );
  const chosen = providers.find((p) => p.instanceId === form.instanceId);
  const name = form.name.trim();
  const taken = agents?.some(
    (a) =>
      a.agentId !== agentId &&
      a.status === "active" &&
      text(a.name, "").toLowerCase() === name.toLowerCase(),
  );
  const reason =
    capabilities?.host !== "ready"
      ? "Start the local host to choose a model and save."
      : !name
        ? "Give it a name."
        : taken
          ? "Another agent in this project has that name."
          : !strings(chosen?.models).includes(form.model)
            ? "Choose a model the host reports."
            : !role
              ? "Choose a role."
              : undefined;
  /** Returns the saved agent, or nothing when it was not saved. */
  async function save() {
    if (reason || api.pending) return;
    const config: Record<string, Json> = {
      name,
      role: form.role,
      provider: chosen?.provider ?? "",
      instanceId: form.instanceId,
      model: form.model,
      effort: form.effort,
      permission: form.permission,
      idempotencyKey: intent.current,
    };
    const result = await api.call(
      agentId ? "agent.update" : "agent.create",
      {
        ...config,
        // The revision the edit began at, so a newer one is not overwritten.
        ...(agentId ? { agentId, expectedRevision: form.revision ?? 0 } : {}),
      },
      true,
    );
    if (result === undefined) return;
    discard();
    return { agentId: text(record(result).agentId), name };
  }
  return { form, change, discard, reason, save, roles, role, models };
}
type AgentDraft = ReturnType<typeof useAgentDraft>;

function NameField({
  draft,
  autoFocus,
}: {
  draft: AgentDraft;
  autoFocus?: boolean;
}) {
  return (
    <InputField
      label="Name"
      placeholder="A name, like Rune"
      value={draft.form.name}
      maxLength={64}
      autoFocus={autoFocus}
      onChange={(e) => draft.change({ name: e.target.value })}
    />
  );
}

/** Role, model and effort, as the host reports them. */
function ChoiceFields({
  draft,
  capabilities,
}: {
  draft: AgentDraft;
  capabilities: Row | undefined;
}) {
  const { form, change, roles, models } = draft;
  return (
    <>
      <SelectField
        label="Role"
        value={form.role}
        onChange={(value) =>
          change({
            role: value,
            permission:
              roles.find((r) => r.id === value)?.mayWrite === true
                ? form.permission
                : "read",
          })
        }
        options={roles.map((r) => ({
          value: text(r.id),
          label: text(r.title),
        }))}
      />
      <SelectField
        label="Model"
        value={form.model ? `${form.instanceId}\n${form.model}` : ""}
        disabled={!models.length}
        onChange={(value) => {
          const [instanceId = "", model = ""] = value.split("\n");
          change({ instanceId, model });
        }}
        options={models}
      />
      <SelectField
        label="Effort"
        value={form.effort}
        onChange={(effort) => change({ effort })}
        options={strings(capabilities?.efforts).map((v) => ({
          value: v,
          label: v,
        }))}
      />
    </>
  );
}

function AccessField({ draft }: { draft: AgentDraft }) {
  const { form, change, role } = draft;
  return (
    <div className="agent-option">
      <span id="agent-access">Access</span>
      <div
        className="agent-actions"
        role="group"
        aria-labelledby="agent-access"
      >
        <Button
          type="button"
          aria-pressed={form.permission === "write"}
          disabled={role?.mayWrite !== true}
          onClick={() => change({ permission: "write" })}
        >
          Writes files
        </Button>
        <Button
          type="button"
          aria-pressed={form.permission === "read"}
          onClick={() => change({ permission: "read" })}
        >
          Read-only
        </Button>
      </div>
    </div>
  );
}

const writeRule =
  "One writer per overlapping path. A Session contract names what it may write and can never be widened by these settings.";

/** Escape discards or leaves, unless something nearer already used it. */
function useEscape(active: boolean, action: () => void) {
  useEffect(() => {
    if (!active) return;
    function key(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("[role=dialog],[role=listbox],[role=menu]")
      )
        action();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
}

export function AgentPage({
  connection,
  agentId,
  sessions,
  onView,
  onOpenSession,
}: {
  connection: ContractConnection;
  agentId: string;
  sessions: readonly SessionView[];
  onView: (view: AgentView) => void;
  onOpenSession: (session: SessionView) => void;
}) {
  const data = useAgents(connection);
  const { api, agents, capabilities, runs, load } = data;
  const [editing, setEditing] = useState(false);
  const draft = useAgentDraft(connection, agentId, data);
  const [confirming, setConfirming] = useState(false);
  const key = useRef(crypto.randomUUID());
  const agent = agents?.find((a) => a.agentId === agentId);
  function cancelEdit() {
    draft.discard();
    setEditing(false);
  }
  useEscape(editing, cancelEdit);
  async function saveEdit() {
    const saved = await draft.save();
    if (!saved) return;
    setEditing(false);
    onView({ page: "agent", agentId, name: saved.name });
    await load();
  }
  if (!agent)
    return api.error ? (
      <div role="alert" className="project-error">
        {api.error}
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    ) : agents ? (
      <EmptyState
        title="Agent not found"
        description="It is not registered in this project."
        action={{
          label: "All agents",
          onClick: () => onView({ page: "roster" }),
        }}
      />
    ) : (
      <Skeleton label="Loading the agent" />
    );
  const role = rows(capabilities?.roles).find((r) => r.id === agent.role);
  const writes = agent.permission === "write";
  const mine = runsOf(runs, agentId);
  const latest = mine[0];
  const session = latest && sessions.find((s) => s.id === latest.seshId);
  async function disable() {
    const result = await api.call(
      "agent.disable",
      {
        agentId: agentId,
        expectedRevision: agent!.revision ?? 0,
        idempotencyKey: key.current,
      },
      true,
    );
    if (result !== undefined) {
      setConfirming(false);
      key.current = crypto.randomUUID();
      await load();
    }
  }
  return (
    <div className="agent-page">
      <header className="agent-title">
        <AgentMark size={32} />
        <div>
          <h2>{text(agent.name)}</h2>
          <p className="muted">
            {roleTitle(capabilities, text(agent.role))}
            {agent.status !== "active" && " · Disabled"}
          </p>
        </div>
      </header>
      {api.error && (
        <p role="alert" className="field-error">
          {api.error}
        </p>
      )}
      <div className="agent-columns">
        <div>
          <h3>Purpose</h3>
          <p>{text(role?.summary, "No description for this role.")}</p>
          <h3>What it can do</h3>
          <ul className="agent-can">
            <li>
              <Icon name="check" size={12} /> Read the files its task names
            </li>
            {writes && (
              <li>
                <Icon name="check" size={12} /> Write the files its task names,
                in its own worktree
              </li>
            )}
          </ul>
          <h3>What it can’t do</h3>
          <ul className="agent-can">
            <li>
              <Icon name="ban" size={12} />{" "}
              {writes ? "Write outside its task’s files" : "Change any file"}
            </li>
            <li>
              <Icon name="ban" size={12} /> Mark its own work as verified
            </li>
          </ul>
          <h3>Performance</h3>
          <p className="muted">
            {!runs
              ? "Runs have not been read."
              : !mine.length
                ? "Not enough runs yet."
                : `${mine.length} ${mine.length === 1 ? "run" : "runs"} recorded. Verified share, repairs and escalations are not tracked per agent.`}
          </p>
        </div>
        <aside className="agent-settings" aria-label="Settings">
          <div className="agent-settings-head">
            <h3>Settings</h3>
            {editing ? (
              // What was typed is kept; Cancel is what discards it.
              <Button onClick={() => setEditing(false)}>Done</Button>
            ) : (
              <Button
                disabled={agent.status !== "active"}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
            )}
          </div>
          <h4>Latest run</h4>
          {latest ? (
            <>
              <p>
                {text(latest.taskId)} · {text(latest.attempt, "unknown")} ·{" "}
                {ago(text(latest.createdAt, ""))}
              </p>
              {session && (
                <Button onClick={() => onOpenSession(session)}>
                  Open its Session
                </Button>
              )}
            </>
          ) : (
            <p className="muted">No run yet.</p>
          )}
          {editing ? (
            <form
              className="agent-edit"
              aria-label="Edit agent"
              onSubmit={(event) => {
                event.preventDefault();
                void saveEdit();
              }}
            >
              <HostState
                connection={connection}
                capabilities={capabilities}
                onRetry={() => void load()}
              />
              <NameField draft={draft} autoFocus />
              <ChoiceFields draft={draft} capabilities={capabilities} />
              <AccessField draft={draft} />
              <p className="muted">{writeRule}</p>
              <div className="agent-actions">
                <Button
                  type="submit"
                  variant="default"
                  disabled={!!draft.reason || api.pending}
                >
                  Save
                </Button>
                <Button type="button" onClick={cancelEdit}>
                  Cancel
                </Button>
              </div>
              {draft.reason && (
                <p className="muted agent-reason">{draft.reason}</p>
              )}
            </form>
          ) : (
            <>
              <h4>Model</h4>
              <p className="mono">
                {text(agent.provider)} · {text(agent.model)} ·{" "}
                {text(agent.effort)}
              </p>
              <h4>Access</h4>
              <p>{writes ? "Writes files" : "Read-only"}</p>
              <p className="muted">
                Each Session contract names the paths it may write.
              </p>
              {agent.status === "active" &&
                (confirming ? (
                  <div className="agent-actions">
                    <Button onClick={() => setConfirming(false)}>Cancel</Button>
                    <Button
                      variant="destructive"
                      disabled={api.pending}
                      onClick={() => void disable()}
                    >
                      Disable agent
                    </Button>
                  </div>
                ) : (
                  <Button variant="ghost" onClick={() => setConfirming(true)}>
                    Disable
                  </Button>
                ))}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

export function AgentForm({
  connection,
  projectName,
  onView,
}: {
  connection: ContractConnection;
  projectName: string;
  onView: (view: AgentView) => void;
}) {
  const data = useAgents(connection);
  const { api, agents, capabilities, load } = data;
  const draft = useAgentDraft(connection, undefined, data);
  const roster: AgentView = { page: "roster" };
  // Escape only leaves; what was typed is there next time.
  useEscape(true, () => onView(roster));
  if (!agents)
    return api.error ? (
      <div role="alert" className="project-error">
        {api.error}
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    ) : (
      <Skeleton label="Loading the form" />
    );
  async function create() {
    const saved = await draft.save();
    if (saved) onView({ page: "agent", ...saved });
  }
  return (
    <form
      className="agent-form"
      aria-label="New agent"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <AgentMark size={32} />
      <HostState
        connection={connection}
        capabilities={capabilities}
        onRetry={() => void load()}
      />
      <NameField draft={draft} autoFocus />
      <div className="agent-options">
        <ChoiceFields draft={draft} capabilities={capabilities} />
        <div className="agent-option">
          <span>Works in</span>
          <span>{projectName}</span>
        </div>
        <AccessField draft={draft} />
        <p className="muted">
          {draft.role?.mayWrite === false ? "This role does not write. " : ""}
          {writeRule}
        </p>
      </div>
      {api.error && (
        <p role="alert" className="field-error">
          {api.error}
        </p>
      )}
      <div className="agent-submit">
        <Button
          type="button"
          onClick={() => {
            draft.discard();
            onView(roster);
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="default"
          disabled={!!draft.reason || api.pending}
        >
          Create agent
        </Button>
      </div>
      {draft.reason && <p className="muted agent-reason">{draft.reason}</p>}
      {draft.roles.length > 0 && (
        <section aria-label="Start from a role" className="agent-presets">
          <h3>Start from a role</h3>
          <div className="agent-cards">
            {draft.roles.map((preset) => (
              <Card
                key={text(preset.id)}
                title={text(preset.title)}
                selected={draft.form.role === preset.id}
                onClick={() =>
                  draft.change({
                    role: text(preset.id),
                    permission: preset.mayWrite === true ? "write" : "read",
                  })
                }
              >
                {text(preset.summary, "")}
              </Card>
            ))}
          </div>
        </section>
      )}
      <CodexSignIn capabilities={capabilities} />
    </form>
  );
}
