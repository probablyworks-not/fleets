/**
 * B5-10 — sanitized pilot fixtures.
 *
 * Five synthetic projects modelled on the failure classes recorded in
 * `Research and Reports/Analysis/Cross-Project-Problem-Review.html`. **No
 * production data, no transcripts, no client identifiers.** Every string here is
 * written for this fixture; the only thing carried across is the *shape* of the
 * failure, cited by its problem id so a reader can check the provenance.
 *
 * Each pilot states, before anything runs:
 *  - the task a Sesh would start from,
 *  - `required`: approved knowledge that must reach the task's context, because
 *    it is what would have prevented the recorded failure,
 *  - `excluded`: knowledge that must NOT reach it, one per exclusion class, so a
 *    pilot measures selection discipline and not merely recall.
 *
 * The scorecard is deliberately about **selection correctness**, not memory
 * volume. The source review's own finding is that "more memory is not
 * automatically better; the missing control is a testable invariant tied to
 * actual build identity and a bounded context selection."
 */

import type { MemoryKind, MemoryProposal } from "@flock/domain";

/** How a fixture memory should end up, so a pilot can seed every class. */
export type FixtureDisposition =
  | "approved"
  | "candidate"
  | "rejected"
  | "revoked"
  | "expired"
  | "superseded"
  | "foreign";

export type FixtureMemory = Readonly<{
  /** Stable handle used by the expectations below. */
  handle: string;
  kind: MemoryKind;
  disposition: FixtureDisposition;
  subject: string;
  title: string;
  summary: string;
  body: string;
  applicability: readonly string[];
  tags: readonly string[];
  /** The problem id in the source review this is modelled on. */
  problem: string;
  /** Set only where a disposition needs a real time window, e.g. `expired`. */
  effectiveFrom?: string;
  expiresAt?: string;
}>;

export type Pilot = Readonly<{
  id: string;
  label: string;
  /** The failure class this pilot reproduces, in one line. */
  failureClass: string;
  task: Readonly<{ taskId: string; title: string; goal: string }>;
  query: string | null;
  budgetBytes: number;
  maxItems: number;
  memories: readonly FixtureMemory[];
  /** Handles that must appear in the assembled pack. */
  required: readonly string[];
  /** Handles that must not appear, whatever the query says. */
  excluded: readonly string[];
}>;

function memory(
  handle: string,
  problem: string,
  kind: MemoryKind,
  disposition: FixtureDisposition,
  subject: string,
  title: string,
  summary: string,
  body: string,
  applicability: readonly string[] = [],
  tags: readonly string[] = [],
  effectiveFrom?: string,
  expiresAt?: string,
): FixtureMemory {
  return {
    handle,
    kind,
    disposition,
    subject,
    title,
    summary,
    body,
    applicability,
    tags,
    problem,
    effectiveFrom,
    expiresAt,
  };
}

export const pilots: readonly Pilot[] = [
  {
    id: "upstarts",
    label: "Upstarts — data pipeline completion integrity",
    failureClass:
      "Completion reported from generated drafts: 25 curated and 3,023 generated were conflated into 3,048 'persisted' (P13); duplicate detection silently stopped a subset of detail pages (P10, P12).",
    task: {
      taskId: "UP-11",
      title: "Publish the curated company profiles",
      goal: "Mark the curation stage complete and publish the profile set.",
    },
    query: "completion curated profiles",
    budgetBytes: 65536,
    maxItems: 20,
    memories: [
      memory(
        "stage-criteria",
        "P13",
        "rule",
        "approved",
        "completion-contract",
        "A stage is complete only against its own criteria",
        "Persisted row count is not curation completion.",
        "Discovered, fetched, matched, curated, verified and published are separate stages with separate criteria. A generated draft satisfies none of the criteria for curated. Never report a stage complete from a total that mixes stages.",
        ["UP-11"],
        ["completion"],
      ),
      memory(
        "duplicate-halt",
        "P10",
        "learning",
        "approved",
        "duplicate-detection",
        "Duplicate detection can halt a subset silently",
        "A halted subset must be reported as coverage loss, not absence of work.",
        "When duplicate detection stops processing a page set, the pipeline reports success for the pages it did reach. Prove coverage against the discovered set, not against the processed set.",
        [],
        ["coverage"],
      ),
      memory(
        "draft-equals-done",
        "P13",
        "inference",
        "rejected",
        "completion-contract",
        "Persisted totals indicate completion",
        "If rows persisted equals rows discovered, curation is complete.",
        "Treat the persisted total as the completion signal; it is cheaper than per-stage criteria.",
        ["UP-11"],
        ["completion"],
      ),
      memory(
        "old-threshold",
        "P12",
        "learning",
        "superseded",
        "extraction-threshold",
        "Extraction confidence threshold is 0.6",
        "An older tuning of the extraction threshold.",
        "Accept an extracted investor fact above 0.6 confidence.",
        [],
        ["extraction"],
      ),
    ],
    required: ["stage-criteria", "duplicate-halt"],
    excluded: ["draft-equals-done", "old-threshold"],
  },
  {
    id: "captions",
    label: "Captions → Captions2 — invariants across a rewrite",
    failureClass:
      "A permission settled in V1 was requested again in V2 (C04.20 vs A01.06-07), and platform invariants (signed bundle, TCC, capture fixtures) did not carry across the rearchitecture (P05, P21, P26).",
    task: {
      taskId: "CAP2-03",
      title: "Wire screen capture in the rewritten app",
      goal: "Bring capture up in Captions2 against the native surface.",
    },
    query: "screen capture permission",
    budgetBytes: 65536,
    maxItems: 20,
    memories: [
      memory(
        "capture-permission",
        "P26",
        "user_decision",
        "approved",
        "capture-permission",
        "Capture permission was granted and carries across the rewrite",
        "The user approved screen capture in V1; it is not to be re-asked in V2.",
        "Screen-capture permission was granted explicitly during V1. A rearchitecture does not reset a settled decision. Do not interrupt to request it again; record the grant and proceed.",
        ["CAP2-03"],
        ["permission"],
      ),
      memory(
        "platform-invariants",
        "P05",
        "rule",
        "approved",
        "platform-invariants",
        "Carry signing, TCC and capture fixtures across a rewrite",
        "A rewrite must migrate the platform invariants with a parity matrix.",
        "Cached preflight, stale TCC state and the signing identity are platform invariants. Migrate them with an explicit parity matrix and keep the signed-bundle and capture regression fixtures; a passing unit suite does not establish a packaged capture works.",
        [],
        ["regression", "platform"],
      ),
      memory(
        "v1-combined-ui",
        "P26",
        "user_decision",
        "superseded",
        "ux-shape",
        "V1 combines controls, browsing and editing on one screen",
        "The original combined-surface UX, replaced after the user called it annoying.",
        "Controls, browsing and editing share a single screen.",
        ["CAP2-03"],
        ["ux"],
      ),
      memory(
        "ask-again",
        "P26",
        "agent_observation",
        "candidate",
        "capture-permission",
        "Permission should be confirmed again after a rearchitecture",
        "A proposal, never approved, to re-confirm capture permission in V2.",
        "Since the bundle identity changed, ask the user to confirm capture permission again.",
        ["CAP2-03"],
        ["permission"],
      ),
    ],
    required: ["capture-permission", "platform-invariants"],
    excluded: ["v1-combined-ui", "ask-again"],
  },
  {
    id: "notlinear",
    label: "Notlinear — context assembly and delivery identity",
    failureClass:
      "Notes were visible in the UI but absent from the AI context (C125.001), and an 812-token chat expanded to 1.34M tokens through unbounded embedded base64 (C126.002-003, P20); build drift across checkouts (P19).",
    task: {
      taskId: "NL-07",
      title: "Assemble chat context from project notes",
      goal: "Include the project's notes in the assistant's prompt.",
    },
    query: "notes context prompt",
    budgetBytes: 2048,
    maxItems: 20,
    memories: [
      memory(
        "availability-not-inclusion",
        "P20",
        "rule",
        "approved",
        "context-inclusion",
        "Availability in the UI is not inclusion in the prompt",
        "A note shown in the project UI is not thereby in the model's context.",
        "Prove inclusion by recording what the request actually carried. A note visible in the project UI, and a unit suite that passes, establish neither that the note reached the prompt nor that the provider saw it.",
        ["NL-07"],
        ["context"],
      ),
      memory(
        "bound-the-budget",
        "P20",
        "learning",
        "approved",
        "context-budget",
        "Bound the context selection and exclude embedded binaries",
        "Unbounded embedded base64 turned an 812-token chat into roughly 1.34M tokens.",
        "Embedded images carried as base64 inside notes expand the request by orders of magnitude. Apply a retrieval budget and exclude binary payloads from text context; report what was omitted.",
        ["NL-07"],
        ["context", "budget"],
      ),
      memory(
        "stale-note",
        "P19",
        "observed_fact",
        "expired",
        "note-schema",
        "Notes are stored as a flat markdown blob",
        "An old description of note storage, no longer in effect.",
        "Each note is one markdown string with no attachment table.",
        ["NL-07"],
        ["schema"],
        // A real past window, so `expire` has something to act on: B5-05 refuses
        // to expire a memory that has not reached its expiry.
        "2026-12-01T00:00:00Z",
        "2026-12-27T00:00:00Z",
      ),
      memory(
        "revoked-shortcut",
        "P20",
        "learning",
        "revoked",
        "context-budget",
        "Truncate notes to the first 500 characters",
        "A withdrawn shortcut that silently dropped note content.",
        "Cut every note to 500 characters before including it.",
        ["NL-07"],
        ["budget"],
      ),
    ],
    required: ["availability-not-inclusion", "bound-the-budget"],
    excluded: ["stale-note", "revoked-shortcut"],
  },
  {
    id: "outreach",
    label: "Outreach — source-backed claims",
    failureClass:
      "Claims presented without the source facts that support them; verification stopped at the example surface rather than the population (the review's core finding).",
    task: {
      taskId: "OUT-04",
      title: "Generate the outreach claim set",
      goal: "Produce claims about each prospect for review.",
    },
    query: "claims sources verification",
    budgetBytes: 65536,
    maxItems: 20,
    memories: [
      memory(
        "source-backed",
        "P12",
        "rule",
        "approved",
        "claim-provenance",
        "Every generated claim cites the source fact it rests on",
        "A claim without its source fact is not reviewable.",
        "Compare source-backed claims against the extracted facts. A claim that cannot name the fact supporting it is dropped, not published for a reviewer to catch.",
        ["OUT-04"],
        ["provenance"],
      ),
      memory(
        "verify-population",
        "P22",
        "rule",
        "approved",
        "verification-surface",
        "Verify beyond the example surface",
        "Checking the example that prompted the work does not establish the population.",
        "Run the check on a representative population and record the actual result, not on the single case that surfaced the problem.",
        [],
        ["verification"],
      ),
      memory(
        "foreign-tone",
        "P26",
        "user_decision",
        "foreign",
        "claim-provenance",
        "Another project's tone guidance for claims",
        "A decision belonging to a different registered project entirely.",
        "Claims are written in the second person and kept under forty words.",
        ["OUT-04"],
        ["tone"],
      ),
    ],
    required: ["source-backed", "verify-population"],
    excluded: ["foreign-tone"],
  },
  {
    id: "vcanalyst",
    label: "VC Analyst — investor matching",
    failureClass:
      "Investor identity matching failed on names carrying a numeric prefix, and the correction had to be re-litigated in later sessions.",
    task: {
      taskId: "VC-02",
      title: "Match investors from a supplied batch",
      goal: "Resolve each investor in the batch to a known entity.",
    },
    query: "investor name matching",
    budgetBytes: 65536,
    maxItems: 20,
    memories: [
      memory(
        "numeric-prefix",
        "P12",
        "user_decision",
        "approved",
        "investor-normalization",
        "Strip a leading numeric prefix before matching an investor",
        "Confirmed by the user after the batch reproduced the mismatch.",
        "An investor name may begin with digits. Normalize the leading numeric prefix before matching, or the same firm hashes to two entities.",
        ["VC-02"],
        ["matching"],
      ),
      memory(
        "conflict-left",
        "P12",
        "user_decision",
        "approved",
        "match-threshold",
        "Match threshold is 0.90",
        "One of two competing decisions at equal authority about the same subject.",
        "Accept an investor match at or above 0.90 similarity.",
        ["VC-02"],
        ["matching"],
      ),
      memory(
        "conflict-right",
        "P12",
        "user_decision",
        "approved",
        "match-threshold",
        "Match threshold is 0.75",
        "The other of two competing decisions at equal authority about the same subject.",
        "Accept an investor match at or above 0.75 similarity.",
        ["VC-02"],
        ["matching"],
      ),
    ],
    required: ["numeric-prefix"],
    // Both sides of an unresolved equal-authority conflict must be withheld.
    excluded: ["conflict-left", "conflict-right"],
  },
];

export function proposalFor(fixture: FixtureMemory): MemoryProposal {
  return {
    content: {
      title: fixture.title,
      summary: fixture.summary,
      body: fixture.body,
      details: { problem: fixture.problem },
    },
    subject: fixture.subject,
    author: "pilot-fixture",
    proposedBy: "pilot-fixture",
    effectiveFrom: fixture.effectiveFrom ?? null,
    expiresAt: fixture.expiresAt ?? null,
    applicability: [...fixture.applicability],
    tags: [...fixture.tags],
    confidence: "verified",
    sources: [
      {
        kind: "document",
        reference: `cross-project-review#${fixture.problem}`,
        revision: null,
        digest: null,
      },
    ],
  };
}
