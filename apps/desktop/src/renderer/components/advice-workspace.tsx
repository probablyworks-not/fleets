import { useEffect, useState } from "react";
import type { ContractConnection } from "./contract-workspace";
import type { Json } from "../../host/core-workspace.mts";
import type { SessionView } from "../../host/projects-fixture.mts";
import {
  useCore,
  record,
  rows,
  text,
  strings,
  CoreError,
  RecordDetails,
} from "./core-workspace";
import { Button } from "./primitives";
import { InputField, SelectField, CheckField } from "./forms";
import { Disclosure } from "./navigation";
export function AdviceWorkspace({
  connection,
  intent,
  onOpenSession,
}: {
  connection: ContractConnection;
  intent: string;
  onOpenSession?: (session: SessionView) => void;
}) {
  const api = useCore(connection);
  const pointer = `pods:advice:${connection.projectId}`;
  const savedKey = () => {
    try {
      return localStorage.getItem(pointer);
    } catch {
      return null;
    }
  };
  const [deliveries, setDeliveries] =
    useState<import("../../host/core-workspace.mts").Json>();
  const [submitted, setSubmitted] = useState(() => Boolean(savedKey()));
  const [cap, setCap] = useState<Record<string, Json>>(),
    [instance, setInstance] = useState(""),
    [model, setModel] = useState(""),
    [effort, setEffort] = useState("medium"),
    [path, setPath] = useState(""),
    [access, setAccess] = useState("read"),
    [prepared, setPrepared] = useState<Record<string, Json>>(),
    [input, setInput] = useState<Record<string, Json>>(),
    [consent, setConsent] = useState(false),
    [status, setStatus] = useState<Record<string, Json>>(),
    [proposal, setProposal] = useState<Record<string, Json>>(),
    [notice, setNotice] = useState(""),
    [adviceKey, setAdviceKey] = useState(
      () => savedKey() ?? crypto.randomUUID(),
    ),
    [proposalKey, setProposalKey] = useState(() => crypto.randomUUID());
  async function refreshCapabilities() {
    const r = await api.call("agent.capabilities", {}, true);
    if (r !== undefined) setCap(record(r));
  }
  useEffect(() => {
    void refreshCapabilities();
  }, []);
  const providers = rows(cap?.providers),
    provider = providers.find((p) => p.instanceId === instance),
    launch = record(prepared?.launch);
  function invalidate() {
    if (submitted) return;
    setPrepared(undefined);
    setConsent(false);
    setInput(undefined);
    setProposal(undefined);
    setStatus(undefined);
    setAdviceKey(crypto.randomUUID());
    setProposalKey(crypto.randomUUID());
  }
  useEffect(() => {
    invalidate();
  }, [intent, instance, model, effort, path, access]);
  async function prepare() {
    const context = await api.call("conductor.context", {}, true);
    if (context === undefined) return;
    const snapshot = record(record(context).context);
    const input = {
      adviceKey,
      intent,
      contextId: snapshot.contextId,
      instanceId: instance,
      model,
      effort,
      includeKnowledge: true,
      ...(path.trim()
        ? { authorizedScope: [{ path: path.trim(), access }] }
        : {}),
    };
    const r = await api.call("conductor.advise.prepare", input, true);
    if (r !== undefined) {
      setInput(input);
      setPrepared(record(r));
      setConsent(false);
    }
  }
  async function readStatus() {
    const r = await api.call("conductor.advise.status", { adviceKey }, true);
    if (r !== undefined) setStatus(record(r));
  }
  async function confirm(decision: "confirm" | "cancel") {
    if (!proposal) return;
    const result = await connection.run((a) =>
      a.decideProposal(
        connection.projectId,
        text(proposal.proposalId),
        text(proposal.digest),
        decision,
        proposalKey,
      ),
    );
    if (result.ok) {
      setNotice(
        decision === "confirm"
          ? "Proposal confirmed. No workers started."
          : "Proposal cancelled.",
      );
      if (result.result.session) onOpenSession?.(result.result.session);
    } else setNotice(result.error.message);
  }
  return (
    <section className="core-workspace" aria-label="Live Conductor advice">
      <h3>Conductor planning</h3>
      <p>
        Advice uses a separate, consented provider turn. It does not approve a
        plan, create a Session or start a worker by itself.
      </p>
      <Button
        disabled={api.pending}
        onClick={() =>
          void connection
            .run((a) => a.startNativeHost())
            .then(async (r) => {
              setNotice(r.ok ? r.result : r.error.message);
              if (r.ok) await refreshCapabilities();
            })
            .catch(() =>
              setNotice(
                "Host response unavailable. Read capabilities before requesting startup again.",
              ),
            )
        }
      >
        Start local host — no agents
      </Button>
      <Button disabled={api.pending} onClick={() => void refreshCapabilities()}>
        Refresh planning capabilities
      </Button>
      <CoreError error={api.error} />
      {notice && <p role="status">{notice}</p>}
      <div className="core-form">
        <SelectField
          label="Advisor provider"
          value={instance}
          onChange={(v) => {
            setInstance(v);
            setModel("");
          }}
          options={providers.map((p) => ({
            value: text(p.instanceId),
            label: `${text(p.provider)} · ${text(p.instanceId)}`,
            disabled: p.launchable !== true,
          }))}
        />
        <SelectField
          label="Advisor model"
          value={model}
          onChange={setModel}
          options={strings(provider?.models).map((v) => ({
            value: v,
            label: v,
          }))}
        />
        <SelectField
          label="Advisor effort"
          value={effort}
          onChange={setEffort}
          options={strings(cap?.efforts).map((v) => ({ value: v, label: v }))}
        />
        <InputField
          label="Authorized project path"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="src/feature.ts"
        />
        <SelectField
          label="Proposed access"
          value={access}
          onChange={setAccess}
          options={[
            { value: "read", label: "Read" },
            { value: "write", label: "Write" },
          ]}
        />
      </div>
      <p>
        {text(
          provider?.reason,
          "Select an available provider and model reported by the host.",
        )}
      </p>
      <Button
        disabled={
          api.pending ||
          submitted ||
          !intent.trim() ||
          !model ||
          provider?.launchable !== true
        }
        onClick={() => void prepare()}
      >
        Prepare advice and context
      </Button>
      {prepared && (
        <section className="execution-permission">
          <h4>Review exact advisor launch</h4>
          <RecordDetails value={launch} />
          <h4>Authorized knowledge appended to the prompt</h4>
          <pre>
            {text(record(prepared.knowledge).section, "No knowledge section")}
          </pre>
          <Disclosure label="Selected and omitted knowledge">
            <RecordDetails value={record(prepared.knowledge).items} />
            <RecordDetails value={record(prepared.knowledge).omissions} />
          </Disclosure>
          <p>Digest {text(prepared.digest)}</p>
          <CheckField
            label="I authorize this exact bounded advisor turn"
            checked={consent}
            onChange={setConsent}
          />
          <Button
            disabled={api.pending || !consent || !input || submitted}
            onClick={() => {
              setSubmitted(true);
              try {
                localStorage.setItem(pointer, adviceKey);
              } catch {
                /* recovery pointer only */
              }
              void api
                .call(
                  "conductor.advise.start",
                  { ...input, approvedDigest: prepared.digest },
                  true,
                )
                .then((r) => {
                  if (r !== undefined) {
                    setConsent(false);
                    setPrepared(undefined);
                    setNotice(
                      "Advice start acknowledged. Read status; do not launch again after an uncertain response.",
                    );
                  }
                });
            }}
          >
            Start advisor
          </Button>
        </section>
      )}
      <div className="core-actions">
        <Button disabled={api.pending} onClick={() => void readStatus()}>
          Read advisor status
        </Button>
        <Button
          disabled={api.pending}
          onClick={() =>
            void api
              .call(
                "conductor.advise.stop",
                { adviceKey, reason: "Explicit desktop stop" },
                true,
              )
              .then(readStatus)
          }
        >
          Stop advisor
        </Button>
      </div>
      <Button
        disabled={
          api.pending ||
          (submitted &&
            !["ready", "refused"].includes(text(status?.state)) &&
            api.errorCode !== "not_found")
        }
        onClick={() => {
          try {
            localStorage.removeItem(pointer);
          } catch {
            /* recovery pointer only */
          }
          setSubmitted(false);
          setStatus(undefined);
          setPrepared(undefined);
          setInput(undefined);
          setConsent(false);
          setAdviceKey(crypto.randomUUID());
          setProposalKey(crypto.randomUUID());
        }}
      >
        New planning turn
      </Button>
      <p>
        Advice key {adviceKey} · {text(status?.state, "Not started")}
      </p>
      <RecordDetails value={status?.reason} />
      <Button
        disabled={api.pending}
        onClick={() =>
          void api
            .call("context.delivery.list", { adviceKey, limit: 50 }, true)
            .then(setDeliveries)
        }
      >
        Inspect advisor context delivery
      </Button>
      <RecordDetails value={deliveries} />
      <p>
        Delivery and agent acknowledgement are separate from independently
        verified outcomes.
      </p>
      {status?.state === "ready" && (
        <>
          <h4>Validated suggestion</h4>
          <RecordDetails value={status.suggestion} />
          <RecordDetails value={status.staffing} />
          <Button
            disabled={api.pending}
            onClick={() => {
              const propose = record(status.propose);
              const { projectId: _, ...fields } = propose;
              void api
                .call(
                  "conductor.propose",
                  { ...fields, idempotencyKey: proposalKey },
                  true,
                )
                .then((r) => {
                  if (r !== undefined) setProposal(record(record(r).proposal));
                });
            }}
          >
            Create routing proposal from advice
          </Button>
        </>
      )}
      {proposal && (
        <section>
          <h4>Confirm routing proposal</h4>
          <RecordDetails value={proposal} />
          <Button
            disabled={
              api.pending ||
              proposal.confirmable !== true ||
              proposal.state !== "open"
            }
            onClick={() => void confirm("confirm")}
          >
            Confirm proposal
          </Button>
          <Button disabled={api.pending} onClick={() => void confirm("cancel")}>
            Cancel proposal
          </Button>
        </section>
      )}
    </section>
  );
}
