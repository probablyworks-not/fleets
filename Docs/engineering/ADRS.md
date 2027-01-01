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

Historical ID clarification: the baseline table also assigns ADR-011 to the proposed B7 no-self-modifying-gates decision. References to ADR-011 in UI work mean this accepted frontend exception and its timing addenda; the B7 proposal remains separate and unchanged.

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

### ADR-013 — B5-05 accepted ahead of its B4-07 dependency (accepted 2026-12-29)

The user reviewed B5-05 at the human reviewer gate and accepted it, moving the task to VERIFIED. Recorded at their instruction.

Context: B5-05's recorded dependency is B4-07, which is BLOCKED behind B4-02…B4-06, which are in turn behind the B2-10 and B3-10 gates. B5-05 therefore could not reach VERIFIED through the normal dependency path. The risk was stated to the user before the decision — that accepting ahead of B4-07 is an explicit out-of-order call, and that three review rounds had run but none of them was the human gate. The user accepted on that basis. No additional conditions or reasoning were given, and none is invented here.

Scope of the decision, deliberately narrow:

- It accepts **B5-05 only**. It does not accept or advance B2, B3 or B4, does not alter B4-07's own gate or criteria, and does not authorize UI work beyond ADR-011's existing staged exception.
- It does not resolve the three questions put to the user at the gate, which stay open: whether ADR-012's three-ledger debt should be tasked for unification now, whether one delivery cursor per scope suffices for B6-05 and B5-07, and who clears the `tests/UI-0.md` format-gate warning. Acceptance is not to be read as a decision on any of them.
- Evidence basis: lint 0/0 on 107 files, typecheck clean, `pnpm test` 225/225, memory tests 37/37, schema version 22. Fourteen defects were found and fixed across three review rounds, each with a regression test proven to fail against its own pre-fix code.

Known limits carried into acceptance, not closed by it: review rounds one and two attributed scope by file mtime because no git history existed at the time (baseline `a26fb48` was committed later the same day); all three rounds were model reviewers, two of them the implementer's own family; and nothing has reviewed how memory events will interact with the B6-05 transport, which does not yet exist.

Consequence: B5-06 becomes dependency-eligible. Accepting B5-05 does not by itself authorize starting it.

### ADR-014 — working context is a generated snapshot, not a fifth memory store (accepted 2026-12-29)

**Context.** The product documents describe five memory scopes, the fifth being "working context". Read literally that suggests another editable store. B5-07 had to decide what working context actually is.

**Decision.** A context pack is a **generated, versioned snapshot** of which approved knowledge was placed in front of one task at one instant, with the reason for each inclusion and an explicit record of every exclusion. It has no edit path: reassembling produces a new pack and never changes an old one, and the pack tables are immutable by trigger. Its candidate set comes from `memory.effective`, so a pack can hold nothing that is not approved, in effect and in scope. An item stores a memory reference and a body digest, never body text.

**Why not an editable context store.** An editable working context would be a second place where knowledge could be changed without passing the memory lifecycle — exactly the "newly proposed memory is not approved knowledge" boundary the foundation exists to hold. Storing body text in the pack would also defeat recorded deletion: forgetting a memory would leave a readable copy behind.

**Consequences.**

- Nothing is dropped silently. Budget exhaustion, the item limit, an unresolved conflict and an unreadable body are each recorded as an omission with a reason, which is what makes a pack auditable rather than merely plausible.
- **Equal-authority competing claims omit every side.** The service does not pick a winner. A pack that would have had to choose instead reports that a human must resolve it. This is deliberately more conservative than a ranking ladder, and it means a conflicted subject contributes nothing until resolved.
- Because the pack holds only a pointer, a forgotten memory leaves a pack whose body reads null. That is reported by `context.contents` and `context.verify`, not hidden.
- Ranking is deterministic and fully tie-broken, so two assemblies over unchanged knowledge produce the same digest. Relevance never outranks authority; a query reorders within authority and never filters applicable knowledge out.
- Accepted debt: ranking is untuned, and semantic conflict detection is still only "same subject at equal authority" — two memories that disagree while naming different subjects are not detected as a conflict.

### ADR-015 — specifications are native delta records; OpenSpec is not installed (accepted 2026-12-29)

**Context.** B5-08 called for "OpenSpec delta spec mapping/versioning and a lightweight contract fallback". OSS-09 recorded OpenSpec (MIT) as a desk evaluation.

**Decision.** Adopt OpenSpec's **model** — a change proposal separate from an accepted spec, carrying deltas against it — implemented natively in Flock's existing SQLite store with **zero dependencies**. OpenSpec itself is not installed. A spec starts empty at version 0 and changes only through a proposal a human decides on; accepting appends a new immutable version.

**Why not install it.** Installing would add a dependency and a second toolchain for state Flock already owns, and the brief forbids a second authoritative store or a parallel scheduler without a justified decision. The model is the valuable part; the implementation is thirty tables' worth of machinery Flock already has.

**Consequences.**

- No evaluation of OpenSpec's own CLI ergonomics, its Markdown format or its agent integrations was performed. Those remain unknown and are not claimed.
- A requirement references an acceptance contract and a check by id. It never stores a check definition, so B2/B3's verification records stay the single source of truth for what a check is and whether it passed.
- Acceptance binds to the proposal digest and is applied to the current head with each delta's expected requirement digest rechecked, so a stale proposal is refused rather than silently reapplied. The refused proposal stays `proposed`, not half-applied.
- Accepted debt: a stale proposal must be re-proposed by hand. There is no rebase, and no detection of two proposals that conflict before either is decided.

### ADR-016 — both candidate tools evaluated against running processes; neither adopted as a dependency (accepted 2026-12-29)

**Context.** ADR-015 and the B5-06 receipt recorded design decisions taken from desk evaluations, with the tools' real behaviour explicitly marked unknown. On user instruction both were then installed and run. This ADR records what changed as a result.

**Decision.** Keep both decisions — OpenSpec's model adopted natively, Funes behind a replaceable adapter — and **add neither as a dependency**. Nothing was added to the Flock workspace by the evaluation.

**What the evaluation changed.**

- **It confirmed ADR-015's central claim by measurement.** Two OpenSpec proposals authored against the same requirement text, archived in sequence, resulted in the second silently overwriting the first — last writer wins, no conflict, no warning. Flock's B5-08 refuses this as `stale_revision`. The design decision was argued in ADR-015 and is now demonstrated.
- **It confirmed why the Funes seam is worth having.** A query sharing no terms with the indexed passage recalled it correctly. That is the documented limitation of Flock's FTS5 search, and it is the only capability an external evidence index adds.
- **It corrected two desk-evaluation errors**, both of which only an install could reveal: **both tools have telemetry enabled by default**, and both write a persistent anonymous identifier outside the project — `~/.funes/install-id` and `~/.config/openspec/config.json` — **before any opt-out can apply**. The OSS-08 record previously stated no telemetry was observed in Funes. That was wrong and is corrected in place.
- **It measured a footprint the desk read understated by an order of magnitude**: Funes is 194 MB of binary plus ~711 MB of downloaded models, ~905 MB before indexing anything, against a desk estimate that discussed only a ~250 MB index.
- **It found one genuine gap in Flock's spec model**: OpenSpec requirements carry named `WHEN`/`THEN` scenarios. Flock's requirements carry a statement and a reference to the check that proves them, but never state the expected behaviour. This is a schema addition to `spec_requirements`, not a reason to take a dependency; it was **not implemented in that change** and was closed separately by migration 26 on 2026-12-29.

**Consequences.**

- Recall quality at realistic scale is still unknown. Only synthetic sanitized traces were indexed, because Funes' own docs state the local memory is not a publication boundary and indexing stores sessions "as written, credentials included". Six chunks is a functional check, not a benchmark, and this limit is deliberate rather than provisional.
- Any future Funes deployment must set `FUNES_HOME` per project and both telemetry opt-outs from the first run, and must never index a real transcript.
- The adapter depends on a **text** contract: `funes recall` has no JSON output. A format change is a silent parse failure, mitigated by skipping unparsable lines and by tests that pin the format verbatim, but not eliminated.
- ~~The scenarios gap is recorded and unowned.~~ **Closed 2026-12-29** by migration 26, on user instruction: `spec_requirement_scenarios` and `spec_change_delta_scenarios`, named `WHEN`/`THEN` on both the accepted and the proposal side, covered by the requirement and change digests. The same migration adds the requirement↔memory motivation link. This does not change ADR-015 or ADR-016: OpenSpec is still not installed and still not a dependency — a gap its behaviour exposed was closed natively, which is exactly the use the evaluation was for.

**ADR-011 second timing addendum (2026-12-29, user approved):** The user approved building UI-2 screens and reusable components now, disabling backend-dependent actions until Claude exposes the commands, integrating the real backend once available, and performing remaining manual QA together after integration. This supersedes the preceding timing rule only for UI-2 presentation implementation. No backend task/phase acceptance, no fake records or approval, no live dispatch, no production state, no release, no waived QA. UI-3 onward remains gated.

### ADR-017 — the Conductor is advised, never decided, by a model; context is a shared service no component bypasses (accepted 2026-12-30)

**Status: accepted by the user on 2026-12-30**, as written, with implementation of B5-11 through B5-18 authorized in dependency order; B5-19 (live model wiring) and B5-20 (held-out evaluation) remain blocked. Acceptance of this ADR is not acceptance of any implementation: each row still needs its own evidence and review. This ADR records a design the user asked for on 2026-12-30 — "a smart Conductor from the get go… keep memory as a context, separate; anybody should be able to access that, Conductor and agents". It is not a claim that any of it works.

**Context.** The Conductor today (B2-06, B4-08) routes a goal by lexical overlap of its wording against open Sessions. It reads no code, no memory, no spec, no run history, and consults no model. That is a deliberate safety floor and it is also, on its own, not useful enough: two differently phrased goals about the same work are not matched, no role or plan is suggested, and nothing is learned from what the project already knows. The product intent is a Conductor that behaves like a scrum master over a team of role agents — PM, tech lead, backend, design, QA, reviewer — and that understands the project and each Session.

**Decision, in three parts.**

**1. Three layers, strictly ordered by authority.** The deterministic floor decides; a model advises; a human confirms. Concretely: `classifyGoal` and `validatePlan` keep every decision they hold today. An advisor produces a **validated suggestion envelope** — a restated intent, routing evidence, a suggested template and roles, a draft plan, draft acceptance criteria, clarifying questions — which is parsed, schema-checked and authority-checked before it can reach any product record. `conductor.confirm` remains the only path that creates anything.

**2. The monotonicity law: an advisor may only make the system more cautious.** This is the load-bearing rule of the whole design, and it is stated as an invariant rather than a guideline because it is the one property that makes a model safe to put in this position.

- It may turn `create` into `conflict`. It may **never** turn `conflict` into `attach`.
- It may add a risk or a clarifying question. It may never remove one the floor produced.
- It may narrow proposed scope. It may never widen it, and `coversScope` still refuses anything outside authorized scope.
- It may lower a fanout or a budget. It may never raise one.
- It may mark a goal as needing a human. It may never mark one as not needing a human.

Everything an advisor returns passes through a reducer that enforces this by construction: the result is the **more cautious** of the floor's answer and the advisor's, never the advisor's alone. The property is testable over generated suggestion sets, including adversarial ones, which is why it is a law here and not a prompt instruction. **A prompt is not an enforcement mechanism**; the trust model already says model output never grants permission.

**3. Context is a shared service, and no component reads memory directly.** This is the user's "separate, anybody can access it" requirement, implemented as a boundary rather than a convenience.

- **Memory (B5-05) stays the sole authority** on what is known: propose → decide, scoped, versioned, superseded, revoked. Unchanged by this ADR.
- **`memory.effective` stays the only selection path**, so candidate, rejected, superseded, revoked, expired and out-of-project knowledge is excluded by construction and not by a caller remembering to filter.
- **`context.assemble` becomes the single read surface for every consumer**, not a Conductor-owned helper. Its subject generalizes from a task to a `consumer` — `{kind: conductor | assignment | verifier | reviewer | client, id, role}`. The Conductor's intake, an agent's assignment, the verifier, a reviewer and a future UI all get context the same way, through the same authority ladder, with the same recorded omissions.
- **Agents never receive raw memory.** They receive a pack of references and body digests, as ADR-014 already requires, so a forgotten memory leaves no readable copy behind in an agent's context.
- A consumer's scope decides what it may see. Cross-project still needs explicit approval. A consumer outside scope receives nothing and is **told** it received nothing, rather than being handed a silently narrowed pack.

**Why "anybody can access it" and "nothing bypasses it" are the same decision.** A shared context service is only safe because it is the _only_ door: one audited path, one omission record, one authority ladder, one place where scope is enforced. If any component could also read memory directly, the guarantees the pack makes about what an agent saw would be unfalsifiable. Opening the door widely and nailing the other doors shut are a single move.

**Why not let the model route.** Attaching a goal to the wrong Session silently mixes unrelated work, and the mistake surfaces much later as a confused plan or a wrong scope. The floor's failure mode is a missed match, which a person sees immediately as a duplicate Session and can fix. The model's failure mode is a confident wrong merge. Preferring the recoverable failure is the whole argument.

**Why not wait for native dispatch.** B2-08, B2-10, B4-03 and B4-07 are BLOCKED on native dispatch, so a live model cannot be verified today. Most of this design needs no model at all: the shared context surface, the Conductor's situational projection, the advisor port and its deterministic fake, the monotonicity reducer, the role catalogue and the agent context handoff are all deterministic and independently testable. **Only the final live wiring is blocked**, and it is isolated in one task so the rest is not held hostage to it.

**Consequences, including the costs.**

- An advisor that can only add caution will sometimes ask a human about a goal a confident model would have routed correctly. That friction is accepted deliberately and is the price of the failure mode chosen above.
- Advisor output is non-deterministic, so proposals stop being reproducible from the goal text alone. Mitigation: the envelope records the prompt digest, the context pack digest, the model and effort, and every citation, so a proposal is _auditable_ even where it is not reproducible. Reproducibility is genuinely lost and is not claimed back.
- Generalizing the context subject touches `context_packs`, which is immutable by trigger, so it is an additive migration with existing task packs preserved, not a rewrite.
- Measuring whether the advisor is actually better than the floor needs a held-out set of real routing decisions judged by a human. Until that exists, **no quality claim may be made** — "smarter" is a design intent in this ADR, not a measured result.
- Accepted debt stated up front: no semantic conflict detection beyond same-subject-equal-authority (inherited from ADR-014); no learning loop (that is B7-01 and stays behind its own approval and holdout evaluation); no multi-process concurrency guarantees for context reads.

### ADR-018 — native dispatch is a pinned T3 workflow, consented by launch digest (2026-12-30, proposed)

Implements the B0-09 selection (T3 Workflows alone schedules) rather than launching threads directly over MCP as ADR-002's B2-01 refinement does: a direct thread launch would have no scheduler checkpoint. Flock installs one digest-pinned `flock-task` workflow whose only step is one supervised `T3.agent`. The provider adapter is used to check eligibility, read the thread and answer permission requests. Consent is the digest of the whole launch, prompt included.

Costs: T3 0.1.18 retries a failed agent turn once inside that step, so the bound is two provider turns, not one. Scope violations are detected after the run, not prevented; Supervised mode is the preventive boundary and there is no OS sandbox. Not accepted until an independent reviewer and the user decide.

**ADR-018 correction (2026-12-30).** Supervised mode is a boundary only when the agent does not load personal or repository permission rules (BUG-051). The Flock server now excludes all setting sources and outside MCP servers. There is still no OS sandbox.

### ADR-019 — live advice is one tool-less supervised turn outside the run tables (2026-12-30, proposed)

Implements B5-19 on the user's instruction to complete the Conductor; ADR-017's law is unchanged. Advice precedes any Session, and run records require one, so it has two append-only tables and reuses the scheduler adapter, provider gates and thread checks. Flock fills every envelope field but the suggestion. A permission request, a written file, an unexpected thread or a reply outside the schema discards the advice; nothing is repaired or retried. A suggested template and roles are returned for `conductor.staff`; no model-written task graph is accepted. Not evidence that advice helps: that is B5-20, which needs a human-judged held-out set.

### ADR-020 — Codex runs from a home Flock owns (2026-12-30, proposed)

Codex reads configuration, execpolicy rules, instructions and its sign-in from `CODEX_HOME`, so starting it from the person's own home would let their allow rules answer a permission request. The Flock server points the Codex instance at `<state>/t3/codex-home` with a configuration Flock writes: read-only sandbox, no web search, project documents, hooks, apps, plugins, memories, sub-agents or automatic approval review. A launch is refused if the file differs, if that home holds rules, instruction or hook files, if `/etc/codex` exists, or if the base commit has a `.codex` folder. The person signs in there once (`CODEX_HOME=<dir> codex login`); Flock never reads, copies or links a credential. Rollback: remove the `codex` provider instance and Codex is refused again. Limits: Codex may still discover skills under the person's home or the repository, which can add instructions but cannot approve anything; there is no OS sandbox beyond Codex's own; live behaviour of `approvalPolicy: untrusted` on Codex 0.180 is unverified.

Named agents are configuration only: versioned rows, revision-checked and replayed by idempotency key. The role must be in the Conductor's role catalogue and the provider instance and model must be reported by the running host; assignment needs a current plan task, Session membership, the same role and enough permission.

### ADR-021 — knowledge is composed into the payload at send time and recorded by reference (2026-12-30, proposed)

A named agent's launch is version 2. Its knowledge is chosen from approved, in-effect records, narrowest scope first (Session, the agent's own `agent` scope keyed by agent id, the role's, project, global), capped at 32 KiB. The launch and delivery records hold ids, revisions and digests, never bodies; the bodies are rendered when the payload is built, so a revocation or forgetting between consent and start changes the digest and refuses the start. The scheduler table keeps only a fingerprint of the input. Delivery state (recorded, sent, uncertain), the agent's own statement of use and independent verification stay separate. Limits: forgetting cannot erase what a provider already received or what T3 holds in its own database; a delivery shows what was sent, not that it was read or helped.

### ADR-022 — a team run is one bounded grant and a step function (2026-12-30, proposed)

The person approves a single digest over the plan revision, each task's agent and configuration, check contract and selected knowledge, the repair limit and timeout, and an explicit acknowledgement that the checks execute agent-written code without an OS sandbox. Within it `team.advance` performs one step per call; there is no daemon, second scheduler or agent loop, and permission requests are never answered for the person. Anything differing from the grant blocks. Readiness is derived, not stored: a task is verified only while its latest successful run's worktree passes the approved checks, its dependencies are verified at the heads it was built from and, for a reviewer, the verdict is accept. Dependents and repairs start from the verified or failed commit; writers must be ordered because nothing merges parallel branches. Release stays a separate decision. Messages are new records, not the B5-02 handoff, with its bounds (question 2000, answer 8000, depth 3, one day); they are delivered only at run boundaries, and text from a run whose knowledge was later withdrawn is held back.

### ADR-023 — the code map is derived; what is known about it is memory (2026-12-30, proposed)

Two stores, not three. `atlas_snapshots` holds a static scan (files, column-zero declarations, import specifiers) that can be dropped and rebuilt; the newest row is current and a single insert publishes it. Routes, journeys, traps and findings are memory records with `details.atlas`, so approval, revision, revocation, forgetting, history and delivery are the existing ones and there is no second knowledge store. Freshness is computed when read, from a digest of the declaration or file, never stored or re-pinned. No parser or graph dependency: `typescript` is a development dependency only, so the scan is lexical and says so (`coverage.unsupported` lists calls, data access, runtime reachability, what an agent read and other languages). Rollback: remove the commands; the table is derived data and the records remain ordinary memory.

### ADR-011 frontend testing timing addendum — 2026-12-30, user approved

The user explicitly deferred independent review for this iteration, requested self-review and authorized UI-3/4 frontend implementation until backend can be tested. This overrides the prior frontend start timing gates for this local test slice, without declaring UI-0..4 accepted or any backend gate passed. Keep production state/provider calls behind separate explicit scope and exact consent; do not merge the backend owner's dirty candidate. Committed backend exports may be pinned and capability-checked for test integration. Manual/native observations remain outstanding if not executed. UI-5+ phases retain their original approval/dependency requirements. Detailed slice contract and evidence: tests/UI-3-4.md.

### ADR-024 — the Conductor is an agent the person talks to (2026-12-31, accepted by the user)

User direction: "the conductor should be an agent… the single point of contact between the project agent and user"; a new Session starts by talking to it; it creates tickets shown as To do, In progress and Done, creates agents and coordinates them. Named provider: Claude. This replaces the PRD proposal that the Conductor be "mostly code with one model call", and the word-matching router stops being what the person meets. ADR-017 still holds: the model proposes, code validates, the person confirms; the Conductor writes no code, runs no check and approves nothing.

- One conversation per project, kept in an append-only log. Each message starts one bounded, supervised, read-only provider turn through the existing scheduler adapter; no second provider loop or scheduler.
- Pressing Send, with the provider and model named beside it, is the consent for that turn.
- The turn runs in an empty folder and uses no tool. It gets a project summary and may ask once for tracked files by path; code reads them and never reads secrets files. A tool request, a written file or an unexpected thread discards the turn.
- Proposed tickets become Sessions only on a click. Team, plan, checks and run consent for a ticket remain the existing commands and approvals.
- Memory is not part of this work (user: later).

**Addendum 2026-12-31 (CON-04).** For one ticket the Conductor may also propose the tasks, their roles and files, and the text of one check. This is the one piece of code it writes, and only as a proposal: the person reads it on the approval card, approval is theirs, and the digest they approve covers it. Code stores it outside the project and every worktree, runs it once on the untouched project (it must fail), records the plan, contracts, agents and grant with the existing commands, and the run advances only through `team.advance`. The check runs without an OS sandbox, as every protected check does. Proposals with paths outside the project, secrets files, unordered writers or invisible characters in the check are refused; a reviewer is added when none is proposed. Outcomes shown in the conversation come from team records, not from model text.


### ADR-025 — the Conductor runs and remembers (2027-01-01, proposed)

User direction, 2026-12-31 and 2027-01-01: "I don't want to be the blocker. I want conductor to conduct us, and then automatically", and "the conductor is not a noun it is a verb". Under ADR-024 the person met a chat assistant that drafted ticket suggestions and then stopped at four buttons — _Create ticket_, _Plan the team_, _Approve and start_, _Continue_ — with the last of those re-pressed until the work finished. Three of ADR-024's clauses are superseded here, explicitly rather than by contradiction:

- **"Proposed tickets become Sessions only on a click"** → superseded. A run creates its Sessions and staffs them before it stops, and stops once.
- **"the Conductor… approves nothing"** → superseded in part, and only in part. The Conductor still approves nothing: it sizes, specifies, derives and staffs, and then waits. What changed is that the **person** approves once instead of four times per ticket, over one digest covering everything that was prepared.
- **"Memory is not part of this work (user: later)"** → superseded. The person asked for it (CON-11 onward), so the Conductor reads the one memory door, writes what it explored, and records standing decisions stated in chat.

Everything else in ADR-024 stands: one conversation per project in an append-only log, one bounded supervised read-only provider turn per message, the empty folder, no tool, a written file or unexpected thread discarding the turn, and ADR-017's law that the model proposes and code validates.

**What the single consent covers.** One digest over the run: the ask as recorded, the envelope (template, roles, maximum tickets and team tasks, minutes, repairs), the PRD revision if the size called for one, every derived ticket with its goal and its acceptance criteria, every staffed plan with its tasks, roles, agents and write scopes, and every proposed check. Approving accepts `all`, or one `ticketId` at a time — the person asked for both. Anything differing from that digest blocks, exactly as ADR-022 requires of a team grant; the run's approval does not replace the per-grant approval underneath it, it is assembled from the same material so that one reading covers the lot. A run that is refused mid-flight stops with a reason and is never recorded as complete: blocked is not complete, and the stage machine has separate terminal states for each.

**Why the project folder is the boundary, and not a list the person types.** The person explicitly refused to enter maximum agent runs, maximum minutes and writable folders. Something must still bound the work, and the only bound that needs no typing and cannot be wrong is the one the project already has: its canonical registered root. Every write stays inside it, on a worktree branch, and nothing merges into the person's checkout. The product manager is fenced further, to `docs/prd`, by `pm_writes_outside_prd` in `validateRoleSelection` rather than by a prompt. Asking for work is consent to be **scoped**; the single approval is consent to **build**. Those two are separate because scoping writes a document and building writes the product.

**Why the budget is derived by code.** The Conductor reports `{ size, risk, category }` and no numbers at all. `sizeBudgets` — a declared table beside `roleCatalogue` and `templateCatalogue` — maps those three to the template, the ticket and task caps, the minutes, the repairs and whether the PRD stage runs. The reason is narrow and is the same reason ADR-017 gives for the advisor: a number a model names becomes a budget it chose for itself, and the failure is unbounded and invisible. A judgement it names is checkable, and the risk floor only ever raises — the Conductor may be more careful than the table asks and may not be less. What the approval card shows is therefore always a number from code, traceable to a row, which is why it can be shown without being re-justified each time.

**The event table, and why `auto` is the default.** The Conductor is not a process. It is rows: the conversation log, the run record, the typed run events, the situation snapshot. While a product manager works for ten minutes there is nothing of the Conductor running, so resting is free and needs no mechanism. It is stateful through **storage, not residency** — every turn reassembles its knowledge from durable records, which is also why it survives a restart, and why the advance loop had to leave the renderer (CON-16) before the single approval could mean anything: an approval that only holds while a window is open is not autopilot.

`events.ts` declares every event as `auto` or `think`. `auto` means code advances it and no model is called: `task_started`, `task_verified`, `check_passed`, `run_complete`, `lease_released`, `task_failed` while repairs remain, and `permission_requested`, which goes to the person and not through the Conductor at all. `think` is justified per event and there are five: `prd_ready`, `repair_exhausted`, `lease_conflict`, `design_ready` and `person_spoke`. Default `auto` is what keeps cost flat in the number of agents working — a run of eight tickets costs the same number of Conductor turns as a run of one, plus the handovers. A test asserts it rather than the prose: driving a run three times starts no Conductor turn.

**Why learning is split by evidence.** Exploration produces two different kinds of claim and treating them alike is what makes a knowledge store untrustworthy. A finding anchored to real source — path, symbol, line and digest — becomes an approved `observed_fact` at project scope without a click, because it is checkable and `assessEntry` marks it `NEEDS RECHECKING` the moment the digest moves. An interpretation ("this is how auth works") stays a `candidate` `inference`, delivered to agents and labelled unverified, and repeated use never promotes it. A standing decision the person states in chat is the one kind that outranks both, so it is the one kind held to the strictest test: code keeps only a decision whose `quote` is found in what the person actually wrote. There is no weaker form of "the person decided this" — an unanchored claim is dropped, not stored as a candidate, because a `user_decision` the person did not make would outrank every observed fact in the project.

**Why the cross-project index carries no bodies.** `memory.effective` excludes other projects by construction and that is the property B5-05 was verified on; it is unchanged, and a test asserts it. `memory.index` is a separate statement returning `{ projectId, memoryId, kind, title, summary, confidence }` for approved entries elsewhere — no `body_digest` in the SELECT, and a digest is all the row holds in any case, the text living behind `readBody`. That lets the Conductor say "you solved this in Captions, shall I bring it over" without anything crossing a project line, and `conductor.pull` performs the crossing on the person's yes: a **candidate** copy, `verified` downgraded to `reported`, provenance naming `<fromProjectId>/<memoryId>` ahead of the original's own sources. The rule that only a `conductor` consumer may read the index lives in the domain and not in the command layer, because a worker agent's context pack is assembled through the same door and a rule enforced one caller up is a rule the next caller forgets. Worker agents stay project-fenced.

**Why one Conductor with two surfaces, not two agents.** The person asked for it in the dock and inside a Session. Two agents would mean two conversations, two memories and two authorities over the same work, and the second one would know less. Instead there is one conversation log keyed by project, with session-scoped turns recorded against their `seshId`; the dock and the Session reach the same Conductor with the same memory, and the only difference is what is placed in front of it. Asking inside a Session is read-only by construction: the answer is assembled from run records, team projections, handoffs, receipts and leases, it names its blind spots rather than filling them, and it cannot reach the files. A request to *change* something inside a Session re-enters the run path and its envelope. There is no side door that skips the approval because the request arrived in a Session rather than the dock.

**Consequences, including the costs.**

- The person approves less often and therefore reads more at once. The digest is larger than any of the four it replaces, and a person who skims it consents to more than they read. Mitigation is narration (CON-17), which is built from records and never from model text, so the account of what happened is checkable afterwards; it is not a substitute for reading the card.
- A derived budget will sometimes be wrong in the safe direction — a large piece of work sized medium gets fewer tickets than it needs and stops, which costs a second run. The opposite error, a model naming its own generous bound, is the one the table exists to prevent.
- Approved `observed_fact` without a click means a wrong anchored finding enters knowledge unreviewed. It is bounded by being checkable: the anchor names a path, a symbol, a line and a digest, and a reader can refute it in one look. Interpretations, which cannot be refuted that cheaply, stay candidates.
- `conductor.pull` is a command and not a conversation. The Conductor can offer in words; nothing takes the person's "yes" and performs the pull, so they run it themselves. The index is read unpaged at 100 entries and is not ranked by relevance, so with many projects it is a list rather than a suggestion.
- The event table is a declaration the driver does not yet consult, and nothing emits the named events; the driver advances runs and the run records what it did. The table is the intended shape, not a measured one.
- **No model has run any of this.** Every claim above is from code and tests. There is no evidence about how often a real product manager clears `parsePrd` on the first attempt, whether a real Conductor sizes sensibly, or whether a real run reaches a checked result unattended. The end-to-end exercise belongs on a disposable practice repository under the UIR-18 live-provider gate, and is not claimed.
- Not accepted until that run happens and an independent reviewer and the user decide. `conductor.run.answer` does not exist, so a run that stops with a question has no command to answer it. No screen calls `conductor.run.*` yet: the dock still drives the per-stage commands from CON-01..04, so nothing a person can see has changed.
