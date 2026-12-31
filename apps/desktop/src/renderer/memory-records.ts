// Pure rules for the Memory screens (F2-7, F2-13, F2-14): which stored record
// appears where. A record is used by agents only when it is approved.
import { list, obj, str, type Row } from "./session-records.ts";

export type Level = "global" | "project" | "sesh" | "agent";
export type Note = {
  memoryId: string;
  /** The scope the record is stored in; commands on it must name this one. */
  scope: Row;
  level: Level;
  kind: string;
  title: string;
  summary: string;
  author: string;
  subject: string;
  status: string;
  revision: number;
  digest: string;
  /** Fields this screen does not edit; a new revision carries them over. */
  carried: {
    details: Row;
    sources: Row[];
    tags: unknown[];
    applicability: unknown[];
    effectiveFrom: string | null;
    expiresAt: string | null;
  };
};

const ruleKinds = new Set(["rule", "user_decision"]);
export const isRule = (note: Note) => ruleKinds.has(note.kind);

export function readNote(value: unknown): Note | undefined {
  const record = obj(value),
    entry = obj(record.entry),
    revision = obj(record.revision),
    state = obj(record.state),
    scope = obj(entry.scope);
  const memoryId = str(entry.memoryId, ""),
    level = str(scope.kind, "") as Level;
  if (!memoryId || !level) return;
  return {
    memoryId,
    scope,
    level,
    kind: str(entry.kind, ""),
    title: str(revision.title, memoryId),
    summary: str(revision.summary, ""),
    author: str(revision.author, "Unknown"),
    subject: str(revision.subject, ""),
    status: str(state.status, "unknown"),
    revision: Number(revision.revision),
    digest: str(revision.digest, ""),
    carried: {
      details: obj(revision.details),
      sources: list(record.sources).map((s) => ({
        kind: s.kind ?? "",
        reference: s.reference ?? "",
        revision: s.revision ?? null,
        digest: s.digest ?? null,
      })),
      tags: Array.isArray(revision.tags) ? revision.tags : [],
      applicability: Array.isArray(revision.applicability)
        ? revision.applicability
        : [],
      effectiveFrom: str(revision.effectiveFrom, "") || null,
      expiresAt: str(revision.expiresAt, "") || null,
    },
  };
}

/**
 * The stored body, taken from the backend's readable rendering of one record.
 * Returns nothing when the rendering is of another revision.
 */
export function noteBody(markdown: string, note: Note): string | undefined {
  if (
    !markdown.includes(
      `\n- Memory: \`${note.memoryId}\` revision ${note.revision}\n`,
    )
  )
    return;
  const marker = `\n## Summary\n\n${note.summary}\n\n## Content\n\n`;
  const start = markdown.indexOf(marker);
  if (start < 0) return;
  const rest = markdown.slice(start + marker.length);
  const end = rest.lastIndexOf("\n\n## Applicability\n\n");
  return end < 0 ? undefined : rest.slice(0, end);
}

export const readNotes = (value: unknown): Note[] =>
  list(value).flatMap((row) => readNote(row) ?? []);

export function sortNotes(notes: readonly Note[], level: Level) {
  const own = notes.filter((n) => n.level === level);
  return {
    /** New learnings; no agent uses them until they are kept. */
    waiting: own.filter((n) => !isRule(n) && n.status === "candidate"),
    used: own.filter((n) => !isRule(n) && n.status === "approved"),
    rules: own.filter((n) => isRule(n) && n.status === "approved"),
    proposedRules: own.filter((n) => isRule(n) && n.status === "candidate"),
    /** Rules from a wider scope: shown, not edited here. */
    inherited: notes.filter(
      (n) => n.level !== level && isRule(n) && n.status === "approved",
    ),
  };
}

/** Whether a learning has already been written down as a rule. */
export const madeRule = (learning: Note, notes: readonly Note[]) =>
  notes.some(
    (n) =>
      isRule(n) &&
      n.subject === learning.subject &&
      (n.status === "approved" || n.status === "candidate"),
  );

/** Titles and summaries are single lines in the backend. */
const oneLine = (value: string) => value.replace(/[\p{Cc}\s]+/gu, " ").trim();

/** A new memory proposal within the backend's length limits. */
export function ruleProposal(title: string, body = title, subject = title) {
  const name = oneLine(title).slice(0, 200),
    content = body.trim() || name;
  return {
    content: {
      title: name,
      summary: oneLine(content).slice(0, 1000),
      body: content,
      details: {},
    },
    subject: subject === title ? name : subject.slice(0, 256),
    author: "local user",
    confidence: "reported",
    sources: [],
  };
}

/** An edit of one stored revision: what was not edited stays as it was. */
export function editProposal(
  note: Note,
  previousBody: string,
  title: string,
  body: string,
) {
  const name = oneLine(title).slice(0, 200);
  // A rule that was only its title keeps saying the same as its title.
  const content =
    previousBody === note.title && body === previousBody
      ? name
      : body.trim() || name;
  const summary =
    note.summary === note.title
      ? name
      : note.summary === oneLine(previousBody).slice(0, 1000)
        ? oneLine(content).slice(0, 1000)
        : note.summary;
  return {
    content: {
      title: name,
      summary,
      body: content,
      details: note.carried.details,
    },
    subject: note.subject,
    author: "local user",
    // Changed text has not been checked by anyone.
    confidence: "reported",
    sources: note.carried.sources,
    tags: note.carried.tags,
    applicability: note.carried.applicability,
    effectiveFrom: note.carried.effectiveFrom,
    expiresAt: note.carried.expiresAt,
  };
}

const fileTypes: Record<string, string> = {
  "acceptance-definition": "Check",
  "check-definition": "Check",
  "verification.candidate": "Candidate",
  "verification.check": "Check",
};
/** A readable type for a stored artifact kind. */
export function fileType(kind: string): string {
  if (fileTypes[kind]) return fileTypes[kind];
  const words = kind.replace(/[-_.]+/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : "File";
}
