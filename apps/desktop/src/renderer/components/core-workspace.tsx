import { useEffect, useRef, useState } from "react";
import type { CoreOperation, Json } from "../../host/core-workspace.mts";
import type { ContractConnection } from "./contract-workspace";
import { Button } from "./primitives";
import { InputField, SelectField, TextareaField, CheckField } from "./forms";
import { Disclosure } from "./navigation";
import { EmptyState } from "./surfaces";
import { readRunView } from "../../host/run-view.mts";
import "../core-workspace.css";
export const record = (v: unknown): Record<string, Json> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, Json>)
    : {};
export const rows = (v: unknown): Record<string, Json>[] =>
  Array.isArray(v) ? v.map(record) : [];
export const text = (v: unknown, fallback = "Unknown") =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean"
    ? String(v)
    : fallback;
export const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const key = () => crypto.randomUUID();
export function useCore(connection: ContractConnection, scopeKey = "") {
  const [pending, setPending] = useState(false),
    [error, setError] = useState<string>();
  const [errorCode, setErrorCode] = useState<string>();
  const failedOperation = useRef<CoreOperation | undefined>(undefined);
  const scopeIdentity = `${connection.projectId}:${connection.sessionId}:${scopeKey}`;
  const currentIdentity = useRef(scopeIdentity);
  currentIdentity.current = scopeIdentity;
  const busy = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    generation.current++;
    return () => {
      generation.current++;
    };
  }, [connection.projectId, connection.sessionId]);
  async function call(
    operation: CoreOperation,
    input: Record<string, Json> = {},
    projectOnly = false,
  ): Promise<Json | undefined> {
    if (busy.current) return;
    const g = generation.current,
      requestedIdentity = scopeIdentity;
    busy.current = true;
    setPending(true);
    try {
      const result = await connection.run((api) =>
        api.core({
          projectId: connection.projectId,
          ...(!projectOnly ? { sessionId: connection.sessionId } : {}),
          operation,
          input,
        }),
      );
      if (
        g !== generation.current ||
        currentIdentity.current !== requestedIdentity
      )
        return;
      if (!result.ok) {
        failedOperation.current = operation;
        setErrorCode(result.error.code);
        setError(`${result.error.message} (${result.error.code})`);
        return;
      }
      if (failedOperation.current === operation) {
        failedOperation.current = undefined;
        setError(undefined);
        setErrorCode(undefined);
      }
      return result.result;
    } catch {
      if (g === generation.current)
        setError(
          "Response unavailable. Refresh or reconcile before repeating a mutation.",
        );
    } finally {
      busy.current = false;
      if (g === generation.current) setPending(false);
    }
  }
  return { call, pending, error, errorCode };
}
export function RecordDetails({ value }: { value: unknown }) {
  if (value === null || value === undefined)
    return <span className="muted">Unknown</span>;
  if (typeof value !== "object")
    return <span className="core-text">{String(value)}</span>;
  if (Array.isArray(value))
    return value.length ? (
      <ol>
        {value.map((v, i) => (
          <li key={i}>
            <RecordDetails value={v} />
          </li>
        ))}
      </ol>
    ) : (
      <span className="muted">None reported</span>
    );
  return (
    <dl className="core-details">
      {Object.entries(value).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>
            <RecordDetails value={v} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function CoreError({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="field-error">
      {error}
    </p>
  ) : null;
}
export function AgentsWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const api = useCore(connection);
  const [agents, setAgents] = useState<Record<string, Json>[]>(),
    [cap, setCap] = useState<Record<string, Json>>(),
    [members, setMembers] = useState<string[]>([]),
    [heads, setHeads] = useState<Record<string, Json>>();
  const [selected, setSelected] = useState<Record<string, Json>>(),
    [name, setName] = useState(""),
    [role, setRole] = useState("backend"),
    [instance, setInstance] = useState(""),
    [model, setModel] = useState(""),
    [effort, setEffort] = useState("medium"),
    [permission, setPermission] = useState("read"),
    [task, setTask] = useState("");
  const [intentKey, setIntentKey] = useState(key);
  async function refresh() {
    const a = await api.call("agent.list", {}, true);
    if (a !== undefined) setAgents(rows(record(a).agents));
    const c = await api.call("agent.capabilities", {}, true);
    if (c !== undefined) setCap(record(c));
    const m = await api.call("session.member.list");
    if (m !== undefined)
      setMembers(rows(record(m).members).map((a) => text(a.agentId)));
    const h = await api.call("plan.heads");
    if (h !== undefined) setHeads(record(h));
  }
  useEffect(() => {
    void refresh();
  }, []);
  const providers = rows(cap?.providers),
    provider = providers.find((p) => p.instanceId === instance),
    roles = rows(cap?.roles),
    models = strings(provider?.models);
  function edit(a?: Record<string, Json>) {
    setSelected(a);
    setName(a ? text(a.name, "") : "");
    setRole(a ? text(a.role) : "backend");
    setInstance(a ? text(a.instanceId, "") : "");
    setModel(a ? text(a.model, "") : "");
    setEffort(a ? text(a.effort) : "medium");
    setPermission(a ? text(a.permission) : "read");
    setIntentKey(key());
  }
  async function save() {
    const config = {
      name,
      role,
      provider: provider?.provider ?? "",
      instanceId: instance,
      model,
      effort,
      permission,
      idempotencyKey: intentKey,
    };
    const result = await api.call(
      selected ? "agent.update" : "agent.create",
      {
        ...config,
        ...(selected
          ? { agentId: selected.agentId, expectedRevision: selected.revision }
          : {}),
      },
      true,
    );
    if (result !== undefined) {
      edit(record(result));
      await refresh();
    }
  }
  return (
    <section className="core-workspace" aria-label="Project agents">
      <h3>Project agents</h3>
      <p>Creating an agent saves its identity. It starts no worker.</p>
      <Button disabled={api.pending} onClick={() => void refresh()}>
        Refresh agents and capabilities
      </Button>
      <CoreError error={api.error} />
      {cap && (
        <p>
          Host: {text(cap.host)} ·{" "}
          {text(cap.reason, "Capabilities reported by the local host.")}
        </p>
      )}
      {record(cap?.codexSignIn).codexHome && (
        <Disclosure label="Codex sign-in">
          <p>
            Run this yourself in a terminal. The desktop does not sign in or
            read credentials.
          </p>
          <pre>
            CODEX_HOME={JSON.stringify(record(cap?.codexSignIn).codexHome)}{" "}
            codex login
          </pre>
        </Disclosure>
      )}
      {agents === undefined ? (
        <p role="status">Loading agents…</p>
      ) : agents.length === 0 ? (
        <EmptyState
          title="No project agents"
          description="Start the local host to discover supported providers, then create an implementer and reviewer."
        />
      ) : (
        <ul className="core-records">
          {agents.map((a) => (
            <li key={text(a.agentId)}>
              <Button onClick={() => edit(a)}>
                {text(a.name)} · {text(a.role)} · {text(a.provider)}
              </Button>
              <p>
                {text(a.status)} · revision {text(a.revision)} ·{" "}
                {text(a.agentId)}
              </p>
              <p>
                {text(a.model)} · {text(a.permission)} ·{" "}
                {members.includes(text(a.agentId))
                  ? "Session member"
                  : "Not in this Session"}
              </p>
              <Button
                disabled={api.pending || a.status !== "active"}
                onClick={() =>
                  void api
                    .call(
                      members.includes(text(a.agentId))
                        ? "session.member.remove"
                        : "session.member.add",
                      { agentId: a.agentId, idempotencyKey: key() },
                    )
                    .then(refresh)
                }
              >
                {members.includes(text(a.agentId))
                  ? "Remove from Session"
                  : "Add to Session"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <h4>{selected ? "Edit agent" : "Create named agent"}</h4>
      <div className="core-form">
        <InputField
          label="Agent name"
          value={name}
          maxLength={64}
          onChange={(e) => {
            setName(e.target.value);
            setIntentKey(key());
          }}
        />
        <SelectField
          label="Role"
          value={role}
          onChange={(v) => {
            setRole(v);
            setPermission("read");
            setIntentKey(key());
          }}
          options={roles.map((r) => ({
            value: text(r.id),
            label: text(r.title),
          }))}
        />
        <SelectField
          label="Provider instance"
          value={instance}
          onChange={(v) => {
            setInstance(v);
            setModel("");
            setIntentKey(key());
          }}
          options={providers.map((p) => ({
            value: text(p.instanceId),
            label: `${text(p.provider)} · ${text(p.instanceId)}${p.launchable !== true ? " · launch unavailable" : ""}`,
          }))}
        />
        <SelectField
          label="Supported model"
          value={model}
          onChange={(v) => {
            setModel(v);
            setIntentKey(key());
          }}
          options={models.map((m) => ({ value: m, label: m }))}
        />
        <SelectField
          label="Effort"
          value={effort}
          onChange={(v) => {
            setEffort(v);
            setIntentKey(key());
          }}
          options={strings(cap?.efforts).map((v) => ({ value: v, label: v }))}
        />
        <SelectField
          label="Permission scope"
          value={permission}
          onChange={(v) => {
            setPermission(v);
            setIntentKey(key());
          }}
          options={[
            { value: "read", label: "Read scoped task files" },
            {
              value: "write",
              label: "Write scoped task files",
              disabled: roles.find((r) => r.id === role)?.mayWrite !== true,
            },
          ]}
        />
      </div>
      {provider && (
        <p>
          Launch availability:{" "}
          {provider.launchable === true ? "Available" : "Unavailable"} ·{" "}
          {text(provider.reason, "No refusal reported")}
        </p>
      )}
      <Button
        disabled={
          api.pending ||
          !name.trim() ||
          !models.includes(model) ||
          !roles.some((r) => r.id === role)
        }
        onClick={() => void save()}
      >
        {selected ? "Save agent revision" : "Create agent"}
      </Button>{" "}
      <Button onClick={() => edit()}>New agent</Button>
      {selected && (
        <>
          <Button
            disabled={api.pending || selected.status !== "active"}
            onClick={() =>
              void api
                .call(
                  "agent.disable",
                  {
                    agentId: selected.agentId,
                    expectedRevision: selected.revision,
                    idempotencyKey: key(),
                  },
                  true,
                )
                .then(async (r) => {
                  if (r !== undefined) {
                    edit(record(r));
                    await refresh();
                  }
                })
            }
          >
            Disable agent
          </Button>
          <h4>Task assignment</h4>
          <SelectField
            label="Current task"
            value={task}
            onChange={setTask}
            options={rows(
              record(heads?.plan).contract &&
                record(record(heads?.plan).contract).tasks,
            ).map((t) => ({
              value: text(t.id),
              label: `${text(t.id)} · ${text(t.role)}`,
            }))}
          />
          <Button
            disabled={
              api.pending || !task || !members.includes(text(selected.agentId))
            }
            onClick={() =>
              void api
                .call("task.assign", {
                  taskId: task,
                  planRevision: record(heads?.plan).revision,
                  agentId: selected.agentId,
                  idempotencyKey: key(),
                })
                .then(refresh)
            }
          >
            Assign selected agent
          </Button>
        </>
      )}
    </section>
  );
}

export function TaskStateList({
  tasks,
  onSelectRun,
}: {
  tasks: unknown;
  onSelectRun?: (key: string) => void;
}) {
  return (
    <ul className="core-records">
      {rows(tasks).map((t) => (
        <li key={text(t.taskId)}>
          <strong>
            {text(t.taskId)} · {text(t.role)} · {text(t.state, "Unknown")}
          </strong>
          <p>
            Agent {text(t.agentId)} · dependencies{" "}
            {strings(t.dependsOn).join(", ") || "none"} · repairs{" "}
            {text(t.repairs)}
          </p>
          <ul>
            {strings(t.runKeys).map((run) => (
              <li key={run}>
                <Button
                  onClick={() => onSelectRun?.(run)}
                  disabled={!onSelectRun}
                >
                  Inspect run {run}
                </Button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function TeamWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const api = useCore(connection);
  const [messageCursor, setMessageCursor] = useState<number | null>(null),
    [moreMessages, setMoreMessages] = useState(false);
  const [view, setView] = useState<Record<string, Json>>(),
    [prepared, setPrepared] = useState<Record<string, Json>>(),
    [consent, setConsent] = useState(false),
    [auto, setAuto] = useState(false),
    [minutes, setMinutes] = useState("30"),
    [repairs, setRepairs] = useState("1"),
    [heads, setHeads] = useState<Record<string, Json>>(),
    [assignments, setAssignments] = useState<Record<string, Json>>(),
    [messages, setMessages] = useState<Record<string, Json>[]>([]),
    [members, setMembers] = useState<Record<string, Json>[]>([]),
    [recipient, setRecipient] = useState(""),
    [body, setBody] = useState(""),
    [kind, setKind] = useState("note"),
    [replyTo, setReplyTo] = useState(""),
    [run, setRun] = useState<Record<string, Json>>(),
    [notice, setNotice] = useState("");
  const [messageKey, setMessageKey] = useState(key);
  useEffect(() => {
    setMessageKey(key());
  }, [recipient, body, kind, replyTo]);
  const grant = record(prepared?.grant),
    [grantId, setGrantId] = useState<string>(),
    [intentKey, setIntentKey] = useState(key);
  const current = useRef(true),
    advancing = useRef(false);
  async function refresh() {
    const h = await api.call("plan.heads");
    if (h !== undefined) setHeads(record(h));
    const a = await api.call("task.assignments");
    if (a !== undefined) setAssignments(record(a));
    const t = await api.call("team.status", grantId ? { grantId } : {});
    if (t !== undefined) setView(record(t));
    const m = await api.call("message.list", { limit: 200 });
    if (m !== undefined) {
      const r = record(m);
      setMessages(rows(r.messages));
      setMessageCursor(
        typeof r.nextAfterSequence === "number" ? r.nextAfterSequence : null,
      );
      setMoreMessages(rows(r.messages).length === 200);
    }
    const members = await api.call("session.member.list");
    if (members !== undefined) setMembers(rows(record(members).members));
  }
  useEffect(() => {
    current.current = true;
    void refresh();
    return () => {
      current.current = false;
    };
  }, []);
  async function advance() {
    if (advancing.current) return;
    advancing.current = true;
    try {
      const r = await api.call("team.advance", grantId ? { grantId } : {});
      if (!current.current) return;
      if (r === undefined) {
        setAuto(false);
        return;
      }
      const result = record(r);
      setNotice(
        `Conductor: ${text(result.state)}${result.detail ? " · " + text(result.detail) : ""}`,
      );
      if (typeof result.runKey === "string") {
        const status = await api.call("run.status", { runKey: result.runKey });
        if (status !== undefined) setRun(record(status));
      }
      if (!["started", "running", "busy"].includes(text(result.state)))
        setAuto(false);
      const v = await api.call("team.status", grantId ? { grantId } : {});
      if (v !== undefined) setView(record(v));
    } finally {
      advancing.current = false;
    }
  }
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => void advance(), 3000);
    return () => clearInterval(timer);
  }, [auto, grantId]);
  const options = {
    planRevision: record(heads?.plan).revision ?? 0,
    executeCandidateChecks: true,
    timeoutMinutes: Number(minutes),
    maxRepairs: Number(repairs),
  };
  const permissions =
    run && typeof run.runKey === "string"
      ? (readRunView(run, run.runKey)?.approvals ?? [])
      : [];
  return (
    <section className="core-workspace" aria-label="Conductor team">
      <h3>Team and tasks</h3>
      <p>
        Agents execute sequentially. Dependency checks, reviewer verdicts,
        bounded repairs and protected checks are handled by Flock. Verified work
        remains on the worker branch; it is not merged into your checkout.
      </p>
      <Button disabled={api.pending} onClick={() => void refresh()}>
        Refresh current team
      </Button>
      <CoreError error={api.error} />
      {notice && <p role="status">{notice}</p>}
      <h4>Current plan</h4>
      {heads ? (
        <>
          <p>
            Revision {text(record(heads.plan).revision)} ·{" "}
            {text(record(heads.plan).digest)}
          </p>
          <ul>
            {rows(record(record(heads.plan).contract).tasks).map((t) => (
              <li key={text(t.id)}>
                <strong>
                  {text(t.id)} · {text(t.role)}
                </strong>
                <p>
                  {text(t.expectedResult)} · depends on{" "}
                  {strings(t.dependsOn).join(", ") || "none"}
                </p>
                <p>
                  Agent:{" "}
                  {text(
                    rows(assignments?.assignments).find(
                      (a) => a.taskId === t.id,
                    )?.agentId,
                    "Unassigned",
                  )}
                </p>
                <RecordDetails
                  value={rows(heads.tasks).find((h) => h.taskId === t.id)}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Current plan unavailable. Refresh after staffing.</p>
      )}
      <div className="core-form">
        <InputField
          label="Team timeout minutes"
          type="number"
          min={1}
          max={60}
          value={minutes}
          onChange={(e) => {
            setMinutes(e.target.value);
            setPrepared(undefined);
            setConsent(false);
          }}
        />
        <InputField
          label="Maximum repairs per task"
          type="number"
          min={0}
          max={2}
          value={repairs}
          onChange={(e) => {
            setRepairs(e.target.value);
            setPrepared(undefined);
            setConsent(false);
          }}
        />
      </div>
      <Button
        disabled={api.pending || !record(heads?.plan).revision || auto}
        onClick={() =>
          void api.call("team.prepare", options).then((r) => {
            if (r !== undefined) {
              setPrepared(record(r));
              setConsent(false);
              setIntentKey(key());
            }
          })
        }
      >
        Prepare team consent
      </Button>
      {prepared && (
        <section className="execution-permission">
          <h4>Exact team authorization</h4>
          <p>Digest: {text(prepared.digest)}</p>
          <ul>
            {strings(prepared.covers).map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <RecordDetails value={grant} />
          <p>
            Protected checks execute agent-written code without an OS sandbox.
            Authorize only for the displayed disposable repository and bounded
            team.
          </p>
          <CheckField
            label="I authorize this exact team, provider models, task scopes and protected checks"
            checked={consent}
            onChange={setConsent}
          />
          <Button
            disabled={api.pending || !consent || auto}
            onClick={() =>
              void api
                .call("team.authorize", {
                  ...options,
                  approvedDigest: prepared.digest,
                  idempotencyKey: intentKey,
                })
                .then((r) => {
                  if (r !== undefined) {
                    setGrantId(text(record(r).grantId));
                    setPrepared(undefined);
                    setConsent(false);
                    setNotice(
                      "Team authorized. Choose Run ready tasks to begin.",
                    );
                  }
                })
            }
          >
            Authorize team
          </Button>
        </section>
      )}
      <div className="core-actions">
        <Button
          disabled={api.pending || auto || (!grantId && !view?.grantId)}
          onClick={() => {
            setGrantId(grantId ?? text(view?.grantId));
            setAuto(true);
            void advance();
          }}
        >
          Run ready tasks
        </Button>
        <Button
          disabled={!auto}
          onClick={() => {
            setAuto(false);
            setNotice(
              "Automatic advancement stopped. A running worker continues until Stop team is acknowledged.",
            );
          }}
        >
          Stop advancement
        </Button>
        <Button
          disabled={api.pending || !view?.grantId}
          onClick={() => {
            setAuto(false);
            void api
              .call("team.stop", { grantId: view?.grantId ?? null })
              .then((r) => {
                if (r !== undefined) {
                  setView(record(r));
                  setNotice(
                    "Stop requested. Reconcile any unsettled run before a new grant.",
                  );
                }
              });
          }}
        >
          Stop team
        </Button>
      </div>
      {view?.planRevision !== undefined &&
        view.planRevision !== record(heads?.plan).revision && (
          <p role="alert">
            Historical grant for plan r{text(view.planRevision)}. Its evidence
            does not apply to the current plan. Prepare new consent.
          </p>
        )}
      <p>
        Team state: {text(view?.state, "Not loaded")} {text(view?.reason, "")}
      </p>
      <TaskStateList
        tasks={view?.tasks}
        onSelectRun={(runKey) =>
          void api.call("run.status", { runKey }).then((r) => {
            if (r !== undefined) setRun(record(r));
          })
        }
      />
      <Disclosure label="Team events and repair history">
        <RecordDetails value={view?.events} />
      </Disclosure>
      {run && (
        <section>
          <h4>Current worker supervision</h4>
          <p>
            {text(run.runKey)} · {text(run.stage)} · deadline{" "}
            {text(run.deadlineAt)}
          </p>
          <p>{text(run.detail, "")}</p>
          <p>
            Requested model {text(record(run.requested).model)} · observed model{" "}
            {text(record(run.thread).model)} · isolated settings{" "}
            {text(record(run.requested).agentSettings)} · worktree{" "}
            {text(run.worktreePath)}
          </p>
          <p>
            Repository unchanged: {text(run.repositoryUnchanged)} · worktree
            unreadable: {text(run.worktreeUnreadable)}
          </p>
          <pre>{text(run.reply, "No final reply observed")}</pre>
          <Disclosure label="Observed usage and changed paths">
            <RecordDetails value={run.usage} />
            <RecordDetails value={run.changed} />
            <RecordDetails value={run.outOfScope} />
          </Disclosure>
          {permissions.map((a) => (
            <section className="execution-permission" key={a.id}>
              <h4>{a.kind}</h4>
              <pre>{a.detail ?? "Details unavailable; decline only."}</pre>
              <p>Expires: {a.expiresAt ?? "Unknown"}</p>
              <Button
                disabled={
                  api.pending ||
                  !a.acceptable ||
                  !a.expiresAt ||
                  Date.parse(a.expiresAt) <= Date.now()
                }
                onClick={() =>
                  void api
                    .call("run.respond", {
                      runKey: run.runKey,
                      requestId: a.id,
                      decision: "accept",
                    })
                    .then(() => advance())
                }
              >
                Allow request
              </Button>
              <Button
                disabled={api.pending}
                onClick={() =>
                  void api
                    .call("run.respond", {
                      runKey: run.runKey,
                      requestId: a.id,
                      decision: "decline",
                    })
                    .then(() => advance())
                }
              >
                Decline request
              </Button>
            </section>
          ))}
          <Button
            disabled={api.pending}
            onClick={() =>
              void api
                .call("run.reconcile", { runKey: run.runKey })
                .then((r) => {
                  if (r !== undefined) setRun(record(r));
                })
            }
          >
            Reconcile worker
          </Button>
        </section>
      )}
      <h4>Messages and handoffs</h4>
      <p>
        Messages are delivered in the recipient's next run. Delivery is not
        acknowledgement or proof.
      </p>
      <SelectField
        label="Recipient"
        value={recipient}
        onChange={setRecipient}
        options={members.map((m) => ({
          value: text(m.agentId),
          label: text(m.name),
        }))}
      />
      <SelectField
        label="Message kind"
        value={kind}
        onChange={setKind}
        options={["note", "question", "answer"].map((v) => ({
          value: v,
          label: v,
        }))}
      />
      <TextareaField
        label="Message"
        value={body}
        maxLength={kind === "answer" ? 8000 : 2000}
        onChange={(e) => setBody(e.target.value)}
      />
      {replyTo && (
        <p>
          Reply to {replyTo}{" "}
          <Button onClick={() => setReplyTo("")}>Clear reply</Button>
        </p>
      )}
      <Button
        disabled={api.pending || !recipient || !body.trim()}
        onClick={() =>
          void api
            .call("message.send", {
              agentId: recipient,
              body,
              kind,
              ...(replyTo ? { replyTo } : {}),
              idempotencyKey: messageKey,
            })
            .then(async (r) => {
              if (r !== undefined) {
                setBody("");
                setReplyTo("");
                await refresh();
              }
            })
        }
      >
        Send message
      </Button>
      <ul className="core-records">
        {messages.map((m) => (
          <li key={text(m.messageId)}>
            <p>
              {text(m.kind)} · {text(m.senderId)} → {text(m.recipientId)} ·{" "}
              {m.expired === true
                ? "Expired"
                : rows(m.deliveries).length
                  ? "Delivered"
                  : "Not delivered"}
            </p>
            <pre>{text(m.body, "")}</pre>
            <p>
              {text(m.messageId)} · task {text(m.taskId)} · source run{" "}
              {text(m.sourceRunKey)}
            </p>
            <Button
              disabled={m.expired === true || Number(m.depth) >= 3}
              onClick={() => {
                setReplyTo(text(m.messageId));
                setRecipient(
                  text(m.senderKind === "agent" ? m.senderId : m.recipientId),
                );
                setKind("answer");
              }}
            >
              Reply
            </Button>
          </li>
        ))}
      </ul>
      {moreMessages && messageCursor !== null && (
        <Button
          disabled={api.pending || messages.length >= 2000}
          onClick={() =>
            void api
              .call("message.list", {
                afterSequence: messageCursor,
                limit: 200,
              })
              .then((r) => {
                if (r !== undefined) {
                  const page = record(r);
                  setMessages((previous) => [
                    ...previous,
                    ...rows(page.messages).filter(
                      (m) => !previous.some((p) => p.messageId === m.messageId),
                    ),
                  ]);
                  setMessageCursor(
                    typeof page.nextAfterSequence === "number"
                      ? page.nextAfterSequence
                      : null,
                  );
                  setMoreMessages(rows(page.messages).length === 200);
                }
              })
          }
        >
          Load next messages
        </Button>
      )}
      {messages.length >= 2000 && (
        <p>
          Showing the first 2,000 messages. Additional messages remain in
          durable backend history.
        </p>
      )}
    </section>
  );
}

export function DeliveryWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const api = useCore(connection),
    [deliveries, setDeliveries] = useState<Json>();
  return (
    <section className="core-workspace">
      <h3>Delivered context</h3>
      <p>
        Sent means included in a dispatched payload. Acknowledged means an agent
        said it used the knowledge. Only independent check receipts establish
        verification.
      </p>
      <Button
        disabled={api.pending}
        onClick={() =>
          void api
            .call("context.delivery.list", { limit: 200 })
            .then(setDeliveries)
        }
      >
        Refresh delivery records
      </Button>
      <CoreError error={api.error} />
      <RecordDetails value={deliveries} />
      <p>
        Body content is read through the current memory record, never from a
        cached delivery.
      </p>
    </section>
  );
}

export function ReviewWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const [diff, setDiff] =
    useState<import("../../host/worktree-diff.mts").WorktreeDiff>();
  const [heads, setHeads] = useState<Record<string, Json>>(),
    [runs, setRuns] = useState<Record<string, Json>[]>([]),
    [task, setTask] = useState(""),
    [runKey, setRunKey] = useState(""),
    [candidate, setCandidate] = useState<Record<string, Json>>(),
    [receipts, setReceipts] = useState<Record<string, Json>[]>([]),
    [gate, setGate] = useState<Json>(),
    [criterion, setCriterion] = useState(""),
    [contract, setContract] =
      useState<import("../../host/contract-fixture.mts").ContractView>(),
    [consent, setConsent] = useState(false),
    [notice, setNotice] = useState("");
  const revision = record(heads?.plan).revision ?? 0,
    scope = { planRevision: revision, taskId: task };
  const api = useCore(connection, `${task}:${runKey}:${revision}`);
  const reviewIdentity = useRef("");
  reviewIdentity.current = `${task}:${runKey}:${revision}`;
  const contractIdentity = useRef("");
  contractIdentity.current = `${task}:${revision}`;

  async function refresh() {
    const h = await api.call("plan.heads");
    if (h !== undefined) setHeads(record(h));
    const r = await api.call("run.list", {}, true);
    if (r !== undefined)
      setRuns(rows(r).filter((r) => r.seshId === connection.sessionId));
    setCandidate(undefined);
    setGate(undefined);
    setConsent(false);
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    setCandidate(undefined);
    setGate(undefined);
    setContract(undefined);
    setReceipts([]);
    setConsent(false);
    setRunKey("");
    const acceptance = record(
      rows(heads?.tasks).find((t) => t.taskId === task)?.acceptance,
    );
    if (
      task &&
      typeof revision === "number" &&
      typeof acceptance.revision === "number"
    ) {
      void connection
        .run((a) =>
          a.readContract(
            connection.projectId,
            connection.sessionId,
            revision,
            task,
            acceptance.revision as number,
          ),
        )
        .then((r) => {
          if (r.ok && contractIdentity.current === `${task}:${revision}`) {
            setContract(r.result);
            setCriterion(r.result.criteria[0]?.id ?? "");
          }
        });
      void api.call("verification.history", scope).then((r) => {
        if (r !== undefined) setReceipts(rows(r));
      });
    }
  }, [task, revision]);
  useEffect(() => {
    setDiff(undefined);
  }, [task, runKey, revision]);
  const ref = candidate
    ? {
        artifactId: candidate.artifactId,
        revision: candidate.revision,
        digest: candidate.digest,
      }
    : undefined;
  return (
    <section className="core-workspace" aria-label="Produced candidate review">
      <h3>Verify produced work</h3>
      <p>
        Capture the successful worker's own branch, then run the frozen
        protected checks. Nothing merges into your checkout. Failed receipts
        remain in history.
      </p>
      <Button disabled={api.pending} onClick={() => void refresh()}>
        Refresh current review heads
      </Button>
      <CoreError error={api.error} />
      {notice && <p role="status">{notice}</p>}
      <SelectField
        label="Review task"
        value={task}
        onChange={setTask}
        options={rows(record(record(heads?.plan).contract).tasks).map((t) => ({
          value: text(t.id),
          label: `${text(t.id)} · ${text(t.role)}`,
        }))}
      />
      <SelectField
        label="Successful native worker"
        value={runKey}
        onChange={(v) => {
          setRunKey(v);
          setCandidate(undefined);
          setGate(undefined);
          setConsent(false);
        }}
        options={runs
          .filter(
            (r) =>
              r.taskId === task &&
              r.planRevision === revision &&
              r.attempt === "succeeded",
          )
          .map((r) => ({
            value: text(r.runKey),
            label: `${text(r.runKey)} · ${text(r.model)}`,
          }))}
      />
      <Button
        disabled={api.pending || !runKey}
        onClick={() =>
          void api
            .call("candidate.capture", {
              ...scope,
              runKey,
              artifactId: `candidate-${key()}`,
              expectedRevision: 0,
            })
            .then((r) => {
              if (r !== undefined) {
                setCandidate(record(r));
                setGate(undefined);
              }
            })
        }
      >
        Capture exact produced candidate
      </Button>
      {candidate && <RecordDetails value={candidate} />}
      <Button
        disabled={api.pending || !runKey}
        onClick={() => {
          const identity = reviewIdentity.current;
          setDiff(undefined);
          void connection
            .run((a) =>
              a.producedDiff({
                projectId: connection.projectId,
                sessionId: connection.sessionId,
                runKey,
              }),
            )
            .then((r) => {
              if (reviewIdentity.current !== identity) return;
              if (r.ok) setDiff(r.result);
              else setNotice(r.error.message);
            });
        }}
      >
        Inspect produced diff
      </Button>
      {diff && (
        <section>
          <p>
            Compared with current registered checkout {diff.baseCommit};
            includes inherited dependency changes. Digest{" "}
            {diff.digest || "Unavailable"}.
          </p>
          <pre>
            {diff.summaryOnly
              ? diff.reason
              : diff.text || "No tracked-file diff observed"}
          </pre>
          <p>
            Untracked contents are excluded until candidate capture. This
            comparison is not a check receipt.
          </p>
        </section>
      )}
      <SelectField
        label="Frozen criterion"
        value={criterion}
        onChange={setCriterion}
        options={
          contract?.criteria.map((c) => ({
            value: c.id,
            label: `${c.id} · ${c.expected}`,
          })) ?? []
        }
      />
      <p>
        Acceptance r{contract?.revision ?? "Unknown"} ·{" "}
        {contract?.digest ?? "Unknown"} · {contract?.state ?? "Not loaded"}
      </p>
      <CheckField
        label="I authorize the protected check to execute candidate code without an OS sandbox"
        checked={consent}
        onChange={setConsent}
      />
      <Button
        disabled={
          api.pending ||
          !consent ||
          !ref ||
          !criterion ||
          contract?.state !== "Approved"
        }
        onClick={() =>
          void api
            .call("verification.run", {
              ...scope,
              candidate: ref!,
              criterionId: criterion,
              trustedFixture: true,
            })
            .then((r) => {
              if (r !== undefined) {
                setReceipts((previous) => [...previous, record(r)]);
                setGate(undefined);
                setConsent(false);
              }
            })
        }
      >
        Run independent protected check
      </Button>
      <Button
        disabled={api.pending || !ref}
        onClick={() =>
          void api
            .call("verification.gate", { ...scope, candidate: ref! })
            .then(setGate)
        }
      >
        Assess current evidence
      </Button>
      <RecordDetails value={gate} />
      <h4>Receipt and repair history</h4>
      <ul className="core-records">
        {receipts.map((r, i) => (
          <li key={text(r.id, String(i))}>
            <RecordDetails value={r} />
            {r.status !== "PASS" && (
              <Button
                disabled={api.pending}
                onClick={() =>
                  void api
                    .call("repair.request", { ...scope, failureReceipt: r.id })
                    .then((v) => {
                      if (v !== undefined)
                        setNotice(
                          "Repair requested for the owning role. Prepare and authorize a fresh team grant to continue within its repair limit.",
                        );
                    })
                }
              >
                Request owner repair
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p>
        Historical receipts do not establish current eligibility. The backend
        rechecks candidate, acceptance and protected-file digests.
      </p>
    </section>
  );
}
