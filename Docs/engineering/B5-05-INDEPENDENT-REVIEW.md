# B5-05 independent review

Reviewed 2026-12-29 against the local Flock checkout. This is a separate review of the implemented memory candidate, not an implementation change. **Outcome: CHANGES REQUESTED. B5-05 is not accepted and stays IMPLEMENTED_UNVERIFIED.** All ten defects were fixed on the same day, and acceptance case 10 was subsequently satisfied by the memory event ledger (ADR-012); see "Resolution" at the end. The task still needs a human reviewer gate, and **this review does not cover the event ledger, which was written after it.**

## How independence was obtained, and its limit

AGENTS.md treats reviewer independence as a policy boundary, not a role the implementing session may also claim. Two reviewers were run read-only against the candidate without being shown the implementing session's reasoning: one for correctness and security, one for evidence and policy compliance. Every finding either reviewer reported was then reproduced independently against real persisted SQLite state and real object files before being recorded here; one reported finding was found to have a flaky reproduction and was re-established deterministically (BUG-031).

**The honest limit:** both reviewers are instances of the same model family as the implementer, run inside the same session. That is stronger than self-review — they had no access to the implementer's intent, and they re-ran and re-derived the evidence rather than reading the receipt — but it is **not** human review, and it is not the reviewer-independence boundary AGENTS.md ultimately requires. It does not by itself satisfy the B5-05 reviewer gate.

As in the B2 review, Git reports no commits and all project files as untracked, so there is no reviewable implementation diff. Scope attribution below rests on file modification times, not history. That is a pre-existing repository condition, not one B5-05 created, but it structurally weakens the "independently verify the current candidate" requirement for every task in this repository.

## What was verified and held

- **All five claimed command results reproduced exactly**, re-run by the reviewer rather than read from the receipt: `pnpm lint` 0 warnings / 0 errors over 107 files; `pnpm typecheck` clean; `pnpm test` 205 pass / 0 fail / 0 skipped; `node --test tests/memory.test.ts` 17 pass; `pnpm format:check` one warning, `tests/UI-0.md` only. No headline number was overstated.
- **The headless CLI walkthrough reproduced end to end** in a fresh private state directory, including every typed refusal (`stale_revision` on a wrong digest, `already_decided` on a second decision, `unsupported` on promote, `not_found` from a foreign project).
- **Scope and ownership are clean.** File modification times split cleanly into the Codex UI-0 window and the B5-05 window; no `apps/desktop/**`, `tests/UI-0.md` or `Docs/design/**` file was touched by this task, matching its claim to have left Codex's files alone including the Prettier warning. No global Claude or Codex configuration, no provider storage, no other project, no `.claude/` or `.agents/` change.
- **Zero dependencies added.** `pnpm-lock.yaml` is unmodified; the only `package.json` change registers the new test file. No `funes`, `openspec` or `brain-oss` string appears anywhere in the manifest or lockfile.
- **Open-source records check out.** All three pinned commits exist with the recorded dates, licences and metadata, and the quoted upstream text was verified verbatim at the pin. No upstream-behaviour claim is asserted as executed fact; both records state plainly that nothing was installed and no upstream test was run.
- **Documentation is internally consistent** and `AGENTS.md` and `CLAUDE.md` are byte-identical.
- **Scope isolation holds** under adversarial probing: cross-project, Sesh-versus-Sesh within one project, and role-versus-role are all refused as `not_found`, and the schema CHECK makes a cross-kind coordinate collision unconstructible.
- **Approval binding holds.** The digest preimage is positionally unambiguous, a revision always returns to `candidate`, and a decision requires both the exact digest and that the revision is current.
- **Stored content is inert.** No authorization or control-flow path reads memory content.
- **The tests are not padding.** Every assertion checked reads real persisted state or the real object directory; none is vacuous, and none asserts on mock data.

## Blocking findings

Four defects block acceptance. All are recorded with reproduction, expected/actual, scope, root cause and the needed regression test in `BUGS.md`; none is fixed.

1. **BUG-025 — state and audit history diverge.** The collateral revocation in `forget` bypasses the single state-writing path, so `get()` reports `revoked` while `history()` ends at `superseded`, with a stale actor and timestamp. This breaks the task's own "never erase failure history" invariant. No test covered the path, which is why the suite was green.
2. **BUG-026 — data loss window in `forget`.** Body objects are unlinked inside the transaction, before `COMMIT`. A commit failure restores the rows and leaves them pointing at an unlinked object, permanently.
3. **BUG-032 — restored stores can serve unrecoverable knowledge.** `backupStore` snapshots only SQLite; memory bodies are not included, and the case-9 test concealed this by reusing the live objects directory. A restore onto a clean host returns approved memory whose `render()` fails `Artifact object is missing`.
4. **BUG-031 — a documented guarantee is false.** Authority ordering and conflict surfacing are page-local: a `user_decision` can be absent from the first page, and with 118 effective entries two conflicting `rule` entries were reported as **zero** conflict groups. `MEMORY.md` claims conflicts are surfaced rather than silently resolved; past 100 entries by id, they are not.

## Blocking evidence findings

These concern the honesty of the receipt rather than the code, and are corrected in this change.

5. **Acceptance case 10 was silently redefined.** The required case is transactional consistency between memory transitions and **events**. Memory emits no domain events at all — `packages/store/src/events.ts` accepts only `sesh.registered | sesh.canceled | sesh.reopened`, and the only "event" in the memory module is a provenance _source kind_. The receipt rewrote the requirement as "transitions and history" and tested only rollback across the memory tables. Per AGENTS.md a pass may not rest on a weakened check: **case 10 is recorded as UNMET**, not satisfied.
6. **Acceptance case 8 was overstated.** The test closes and reopens a database handle in one process; there is no `spawnSync` in `tests/memory.test.ts`. Genuine cross-process persistence was separately demonstrated through the CLI, and `tests/backend-slice.test.ts` does spawn real processes, so the capability is real — but the mapping claimed more than the named test proves. **Recorded as partially met.**

## Non-blocking findings

Case 11 is near-vacuous because `promote` refuses every caller (the unauthorized-actor ordering is still proven). Case 13 is partly tautological, rescued by its literal field assertions. Case 6 proves stale, not concurrent, writes. Case 7's role validation rejects only an empty role, as there is no role registry. Case 9's migration leg starts from a hand-frozen version-1 schema rather than version 18. Test 15 proves inertness against an injected restrictive policy while the shipped CLI injects a permit-all policy for the local user — honest in intent, but neither the receipt nor `MEMORY.md` said so plainly, which is now corrected. `Docs/engineering/API-CONTRACT.md` described `memory.decide` as taking `expectedRevision` when it reads `revision`; corrected. The `SESSION-LOG.md` scope list omitted the documentation files the task also changed; corrected. The OSS records deviate cosmetically from the template's field order. BUG-027, BUG-028, BUG-029, BUG-030, BUG-033 and BUG-034 are recorded as non-blocking but real.

## Required before B5-05 can be accepted

1. Fix BUG-025, BUG-026, BUG-031 and BUG-032, each with the regression test named in its bug record.
2. Either implement memory transitions against the domain event journal or keep acceptance case 10 recorded as unmet, with the user deciding whether the task may be accepted with that gap. **Resolved 2026-12-29:** the user directed that memory emit domain events. Finding 5 is closed — see the addendum below.
3. Give case 8 a spawned-process assertion, or leave the corrected wording.
4. Decide BUG-027 through BUG-034: fix, or record each as an accepted limitation.
5. A human reviewer gate, which this review does not replace, and resolution of the still-unmet B4-07 dependency.

## Resolution — 2026-12-29

The four blocking defects are fixed, on user instruction, each with a regression test **proven to fail against the pre-fix code**: the fix was reverted in isolation, only that test was re-run and observed to fail, and the fix was then restored. A regression test that passes both before and after proves nothing, so this step was not skipped.

- **BUG-025** — `writeState` is now the one path that changes state, and it always appends a transition. The collateral revocation when a superseding memory is forgotten goes through it, attributed to the deleting actor at the deletion time. `get()` and `history()` can no longer disagree.
- **BUG-026** — `remove()` reports orphaned body digests instead of unlinking them; `forget()` discards only after `records.transaction` returns. The regression test forces a `COMMIT` failure and asserts the body survives and the record is still readable.
- **BUG-031** — authority is ranked in SQL by a `CASE` over `kind`; ordering is `authority DESC, effective_from DESC, id DESC` across the whole scope with a keyset row-value cursor, and `conflicts()` pages through every entry in effect. The guarantee documented in `MEMORY.md` is now true, and that document has been corrected accordingly.
- **BUG-032** — `backupMemoryBodies` and `restoreMemoryBodies` make a memory backup complete, and the new `memory.verify` command reports records whose body cannot be read, so an incomplete restore announces itself instead of surfacing at render time.

Recheck after the fixes: `pnpm lint` 0 warnings / 0 errors, `pnpm typecheck` clean, `pnpm test` 209 pass / 0 fail, memory tests 21/21 (17 acceptance plus 4 regression). The original external probes for BUG-025 and BUG-031 no longer reproduce; the BUG-027 probe still does, as expected.

One full-suite run before the recheck failed in `tests/build.test.ts:140`, which waits a fixed 50 ms for a spawned process to exit. Five runs of that file alone then passed. It has no reference to memory, so B5-05 did not cause it; it is recorded as the pre-existing flake BUG-035 rather than discarded as a bad run.

### The six non-blocking defects, also fixed

On further user instruction the remaining six were fixed on the same terms, each with a regression test proven to fail against its pre-fix code.

- **BUG-027** — memory timestamps are one canonical second-precision UTC form; fractional seconds are refused, so the TEXT comparison the effective-knowledge query depends on agrees with chronological order.
- **BUG-028** — the window is validated against the resolved `effectiveFrom`, so an entry that could never be in effect, or one with a zero-length window, is refused.
- **BUG-029** — a revision's digest is recomputed from the row and its provenance on every read. A tampered row is refused rather than served, and `decide()` cannot bind to one. Altered provenance invalidates the revision too.
- **BUG-030** — migration 20 adds `memory_state_no_delete`, appended rather than edited into migration 19. Schema version is now 20.
- **BUG-033** — the store's transaction is reentrant, record assembly runs inside it, and `get()`/`history()` wrap scope check and assembly in one snapshot. Writing this test exposed that the first attempt covered only `effective()`, while `get()` still assembled from four unwrapped calls; that gap was then closed. The test pins the mechanism, since a real concurrent reader cannot be raced deterministically in one process.
- **BUG-034** — `discard()` validates the digest before unlinking and `body_digest` is validated on read. Honest qualification: the column CHECK already refused a non-digest on insert and update, so the traversal was never reachable through SQL; this is defence in depth and the test asserts the guard directly rather than staging an unreachable attack.

Recheck after all ten fixes: `pnpm lint` 0 warnings / 0 errors, `pnpm typecheck` clean, `pnpm test` **215 pass / 0 fail**, memory tests 27/27. The external probes for BUG-025, BUG-027, BUG-029 and BUG-031 no longer reproduce.

**Still required before acceptance:** the unmet B4-07 dependency stands; and a human reviewer gate is still outstanding, which this review does not replace. The pre-existing flake BUG-035 in `tests/build.test.ts` is also open and owned by B3.

## Addendum — finding 5 closed by the memory event ledger (2026-12-29)

Written after this review, on the user's instruction, and therefore **not itself independently reviewed**. Reviewer finding 5 was correct: acceptance case 10 had been silently redefined from "transitions and events" to "transitions and history", and the receipt has been corrected rather than argued with.

What was built: migration 21 adds `memory_events` and `memory_event_outbox`; `writeState` — the single path that changes memory state — appends exactly one event per transition inside the caller's transaction, and `remove()` emits `memory.forgotten`. Three commands read and acknowledge the ledger. The decision to keep a separate ledger instead of widening `domain_events` is recorded in ADR-012 with its reasoning and its accepted consequence: Flock now has three event ledgers with no total order across them.

What the tests prove, and what they do not: six new tests cover one-event-per-transition with type and attribution matched against `memory_transitions`, the forgotten event outliving its record, immutability and cross-project isolation, once-only outbox delivery with scope-authorized acknowledgement, and cursor paging. All six were confirmed to fail against the pre-event code by disabling emission in `writeState` alone. The transactional-consistency test exercises refusal at three layers (stale digest, unauthorized actor, foreign scope) plus an explicit rollback. It does **not** test a process crash mid-transaction, concurrent writers racing on the ledger, or recovery of an outbox consumer that acknowledges and then fails — those remain unexercised. Case 10 is recorded as met on the evidence actually produced, not beyond it.

## Second independent review — the event ledger (2026-12-29)

Two read-only reviewers audited the event ledger, neither given the implementing session's reasoning. **Outcome: CHANGES REQUESTED, one blocking.** Every finding below was reproduced independently before being accepted.

**Blocking: BUG-036.** `pendingEvents` took a store-wide page and filtered by scope _after_ `LIMIT`, so a scope-restricted consumer with more than one page of unreadable events ahead of it was starved permanently — an empty page while its own events sat undelivered, and no way to clear the head, because acknowledging foreign events is correctly refused. Reproduced at 121 events: `pendingEvents(100)` → 0 with its own event at sequence 121. This defeated the delivery guarantee ADR-012 claims, so acceptance case 10's delivery leg was not actually met by the first implementation.

Also found and fixed: **BUG-037** (an event could be replaced on its `(memory_id, transition_sequence)` key with no trigger firing, immutability resting on an incidental outbox foreign key rather than the stated guard), **BUG-038** (acknowledgement distinguished unreadable from nonexistent, an existence oracle across scope boundaries) and **BUG-039** (ADR-012 claimed a uniqueness guarantee the schema did not enforce for deletion events, because SQLite treats NULLs as distinct in a UNIQUE index). Two further ADR inaccuracies were corrected rather than argued with: the ledger begins at migration 21, so it is not a complete history on an upgraded store, and each scope's outbox carries one delivery cursor and so supports one consumer.

**Three stale records of mine were caught and corrected:** the receipt said "fourteen headless commands" when there are eighteen, and the receipt and `MEMORY.md` still cited migration 19 and `schemaVersion 19` for a store that now reports 22. A receipt recording a schema version two migrations behind is stale evidence, not a typo.

Test quality findings, all accepted: the 10e acknowledgement case asserted on an actor unauthorized in _every_ scope, so it would have passed with per-event scope filtering deleted entirely; `assert.equal(event.schemaVersion, 1)` could not fail because the mapper hardcoded the value instead of reading the column, unlike the Sesh mapper; `Object.hasOwn(forgotten, "content")` could not fail because `MemoryEvent` has no such field; and three refusals used a bare `assert.throws` that a `TypeError` would satisfy. All four are fixed, and `writeState` now asserts it is inside a transaction rather than relying on the convention that every caller opens one.

**What the reviewers confirmed held:** transactional consistency (one `setState` caller, one `remove()` caller, both inside `records.transaction`, no path producing a transition without an event or the reverse); `remove()` ordering against `memory_state_no_delete`; no cross-scope cascade through `superseded_by`; `insertEvent`'s binding and the `IS ?` scope filter; cursor paging with no gap, repeat or missed row; the four scope CHECKs jointly complete; full use of `memory_events_scope_sequence`; privacy — every surviving column after a `forget` dumped and no title, summary, body, body digest or revision digest retained; migration 21 strictly additive with no earlier frozen evidence invalidated; and ADR-012's SQLite `ALTER TABLE` claim, verified directly and if anything understated. All five claimed command results reproduced, and the falsification claim reproduced exactly at 27 pass / 6 fail — one reviewer caught that pnpm's `node_modules/@flock/store` symlink initially resolved back into the real repository, giving a false green, and rewired its copy before trusting the number.

**Limits, stated by the reviewers and not resolved:** no git history exists, so scope attribution rests on file mtimes, which weakens "independently verify the current candidate" for every task in this repository; both reviewers are the same model family as the implementer, so **this is not the human reviewer gate**; concurrency was tested single-process only, so two writers contending for the new tables is unverified; a mid-transaction process kill and consumer-crash recovery remain unexercised; and one reviewer did not run the full integration suite.

## Third-party QA — Codex (2026-12-29)

Requested from Codex specifically because it is a **different model family** from the implementer and from both earlier reviewers, who each declared that shared lineage as a limit on their own independence. Read-only on the repository; Codex disclosed writing a temporary hook and script into the working directory during crash-probe setup and restoring `packages/store/src/memory.ts` byte-for-byte, which was verified — `git status --short` and `git diff` are empty and the memory tests pass 37/37.

**Finding accepted, reproduced:** the receipt claimed disabling event emission turns six tests red; it turns **ten** red (27 pass / 10 fail). The six figure predated the BUG-036..038 tests and was not re-measured when the total went from 33 to 37. Corrected, with the original claim preserved and attributed. Codex's accompanying breakdown dispute is a classification difference, not an arithmetic error — thirteen tests carry the BUG- prefix — but the row was ambiguous and now names the range.

**Gaps closed that neither earlier reviewer covered:** 24 concurrent CLI writers produced 24 consistent states, transitions, events and outbox rows with sequences 1-24 and no duplicate transition keys; a SIGKILL between the writes and the commit left nothing behind on reopen; immutability held against UPDATE, DELETE and INSERT OR REPLACE on all three unique keys with foreign keys both on and off; a post-`forget` dump of every column retained none of the proposal's content or digests; and consumer recovery was characterised rather than assumed — an acknowledged event is not redelivered by `pendingEvents`, but `memory.events` and `memory_transitions` still hold it.

**Also established:** the repository is no longer an unborn branch. The user committed baseline `a26fb48` on 2026-12-29, so a tracked tree now exists and later reviews can diff; the two earlier reviews attributed scope by file mtime because no history existed at the time, and that is not re-done here.

**Codex's stated limits:** the concurrency run did not hold a lock to the 5-second `busy_timeout`, and the schema-20 upgrade was simulated by stripping migration 21-22 objects from a current schema rather than replaying an archived schema-20 file. **This is still not the human reviewer gate.**

## Human reviewer gate — CLOSED, accepted (2026-12-29)

The user reviewed the candidate and **accepted B5-05**; the task moves to VERIFIED. See ADR-013 for the decision and its deliberately narrow scope.

This closes the gate that none of the three model review rounds could close. Accepted with dependency B4-07 still BLOCKED, an explicit out-of-order decision taken after the risk was stated. The three questions put to the user at the gate were not answered and remain open; acceptance does not resolve them.

The findings above stand as written. Nothing in this section revises an earlier round's outcome: rounds one and two did request changes, and those requests were real.
