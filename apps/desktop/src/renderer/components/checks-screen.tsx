// F3.4 and F4.8: what was checked, what it showed and whether it still holds.
// Every row comes from a stored receipt or says that there is none.
import { useEffect, useRef, useState } from "react";
import { Button, Icon } from "./primitives";
import { Modal } from "./overlays";
import { ReviewWorkspace, record, text } from "./core-workspace";
import { EvidenceWorkspace } from "./execution-workspace";
import type {
  ContractConnection,
  useContractWorkspace,
} from "./contract-workspace";
import type { SessionTeam } from "./use-session-team";
import type { CoreOperation, Json } from "../../host/core-workspace.mts";
import {
  checkRows,
  readPlanTasks,
  releaseGate,
  taskTitle,
  type CheckResult,
  type CheckRow,
  type Row,
  type TaskProof,
} from "../session-records";
import type { PodsIconName } from "../../theme/icons";

const marks: Record<CheckResult, PodsIconName> = {
  Passed: "check",
  Failed: "x",
  "Not run": "circle",
  Preexisting: "minus",
  "Setup error": "circleAlert",
  Unknown: "help",
  Stale: "clock",
};
const tiles: CheckResult[] = [
  "Passed",
  "Failed",
  "Not run",
  "Preexisting",
  "Setup error",
  "Unknown",
  "Stale",
];

function useProofs(team: SessionTeam, connection: ContractConnection) {
  const [proofs, setProofs] = useState<TaskProof[]>();
  const [error, setError] = useState<string>();
  const loading = useRef(0);
  const revision = record(record(team.heads).plan).revision;

  async function load() {
    const turn = ++loading.current;
    setError(undefined);
    const scope = {
      projectId: connection.projectId,
      sessionId: connection.sessionId,
    };
    const core = (operation: CoreOperation, input: Record<string, Json>) =>
      connection.run((api) => api.core({ ...scope, operation, input }));
    try {
      const tasks = readPlanTasks(team.heads);
      const heads = record(team.heads).tasks;
      const found: TaskProof[] = [];
      for (const task of tasks) {
        const head = record(
          (Array.isArray(heads) ? heads : []).find(
            (h) => record(h).taskId === task.id,
          ),
        );
        const acceptance = record(head.acceptance);
        const proof: TaskProof = {
          taskId: task.id,
          title: taskTitle(tasks, task),
          decision: text(acceptance.decision, "") || null,
          receipts: [],
        };
        found.push(proof);
        if (
          typeof revision !== "number" ||
          typeof acceptance.revision !== "number"
        )
          continue;
        const contract = await connection.run((api) =>
          api.readContract(
            scope.projectId,
            scope.sessionId,
            revision,
            task.id,
            acceptance.revision as number,
          ),
        );
        if (!contract.ok) throw Error(contract.error.message);
        proof.contract = contract.result;
        const input = { planRevision: revision, taskId: task.id };
        const history = await core("verification.history", input);
        if (!history.ok) throw Error(history.error.message);
        proof.receipts = (
          Array.isArray(history.result) ? history.result : []
        ).map(record) as Row[];
        const latest = [...proof.receipts]
          .sort((a, b) =>
            text(a.endedAt, "").localeCompare(text(b.endedAt, "")),
          )
          .at(-1);
        if (!latest) continue;
        // Asks whether the checked files and contract are still the current ones.
        const gate = await core("verification.gate", {
          ...input,
          candidate: record(latest.binding).candidate ?? null,
        });
        if (gate.ok)
          proof.gate = {
            candidate: text(latest.candidateDigest, "") || undefined,
            ready: record(gate.result).ready === true,
            blockers: Array.isArray(record(gate.result).blockers)
              ? (record(gate.result).blockers as string[])
              : [],
          };
        else proof.gateError = gate.error;
      }
      if (turn === loading.current) setProofs(found);
    } catch (cause) {
      if (turn === loading.current)
        setError(
          cause instanceof Error ? cause.message : "Could not read the checks.",
        );
    }
  }

  // Heads carry every contract decision; the grant state moves as runs finish.
  // The team's own state can stay "running" while one task after another is
  // judged, so each task's state and runs are part of the key.
  const identity = JSON.stringify([
    team.heads ?? null,
    team.team?.state,
    team.team?.tasks ?? null,
  ]);
  useEffect(() => {
    if (team.teamLoaded) void load();
  }, [identity, team.teamLoaded]);
  return { proofs, error, reload: load };
}

export function ChecksScreen({
  team,
  connection,
  flow,
  onOpenCheck,
}: {
  team: SessionTeam;
  connection: ContractConnection;
  flow: ReturnType<typeof useContractWorkspace>;
  onOpenCheck: (row: CheckRow) => void;
}) {
  const { proofs, error, reload } = useProofs(team, connection);
  const [tools, setTools] = useState(false);
  const rows = checkRows(proofs ?? []);
  const gate = releaseGate(proofs ?? [], rows);
  return (
    <div className="checks-screen">
      <h2 className="sr-only">Required checks</h2>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {!proofs ? (
        !error && (
          <p role="status" className="muted">
            Reading the check results…
          </p>
        )
      ) : !rows.length ? (
        <p className="muted">
          Checks appear when a plan has acceptance contracts. No results are
          reported.
        </p>
      ) : (
        <>
          <ul className="check-tiles">
            {tiles.map((result) => {
              const count = rows.filter((r) => r.result === result).length;
              if (result === "Stale" && !count) return null;
              return (
                <li key={result} data-result={result}>
                  <span>
                    <Icon name={marks[result]} size={13} /> <b>{count}</b>
                  </span>
                  {result}
                </li>
              );
            })}
          </ul>
          <div className="check-table">
            <table>
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Acceptance criterion</th>
                  <th>Result</th>
                  <th>Build</th>
                  <th>Verifier</th>
                  <th>Attempt</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row">
                      <button
                        type="button"
                        className="check-id mono"
                        onClick={() => onOpenCheck(r)}
                      >
                        {r.criterionId ?? r.taskId}
                      </button>
                    </th>
                    <td>
                      {r.criterion}
                      <span className="mono">
                        {[r.task, ...r.tests].join(" · ")}
                        {r.required ? "" : " · optional"}
                      </span>
                    </td>
                    <td>
                      <span className="check-result" data-result={r.result}>
                        <Icon name={marks[r.result]} size={12} /> {r.result}
                      </span>
                      {r.reason && <span>{r.reason}</span>}
                    </td>
                    <td className="mono">{r.build ?? "–"}</td>
                    <td>{r.verifier ?? "–"}</td>
                    <td className="mono">{r.attempt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section className="gate-card" data-met={gate.met}>
            <h3>
              <Icon name={gate.met ? "check" : "ban"} /> Release gate ·{" "}
              {gate.met ? "checks met" : "blocked"}
            </h3>
            <span className="muted">Separate from specification approval</span>
            <p>
              {gate.met
                ? "Every required check is a current pass on the worker's own files. Nothing is merged."
                : gate.unmet.length
                  ? `${gate.unmet.length} required ${gate.unmet.length === 1 ? "check is" : "checks are"} unmet: ${gate.unmet.map((r) => `${r.criterionId ?? r.taskId} (${r.task}) ${r.result.toLowerCase()}`).join(", ")}.`
                  : "A contract is not approved or the backend does not report it ready."}{" "}
              Release approval is not available in the app.
            </p>
          </section>
        </>
      )}
      <div className="checks-footer">
        <Button variant="ghost" onClick={() => setTools(true)}>
          Run a check yourself
        </Button>
      </div>
      <Modal
        hideTrigger
        trigger="Run a check yourself"
        title="Run a check yourself"
        description="Capture produced work, run a frozen check or request a repair."
        open={tools}
        onOpenChange={(open) => {
          setTools(open);
          if (!open) {
            void team.refresh();
            void reload();
          }
        }}
        dismissLabel="Close"
      >
        <ReviewWorkspace connection={connection} />
        <EvidenceWorkspace
          key={`${connection.sessionId}:${flow.plan?.revision}:${flow.taskId}`}
          connection={connection}
          plan={flow.plan}
          taskId={flow.taskId}
        />
      </Modal>
    </div>
  );
}

/** F4.8: one receipt as recorded, with what the record does not hold said so. */
export function ReceiptPane({
  row,
  flow,
}: {
  row: CheckRow;
  flow: ReturnType<typeof useContractWorkspace>;
}) {
  const receipt = record(row.receipt);
  const binding = record(receipt.binding);
  const contract = record(binding.contract);
  const candidate = record(binding.candidate);
  const check = record(binding.check);
  const definition = record(check.definition);
  const list = (value: unknown) =>
    Array.isArray(value) && value.length ? value.join(", ") : "None";
  return (
    <section className="receipt-pane" aria-label="Evidence receipt">
      <h3>
        <span className="check-result" data-result={row.result}>
          {row.result}
        </span>{" "}
        <span className="mono">{row.criterionId}</span> · {row.task}
      </h3>
      <dl>
        {(
          [
            ["Result", text(receipt.status)],
            ["Expected", list(receipt.expected)],
            ["Actual", text(receipt.actual)],
            [
              "Contract",
              `r${text(contract.revision)} · ${text(contract.digest, "").slice(0, 8)}`,
            ],
            [
              "Candidate",
              `${text(candidate.artifactId)} r${text(candidate.revision)} · ${text(receipt.candidateDigest, "").slice(0, 8)}`,
            ],
            [
              "Check",
              `${text(check.id)} v${text(check.version)} · ${text(definition.artifactId)}`,
            ],
            ["Exit code", text(receipt.exitCode, "none")],
            ["Verifier", text(receipt.verifier)],
            ["Attempt", String(row.attempt)],
            ["Ran", `${text(receipt.startedAt)} to ${text(receipt.endedAt)}`],
            ["Capture", "None. Protected checks record test results only."],
          ] as const
        ).map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd className="mono">{value}</dd>
          </div>
        ))}
      </dl>
      {typeof definition.artifactId === "string" && (
        <Button
          disabled={flow.pending}
          onClick={() =>
            flow.openDocument({
              artifactId: definition.artifactId as string,
              revision: definition.revision as number,
              digest: definition.digest as string,
            })
          }
        >
          Read check definition
        </Button>
      )}
      {flow.document?.digest === definition.digest && (
        <pre>{flow.document?.text}</pre>
      )}
    </section>
  );
}
