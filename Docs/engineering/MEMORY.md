# Shared engineering memory

Versioned and source-backed notes for both coding engines. Rules in AGENTS.md/CLAUDE.md and approved ADRs outrank memory. Store lessons as candidates until verified; scope, source, applicability, evidence and supersession needed. Raw transcript claims are not facts. Avoid duplicate recitals of PRD.

| ID      | Status            | Scope and lesson                                                                                                  | Evidence/next                                |
| ------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| MEM-001 | Product direction | Flock is distinct from CC token observer; build backend separately                                                | user request 2026-12-27; B0-01               |
| MEM-002 | Product direction | Project Conductor routes to existing/new Sesh, not a room or chat per every request                               | PRD and prior design                         |
| MEM-003 | Product direction | UI deferred; V3 simulated not backend                                                                             | user request, current roadmap                |
| MEM-004 | Candidate         | Worktrees prevent checkout overwrite but not logical dependency conflicts; integrate and verify actual final tree | prior CTO analysis; B2/B3 tests              |
| MEM-005 | Candidate         | Correct running build identity, regression checks and versioned evidence reduce false completion risk             | Captions and Notlinear analysis; B3/B4 pilot |
| MEM-006 | Candidate         | Upstarts batch stage counts must distinguish found/draft/verified and resume; source extraction validation needed | Problem register P10–P13; B5/B6 pilot        |
| MEM-007 | Candidate         | Funes integration may install hooks/publish; inspect CLI local scope first                                        | official README/add docs; B5-06              |
| MEM-008 | Product direction | Score is coverage of actual verified evidence, separate mandatory gate                                            | updated PRD                                  |

The rows above are the hand-kept engineering notes that predate the implemented system; they stay as written. Cross-project lesson needs explicit approval and no private data leakage.

## Implemented memory system (B5-05, M1, IMPLEMENTED_UNVERIFIED)

Structured records are canonical; Markdown is a derived projection. There is no separately editable Markdown copy. Memory **references** task, bug, artifact, approval, event and check-receipt records as provenance; it never restates them as a second source of truth. Code: `packages/domain/src/memory.ts` (types, validation, service, projection), `packages/store/src/memory.ts` (SQLite repository), `apps/cli/src/memory.ts` (headless commands), schema migrations 19 through 23 in `packages/store/src/migrations/index.ts`, tests `tests/memory.test.ts`, receipt `tests/B5-05.md`.

### Scopes

`global`, `project`, `sesh` and `agent` (a project-scoped role). Project ownership is checked before anything else, and a Sesh scope must name a Sesh belonging to the same project. A scope mismatch is reported as `not_found`, so a caller outside a scope learns nothing about whether an entry exists elsewhere. **Working context is not a scope here**: it is a generated, versioned projection, and B5-07 assembles it from these records. Global scope exists in the schema, but M1 implements only the refusal path — `promote` always fails with `unsupported`, because cross-project promotion needs the explicit user-approval lifecycle B7 governs.

### Knowledge, evidence and authority are separate

Eight kinds, deterministically ranked so that what a person decided outranks what an agent guessed: `user_decision` (7), `rule` (6), `observed_fact` (5), `learning` (4), `skill` (3), `historical_record` (2), `agent_observation` (1), `inference` (0). Ranking orders knowledge; it grants nothing. **Stored memory content is inert data.** Nothing in the service path lets stored text change authorization, policy, a protected check or an approved contract — authorization is injected into the service and the local CLI supplies its own. Retrieved historical text is never an instruction because it was retrieved. Conflicts between entries of equal authority about the same subject are returned as a flagged group rather than silently resolved. Authority ranking is applied in SQL across the whole scope and `conflicts()` pages through every entry in effect, so the guarantee holds beyond one page (BUG-031, fixed; it did not hold before). Semantic conflict detection is B5-07.

### Lifecycle

`candidate` → `approved` | `rejected`; `approved` → `superseded` | `revoked` | `expired`. A proposed memory is a candidate, never approved knowledge. Approval binds to one exact revision digest, so editing approved content creates a new candidate revision and the earlier approval does not transfer. Superseded, revoked and expired are terminal. Every transition is appended to immutable `memory_transitions`, so failure history is never erased. Each transition also emits exactly one `memory_events` row in the same transaction, so a refused or rolled-back transition leaves no event and an event never exists without its transition (ADR-012). Events report what Flock decided; nothing in the read path lets a replayed event cause a transition.

### Effective knowledge

One query decides what may reach a task: status `approved`, on the current revision, `effective_from` reached, not past `expires_at`, not superseded or revoked, and in scope. Candidate, rejected, superseded, revoked, expired and out-of-scope entries are excluded by construction rather than by a caller remembering to filter. An expired entry drops out by date before any transition is recorded.

### Deletion

`forget` is explicit and recorded. It removes the revisions, provenance, decisions and state, and unlinks the body object when no other memory shares it; a tombstone keeps scope, kind, last status, revision count, actor and reason, and the transition history is retained. Database triggers refuse a deletion that has no tombstone, so nothing is dropped by accident. A complete memory backup is two parts: `backupStore` for the records and `backupMemoryBodies` for the bodies, restored with `restoreStore` and `restoreMemoryBodies` (BUG-032, fixed). `memory.verify` reports any record whose body cannot be read, so an incomplete restore announces itself rather than failing at render time. **Limitation:** a SQLite backup taken before a deletion still contains the content — backups are not retroactively scrubbed, and restoring one restores what was forgotten.

### Storage

Structured records in SQLite (`memories`, `memory_revisions`, `memory_sources`, `memory_state`, `memory_decisions`, `memory_transitions`, `memory_tombstones`, `memory_events`, `memory_event_outbox`), with immutability triggers on revisions, provenance, decisions and history, and tombstone-gated delete guards on every one of them including `memory_state` (BUG-030). A revision's digest is recomputed from the row and its provenance on every read, so a row altered outside this connection is refused rather than served (BUG-029). Timestamps are one canonical second-precision UTC form, which is what makes the effective-knowledge query's TEXT comparison sound (BUG-027). Bodies go to a private content-addressed directory of their own (`memory-objects`) through the existing `artifactFiles` object store, kept separate from Sesh artifact objects so a recorded memory deletion can never remove a blob an artifact revision still references. The Sesh-scoped `artifacts` table is unchanged.

### Retrieval and open source

No retrieval, ranking or index is implemented yet; B5-06 owns that. SQLite FTS5 is verified available in this Node build and is the intended dependency-light baseline — no embeddings and no vector database. Funes (OSS-08) is evaluated as a replaceable adapter for historical _evidence_ only, never as authority for approved knowledge, with no global hooks, no user-wide indexing and no publishing; its local index is explicitly not a publication boundary, so raw provider transcripts must not be indexed. OpenSpec (OSS-09) is deferred to B5-08. A second authoritative memory database (Make0 Brain) is rejected. See `imports/OSS-08/RECORD.md` and `imports/OSS-09/RECORD.md`.

### Review status

The independent review of 2026-12-29 requested changes; see `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`. **All ten defects it found (BUG-025 through BUG-034) are fixed**, each with a regression test proven to fail against the pre-fix code. Acceptance case 10 (consistency between memory transitions and events) is now **met**: memory emits events on its own append-only ledger with an outbox, written in the transition's transaction (ADR-012, migration 21). The design consequence is that Flock has three event ledgers with no total order across them; unifying them is deferred and needs its own task. The local CLI injects a permit-all authorization policy for the registered local user. The human reviewer gate and the B4-07 dependency are still outstanding, so the task is not accepted.

## Retrieval (B5-06, implemented unverified)

Search is SQLite FTS5 over a `memory_search` virtual table (migration 23). The index is **derived, never authoritative**: rows are written from `memory_revisions` in the same transaction as the revision, dropped when a memory is forgotten, rebuilt by `memory.reindex`, and any divergence is reported by `memory.search-drift` rather than silently served.

`memory.recall` separates two things that must never be conflated. **Knowledge** is approved, in-effect, in-scope memory; the FTS match is joined to the same effective-knowledge predicate as `memory.effective`, so candidate, rejected, superseded, revoked, expired and out-of-scope entries are excluded by construction. **Evidence** is historical material from an optional external adapter — a prior session, a transcript, a system such as Funes behind its own process. Evidence is a distinct type with no lifecycle, no approval and no authority. Retrieved historical text is not an instruction because it was retrieved, and nothing promotes it into memory except an explicit proposal a human decides on.

**Funes was installed and evaluated on 2026-12-29** (OSS-08, ADR-016), after an earlier decision not to. It is **not adopted as a dependency** and nothing entered the workspace; the binary lives in a session scratch prefix and `funes add` was never run, so no session hook, MCP registration or agent integration exists. `packages/integrations/src/funes.ts` is a real read-only adapter over `funes recall`, tested live at 1.15.0.

The evaluation showed the seam is worth having: a query sharing **no terms** with the indexed passage recalled it correctly, which is exactly the limitation of the FTS5 search below. It also corrected the record — Funes ships telemetry enabled by default and writes a persistent identifier to `~/.funes/install-id` before any opt-out applies, and its footprint is ~905 MB of binary plus downloaded models. Recall quality at realistic scale is **still unmeasured**: only synthetic sanitized traces were indexed, because Funes' own docs state the local memory is not a publication boundary and indexing stores sessions "as written, credentials included". No real conversation was indexed, and none should be.

**Limitations:** the excerpt always comes from the body column, so a title-only match shows unhighlighted body text; ranking is untuned BM25 with fixed column weights; body text is indexed by the application rather than a trigger, so an out-of-process writer can desync the index and drift detection is detection, not prevention; and there are no embeddings, so a query sharing no terms with a memory will not find it however close in meaning.

## Working context (B5-07, implemented unverified)

The fifth scope the product documents call "working context" is **not** a fifth editable store. It is a generated, versioned snapshot — a context pack — of which approved knowledge was put in front of one task at one instant, in what order, for what stated reason, and what was left out and why. There is no edit path: reassembling produces a new pack, and the pack tables are immutable by trigger. See ADR-014.

The candidate set is `memory.effective`, so a pack can contain nothing that is not approved, in effect and in scope; candidate, rejected, superseded, revoked, expired and other-project memory is excluded by construction rather than by filtering afterwards.

Order is deterministic and fully tie-broken: a memory whose applicability or tags name the exact task, then kind authority, then query relevance, then effective date, then memory id. **Relevance never outranks authority**, and a query reorders within authority rather than filtering applicable knowledge out — a rule written for this exact task is not displaced by a loosely worded memory that happens to score well.

**Nothing is dropped silently.** Every candidate that does not become an item is recorded as an omission carrying a reason: `budget_exhausted`, `limit_reached`, `unresolved_conflict` or `body_unreadable`. A pack that hit its budget says so, with the bytes needed and the bytes left.

**An unresolved conflict omits every side.** Where two entries in effect make competing claims about the same subject at equal authority, the service includes neither and reports that a human must resolve it. It does not pick a winner.

An item stores a memory reference and a body digest, **never body text**, so a recorded deletion still removes the content: after `memory.forget` the pack's body reads null and `context.verify` reports the gap, rather than a stale copy surviving in the pack. The pack digest covers the whole selection — every item and every omission — so a changed row is detectable.

Pack content is inert. Nothing in assembly, rendering or inspection lets stored text alter authorization, policy, a protected check or an approved contract, and the rendered pack says so in its own header.

**Limitations:** ranking is untuned; conflict detection is still only "same subject at equal authority", so two memories that disagree while naming different subjects are not detected; the whole scope is paged on every assembly, which is fine at fixture scale and unmeasured at large scale; and an assembly's cost grows with the number of approved memories, not with the budget.

## Specifications (B5-08, implemented unverified)

A specification is the **accepted** statement of required behaviour for one project, and it is deliberately separate from memory: memory is what Flock has learned, a spec is what Flock has agreed must hold. It starts empty at version 0 and changes only through a change proposal carrying `add`/`modify`/`remove` deltas that a human accepts or rejects. **A proposed requirement is not an accepted requirement** — a proposal writes no requirement row and the spec does not move until the decision. Accepting appends a new immutable version holding the whole resulting requirement set; a rejected or withdrawn proposal never becomes a version and its history is preserved.

A decision binds to the proposal's exact digest, so approving one body of text can never approve a different one, and it is final. A `modify` or `remove` names the digest of the requirement it describes and is applied to the current head; if that text has moved on, acceptance is refused as stale rather than reapplied over something it did not describe, and the proposal stays undecided rather than half-applied.

A requirement **references** an acceptance contract and a check by id and never stores a check definition, so B2/B3's verification records remain the single source of truth for what a check is and whether it passed. OpenSpec's model was adopted; **OpenSpec is not installed** (OSS-09, ADR-015), and no compatibility with its artifacts is claimed.

A requirement states the behaviour it asserts as named `WHEN`/`THEN` scenarios (migration 26), and may name the approved memory revision that motivated it. That link is the seam between B5-05 and B5-08: it records *which learning became this rule* without copying the learning's text, so a revoked or forgotten memory does not leave its body embedded in an accepted spec. Both the id and the revision must be given together or not at all, so the link always names an exact revision rather than a moving memory.

**Limitations:** a stale proposal must be re-proposed by hand — there is no rebase; two proposals that conflict are not detected until the second is decided; the motivation link is optional and nothing requires a rule to cite a memory; **the cited memory is not resolved** — the spec service holds no memory repository, so a requirement can name a memory that does not exist, was never approved, or belongs to another project, and only a reader following the pointer finds out; and the link is one-directional — a memory does not know which requirements cite it, so revoking a memory does not flag the spec that rests on it.
