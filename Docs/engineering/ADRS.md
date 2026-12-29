# Architecture decision register

Use templates/ADR.md for individual decisions once made. The proposed choices below are initial planning decisions, not runtime proof. No pending decision becomes accepted without owner and evidence.

| ADR     | Status            | Decision / rationale                                                                                               | Evidence needed / unlock     |
| ------- | ----------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| ADR-001 | Proposed baseline | TypeScript modular local backend; UI later; separate Flock repo                                                    | B0-09 toolchain + user scope |
| ADR-002 | Pending spike     | T3 supported integration preferred; minimal controlled fork only if necessary; native direct fallback if supported | B0-03,04,09                  |
| ADR-003 | Pending spike     | One scheduler; T3 Workflows vs OpenWorkflow alternative                                                            | B0-05,06,09 recovery matrix  |
| ADR-004 | Pending spike     | SQLite local product state, artifact filesystem, event/outbox, exact library/migration                             | B0-02,09 → B1-02             |
| ADR-005 | Proposed baseline | Separate provider/native state, scheduler state, product truth; no upstream DB writes                              | B0-09                        |
| ADR-006 | Proposed baseline | independent versioned verification; score cannot bypass required checks                                            | B3 gate                      |
| ADR-007 | Proposed baseline | one overlapping writer, worktree per concurrent writer, serial integration, no browser arbitrary shell             | B0-07, B2                    |
| ADR-008 | Pending import    | Friday/Claw module extraction or own adaptation; preserve source/license/tests                                     | B0-08, B3-03                 |
| ADR-009 | Proposed baseline | Scope-authorized local retrieval, approved memory distinct from history; no Funes hook/publish default             | B5-06                        |
| ADR-010 | Deferred          | CLI first; external preview initial; later local transport/embed and UI architecture                               | B4-07, B6-05                 |
| ADR-011 | Proposed baseline | No self-modifying gates; any adaptive prompt/skill/router change old/new/holdout/human approval/trial/rollback     | B7                           |

### ADR-002 evidence update — 2026-12-27 (still pending)

B0-03 pinned T3 release v0.1.18, commit `54edf6af83e72fefa86c2977afdd762b9075101c`; installed CLI version observed. Prefer existing CLI isolated server; source build requires newer Node/pnpm and private workspace packages. Do not accept runtime or scheduler until B0-04/05/09. See imports/OSS-01/RECORD.md.

### ADR-009 evidence update — 2026-12-29 (still proposed)

B5-05 implements the Flock-owned side of this ADR: scoped, versioned, source-backed memory records with a candidate/approved lifecycle, approval bound to an exact revision digest, deterministic authority ordering, recorded deletion, and an effective-knowledge query that excludes candidate, rejected, superseded, revoked, expired and out-of-scope entries by construction. Approved project knowledge is therefore distinct from conversational history, in code and not only in principle.

OSS-08 Funes pinned at commit `3d02a042dc17d7af27f290b11220755cc63b2824` (Apache-2.0) as a desk evaluation; nothing installed, no dependency added. Findings that harden the ADR: its read-only MCP surface (`recall`, `get`, `sessions`, `scan`, `sketch`, `status`) fits a replaceable Flock adapter and its per-turn provenance is strong, but `funes add` installs session-boundary automation and may publish, `--repo` is a filter rather than scope isolation, deletion leaves superseded Lance generations, the install checksum does not establish provenance, and upstream states that the local index "is not a publication boundary" and stores sessions including credentials. Therefore: historical evidence only, never authority; manual pinned install, no agent integration, no global hook, no publish, no user-wide indexing, no native provider storage touched; index sanitized fixtures only. SQLite FTS5 is verified present in this Node build and is the retrieval baseline — no embeddings, no vector database. A second authoritative memory database (Make0 Brain, MIT, pinned `326c5e3a3557e0cc98aba6c70a13c8e4fcec9bd4`) is **rejected**: Flock's SQLite plus content-addressed store already owns the canonical data model and authorization policy. OSS-09 OpenSpec pinned `b5f9e26000d9bc2cae471274a7a06eb5e903e44a` (MIT), deferred to B5-08; its proposed-versus-accepted split maps onto the candidate/approved lifecycle, and its per-change task checklist is explicitly out of scope so it cannot become a second scheduler. Records: `imports/OSS-08/RECORD.md`, `imports/OSS-09/RECORD.md`. ADR stays proposed pending the B5-06 adapter decision and independent review.

### ADR-008 evidence update — 2026-12-27 (still pending)

B0-08 pinned and audited Friday and Claw (imports/OSS-04/RECORD.md and imports/OSS-05/RECORD.md). Prefer narrow local adaptation, not upstream runtimes. Advisory heuristics cannot weaken mandatory checks; missing/unknown protection, stale evidence, and setup failure fail closed. Actual import and runtime regression tests deferred to B3-03/04; no architecture decision accepted.

### ADR-002 resumed preflight — 2026-12-27 (still pending)

B0-04 verified native CLI login status, disposable Git identity and isolated T3 loopback startup and shutdown. Live supervised provider lifecycle is still required before accepting the adapter seam. See [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 supervised launch evidence — 2026-12-27 (still pending)

The approved isolated T3 run confirmed Supervised mode and project/thread correlation on a failed Codex launch. Its native app server exited with EPERM. Claude failed before a thread was observed. The runtime seam remains pending actual native lifecycle proof. [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 scoped native-login evidence — 2026-12-27 (still pending)

Codex opened a native session through isolated T3 and reported an account model rejection. Claude returned an opaque launch error. The adapter selection remains pending successful native lifecycle evidence. [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 Codex supervised completion — 2026-12-27 (still pending)

Codex completed a scoped Supervised T3 turn using the account-advertised default. The Claude launch and remaining lifecycle evidence still gate adapter selection. [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 Claude supervised completion — 2026-12-28 (still pending)

Both native providers completed Supervised fixture turns through installed T3. Discover provider IDs and model slugs from the running build rather than assuming pinned source identifiers match the installed bundle. Remaining lifecycle evidence gates selection. [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 native lifecycle evidence — 2026-12-28 (still pending)

Both providers passed the scoped native lifecycle scenarios through T3, including decline and active-turn interruption. Separate review and the scheduler and isolation probes remain before architecture approval. [B0-04 receipt](../../spike/providers/B0-04.md).

### ADR-002 B0-04 review — 2026-12-28 (still pending)

Independent review accepted both native lifecycle probes and the separate offline quota boundary simulation. Scheduler and isolation evidence still gate the final architecture choice.

### B0-09 foundation decision proposal — 2026-12-28

The independent reviews for B0-04 through B0-08 are recorded. The proposed runtime, scheduler, local storage, toolchain, permissions and layout await user approval before B1-01. [B0-09 decision](B0-09-FOUNDATION-DECISION.md)

### B0-09 accepted — 2026-12-28

The user approved the [foundation decision](B0-09-FOUNDATION-DECISION.md). Its selections resolve ADR-001, ADR-002, ADR-003, ADR-004, ADR-005 and ADR-007 for the foundation scope. The B1 and B2 implementation gates remain required.

### ADR-002 B2-01 transport refinement

The adapter invokes T3's local thread launch and send handlers directly over MCP to supply the explicit Supervised launch mode and client request ID. These are the same handlers used by the CLI path. The CLI remains available for operator diagnostics. Project mapping, operation reconciliation and repeat live compatibility remain later gates. [B2-01 receipt](../../tests/B2-01.md)

### ADR-011 — isolated staged frontend exception (accepted 2026-12-29)

User requested the phased plan be recorded and building start. This supersedes only the frontend timing restriction in ADR-001/010 and root instructions, not B4 acceptance criteria. UI-0–UI-2 may work in isolated `apps/desktop/` using disposable state or validated fixture commands; no real project writes, live agents, release/deploy, provider auth changes or publication. UI-3+ requires B4-07 acceptance and phase approval. Existing backend owners retain their scope; no runtime/store edits or shared dependency lockfile changes without coordination.
Selected stack: Electron, React, TypeScript, Vite, Tailwind, shadcn/ui on Base UI, Pods Garden icons, Host Grotesk and Geist Mono; TanStack Router/Zustand as needed, not installed until justified. Legend List and Pierre Diffs pending risk spikes; other specialized libraries pending phase-specific audit. Version/license/integrity/rollback must be recorded before dependency adoption. IPC proposal: sandboxed renderer, context isolation, no Node or arbitrary IPC, exact allowlisted validated commands through trusted main/preload, no direct DB/provider access. UI-0 CLI read adapter is a provisional fixture seam, not the production API or B6-05 completion. Frozen transport still depends on B4-06 and B5-04. Separate event cursors, no fabricated streaming or optimistic approvals. Rollback: stop the isolated client and leave backend untouched; remove only newly owned frontend files if explicitly approved.

**QA timing addendum (2026-12-29):** The user directed testing UI-0 and UI-1 together after requesting the start of UI-1. For this pair only, UI-1 implementation may proceed from UI-0 implementation evidence (61/61 prior native checks) before formal UI-0 acceptance. Both phases remain separately unverified until one combined independent QA review and user decision on the exact integrated candidate. Required regression tests, manual accessibility/visual QA, design and dependency decisions, scoped fixture constraints and no-live-dispatch rules are unchanged; incremental author tests continue. No UI-2 start before both phase gates are accepted. This supersedes only the earlier UI-0-to-UI-1 QA sequencing in the execution handoff and roadmap; no backend gate or owner changes.

### ADR-012 — memory transitions emit events on their own ledger (accepted 2026-12-29)

User directed that memory emit domain events and that the decision be recorded because it changes the design. Memory now has an event ledger: every `memory_state` transition writes exactly one `memory_events` row inside the same transaction as the transition, plus a `memory_event_outbox` row for delivery. Deletion emits `memory.forgotten` with a null transition sequence, because a forget removes the transitions it would otherwise name.

Decision: a **separate** ledger rather than widening `domain_events`. `domain_events` is Sesh-shaped — `sesh_id`, `sesh_version` and a `status` restricted to `draft|canceled` are NOT NULL, with an FK to `seshes` — while project-, agent- and global-scoped memory has no Sesh. SQLite cannot drop NOT NULL by `ALTER TABLE`, so widening it means rebuilding the table that B1-06's frozen evidence was taken against. `verification_events` already set the precedent of a second append-only ledger, so this follows an existing pattern instead of inventing one. The envelope shape (seq, id, schema_version, type, scope, aggregate id/revision, actor, reason, created_at) is deliberately the same as `domain_events`, so unifying them later is mechanical.

Consequences, accepted knowingly:

- Flock now has **three** event ledgers — `domain_events` (Sesh), `verification_events`, `memory_events` — and three sequence spaces. There is no global ordering across them, and a consumer wanting one timeline must merge by `created_at`, which is not a total order. Unifying them is deferred work needing its own task and its own migration evidence; it is not implied by this ADR.
- Memory events carry no memory content, only that a transition happened, so the ledger is not a second copy of knowledge and a forget leaves no body or title behind in it.
- An event is a notification, never an authority. Nothing in the read path lets a replayed event cause a transition, and acknowledgement is authorized per event scope rather than granted to any caller holding a sequence number.
- Memory ids come from `createId()` and are never supplied by a caller, so a forgotten id is not reissued. **Corrected 2026-12-29 (BUG-039):** this ADR first claimed `(memory_id, transition_sequence)` stays unique for the store's life. That is true only of transition events — SQLite treats NULLs as distinct in a UNIQUE index, so the constraint did not bind `memory.forgotten` rows at all. What actually prevents a duplicate deletion event is `requireEntry` plus id non-reuse; migration 22 adds the partial unique index `memory_events_one_deletion` so the claim is enforced where it is made.

- **The ledger begins at migration 21.** On a store upgraded from an earlier schema, memories created before the upgrade have transitions with no events: `memory.events` replayed from sequence 0 will never report that such a memory was proposed or approved. "Every transition writes exactly one event" describes behaviour from migration 21 forward, not the whole contents of the table. `memory_transitions` remains the complete record, and a projection that needs full history must read it.
- **One delivery cursor per event.** `memory_event_outbox` holds a single `acknowledged_at`, so within a scope the outbox supports one consumer: an acknowledgement hides that event from every other reader of the same scope. This matches the pre-existing Sesh `event_outbox` exactly rather than weakening anything, but it is a real constraint on fan-out and is stated here rather than discovered later.

Rollback: migrations 21 and 22 only add tables, indexes and triggers; dropping the emission call and the two tables returns the store to schema 20 behaviour without touching memory state.

**ADR-011 second timing addendum (2026-12-29, user approved):** The user approved building UI-2 screens and reusable components now, disabling backend-dependent actions until Claude exposes the commands, integrating the real backend once available, and performing remaining manual QA together after integration. This supersedes the preceding timing rule only for UI-2 presentation implementation. No backend task/phase acceptance, no fake records or approval, no live dispatch, no production state, no release, no waived QA. UI-3 onward remains gated.
