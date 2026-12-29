import { useEffect, useId, useRef, useState } from "react";
import { RegistryTextarea } from "./ui/registry";
import { Button, Icon, IconButton } from "./primitives";
import { TabSet } from "./navigation";
import { EmptyState } from "./surfaces";
import type { ProjectView, SessionView } from "../../host/projects-fixture.mts";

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
  state: "Waiting" | "In progress" | "Done" | "Failed" | "Blocked";
  scope: readonly string[];
  checks: readonly string[];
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
}: {
  value: string;
  onChange: (value: string) => void;
  context: "Conductor" | "Session";
}) {
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (context === "Conductor") textarea.current?.focus();
  }, [context]);
  const reason =
    context === "Conductor"
      ? "Conductor routing is not connected. Your draft stays in this window."
      : "Session messaging is not available in this phase. Your draft stays in this window.";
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
        placeholder={
          context === "Conductor"
            ? "What do you want to get done?"
            : "Message the Session…"
        }
        aria-describedby={`${id}-reason`}
        rows={3}
      />
      <div className="goal-composer-actions">
        <span className="muted" id={`${id}-reason`}>
          {reason}
        </span>
        <Button
          variant="default"
          disabled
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

export function ConductorWorkspace({
  project,
  draft,
  onDraftChange,
  onClose,
}: {
  project: ProjectView;
  draft: string;
  onDraftChange: (value: string) => void;
  onClose: () => void;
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
              Draft a goal for {project.name}. Routing will check for an
              existing Session before anything is created.
            </p>
          </div>
        </div>
        <RoutingCard />
      </div>
      <aside className="conductor-dock" aria-label="Chat with the Conductor">
        <header className="goal-pane-header">
          <Icon name="bot" size={18} />
          <strong>Chat with the Conductor</strong>
          <IconButton name="x" label="Close Conductor" onClick={onClose} />
        </header>
        <div className="conductor-dock-body">
          <div className="goal-unavailable" role="status">
            <Icon name="circleAlert" />
            <div>
              <strong>Conductor unavailable</strong>
              <p className="muted">
                The backend proposal and confirmation commands are not
                connected.
              </p>
            </div>
          </div>
          <GoalComposer
            value={draft}
            onChange={onDraftChange}
            context="Conductor"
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
                    <strong>Write scope</strong>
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
}: {
  contract?: ContractPresentation;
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
          <Button variant="default" disabled aria-describedby={id}>
            Approve contract
          </Button>
          <Button disabled aria-describedby={id}>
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
}: {
  session: SessionView;
  draft: string;
  onDraftChange: (value: string) => void;
}) {
  const [documents, setDocuments] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [session.id]);
  return (
    <section className="session-workspace" aria-label="Session workspace">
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
          aria-expanded={documents}
          onClick={() => setDocuments(!documents)}
        >
          <Icon name="panel" /> Workbench
        </Button>
      </div>
      <div
        className={`session-workspace-layout ${documents ? "with-documents" : ""}`}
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
                    <PlanStepper />
                    <ContractApproval />
                    <GoalComposer
                      context="Session"
                      value={draft}
                      onChange={onDraftChange}
                    />
                  </div>
                ),
              },
              {
                id: "checks",
                label: "Checks",
                content: (
                  <EmptyState
                    title="Required checks unavailable"
                    description="Check definitions appear when the acceptance contract is connected. No results are reported."
                  />
                ),
              },
            ]}
          />
        </div>
        {documents && <DocumentViewer onClose={() => setDocuments(false)} />}
      </div>
    </section>
  );
}
