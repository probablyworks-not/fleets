import { SessionThread } from "./session-thread";
import { TeamScreen } from "./team-screen";
import { AgentMark } from "./session-parts";
import { useSessionTeam, type SessionTeam } from "./use-session-team";
import {
  addressDraft,
  planTeam,
  readPlanTasks,
  type CheckRow,
} from "../session-records";
import { MemoryWorkspace } from "./memory-workspace";
import type { ArtifactView } from "../../host/contract-fixture.mts";
import { AdviceWorkspace } from "./advice-workspace";
import { WorkbenchLayout } from "./resizable";
import { PlanScreen, PlanStepper } from "./plan-screen";
import { ChecksScreen, ReceiptPane } from "./checks-screen";
export { PlanStepper };
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./overlays";
import { Markdown } from "./markdown";
import { RegistryTextarea } from "./ui/registry";
import { Button, Icon, IconButton } from "./primitives";
import { TabSet } from "./navigation";
import { EmptyState } from "./surfaces";
import {
  useContractWorkspace,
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
  context: "Conductor";
  onSend?: () => void;
  pending?: boolean;
  locked?: boolean;
}) {
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => textarea.current?.focus(), []);
  const reason = onSend
    ? "Review the proposal before confirming. No agent will run."
    : "Conductor routing is not connected. Your draft stays in this window.";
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
        placeholder="What do you want to get done?"
        aria-describedby={`${id}-reason`}
        rows={3}
        maxLength={2000}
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
          aria-label="Send goal"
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
          <Icon name="route" /> Proposed routing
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
// The backend's word for a Session is internal.
const inWords = (line: string) => {
  const said = line.replace(/\bSesh\b/g, "Session");
  return said.charAt(0).toUpperCase() + said.slice(1);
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
          <Icon name="route" /> Proposed routing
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
            <p>{inWords(p.reason)}</p>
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
                  <li key={i}>{inWords(line)}</li>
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
            <details>
              <summary>Proposal digest</summary>
              <p className="muted">
                Proposal v{p.schemaVersion} · <code>{p.digest}</code>
              </p>
            </details>
            <p className="muted">
              {expired
                ? "Proposal expired."
                : (p.blockedReason ??
                  "Deterministic routing. Nothing runs until you confirm.")}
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
  chat,
  children,
}: {
  connection?: ContractConnection;
  /** The conversation with the Conductor, where a real engine can serve it. */
  chat?: ReactNode;
  persistent?: boolean;
  project: ProjectView;
  draft: string;
  onDraftChange: (value: string) => void;
  onClose: () => void;
  flow?: ConductorFlow;
  actions?: ConductorActions;
  /** The project board. It stays in view until a goal has been sent. */
  children?: ReactNode;
}) {
  const [planning, setPlanning] = useState(false);
  const sent = !!(flow?.proposal || flow?.receipt);
  return (
    <section
      className="conductor-workspace"
      aria-label={`Conductor for ${project.name}`}
    >
      {sent && flow && actions && (
        <div className="conductor-thread">
          {flow.proposal && (
            <div className="conductor-message">
              <span className="muted">You</span>
              <p>{flow.proposal.intent}</p>
            </div>
          )}
          <div className="conductor-message">
            <span className="muted">
              <Icon name="crown" size={12} /> Conductor
            </span>
            <ConnectedRoutingCard flow={flow} actions={actions} />
          </div>
        </div>
      )}
      {/* Kept mounted so the project's tabs stay in the header. */}
      <div className="conductor-board" hidden={!!(sent && flow && actions)}>
        {children}
      </div>
      <aside className="conductor-dock" aria-label="Chat with the Conductor">
        <header className="goal-pane-header">
          <Icon name="crown" />
          <strong>Chat with the Conductor</strong>
          {connection && !chat && (
            <Modal
              trigger="Plan with a model"
              icon="ellipsis"
              title="Plan with a model"
              description="Asks a provider for planning advice. Nothing is sent to a provider until you review the context and consent."
              open={planning}
              onOpenChange={setPlanning}
              dismissLabel="Close"
            >
              <AdviceWorkspace
                connection={connection}
                intent={draft}
                onOpenSession={actions?.openSession}
              />
            </Modal>
          )}
          <IconButton name="x" label="Close Conductor" onClick={onClose} />
        </header>
        {chat ?? (
          <div className="conductor-dock-body">
            <div className="conductor-dock-messages">
              <p className="conductor-bubble">
                Tell me the outcome you want. I will check it against work
                already in flight before anything is scheduled.
              </p>
              {!actions ? (
                <p className="muted" role="status">
                  Conductor unavailable. The backend proposal and confirmation
                  commands are not connected.
                </p>
              ) : (
                !persistent && (
                  <p className="muted" role="status">
                    Fixture routing only
                  </p>
                )
              )}
              {!sent && flow?.pending && (
                <p className="muted" role="status">
                  Checking work already in flight…
                </p>
              )}
              {!sent && flow?.error && actions && (
                <div className="conductor-send-error" role="alert">
                  <p className="field-error">
                    Not sent. {flow.error.message} ({flow.error.code})
                  </p>
                  <Button onClick={actions.propose}>Retry</Button>
                </div>
              )}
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
        )}
      </aside>
    </section>
  );
}

/** F4.9: the Workbench view of one task's contract, and your decision on it. */
function ContractPane({
  flow,
  team,
  canWrite,
}: {
  flow: ReturnType<typeof useContractWorkspace>;
  team: SessionTeam;
  canWrite: boolean;
}) {
  const writers = readPlanTasks(team.heads).flatMap((task) =>
    task.scope
      .filter((s) => s.access === "write")
      .map((s) => ({
        path: s.path,
        who:
          team.members.find((m) =>
            team.assignments.some(
              (a) => a.taskId === task.id && a.agentId === m.agentId,
            ),
          )?.name ?? task.role,
      })),
  );
  return (
    <section className="contract-pane" aria-label="Contract">
      <h3>
        Contract{flow.plan && flow.taskId ? ` · task ${flow.taskId}` : ""}
        {flow.contract ? ` · r${flow.contract.revision}` : ""}
      </h3>
      {flow.error && (
        <p role="alert" className="field-error">
          {flow.error}
        </p>
      )}
      {flow.plan ? (
        <>
          <div className="contract-scope">
            <p className="contract-label">
              Write scope · one writer per overlapping path
            </p>
            {writers.length ? (
              writers.map((w) => (
                <p key={w.path + w.who} className="mono">
                  <span>{w.path}</span>
                  <span>{w.who} · write</span>
                </p>
              ))
            ) : (
              <p className="muted">No task may write.</p>
            )}
          </div>
          <AcceptanceControls flow={flow} canWrite={canWrite} />
        </>
      ) : (
        <p className="muted">The contract appears when a plan is drafted.</p>
      )}
      <ContractApproval
        contract={
          flow.contract
            ? {
                revision: String(flow.contract.revision),
                digest: flow.contract.digest,
                state: flow.contract.state,
              }
            : undefined
        }
        pending={flow.pending}
        onDecide={canWrite ? flow.decide : undefined}
      />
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
          <Icon name="shield" /> Your decision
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
            : contract?.state === "Draft"
              ? "Approving binds to this exact revision. A later revision needs its own decision."
              : contract
                ? "This decision applies to this revision only."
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
          {/* No HTML interpretation, file reads or automatic links. */}
          <Markdown text={document.text} />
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
  headerSlot,
  onOpenAgent,
  projectName,
  onBack,
}: {
  /** The shell's 40px header. Without it the header renders in place. */
  headerSlot?: HTMLElement | null;
  onOpenAgent?: (agentId?: string) => void;
  projectName?: string;
  onBack?: () => void;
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
  const [tab, setTab] = useState("conversation");
  const team = useSessionTeam(connection);
  const current = planTeam(team.team, team.heads);
  const teamTasks = Array.isArray(current?.tasks) ? current.tasks : [];
  const verified = teamTasks.filter(
    (t) =>
      !!t && typeof t === "object" && "state" in t && t.state === "verified",
  ).length;
  function showTab(next: string) {
    setTab(next);
    setDocuments(false);
    if (["conversation", "plan", "team"].includes(next)) void team.refresh();
  }
  const workbenchToggle = useRef<HTMLButtonElement>(null);
  function closeDocuments() {
    setDocuments(false);
    requestAnimationFrame(() => workbenchToggle.current?.focus());
  }
  const flow = useContractWorkspace(connection);
  // A saved plan or contract changes what the Plan and Team screens show.
  useEffect(() => {
    if (flow.saved) void team.refresh();
  }, [flow.saved]);
  // What the Workbench is showing above the documents.
  const [receipt, setReceipt] = useState<CheckRow>();
  const [fileOnly, setFileOnly] = useState(false);
  function openFile(file: ArtifactView) {
    flow.openDocument(file);
    setReceipt(undefined);
    setFileOnly(true);
    setDocuments(true);
  }
  function openContract(taskId: string) {
    setFileOnly(false);
    flow.openContract(taskId);
    setReceipt(undefined);
    setDocuments(true);
  }
  function openCheck(row: CheckRow) {
    if (!row.receipt) return openContract(row.taskId);
    setFileOnly(false);
    setReceipt(row);
    setDocuments(true);
  }
  const canWrite = session.status === "draft";
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [session.id]);
  const header = (tabs: ReactNode) => (
    <div className="session-header">
      {onBack && projectName && (
        <>
          <button
            type="button"
            className="crumb"
            data-crumb="project"
            onClick={onBack}
          >
            {projectName}
          </button>
          <span className="crumb-sep" aria-hidden="true">
            /
          </span>
        </>
      )}
      <h2 ref={heading} tabIndex={-1} title={session.title}>
        {session.title}
      </h2>
      {tabs}
      <span className="session-header-status muted">
        {teamTasks.length > 0 && (
          <button
            type="button"
            className="crumb mono"
            onClick={() => showTab("plan")}
          >
            {verified} of {teamTasks.length} verified
          </button>
        )}
        {team.members.map((m) => (
          <span key={m.agentId} title={`${m.name} · ${m.role}`}>
            <AgentMark size={12} />
          </span>
        ))}
        {session.status === "draft" ? "Draft" : "Canceled"}
      </span>
      <Button
        ref={workbenchToggle}
        aria-expanded={documents}
        onClick={() => {
          setFileOnly(false);
          setDocuments(!documents);
        }}
      >
        <Icon name="panel" /> Workbench
      </Button>
    </div>
  );
  return (
    <section
      className="session-workspace"
      aria-label="Session workspace"
      data-session-id={session.id}
    >
      <WorkbenchLayout
        id={session.id}
        pane={
          documents ? (
            connection ? (
              <DocumentControls
                flow={flow}
                onClose={closeDocuments}
                contract={
                  fileOnly ? undefined : receipt ? (
                    <ReceiptPane row={receipt} flow={flow} />
                  ) : (
                    <ContractPane flow={flow} team={team} canWrite={canWrite} />
                  )
                }
              />
            ) : (
              <DocumentViewer onClose={closeDocuments} />
            )
          ) : null
        }
      >
        <div className="session-content">
          <TabSet
            label="Session sections"
            renderList={(list) =>
              headerSlot ? (
                createPortal(header(list), headerSlot)
              ) : (
                <div className="session-workspace-head">{header(list)}</div>
              )
            }
            defaultValue="conversation"
            value={tab}
            onValueChange={showTab}
            items={[
              {
                id: "conversation",
                label: "Conversation",
                content: (
                  <SessionThread
                    team={connection ? team : undefined}
                    goals={goals}
                    goalsLoading={goalsLoading}
                    goalsError={goalsError}
                    retryGoals={retryGoals}
                    draft={draft}
                    onDraftChange={onDraftChange}
                    onOpenTeam={() => showTab("team")}
                  />
                ),
              },
              {
                id: "plan",
                label: "Plan",
                content: connection ? (
                  <PlanScreen
                    team={team}
                    flow={flow}
                    connection={connection}
                    goals={goals}
                    canWrite={canWrite}
                    onOpenContract={openContract}
                    onMessage={(name) => {
                      onDraftChange(addressDraft(draft, name, team.members));
                      showTab("conversation");
                    }}
                  />
                ) : (
                  <PlanStepper />
                ),
              },
              {
                id: "team",
                label: "Team",
                content: connection ? (
                  <TeamScreen
                    team={team}
                    connection={connection}
                    onOpenAgent={onOpenAgent}
                    onMessage={(name) => {
                      onDraftChange(addressDraft(draft, name, team.members));
                      showTab("conversation");
                    }}
                  />
                ) : (
                  <EmptyState
                    title="Team unavailable"
                    description="No scoped backend connection."
                  />
                ),
              },
              {
                id: "checks",
                label: "Checks",
                content: connection ? (
                  <ChecksScreen
                    team={team}
                    connection={connection}
                    flow={flow}
                    onOpenCheck={openCheck}
                  />
                ) : (
                  <EmptyState
                    title="Required checks unavailable"
                    description="Check definitions appear when the acceptance contract is connected. No results are reported."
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
                    sessions={[{ id: session.id, title: session.title }]}
                    onOpenFile={openFile}
                  />
                ) : (
                  <EmptyState
                    title="Memory unavailable"
                    description="No scoped backend connection."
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
