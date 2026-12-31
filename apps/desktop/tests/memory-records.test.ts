import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMemoryMarkdown } from "../../../packages/domain/src/memory.ts";
import {
  editProposal,
  fileType,
  madeRule,
  noteBody,
  readNote,
  readNotes,
  ruleProposal,
  sortNotes,
} from "../src/renderer/memory-records.ts";

const stored = (
  memoryId: string,
  level: string,
  kind: string,
  status: string,
  subject = memoryId,
) => ({
  entry: { memoryId, kind, scope: { kind: level } },
  revision: {
    title: memoryId,
    summary: memoryId,
    author: "local user",
    subject,
    revision: 1,
    digest: "d".repeat(64),
  },
  state: { status },
});

test("memory shows only approved records as in use", () => {
  const notes = readNotes([
    stored("new", "sesh", "learning", "candidate"),
    stored("kept", "sesh", "observed_fact", "approved"),
    stored("dropped", "sesh", "learning", "rejected"),
    stored("rule", "sesh", "rule", "approved"),
    stored("decision", "sesh", "user_decision", "candidate"),
    stored("old-rule", "sesh", "rule", "revoked"),
    stored("wider", "project", "rule", "approved"),
    stored("wider-new", "project", "rule", "candidate"),
    stored("wider-learning", "global", "learning", "approved"),
  ]);
  const sorted = sortNotes(notes, "sesh");
  const ids = (rows: { memoryId: string }[]) => rows.map((r) => r.memoryId);
  assert.deepEqual(ids(sorted.waiting), ["new"]);
  assert.deepEqual(ids(sorted.used), ["kept"]);
  assert.deepEqual(ids(sorted.rules), ["rule"]);
  assert.deepEqual(ids(sorted.proposedRules), ["decision"]);
  assert.deepEqual(ids(sorted.inherited), ["wider"]);
});

test("a learning counts as a rule only while a rule says the same", () => {
  const notes = readNotes([
    stored("a", "sesh", "learning", "approved", "same"),
    stored("b", "sesh", "rule", "approved", "same"),
    stored("c", "sesh", "learning", "approved", "other"),
    stored("d", "sesh", "rule", "revoked", "other"),
  ]);
  assert.equal(madeRule(notes[0]!, notes), true);
  assert.equal(madeRule(notes[2]!, notes), false);
});

test("a record without identity or scope is not shown", () => {
  assert.deepEqual(readNotes([{}, { entry: { memoryId: "x" } }, null]), []);
});

test("a rule proposal stays within the backend limits", () => {
  const long = "x".repeat(400);
  const proposal = ruleProposal(`  ${long}  `, "y".repeat(2000));
  assert.equal(proposal.content.title.length, 200);
  assert.equal(proposal.subject.length, 200);
  assert.equal(proposal.content.summary.length, 1000);
  assert.equal(proposal.content.body.length, 2000);
  assert.equal(ruleProposal("Keep it", "  ").content.body, "Keep it");
});

test("artifact kinds read as file types", () => {
  assert.equal(fileType("check-definition"), "Check");
  assert.equal(fileType("verification.candidate"), "Candidate");
  assert.equal(fileType("review_note"), "Review note");
  assert.equal(fileType(""), "File");
});

const long =
  "First line.\n\nRun `pnpm test`.\n\n## Applicability\n\nnot a section";
const full = {
  entry: {
    memoryId: "m1",
    kind: "rule",
    scope: { kind: "project", projectId: "p" },
  },
  revision: {
    memoryId: "m1",
    revision: 2,
    title: "Use pnpm",
    summary: "Package manager",
    subject: "tooling",
    author: "Codex",
    proposedBy: "Codex",
    digest: "d".repeat(64),
    details: { why: "lockfile" },
    tags: ["build"],
    applicability: ["apps"],
    confidence: "verified",
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
  },
  state: { status: "candidate" },
  sources: [
    { kind: "artifact", reference: "a1", revision: 1, digest: "e".repeat(64) },
  ],
  decision: null,
};

test("the text shown for a decision is exactly the stored body", () => {
  const note = readNote(full)!;
  const markdown = renderMemoryMarkdown(full as never, long);
  assert.equal(noteBody(markdown, note), long);
  assert.equal(noteBody(markdown, { ...note, revision: 1 }), undefined);
});

test("an edit keeps every field that was not edited", () => {
  const note = readNote(full)!;
  const next = editProposal(note, long, "Use pnpm only", long);
  assert.equal(next.content.title, "Use pnpm only");
  assert.equal(next.content.summary, "Package manager");
  assert.equal(next.content.body, long);
  assert.deepEqual(next.content.details, { why: "lockfile" });
  assert.equal(next.subject, "tooling");
  assert.deepEqual(next.sources, full.sources);
  assert.deepEqual(next.tags, ["build"]);
  assert.deepEqual(next.applicability, ["apps"]);
  assert.equal(next.confidence, "reported");
});

test("a rule that was only its title follows its title", () => {
  const note = readNote({
    ...full,
    revision: { ...full.revision, title: "Old", summary: "Old" },
  })!;
  const next = editProposal(note, "Old", "New", "Old");
  assert.deepEqual(
    [next.content.title, next.content.summary, next.content.body],
    ["New", "New", "New"],
  );
});

test("a rule from a learning keeps its full text and its subject", () => {
  const proposal = ruleProposal("Use pnpm", long, "tooling");
  assert.equal(proposal.content.body, long.trim());
  assert.equal(/\p{Cc}/u.test(proposal.content.summary), false);
  const notes = readNotes([
    stored("learning", "sesh", "learning", "approved", "tooling"),
    stored("made", "sesh", "rule", "approved", proposal.subject),
  ]);
  assert.equal(madeRule(notes[0]!, notes), true);
});
