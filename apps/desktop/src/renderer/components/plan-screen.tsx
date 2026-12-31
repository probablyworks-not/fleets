// F3.2 / F3.18: the plan as one vertical list. States come from stored records;
// drafting, revisions and briefs are in the plan records dialog.
import { useId, useState, type ReactNode } from "react";
import { Button, Icon } from "./primitives";
import { Modal } from "./overlays";
import { AgentMark } from "./session-parts";
import { PlanControls, useContractWorkspace } from "./contract-workspace";
import type { ContractConnection } from "./contract-workspace";
import { ExecutionWorkspace } from "./execution-workspace";
import type { SessionTeam } from "./use-session-team";
import type { GoalView } from "../../host/projects-fixture.mts";
import { planSteps, type PlanStepView } from "../session-records";
import type { PodsIconName } from "../../theme/icons";

export type PlanStepPresentation = {
  id: string;
  title: string;
  state:
    | "Waiting"
    | "In progress"
    | "Done"
    | "Failed"
    | "Blocked"
    | "Unknown"
    | "Not reported";
  scope: readonly string[];
  checks: readonly string[];
  details?: string;
  note?: string;
  owner?: string;
  chip?: string;
};

const marks: Record<PlanStepPresentation["state"], PodsIconName> = {
  Done: "check",
  "In progress": "loader",
  Waiting: "circle",
  Failed: "x",
  Blocked: "ban",
  Unknown: "help",
  "Not reported": "help",
};
const tally = [
  ["Done", "done"],
  ["In progress", "in progress"],
  ["Waiting", "waiting"],
  ["Failed", "failed"],
  ["Blocked", "blocked"],
] as const;

export function PlanStepper({
  steps,
  renderDetail,
  onExpand,
  onChip,
}: {
  steps?: readonly PlanStepPresentation[];
  renderDetail?: (step: PlanStepPresentation) => ReactNode;
  onExpand?: (id: string) => void;
  onChip?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string>();
  const id = useId();
  if (!steps)
    return (
      <section aria-labelledby={id}>
        <h2 id={id} className="sr-only">
          Plan
        </h2>
        <p className="muted">Unavailable. The plan has not been read.</p>
      </section>
    );
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="sr-only">
        Plan
      </h2>
      {!steps.length ? (
        <p className="muted plan-empty">
          0 steps. The plan appears when the contract is drafted.
        </p>
      ) : (
        <>
          <div className="plan-progress" aria-hidden="true">
            {steps.map((s) => (
              <span key={s.id} data-state={s.state} />
            ))}
          </div>
          <p className="plan-counts">
            {tally.map(([state, words]) => {
              const count = steps.filter((s) => s.state === state).length;
              return count || state === "Done" ? (
                <span key={state} data-state={state}>
                  <b>{count}</b> {words}
                </span>
              ) : null;
            })}
          </p>
          <ol className="plan-list">
            {steps.map((step, index) => {
              const detailId = `${id}-${index}`;
              const open = expanded === step.id;
              return (
                <li key={step.id} data-state={step.state}>
                  <button
                    type="button"
                    className="plan-row"
                    aria-expanded={open}
                    aria-controls={detailId}
                    onClick={() => {
                      setExpanded(open ? undefined : step.id);
                      if (!open) onExpand?.(step.id);
                    }}
                  >
                    <span className="plan-mark" aria-hidden="true">
                      <Icon name={marks[step.state]} size={13} />
                    </span>
                    <span className="plan-title">
                      <strong>{step.title}</strong>
                      {step.note && <span>{step.note}</span>}
                    </span>
                    <span className="plan-owner">
                      {step.owner ? (
                        <>
                          <AgentMark size={13} /> {step.owner}
                        </>
                      ) : (
                        "No agent"
                      )}
                    </span>
                    <span className="plan-state">{step.state}</span>
                  </button>
                  {step.chip && (
                    <button
                      type="button"
                      className="plan-chip mono"
                      onClick={() => onChip?.(step.id)}
                    >
                      <Icon name="fileText" size={12} /> {step.chip}
                    </button>
                  )}
                  <div id={detailId} className="plan-detail" hidden={!open}>
                    {open &&
                      (renderDetail?.(step) ?? (
                        <p className="muted">{step.details}</p>
                      ))}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

export function PlanScreen({
  team,
  flow,
  connection,
  goals,
  canWrite,
  onMessage,
  onOpenContract,
}: {
  team: SessionTeam;
  flow: ReturnType<typeof useContractWorkspace>;
  connection: ContractConnection;
  goals?: readonly GoalView[];
  canWrite: boolean;
  onMessage: (name: string) => void;
  onOpenContract: (taskId: string) => void;
}) {
  const [records, setRecords] = useState(false);
  const [running, setRunning] = useState<PlanStepView>();
  const plan = planSteps({
    heads: team.heads,
    members: team.members,
    assignments: team.assignments,
    runs: team.runs,
    team: team.team,
    loaded: team.teamLoaded,
  });
  const views = plan.steps ?? [];
  const steps = plan.steps?.map((s) => ({
    ...s,
    scope: s.edits,
    checks: [],
    chip: s.contract ? `Contract r${s.contract.revision}` : undefined,
  }));
  const detail = (step: PlanStepPresentation) => {
    const view = views.find((v) => v.id === step.id);
    if (!view) return null;
    const contract =
      flow.taskId === view.id && flow.contract ? flow.contract : undefined;
    return (
      <>
        <dl className="plan-facts">
          <dt>Comes after</dt>
          <dd>{view.after.join(", ") || "Nothing"}</dd>
          <dt>Delivers</dt>
          <dd>{view.expected}</dd>
          <dt>Checks</dt>
          <dd>
            {contract ? (
              <ul>
                {contract.criteria.map((c) => (
                  <li key={c.id}>{c.expected}</li>
                ))}
              </ul>
            ) : view.contract ? (
              (view.contract.decision ?? "Waiting for your approval")
            ) : (
              "None drafted"
            )}
          </dd>
          <dt>{view.edits.length ? "Can edit" : "Reads"}</dt>
          <dd className="mono">
            {(view.edits.length ? view.edits : view.reads).join(", ") ||
              "Nothing"}
          </dd>
        </dl>
        {!view.goalCurrent && (
          <p className="field-error">
            The goal changed after this step was planned.
          </p>
        )}
        <div className="plan-actions">
          <Button onClick={() => onOpenContract(view.id)}>
            {view.contract ? "Open contract" : "Draft checks"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              flow.openContract(view.id);
              setRunning(view);
            }}
          >
            Run it yourself
          </Button>
          {view.owner && (
            <Button onClick={() => onMessage(view.owner!)}>
              Message {view.owner}
            </Button>
          )}
        </div>
      </>
    );
  };
  return (
    <div className="plan-screen">
      {team.error && (
        <p role="alert" className="field-error">
          {team.error}
        </p>
      )}
      {plan.warning && <p className="plan-warning">{plan.warning}</p>}
      {!team.teamLoaded ? (
        <p role="status" className="muted">
          Loading the plan…
        </p>
      ) : (
        <PlanStepper
          steps={steps}
          renderDetail={detail}
          onExpand={(taskId) => {
            if (views.find((v) => v.id === taskId)?.contract)
              flow.openContract(taskId);
          }}
          onChip={onOpenContract}
        />
      )}
      <div className="plan-footer">
        <Button
          variant={views.length ? "ghost" : "outline"}
          onClick={() => setRecords(true)}
        >
          {views.length ? "Plan records" : "Draft a plan"}
        </Button>
      </div>
      <Modal
        hideTrigger
        trigger="Plan records"
        title={views.length ? "Plan records" : "Draft a plan"}
        description="Saving a plan starts no agent and edits no file."
        open={records}
        onOpenChange={(open) => {
          setRecords(open);
          if (!open) void team.refresh();
        }}
        dismissLabel="Close"
      >
        <PlanControls flow={flow} goals={goals} canWrite={canWrite} />
      </Modal>
      <Modal
        hideTrigger
        trigger="Run it yourself"
        title={running ? `Run ${running.title}` : "Run"}
        description="One task, one worker, with your consent at each step."
        open={!!running}
        onOpenChange={(open) => {
          if (!open) {
            setRunning(undefined);
            void team.refresh();
          }
        }}
        dismissLabel="Close"
      >
        {running && (
          <ExecutionWorkspace
            connection={connection}
            plan={flow.plan}
            taskId={running.id}
            contract={flow.taskId === running.id ? flow.contract : undefined}
          />
        )}
      </Modal>
    </div>
  );
}
