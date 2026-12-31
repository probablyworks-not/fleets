// F2-7, F2-13, F2-14, F3-5, F3-21, F3-22: the Files, Learnings and
// Instructions sections of Memory, drawn from stored records only.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Json } from "../../host/core-workspace.mts";
import type {
  ArtifactView,
  DocumentView,
} from "../../host/contract-fixture.mts";
import type { ContractConnection } from "./contract-workspace";
import { record, rows } from "./core-workspace";
import { Button, Icon, IconButton } from "./primitives";
import { InputField, SearchInput, SelectField, TextareaField } from "./forms";
import { EmptyState, Skeleton } from "./surfaces";
import { Modal } from "./overlays";
import { AgentMark } from "./session-parts";
import {
  editProposal,
  fileType,
  madeRule,
  noteBody,
  readNote,
  readNotes,
  ruleProposal,
  sortNotes,
  type Level,
  type Note,
} from "../memory-records";
import { useKept } from "../drafts";
import "../session.css";

export type MemorySession = { id: string; title: string };
export type StoredFile = ArtifactView & { sessionId: string; session: string };

const failed = (error: { message: string; code: string }) =>
  Error(`${error.message} (${error.code})`);

/** One scoped command; unlike useCore it never drops a call that arrives early. */
function caller(connection: ContractConnection) {
  return async (operation: string, input: Record<string, Json>) => {
    const result = await connection.run((api) =>
      api.core({
        projectId: connection.projectId,
        ...(connection.sessionId ? { sessionId: connection.sessionId } : {}),
        operation: operation as never,
        input,
      }),
    );
    if (!result.ok) throw failed(result.error);
    return result.result;
  };
}

export function scopeOf(
  connection: ContractConnection,
  level: Level,
): Record<string, Json> {
  if (level === "global") return { kind: "global" };
  if (level === "sesh")
    return {
      kind: "sesh",
      projectId: connection.projectId,
      seshId: connection.sessionId,
    };
  return { kind: "project", projectId: connection.projectId };
}

const pageSize = 100;
const bodyKey = (note: Note) => `${note.memoryId}:${note.revision}`;

async function readBody(call: ReturnType<typeof caller>, note: Note) {
  const rendered = record(
    await call("memory.render", {
      scope: note.scope as Record<string, Json>,
      memoryId: note.memoryId,
    }),
  );
  const body = noteBody(String(rendered.markdown ?? ""), note);
  if (body === undefined)
    throw Error("This record changed while it was read. Try again.");
  return body;
}

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

export function useNotes(connection: ContractConnection, level: Level) {
  const [notes, setNotes] = useState<Note[]>();
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string>();
  // Kept apart from the read error: rereading must not clear why an action
  // failed.
  const [actionError, setActionError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const generation = useRef(0);
  async function load() {
    const mine = ++generation.current;
    const call = caller(connection);
    const scope = scopeOf(connection, level);
    try {
      const effective = readNotes(
        await call("memory.effective", { scope, limit: pageSize }),
      );
      const found = [...effective];
      const known = new Set(found.map((n) => n.memoryId));
      const entries = rows(
        await call("memory.list", { scope, limit: pageSize }),
      );
      for (const entry of entries) {
        if (known.has(String(entry.memoryId))) continue;
        const note = readNote(
          await call("memory.get", {
            scope: record(entry.scope),
            memoryId: entry.memoryId ?? "",
          }),
        );
        if (note) found.push(note);
      }
      if (mine !== generation.current) return;
      setNotes(found);
      setTruncated(effective.length >= pageSize || entries.length >= pageSize);
      setError(undefined);
      // A record waiting for a decision is shown in full before it can be kept.
      for (const note of found) {
        if (note.status !== "candidate") continue;
        const body = await readBody(call, note);
        if (mine !== generation.current) return;
        setBodies((previous) => ({ ...previous, [bodyKey(note)]: body }));
      }
    } catch (reason) {
      if (mine === generation.current) setError(message(reason));
    }
  }
  useEffect(() => {
    setNotes(undefined);
    setActionError(undefined);
    void load();
    const again = () => void load();
    window.addEventListener("pods:memory-changed", again);
    window.addEventListener("focus", again);
    return () => {
      generation.current++;
      window.removeEventListener("pods:memory-changed", again);
      window.removeEventListener("focus", again);
    };
  }, [connection.projectId, connection.sessionId, level]);

  /**
   * Runs commands in order; the list is re-read whatever happens. Returns true
   * once what was typed is stored, even if approving it then failed.
   */
  async function change(
    work: (
      call: ReturnType<typeof caller>,
      stored: () => void,
    ) => Promise<void>,
  ): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setActionError(undefined);
    let kept = false;
    try {
      await work(caller(connection), () => (kept = true));
      kept = true;
    } catch (reason) {
      setActionError(message(reason));
    }
    // Buttons stay off until the list shows what just changed.
    await load();
    working.current = false;
    setBusy(false);
    window.dispatchEvent(new Event("pods:memory-changed"));
    return kept;
  }
  const decide = (note: Note, decision: "approved" | "rejected") =>
    change(async (call) => {
      await call("memory.decide", {
        scope: note.scope,
        memoryId: note.memoryId,
        revision: note.revision,
        digest: note.digest,
        decision,
        reason: decision === "approved" ? "Kept" : "Dismissed",
      });
    });
  // Approval names the exact revision the proposal returned.
  async function approve(
    call: ReturnType<typeof caller>,
    scope: Record<string, Json>,
    proposed: unknown,
  ) {
    try {
      const note = readNote(proposed);
      if (!note) throw Error("The backend did not return the new rule.");
      await call("memory.decide", {
        scope,
        memoryId: note.memoryId,
        revision: note.revision,
        digest: note.digest,
        decision: "approved",
        reason: "Added by you",
      });
    } catch (reason) {
      throw Error(
        `Your text was saved but not approved, so agents do not receive it. Choose Keep to approve it. ${message(reason)}`,
      );
    }
  }
  return {
    notes,
    error,
    actionError,
    truncated,
    busy,
    reload: load,
    /** The full text of a record waiting for a decision, once read. */
    body: (note: Note): string | undefined => bodies[bodyKey(note)],
    keep: (note: Note) => decide(note, "approved"),
    dismiss: (note: Note) => decide(note, "rejected"),
    remove: (note: Note) =>
      change(async (call) => {
        await call("memory.revoke", {
          scope: note.scope,
          memoryId: note.memoryId,
          expectedRevision: note.revision,
          reason: "Removed in Memory",
        });
      }),
    /** `from` is a learning: the rule carries its full text and subject. */
    addRule: (title: string, from?: Note) =>
      change(async (call, stored) => {
        const scope = scopeOf(connection, level);
        const proposed = await call("memory.propose", {
          scope,
          kind: "rule",
          proposal: from
            ? ruleProposal(title, await readBody(call, from), from.subject)
            : ruleProposal(title),
        });
        stored();
        await approve(call, scope, proposed);
      }),
    /** The stored revision an edit starts from, with its full text. */
    async startEdit(note: Note) {
      setActionError(undefined);
      try {
        const call = caller(connection);
        const current = readNote(
          await call("memory.get", {
            scope: note.scope as Record<string, Json>,
            memoryId: note.memoryId,
          }),
        );
        if (!current) throw Error("The rule could not be read.");
        return { note: current, body: await readBody(call, current) };
      } catch (reason) {
        setActionError(message(reason));
      }
    },
    /** Refused by the backend if the rule moved on since the edit began. */
    editRule: (
      from: { note: Note; body: string },
      title: string,
      body: string,
    ) =>
      change(async (call, stored) => {
        const scope = from.note.scope as Record<string, Json>;
        const revised = await call("memory.revise", {
          scope,
          memoryId: from.note.memoryId,
          expectedRevision: from.note.revision,
          proposal: editProposal(from.note, from.body, title, body) as never,
        });
        stored();
        await approve(call, scope, revised);
      }),
  };
}
export type Notes = ReturnType<typeof useNotes>;

/** Stored artifacts of each Session in view. */
export function useFiles(
  connection: ContractConnection,
  sessions: readonly MemorySession[],
) {
  const [files, setFiles] = useState<StoredFile[]>();
  const [error, setError] = useState<string>();
  const generation = useRef(0);
  const identity = sessions.map((s) => s.id).join();
  async function load() {
    const mine = ++generation.current;
    const found: StoredFile[] = [];
    for (const session of sessions) {
      const result = await connection.run((api) =>
        api.listDocuments(connection.projectId, session.id),
      );
      if (mine !== generation.current) return;
      if (!result.ok) {
        setError(failed(result.error).message);
        return;
      }
      found.push(
        ...result.result.map((file) => ({
          ...file,
          sessionId: session.id,
          session: session.title,
        })),
      );
    }
    setFiles(found);
    setError(undefined);
  }
  useEffect(() => {
    setFiles(undefined);
    void load();
    return () => {
      generation.current++;
    };
  }, [connection.projectId, identity]);
  return { files, error, reload: load };
}

function Failure({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div role="alert" className="project-error">
      {error}
      <Button onClick={retry}>Retry</Button>
    </div>
  );
}

export function FilesSection({
  connection,
  data,
  showSession,
  onOpenFile,
}: {
  connection: ContractConnection;
  data: ReturnType<typeof useFiles>;
  showSession: boolean;
  onOpenFile?: (file: ArtifactView) => void;
}) {
  const [type, setType] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<DocumentView>();
  const [openError, setOpenError] = useState<string>();
  async function read(file: StoredFile) {
    if (onOpenFile) return onOpenFile(file);
    const result = await connection.run((api) =>
      api.openDocument(
        connection.projectId,
        file.sessionId,
        file.artifactId,
        file.revision,
        file.digest,
      ),
    );
    if (result.ok) {
      setOpen(result.result);
      setOpenError(undefined);
    } else setOpenError(failed(result.error).message);
  }
  const files = data.files;
  if (data.error && !files)
    return <Failure error={data.error} retry={() => void data.reload()} />;
  if (!files) return <Skeleton label="Loading files" />;
  if (!files.length)
    return (
      <EmptyState
        title="No files yet"
        description="Contracts, check definitions and candidates appear here when a Session stores them."
      />
    );
  const types = [...new Set(files.map((f) => fileType(f.kind)))].sort();
  const needle = query.trim().toLowerCase();
  const shown = files.filter(
    (f) =>
      (type === "all" || fileType(f.kind) === type) &&
      (!needle ||
        `${f.kind} ${f.artifactId} ${f.session}`
          .toLowerCase()
          .includes(needle)),
  );
  return (
    <section aria-label="Files">
      <div className="memory-filters">
        <SelectField
          label="File type"
          value={type}
          onChange={setType}
          options={[
            { value: "all", label: "All types" },
            ...types.map((t) => ({ value: t, label: t })),
          ]}
        />
        <SearchInput
          label="Search files"
          placeholder="Search files"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {openError && (
        <p role="alert" className="field-error">
          {openError}
        </p>
      )}
      {!shown.length ? (
        <EmptyState
          title="No files match"
          description="Nothing in this view matches the type and search."
          action={{
            label: "Show all files",
            onClick: () => {
              setType("all");
              setQuery("");
            },
          }}
        />
      ) : (
        <ul className="memory-rows">
          {shown.map((file) => (
            <li key={`${file.sessionId}:${file.artifactId}:${file.revision}`}>
              <button
                type="button"
                className="file-row"
                disabled={file.byteLength > 64 * 1024}
                onClick={() => void read(file)}
              >
                <Icon name="fileText" />
                <span className="memory-main">
                  <strong>{file.artifactId}</strong>
                  <span className="muted">
                    Revision {file.revision}
                    {showSession ? ` · ${file.session}` : ""}
                    {file.byteLength > 64 * 1024
                      ? " · too large to open here"
                      : ""}
                  </span>
                </span>
                <span className="muted">{fileType(file.kind)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal
        hideTrigger
        trigger="Open file"
        title={open?.artifactId ?? "File"}
        description={open ? `Revision ${open.revision}` : ""}
        open={!!open}
        onOpenChange={(next) => {
          if (!next) setOpen(undefined);
        }}
        dismissLabel="Close"
      >
        <pre className="memory-file">{open?.text}</pre>
      </Modal>
    </section>
  );
}

/** What a decision would approve, when it says more than the lines above. */
function FullText({ note, body }: { note: Note; body?: string }) {
  if (body === undefined)
    return (
      <span role="status" className="muted">
        Reading the full text…
      </span>
    );
  if (body === note.title || body === note.summary) return null;
  return (
    <span
      className="memory-body"
      tabIndex={0}
      role="group"
      aria-label={`Full text of ${note.title}`}
    >
      {body}
    </span>
  );
}

function NoteText({
  note,
  full,
  children,
}: {
  note: Note;
  /** The full text, when the row shows it below. */
  full?: string;
  children?: ReactNode;
}) {
  // A summary that is only the start of the text shown below is not repeated.
  const repeated =
    !!full && full.replace(/\s+/g, " ").trim().startsWith(note.summary);
  return (
    <span className="memory-main">
      <strong>{note.title}</strong>
      {note.summary !== note.title && !repeated && <span>{note.summary}</span>}
      {children}
      <span className="muted">{note.author}</span>
    </span>
  );
}

/** Why the last action or read failed, and that the list may be cut short. */
function NoteStatus({ data }: { data: Notes }) {
  return (
    <>
      {data.actionError && (
        <p role="alert" className="field-error">
          {data.actionError}
        </p>
      )}
      {data.error && (
        <Failure error={data.error} retry={() => void data.reload()} />
      )}
      {data.truncated && (
        <p className="muted">
          Only the first {pageSize} records are listed here.
        </p>
      )}
    </>
  );
}

export function LearningsSection({
  data,
  level,
  author,
}: {
  data: Notes;
  level: Level;
  author: string;
}) {
  if (!data.notes)
    return data.error ? (
      <Failure error={data.error} retry={() => void data.reload()} />
    ) : (
      <Skeleton label="Loading learnings" />
    );
  const sorted = sortNotes(data.notes, level);
  const mine = (n: Note) => author === "all" || n.author === author;
  const waiting = sorted.waiting.filter(mine);
  const used = sorted.used.filter(mine);
  return (
    <section aria-label="Learnings">
      <NoteStatus data={data} />
      {!waiting.length && !used.length && (
        <p className="muted">Nothing here yet.</p>
      )}
      {waiting.length > 0 && (
        <>
          <h3>New, waiting for you</h3>
          <ul className="memory-rows">
            {waiting.map((note) => (
              <li key={note.memoryId}>
                <AgentMark />
                <NoteText note={note} full={data.body(note)}>
                  <FullText note={note} body={data.body(note)} />
                </NoteText>
                <span className="memory-actions">
                  <Button
                    disabled={data.busy}
                    onClick={() => void data.dismiss(note)}
                  >
                    Dismiss
                  </Button>
                  <Button
                    variant="default"
                    disabled={data.busy || data.body(note) === undefined}
                    onClick={() => void data.keep(note)}
                  >
                    Keep
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {used.length > 0 && (
        <>
          <h3>Agents use these</h3>
          <ul className="memory-rows">
            {used.map((note) => (
              <li key={note.memoryId}>
                <AgentMark />
                <NoteText note={note} />
                <span className="memory-actions">
                  {madeRule(note, data.notes!) ? (
                    <span className="muted">Added to rules</span>
                  ) : (
                    <Button
                      variant="ghost"
                      disabled={data.busy}
                      onClick={() => void data.addRule(note.title, note)}
                    >
                      Make it a rule
                    </Button>
                  )}
                  <IconButton
                    name="x"
                    label={`Remove ${note.title}`}
                    disabled={data.busy}
                    onClick={() => void data.remove(note)}
                  />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const levelNames: Record<Level, string> = {
  global: "the workspace",
  project: "this project",
  sesh: "this Session",
  agent: "this agent",
};

type Editing = { note: Note; body: string; title: string; text: string };

export function InstructionsSection({
  data,
  level,
  onLevel,
  home,
  scope,
}: {
  /** Names the project and Session that typed text belongs to. */
  scope: string;
  data: Notes;
  level: Level;
  onLevel: (level: Level) => void;
  /** The level of the page Memory is on. */
  home: Level;
}) {
  const slot = `${scope}:${level}`;
  const [draft, setDraft] = useKept(`${slot}:rule`);
  // The edit in progress, with the revision it started from.
  const [stored, setStored] = useKept(`${slot}:edit`);
  const editing = stored ? (JSON.parse(stored) as Editing) : undefined;
  const setEditing = (next?: Editing) =>
    setStored(next ? JSON.stringify(next) : "");
  const [removing, setRemoving] = useState<string>();
  async function add() {
    if (!draft.trim() || data.busy) return;
    if (await data.addRule(draft)) setDraft("");
  }
  async function edit(note: Note) {
    const from = await data.startEdit(note);
    if (from) setEditing({ ...from, title: from.note.title, text: from.body });
  }
  async function save() {
    if (!editing?.title.trim() || data.busy) return;
    if (await data.editRule(editing, editing.title, editing.text))
      setEditing(undefined);
  }
  if (!data.notes)
    return data.error ? (
      <Failure error={data.error} retry={() => void data.reload()} />
    ) : (
      <Skeleton label="Loading rules" />
    );
  const sorted = sortNotes(data.notes, level);
  const wider: Level | undefined =
    level === "sesh" ? "project" : level === "project" ? "global" : undefined;
  return (
    <section aria-label="Instructions">
      <NoteStatus data={data} />
      <div className="memory-head">
        <h3>Rules for {levelNames[level]}</h3>
        {level !== home && (
          <Button variant="ghost" onClick={() => onLevel(home)}>
            Back to {levelNames[home]}
          </Button>
        )}
      </div>
      <p className="muted">
        Agents receive the approved rules here. Written instructions are not
        stored by the backend yet.
      </p>
      <ul className="memory-rows rule-rows">
        {sorted.rules.map((note) => (
          <li key={note.memoryId}>
            {editing?.note.memoryId === note.memoryId ? (
              <div
                className="memory-main"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setEditing(undefined);
                  }
                }}
              >
                <InputField
                  label={`Rule ${note.title}`}
                  value={editing.title}
                  maxLength={200}
                  autoFocus
                  onChange={(e) =>
                    setEditing({ ...editing, title: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void save();
                  }}
                />
                {editing.body !== editing.note.title && (
                  <TextareaField
                    label="Full text agents receive"
                    rows={6}
                    value={editing.text}
                    onChange={(e) =>
                      setEditing({ ...editing, text: e.target.value })
                    }
                  />
                )}
              </div>
            ) : (
              <span className="memory-main">{note.title}</span>
            )}
            <span className="memory-actions">
              {editing?.note.memoryId === note.memoryId ? (
                <>
                  <Button onClick={() => setEditing(undefined)}>Cancel</Button>
                  <Button
                    variant="default"
                    disabled={data.busy || !editing.title.trim()}
                    onClick={() => void save()}
                  >
                    Save
                  </Button>
                </>
              ) : removing === note.memoryId ? (
                <>
                  <span className="muted">This cannot be undone.</span>
                  <Button onClick={() => setRemoving(undefined)}>Cancel</Button>
                  <Button
                    variant="destructive"
                    disabled={data.busy}
                    onClick={() => {
                      setRemoving(undefined);
                      void data.remove(note);
                    }}
                  >
                    Remove rule
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    disabled={data.busy}
                    onClick={() => void edit(note)}
                  >
                    Edit
                  </Button>
                  <IconButton
                    name="x"
                    label={`Remove ${note.title}`}
                    disabled={data.busy}
                    onClick={() => setRemoving(note.memoryId)}
                  />
                </>
              )}
            </span>
          </li>
        ))}
        {sorted.proposedRules.map((note) => (
          <li key={note.memoryId}>
            <span className="memory-main">
              {note.title}
              <FullText note={note} body={data.body(note)} />
              <span className="muted">
                Proposed by {note.author}. Not used until you keep it.
              </span>
            </span>
            <span className="memory-actions">
              <Button
                disabled={data.busy}
                onClick={() => void data.dismiss(note)}
              >
                Dismiss
              </Button>
              <Button
                disabled={data.busy || data.body(note) === undefined}
                onClick={() => void data.keep(note)}
              >
                Keep
              </Button>
            </span>
          </li>
        ))}
        <li className="rule-new">
          <InputField
            label="New rule"
            placeholder="Add a rule agents must follow"
            value={draft}
            maxLength={200}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
          />
          <Button
            disabled={data.busy || !draft.trim()}
            onClick={() => void add()}
          >
            Add rule
          </Button>
        </li>
      </ul>
      {(wider || sorted.inherited.length > 0) && (
        <>
          <div className="memory-head">
            <h3>Also applies from a wider scope</h3>
            {wider && (
              <Button onClick={() => onLevel(wider)}>
                {wider === "global"
                  ? "Edit workspace rules"
                  : "Edit project rules"}
              </Button>
            )}
          </div>
          {!sorted.inherited.length && <p className="muted">No rules.</p>}
          <ul className="inherited-rules">
            {sorted.inherited.map((note) => (
              <li key={note.memoryId}>
                <Icon name="check" size={12} />
                {note.title}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
