import {
  useCore,
  record,
  rows,
  text,
  strings,
  RecordDetails,
} from "./core-workspace";
import type { WorktreeDiff } from "../../host/worktree-diff.mts";
import { useEffect, useRef, useState } from "react";
import { Button } from "./primitives";
import { InputField, SelectField, CheckField } from "./forms";
import { Disclosure } from "./navigation";
import { EmptyState } from "./surfaces";
import { Markdown } from "./markdown";
import type { ContractConnection } from "./contract-workspace";
import type { PlanView, ContractView } from "../../host/contract-fixture.mts";
import { mergeRunEvents } from "../execution-model";
import type {
  ExecutionRequest,
  ExecutionReply,
  ExecutionInfo,
  LaunchOptions,
  PreparedLaunch,
  RunView,
  RunEvent,
  ReceiptView,
} from "../../host/execution.mts";

const isTerminal = (stage: string) =>
  [
    "completed",
    "failed",
    "cancelled",
    "rolled_back",
    "never_dispatched",
  ].includes(stage);
function useExecutionRequest(connection: ContractConnection) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState<string>();
  const busy = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function request(
    r: ExecutionRequest,
  ): Promise<ExecutionReply | undefined> {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(undefined);
    try {
      const result = await connection.run((api) => api.execution(r));
      if (!mounted.current) return;
      if (!result.ok) {
        setError(result.error.message + " (" + result.error.code + ")");
        return;
      }
      return result.result;
    } catch {
      if (mounted.current)
        setError(
          "Response unavailable. Observe or reconcile before any further action.",
        );
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { pending, error, request };
}
export function ExecutionWorkspace({
  connection,
  plan,
  taskId,
  contract,
}: {
  connection: ContractConnection;
  plan?: PlanView;
  taskId: string;
  contract?: ContractView;
}) {
  if (!plan || !taskId)
    return (
      <EmptyState
        title="Select a stored task"
        description="Load a plan in Conversation and select a task before preparing a native launch."
      />
    );
  return (
    <ExecutionTask
      key={`${connection.projectId}:${connection.sessionId}:${plan.revision}:${taskId}`}
      connection={connection}
      plan={plan}
      taskId={taskId}
      contract={contract}
    />
  );
}
function ExecutionTask({
  connection,
  plan,
  taskId,
  contract,
}: {
  connection: ContractConnection;
  plan: PlanView;
  taskId: string;
  contract?: ContractView;
}) {
  const { pending, error, request } = useExecutionRequest(connection);
  const core = useCore(connection);
  const [agents, setAgents] = useState<
      Record<string, import("../../host/core-workspace.mts").Json>[]
    >([]),
    [capabilities, setCapabilities] =
      useState<Record<string, import("../../host/core-workspace.mts").Json>>(),
    [agentId, setAgentId] = useState("");
  const [knownRuns, setKnownRuns] = useState<
    Record<string, import("../../host/core-workspace.mts").Json>[]
  >([]);
  async function refreshAgents() {
    const a = await core.call("session.member.list");
    if (a !== undefined) setAgents(rows(record(a).members));
    const c = await core.call("agent.capabilities", {}, true);
    if (c !== undefined) setCapabilities(record(c));
    const r = await core.call("run.list", {}, true);
    if (r !== undefined)
      setKnownRuns(
        rows(r).filter(
          (x) =>
            x.seshId === ref.sessionId &&
            x.planRevision === ref.planRevision &&
            x.taskId === ref.taskId,
        ),
      );
  }
  useEffect(() => {
    void refreshAgents();
  }, []);
  const ref = {
    projectId: connection.projectId,
    sessionId: connection.sessionId,
    planRevision: plan.revision,
    taskId,
  };
  const storageKey = `pods:run:${ref.projectId}:${ref.sessionId}:${ref.planRevision}:${taskId}`;
  const [runKey, setRunKey] = useState(() => {
    try {
      return localStorage.getItem(storageKey) ?? crypto.randomUUID();
    } catch {
      return crypto.randomUUID();
    }
  });
  const [instance, setInstance] = useState(""),
    [model, setModel] = useState(""),
    [effort, setEffort] = useState("medium"),
    [minutes, setMinutes] = useState("10");
  const [diff, setDiff] = useState<WorktreeDiff>(),
    [info, setInfo] = useState<ExecutionInfo>(),
    [prepared, setPrepared] = useState<PreparedLaunch>(),
    [consent, setConsent] = useState(false),
    [submitted, setSubmitted] = useState(false),
    [run, setRun] = useState<RunView>(),
    [events, setEvents] = useState<RunEvent[]>([]),
    [poll, setPoll] = useState(false),
    [notice, setNotice] = useState<string>(),
    [eventError, setEventError] = useState<string>();
  const cursor = useRef(0),
    checking = useRef(false),
    terminal = run && isTerminal(run.stage);
  useEffect(() => {
    void request({ ...ref, action: "info" }).then((r) => {
      if (r && "native" in r) setInfo(r);
    });
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, runKey);
    } catch {
      /* optional local pointer only */
    }
  }, [runKey]);
  function change() {
    setPrepared(undefined);
    setConsent(false);
  }
  async function observe(reconcile = false) {
    if (checking.current) return;
    checking.current = true;
    try {
      const result = await request({
        ...ref,
        action: reconcile ? "reconcile" : "status",
        runKey,
      });
      if (result && "stage" in result) {
        setRun(result);
        setSubmitted(true);
        if (isTerminal(result.stage)) setPoll(false);
      }
      if (!result) {
        setPoll(false);
        return;
      }
      const page = await request({
        ...ref,
        action: "events",
        runKey,
        afterSequence: cursor.current,
      });
      if (Array.isArray(page)) {
        try {
          const batch = page as RunEvent[];
          setEvents((old) => mergeRunEvents(old, batch));
          if (batch.length) cursor.current = batch.at(-1)!.sequence;
        } catch (e) {
          setPoll(false);
          setEventError((e as Error).message);
        }
      }
    } finally {
      checking.current = false;
    }
  }
  useEffect(() => {
    if (!poll) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      if (stopped) return;
      await observe();
      if (!stopped) timer = setTimeout(tick, 2500);
    }
    timer = setTimeout(tick, 2500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [poll, runKey]);
  const canPrepare = Boolean(
    info?.native &&
      contract?.state === "Approved" &&
      instance.trim() &&
      model.trim() &&
      rows(capabilities?.providers).some(
        (p) =>
          p.instanceId === instance &&
          p.launchable === true &&
          strings(p.models).includes(model),
      ) &&
      Number.isInteger(Number(minutes)) &&
      Number(minutes) >= 1 &&
      Number(minutes) <= 60 &&
      !submitted,
  );
  async function prepare() {
    setNotice(undefined);
    change();
    const options: LaunchOptions = {
      runKey,
      ...(agentId ? { agentId } : {}),
      instanceId: instance,
      model,
      effort: effort as LaunchOptions["effort"],
      timeoutMinutes: Number(minutes),
    };
    const r = await request({ ...ref, action: "prepare", options });
    if (r && "launch" in r) setPrepared(r);
  }
  async function start() {
    if (!prepared || !consent || submitted) return;
    setSubmitted(true);
    setPrepared(undefined);
    setConsent(false);
    setNotice(
      "Launch submitted. Its outcome is unknown until observed. Start will not be retried.",
    );
    const r = await request({
      ...ref,
      action: "start",
      runKey,
      digest: prepared.digest,
    });
    if (r)
      setNotice(
        "Launch acknowledged. Observe the backend state; this is not verification.",
      );
    await observe();
    setPoll(true);
  }
  async function restoreLaunch() {
    const result = await request({ ...ref, action: "launch", runKey });
    if (result && "prepared" in result) {
      setPrepared(result.prepared);
      setSubmitted(result.submitted);
      setConsent(false);
      setInstance(result.prepared.launch.instanceId);
      setModel(result.prepared.launch.model);
      setEffort(result.prepared.launch.effort);
      setMinutes(String(result.prepared.launch.timeoutMinutes));
      setNotice(
        result.submitted
          ? "Restored a submitted launch. Observe or reconcile; Start remains disabled."
          : "Restored an unsubmitted prepared launch. Review before consent.",
      );
    }
  }
  async function loadDiff() {
    setDiff(undefined);
    const r = await request({ ...ref, action: "diff", runKey });
    if (r && "baseCommit" in r) setDiff(r);
  }
  async function stop() {
    setNotice("Stop requested; waiting for backend confirmation.");
    setPoll(false);
    const r = await request({ ...ref, action: "stop", runKey });
    if (r) await observe();
  }
  async function respond(requestId: string, decision: "accept" | "decline") {
    setNotice("Permission decision submitted; waiting for readback.");
    const r = await request({
      ...ref,
      action: "respond",
      runKey,
      requestId,
      decision,
    });
    if (r) await observe();
  }
  return (
    <section className="execution-workspace" aria-label="Native execution">
      <div className="goal-card">
        <div className="goal-card-heading">
          <h2>Execution</h2>
          <span>{run?.stage ?? "Not observed"}</span>
        </div>
        <div className="goal-card-body contract-fields">
          <p className="muted">
            Run status is not a verification result. Only received backend
            observations are shown.
          </p>
          {info && (
            <p>
              {info.reason}
              <br />
              Backend {info.commit ?? "not pinned"}
              {info.persistent
                ? " · Persistent local test workspace"
                : " · Disposable fixture"}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {eventError && <p role="alert">{eventError}</p>}
          {notice && <p role="status">{notice}</p>}
          <div className="execution-grid">
            <InputField
              label="Run key (saved for recovery)"
              value={runKey}
              maxLength={64}
              disabled={pending || submitted}
              onChange={(e) => {
                setRunKey(e.target.value);
                change();
              }}
            />
            <SelectField
              label="Named task agent"
              value={agentId}
              disabled={pending || submitted}
              options={[
                {
                  value: "",
                  label: "Select a named agent (assign it in Agents)",
                },
                ...agents
                  .filter((a) => a.status === "active")
                  .map((a) => ({
                    value: text(a.agentId),
                    label: `${text(a.name)} · ${text(a.role)} · ${text(a.model)}`,
                  })),
              ]}
              onChange={(v) => {
                setAgentId(v);
                const a = agents.find((a) => a.agentId === v);
                if (a) {
                  setInstance(text(a.instanceId));
                  setModel(text(a.model));
                  setEffort(text(a.effort));
                }
                change();
              }}
            />
            <SelectField
              label="Provider instance ID"
              value={instance}
              disabled={pending || submitted || !!agentId}
              options={rows(capabilities?.providers).map((p) => ({
                value: text(p.instanceId),
                label: text(p.instanceId),
                disabled: p.launchable !== true,
              }))}
              onChange={(v) => {
                setInstance(v);
                setModel("");
                change();
              }}
            />
            <SelectField
              label="Model offered by this provider"
              value={model}
              disabled={pending || submitted || !!agentId}
              options={strings(
                rows(capabilities?.providers).find(
                  (p) => p.instanceId === instance,
                )?.models,
              ).map((v) => ({ value: v, label: v }))}
              onChange={(v) => {
                setModel(v);
                change();
              }}
            />
            <SelectField
              label="Effort"
              value={effort}
              options={["low", "medium", "high"].map((value) => ({
                value,
                label: value,
              }))}
              onChange={(value) => {
                setEffort(value);
                change();
              }}
              disabled={pending || submitted}
            />
            <InputField
              label="Timeout (minutes, 1–60)"
              type="number"
              min="1"
              max="60"
              value={minutes}
              disabled={pending || submitted}
              onChange={(e) => {
                setMinutes(e.target.value);
                change();
              }}
            />
          </div>
          <Button
            disabled={pending || core.pending}
            onClick={() => void refreshAgents()}
          >
            Refresh agents and saved runs
          </Button>
          {core.error && <p role="alert">{core.error}</p>}
          {knownRuns.length > 0 && (
            <Disclosure label="Saved backend runs">
              <ul>
                {knownRuns.map((r) => (
                  <li key={text(r.runKey)}>
                    <Button
                      disabled={pending || submitted}
                      onClick={() => {
                        setRunKey(text(r.runKey));
                        change();
                      }}
                    >
                      {text(r.runKey)} · {text(r.attempt)} · {text(r.model)}
                    </Button>
                  </li>
                ))}
              </ul>
              <p>
                Select a key, then Restore launch or reconcile. No run is
                automatically restarted.
              </p>
            </Disclosure>
          )}
          {contract?.state !== "Approved" && (
            <p>
              Load the exact approved acceptance contract in Conversation before
              preparing a launch.
            </p>
          )}
          <div className="execution-actions">
            <Button
              disabled={pending || !canPrepare}
              onClick={() => void prepare()}
            >
              Prepare launch
            </Button>
            <Button
              disabled={pending || !runKey.trim()}
              onClick={() => void observe()}
            >
              Observe run
            </Button>
            <Button
              disabled={pending || !runKey.trim()}
              onClick={() => void restoreLaunch()}
            >
              Restore launch
            </Button>
            <Button
              disabled={pending || !runKey.trim() || !info?.native}
              onClick={() => void observe(true)}
            >
              Reconcile
            </Button>
            <Button
              variant="destructive"
              disabled={pending || !submitted || Boolean(terminal)}
              onClick={() => void stop()}
            >
              Request stop
            </Button>
          </div>
          {terminal && (
            <Button
              disabled={pending}
              onClick={() => {
                setRunKey(crypto.randomUUID());
                setSubmitted(false);
                setRun(undefined);
                setEvents([]);
                cursor.current = 0;
                setDiff(undefined);
                change();
                setNotice(undefined);
              }}
            >
              Prepare a new run key
            </Button>
          )}
          <CheckField
            label="Observe every 2.5 seconds while this tab is open"
            checked={poll}
            onChange={setPoll}
            disabled={!submitted || Boolean(terminal)}
          />
          <Button
            disabled
            title="Pause/resume is not exposed by native-run v1."
          >
            Pause / resume unavailable
          </Button>
          {prepared && (
            <LaunchReview
              prepared={prepared}
              consent={consent}
              onConsent={setConsent}
              onStart={() => void start()}
              pending={pending || submitted}
            />
          )}
          {run && (
            <>
              <p>
                Attempt: {run.attempt ?? "Unknown"} · Thread:{" "}
                {run.threadId ?? "Not reported"}
              </p>
              <p>
                Observed input tokens: {run.usage?.inputTokens ?? "Unknown"} ·
                Cached: {run.usage?.cachedInputTokens ?? "Unknown"} · Output:{" "}
                {run.usage?.outputTokens ?? "Unknown"}
              </p>
              <p>
                Requested model: {run.requestedModel ?? "Unknown"} · Observed
                model: {run.observedModel ?? "Unknown"} · Isolated settings:{" "}
                {run.isolatedSettings === true ? "Confirmed" : "Unknown"}
              </p>
              <p>
                Deadline: {run.deadlineAt ?? "Not reported or terminal"} ·
                Repository unchanged:{" "}
                {run.repositoryUnchanged === null
                  ? "Unknown"
                  : String(run.repositoryUnchanged)}{" "}
                · Worktree unreadable:{" "}
                {run.worktreeUnreadable === null
                  ? "Unknown"
                  : String(run.worktreeUnreadable)}
              </p>
              {run.detail && <p>{run.detail}</p>}
              {run.approvals.map((a) => (
                <section
                  className="execution-permission"
                  key={a.id}
                  aria-label="Pending permission"
                >
                  <h3>Permission: {a.kind}</h3>
                  {a.kind === "file-change" && (
                    <p>File-change details may contain file names only.</p>
                  )}
                  {!a.acceptable && (
                    <p>
                      This request is incomplete, truncated or expired. It can
                      only be declined.
                    </p>
                  )}
                  {a.expiresAt && <p>Expires: {a.expiresAt}</p>}
                  <code>{a.id}</code>
                  <pre>
                    {a.detail ??
                      "No command details reported. Decline or inspect the native session."}
                  </pre>
                  <Button
                    disabled={
                      pending ||
                      !a.acceptable ||
                      !a.expiresAt ||
                      Date.parse(a.expiresAt) <= Date.now()
                    }
                    onClick={() => void respond(a.id, "accept")}
                  >
                    Allow this request
                  </Button>{" "}
                  <Button
                    disabled={pending}
                    onClick={() => void respond(a.id, "decline")}
                  >
                    Decline request
                  </Button>
                </section>
              ))}
              <Disclosure label="Changed paths">
                <ul>
                  {run.changed.map((p) => (
                    <li key={p}>
                      {p}
                      {run.outOfScope.includes(p)
                        ? " · OUTSIDE APPROVED SCOPE"
                        : ""}
                    </li>
                  ))}
                </ul>
                {!run.changed.length && <p>No changes observed.</p>}
              </Disclosure>
              {run.reply !== null && (
                <section aria-label="Received agent reply">
                  <h3>Agent reply · unverified</h3>
                  <Markdown text={run.reply} />
                </section>
              )}
            </>
          )}
          <section aria-label="Worktree changes">
            <h3>Worktree diff</h3>
            <Button
              disabled={pending || !submitted}
              onClick={() => void loadDiff()}
            >
              Inspect worktree diff
            </Button>
            {diff && (
              <>
                <p>
                  Base: <code>{diff.baseCommit}</code> · Diff digest:{" "}
                  <code>{diff.digest || "Not available"}</code>
                </p>
                {diff.summaryOnly ? (
                  <p>{diff.reason}</p>
                ) : (
                  <pre className="execution-text">
                    {diff.text || "No tracked-file diff observed."}
                  </pre>
                )}
                <p className="muted">
                  Read-only unified diff. New untracked file contents are not
                  included; inspect the changed-path list separately. No release
                  eligibility inferred.
                </p>
              </>
            )}
          </section>
          <section aria-label="Run event history">
            <h3>Received events</h3>
            {events.length ? (
              <ol className="execution-events">
                {events.map((e) => (
                  <li key={e.sequence}>
                    <code>{e.sequence}</code> {e.type} ·{" "}
                    <time>{e.observedAt}</time>
                    {e.summary && <p>{e.summary}</p>}
                  </li>
                ))}
              </ol>
            ) : (
              <p>No events loaded. Observe a bound run to read its history.</p>
            )}
            <p className="muted">
              Latest 1,000 received events shown; each request reads up to 200.
              This backend reports stages and final reply, not live
              text/tool-output deltas.
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}
export function LaunchReview({
  prepared,
  consent,
  onConsent,
  onStart,
  pending,
}: {
  prepared: PreparedLaunch;
  consent: boolean;
  onConsent: (v: boolean) => void;
  onStart: () => void;
  pending: boolean;
}) {
  const l = prepared.launch;
  return (
    <section className="execution-launch" aria-label="Exact launch consent">
      <h3>Review native launch</h3>
      <p>
        {l.instanceId} · {l.model} · {l.effort} · {l.timeoutMinutes} minutes ·
        at most {l.maxProviderTurns} provider turns
      </p>
      <p>
        Repository: <code>{l.repositoryRoot}</code>
        <br />
        Base: <code>{l.baseCommit}</code>
        <br />
        Isolated worktree: <code>{l.worktreePath}</code>
        <br />
        Branch: <code>{l.branch}</code>
      </p>
      <p>
        Write scope:{" "}
        {l.writeScope.length ? l.writeScope.join(", ") : "Read-only"}
      </p>
      <p>
        Launch digest: <code>{prepared.digest}</code>
      </p>
      <Disclosure label="Launch provenance">
        <pre className="execution-text">
          {JSON.stringify(
            {
              goal: l.goal,
              contract: l.contract,
              brief: l.brief,
              environment: l.environmentId,
              workflow: l.workflowDigest,
              mode: l.runtimeMode,
            },
            null,
            2,
          )}
        </pre>
      </Disclosure>
      <Disclosure label="Exact task prompt">
        <pre className="execution-text">{l.prompt}</pre>
      </Disclosure>
      {prepared.knowledge && (
        <section>
          <h4>Exact knowledge and collaboration context</h4>
          <pre className="execution-text">{prepared.knowledge.section}</pre>
          <Disclosure label="Selected and omitted context">
            <RecordDetails value={prepared.knowledge.items} />
            <RecordDetails value={prepared.knowledge.omissions} />
          </Disclosure>
        </section>
      )}
      <CheckField
        label="I approve this exact native launch and its scope"
        checked={consent}
        onChange={onConsent}
        disabled={pending}
      />
      <Button
        variant="default"
        disabled={pending || !consent}
        onClick={onStart}
      >
        Start approved launch
      </Button>
    </section>
  );
}
export function EvidenceWorkspace({
  connection,
  plan,
  taskId,
}: {
  connection: ContractConnection;
  plan?: PlanView;
  taskId: string;
}) {
  const { pending, error, request } = useExecutionRequest(connection),
    [receipts, setReceipts] = useState<ReceiptView[]>();
  useEffect(
    () => setReceipts(undefined),
    [connection.projectId, connection.sessionId, plan?.revision, taskId],
  );
  async function load() {
    if (!plan || !taskId) return;
    setReceipts(undefined);
    const r = await request({
      projectId: connection.projectId,
      sessionId: connection.sessionId,
      planRevision: plan.revision,
      taskId,
      action: "proof",
    });
    if (Array.isArray(r)) setReceipts(r as ReceiptView[]);
  }
  return (
    <section className="goal-card" aria-label="Verification evidence">
      <div className="goal-card-heading">
        <h2>Verification evidence</h2>
      </div>
      <div className="goal-card-body contract-fields">
        <p>
          Historical receipts are not a current release gate. Candidate,
          contract and verifier identity remain attached to every result.
        </p>
        <Button
          disabled={pending || !plan || !taskId}
          onClick={() => void load()}
        >
          Load task evidence
        </Button>
        {error && <p role="alert">{error}</p>}
        {receipts === undefined ? (
          <p>Evidence not loaded.</p>
        ) : !receipts.length ? (
          <p>No verification receipts recorded for this task.</p>
        ) : (
          receipts.map((r) => (
            <Disclosure key={r.id} label={`${r.status} · ${r.id}`}>
              <p>
                Verifier: {r.verifier} · {r.endedAt}
              </p>
              <p>
                Candidate: <code>{r.candidate}</code>
                <br />
                Contract: <code>{r.contract}</code>
              </p>
              <h3>Expected</h3>
              <ul>
                {r.expected.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
              <h3>Observed</h3>
              <pre className="execution-text">{r.actual}</pre>
            </Disclosure>
          ))
        )}
        <p className="muted">
          Diff query, frozen-check execution, repair and release decision
          controls await their scoped backend contracts. No release eligibility
          is inferred from receipt status.
        </p>
      </div>
    </section>
  );
}
