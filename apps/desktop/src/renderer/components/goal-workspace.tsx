import {
  AgentsWorkspace,
  TeamWorkspace,
  ReviewWorkspace,
} from "./core-workspace";
import { MemoryWorkspace } from "./memory-workspace";
import { AdviceWorkspace } from "./advice-workspace";
import { WorkbenchLayout } from "./resizable";
import { ExecutionWorkspace, EvidenceWorkspace } from "./execution-workspace";
import { useEffect, useId, useRef, useState } from "react";
import { RegistryTextarea } from "./ui/registry";
import { Button, Icon, IconButton } from "./primitives";
import { TabSet } from "./navigation";
import { EmptyState } from "./surfaces";
import {
  useContractWorkspace,
  PlanControls,
  AcceptanceControls,
  DocumentControls,
  type ContractConnection,
} from "./contract-workspace";
import type {
  ProjectView,
  SessionView,
  ProposalView,
  ConfirmationView,
  GoalView,
} from "../../host/projects-fixture.mts";

// Presentation models only. They are not backend command schemas or authorization.
export type RoutingPresentation = {
  target: string;
  explanation: string;
  matchedScope: readonly string[];
  contractImpact: string;
  stale: boolean;
};
export type PlanStepPresentation = {
  id: string;
  title: string;
  state:
    | "Waiting"
    | "In progress"
    | "Done"
    | "Failed"
    | "Blocked"
    | "Not reported";
  scope: readonly string[];
  checks: readonly string[];
  details?: string;
};
export type ContractPresentation = {
  revision: string;
  digest: string;
  state: "Draft" | "Approved" | "Declined" | "Stale";
};
export type DocumentPresentation = {
  title: string;
  revision: string;
  text: string;
};

export function GoalComposer({
  value,
  onChange,
  context,
  onSend,
  pending = false,
  locked = false,
}: {
  value: string;
  onChange: (value: string) => void;
  context: "Conductor" | "Session";
  onSend?: () => void;
  pending?: boolean;
  locked?: boolean;
}) {
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (context === "Conductor") textarea.current?.focus();
  }, [context]);
  const reason =
    context === "Conductor"
      ? onSend
        ? "Review the proposal before confirming. No agent will run."
        : "Conductor routing is not connected. Your draft stays in this window."
      : "Send scoped agent messages from Team and tasks. This draft stays in this window.";
  return (
    <div className="goal-composer">
      <label htmlFor={id} className="sr-only">
        {context} draft
      </label>
      <RegistryTextarea
        ref={textarea}
        id={id}
        className="goal-textarea"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.nativeEvent.isComposing &&
            onSend &&
            !locked &&
            !pending &&
            value.trim()
          ) {
            event.preventDefault();
            onSend();
          }
        }}
        placeholder={
          context === "Conductor"
            ? "What do you want to get done?"
            : "Message the Session…"
        }
        aria-describedby={`${id}-reason`}
        rows={3}
        maxLength={context === "Conductor" ? 2000 : undefined}
        readOnly={locked || pending}
      />
      <div className="goal-composer-actions">
        <span className="muted" id={`${id}-reason`}>
          {reason}
        </span>
        <Button
          variant="default"
          disabled={!onSend || locked || !value.trim()}
          loading={pending}
          onClick={onSend}
          aria-label={context === "Conductor" ? "Send goal" : "Send message"}
          aria-describedby={`${id}-reason`}
        >
          <Icon name="arrowUp" />
        </Button>
      </div>
    </div>
  );
}

export function RoutingCard({ proposal }: { proposal?: RoutingPresentation }) {
  const heading = useId();
  const reason = useId();
  return (
    <section className="goal-card routing-card" aria-labelledby={heading}>
      <div className="goal-card-heading">
        <h2 id={heading}>
          <Icon name="route" /> Routing proposal
        </h2>
        <span className="muted">
          {proposal ? proposal.target : "Unavailable"}
        </span>
      </div>
      <div className="goal-card-body">
        <p>
          {proposal?.explanation ??
            "Connect the Conductor to review a goal before creating or updating a Session."}
        </p>
        <div className="routing-facts">
          <div>
            <span>Matched scope</span>
            {proposal?.matchedScope.length ? (
              <ul>
                {proposal.matchedScope.map((path, i) => (
                  <li key={i}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Not reported</p>
            )}
          </div>
          <div>
            <span>Impact on contract</span>
            <p className="muted">
              {proposal?.contractImpact ?? "Not reported"}
            </p>
          </div>
        </div>
        <div className="goal-card-actions">
          <Button disabled aria-describedby={reason}>
            Add to Session
          </Button>
          <Button disabled aria-describedby={reason}>
            Create a new Session
          </Button>
        </div>
        <p className="muted" id={reason}>
          {proposal?.stale
            ? "Proposal is stale. Check again before confirming."
            : "Confirmation is unavailable until the backend contract is connected."}
        </p>
      </div>
    </section>
  );
}

export type ConductorFlow = {
  proposal?: ProposalView;
  receipt?: ConfirmationView;
  pending?: boolean;
  error?: { code: string; message: string };
  requestKey?: string;
  requestIntent?: string;
  decisionAttempt?: { key: string; decision: "confirm" | "cancel" };
};
type ConductorActions = {
  propose: () => void;
  refresh: () => void;
  decide: (decision: "confirm" | "cancel") => void;
  reset: () => void;
  openSession: (session: SessionView) => void;
};
function ConnectedRoutingCard({
  flow,
  actions,
}: {
  flow: ConductorFlow;
  actions: ConductorActions;
}) {
  const p = flow.proposal,
    receipt = flow.receipt;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!p || receipt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [p, receipt]);
  const expired = !!p && Date.parse(p.expiresAt) <= now;
  const definitiveStale = [
    "expired",
    "stale_revision",
    "digest_mismatch",
    "already_decided",
  ].includes(flow.error?.code ?? "");
  const uncertain =
    flow.error?.code === "backend_unavailable" && !!flow.decisionAttempt;
  const pending = !!flow.pending;
  const canConfirm =
    !!p &&
    !pending &&
    !receipt &&
    !definitiveStale &&
    (uncertain
      ? flow.decisionAttempt?.decision === "confirm"
      : p.confirmable && !expired);
  const canCancel =
    !!p &&
    !pending &&
    !receipt &&
    !definitiveStale &&
    (uncertain
      ? flow.decisionAttempt?.decision === "cancel"
      : p.state === "open" && !expired);
  return (
    <section className="goal-card routing-card" aria-label="Routing proposal">
      <div className="goal-card-heading">
        <h2>
          <Icon name="route" /> Routing proposal
        </h2>
        <span className="muted">
          {receipt
            ? receipt.decision === "cancel"
              ? "Canceled"
              : "Confirmed"
            : p
              ? p.recommendation === "attach"
                ? "Existing Session"
                : p.recommendation === "create"
                  ? "New Session"
                  : "Needs decision"
              : "Ready"}
        </span>
      </div>
      <div className="goal-card-body">
        {receipt ? (
          <>
            {receipt.session && receipt.goal ? (
              <>
                <p role="status">
                  Goal recorded in {receipt.session.title}. No agent dispatched.
                </p>
                <p>{receipt.goal.intent}</p>
                <p className="muted">
                  Goal {receipt.goal.goalId} · Revision {receipt.goal.revision}
                </p>
                <Button onClick={() => actions.openSession(receipt.session!)}>
                  Open Session
                </Button>
              </>
            ) : (
              <p role="status">
                Proposal canceled. No Session or goal was created.
              </p>
            )}
            <Button onClick={actions.reset}>Draft another goal</Button>
          </>
        ) : p ? (
          <>
            <p>{p.reason}</p>
            <div className="routing-facts">
              <div>
                <span>Goal to record</span>
                <p>{p.intent}</p>
              </div>
              <div>
                <span>Target</span>
                <p>
                  {p.recommendation === "attach"
                    ? (p.candidates.find((c) => c.seshId === p.targetSeshId)
                        ?.title ?? p.targetSeshId)
                    : p.recommendation === "create"
                      ? p.title
                      : "Ambiguous"}
                </p>
                {p.targetSeshVersion !== null && (
                  <p className="muted">Session version {p.targetSeshVersion}</p>
                )}
              </div>
            </div>
            {!!p.candidates.length && (
              <details>
                <summary>Compared Sessions ({p.candidates.length})</summary>
                <ul>
                  {p.candidates.map((c) => (
                    <li key={c.seshId}>
                      {c.title} — {c.score.toFixed(3)} ({c.comparedOn})
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div>
              <strong>Assumptions and risks</strong>
              <ul>
                {[...p.assumptions, ...p.risks].map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
            {p.needsHuman && <p role="status">Human review required.</p>}
            {p.advice ? (
              <details
                className="advisor-review"
                open={p.questions.length > 0 || p.refusals.length > 0}
              >
                <summary>Advisor recommendations ({p.advice.model})</summary>
                {p.restatedIntent && (
                  <>
                    <strong>
                      Suggested interpretation (not recorded as the goal)
                    </strong>
                    <p>{p.restatedIntent}</p>
                  </>
                )}
                {p.questions.length > 0 && (
                  <>
                    <strong>Questions to review</strong>
                    <ul>
                      {p.questions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </>
                )}
                {p.refusals.length > 0 && (
                  <>
                    <strong>Refused suggestions</strong>
                    <ul>
                      {p.refusals.map((r, i) => (
                        <li key={i}>
                          {r.axis}: {r.detail}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="muted">
                  Context {p.contextId} · <code>{p.contextDigest}</code>
                </p>
                <p className="muted">
                  Prompt digest <code>{p.advice.promptDigest}</code> ·{" "}
                  {p.advice.effort}
                </p>
                {p.advice.citations.length > 0 && (
                  <>
                    <strong>Evidence references</strong>
                    <ul>
                      {p.advice.citations.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </>
                )}
              </details>
            ) : (
              <p className="muted">No model advice was supplied.</p>
            )}
            <p className="muted">
              Proposal v{p.schemaVersion} · Proposal digest{" "}
              <code>{p.digest}</code>
            </p>
            <p className="muted">
              {expired
                ? "Proposal expired."
                : (p.blockedReason ??
                  "Nothing is scheduled. Review the exact goal before confirming.")}
            </p>
            <div className="goal-card-actions">
              <Button
                variant="default"
                disabled={!canConfirm}
                onClick={() => actions.decide("confirm")}
              >
                {uncertain && flow.decisionAttempt?.decision === "confirm"
                  ? "Retry confirmation"
                  : p.recommendation === "attach"
                    ? "Add to Session"
                    : "Create Session"}
              </Button>
              <Button
                disabled={!canCancel}
                onClick={() => actions.decide("cancel")}
              >
                {uncertain && flow.decisionAttempt?.decision === "cancel"
                  ? "Retry cancel"
                  : "Cancel proposal"}
              </Button>
              {!flow.decisionAttempt && (
                <Button disabled={pending} onClick={actions.refresh}>
                  Refresh proposal
                </Button>
              )}
              {!uncertain &&
                (definitiveStale || expired || p.state !== "open") && (
                  <Button disabled={pending} onClick={actions.reset}>
                    Revise goal
                  </Button>
                )}
            </div>
          </>
        ) : (
          <p className="muted">
            Describe the outcome, then send the goal to review the routing
            proposal.
          </p>
        )}
        {flow.error && (
          <p role="alert" className="field-error">
            {flow.error.message} ({flow.error.code})
          </p>
        )}
        {pending && (
          <p role="status" className="muted">
            Reading backend response…
          </p>
        )}
      </div>
    </section>
  );
}
export function ConductorWorkspace({
  project,
  draft,
  onDraftChange,
  onClose,
  flow,
  actions,
  persistent = false,
  connection,
}: {
  connection?: ContractConnection;
  persistent?: boolean;
  project: ProjectView;
  draft: string;
  onDraftChange: (value: string) => void;
  onClose: () => void;
  flow?: ConductorFlow;
  actions?: ConductorActions;
}) {
  return (
    <section className="conductor-workspace" aria-label="Conductor">
      <div className="conductor-thread">
        <div className="conductor-intro">
          <div className="goal-avatar">
            <Icon name="bot" size={18} />
          </div>
          <div>
            <h2>Conductor</h2>
            <p className="muted">
              Draft a goal for {project.name}. Routing checks for an existing
              Session before anything is created.
            </p>
          </div>
        </div>
        {connection && (
          <AdviceWorkspace
            connection={connection}
            intent={draft}
            onOpenSession={actions?.openSession}
          />
        )}
        {flow && actions ? (
          <ConnectedRoutingCard flow={flow} actions={actions} />
        ) : (
          <RoutingCard />
        )}
      </div>
      <aside className="conductor-dock" aria-label="Chat with the Conductor">
        <header className="goal-pane-header">
          <Icon name="bot" size={18} />
          <strong>Chat with the Conductor</strong>
          <IconButton name="x" label="Close Conductor" onClick={onClose} />
        </header>
        <div className="conductor-dock-body">
          <div className="goal-unavailable" role="status">
            <Icon name={actions ? "shield" : "circleAlert"} />
            <div>
              <strong>
                {actions
                  ? persistent
                    ? "Local test routing · explicit confirmation"
                    : "Fixture routing only"
                  : "Conductor unavailable"}
              </strong>
              <p className="muted">
                {actions
                  ? "Deterministic routing through the local backend. No model invocation or scheduler dispatch."
                  : "The backend proposal and confirmation commands are not connected."}
              </p>
            </div>
          </div>
          <GoalComposer
            value={draft}
            onChange={onDraftChange}
            context="Conductor"
            onSend={actions?.propose}
            pending={flow?.pending}
            locked={!!flow?.proposal}
          />
        </div>
      </aside>
    </section>
  );
}

export function PlanStepper({
  steps,
}: {
  steps?: readonly PlanStepPresentation[];
}) {
  const [expanded, setExpanded] = useState<string>();
  const id = useId();
  return (
    <section className="goal-card" aria-labelledby={id}>
      <div className="goal-card-heading">
        <h2 id={id}>
          <Icon name="listTodo" /> Plan
        </h2>
        <span className="muted">
          {steps ? `${steps.length} steps` : "Unavailable"}
        </span>
      </div>
      <div className="goal-card-body">
        {!steps ? (
          <p className="muted">
            The plan is not connected. Steps will appear when the contract is
            drafted.
          </p>
        ) : !steps.length ? (
          <p className="muted">
            The plan appears when the contract is drafted.
          </p>
        ) : (
          <ol className="plan-steps">
            {steps.map((step, index) => {
              const detailId = `${id}-${index}`;
              return (
                <li key={step.id}>
                  <Button
                    variant="ghost"
                    className="plan-step-trigger"
                    aria-expanded={expanded === step.id}
                    aria-controls={detailId}
                    onClick={() =>
                      setExpanded(expanded === step.id ? undefined : step.id)
                    }
                  >
                    <Icon
                      name={
                        expanded === step.id ? "chevronDown" : "chevronRight"
                      }
                    />
                    <span>{step.title}</span>
                    <span className="muted">{step.state}</span>
                  </Button>
                  <div
                    id={detailId}
                    hidden={expanded !== step.id}
                    className="plan-step-detail"
                  >
                    {step.details && <p className="muted">{step.details}</p>}
                    <strong>Task scope</strong>
                    <ul>
                      {step.scope.map((path, i) => (
                        <li key={i}>
                          <code>{path}</code>
                        </li>
                      ))}
                    </ul>
                    <strong>Required checks</strong>
                    <ul>
                      {step.checks.map((check, i) => (
                        <li key={i}>{check}</li>
                      ))}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

export function ContractApproval({
  contract,
  onDecide,
  pending = false,
}: {
  contract?: ContractPresentation;
  onDecide?: (decision: "approved" | "declined") => void;
  pending?: boolean;
}) {
  const id = useId();
  return (
    <section className="goal-card approval-card" aria-label="Contract approval">
      <div className="goal-card-heading">
        <h2>
          <Icon name="shield" /> Contract approval
        </h2>
        <span className="muted">{contract?.state ?? "Unavailable"}</span>
      </div>
      <div className="goal-card-body">
        <dl className="contract-facts">
          <div>
            <dt>Revision</dt>
            <dd>{contract?.revision ?? "Not reported"}</dd>
          </div>
          <div>
            <dt>Digest</dt>
            <dd>
              <code>{contract?.digest ?? "Not reported"}</code>
            </dd>
          </div>
        </dl>
        <div className="goal-card-actions">
          <Button
            variant="default"
            disabled={!onDecide || pending || contract?.state !== "Draft"}
            onClick={() => onDecide?.("approved")}
            aria-describedby={id}
          >
            Approve contract
          </Button>
          <Button
            disabled={!onDecide || pending || contract?.state !== "Draft"}
            onClick={() => onDecide?.("declined")}
            aria-describedby={id}
          >
            Request changes
          </Button>
        </div>
        <p className="muted" id={id}>
          {contract?.state === "Stale"
            ? "This revision is stale. Review the current contract."
            : "Approval requires a current backend revision and digest."}
        </p>
      </div>
    </section>
  );
}

export function DocumentViewer({
  document,
  onClose,
}: {
  document?: DocumentPresentation;
  onClose: () => void;
}) {
  return (
    <aside className="goal-document-pane" aria-label="Documents">
      <header className="goal-pane-header">
        <Icon name="fileText" />
        <strong>{document?.title ?? "Documents"}</strong>
        <IconButton name="x" label="Close documents" onClick={onClose} />
      </header>
      {document ? (
        <div className="goal-document-body">
          <p className="muted">Revision {document.revision}</p>
          {/* Text only; no HTML interpretation, file reads or automatic links. */}
          <pre>{document.text}</pre>
        </div>
      ) : (
        <div className="goal-document-body">
          <EmptyState
            title="Documents unavailable"
            description="The scoped artifact viewer is not connected."
          />
        </div>
      )}
    </aside>
  );
}

export function SessionWorkspace({
  session,
  draft,
  onDraftChange,
  goals,
  goalsLoading = false,
  goalsError,
  retryGoals,
  connection,
}: {
  session: SessionView;
  draft: string;
  onDraftChange: (value: string) => void;
  goals?: readonly GoalView[];
  goalsLoading?: boolean;
  goalsError?: string;
  retryGoals?: () => void;
  connection?: ContractConnection;
}) {
  const [documents, setDocuments] = useState(false);
  const workbenchToggle = useRef<HTMLButtonElement>(null);
  function closeDocuments() {
    setDocuments(false);
    requestAnimationFrame(() => workbenchToggle.current?.focus());
  }
  const flow = useContractWorkspace(connection);
  const canWrite = session.status === "draft";
  const review = flow.contract
    ? {
        revision: String(flow.contract.revision),
        digest: flow.contract.digest,
        state: flow.contract.state,
      }
    : undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [session.id]);
  return (
    <section
      className="session-workspace"
      aria-label="Session workspace"
      data-session-id={session.id}
    >
      <div className="session-workspace-head">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {session.title}
          </h2>
          <span className="muted">
            {session.status === "draft" ? "Draft" : "Canceled"}
          </span>
        </div>
        <Button
          ref={workbenchToggle}
          aria-expanded={documents}
          onClick={() => setDocuments(!documents)}
        >
          <Icon name="panel" /> Workbench
        </Button>
      </div>
      <WorkbenchLayout
        id={session.id}
        pane={
          documents ? (
            connection ? (
              <DocumentControls flow={flow} onClose={closeDocuments} />
            ) : (
              <DocumentViewer onClose={closeDocuments} />
            )
          ) : null
        }
      >
        <div className="session-content">
          <TabSet
            label="Session sections"
            defaultValue="conversation"
            onValueChange={() => setDocuments(false)}
            items={[
              {
                id: "conversation",
                label: "Conversation",
                content: (
                  <div className="session-conversation">
                    <p className="muted">
                      Conversation history is unavailable for this Session.
                    </p>
                    <section className="goal-card" aria-label="Session goals">
                      <div className="goal-card-heading">
                        <h2>
                          <Icon name="flag" /> Goals
                        </h2>
                        <span className="muted">
                          {goals ? goals.length : ""}
                        </span>
                      </div>
                      <div className="goal-card-body">
                        {goalsLoading ? (
                          <p role="status" className="muted">
                            Loading goals…
                          </p>
                        ) : goalsError ? (
                          <>
                            <p role="alert" className="field-error">
                              {goalsError}
                            </p>
                            {retryGoals && (
                              <Button onClick={retryGoals}>Retry goals</Button>
                            )}
                          </>
                        ) : goals === undefined ? (
                          <p className="muted">Goals unavailable.</p>
                        ) : goals.length === 0 ? (
                          <p className="muted">No goals recorded.</p>
                        ) : (
                          goals.map((goal) => (
                            <div className="goal-record" key={goal.goalId}>
                              <p>{goal.intent}</p>
                              <p className="muted">
                                Revision {goal.revision} · {goal.goalId}
                              </p>
                            </div>
                          ))
                        )}
                        {goals?.length === 50 && (
                          <p className="muted">Showing the first 50 goals.</p>
                        )}
                      </div>
                    </section>
                    {connection && (
                      <PlanControls
                        flow={flow}
                        goals={goals}
                        canWrite={canWrite}
                      />
                    )}
                    <PlanStepper
                      steps={flow.plan?.tasks.map((t) => ({
                        id: t.id,
                        title: t.expectedResult,
                        state: "Not reported",
                        details: `${t.id} · ${t.role} · risk ${t.risk} · goal r${t.goalRevision} · dependencies: ${t.dependsOn.join(", ") || "none"}`,
                        scope: t.scope.map((s) => s.access + ": " + s.path),
                        checks:
                          flow.taskId === t.id && flow.contract
                            ? flow.contract.criteria
                                .filter((c) => c.required)
                                .map((c) => c.expected)
                            : [],
                      }))}
                    />
                    {connection && (
                      <AcceptanceControls flow={flow} canWrite={canWrite} />
                    )}
                    <ContractApproval
                      contract={review}
                      pending={flow.pending}
                      onDecide={
                        connection && canWrite ? flow.decide : undefined
                      }
                    />
                    <GoalComposer
                      context="Session"
                      value={draft}
                      onChange={onDraftChange}
                    />
                  </div>
                ),
              },
              {
                id: "agents",
                label: "Agents",
                content: connection ? (
                  <AgentsWorkspace
                    key={connection.projectId + connection.sessionId}
                    connection={connection}
                  />
                ) : (
                  <EmptyState
                    title="Agents unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "team",
                label: "Team and tasks",
                content: connection ? (
                  <TeamWorkspace
                    key={connection.projectId + connection.sessionId}
                    connection={connection}
                  />
                ) : (
                  <EmptyState
                    title="Team unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "memory",
                label: "Memory",
                content: connection ? (
                  <MemoryWorkspace
                    key={connection.projectId + connection.sessionId}
                    connection={connection}
                  />
                ) : (
                  <EmptyState
                    title="Memory unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "execution",
                label: "Execution",
                content: connection ? (
                  <ExecutionWorkspace
                    connection={connection}
                    plan={flow.plan}
                    taskId={flow.taskId}
                    contract={flow.contract}
                  />
                ) : (
                  <EmptyState
                    title="Execution unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "evidence",
                label: "Evidence",
                content: connection ? (
                  <>
                    <ReviewWorkspace connection={connection} />
                    <EvidenceWorkspace
                      key={`${connection.projectId}:${connection.sessionId}:${flow.plan?.revision}:${flow.taskId}`}
                      connection={connection}
                      plan={flow.plan}
                      taskId={flow.taskId}
                    />
                  </>
                ) : (
                  <EmptyState
                    title="Evidence unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "checks",
                label: "Checks",
                content: connection ? (
                  <>
                    <AcceptanceControls flow={flow} canWrite={canWrite} />
                    <ContractApproval
                      contract={review}
                      pending={flow.pending}
                      onDecide={canWrite ? flow.decide : undefined}
                    />
                  </>
                ) : (
                  <EmptyState
                    title="Required checks unavailable"
                    description="Check definitions appear when the acceptance contract is connected. No results are reported."
                  />
                ),
              },
            ]}
          />
        </div>
      </WorkbenchLayout>
    </section>
  );
}
