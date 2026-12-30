import { useRef, useState } from "react";
import type {
  GoalView,
  ProjectsAPI,
  Result,
} from "../../host/projects-fixture.mts";
import type {
  ArtifactView,
  ContractView,
  DocumentView,
  PlanView,
} from "../../host/contract-fixture.mts";
import { Button, IconButton } from "./primitives";
import { InputField, TextareaField } from "./forms";

export type ContractConnection = {
  projectId: string;
  sessionId: string;
  run: <T>(
    action: (api: ProjectsAPI) => Promise<Result<T>>,
  ) => Promise<Result<T>>;
};
export function useContractWorkspace(
  connection: ContractConnection | undefined,
) {
  const [plan, setPlan] = useState<PlanView>();
  const [contract, setContract] = useState<ContractView>();
  const [taskId, setTaskId] = useState("");
  const [documents, setDocuments] = useState<ArtifactView[]>();
  const [document, setDocument] = useState<DocumentView>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const guard = useRef(false);
  async function perform<T>(
    action: (api: ProjectsAPI, p: string, s: string) => Promise<Result<T>>,
    apply: (v: T) => void,
  ) {
    if (!connection || guard.current) return;
    guard.current = true;
    setPending(true);
    setError(undefined);
    try {
      const r = await connection.run((api) =>
        action(api, connection.projectId, connection.sessionId),
      );
      if (r.ok) apply(r.result);
      else setError(r.error.message + " (" + r.error.code + ")");
    } catch {
      setError("Could not read the stored record. Refresh before retrying.");
    } finally {
      guard.current = false;
      setPending(false);
    }
  }
  const applyPlan = (p: PlanView) => {
    setPlan(p);
    setTaskId(p.tasks[0]?.id ?? "");
    setContract(undefined);
  };
  return {
    plan,
    contract,
    taskId,
    documents,
    document,
    pending,
    error,
    selectTask: (task: string) => {
      if (!guard.current) {
        setTaskId(task);
        setContract(undefined);
      }
    },
    loadPlan: (r: number) => {
      if (!guard.current) {
        setPlan(undefined);
        setContract(undefined);
        void perform((api, p, s) => api.readPlan(p, s, r), applyPlan);
      }
    },
    draftPlan: (g: GoalView, path: string, expected: string) =>
      void perform(
        (api, p, s) =>
          api.draftPlan(p, s, g.goalId, g.revision, path, expected),
        applyPlan,
      ),
    loadContract: (revision: number) => {
      if (plan && taskId && !guard.current) {
        setContract(undefined);
        void perform(
          (api, p, s) =>
            api.readContract(p, s, plan.revision, taskId, revision),
          setContract,
        );
      }
    },
    draftAcceptance: (expected: string, definition: ArtifactView) => {
      if (plan && taskId)
        void perform(
          (api, p, s) =>
            api.draftAcceptance(
              p,
              s,
              plan.revision,
              taskId,
              expected,
              definition.artifactId,
              definition.revision,
              definition.digest,
            ),
          setContract,
        );
    },
    decide: (decision: "approved" | "declined") => {
      if (plan && taskId && contract?.state === "Draft" && !guard.current) {
        // Clear current approval affordances until a real backend read confirms the outcome.
        setContract(undefined);
        void perform(
          (api, p, s) =>
            api.decideAcceptance(
              p,
              s,
              plan.revision,
              taskId,
              contract.revision,
              contract.digest,
              decision,
            ),
          setContract,
        );
      }
    },
    refreshDocuments: () => {
      if (!guard.current) {
        setDocuments(undefined);
        void perform((api, p, s) => api.listDocuments(p, s), setDocuments);
      }
    },
    openDocument: (
      a: Pick<ArtifactView, "artifactId" | "revision" | "digest">,
    ) => {
      if (!guard.current) {
        setDocument(undefined);
        void perform(
          (api, p, s) =>
            api.openDocument(p, s, a.artifactId, a.revision, a.digest),
          setDocument,
        );
      }
    },
    writeDefinition: (id: string, body: string) =>
      void perform(
        (api, p, s) => api.writeDefinition(p, s, id, body),
        (a) => {
          setDocuments((previous) =>
            previous
              ? [...previous.filter((v) => v.artifactId !== a.artifactId), a]
              : [a],
          );
        },
      ),
  };
}
type Flow = ReturnType<typeof useContractWorkspace>;
function Notice({ flow }: { flow: Flow }) {
  return (
    <>
      {flow.pending && (
        <p role="status" className="muted">
          Reading or saving fixture record…
        </p>
      )}
      {flow.error && (
        <p role="alert" className="field-error">
          {flow.error}
        </p>
      )}
    </>
  );
}
export function PlanControls({
  flow,
  goals,
  canWrite,
}: {
  flow: Flow;
  goals?: readonly GoalView[];
  canWrite: boolean;
}) {
  const [revision, setRevision] = useState("1");
  const [goalId, setGoalId] = useState("");
  const [path, setPath] = useState("");
  const [expected, setExpected] = useState("");
  const [author, setAuthor] = useState(false);
  const selected = goals?.find((g) => g.goalId === goalId);
  return (
    <section className="goal-card" aria-label="Plan revision">
      <div className="goal-card-heading">
        <h2>Plan revision</h2>
      </div>
      <div className="goal-card-body contract-fields">
        <p className="muted">
          Automatic plan generation is unavailable. Inspect an existing
          revision, or author an initial read-only fixture task.
        </p>
        <InputField
          label="Plan revision"
          type="number"
          min="1"
          max="1000000"
          value={revision}
          onChange={(e) => setRevision(e.target.value)}
          disabled={flow.pending}
        />
        <Button
          disabled={
            flow.pending ||
            !Number.isSafeInteger(Number(revision)) ||
            Number(revision) < 1
          }
          onClick={() => flow.loadPlan(Number(revision))}
        >
          Load plan
        </Button>
        {flow.plan && (
          <p className="muted">
            Stored plan revision {flow.plan.revision} ·{" "}
            <code>{flow.plan.digest}</code>
          </p>
        )}
        {!flow.plan && canWrite && !!goals?.length && (
          <>
            <Button disabled={flow.pending} onClick={() => setAuthor(!author)}>
              {author ? "Close draft" : "Author fixture plan"}
            </Button>
            {author && (
              <>
                <label>
                  Goal{" "}
                  <select
                    className="contract-input"
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                    disabled={flow.pending}
                  >
                    <option value="">Choose a goal</option>
                    {goals.map((g) => (
                      <option key={g.goalId} value={g.goalId}>
                        {g.intent} (r{g.revision})
                      </option>
                    ))}
                  </select>
                </label>
                <InputField
                  label="Read scope (relative path)"
                  value={path}
                  maxLength={256}
                  onChange={(e) => setPath(e.target.value)}
                  disabled={flow.pending}
                />
                <TextareaField
                  label="Task expected result"
                  value={expected}
                  maxLength={256}
                  onChange={(e) => setExpected(e.target.value)}
                  disabled={flow.pending}
                />
                <Button
                  disabled={
                    flow.pending ||
                    !selected ||
                    !path.trim() ||
                    !expected.trim()
                  }
                  onClick={() => {
                    if (selected) flow.draftPlan(selected, path, expected);
                  }}
                >
                  Save initial fixture plan
                </Button>
                <p className="muted">
                  One human-authored verifier task. Saves records only; does not
                  read files, run checks or dispatch agents.
                </p>
              </>
            )}
          </>
        )}
        <Notice flow={flow} />
      </div>
    </section>
  );
}
export function AcceptanceControls({
  flow,
  canWrite,
}: {
  flow: Flow;
  canWrite: boolean;
}) {
  const [revision, setRevision] = useState("1");
  const [expected, setExpected] = useState("");
  const [body, setBody] = useState("");
  const [definitionId, setDefinitionId] = useState("");
  const [artifactKey, setArtifactKey] = useState("");
  const [keyBody, setKeyBody] = useState("");
  const defs = flow.documents?.filter((a) => a.kind === "check-definition");
  const definition = defs?.find((a) => a.artifactId === definitionId);
  if (!flow.plan)
    return (
      <p className="muted">Load a stored plan to review acceptance criteria.</p>
    );
  return (
    <section className="goal-card" aria-label="Acceptance criteria">
      <div className="goal-card-heading">
        <h2>Acceptance criteria</h2>
      </div>
      <div className="goal-card-body contract-fields">
        <label>
          Task{" "}
          <select
            className="contract-input"
            value={flow.taskId}
            disabled={flow.pending}
            onChange={(e) => flow.selectTask(e.target.value)}
          >
            {flow.plan.tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} · {t.role}
              </option>
            ))}
          </select>
        </label>
        <InputField
          label="Contract revision"
          type="number"
          min="1"
          max="1000000"
          value={revision}
          onChange={(e) => setRevision(e.target.value)}
          disabled={flow.pending}
        />
        <Button
          disabled={
            flow.pending ||
            !flow.taskId ||
            !Number.isSafeInteger(Number(revision)) ||
            Number(revision) < 1
          }
          onClick={() => flow.loadContract(Number(revision))}
        >
          Load contract
        </Button>
        {flow.contract ? (
          <ul className="contract-criteria">
            {flow.contract.criteria.map((c) => (
              <li key={c.id}>
                <strong>{c.expected}</strong>
                <p className="muted">
                  {c.required ? "Required" : "Optional"} · {c.weightBps / 100}%
                  · {c.check.id} v{c.check.version}
                </p>
                <p className="muted">
                  Definition r{c.check.definition.revision} ·{" "}
                  <code>{c.check.definition.digest}</code>
                </p>
                <Button
                  disabled={flow.pending}
                  onClick={() => flow.openDocument(c.check.definition)}
                >
                  Read check definition
                </Button>
                {flow.document?.digest === c.check.definition.digest && (
                  <pre>{flow.document.text}</pre>
                )}
              </li>
            ))}
          </ul>
        ) : (
          canWrite && (
            <>
              <TextareaField
                label="Check definition (manual instructions)"
                value={body}
                maxLength={8000}
                onChange={(e) => setBody(e.target.value)}
                disabled={flow.pending}
              />
              <Button
                disabled={flow.pending || !body.trim()}
                onClick={() => {
                  const key =
                    artifactKey && keyBody === body
                      ? artifactKey
                      : crypto.randomUUID();
                  setArtifactKey(key);
                  setKeyBody(body);
                  setDefinitionId(key);
                  flow.writeDefinition(key, body);
                }}
              >
                Save check definition
              </Button>
              <Button disabled={flow.pending} onClick={flow.refreshDocuments}>
                Refresh definitions
              </Button>
              <label>
                Definition{" "}
                <select
                  className="contract-input"
                  value={definitionId}
                  onChange={(e) => setDefinitionId(e.target.value)}
                  disabled={flow.pending}
                >
                  <option value="">Choose stored definition</option>
                  {defs?.map((a) => (
                    <option key={a.artifactId} value={a.artifactId}>
                      {a.artifactId} · r{a.revision}
                    </option>
                  ))}
                </select>
              </label>
              <TextareaField
                label="Expected criterion"
                value={expected}
                maxLength={256}
                onChange={(e) => setExpected(e.target.value)}
                disabled={flow.pending}
              />
              <Button
                disabled={
                  flow.pending ||
                  !definition ||
                  !expected.trim() ||
                  !flow.taskId
                }
                onClick={() => {
                  if (definition) flow.draftAcceptance(expected, definition);
                }}
              >
                Save initial acceptance contract
              </Button>
              <p className="muted">
                One required criterion, weight 100%. No check results or
                execution.
              </p>
            </>
          )
        )}
        <Notice flow={flow} />
      </div>
    </section>
  );
}
export function DocumentControls({
  flow,
  onClose,
}: {
  flow: Flow;
  onClose: () => void;
}) {
  return (
    <aside className="goal-document-pane" aria-label="Documents">
      <header className="goal-pane-header">
        <strong>Documents</strong>
        <IconButton name="x" label="Close documents" onClick={onClose} />
      </header>
      <div className="goal-document-body contract-fields">
        <Button disabled={flow.pending} onClick={flow.refreshDocuments}>
          Load documents
        </Button>
        {flow.documents === undefined ? (
          <p className="muted">Load the scoped artifact list.</p>
        ) : !flow.documents.length ? (
          <p>No documents recorded.</p>
        ) : (
          flow.documents.map((a) => (
            <Button
              key={a.artifactId}
              variant="ghost"
              disabled={flow.pending || a.byteLength > 64 * 1024}
              onClick={() => flow.openDocument(a)}
            >
              {a.kind}: {a.artifactId} (r{a.revision})
            </Button>
          ))
        )}
        {flow.documents?.length === 50 && (
          <p className="muted">Showing the first 50 documents.</p>
        )}
        {flow.document && (
          <>
            <p>
              {flow.document.artifactId} · r{flow.document.revision}
            </p>
            <p className="muted">
              <code>{flow.document.digest}</code>
            </p>
            <pre>{flow.document.text}</pre>
          </>
        )}
        <Notice flow={flow} />
      </div>
    </aside>
  );
}
