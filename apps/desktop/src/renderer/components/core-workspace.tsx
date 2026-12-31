import { useEffect, useRef, useState } from "react";
import type { CoreOperation, Json } from "../../host/core-workspace.mts";
import type { ContractConnection } from "./contract-workspace";
import { Button } from "./primitives";
import { SelectField, CheckField } from "./forms";
import { EmptyState } from "./surfaces";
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
export function useCore(
  connection: ContractConnection | undefined,
  scopeKey = "",
) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState<string>();
  const [errorCode, setErrorCode] = useState<string>();
  const failedOperation = useRef<CoreOperation | undefined>(undefined);
  const scopeIdentity = `${connection?.projectId}:${connection?.sessionId}:${scopeKey}`;
  const currentIdentity = useRef(scopeIdentity);
  currentIdentity.current = scopeIdentity;
  const busy = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    generation.current++;
    return () => {
      generation.current++;
    };
  }, [connection?.projectId, connection?.sessionId]);
  async function call(
    operation: CoreOperation,
    input: Record<string, Json> = {},
    projectOnly = false,
  ): Promise<Json | undefined> {
    if (busy.current || !connection) return;
    const g = generation.current,
      requestedIdentity = scopeIdentity;
    busy.current = true;
    setPending(true);
    try {
      const result = await connection.run((api) =>
        api.core({
          projectId: connection.projectId,
          // A project page has no Session; never send an empty one.
          ...(!projectOnly && connection.sessionId
            ? { sessionId: connection.sessionId }
            : {}),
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
  onOpenAgent,
}: {
  connection: ContractConnection;
  /** Agents are made and edited on their own pages (F5-2, F5-6). */
  onOpenAgent?: (agentId?: string) => void;
}) {
  const api = useCore(connection);
  const [agents, setAgents] = useState<Record<string, Json>[]>(),
    [cap, setCap] = useState<Record<string, Json>>(),
    [members, setMembers] = useState<string[]>([]),
    [heads, setHeads] = useState<Record<string, Json>>();
  const [selected, setSelected] = useState(""),
    [task, setTask] = useState("");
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
  const assignable = (agents ?? []).filter((a) =>
    members.includes(text(a.agentId)),
  );
  return (
    <section className="core-workspace" aria-label="Project agents">
      <h3>Project agents</h3>
      <div className="core-actions">
        <Button disabled={api.pending} onClick={() => void refresh()}>
          Refresh agents and capabilities
        </Button>
        {onOpenAgent && (
          <Button onClick={() => onOpenAgent()}>New agent</Button>
        )}
      </div>
      <CoreError error={api.error} />
      {cap && (
        <p>
          Host: {text(cap.host)} ·{" "}
          {text(cap.reason, "Capabilities reported by the local host.")}
        </p>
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
              <p>
                <strong>{text(a.name)}</strong> · {text(a.role)} ·{" "}
                {text(a.provider)} · {text(a.model)} · {text(a.permission)}
                {a.status !== "active" ? " · disabled" : ""}
              </p>
              <div className="core-actions">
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
                {onOpenAgent && (
                  <Button
                    variant="ghost"
                    onClick={() => onOpenAgent(text(a.agentId))}
                  >
                    Open profile
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {assignable.length > 0 && (
        <>
          <h4>Task assignment</h4>
          <SelectField
            label="Agent"
            value={selected}
            onChange={setSelected}
            options={assignable.map((a) => ({
              value: text(a.agentId),
              label: text(a.name),
            }))}
          />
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
            disabled={api.pending || !task || !members.includes(selected)}
            onClick={() =>
              void api
                .call("task.assign", {
                  taskId: task,
                  planRevision: record(heads?.plan).revision,
                  agentId: selected,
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
