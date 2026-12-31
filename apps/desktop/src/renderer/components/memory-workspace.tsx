import { useEffect, useRef, useState } from "react";
import type { Json } from "../../host/core-workspace.mts";
import type { ContractConnection } from "./contract-workspace";
import {
  useCore,
  record,
  rows,
  text,
  CoreError,
  RecordDetails,
  DeliveryWorkspace,
} from "./core-workspace";
import { Button } from "./primitives";
import { InputField, SelectField, TextareaField, CheckField } from "./forms";
import { TabSet, Disclosure } from "./navigation";
import { EmptyState } from "./surfaces";
import { Modal } from "./overlays";
import {
  FilesSection,
  InstructionsSection,
  LearningsSection,
  useFiles,
  useNotes,
  type MemorySession,
} from "./memory-sections";
import { sortNotes, type Level } from "../memory-records";
import type { ArtifactView } from "../../host/contract-fixture.mts";
const key = () => crypto.randomUUID();
export function MemoryWorkspace({
  connection,
  sessions,
  onOpenFile,
}: {
  connection: ContractConnection;
  /** Sessions whose stored files belong to this page. */
  sessions?: readonly MemorySession[];
  onOpenFile?: (file: ArtifactView) => void;
}) {
  const home: Level = connection.sessionId ? "sesh" : "project";
  const [section, setSection] = useState("files");
  const [ruleLevel, setRuleLevel] = useState<Level>(home);
  const [author, setAuthor] = useState("all");
  const [records, setRecords] = useState(false);
  const files = useFiles(
    connection,
    sessions ??
      (connection.sessionId
        ? [{ id: connection.sessionId, title: "This Session" }]
        : []),
  );
  const notes = useNotes(connection, home);
  const rules = useNotes(connection, ruleLevel);
  const own = notes.notes && sortNotes(notes.notes, home);
  const authors = own
    ? [...new Set([...own.waiting, ...own.used].map((n) => n.author))].sort()
    : [];
  return (
    <div className="memory">
      <TabSet
        label="Memory sections"
        defaultValue="files"
        value={section}
        onValueChange={(next) => {
          setSection(next);
          // Agents and other screens add records, so a section reads again.
          if (next === "files") void files.reload();
          if (next === "learnings") void notes.reload();
          if (next === "instructions") void rules.reload();
        }}
        renderList={(list) => (
          <div className="memory-bar">
            {list}
            <span className="memory-bar-space" />
            {section === "learnings" && authors.length > 1 && (
              <SelectField
                label="Agent"
                value={author}
                onChange={setAuthor}
                options={[
                  { value: "all", label: "All agents" },
                  ...authors.map((a) => ({ value: a, label: a })),
                ]}
              />
            )}
            <Button variant="ghost" onClick={() => setRecords(true)}>
              Knowledge records
            </Button>
          </div>
        )}
        items={[
          {
            id: "files",
            label: "Files",
            count: files.files?.length,
            content: (
              <FilesSection
                connection={connection}
                data={files}
                showSession={!connection.sessionId}
                onOpenFile={onOpenFile}
              />
            ),
          },
          {
            id: "learnings",
            label: "Learnings",
            count: own && own.waiting.length + own.used.length,
            content: (
              <LearningsSection data={notes} level={home} author={author} />
            ),
          },
          {
            id: "instructions",
            label: "Instructions",
            count: own?.rules.length,
            content: (
              <InstructionsSection
                data={rules}
                level={ruleLevel}
                onLevel={setRuleLevel}
                home={home}
                scope={`${connection.projectId}:${connection.sessionId}`}
              />
            ),
          },
          {
            id: "map",
            label: "Map",
            content: <AtlasWorkspace connection={connection} />,
          },
          {
            id: "delivery",
            label: "Context delivery",
            content: <DeliveryWorkspace connection={connection} />,
          },
        ]}
      />
      <Modal
        hideTrigger
        trigger="Knowledge records"
        title="Knowledge records"
        description="Every stored record with its source, history and lifecycle."
        open={records}
        onOpenChange={setRecords}
        dismissLabel="Close"
      >
        <KnowledgeWorkspace connection={connection} />
      </Modal>
    </div>
  );
}
export function KnowledgeWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const api = useCore(connection);
  const [scopeKind, setScopeKind] = useState("project"),
    [agent, setAgent] = useState(""),
    [entries, setEntries] = useState<Record<string, Json>[]>(),
    [selected, setSelected] = useState<Record<string, Json>>(),
    [rendered, setRendered] = useState<string>(),
    [history, setHistory] = useState<Json>(),
    [effective, setEffective] = useState(false),
    [after, setAfter] = useState(""),
    [title, setTitle] = useState(""),
    [summary, setSummary] = useState(""),
    [body, setBody] = useState(""),
    [subject, setSubject] = useState(""),
    [source, setSource] = useState(""),
    [kind, setKind] = useState("learning"),
    [reason, setReason] = useState(""),
    [confirmForget, setConfirmForget] = useState(false),
    [revise, setRevise] = useState(false);
  const scope: Record<string, Json> =
    scopeKind === "global"
      ? { kind: "global" }
      : scopeKind === "project"
        ? { kind: "project", projectId: connection.projectId }
        : scopeKind === "sesh"
          ? {
              kind: "sesh",
              projectId: connection.projectId,
              seshId: connection.sessionId,
            }
          : { kind: "agent", projectId: connection.projectId, role: agent };
  const scopeIdentity = JSON.stringify(scope);
  const currentScope = useRef("");
  currentScope.current = scopeIdentity + ":" + effective;
  const [inspectionScope, setInspectionScope] =
    useState<Record<string, Json>>();
  const chosen = useRef<string | undefined>(undefined);
  function clear() {
    setSelected(undefined);
    setRendered(undefined);
    setHistory(undefined);
    setConfirmForget(false);
    setRevise(false);
    chosen.current = undefined;
  }
  async function refresh(cursor = "") {
    clear();
    setEntries(undefined);
    const result = await api.call(
      effective ? "memory.effective" : "memory.list",
      { scope, limit: 50, ...(cursor ? { afterId: cursor } : {}) },
      true,
    );
    if (result !== undefined) {
      const identity = scopeIdentity + ":" + effective;
      if (currentScope.current !== identity) return;
      const catalogue: Record<string, Json>[] = [];
      for (const item of rows(result)) {
        if (currentScope.current !== identity) return;
        let detail: Record<string, Json>;
        if (item.entry) detail = item;
        else {
          const read = await api.call(
            "memory.get",
            { scope: item.scope ?? scope, memoryId: item.memoryId },
            true,
          );
          if (currentScope.current !== identity) return;
          if (read === undefined) {
            catalogue.push(item);
            continue;
          }
          detail = record(read);
        }
        const entry = record(detail.entry),
          revision = record(detail.revision),
          state = record(detail.state);
        catalogue.push({
          ...entry,
          title: revision.title ?? entry.memoryId,
          summary: ["approved", "candidate"].includes(text(state.status))
            ? (revision.summary ?? null)
            : null,
          status: state.status ?? null,
          revision: revision.revision ?? null,
        });
      }
      setEntries(catalogue);
    }
  }
  useEffect(() => {
    setAfter("");
    void refresh();
  }, [scopeIdentity, effective]);
  useEffect(() => {
    const focus = () => {
      clear();
      void refresh();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("pods:memory-changed", focus);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("pods:memory-changed", focus);
    };
  }, [scopeIdentity, effective]);
  async function inspect(
    id: string,
    actualScope: Record<string, Json> = scope,
  ) {
    setInspectionScope(actualScope);
    clear();
    chosen.current = id;
    const result = await api.call(
      "memory.get",
      { scope: actualScope, memoryId: id },
      true,
    );
    if (result === undefined || chosen.current !== id) return;
    const loaded = record(result);
    setSelected(loaded);
    if (
      !["candidate", "approved"].includes(text(record(loaded.state).status))
    ) {
      setRendered("Body hidden for an inactive memory record.");
      return;
    }
    const content = await api.call(
      "memory.render",
      { scope: actualScope, memoryId: id },
      true,
    );
    if (chosen.current === id && content !== undefined)
      setRendered(text(record(content).markdown, "Body unavailable"));
  }
  const entry = record(selected?.entry),
    revision = record(selected?.revision),
    state = record(selected?.state);
  async function mutate(
    operation: "memory.decide" | "memory.revoke" | "memory.forget",
    decision?: string,
  ) {
    const id = text(entry.memoryId);
    clear();
    const input: Record<string, Json> = {
      scope: inspectionScope ?? scope,
      memoryId: id,
      reason: reason || "User reviewed in Memory workspace",
      ...(operation === "memory.decide"
        ? {
            revision: revision.revision,
            digest: revision.digest,
            decision: decision ?? "rejected",
          }
        : operation === "memory.revoke"
          ? { expectedRevision: revision.revision }
          : {}),
    };
    const result = await api.call(operation, input, true);
    if (result !== undefined) {
      window.dispatchEvent(new Event("pods:memory-changed"));
      await refresh();
    }
  }
  async function propose() {
    const proposal = {
      content: { title, summary, body, details: {} },
      subject: subject || title,
      author: "local user",
      confidence: "reported",
      sources: source.trim() ? [{ kind: "document", reference: source }] : [],
    };
    const result = await api.call(
      revise ? "memory.revise" : "memory.propose",
      {
        scope: revise ? (inspectionScope ?? scope) : scope,
        ...(revise
          ? { memoryId: entry.memoryId, expectedRevision: revision.revision }
          : { kind }),
        proposal,
      },
      true,
    );
    if (result !== undefined) {
      setBody("");
      setTitle("");
      setSummary("");
      setSource("");
      setSubject("");
      await refresh();
    }
  }
  return (
    <section className="core-workspace" aria-label="Layered knowledge">
      <h3>Shared knowledge</h3>
      <p>
        Instructions, decisions, failures and learnings use the same source
        records for people and agents. Approval does not establish correctness.
      </p>
      <div className="core-form">
        <SelectField
          label="Memory scope"
          value={scopeKind}
          onChange={(v) => {
            clear();
            setScopeKind(v);
          }}
          options={[
            { value: "global", label: "Global" },
            { value: "project", label: "Project" },
            ...(connection.sessionId
              ? [{ value: "sesh", label: "This Session" }]
              : []),
            { value: "agent", label: "Agent or role" },
          ]}
        />
        {scopeKind === "agent" && (
          <InputField
            label="Agent ID or role ID"
            value={agent}
            maxLength={64}
            onChange={(e) => {
              clear();
              setAgent(e.target.value);
            }}
          />
        )}
        <CheckField
          label="Show effective inherited knowledge"
          checked={effective}
          onChange={setEffective}
        />
      </div>
      <p>
        Project: {connection.projectId} · Session: {connection.sessionId}.
        Global changes affect all projects.
      </p>
      <Button disabled={api.pending} onClick={() => void refresh()}>
        Refresh knowledge
      </Button>
      <CoreError error={api.error} />
      {entries === undefined ? (
        <p role="status">Knowledge not loaded.</p>
      ) : entries.length === 0 ? (
        <EmptyState
          title="No knowledge in this view"
          description="Propose a source-backed record. Candidates are not sent to agents until approved."
        />
      ) : (
        <ul className="core-records">
          {entries.map((e) => (
            <li key={text(e.memoryId)}>
              <Button
                disabled={api.pending}
                onClick={() =>
                  void inspect(
                    text(e.memoryId),
                    e.scope ? record(e.scope) : scope,
                  )
                }
              >
                {text(e.title, text(e.memoryId))}
              </Button>
              <p>
                {text(e.kind)} ·{" "}
                {text(e.scope ? record(e.scope).kind : scopeKind)} ·{" "}
                {text(
                  e.status,
                  text(e.currentRevision, "Open for current status"),
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {entries?.length === 50 && (
        <Button
          disabled={api.pending}
          onClick={() => {
            const cursor = text(entries.at(-1)?.memoryId, "");
            setAfter(cursor);
            void refresh(cursor);
          }}
        >
          Next 50 records
        </Button>
      )}
      {after && (
        <Button
          disabled={api.pending}
          onClick={() => {
            setAfter("");
            void refresh();
          }}
        >
          First page
        </Button>
      )}
      {selected && (
        <section className="execution-permission">
          <h4>{text(revision.title, "Memory record")}</h4>
          <p>
            Lifecycle: {text(state.status)} · revision {text(revision.revision)}{" "}
            · confidence {text(revision.confidence)}
          </p>
          <p>Digest {text(revision.digest)}</p>
          <RecordDetails value={entry.scope} />
          <pre>{rendered ?? "Body unavailable or loading."}</pre>
          <Disclosure label="Sources and decision">
            <RecordDetails value={selected.sources} />
            <RecordDetails value={selected.decision} />
          </Disclosure>
          <InputField
            label="Decision or lifecycle reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="core-actions">
            <Button
              disabled={api.pending || state.status !== "candidate"}
              onClick={() => void mutate("memory.decide", "approved")}
            >
              Approve exact revision
            </Button>
            <Button
              disabled={api.pending || state.status !== "candidate"}
              onClick={() => void mutate("memory.decide", "rejected")}
            >
              Reject candidate
            </Button>
            <Button
              disabled={
                api.pending || state.status !== "approved" || !reason.trim()
              }
              onClick={() => void mutate("memory.revoke")}
            >
              Revoke approval
            </Button>
            <Button
              disabled={api.pending}
              onClick={() => {
                setRevise(true);
                setTitle(text(revision.title, ""));
                setSummary(text(revision.summary, ""));
                setSubject(text(revision.subject, ""));
                setBody("");
              }}
            >
              Correct with a new candidate
            </Button>
            <Button
              disabled={api.pending}
              onClick={() =>
                void api
                  .call(
                    "memory.history",
                    { scope, memoryId: entry.memoryId },
                    true,
                  )
                  .then(setHistory)
              }
            >
              Read lifecycle history
            </Button>
          </div>
          <RecordDetails value={history} />
          <CheckField
            label="Forget this record and remove its body from future retrieval"
            checked={confirmForget}
            onChange={setConfirmForget}
          />
          <Button
            disabled={api.pending || !confirmForget || !reason.trim()}
            onClick={() => void mutate("memory.forget")}
          >
            Forget knowledge
          </Button>
        </section>
      )}
      <Disclosure
        label={revise ? "Correct selected memory" : "Propose knowledge"}
      >
        <div className="core-form">
          <InputField
            label="Title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <SelectField
            label="Kind"
            value={kind}
            onChange={setKind}
            options={[
              "rule",
              "user_decision",
              "learning",
              "observed_fact",
              "agent_observation",
              "inference",
              "historical_record",
              "skill",
            ].map((v) => ({ value: v, label: v }))}
          />
          <InputField
            label="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <InputField
            label="Source document reference"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </div>
        <TextareaField
          label="Summary"
          value={summary}
          maxLength={1000}
          onChange={(e) => setSummary(e.target.value)}
        />
        <TextareaField
          label="Knowledge body"
          value={body}
          maxLength={40000}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button
          disabled={
            api.pending ||
            !title.trim() ||
            !summary.trim() ||
            !body.trim() ||
            (scopeKind === "agent" && !agent.trim())
          }
          onClick={() => void propose()}
        >
          {revise ? "Save corrected candidate" : "Propose candidate"}
        </Button>
        <p>
          Candidates need separate approval. A corrected route is not delivered
          until approved again.
        </p>
      </Disclosure>
    </section>
  );
}
export function AtlasWorkspace({
  connection,
}: {
  connection: ContractConnection;
}) {
  const [snapshot, setSnapshot] = useState<Record<string, Json>>(),
    [coverage, setCoverage] = useState<Json>(),
    [lens, setLens] = useState("places"),
    [entryStatus, setEntryStatus] = useState("approved"),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<Record<string, Json>[]>(),
    [truncated, setTruncated] = useState(false),
    [neighbourhood, setNeighbourhood] = useState<Record<string, Json>>(),
    [selected, setSelected] = useState<Record<string, Json>>(),
    [graph, setGraph] = useState(false),
    [fresh, setFresh] = useState<Json>(),
    [showProposal, setShowProposal] = useState(false),
    [entryType, setEntryType] = useState("route"),
    [title, setTitle] = useState(""),
    [summary, setSummary] = useState(""),
    [trigger, setTrigger] = useState(""),
    [anchors, setAnchors] = useState(""),
    [steps, setSteps] = useState(""),
    [questions, setQuestions] = useState(""),
    [revisionId, setRevisionId] = useState<string>(),
    [zoom, setZoom] = useState(1);
  const api = useCore(connection, `${lens}:${query}:${entryStatus}`);
  async function refresh() {
    setSelected(undefined);
    setNeighbourhood(undefined);
    setResults(undefined);
    const r = await api.call("atlas.snapshot", {}, true);
    if (r !== undefined) {
      setSnapshot(record(record(r).snapshot));
      setCoverage(record(r).coverage);
    }
    await search();
  }
  async function search() {
    setSelected(undefined);
    setNeighbourhood(undefined);
    const r = await api.call(
      "atlas.search",
      {
        lens,
        ...(query.trim() ? { query: query.trim() } : {}),
        limit: 50,
        ...(!["places", "decisions", "history"].includes(lens)
          ? { status: entryStatus }
          : {}),
      },
      true,
    );
    if (r !== undefined) {
      setResults(rows(record(r).results));
      setTruncated(record(r).truncated === true);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    setResults(undefined);
    void search();
  }, [lens, entryStatus]);
  useEffect(() => {
    const clear = () => {
      setSelected(undefined);
      setNeighbourhood(undefined);
      setResults(undefined);
      void refresh();
    };
    window.addEventListener("focus", clear);
    window.addEventListener("pods:memory-changed", clear);
    return () => {
      window.removeEventListener("focus", clear);
      window.removeEventListener("pods:memory-changed", clear);
    };
  }, [lens, query]);
  async function open(e: Record<string, Json>) {
    setSelected(undefined);
    setNeighbourhood(undefined);
    if (typeof e.path === "string") {
      const n = await api.call(
        "atlas.neighbourhood",
        { path: e.path, depth: 1, limit: 40 },
        true,
      );
      if (n !== undefined) setNeighbourhood(record(n));
    } else if (typeof e.memoryId === "string") {
      const detail = await api.call(
        "atlas.entry",
        { memoryId: e.memoryId },
        true,
      );
      if (detail !== undefined) setSelected(record(detail));
    }
  }
  async function decide(decision: string) {
    if (!selected) return;
    const input = {
      scope: selected.scope ?? {
        kind: "project",
        projectId: connection.projectId,
      },
      memoryId: selected.memoryId,
      revision: selected.revision,
      digest: selected.digest,
      decision,
    };
    setSelected(undefined);
    setResults(undefined);
    const r = await api.call("memory.decide", input, true);
    if (r !== undefined) await search();
  }
  async function propose() {
    const paths = anchors
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    const lines = steps
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    const entry = {
      type: entryType,
      title,
      summary,
      trigger,
      anchors: paths.map((v) => {
        const [path, symbol] = v.split("#");
        return { path, ...(symbol ? { symbol } : {}) };
      }),
      steps: lines.map((line, i) => ({
        id: `step-${i + 1}`,
        text: line,
        ...(paths[i]
          ? {
              anchor: {
                path: paths[i].split("#")[0],
                ...(paths[i].includes("#")
                  ? { symbol: paths[i].split("#")[1] }
                  : {}),
              },
            }
          : {}),
        ...(i + 1 < lines.length
          ? { next: [`step-${i + 2}`] }
          : { terminal: true }),
      })),
      openQuestions: questions
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    };
    const r = await api.call(
      revisionId ? "atlas.revise" : "atlas.propose",
      {
        entry,
        ...(revisionId
          ? { memoryId: revisionId, expectedRevision: selected?.revision ?? 0 }
          : { idempotencyKey: key() }),
      },
      true,
    );
    if (r !== undefined) {
      setShowProposal(false);
      setRevisionId(undefined);
      setTitle("");
      setSummary("");
      setSteps("");
      setAnchors("");
      await search();
    }
  }
  const nodes = rows(neighbourhood?.nodes),
    edges = rows(neighbourhood?.edges),
    freshness = record(selected?.freshness),
    body = record(selected?.entry);
  return (
    <section className="core-workspace" aria-label="Memory V2 map">
      <h3>Codebase memory map</h3>
      <p>
        Source-backed places, reviewed journeys, change routes and traps. The
        map indexes TypeScript imports; calls, data access and files an agent
        read are not observed.
      </p>
      <p>
        Project {connection.projectId} · checkout {text(snapshot?.root)} ·
        source {text(snapshot?.head)} · snapshot {text(snapshot?.snapshotId)} ·{" "}
        {snapshot?.current === true
          ? "Current topology"
          : "Topology unavailable or stale — rebuild before trusting it"}{" "}
        · age {text(snapshot?.ageSeconds)} seconds
      </p>
      <div className="core-actions">
        <Button disabled={api.pending} onClick={() => void refresh()}>
          Refresh snapshot
        </Button>
        <Button
          disabled={api.pending}
          onClick={() =>
            void api.call("atlas.build", {}, true).then(async (r) => {
              if (r !== undefined) await refresh();
            })
          }
        >
          Build source map
        </Button>
        <Button
          disabled={api.pending}
          onClick={() =>
            void api.call("atlas.freshness", {}, true).then(setFresh)
          }
        >
          Check source freshness
        </Button>
        <Button
          onClick={() => {
            setShowProposal(!showProposal);
            setRevisionId(undefined);
          }}
        >
          Propose route or finding
        </Button>
      </div>
      <CoreError error={api.error} />
      <Disclosure label="Coverage and freshness gaps">
        <RecordDetails value={coverage} />
        <RecordDetails value={fresh} />
      </Disclosure>
      <div className="core-form">
        <SelectField
          label="Map lens"
          value={lens}
          onChange={(value) => {
            setLens(value);
            if (value === "findings") setEntryStatus("candidate");
          }}
          options={[
            { value: "places", label: "Places" },
            { value: "journeys", label: "Journeys" },
            { value: "routes", label: "Change routes" },
            { value: "traps", label: "Traps" },
            { value: "findings", label: "Candidate findings" },
            { value: "decisions", label: "Decisions" },
            { value: "history", label: "Exploration history" },
          ]}
        />
        <SelectField
          label="Knowledge lifecycle"
          value={entryStatus}
          onChange={setEntryStatus}
          disabled={["places", "decisions", "history"].includes(lens)}
          options={[
            { value: "approved", label: "Approved knowledge" },
            { value: "candidate", label: "Candidate investigations" },
          ]}
        />
        <InputField
          label="Search this project"
          value={query}
          maxLength={500}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void search();
          }}
        />
      </div>
      <Button disabled={api.pending} onClick={() => void search()}>
        Search map
      </Button>
      {results === undefined ? (
        <p role="status">Map results unavailable or loading.</p>
      ) : results.length === 0 ? (
        <EmptyState
          title="No explored routes in this view"
          description="Build the structure or propose an investigation. No links or journeys are inferred as approved knowledge."
        />
      ) : (
        <ul className="core-records">
          {results.map((e, i) => (
            <li key={text(e.memoryId, text(e.path, String(i)))}>
              <Button
                disabled={api.pending || lens === "history"}
                onClick={() => void open(e)}
              >
                {text(e.title, text(e.path, "Record"))}
                {e.symbol ? "#" + text(e.symbol) : ""}
              </Button>
              <p>
                {text(e.status, "")} · freshness{" "}
                {text(record(e.freshness).status, "Not reported")} ·
                verification not established
              </p>
              {lens !== "history" && e.summary && <p>{text(e.summary)}</p>}
            </li>
          ))}
        </ul>
      )}
      {truncated && <p>Results are bounded. Refine your search to see more.</p>}
      {neighbourhood && (
        <section>
          <h4>{text(neighbourhood.center)}</h4>
          <div className="core-actions">
            <Button onClick={() => setGraph(!graph)}>
              {graph ? "Use accessible list" : "Show relation map"}
            </Button>
            {graph && (
              <>
                <Button onClick={() => setZoom(Math.min(2, zoom + 0.25))}>
                  Zoom in
                </Button>
                <Button onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}>
                  Zoom out
                </Button>
                <Button onClick={() => setZoom(1)}>Fit map</Button>
              </>
            )}
          </div>
          {graph && (
            <svg
              className="core-map"
              viewBox={`0 0 ${800 / zoom} ${Math.max(220, nodes.length * 44) / zoom}`}
              role="img"
              aria-label="Static import relationships; equivalent list follows"
            >
              <title>Observed TypeScript import relationships</title>
              {edges.map((e, i) => {
                const from = nodes.findIndex((n) => n.path === e.from),
                  to = nodes.findIndex((n) => n.path === e.to);
                return from >= 0 && to >= 0 ? (
                  <line
                    key={i}
                    x1={from % 2 ? 600 : 180}
                    x2={to % 2 ? 600 : 180}
                    y1={from * 44 + 20}
                    y2={to * 44 + 20}
                  />
                ) : null;
              })}
              {nodes.map((n, i) => (
                <g key={text(n.path)}>
                  <rect
                    x={i % 2 ? 420 : 0}
                    y={i * 44}
                    width={360}
                    height={34}
                    rx={4}
                  />
                  <text x={i % 2 ? 428 : 8} y={i * 44 + 22}>
                    {text(n.path)}
                  </text>
                </g>
              ))}
            </svg>
          )}
          <ul>
            {nodes.map((n) => (
              <li key={text(n.path)}>
                <Button disabled={api.pending} onClick={() => void open(n)}>
                  {text(n.path)}
                </Button>
                <RecordDetails value={n.symbols} />
              </li>
            ))}
          </ul>
          <h4>Observed relationships</h4>
          <ul>
            {edges.map((e, i) => (
              <li key={i}>
                {text(e.from)} → {text(e.predicate)} → {text(e.to)} ·{" "}
                {text(e.method)}
              </li>
            ))}
          </ul>
          {neighbourhood.truncated === true && (
            <p>
              This neighbourhood is truncated at the backend limit. Explore a
              listed place to continue.
            </p>
          )}
          <RecordDetails value={neighbourhood.landmarks} />
        </section>
      )}
      {selected && (
        <section className="execution-permission">
          <h4>{text(selected.title)}</h4>
          <p>
            Lifecycle {text(selected.status)} · freshness{" "}
            {text(freshness.status)} · verification not established
          </p>
          <p>
            Revision {text(selected.revision)} · digest {text(selected.digest)}
          </p>
          <RecordDetails value={freshness} />
          {["approved", "candidate"].includes(text(selected.status)) ? (
            <>
              <RecordDetails value={body} />
              <pre>
                {typeof selected.body === "string" ? selected.body : ""}
              </pre>
            </>
          ) : (
            <p>
              Body hidden for inactive knowledge. Review lifecycle metadata
              only.
            </p>
          )}
          <Disclosure label="Evidence and provenance">
            <RecordDetails value={selected.sources} />
            <RecordDetails value={selected.decision} />
          </Disclosure>
          <p>
            A step with no source anchor is not observed in code. Possible
            successors require a revision; they are not silently re-pinned.
            Check references are historical references, not current passes.
          </p>
          <div className="core-actions">
            <Button
              disabled={api.pending || selected.status !== "candidate"}
              onClick={() => void decide("approved")}
            >
              Approve this route revision
            </Button>
            <Button
              disabled={api.pending || selected.status !== "candidate"}
              onClick={() => void decide("rejected")}
            >
              Reject candidate
            </Button>
            <Button
              disabled={api.pending}
              onClick={() => {
                setRevisionId(text(selected.memoryId));
                setEntryType(text(selected.type, "route"));
                setTitle(text(selected.title, ""));
                setSummary(text(selected.summary, ""));
                setShowProposal(true);
              }}
            >
              Revise route
            </Button>
            <Button
              disabled
              title="No versioned task-context mutation is published in core-desktop/1 revision 6"
            >
              Add route reference to task context — unavailable
            </Button>
          </div>
        </section>
      )}
      {showProposal && (
        <section>
          <h4>
            {revisionId
              ? "Correct route (new candidate)"
              : "Propose exploration"}
          </h4>
          <SelectField
            label="Entry type"
            value={entryType}
            onChange={setEntryType}
            options={["route", "journey", "trap", "finding"].map((v) => ({
              value: v,
              label: v,
            }))}
          />
          <InputField
            label="Entry title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <TextareaField
            label="Entry summary"
            value={summary}
            maxLength={1000}
            onChange={(e) => setSummary(e.target.value)}
          />
          <InputField
            label="When to use it"
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
          />
          <TextareaField
            label="Source anchors, one path#symbol per line (maximum 12)"
            value={anchors}
            onChange={(e) => setAnchors(e.target.value)}
          />
          <TextareaField
            label="Journey steps, one per line (maximum 20, paired with anchors in order)"
            value={steps}
            onChange={(e) => setSteps(e.target.value)}
          />
          <TextareaField
            label="Open questions, one per line"
            value={questions}
            onChange={(e) => setQuestions(e.target.value)}
          />
          <Button
            disabled={api.pending || !title.trim() || !summary.trim()}
            onClick={() => void propose()}
          >
            Save candidate exploration
          </Button>
        </section>
      )}
    </section>
  );
}
