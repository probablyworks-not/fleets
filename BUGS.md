# Bugs — actual Pods defects

Eight B2 runtime defects were reproduced and have implementation fixes with regression coverage, pending independent review; B1 tooling regressions are recorded below. Do not invent bugs from design risks or historic project complaints. Those are in Docs/engineering/RISKS.md and PILOT-MATRIX.md. File actual bugs here with sequential BUG IDs and link task ID. A closed issue requires reproducible evidence/test and exact candidate; if not reproducible mark Investigating or Unverified.

## Open

## Investigating / Blocked

None recorded.

## Resolved

None recorded beyond the B1 regressions and the B2 defects below.

## B2 independent-review defects, implementation fixed 2026-12-28

- BUG-016 — Concurrent scheduler reconciliation could dispatch one run key twice. S1 integrity, B2-02. The review reproduction and evidence are in [B2 independent review](Docs/engineering/B2-INDEPENDENT-REVIEW.md#bug-016--concurrent-scheduler-reconciliation-dispatches-twice-s1-integrity). Fix: durable epoch/claim compare-and-set around safe redispatch; only the winner may dispatch. Regression: `concurrent reconciliations share one safe redispatch claim` and B2-10 `concurrent absence probes produce one scheduler redispatch`. Status: fixed by implementer, tests pass, pending independent review.
- BUG-017 — Concurrent action reconciliation could perform a retry effect twice. S1 security/integrity, B2-03. Review evidence: [B2 independent review](Docs/engineering/B2-INDEPENDENT-REVIEW.md#bug-017--concurrent-external-action-reconciliation-repeats-an-effect-s1-securityintegrity). Fix: durable retry claim and epoch; settlement clears claim and prevents duplicate state overwrite. Regression: `concurrent reconciliations perform one safe retry (BUG-017)` and B2-10 `concurrent absent-action probes authorize one retry effect`. Status: fixed by implementer, tests pass, pending independent review.
- BUG-018 — Action reconciliation could re-aim an uncertain record across task scope. S2 integrity, B2-03. Review evidence: [B2 independent review](Docs/engineering/B2-INDEPENDENT-REVIEW.md#bug-018--retry-reconciliation-can-re-aim-an-uncertain-record-across-task-scope-s2-integrity). Fix: retry identity now includes project, Sesh, plan revision, task, contract, actor, operation, target and idempotency key. Regression: `a retry key cannot be re-aimed across task scope (BUG-018)`. Status: fixed by implementer, test passes, pending independent review.
- BUG-019 — Revoked approval could prevent probing an effect that had already completed. S2 integrity, B2-03. Review evidence: [B2 independent review](Docs/engineering/B2-INDEPENDENT-REVIEW.md#bug-019--denied-retry-skips-reconciliation-probe-and-loses-known-completion-s2-integrity). Fix: validate retry identity, probe for an existing receipt, then re-evaluate permission only before a newly authorized effect. Regression: `a revoked approval does not hide a receipt found by the probe (BUG-019)`. Status: fixed by implementer, test passes, pending independent review.
- BUG-020 — Assignment cancellation could report stopped while an in-flight start later bound a live run. S1 integrity, B2-05. Review evidence: [B2 independent review](Docs/engineering/B2-INDEPENDENT-REVIEW.md#bug-020--cancellation-can-return-before-an-in-flight-attempt-dispatch-completes-s1-integrity). Fix: persist a cancellation request while start owns dispatch, then cancel the confirmed run before closing assignment and attempt. Regression: `cancelling an in-flight start waits for its run ID before stopping it (BUG-020)`. Status: fixed by implementer, test passes, pending independent review.

## B2 reconcile-path defects, resolved 2026-12-28

All three were found by a review of the B2-02 and B2-03 candidates. Two were reproduced by probe before any fix; BUG-010 was found by inspection and then covered by tests. Each fix carries a regression test that was confirmed to fail against the unfixed code by a negative control, and the candidate was restored byte-identical after each control. Receipts re-pinned: [B2-02](tests/B2-02.md), [B2-03](tests/B2-03.md). These remain IMPLEMENTED_UNVERIFIED and still need a separate reviewer; the fixes were made by the same session that wrote the original code.

- BUG-008 — Scheduler reconcile dispatches an unverified substituted intent. Severity S2 integrity, B2-02, reported 2026-12-28, owner B2-02 implementer. Candidate: `packages/runtime/src/scheduler/service.ts` SHA-256 `f160adfe0ce123dc85469c4862e122e1d92d56e4c46c9724ddd2825930bb6164`. Expected: a redispatch under an existing run key runs the intent that key already represents, or is refused. Actual: `reconcile(projectId, runKey, intent)` passes the caller's intent straight to `adapter.dispatch` without comparing it to the stored `intentFingerprint`, so a different payload is dispatched under the existing run record while that record still describes the original intent. Repro: start a run whose dispatch fails, then call reconcile with the same run key and a changed `input`; the substituted payload reaches the adapter. Reproduced by probe on the review copy, which printed the dispatched payload as the substituted one. Impact: the durable record misrepresents what actually ran, which breaks run provenance. Hypothesis and root cause, high confidence: reconcile was written to own the one safe redispatch but never re-validates the intent it is handed. Fix: `reconcile` now validates the intent and rejects a mismatched fingerprint, project or run key with `conflict`. Regression `reconcile refuses an intent that does not match the record`; negative control removing the check failed it. The original probe is now refused. Resolved 2026-12-28, pending independent review.

- BUG-009 — External action reconcile retries without re-evaluating permission. Severity S2 security, B2-03, reported 2026-12-28, owner B2-03 implementer. Candidate: `packages/runtime/src/policy/journal.ts` SHA-256 `c96bfc82545aeff48ab778bb0f4c4421247b05f49c4b43183fdd075d9f7c212d`. Expected: an external effect is performed only while a valid approval and in-scope policy decision hold, on every path. Actual: `reconcile` performs the retry effect without calling `evaluate` again, so an approval revoked, declined or expired after the uncertain outcome does not stop the retry. Repro: approve a `net.send`, fail its effect so the action becomes uncertain, set the approval to `declined`, then call reconcile with a probe returning null and a retry effect; the send runs and the action completes. Reproduced by probe, which recorded two sends and a completed receipt. Impact: a permission bypass on the retry path for exactly the destructive and external operations the task exists to gate. Root cause, high confidence: the policy decision is made only in `perform`, and reconcile reuses the earlier claim rather than re-deciding. Fix: the retry argument is now `{ action, effect }`; policy is re-evaluated before the retry, the action must match the recorded key, project, operation and target digest, a refusal is journaled as a denial, and a malformed retry is a typed `invalid_input`. Regressions `a retry re-checks permission and a revoked approval stops it` and `a retry cannot substitute a different action`; negative control removing the re-evaluation failed both. The original probe now performs one send instead of two. Resolved 2026-12-28, pending independent review.

- BUG-010 — A failed scheduler cancel records no uncertainty. Severity S3, B2-02, reported 2026-12-28, owner B2-02 implementer. Candidate as BUG-008. Expected: a cancel whose outcome is unknown is recorded uncertain, like a dispatch, because the cancel may already have taken effect. Actual: `cancel` awaits `adapter.cancel` with no guard, so a transport failure propagates while the record stays non-terminal and no uncertainty is stored, leaving Pods believing a possibly cancelled run is still live. Found by inspection of the candidate; not yet reproduced by test. Marked open rather than resolved because the asymmetry with the dispatch path is evident in the source. Fix: migration v11 adds `cancel_uncertain`; a failed cancel records it, further cancels are refused until `reconcileCancel` settles the run against the scheduler's view, and a cancel that never landed clears the flag and stays cancellable. Regressions `a failed cancel is recorded uncertain and blocks until reconciled` and `reconciling a cancel that never landed allows another cancel`; negative control removing the guard failed both. Resolved 2026-12-28, pending independent review.

## Entry schema

- BUG-ID/title; status; severity S1 integrity/security/data loss, S2 major, S3 minor, S4 cosmetic; reported UTC; owner; project/Sesh/task/revision; build/checkout and environment.
- Expected/actual; minimal repro and redacted evidence; baseline version; impact; hypothesis and confidence; root cause with evidence; attempts (never delete); fix ref; regression test/receipt; independent review; resolution/reopen date.
- Close only when old issue reproduced (where feasible), current candidate passes required proof and relevant regressions. Waiver is separate approved record, not fix.

## B1-01 resolved tooling regression

- BUG-001 — Nested Node test runner skipped the frozen fixture. Severity S3, B1-01, 2026-12-28. Repro: initial `pnpm test:integration` inherited the outer Node test context and the nested command warned of recursive use, skipped test files, and returned 0. Expected the fixture command to execute all three checks and return the known failure exit 1. Fix: start the fixture subprocess with an explicit minimal environment. Regression: `tests/foundation.test.ts` requires the exact three check identities, exit and TAP counts. Fresh frozen install and test passed. Separate reviewer reproduced the passing regression in a clean install. Resolved 2026-12-28. [B1-01 receipt](tests/B1-01.md)

## B1-02 snapshot regression

- BUG-002 — Online backup inherited WAL journal mode. Severity S3, B1-02, initial store candidate on Node 24.4.1 and SQLite 3.50.2. Repro: run `pnpm test:integration` with a live WAL source, restore the snapshot, and open the restored database. Expected standalone snapshot with no WAL dependency and existing-file rejection. Actual restored database opened in WAL mode and the no-overwrite retry hit a WAL sidecar. Root cause: the SQLite backup preserved the source's journal mode in the staged database. Normalize the staged backup to DELETE journal mode before checksum and publication. The WAL and restore regression checks restored journal mode, committed row and no-overwrite behavior. Separate reviewer reproduced the pass on 2026-12-28. Resolved. [B1-02 receipt](tests/B1-02.md)

## B1-03 optional origin regression

- BUG-003 — A repository with no origin failed Git inspection. Severity S3, B1-03 initial candidate on Apple Git 2.50.1. Repro: initialize a disposable repo without an origin and run `pnpm test:integration` in the workspace sandbox. Expected null origin. Actual optional config read exited 1 with a temporary-directory warning on stderr and was classified as unavailable. Fix: inspect the explicit local config key list first and skip the query when the origin is absent. Both no-origin policy and migration fixtures passed the independent rerun. Resolved 2026-12-28. [B1-03 evidence](tests/B1-03.md)

- BUG-004 — Hidden index flags bypassed the clean-worktree precondition. Severity S2, B1-03 initial candidate. Reviewer reproduced on a synthetic committed file using `git update-index --assume-unchanged tracked.txt` and separately `--skip-worktree tracked.txt`, then modifying that file. Expected dirty and clean-precondition denial. Actual Git status omitted the tracked change and policy returned clean. Fix: read index entry flags during the existing bounded index inspection, and treat hidden worktree entries as dirty. Separate reviewer reproduced the passing regressions for both flags and clean recovery after reset. Resolved 2026-12-28. [B1-03 evidence](tests/B1-03.md)

## B1-05 scope alias regression

- BUG-005 — Unicode case aliases escaped overlap validation. Severity S2, B1-05 initial candidate. Reviewer created a synthetic `Σ` path on the local case-insensitive filesystem and observed that `ς` resolved to the same entry. Expected unordered writes on aliases to fail. Actual Unicode lowercase plus NFC treated those paths as separate scopes and accepted the graph. Fix: require printable ASCII for v1 scope paths and fold ASCII case for conflicts. Separate reviewer reproduced passing regressions for both the aliased task pair and a Unicode plan scope. Resolved 2026-12-28. [B1-05 evidence](tests/B1-05.md)

## B1-06 migration fixture regression

- BUG-006 — The v4 plan test attempted a duplicate v6 index creation after adding the event schema. Severity S3, B1-06 initial candidate. Repro: run `pnpm test:integration` with the v6 migration and the old plan test setup. Expected upgrade from an authentic v4 schema. Actual setup retained v6 objects while lowering the version to four, leading to `index seshes_project_identity already exists`. Fix: build the v4 and v5 inputs from frozen SQL without using current migrations first. Separate reviewer reran both migrations and checksum restores on the corrected fixtures. Resolved 2026-12-28. [B1-06 evidence](tests/B1-06.md)

## B1-09 CLI diagnostics regression

- BUG-007 — Node's experimental SQLite warning polluted CLI stderr. Severity S3, B1-09 initial launcher. Repro: invoke the entry through Node without a warning filter with an unavailable state directory. Expected one JSON error, actual three stderr lines including the warning. Fix: filter the experimental warning class explicitly in the supported launcher and mirror that invocation in demo and tests. Reviewer verified exit 2, empty stdout and one typed JSON line. Resolved 2026-12-28. [B1-09 evidence](tests/B1-09.md)

## B2-07 approval identity defects, resolved 2026-12-28

- BUG-011 — An approval could be reaimed at another task through its request key. Severity S2, B2-07 initial candidate. Repro: raise a request under key `k/c` for sesh `s` task `T-1`, approve it, then raise the same key for sesh `s2` task `T-OTHER` with the same operation, target digest and contract version. Expected a conflict. Actual the service returned the earlier record with `created: false`, `state: approved` and the gate reporting `open`, so an approval given for one task authorized work on another: probe printed `P2 created: false state: approved recorded task: T-1 sesh: s` and `P2 gate for the other task: open`. Root cause: the request-key identity check pinned the operation, target digest and contract version but not the scope. Fix: the key pins the Sesh, plan revision and task as well. Regression: `tests/signals.test.ts` "a request key cannot be reaimed at another task (BUG-011)" asserts a conflict for a changed task, Sesh and plan revision and that the original approval is untouched; the negative control reverting the scope comparison fails it (16 pass / 1 fail). The original probe is now refused with `conflict - Request key k/c is already in use for a different question`. [B2-07 receipt](tests/B2-07.md)

- BUG-012 — A reused signal key reported a decision that was never delivered for that request. Severity S3, B2-07 initial candidate. Repro: raise two requests `k/a` and `k/b`, deliver signal key `dup` approving `k/a`, then deliver the same signal key naming `k/b`. Expected a conflict. Actual the second delivery was treated as a duplicate and returned the earlier signal with a success-shaped result while `k/b` stayed pending and unanswered: probe printed `P1 returned signal for requestKey: k/a` with `P1 k/b gate: paused awaiting_decision`. It failed closed, so no unapproved effect was possible; the defect is a false report of delivery. Root cause: dedup matched on the signal key alone without checking that the recorded signal answered the same request. Fix: a recorded signal naming a different request is a conflict, not a duplicate. Regression: `tests/signals.test.ts` "a signal key cannot be reused for another request (BUG-012)" asserts the conflict, that the second request stays paused and that nothing is recorded against it; the negative control reverting the check fails it (16 pass / 1 fail). The original probe is now refused with `conflict - Signal key dup was already delivered for request k/a`. [B2-07 receipt](tests/B2-07.md)

## B2-08 routing trust defects, resolved 2026-12-28

- BUG-013 — An unreadable quota reset time was read as a cleared block. Severity S2, B2-08 initial candidate. Repro: route with a quota block whose `resetAt` is `"1"` or `""`, values a provider could report. Expected the block to hold, since `resetAt` arrives in the provider snapshot and is untrusted output. Actual the ISO string comparison `nowIso < resetAt` was false for those values and the instance was reported ready: probe printed `P1 resetAt="1" -> route (ready)` and `P1 resetAt="" -> route (ready)`, so untrusted provider text granted permission to keep spending. Root cause: the reset time was compared without ever being validated as an instant. Fix: a reset time is believed only when it parses and round-trips through `toISOString`; an unreadable one keeps the instance quota blocked with that stated as the reason. Regression: `tests/routing.test.ts` "an unreadable quota reset time keeps the block (BUG-013)" covers four unreadable forms and confirms a genuinely past reset still clears; the negative control reverting the validation fails it (21 pass / 1 fail). Probe after the fix: all four forms `-> pause (quota)`. [B2-08 receipt](tests/B2-08.md)

- BUG-014 — A model named after an Object.prototype member bypassed the policy allowlist. Severity S2, B2-08 initial candidate. Repro: route with `model: "constructor"` against a policy that permits only `sonnet` and `opus`. Expected a typed refusal that the model is not permitted. Actual `policy.models["constructor"]` returned the inherited constructor, which is truthy, so the allowlist refusal was skipped and the request died reading `.efforts` of undefined: probe printed `P2 model=constructor -> THREW TypeError: Cannot read properties of undefined (reading 'includes')`. The crash was fail-closed in effect, but the allowlist check itself was bypassed and no typed refusal was produced. Root cause: a plain index lookup on a caller-supplied record walked the prototype chain. Fix: own-property lookup for the model map and the account map alike, with the effort list shape checked as well. Regression: `tests/routing.test.ts` "a model named after an Object member is still not permitted (BUG-014)" covers three such names plus an instance named `constructor` in the account map; the negative control reverting both parts of the fix fails it (21 pass / 1 fail). Probe after the fix: `THREW RoutingError unsupported: Model constructor is not permitted by the policy`. [B2-08 receipt](tests/B2-08.md)

## B2-09 recovery visibility defect, resolved 2026-12-28

- BUG-015 — An attempt left live under an ended assignment was invisible to recovery. Severity S3, found during B2-09, root cause in B2-05. Repro: create an assignment, insert a running attempt, set the assignment to `cancelled` as a crash between the two writes that end them would leave it, then scan. Expected the contradiction to be reported. Actual the scan found nothing and the project was declared ready while a live attempt stood under a terminal assignment: probe printed `P4 findings with a cancelled assignment holding a running attempt: (none)` and `the attempt row is still: running`. Nothing unsafe can follow, since a terminal assignment cannot relaunch, but recovery's one promise is an honest readiness claim and this made it false. Root cause: `attemptService.cancel` and `reconcileSurvivor` each wrote the attempt and the assignment as two separate statements, leaving a crash window; and the recovery scan joined on `assignments.state = 'open'`, so any such row was filtered out. Fix: both write pairs are now a single transaction, and the scan no longer filters by assignment state, reporting a live attempt under an ended assignment as `attempt_orphaned` and closing it through the attempt boundary, which invents nothing because the assignment already records the truth. Regression: `tests/recovery.test.ts` "an attempt orphaned under an ended assignment is surfaced and closed (BUG-015)" and "ending an assignment and its attempt is one write (BUG-015 root cause)"; the negative control hiding orphans fails the first (25 pass / 1 fail across the recovery and attempt suites). The control that un-wraps the transaction is **not** caught by any test, because reproducing it needs a real crash between two statements; that guarantee rests on reading the code, and is recorded as a limitation rather than claimed as proven. Probe after the fix reports `attempt_orphaned`. The B2-05 receipt is stale for `packages/runtime/src/attempts/service.ts` as a result. [B2-09 receipt](tests/B2-09.md)

## B3 build-profile integration regressions

- BUG-021 — S2 scope integrity, B3-01. Source inspection found the canonical working-directory containment predicate reversed for nested paths and outside sibling paths. Repro: run the named BUG-021 regression in `node --test tests/build.test.ts`; a real disposable checkout with nested cwd must be accepted while a canonical sibling outside it is rejected. Fix: reject parent-relative and absolute relative results, allow ordinary nested paths. Current regression passes; independent review and explicit pre-fix negative-control replay pending.
- BUG-022 — S2 process ownership, B3-01. Source inspection found the run ID was reserved only after awaiting process start, allowing two concurrent starts to race. Repro: invoke two starts for one approved profile/run ID in the named BUG-022 test. Expected one owned child and rejection of duplicate. Fix: reserve run ID before asynchronous spawn and clear pending reservation after ownership is recorded or on spawn failure; freeze approval metadata in cloned profile. Current regression passes; independent review and explicit pre-fix negative-control replay pending.

## B4 checkpoint

No new previously shipped production defects independently reproduced in this implementation pass. The local pilot caught a fixture-restore directory permission mismatch: copying the object directory did not retain the private mode required by CLI state validation. The test now sets the restored object directory to mode 0700; the CLI continues to reject unsafe state rather than weakening its guard. Unresolved runtime state also explicitly blocks new trusted-fixture checks and release through the new CLI. Existing BUG-008–022 review statuses are unchanged.

## B4 native scheduler integration finding

- BUG-023 — S2 execution integrity, B2-02/B4-01. The previously mocked T3 workflow adapter used unsupported `--run-key`, `workflow status`, and filtered list flags, expected a fabricated flat response and checkpoint sequence, and did not namespace workflow keys by project. Installed T3 v0.1.18 help and a real isolated server demonstrate `start --key`, `show`, paged array `list`, nested run/steps and persisted update timestamp. Fix: exact supported commands, bounded list reconciliation including skipped runs, scoped project/workflow/run key hash, validated nested IDs/title, actual status/time checkpoint, cancellation confirmation, no raw command error leakage, new adapter identity 0.1.18/2 to refuse older ownership. Legacy/custom titles make absence uncertain. Regression: two BUG-023 tests and actual `spike/t3-workflow/b4-adapter-probe.ts` pass. Same-millisecond nonterminal state changes cannot be perfectly sequenced because T3 does not expose a real revision; trusted default-title workflow/base assumption and independent review remain outstanding. No live provider task success claimed.

## UI-0 foundation checkpoint (2026-12-29)

No new production defect reproduced. During new test authoring, a token assertion compared CSS hex case and numeric formatting literally; normalized equivalent CSS values (not the underlying colours) and reran successfully. Registry DNS and Git metadata permission blocked environment actions; these are tracked in UI-0, not claimed as product defects.

## B5-05 memory foundation defect (2026-12-29)

- BUG-024 — S3 local CLI upgrade path, B5-05. **Reproduced.** Adding a private `memory-objects` content-addressed directory to the CLI state layout created it only when `initialize` was true, so a state directory written before B5-05 — or one reconstructed from a backup, which copies `objects/` alone — had no `memory-objects` and the privacy check in `apps/cli/src/state.ts` then rejected it. Expected: non-memory commands keep working against an existing state directory. Actual: every command failed with `invalid_state_path`, "Use a private, owned directory without symlinks". Scope: `apps/cli/src/state.ts`; no data loss, no store corruption, caught before handoff. Root cause: a derived storage directory was treated as user-supplied state. Fix: `statePaths` creates `memory-objects` with mode 0700 whenever it is missing, not only during `init`, and still verifies ownership and privacy. Regression coverage: the existing `tests/backend-slice.test.ts` restored-state assertion reproduced the failure (`verification.history` returned 2 instead of 0 receipts via a hard CLI error) and passes after the fix; full suite 205/205. Recheck: `pnpm test` on 2026-12-29.

## B5-05 independent review defects (2026-12-29)

Ten defects reproduced during the independent review of the B5-05 memory candidate. All were found in code written by the same session that wrote the task, which is why the review was run by reviewers that had not seen its reasoning; every finding below was then reproduced independently against real persisted state before being recorded. Probe scripts are throwaway and were not added to the repository. **None is fixed yet.**

- BUG-025 — S2 audit integrity, B5-05. **BLOCKING. FIXED 2026-12-29.** `clearSupersededBy` in `packages/store/src/memory.ts` writes a status change with a raw `UPDATE`, bypassing `setState`, so no `memory_transitions` row is appended and `actor`/`changed_at` keep the previous transition's values. Repro: approve A and B, `supersede(A, by=B)`, then `forget(B)`. Expected: A's state and history agree, and the collateral revocation records the forgetting actor and time. Actual: `memory_state` says `status='revoked', actor='x', changed_at='2026-12-28T12:00:00Z'` (the earlier transition's actor and time) while `memory.history()` ends at `superseded` — `get()` and `history()` disagree about the same record. Scope: `packages/store/src/memory.ts` `remove()`/`clearSupersededBy`. Root cause: a state mutation outside the single state-writing path. Fix (not applied): route the collateral revocation through the same upsert + `nextSequence` + `insertTransition` path with the forgetting actor and current time. Regression test needed: forget a _superseding_ memory and assert state and history agree — no existing test covers this path, which is why the suite was green.
- BUG-026 — S1 data loss, B5-05. **BLOCKING. FIXED 2026-12-29.** `remove()` calls `bodies.discard(digest)` inside `work()`, and `immediateTransaction` only runs `COMMIT` after `work()` returns. Expected: content-addressed body objects are unlinked only after the transaction commits. Actual: on a `COMMIT` failure (disk full, I/O error, busy journal) SQLite rolls the row deletions back while the body files are already unlinked, leaving approved memory permanently pointing at a missing object; `render()` then fails `integrity_error` forever with no repair path. Scope: `packages/store/src/memory.ts`, `packages/domain/src/memory.ts` `forget()`. Root cause: an irreversible filesystem effect performed inside a reversible transaction. Fix (not applied): collect digests inside the transaction and discard them after it returns successfully. Regression test needed: force a commit failure and assert the body survives.
- BUG-027 — S2 correctness, B5-05. **FIXED 2026-12-29.** `effective()` compares `effective_from` and `expires_at` as TEXT, but `timestamp()` accepts optional milliseconds while `now()` strips them, and `'.'` (0x2E) sorts before `'Z'` (0x5A). Repro: propose with `effectiveFrom: "2026-12-28T14:00:00.500Z"`, approve, call `effective(at: "2026-12-28T14:00:00Z")`. Expected: excluded, it is not yet in effect. Actual: returned — in effect 500 ms before its own effective instant; the mirror case expires an entry up to a second early. Scope: the one query that decides what counts as approved knowledge. Fix (not applied): canonicalize stored timestamps to a single precision, or compare via `strftime`/`julianday`.
- BUG-028 — S3 validation, B5-05. **FIXED 2026-12-29.** The expiry-after-effective check only runs when both values are supplied, but `write()` substitutes `now()` for a null `effectiveFrom`. Repro: propose with `effectiveFrom: null, expiresAt: "2020-01-01T00:00:00Z"`. Expected: rejected. Actual: persisted as `effective_from='2026-12-28T13:00:00Z', expires_at='2020-01-01T00:00:00Z'` — a revision that can never be effective, can still be approved, and cannot be coherently expired. Fix (not applied): validate against the effective `effectiveFrom`, or reject a past `expiresAt`.
- BUG-029 — S2 integrity, B5-05. **FIXED 2026-12-29.** `revisionOf` copies the stored `digest` column instead of recomputing it, unlike `packages/store/src/acceptance.ts` and `verification.ts`, which reject a digest mismatch on read. Repro: drop `memory_revisions_no_update`, `UPDATE memory_revisions SET summary='TAMPERED', confidence='unverified'`, read the record back. Expected: the read is refused. Actual: the tampered row is served with its now-meaningless original digest — and `decide()` compares the caller's expected digest against that same stored column, so an approval would bind to tampered content. The body _is_ rehashed by `artifactFiles.read`, which makes the revision row the weak link. Fix (not applied): recompute `digest(memoryRevisionPreimage(row, sources))` on read.
- BUG-030 — S3 integrity, B5-05. **FIXED 2026-12-29.** The memory migration gates DELETE on an existing tombstone for `memories`, `memory_revisions`, `memory_sources` and `memory_decisions`, but not for `memory_state`. Repro: `DELETE FROM memory_state WHERE memory_id=…`. Expected: refused, as for the other four tables. Actual: succeeds, leaving revisions and history with no state; the record becomes permanently unreadable (`invalid_state`, "Memory has no current revision") and untransitionable, with nothing recorded about why. Fix (not applied): add the same tombstone-gated trigger.
- BUG-031 — S2 correctness and false guarantee, B5-05. **BLOCKING. FIXED 2026-12-29.** `effective()` orders and paginates by `memory_id` in SQL and only then sorts the page by authority in JavaScript, and `conflicts()` inspects at most the first 100 entries by id. Repro (monotonic ids, which is the adversarial ordering): five `inference` entries then one `user_decision`, request a page of two → the page is `["inference","inference"]` and the highest-authority entry is absent; then 118 effective entries with two `rule` entries sharing a subject at the highest ids → `conflicts()` reports **0 groups**. Expected: authority ordering across the whole scope, and every equal-authority conflict surfaced. Actual: both are page-local. This contradicts the guarantee documented in `Docs/engineering/MEMORY.md` and the task requirement to surface unresolved conflicts rather than silently choose one. Note: the reviewer's original reproduction did not trigger because random UUIDs made the id ordering lucky — the finding is real, its first repro was flaky. Fix (not applied): order by authority in SQL, or make `conflicts()` refuse rather than truncate.
- BUG-032 — S1 recoverability, B5-05. **BLOCKING. FIXED 2026-12-29.** `backupStore` snapshots only the SQLite file; memory bodies live in the separate `memory-objects` directory and are not included. The case-9 test hid this by restoring into a new database while reusing the _same_ objects directory. Repro: approve a memory, `backupStore`, `restoreStore` into a store whose `memory-objects` directory is empty. Expected: either the body is recoverable, or the restore reports the gap. Actual: `effective()` returns the approved memory while `render()` fails `ArtifactError: Artifact object is missing` — a restored Flock store presents approved knowledge whose content is permanently unrecoverable. Scope: `packages/store/src/index.ts` backup/restore contract and the B5-05 test fixture. Fix (not applied): include the object directory in the backup contract or document and verify a companion object-store backup; the restore test must not share the live objects directory.
- BUG-033 — S3 consistency, B5-05. **FIXED 2026-12-29.** `assemble()`/`record()` issue three to four statements with no enclosing transaction, so a concurrent writer can commit a `revise` between them and a caller receives revision N with the state or decision of N−1. `sqliteAcceptance` avoids this with `db.isTransaction ? work() : transaction(work)`. Fix (not applied): wrap memory reads the same way.
- BUG-034 — S3 defense in depth, B5-05. **FIXED 2026-12-29.** `bodies.discard()` passes an unvalidated `body_digest` to `join()` + `unlinkSync`, while `artifactFiles.read` validates `/^[0-9a-f]{64}$/` first. Only reachable through offline tampering, since the column CHECK blocks a bad digest on insert, but a `body_digest` of `../../something` would turn a `forget` into an unlink outside the object root. Fix (not applied): validate the digest in `discard` and use the digest pattern in `revisionOf`.

### Resolution of the four blocking defects — 2026-12-29

Each fix carries a regression test that was **proven to fail against the pre-fix code** by reverting the fix in isolation and re-running only that test, then restored. Without that step a regression test proves nothing.

| Bug     | Fix                                                                                                                                                                                                                                                                                            | Regression test                                                                                                      | Proven to fail pre-fix                                             |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| BUG-025 | `writeState` is now the single path that changes state, and it always appends a transition. The collateral revocation in `remove()` goes through it with the deleting actor and the deletion time.                                                                                             | `BUG-025 forgetting a superseding memory records the revocation in history`                                          | yes — reverted to the raw `UPDATE`, test failed                    |
| BUG-026 | `remove()` no longer unlinks anything; it returns the orphaned digests and `forget()` calls `discardBodies` only after `records.transaction` returns.                                                                                                                                          | `BUG-026 a rolled-back forget leaves the body object intact` (forces a `COMMIT` failure)                             | yes — moved the discard back inside the transaction, test failed   |
| BUG-031 | Authority is ranked in SQL via a `CASE` over `kind`, ordering is `authority DESC, effective_from DESC, id DESC` over the whole scope, and the cursor is a keyset row-value comparison over that whole sort key. `conflicts()` pages through every entry in effect instead of reading one page. | `BUG-031 authority ordering and conflicts span the whole scope, not one page` (monotonic ids, 118 effective entries) | yes — reverted to id ordering with a per-page JS sort, test failed |
| BUG-032 | Added `backupMemoryBodies` and `restoreMemoryBodies`: a complete memory backup is `backupStore` **plus** the body backup. Added `memory.verify`, which reports records whose body cannot be read, so an incomplete restore announces itself instead of being discovered at render time.        | `BUG-032 memory bodies are backed up and restored with the store`                                                    | yes — made the body backup a no-op, test failed                    |

Recheck 2026-12-29 after the fixes: `pnpm lint` 0 warnings / 0 errors, `pnpm typecheck` clean, `pnpm test` 209 pass / 0 fail, memory tests 21/21. The original external probes for BUG-025 and BUG-031 no longer reproduce. BUG-027, BUG-028, BUG-029, BUG-030, BUG-033 and BUG-034 remain **open** and unfixed; the BUG-027 probe still reproduces, as expected.

## Pre-existing flaky test found during the B5-05 recheck (2026-12-29)

- BUG-035 — S3 test reliability, pre-existing, not caused by B5-05. **Reproduced once.** `tests/build.test.ts:140` ("a profile process that exits at launch retains its terminal checkpoint") waits a fixed `setTimeout(50)` for a spawned Node process to exit and then asserts `status.state === "exited"`. During one full-suite run it observed `"running"` instead, failing the suite; five consecutive runs of that file alone then passed, so it is load-sensitive rather than broken. Expected: the test waits for the process-exit event. Actual: it waits a fixed 50 ms, which is not guaranteed under concurrent load. Scope: `tests/build.test.ts`; the file has zero references to memory, so B5-05 did not cause it. Root cause: a timing assumption standing in for an event. Fix (not applied — owned by B3): await the exit signal, or poll with a deadline. Recorded rather than silently re-run: a green retry is not evidence that a flaky check passed.

  **Frequency escalated 2026-12-29 during B5-06.** No longer "reproduced once": it now fails **3 of 4** consecutive full-suite runs (runs 1, 3, 4 failed; run 2 passed), while still passing **5 of 5** runs of `tests/build.test.ts` alone. The line is `tests/build.test.ts:130` in the current file; the assertion observed is `actual: 'running'` against `expected: 'exited'`. B5-06 did not cause it — the file has no memory reference and passes in isolation — but B5-06's added tests lengthened the suite, and the extra concurrent load makes the 50 ms assumption fail far more often. **Consequence: the declared `pnpm test` gate is RED on most runs**, and no B5-06 evidence reports it as green. This raises the priority of the fix, which remains owned by B3: await the exit event or poll to a deadline, rather than sleeping 50 ms.

### Resolution of the six remaining defects — 2026-12-29

Fixed on user instruction. Each carries a regression test **proven to fail against the pre-fix code** by reverting that fix alone, running only that test, and restoring.

| Bug     | Fix                                                                                                                                                                                                                                                                                                                                                              | Regression test                                                          | Proven to fail pre-fix |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------- |
| BUG-027 | Memory timestamps are one canonical second-precision UTC form. `timestamp()` now rejects fractional seconds outright, so the TEXT comparison the effective-knowledge query depends on agrees with chronological order.                                                                                                                                           | `BUG-027 memory timestamps are one canonical precision`                  | yes                    |
| BUG-028 | The window is validated against the _resolved_ `effectiveFrom` inside `write()`, not only when both values are supplied, so an entry that could never be in effect is refused. A zero-length window is refused too.                                                                                                                                              | `BUG-028 an expiry that precedes the resolved effective date is refused` | yes                    |
| BUG-029 | A revision's digest is recomputed from the row and its provenance on every read, as `sqliteAcceptance` does. A tampered row is refused rather than served, and `decide()` can no longer bind to one. Altered provenance invalidates the revision as well.                                                                                                        | `BUG-029 a tampered revision row is refused rather than served`          | yes                    |
| BUG-030 | Migration 20 adds the tombstone-gated delete trigger `memory_state_no_delete`, appended rather than edited into migration 19. Schema version is now 20.                                                                                                                                                                                                          | `BUG-030 memory state cannot be deleted without a recorded deletion`     | yes                    |
| BUG-033 | The store's `transaction` is reentrant, record assembly runs inside it, and the domain's `get()` and `history()` wrap the scope check and assembly in one snapshot. Writing the test exposed that the first attempt had only covered `effective()`; `get()` still assembled from four unwrapped calls.                                                           | `BUG-033 memory reads are transactional and reentrant`                   | yes                    |
| BUG-034 | `discard()` validates the digest before `join()`/`unlink()`, and `body_digest` is validated on the way out of a row. Note: the column CHECK already refuses a non-digest on insert and update, so the traversal was not reachable through SQL — this is defence in depth, and the test asserts the guard directly rather than pretending the path was reachable. | `BUG-034 a body digest is validated before anything is unlinked`         | yes                    |

Recheck 2026-12-29 after all ten fixes: `pnpm lint` 0 warnings / 0 errors, `pnpm typecheck` clean, `pnpm test` **215 pass / 0 fail**, memory tests 27/27 (17 acceptance + 10 regression). CLI re-exercised: a millisecond timestamp and a past expiry are both refused with typed errors, `memory.verify` reports a deleted body object. The original external probes for BUG-025, BUG-027, BUG-029 and BUG-031 no longer reproduce.

**All ten defects from the first independent review are fixed.** Acceptance case 10 was then satisfied by the memory event ledger (ADR-012).

## BUG-036 — scope-restricted consumers starved out of the memory event outbox

Found by the independent review of the event ledger, 2026-12-29, and reproduced before being accepted. **Blocking.**

- **Reproduction.** 120 unacknowledged events in project `foreign`, then one in project `project`; a consumer authorized only for `project` calls `pendingEvents`. Observed: `pendingEvents(default)` → 0, `pendingEvents(100)` → 0, `limit 200` → `invalid_input Invalid memory page size`, its own event at sequence 121, and clearing the head refused `unauthorized`.
- **Expected / actual.** Expected its own undelivered event. Actual an empty page, permanently: the head cannot be cleared because acknowledging foreign events is correctly refused.
- **Scope.** `memoryService.pendingEvents` and the store's `listPendingEvents`. Not reachable from today's CLI, which injects `() => true`, but reachable from any real `MemoryAuthorization` — the purpose of that interface.
- **Root cause.** The query took a store-wide page and the scope filter was applied to the rows it returned, i.e. **after** `LIMIT`. More than one page of unreadable events ahead of a consumer's own hid them for good.
- **Fix.** The scope predicate moved into SQL, matching `listEvents`, and `pendingEvents` now takes the scope it is reading. Every event handed to a consumer is therefore one it may also acknowledge. The query now drives from `memory_event_outbox` so `memory_event_outbox_pending` is actually used.
- **Regression test.** `BUG-036 a scoped consumer is not starved by foreign events ahead of it`. Proven to fail pre-fix (3 failures, including the rewritten 10e).

## BUG-037 — a memory event could be replaced on its (memory_id, transition_sequence) key

- **Reproduction.** With foreign keys off, as the `sqlite3` CLI and most other tools open the file: `INSERT OR REPLACE` conflicting on `(memory_id, transition_sequence)` replaced a genuine `memory.approved` row with an attacker-authored `memory.revoked`, with **no trigger firing** — SQLite does not fire `BEFORE DELETE` for REPLACE unless `recursive_triggers` is on, and it is not set anywhere.
- **Expected / actual.** Expected refusal. Actual the original event destroyed and substituted. In process the outbox foreign key happened to block it, so immutability rested on an incidental constraint rather than the stated guard.
- **Root cause.** `memory_events_no_replace` guarded only `id` and `seq`, while the established `domain_events_no_replace` deliberately covers every unique key.
- **Fix.** Migration 22 recreates the trigger covering `(memory_id, transition_sequence)` with `IS` so NULL compares. Migration 21 was **not** edited; its evidence is already recorded.
- **Regression test.** `BUG-037 a memory event cannot be replaced on any of its unique keys`. Proven to fail pre-fix.

## BUG-038 — acknowledgement was an existence oracle across scope boundaries

- **Reproduction.** An actor confined to one project acknowledging sequences it does not own: an existing-but-unreadable sequence threw `unauthorized`, a nonexistent one returned `acknowledged: 0`. The pair reveals exactly which sequences exist store-wide, and so how much activity happens in scopes the boundary hides.
- **Root cause.** Authorization itself held, but the two refusals were distinguishable.
- **Fix.** Every requested sequence must resolve to an event the actor may read; unknown and unreadable both raise the same `not_found`. A mixed batch still acknowledges nothing.
- **Regression test.** `BUG-038 acknowledgement is per event scope and leaks no existence`. Proven to fail pre-fix.

## BUG-039 — ADR-012 claimed a uniqueness guarantee the schema did not enforce

- **Reproduction.** Two `memory.forgotten` rows inserted for one `memory_id` with no conflict: SQLite treats NULLs as distinct in a UNIQUE index, so `UNIQUE (memory_id, transition_sequence)` did not constrain deletion events at all.
- **Scope.** Documentation accuracy, not an exploit — unreachable through the service, because a second `forget` fails `not_found` once the `memories` row is gone and ids come from `createId()`.
- **Fix.** Migration 22 adds the partial unique index `memory_events_one_deletion`, so the claim is enforced where ADR-012 makes it; the ADR is corrected to say what actually guarantees what.
- **Regression test.** Covered by the second leg of the BUG-037 test.

Recheck 2026-12-29 after the event-ledger review fixes: `pnpm lint` 0 warnings / 0 errors, `pnpm typecheck` clean, `pnpm test` **225 pass / 0 fail**, memory tests 37/37. Each of BUG-036, BUG-037 and BUG-038 was proven to fail with its own fix reverted in isolation, and the original starvation probe no longer reproduces.

## 2026-12-29 — BUG-035 frequency re-measured, and one adapter defect

**BUG-035 frequency, corrected twice in one session.** The escalation recorded against B5-06 said this flake fails "most runs" on a 3-of-4 observation. It was then re-measured across the B5-07/B5-08 work and the earlier figure did not reproduce: **1 failure in 15 runs**. With `tests/funes.test.ts` added it then failed **2 of 3**, which looked like the new test causing it, so that hypothesis was tested directly by A/B: three runs with the test registered and three without, same machine, same session. Result: **1 of 3 failed with it, 1 of 3 without it** — identical, so `tests/funes.test.ts` is **not** a contributor.

Session total: roughly **5 failures across ~24 full-suite runs (~1 in 5), heavily clustered** — long green stretches then several in a row. That clustering is the signature of the load-sensitive timing assumption already identified as the root cause (`setTimeout(50)` standing in for an exit event), and it means **any single batch of runs gives a misleading rate**. Both the "3 of 4" and the "1 in 15" figures are artefacts of small clustered samples and neither should be quoted as the rate. Still owned by B3; still unfixed; the fix remains to await the exit signal or poll with a deadline.

**BUG-040 — Funes adapter duplicated the model cache (found and fixed in the same change; never shipped).**

- **Reproduction.** Run `tests/funes.test.ts` live against a Funes home that has no model cache, with the adapter's first implementation.
- **Expected.** A warm recall of a few hundred milliseconds, reusing the already-downloaded embedding and reranker models.
- **Actual.** 52.8 s, and **709 MB** of models re-downloaded into `<FUNES_HOME>/.cache/huggingface`. Measured with `du -sh`.
- **Scope.** `packages/integrations/src/funes.ts` only. Not user-facing; the adapter had not been released or wired into any command.
- **Root cause.** The adapter set `HOME` to the Funes home for isolation. `FUNES_HOME` already relocates the memory, so the `HOME` override isolated nothing further and only moved the Hugging Face model cache, forcing a fresh download per adapter home.
- **Fix.** `HOME` override is now opt-in (`isolateHome`, default off), with an explicit `modelCache` option mapped to `HF_HOME` so one cache can be shared.
- **Verification.** Re-run against a **fresh** adapter home with no cache: **0.79 s, no `.cache` directory created** — the ambient cache was reused. The 709 MB figure and the 52.8 s timing are both from the actual runs, not estimates.

## 2026-12-29 — BUG-035 FIXED

Fixed on user instruction, in `tests/build.test.ts` ("a profile process that exits at launch retains its terminal checkpoint"). This is B3-owned test code; the fix was authorized directly by the user rather than routed through B3.

- **Reproduction.** Run the full suite repeatedly. Before the fix it failed roughly 1 run in 5, clustered — long green stretches then several in a row — while passing every time in isolation.
- **Expected.** The run reaches `state: "exited"` with `health: "process_exited"` and its terminal checkpoint, once the child has actually exited.
- **Actual.** The test slept a fixed `setTimeout(50)` and then asserted the child had exited. Under concurrent suite load the operating system had not always reaped it, so `status.state` was still `"running"`.
- **Root cause.** A timing assumption standing in for an observation. 50 ms is not a guarantee about process teardown under load.
- **Fix.** A `waitForState` helper polls `service.status(runId)` every 5 ms until the expected state, failing after a 5 s deadline. The assertion is unchanged and is not weakened: the deadline only bounds how long a genuine failure takes to report, and a real regression still fails — it just fails for the right reason instead of racing. No product code changed.
- **Falsification.** With the deadline set to 0 — that is, a single immediate check with no waiting — the test fails. The wait is therefore load-bearing rather than decorative.
- **Verification.** **12 consecutive full-suite runs, 282 tests, 0 failures**, plus 5 runs of `tests/build.test.ts` alone. Stated honestly: at the previously observed ~1-in-5 rate, 12 clean runs would occur by chance about 7% of the time, so this is strong evidence rather than proof. What raises confidence above the run count is that the fix removes the identified root cause directly, and that the falsification shows the new wait is doing the work.
- **Not claimed.** No other fixed sleep in the suite was audited; `tests/build.test.ts` was the only file with this pattern (`grep setTimeout(resolve` returns one hit, now replaced).

## Native dispatch investigation checkpoint — 2026-12-29 (no BUG ID)

The direct Codex initialization error was not reproduced in plain Terminal: exact CLI flags, matching synthetic fixture hash, exit 0, 12.15 seconds and observed local file read plus exact expected output. Agent-session loopback bind reproduced EPERM; plain Terminal bind succeeded. No Flock defect was reproduced, so assigning a BUG ID or inventing a regression fix would be misleading. The T3 Codex exit 1 and Claude 100-second timeout remain separate investigations/unverified; no retry yet and no timeout changed. Evidence, commands and limitations: [H1 comparison](Docs/engineering/B4-07-NATIVE-DISPATCH-BLOCKER.md#h1-comparison--2026-12-29).

## T3 Codex diagnostic checkpoint — 2026-12-29 (no BUG ID)

The earlier exit-1 provider startup failure did not reproduce from plain Terminal. T3 exit 2 waiting after 15.61 seconds was correlated with an actual Codex native turn and a supervised in-scope read command approval request; it was cancelled on intentional shutdown. No new implementation defect demonstrated; do not weaken approvals, widen deadlines or invent fixes. Claude's prior timeout remains investigation/unverified. [Evidence](Docs/engineering/B4-07-NATIVE-DISPATCH-BLOCKER.md#t3-codex-environment-comparison--2026-12-29).

## BUG-041 — temporary diagnostic harness rejects Codex's valid read wrapper (2026-12-29)

- Scope: investigator-owned scratch runner only, not Flock production implementation. Expected: the exact frozen read command at the fixture cwd reaches explicit user approval. Actual: second T3 Codex diagnostic returned exit 2 waiting; valid /bin/zsh -c wrapper was refused with `Unrecognized shell wrapper; refusing.` Approval never executed; server shutdown cancelled the run.
- Root cause: temporary wrapper validator accepted only -lc. Corrected copy `/tmp/flock-t3-codex-complete-fixed.sevv406c/run.py` allows -c or -lc but requires exact literal quoted command and previously verified cwd/request identity. The original runner and failure evidence remain untouched.
- Regression: actual extracted original validator returned false for the captured command; corrected validator returned true. Eight corrected cases passed, including -lc and rejection of extra commands, redirect, outside target, unknown wrapper/executable and unquoted regex. Offline fix verified; live recheck unverified, no additional authorized attempt. No product defect or gate advancement. [Evidence](Docs/engineering/B4-07-NATIVE-DISPATCH-BLOCKER.md#claude-and-supervised-codex-follow-up--2026-12-29).

## BUG-042 — pnpm-lock.yaml does not cover apps/desktop, so --frozen-lockfile fails on the frontend branch (2026-12-30)

- Scope: `frontend` branch, repository root `pnpm-lock.yaml`. **Not caused by the main↔frontend merge and not caused by B5 work** — neither branch has a commit touching the lockfile (`git log main..frontend -- pnpm-lock.yaml` and the reverse are both empty), so `apps/desktop/package.json` was added without the lockfile ever being regenerated.
- Reproduction: `cd .worktrees/frontend && pnpm install --frozen-lockfile`.
- Expected: a clean install from the committed lockfile.
- Actual: `ERR_PNPM_OUTDATED_LOCKFILE ... specifiers in the lockfile don't match specifiers in package.json: 15 dependencies were added` — `@tailwindcss/vite`, `@types/node`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `electron`, `shadcn`, `tailwindcss`, `typescript`, `vite`, `@base-ui/react`, `react`, `react-dom`, `react-resizable-panels`, `sonner`.
- Why it matters rather than being cosmetic: `--frozen-lockfile` is the default in CI, so the frontend branch cannot be installed reproducibly, and **the pinned-revision requirement in `AGENTS.md` §4 is not currently met for 15 frontend dependencies**. It also means any integration run must relax the flag, which silently permits resolution drift between machines.
- Root cause: not yet established by the owner. Most likely the desktop dependencies were installed without committing the regenerated lockfile.
- Fix: **not applied here.** It is owned by the frontend worktree, which this backend task is not permitted to modify, and the correct fix (regenerate and commit the lockfile, then re-pin) belongs with its owner. Status: **open, investigation complete, unfixed.**
- Found during a throwaway trial merge of `main` into `frontend` on 2026-12-30 while assessing combined backend/frontend testing. The trial worktree and branch were removed; neither `main` nor `frontend` was modified.

- **Frontend owner repair, 2026-12-30; base 81b43b8.** Reproduced the exact 15-added-dependencies error in a clean `git archive` copy using pnpm 10.14.0 `install --lockfile-only --frozen-lockfile --offline --ignore-scripts --ignore-pnpmfile`. Root cause confirmed: the approved desktop dependencies were resolved in the separate desktop lock via `--ignore-workspace`, leaving the root workspace importer absent. Merged that existing importer and exact package/snapshot records into the root lock; all six original importers and all preexisting records preserved, three shared records identical, seven importers and 320 package/snapshot records afterward. No new dependency, version, integrity or lifecycle approval. Standalone desktop lock left byte-identical.
- **Regression:** same frozen lockfile command passes; actual fresh offline workspace install with scripts disabled in the disposable copy from an isolated copy of the existing approved package cache completed (277 reused, zero downloads). Root unit/integration 1/1 + 398/400 (2 optional Funes skips), desktop 44/44, root/desktop typecheck, lint (0/0) and desktop build passed. Build fingerprint identical to 117/117 native checkpoint. Root lock SHA-256 `bf508c497d2f95bf3ae01aa69e174db8a4f2a93843fbcc03894b7290686a98f5`. Root format check remains red only on the unchanged generated desktop lock. No Electron lifecycle/native startup on fresh copy; use existing separately approved binary acquisition workflow if needed. Status: **IMPLEMENTED_UNVERIFIED**, independent install/lock review pending. No change to main or existing installed dependencies.

## BUG-043 — a held claim did not block a conflicting claim in a later plan revision (2026-12-30)

- Scope: `packages/runtime/src/conductor/briefs.ts`, `packages/store/src/briefs.ts`; B5-23. **Found by independent verification (V-001), not by the implementer.** Severity high: it defeats the guarantee B5-23 exists to provide.
- Reproduction: staff a Sesh with `backend` holding `src` write, claim that brief; restaff the same Sesh at the new expected revision, producing plan revision 2; claim its `backend` brief. No concurrency, no trigger removal, no database tampering.
- Expected: the outstanding claim on `src` refuses the second claim. Actual: **accepted** — two briefs with `src` write scope both held, `scopesConflict` true over the persisted rows.
- Root cause: `claim` read its siblings with `listBriefs(projectId, seshId, brief.planRevision)`. That query is scoped to a single plan revision, so a brief claimed under an earlier revision was invisible. **Conflict is a property of the Sesh, not of one revision of its plan**, and the query encoded the wrong noun.
- Fix: added `listSeshBriefs(projectId, seshId)` to `BriefStore` and used it for the conflict scan, while dependency resolution stays within the brief's own revision because `dependsOn` names task ids of that plan. Applied.
- Regression: `tests/conductor-briefs.test.ts`, "a held claim blocks a conflicting claim in a LATER plan revision", asserting both the refusal and that persisted state holds exactly one conflicting brief. Falsified by restoring the single-revision query: **13 pass / 1 fail**.
- Why the original tests missed it: every brief test operated on one plan revision, so the faulty query and a correct one were indistinguishable. The guard was falsified in B5-22 and bit — against the only case the suite could express.

## BUG-044 — a validated role selection could be widened through the caller's own alias (2026-12-30)

- Scope: `packages/runtime/src/conductor/roles.ts`; B5-17. **Found by independent verification (V-002).** Severity high: it defeats the read-only-role boundary outright.
- Reproduction: hold a scope entry `{path: "src", access: "read"}`, pass it to `validateRoleSelection` for `reviewer`, then set `entry.access = "write"` after validation returns, and staff the selection.
- Expected: a validated capability is immutable, or staffing refuses the write scope. Actual: a domain-valid plan containing **`reviewer` with `src` write scope**. Reproduced identically for `qa` and `pm`.
- Root cause: `Object.freeze([...scope])` copies and freezes the _array_ and leaves the caller's **entry objects** shared and mutable. The validation ran against values the caller could still change afterwards. **A validated capability the caller can still edit is not a capability; it is a suggestion.**
- Fix: each entry is now copied and frozen individually. Applied.
- Regression: two tests in `tests/conductor-roles.test.ts` covering all three read-only roles and direct reassignment of a frozen entry. Falsified by restoring the shallow freeze: **9 pass / 2 fail**. The verifier's original reproduction now yields `access: "read"`.
- Honest note on exploitability: the CLI path parses fresh objects per request, so no external request was shown to exploit this. It is an in-process module-boundary defect, and the module is the boundary this project relies on.

## BUG-045 — a vacuous disjoint-scope assertion with a false coverage claim (2026-12-30)

- Scope: `tests/conductor-briefs.test.ts`; B5-23 evidence. **Found by independent verification (V-005).** Severity medium: a test, not a product defect — but it is the test that was supposed to catch BUG-043.
- Expected: the test demonstrates that an incompatible claim is refused. Actual: it staffed two briefs whose scopes **cannot** overlap and asserted they do not overlap. The forbidden condition was not expressible in its inputs. Its comment also claimed to test the "ready set" while **never calling `ready`**.
- Root cause: implementer error, mine. I wrote the assertion to restate a property the inputs guaranteed, then described it as proving something stronger.
- Fix: replaced with a test that calls `ready`, asserts both same-stage briefs are offered together, checks pairwise non-conflict over the set actually offered, and claims every offered brief successfully. The real conflict case is now BUG-043's regression test.
- **This is the fifth vacuous assertion found in this codebase** (after B5-13's digest, B5-15's reducer-only binding, B5-18's body column, and this). Four of those I found myself by falsification; this one I did not, because falsifying a guard only tests the cases the suite can express.

## BUG-046 — the memory single-door detector missed namespace imports and most module extensions (2026-12-30)

- Scope: `tests/context-single-door.test.ts`; B5-12 enforcement. **Found by independent verification (V-003).** Severity medium: the rule was unenforced against ordinary syntax. **No off-allowlist access existed in the source**, so nothing was leaking; the enforcement was the defect.
- Reproduction: feed `importedNames` the text `import * as store from "@flock/store"; const m = store.sqliteMemory(db, dir);` — it returned `[]`.
- Root cause: the detector matched only `import { ... } from` named bindings. A namespace import is not exotic syntax. The walker also read only `.ts`, skipping `.mts`, `.cts` and `.tsx` — and the desktop host is written in `.mts`/`.cts`, so that gap was not theoretical either.
- Fix: namespace aliases are resolved to the access-granting members actually read off them, destructured `require` is matched, and the walker now reads every TypeScript module extension. Applied.
- Regression: a test asserting the namespace form is caught, that a namespace import touching nothing is **not** an offence, and that a destructured require is caught. Falsified by removing namespace resolution: **6 pass / 1 fail**.

## BUG-047 — the monotonicity detector missed a destructured suggestion (2026-12-30)

- Scope: `tests/context-single-door.test.ts`; B5-15 enforcement. **Found by independent verification (V-004).** Severity medium, with the same shape as BUG-046: the law held in the reducer, the architectural rule did not bind.
- Reproduction: `const { suggestion } = envelope; return suggestion.routing;` — the predicate returned false, and the verifier used that form to select `attach` from a `conflict` floor without calling the reducer.
- Root cause: an inline regex matching only `.suggestion.` and `.suggestion[`. The same read one step removed was invisible. **A rule a rename defeats is not a rule.**
- Fix: extracted the predicate into a named `readsAdvice` function so the scanner and its self-test cannot drift, and added destructuring detection. Applied.
- Regression: the self-test now asserts the destructured form is caught and that a type declaration and a comment are not. Falsified by restoring the old predicate: **6 pass / 1 fail**.
- Limitation stated rather than hidden: this is still a **regex over source text, not a type-aware analysis**, and no claim is made that every possible syntax is caught. Two concrete misses were reported and closed; others may exist.

## E2E planning checkpoint — 2026-12-30 (no new BUG ID)

The five successful upstream provider runs at main 8230e15 did not exercise Flock dispatch; its explicit unavailable path is missing composition under B4-01/B2-10, not a newly reproduced product regression. Prior environment failures remain historically recorded. BUG-042 has owner-reported uncommitted lock reconciliation in the frontend worktree, not independent evidence or a merged fix. BUG-043–047 repaired on 2ff5bf7 still require current candidate independent recheck. See [E2E plan](Docs/engineering/END-TO-END-EXECUTION-PLAN.md); no bug closure or status promotion here.

## BUG-048 — a Claude subscription was classified as unsupported (2026-12-30)

- Scope: `packages/runtime/src/provider/t3.ts`; B2-01/B2-08. Severity high: every Claude launch would be refused.
- Reproduction: read-only `server.getConfig` on isolated T3 0.1.18 reports `claudeAgent` with `auth.type` `"Claude Pro"`. Expected `subscription: confirmed`; actual `unsupported`.
- Root cause: the adapter matched only the bare words `pro|max|team|enterprise`; its fake fixture never used the real label.
- Fix: accept an optional `Claude ` prefix. Other values stay unsupported.
- Regression: `tests/native-run.test.ts` uses the observed label; with the fix reverted alone, 8 of 9 tests failed; restored, 9 pass. Implementer evidence only.

## BUG-049 — Claude and Codex could never be routable (2026-12-30)

- Scope: `packages/runtime/src/provider/t3.ts`; B2-08. Severity high: both providers reported health `unknown`, matching the earlier discovery that "did not meet routing eligibility".
- Reproduction: same read-only call; `supportedRuntimeModes` is absent for `claudeAgent` and `codex`. Expected supervised support; actual `supervised: null`, health `unknown`.
- Root cause: absence was read as unestablished. Pinned T3's `providerRuntimeMode` honours the requested mode when the list is absent or empty, falls back to `approval-required` otherwise, and its client shows all modes.
- Fix: absent or empty means supported; a present list must include `approval-required`; any other shape stays unknown. Each attempt's started mode is still verified on read. Applies only to the pinned 0.1.18.
- Regression: with the fix reverted alone, 8 of 9 tests failed; restored, 9 pass. Implementer evidence only.

## BUG-050 — a completed native run had no observed model, usage or permission requests (2026-12-30)

- Scope: `packages/runtime/src/provider/t3.ts`, `apps/cli/src/native-run.ts`; B2-01/B4-01. Severity high.
- Reproduction: live read-only run on T3 0.1.18. The completed attempt has `providerTurnId: null`; the provider turn names it through `runAttemptId` and `providerThreadId`. Expected model, usage and pending requests; actual `model: null`, `usage: null`, and requests filtered to none. The run was still recorded `succeeded`.
- Root cause: the adapter followed only the attempt-to-turn link, which its fake fixture always filled in; success did not require an observed model.
- Fix: find the turn from its own attempt and thread ids (latest ordinal); a completed run with no observed model now fails.
- Regression: two cases in `tests/native-run.test.ts`, both failing before the fix and passing after. The same live run re-read shows `claude-sonnet-5-6` and usage. A live permission request has not yet been observed. Implementer evidence only.

## BUG-051 — launched agents inherited the owner's permission rules (2026-12-30)

- Scope: `apps/cli/src/native-server.ts`; B2-03/B4-01. Severity critical: Supervised mode did not supervise.
- Reproduction: live write run on T3 0.1.18 edited the file with no permission request. The owner's Claude settings use `acceptEdits` and allow `Edit`, `Write`, `Bash(rm:*)`, `curl`, `python3`, `git commit` and more. Expected every change and command to be asked; actual the allowed ones run unasked.
- Root cause: T3 starts Claude with user, project and local settings; ADR-018 assumed the runtime mode alone was the boundary.
- Fix: the Flock-owned server sets `launchArgs` `--setting-sources= --strict-mcp-config`; dispatch is refused without it, and for Codex, whose isolation is unverified. Claude's settings are not edited.
- Recheck: live, the same edit asked permission and the file stayed unchanged while waiting; input tokens 65.7k to 47.3k. Deterministic refusal cases in `tests/native-run.test.ts`. Likely also stops a repository's `CLAUDE.md` loading; not confirmed. Self-review only.

## BUG-052 — waiting for a person used up the step limit (2026-12-30)

- Scope: run bounds. Severity medium. A live write run asked permission at once, the answer came after 12 minutes, T3 had stopped the turn at its 5 minute limit.
- Cause: the step timeout includes approval waiting; nothing showed a deadline.
- Fix: default 30 minutes (was 10), `run.status.deadlineAt`. The limit still counts waiting. A late answer is refused `Run is not active` (observed).

## BUG-053 — six dispatch defects found by self-review (2026-12-30)

Each had a failing test in `tests/native-run.test.ts` before the fix. (1) A request cut at 4000 characters, or with no text, could be accepted: now shown to 64,000, and such requests can only be declined. (2) A run whose repository moved succeeded: now fails. (3) A change hidden by `assume-unchanged` or `skip-worktree` was not reported: now is. (4) A removed worktree made the run unsettleable and blocked the project: now fails and releases. (5) A second `run.reconcile` after a never-started run threw: now repeats its answer. (6) A launch failing after assignment left the task assigned for good: now cancelled. A suspected seventh (undeliverable decision wedging a request) did not reproduce and was not changed.

## BUG-054 — a host started with a minimal environment reports the login as missing (2026-12-30)

- Scope: `apps/cli/src/native-host.ts`; B2-01/B4-01. Severity high: no launch possible from the desktop app.
- Reproduction: the desktop test workspace starts `native-server.ts` with `HOME`, `PATH`, `TMPDIR`, `TZ` only. `run.prepare` fails `Provider is auth_required: the native login is not authenticated`. With the same environment `claude auth status` reports not logged in; with `USER` added it reports logged in.
- Root cause: `t3Environment` forwarded the caller's `USER`, absent here; Claude needs it to read its stored login on macOS.
- Fix: take the user name from the operating system.
- Regression: one case in `tests/native-run.test.ts`, failing before the fix and passing after. Self-review only.

## Frontend issue ID namespace (integration checkpoint, 2026-12-29)

The frontend and backend independently allocated BUG-040 onward after their common baseline. For the frontend register only, UI-BUG-040 through UI-BUG-049 are the canonical qualified IDs; the original numbers and every historical reproduction, fix and receipt are preserved. Historical references BUG-040 through BUG-049 in UI-0/UI-1/UI-2 entries, receipts and frontend changelog refer to the corresponding UI-BUG entries. Unqualified backend BUG IDs retain their original meaning (in particular BUG-040 is the Funes cache defect). This is a disambiguation, not a status change or new bug.

## UI-0-03 host fixture regression (2026-12-29)

- UI-BUG-040 — S3 fixture connectivity, UI-0-03. Reproduced in `apps/desktop/tests/host.test.ts`: with the host-helper child environment reduced to TZ alone, macOS temporary root resolves differently in the child (`/tmp` instead of the launcher directory), so the valid private fixture is refused with `backend_unavailable` rather than returning the expected count 0. Scope: frontend host helper process environment only. Fix: forward only the trusted canonical `TMPDIR` from the host alongside TZ; do not inherit arbitrary caller/provider environment. Regression: the real CLI fixture count and invalid/extra argument denial test passed after the change, combined focused suite 4/4. Native IPC verification and independent reviewer pending; integrator must reconcile sequential bug IDs if main adds a concurrent entry.

- UI-BUG-041 — S2 candidate identity, UI-0-03. Reproduced while Claude worked on B5 memory on main: nested `frontend` had no own `@flock/*` workspace links, so Node and TypeScript walked up to main's `node_modules`; root typecheck failed with `MemoryRepository` missing `search`, `reindexSearch`, `unindexedRevisions` (frontend store against main domain types). Expected: all fixture/backend imports resolve only inside the frontend checkout. Actual: ancestor symlinks allowed mixed candidates; prior root/fixture results cannot establish isolation. Fix: `apps/desktop/scripts/fixture-links.mjs` materializes only the four existing root-lock workspace links in ignored frontend `node_modules`, checks declared package identities and actual entry resolution for root/CLI/package importers, refuses existing or nested foreign aliases without rewriting them, and is invoked by the fixture launcher. No main or backend file changes. Regression: three disposable link tests, actual frontend import resolution (12 entries), corrected root typecheck and focused fixture/host suite pass. Independent review pending; integrator must reconcile concurrent bug IDs on merger.

## UI-BUG-042 — Electron ESM startup stalls (UI-0-03, 2026-12-29)

- **Reproduction/expected/actual.** User's Mac terminal ran `pnpm run test:native`: build succeeded, but no native report appeared before the launcher killed Electron at the 30-second cap. Expected catalogue window, fixture check and report. The separate Codex GUI restriction still aborts Electron with SIGABRT, so the Mac hang cannot be independently reproduced here.
- **Likely root cause.** `src/host/main.mts` awaited `app.whenReady()` at module scope. Electron's ESM entry must finish pre-ready initialization; awaiting readiness during entry evaluation can prevent readiness itself. See [Electron ESM guide](https://www.electronjs.org/docs/latest/tutorial/esm). This is a reproduced source-level defect, not yet confirmed as the sole cause of the user's native hang.
- **Fix candidate.** Keep trusted profile setup synchronous, register `app.whenReady().then(start)` without entry-level await, handle startup rejection, and emit opt-in stage diagnostics for readiness, window creation, renderer load, bridge check and capture. No security flags or timeout relaxed.
- **Regression.** The new TypeScript AST test in `apps/desktop/tests/host.test.ts` failed before the fix (four entry-level awaits) and passes after it. Desktop strict typecheck/build and 12/12 focused tests pass. Native Mac rerun required; UI-BUG-042 remains unverified.

- UI-BUG-042 native recheck: user terminal completed every startup stage and all seven native smoke checks passed; stored screenshot hash verified against the JSON. Startup hang no longer reproduces on this Mac candidate. This recheck is implementation evidence, not independent phase QA.

## UI-BUG-043 — Tailwind utility names distort catalogue buttons (UI-0-03, 2026-12-29)

- **Reproduction.** Inspect successful native screenshot `apps/desktop/.cache/native-smoke-8Xy1Qf/native-smoke.png`: idle outlined buttons have an unintended bright outline and wide controls squeeze the fixture action label. Built CSS includes Tailwind `.size-28` setting both width and height and `.outline` setting an outline; custom classes reuse these names. Expected intrinsic button width, exact 20/24/28 px height and focus ring only when focused.
- **Fix candidate.** Namespaced custom variant/size classes across button, overlay and navigation wrappers without changing tokens or library behavior. Static component regression failed before fix and passes afterward. Added native smoke sizing/outline and fixture label fit assertions. Desktop typecheck/build and 13/13 tests pass; current native visual recheck pending.

- UI-BUG-043 native recheck: user-terminal smoke `native-smoke-BDPrdJ` passed all eight checks; measured button heights 20/24/28 px, natural widths about 50.6 px, no idle outlines and fixture label fits. Screenshot SHA-256 `1b7b1a74e6100686abcd92720d28ba0e7146634c14cb2db02fba0484dde74ebc` verified and visibly corrected. No longer reproduced on that candidate.

## UI-BUG-044 — native catalogue keyboard checks fail (UI-0-03, 2026-12-29)

- **Reproduction/actual.** User terminal `native-smoke-w0aHO6`: 9/13 checks passed, with `dialogOpened`, `dialogFocusReturned`, `panelTabArrow`, `panelTabClose` false. Window, renderer/fixture, button sizing, capture and checkbox Space passed. Report and screenshot digest verified (`948fd25a9609dd20cb9467dce7dacc90ab714813daec100cc689ccf89b3de57b`). Expected all 13 checks.
- **Investigation.** Previous input driver used Electron accelerator strings and immediate keyDown/keyUp pairs without explicit Chromium DOM key/code/text or focus snapshots. Native symptom is reported, but whether the problem lies in input dispatch, focus behavior or Base UI composition is not yet proven. Do not mark app behavior fixed.
- **Fix candidate / diagnostic isolation.** Use built-in local Chromium input dispatch with explicit key/code/virtual-key/text mappings, only in the opt-in disposable smoke process, browser debugger always detached. No debug port or renderer bridge changes. Preserve all five original keyboard assertions; independently attempt tab close even if arrow navigation fails. Record focus/selection/dialog snapshots. Static key mapping test and all desktop checks pass; native recheck required. If it still fails inspect snapshots before modifying component behavior.

- UI-BUG-044 native recheck: `native-smoke-65ZGT1` passed 13/13 (dialog open, Escape focus return, checkbox toggle, panel arrow and close all true). Screenshot SHA-256 `948fd25a9609dd20cb9467dce7dacc90ab714813daec100cc689ccf89b3de57b` matched. No component logic change was required for this rerun; prior failure was consistent with the original keyboard test driver. Full keyboard and VoiceOver QA remain open.

## UI-BUG-045 — resize collapse smoke targets overwritten button slot (UI-0-03, 2026-12-29)

- **Reproduction.** Frontend worktree a26fb48 plus owned candidate, user-terminal `pnpm run test:native`, report `native-smoke-MV20h8` (21/23, exit 1). Screenshot digest independently matched `f78d42896142d808940277fbbcf971f4f2459aacc30d4d2d916323d6280e024b`. Keyboard resizing and session layout save passed: width 212 → 185.5 px; saved right/expanded 35. Collapse and restore failed; width remained 185.5 px. Expected both actual width and accessible expanded state to change, then return to the saved width.
- **Root cause of test targeting failure.** The shared RegistryButton sets `data-slot="button"` after spreading props, overriding the resize toggle's proposed slot. The smoke selector therefore cannot locate that button. This is not evidence that the underlying imperative collapse operation fails when invoked.
- **Fix candidate.** Keep canonical slot, use separate scoped `data-resize-toggle` keyed by split id; target the actual button. Native assertions unchanged; add focus flags, collapsed width and collapsed saved layout to diagnostics.
- **Regression.** Static rendered-button hook assertion fails before fix (8/9 component tests), passes after (9/9); desktop strict typecheck, build and 19/19 total targeted tests pass. Native Mac rerun required, UI-BUG-045 remains unverified; independent QA pending. Integrator must reconcile bug ids if a concurrent main entry uses the same number.

- UI-BUG-045 native recheck: `native-smoke-ZkTi7V` confirms all four resize checks true. Toggle/handle focus true; panel 212 → 185.5 → 0 → 185.5 px, saved right/expanded 35 restored. Prior selector failure no longer reproduced. Overall report remains failed 22/23 because of separate select check; screenshot digest matched. Not independent QA.

## UI-BUG-046 — intermittent select keyboard handoff in native smoke (UI-0-03, 2026-12-29)

- **Reproduction.** User Mac `pnpm run test:native`, `native-smoke-ZkTi7V`, 22/23; `selectOpened` true, `selectKeyboardChoice` false. The focused element at opening snapshot was still the Outline combobox button (previous passing receipt had the Outline option focused). At final snapshot the button remained Outline instead of Ghost. All resize checks passed. Expected keyboard ArrowDown then Enter to select Ghost and close.
- **Hypothesis.** The original driver checks listbox presence, not actual asynchronous focus transfer, then sends keys. Current evidence is consistent with timing, not sufficient to rule out a product-select defect. No component change claimed.
- **Candidate diagnostic/fix.** Wait within existing bounded stage timeout for actual Outline option focus before ArrowDown and Ghost option focus before Enter; record both focus observations. Final selected value/closed check remains required, dismiss leftover listbox only after recording failure to isolate subsequent tests. No retry or forced choice. Native rerun pending; cannot reproduce in GUI from Codex sandbox. Integrator must reconcile IDs if main has concurrent entries.

- UI-BUG-046 native recheck: `native-smoke-xipvMV` 31/31 all true, select handoff and Ghost selection passed on pinned candidate. No longer reproduced in this run; no assertion of a broader select fix or independent acceptance.

## UI-1 independent QA findings (2026-12-29)

- **UI-BUG-047 — Rapid project navigation shows spurious busy.** Severity S3; owner UI-1-04. Independent reviewer identified on build `aea4336839aca9e4c39554c3bfb0b3f6ae02789e72e3a3210a06802110c64a13`: select A then B before A CLI read completes; old renderer issues concurrent read, host deliberately returns busy, A result discarded and B stays error. Expected latest project loads when prior read settles. Source inspection and existing real-host busy regression support diagnosis; native reproduction not run. Candidate fix: renderer-wide serial queue, skip superseded queued reads, discard stale results, keep host exclusive guard. Static regression failed before fix, passes after; delayed A→B→C behavior and queue recovery on rejection locally pass. Native/independent recheck pending.
- **UI-BUG-048 — Missing Cmd+Return registration confirmation.** Severity S3; owner UI-1-03; QA-F1.2-05. Independent reviewer identified no handler in prior modal. Expected ⌘Return confirms only valid nonpending selection. Source-level regression failed before fix, passes after; added opted-in guarded keyboard handler, rejects plain/modifier-shift/repeat; native first-stage smoke now focuses a different dialog button and sends Chromium Meta+Enter, then requires actual registration. Native run pending.
- **UI-BUG-049 — File drop message lacks folder-specific guidance.** Severity S4; owner UI-1-03; QA-F1.2-04. Independent review found path validation yields generic scope error for ordinary file. Expected 'Drop a folder.' Candidate uses only drag entry metadata in renderer, does not read arbitrary path/content, leaves unknown entries to existing host guard. Source regression failed before, passes after; helper tests pass. Actual Finder confirmation pending.

Local regression 33/33, strict desktop/root typecheck, build and lint passed. Candidate fingerprint `98e080b109918b76702d2c7e2de7465852e3a8e6a0aba7be226e8e504f88fb67` (53 files). Preserve proposed/fixed-unverified status until exact-candidate recheck; integrator reconciles IDs if main uses same numbers.

- UI-BUG-047–049 recheck (2026-12-29): independent focused 5/5 regression tests and source repair review pass. UI-BUG-048 native first-stage confirmKeyboardFocus and actual registration after Chromium Meta+Enter pass on repaired combined candidate; actual macOS keyboard action is not independently observed. UI-BUG-047 actual rapid native navigation and UI-BUG-049 actual Finder drop still unverified. Full evidence: [UI-1 receipt](tests/UI-1.md). Preserve original failure history.

- UI-BUG-050 — Contract fixture module failed in source-only Node tests. S3 development tooling, UI-2-04, 2026-12-30, frontend parent e6ceb3d. Expected native TypeScript tests load source and compiled host loads emitted JavaScript. Actual first foundation run failed ERR_MODULE_NOT_FOUND for contract-fixture.mjs; the .mjs source import did not exist. Fix: source .mts import, host rewriteRelativeImportExtensions, renderer noEmit TS import permission. Regression: real fixture test imports and exercises the module; full desktop strict typecheck/build and 42 local checks pass. Independent review pending.

- UI-BUG-051 — Native project smoke false-negative after five new UI-2 assertions. S3 QA tooling, 2026-12-30, owner frontend UI-2-07. Repro: exact build f1cf3953ec2ddc444ca4177c760f5f400a7e4659c60ac7ee3649662fdcb9216e; user Terminal `pnpm run test:ui01`, evidence projects-smoke-UrWjei. All 35 reopen assertions true, no exception, but stage returned false; stale hard-coded expected count was 30. First stage and 61 catalogue/event/diff assertions passed. Fix: freeze exact 13/35 required assertion identities, reject missing/substituted/false/extra keys and any failure; retain both extra UI-2 PNGs in evidence (old launcher omitted them), require evidence files on passed stage, correct report limitation text. Regression accounts for every key and replays original report through corrected check, both stages true; focused host 5/5, strict desktop/root typecheck, lint/build pass. New fingerprint 75460dc4d26dee56fcbef653ef437f217db9f7e4d45c4e93e041c5094cf83df0/55; exact rerun and independent review pending. Original failed report remains unchanged.

- UI-BUG-051 repaired exact-build recheck: user Terminal projects-smoke-8LPFAj passed both stages, all 109 native assertions across combined reports true, all eight stored PNG hashes verified. Independent review remains pending.

### BUG-042 frontend continuation validation — 2026-12-30

Revalidated the preserved repair from frontend parent 81b43b8 without editing either lock: YAML value comparison preserves six original importers and exact desktop importer/package/snapshot union; fresh isolated offline frozen install reused 277 packages, downloaded zero, scripts disabled. Root/desktop fixture suites, strict typechecks, lint and build pass in that copy; current desktop fingerprint matches 117 retained native assertions and nine PNG hashes. Distinct independent review/committed candidate pin remain outstanding; IMPLEMENTED_UNVERIFIED unchanged. Existing root format failure is only unchanged generated desktop lock. Native smoke launch in managed session SIGABRT before report; no new native pass. Full results: tests/UI-012-ACCEPTANCE-2026-12-30.md. No speculative startup repair or new defect inferred.

## UI-BUG-052 — submitted desktop launch state was not inspectable after remount (2026-12-30)

- Scope: new UI-4 test-workspace implementation, frontend owner Codex. Found during self-review, before native acceptance. Expected: a restored submitted run exposes its exact prepared consent record and cannot present a fresh Start. Initial renderer held preparation/submission only in component state and retained just the run key; remount lost the displayed consent/submission context. Host journal already refused repeat submission, so no duplicate provider run was observed or claimed.
- Root cause: persistent host intent had no scoped read operation for renderer recovery. Fix: closed launch-read action validates project/Session/plan/task/run binding and returns exact saved preparation/submitted state; Restore launch loads it with consent reset and Start disabled for submitted intent. Unknown transport outcome stays submitted, observed/reconciled rather than retried.
- Regression: focused execution test reopens the host bridge, reads submitted state, refuses duplicate start/prepare and counts exactly one command attempt under controlled transport loss. Scratch removal of submitted-start guard falsifies the same regression (8 pass/1 fail); corrected source passes 9 focused cases. Expanded desktop total 57 pass; native remount/VoiceOver/visual confirmation unverified. Status IMPLEMENTED_UNVERIFIED, self-reviewed only. No backend/policy weakening.

BUG-042 preserved root lock repair remains unchanged through this implementation; script-only manifest updates add no dependency. Current frozen offline install passes. No phase acceptance inferred; unchanged generated desktop lock format warning persists.

## UI-BUG-053 — launch parser accepted an unrecognized consent field (2026-12-30)

- Scope: new frontend native-launch v1 adapter, found by self-review before native acceptance. Expected: unknown launch schema fields fail closed even if the backend digest is internally consistent. Actual initial parser checked selected known fields and the digest but accepted additional fields that the approval view did not explain. A controlled extra-field response reproduced acceptance; no backend-side effect or real exploit was demonstrated.
- Root cause: incomplete closed-schema validation of the launch object. Fix: require the exact v1 field set and validate nested goal, acceptance, brief, provider driver, environment and workflow references before persisting/exposing consent. Launch provenance is inspectable in the review.
- Regression: new test recomputes a digest with an unknown field; pre-fix 11 pass/1 fail in execution/profile/diff suite, corrected 12/12 pass. Strict typecheck passes. Status IMPLEMENTED_UNVERIFIED, self-reviewed only; backend/native integration remains unverified. Original failed diagnostic retained at /tmp/flock-ui34-schema-before.log.

## UI-BUG-054 — desktop rejects every launch from backend 03c80ec (2026-12-30)

- Severity S2; scope UI-3 execution host (`apps/desktop/src/host/execution.mts`), against native-run backend `03c80ec`.
- Reproduction: the unmodified bridge, the backend's `run.prepare` and its fake provider (`tests/fake-t3.ts`). Expected: the prepared launch is returned for consent. Actual: `unsupported_schema`, "Backend result does not match desktop execution v1." A 30,000-character permission request likewise made `status` fail.
- Root cause: the host accepts an exact launch field list, written before the backend added `agentSettings`; it also capped approval detail at 20,000 characters while the backend sends up to 64,000.
- Fix: require `agentSettings: "isolated"` as part of the launch; raise the approval detail cap to 64,000.
- Regression: two cases in `apps/desktop/tests/execution.test.ts`. With them added and the fixture updated, 6 of 12 failed before the fix and 12 of 12 pass after.
- Not covered: the app does not yet show `deadlineAt`, `detailTruncated`, `repositoryUnchanged` or `worktreeUnreadable`. Independent review pending.

## UI-BUG-055 — the native host outlives the app (2026-12-30, open)

- Severity S3; scope UI-3 host. Backend `f194fb2`, app `10f1251`.
- Reproduction: start the local native host, then close the window. Expected the host to stop or the user to be asked; actual `native-server.ts` and its `t3 serve` child keep running and `t3/server.json` remains. No fix yet.
- 2026-12-30 backend part (`b810cce`): the host writes a heartbeat, refuses a second instance and stops on `host.shutdown` for its own instance id; a stale descriptor is ignored. Regression `tests/host.test.ts`. Still open until the app calls it on close.

## UI-BUG-056 — backend error messages are replaced by generic text (2026-12-30, open)

- Severity S3; scope UI-3 host (`projects-fixture.mts`).
- Reproduction: Prepare launch with a host that cannot read the provider login. Backend: `invalid_state`, "Provider is auth_required: the native login is not authenticated". App: "The Session or contract is no longer current. (invalid_state)". No fix yet.
- 2026-12-30 backend part (`b810cce`): CLI error messages are plain text of at most 500 characters, safe to show as they are. Still open until the app shows them.

## Integration launcher gap — 2026-12-30 (no original bug closure)

The combined checkout still selected the legacy no-backend test profile by default because normal startup passed no backend pin. An additive selector regression failed before implementation and passes afterward: committed native backend in the same checkout is now selected and exported; dirty backend files are excluded. Explicit backend overrides and disposable modes retain their behavior. Existing UI-BUG-055/056 and status/permission gaps are not fixed by this integration. Original source branches are unchanged; implementation is in the isolated integration candidate described in Docs/engineering/INTEGRATION-STATUS.md.

## BUG-057 — a failed run's report reached the next agent as finished work (2026-12-30, fixed)

- Severity S2; scope team messages, introduced and fixed on `core/backend` (`1e7d5ee`, unreleased).
- Reproduction: `tests/team.test.ts`, first case: the writer's first run fails its check, the repair passes. Expected the reviewer to receive only the report of the passing run; actual it also received the failed run's report, headed "Task build is finished".
- Root cause: the handoff is written when a run succeeds, before any check, and pending handoffs were all delivered.
- Fix: a handoff is delivered only when its source run is the verified run the launch builds on; its wording now says the checks passed. Regression assertion failed before the fix and passes after.

## BUG-058 — the native host crashes if its server is slow to name its environment (2026-12-30, fixed)

- Scope: `apps/cli/src/native-server.ts`. Found when `tests/host.test.ts` failed once in a full run (`host never became ready`, 534/537) after passing in earlier runs.
- Reproduction: the test's stand-in `t3` writes `userdata/environment-id` 1.5 s late. Expected the host to wait; actual it exits on a missing file (two cases fail the same way), leaving the spawned server running.
- Root cause: readiness was a successful `workflow list` alone, and the file was then read unconditionally. Whether the real T3 can list before writing it is unobserved.
- Fix: readiness also requires the file. The delayed stand-in stays in the test. Before the fix 2 of 4 fail; after it 4 of 4 pass.

## Core desktop repair checkpoint — 2026-12-30, Codex

- **UI-BUG-055:** desktop implementation added authoritative `host.status` startup checks and instance-bound `host.shutdown`; it never signals a descriptor PID. Quit lists unsettled runs/advice, requires explicit interruption consent and confirms stopped health. Window close is intercepted before destruction so declining preserves the window. Deterministic lifecycle test covers declined consent, changed owner, starting state and shutdown confirmation. Actual native reproduction/recheck remains unverified because Electron aborted in macOS application registration before app checks. Keep the original failure/history and open native gate.
- **UI-BUG-056:** the old host replaced a structured backend refusal with its static wording. The new bounded parser preserves native plain text (500 chars, no controls), including unknown codes as failures; structured exit-1 faults are also parsed safely. The real duplicate-project fixture now expects the backend's exact message. Parser and real CLI fixture rechecks pass; GUI rendering is unverified.

## UI-BUG-057 — permission safety metadata discarded (2026-12-30, implemented/unverified)

Fixture reproduction: the old run projection retained `detail` but omitted `acceptable`, `detailTruncated` and `expiresAt`; the UI enabled acceptance whenever detail was nonempty. Expected: refuse blank, incomplete, truncated or expired requests. Root cause: projection/UI predicates were narrower than the new native contract. Regression first failed on missing metadata; projection now preserves those fields and computes conservative acceptability, and the UI checks it plus the deadline. Cases cover missing legacy fields, whitespace, truncation, expiry, invalid dates and explicit backend refusal; pass. Backend remains authoritative for the actual response. Native recheck unrun.

## UI-BUG-058 — project scope alone could supervise another Session's run (2026-12-30, implemented/unverified)

Frontend core bridge regression supplies a valid project/Session and a run listed under a different Session. Expected: no permission/status/stop operation reaches that run. Root cause in the initial new bridge: project/Session existence alone did not bind `runKey` to the Session. Fix: obtain the project's authoritative run list and require the exact Session before any run supervision. Test asserts only `run.list` is dispatched for a foreign run; pass. No backend implementation changed and no real provider was contacted.

Native environment limitation is preserved separately: the core smoke launch exits with SIGABRT and produces no report. Diagnostic `Electron-2026-12-30-195601.ips` shows `_RegisterApplication`, `GetCurrentProcess` and AppKit menu-bar initialization on the triggered thread. This is not a successful native recheck or evidence that a renderer screen caused the crash. No sandbox, signing or credential settings were changed.

## UI-BUG-059 — blank optional atlas search query rejected (2026-12-31)

Opening Memory sends `atlas.search` with `query:""`; backend optional query accepts omission but rejects blank strings. Expected initial places listing; actual `invalid_input: Expected nonblank text`. Frontend renderer now omits blank query; host normalizes legacy blank/whitespace optional queries before dispatch. Regression failed first (field present), then passes: 8/8 focused gateway tests; desktop typecheck passes. User screenshot reproduces original error. Recheck 2026-12-31 in the running candidate (build `2568f80a…`): Map opens, searching `math` and a blank search both return places with no error; backend refusal handling not exercised. Backend unchanged. Broader design/flow defects are DF-01..09 in DESIGN-FIDELITY-AUDIT.md.

## UI-BUG-060 — sending a goal can return `busy` while the Conductor screen loads (2026-12-31)

Reproduction: `launch.mjs --projects-smoke` on the candidate before this change; the restart stage failed 17 checks, the first being `proposalCreated` (no routing card after Send goal). Expected a proposal. Cause (inferred from code and confirmed by the recheck, the error text was not captured in that run): the planning form mounted with the Conductor screen and called the host outside the renderer's serial queue, and the host accepts one command at a time. Fix: the form is mounted only when its dialog is opened, and its calls go through the queue. Recheck: restart stage 42/42, also within the original 45 s limit. Regression: the existing projects-smoke `proposalCreated` check.

## UI-BUG-061 — core smoke test reported success without running (2026-12-31)

Reproduction: with the desktop app open on the saved test workspace, run `launch.mjs --core-smoke`; exit 0, no report. Expected the checks to run, or a failure. Cause: the test used the saved workspace, the second instance lost the single-instance lock and called `app.exit(0)`, and the launcher did not require a report. The database was unchanged. Fix: core smoke uses a throwaway workspace, fails without `core-smoke.json` or with `passed` not true, and has a 240 s limit. Once it ran, two test defects surfaced and were fixed: unretried `busy` replies during setup, and `openProject` looking for a button labelled exactly "Captions". Recheck: 23/23. Note: `--projects-smoke` and `--smoke` already used their own fixtures.

## BUG-059 — Claude Max 20x subscription refused at launch (2026-12-31)

Reproduction: on a machine signed in with Claude Max 20x, start the native host and run `agent.capabilities` or `team.prepare`. Expected a launchable Claude provider. Actual `subscription: "unsupported"` and `invalid_state: A confirmed native subscription login is required`, so no agent run can start. Observed: T3 0.1.18 reports `auth.type` "Claude Ultra"; `claude auth status` reports a first-party claude.ai login, `subscriptionType: max`. Cause: T3's `claudeSubscriptionLabel` names the 20x plan "Ultra"; `packages/runtime/src/provider/t3.ts` accepts only pro, max, team and enterprise (same class as BUG-048). Scope: every Claude launch and advice turn for that plan. Fix (approved by the user 2026-12-31): accept "ultra" in the adapter. Safety: T3 gives API-key, Bedrock, cloud and custom-endpoint logins their own auth types before any plan name (read in its bundle). Regression: `tests/provider.test.ts` "only the host's paid Claude plan names count as a confirmed subscription", failed before the change and passes after. Recheck against the live host: pending; the test workspace runs the pinned committed backend, which does not include this uncommitted change. Status: implemented, unverified live.

## BUG-060 — a Finder `.DS_Store` blocks every launch (2026-12-31)

Reproduction: browse a registered repository that has no ignore rule for `.DS_Store`, then call `team.advance` or `run.prepare`. Expected a launch, or an error naming the file. Actual `invalid_state: Commit or set aside repository changes before dispatch`; `git status` shows only `?? .DS_Store`. Worked around in the disposable practice repository by adding it to `.git/info/exclude`; product code unchanged. Also observed: `team.advance` in that state returns the refusal on stderr with empty stdout. Status: open.

## UI-BUG-062 — composer claimed the Session had no agent while loading (2026-12-31, implemented/unverified)

Reproduction: open a Session and read the composer before its records arrive (seen in the seeded `session-conversation` capture). Expected no claim about agents until they are known. Actual "Add an agent to this Session in Team to send a message". Cause: an empty initial member list was treated as an answer. Fix: show "Loading the agents in this Session…" until members are read. Regression: no automated check. Recheck: typecheck and tests pass and the loaded state reads correctly in the capture; the loading line itself was not captured. The capture step now waits for the records before its screenshot.

## UI-BUG-063 — core smoke screenshot fails when the window is covered (2026-12-31)

Reproduction: run the core smoke while another app's window fully covers it; three runs ended `UnknownVizError` at the first screenshot after 13 passing checks. Expected a screenshot. Cause (confirmed by a diagnostic on the built copy): Electron reports the window visible while the page is `hidden`, so no frame exists; a second request succeeds. Fix: the harness retries `capturePage` once; assertions unchanged and a screenshot is still required. Recheck: 23/23. Separately, one step assumed the Session loads within 10 s; it now waits up to 30 s for the same text (see UI-BUG-064).

## UI-BUG-064 — a Session takes several seconds to load (2026-12-31, open)

Observed in a covered test window on a loaded machine: each host read took 0.8–1.5 s and the Session needed about 9 s to show its records. The same read from a terminal took about 0.2 s. Inference, not measured: macOS slows a covered app and its child processes, and a front window would be nearer 2 s. Cause of the total: the host runs one command at a time and the Session screens need six reads besides plan and goals. Partial fix: Team appears before the message history is read. Remaining: Conversation waits for all of them; front-window timing unmeasured; fewer or combined reads need a backend change.

## Review findings on the desktop repair (2026-12-31)

A read-only reviewer pass over the uncommitted desktop code. "Traced" findings were followed through the code, not reproduced in the running app; all are **implemented, unverified** and keep this history.

## UI-BUG-065 — Sending a message could post it twice or erase the next draft (2026-12-31, implemented/unverified)

Reproduction and actual: After Send, the composer stayed editable with the sent text until a full refresh finished; Enter again posted a second message, and new typing was cleared. Cause: `send` awaited the refresh before reporting success. Fix: Success is reported once the message is stored; the draft is cleared only if it still equals what was sent. Regression: none automated (React hook; no harness).

## UI-BUG-066 — "Stop team" could be silently ignored (2026-12-31, implemented/unverified)

Reproduction and actual: Approve a permission, then Stop while the answer is queued: advancement stopped but `team.stop` was never sent. Cause: Stop shared a request hook that drops calls while busy. Fix: Stop has its own caller, is disabled while in flight and says when it was not sent. Regression: none automated.

## UI-BUG-067 — "Keep" approved memory text the person was not shown (2026-12-31, implemented/unverified)

Reproduction and actual: A candidate's body never appeared, though agents receive title plus body. Cause: The screen read only title and summary. Fix: Candidates are read with `memory.render` and shown in full; Keep stays off until then. Regression: `tests/memory-records.test.ts` (body matches the backend renderer); seeded capture keeps a learning after its text appears.

## UI-BUG-068 — Editing a rule destroyed its body, summary, sources and details (2026-12-31, implemented/unverified)

Reproduction and actual: Fix a typo in a rule's title: the body became the title. Cause: The edit rebuilt a new proposal from the title alone, against whatever revision was loaded at save time. Fix: The edit starts from a pinned revision, shows the body and carries every unedited field. Regression: `tests/memory-records.test.ts`; seeded capture edits a title and reopens the untouched body.

## UI-BUG-069 — Half-finished add or edit left a confusing state (2026-12-31, implemented/unverified)

Reproduction and actual: Propose or revise succeeds, approval fails: Add again proposed a duplicate; an edited rule left the list. Cause: The two commands were treated as one. Fix: The stored text is listed for Keep, the input is cleared and the message says it is saved but not approved. Regression: none automated.

## UI-BUG-070 — A failed Memory action lost its error at once (2026-12-31, implemented/unverified)

Reproduction and actual: Make any decide/propose call fail: the message disappeared as the list reloaded. Found while fixing 067. Cause: The reload cleared the shared error state. Fix: Action errors are held apart from read errors. Regression: none automated.

## UI-BUG-071 — "Make it a rule" could add the same rule repeatedly (2026-12-31, implemented/unverified)

Reproduction and actual: Make a rule from a learning whose subject differs from its title; the button returned. Cause: The new rule took the title as subject; the button re-enabled before the reload. Fix: The rule takes the learning's subject and full text, with a one-line summary as the backend requires; buttons stay off until the reload ends. Regression: `tests/memory-records.test.ts`; seeded capture.

## UI-BUG-072 — A new team grant rewrote older turns as unchecked (2026-12-31, implemented/unverified)

Reproduction and actual: Run the team again: earlier passed or failed turns read "No check result is recorded". Cause: `team.status` returns only the latest grant. Fix: Such turns say the latest team run holds no result for them. Loading older grants is a backend gap: no command lists them. Regression: `tests/session-records.test.ts`.

## UI-BUG-073 — "Verified" shown for a revised plan (2026-12-31, implemented/unverified)

Reproduction and actual: A grant completed for r1 while the plan was r2: header, Team and board still said verified. Cause: Only Plan compared the grant's plan revision. Fix: Header and Team drop results of another revision; the board says Plan changed. Regression: `tests/session-records.test.ts`.

## UI-BUG-074 — A check could read Passed while the gate called it missing or stale (2026-12-31, implemented/unverified)

Reproduction and actual: Two criteria passed on different candidates. Cause: Only the gate's existence was checked. Fix: A pass on any build other than the gated one is Stale. Regression: `tests/session-records.test.ts`.

## UI-BUG-075 — Checks did not update while the team ran (2026-12-31, implemented/unverified)

Reproduction and actual: One task verified, its row still said Not run. Cause: The reload key ignored per-task state. Fix: The key includes each task's state and runs. Regression: none automated.

## UI-BUG-076 — The contract pane could open on a different task with Approve on (2026-12-31, implemented/unverified)

Reproduction and actual: Choose another step's contract while one was loading. Cause: The second request was silently dropped. Fix: The last request is queued and runs next. Regression: none automated.

## UI-BUG-077 — Run details stuck on "Reading the run…"; reconcile result vanished (2026-12-31, implemented/unverified)

Reproduction and actual: Open an older turn while the team runs. Cause: One value served both the running and the opened run. Fix: Opened runs are held by run key, apart from the polled one. Regression: none automated.

## UI-BUG-078 — Leaving a Session stopped advancement without saying so (2026-12-31, implemented/unverified)

Reproduction and actual: Go Home while the team runs, then return: the card said Running. Cause: Advancement lives in the Session view. Fix: The card says Not advancing and how to continue. Advancing from above the Session is not done. Regression: none automated.

## UI-BUG-079 — A closed window could slow or strand a running team (2026-12-31, implemented/unverified)

Reproduction and actual: Platform behaviour, not observed: throttled timers, a full-screen hide leaving an empty Space, menu commands on a hidden window. Cause: Defaults of the new hide-on-close path (UIR-16). Fix: No background throttling; leave full screen before hiding; menu commands show the window. A permission request while hidden still sends no notification. Regression: none automated.

## UI-BUG-080 — Typed text was lost (2026-12-31, implemented/unverified)

Reproduction and actual: Change tab, close the Workbench, switch Memory section or press Escape with a form half filled. Cause: Form state lived only in the mounted component; one Escape closed the sidebar and discarded the agent form. Fix: Contract, plan, rule and agent drafts are kept while the app runs; consent boxes are not. One Escape closes one thing. Regression: none automated.

## UI-BUG-081 — Failed first reads were shown as empty (2026-12-31, implemented/unverified)

Reproduction and actual: `session.member.list` fails: "No agents in this Session yet". Cause: One flag meant both attempted and loaded. Fix: Members, messages and runs record success separately; Home names a project whose Sessions cannot be read. Regression: none automated.

## UI-BUG-082 — "Start local native host" skipped the request queue (2026-12-31, implemented/unverified)

Reproduction and actual: Start during a poll: `busy`, and a queued advance could be refused and turn advancement off. Cause: The button called the host directly. Fix: All three buttons go through the queue. Regression: none automated.

## UI-BUG-083 — a finished Session read "0 of 2 verified" after a run that started nothing (2026-12-31, fixed)

Reproduction: in a Session whose tasks have all passed, authorize the team again and choose Run ready tasks. Expected the Session to stay verified and to be told no agent would start. Actual: the run is "complete" in two seconds, its tasks are listed as "pending", and the header read 0 of 2 verified. Seen in the running app on the saved test workspace; no agent started. Cause: the backend skips verified tasks and records none of them in the new grant; the app showed the list literally. Fix: tasks of a completed run count as passed, and the card says another run starts no agent. Regression: `tests/session-records.test.ts`.

## UI-BUG-084 — a run that timed out on a permission request only says to read its events (2026-12-31, open)

Reproduction: start a team run from the app and leave a permission request unanswered for the run's time limit (set to 5 minutes for this run; the card's default is 30). Expected: the thread and the team card say time ran out while a request was waiting. Actual: "The run did not finish successfully; read its events", and the app has no view of those events. Cause, from the stored run: `timeoutMinutes` is 5 and waiting for a permission decision counts against it (`apps/cli/src/native-run.ts`, `deadline`); the request at 12:38:19 had no decision and the run failed at 12:43:11. A finished run's inspection returns no deadline and no requests, so the app cannot state the cause from what it reads. Contract gap: a failure reason on the finished run. Not fixed.

## UI-BUG-085 — the restart step of the projects smoke runs close to its 45-second limit (2026-12-31, open)

Reproduction: `PODS_BUILD_DIR=dist-capture node scripts/launch.mjs --projects-smoke` on this Mac at load 4.6. Actual: it failed twice with a missing `projects-reopen.json` (the step is killed at 45 s), then the step took 48 s with the limit temporarily raised and passed every check, and a third run with the limit unchanged passed. An earlier run the same day passed. Not established: why the step is slow, or whether these changes slowed it. The limit is unchanged.

Update 2026-12-31: with the limit temporarily raised to 240 s, the same step also sometimes fails `staffingNoAdditionalSession`, because the check's session read meets `busy` for longer than its 5 s of retries. In one spell it failed six of eight runs; afterwards four of four passed on the new build and four of four on the pushed `cf65387`, so it is not tied to either. With the limit as written the step takes about 47 s and the run fails. Cause not established.

## UI-BUG-086 — `pnpm start` opened an out-of-date build (2026-12-31, fixed)

Reproduction: change the desktop source, then run `pnpm start` in `apps/desktop` without building. Expected the current app. Actual: the old `dist/` loaded and stopped with "UI-0 requires the trusted fixture launcher" in an error dialog, seen by the user. Cause: `start`, `start:test-workspace` and `start:test` ran the launcher without building; the old host did not know the saved-data folder. Fix: all three build first. Regression: none automated; rechecked by running `pnpm start`.

## UI-BUG-087 — every refused folder read “Choose a Git repository root” (2027-01-01, implemented/unverified)

Reported by the user with a screenshot of the New project dialog. Candidate: `core/backend` over `c87c61a`, saved-data and test-workspace modes. Reproduction: choose a folder with no Git, a subfolder of a repository, a linked worktree, or a folder reached through a symlink. Expected (F1.2, IX-F1.2-03/04): the typed cause under the folder block. Actual: “Choose a Git repository root. (wrong_repo)” for all of them. Which folder the user chose was not recorded. Cause: `choose` in `projects-fixture.mts` tested every condition in one expression, and a failure to save the choice was caught into the same message. Fix: `folder-problem.mts` names the case (no Git; inside a project, naming it; worktree, naming the main folder; Git data elsewhere; symlink; unreadable; not a folder), and a failed save says so. Which folders are accepted is unchanged. Regression: `UI-BUG-087 a refused folder names the reason it was refused` in `apps/desktop/tests/projects-fixture.test.ts`; it failed before the fix and passes after.

Recheck: desktop tests 28 + 22 + 62 pass, desktop and root typecheck pass, lint 0/0; format flags only `apps/desktop/pnpm-lock.yaml`, not changed here. In the real app built into `dist-capture`, folders dropped through the DevTools protocol showed the no-Git, worktree and subfolder messages at 1440×900 and 1280×800 (`apps/desktop/.cache/capture-W2LuTx`, a temporary capture step in the build output only). A dropped file is rejected earlier by the dialog with “Drop a folder.”; the capture step waited for the host's error code and timed out there. The same run failed `conductor-chat` with `UnknownVizError`, not investigated. Before state: the user's screenshot, not at the reference sizes.

Still open: errors from Create project are unchanged (one message covers both unsupported Git settings and submodules, and damaged `.git` data still reads “Choose a Git repository root”). The dialog already differs from F1.2 (no name or purpose fields, separate Choose button); not changed. Native Finder picker not exercised. No independent review.

## UI-BUG-088 — agent replies showed raw Markdown (2027-01-01, implemented/unverified)

Reported by the user with a screenshot of the Conductor chat. Candidate: `core/backend` over `c87c61a`, uncommitted. Reproduction: ask the Conductor for a list of milestones. Expected: bold, headings and lists drawn. Actual: literal `**` marks in one unbroken block; the focused composer also drew a second box inside its border. Cause: the chat printed the reply as plain text; the Session thread had its own formatter for bold and code only; agent final replies and the document pane were `<pre>`. The CMP-28 Markdown component had not been built. Fix: `components/markdown.tsx` with `markdown.css`, used in those places; ticket and team lines format inline. No new dependency, no HTML, no images, no navigation. Approval and digest views (contract documents, check code, knowledge prompt, memory decisions) keep exact raw text. Screens F2.3, F3.1, F4.1; IX-F2.2-10, IX-F2.3-01, IX-F3.1-10 (Copy still copies the raw message). Regression: two renderer tests in `apps/desktop/tests/component-contract.tsx`.

Recheck: desktop tests 28 + 28 + 62 pass, desktop typecheck pass, Prettier and oxlint clean on `apps/desktop/src` and `tests`, measured with the other uncommitted work in this worktree. Real app through `pnpm run capture`, written sample reply, 1440×900 and 1280×800: `apps/desktop/.cache/capture-lB0Vc7` (`conductor-chat`, `conductor-chat-reply`). Before state: the user's screenshot, not at the reference sizes. That run failed `session-memory-learnings` (“No Session to seed”) and `session-memory-rule-edit` (timed out); an earlier run, `capture-trEO7H`, took all 66 images with no failure; two other runs failed `conductor-chat` with `UnknownVizError`. Causes not investigated. Not observed in the app: a live Claude reply, an agent message in the Session thread, an agent final reply, the document pane. No independent review.

## UI-BUG-089 — the Conductor chat preselected the oldest Opus (2027-01-01, implemented/unverified)

Found by Claude while capturing the composer before UIR-19. Candidate: `core/backend` over `c87c61a`, uncommitted. Reproduction: open the Conductor chat with Claude ready and choose nothing. Expected: the newest Opus. Actual: `claude-opus-4-5`. Cause: `preferred` took the first slug containing `opus` from the host's A to Z list. Fix: sort newest first (`model-names.ts`) before choosing. Regression: `UI-BUG-089 the Conductor defaults to the newest Opus` in `component-contract.tsx`; the before capture shows the old choice, the test passes after.

## BUG-090 — an uncommitted project failed team start as "Local CLI operation failed" (2027-01-01, implemented/unverified)

Reported by the user with a screenshot of the Conductor chat. Candidate: `core/backend` over `7e3b157`, uncommitted; the app was running the pinned backend `f31602a`, saved-data mode, against the registered project `/Users/yash/Claude/Bookmarks`. Reproduction: register a project whose repository has been initialised and staged but never committed (`git init`, `git add`, no commit), ask the Conductor for a team, then press Approve and start. Expected: a refusal that names the cause, as every other start refusal does ("The check already passes…", "…secrets file"). Actual: a red `Local CLI operation failed (internal_error)` under the proposal, exit 1, with the reason dropped; no plan, grant, agent or check run, and nothing in `command_journal` to say why.

Two defects, one symptom. Root cause, confirmed by reproduction against the pinned backend: `captureCandidateIdentity` reads the base commit with `gitBytes(root, ["rev-parse", "HEAD"])`, which on an unborn branch exits 128, so `gitBytes` throws the generic `BuildError("stale_candidate", "Git candidate inspection did not complete")`. The precise guard below it — "Checkout has no supported committed base" — was therefore unreachable for exactly the case it describes. Second, `apps/cli/src/main.ts` lists the error classes whose code and message may be shown, and `BuildError` was not among them, so a typed refusal fell into the catch-all that exists for unexpected faults: code `internal_error`, message replaced, exit 1 claiming a crash. `RecoveryError` was missing from that list too and is reachable the same way. `RoutingError` is also absent but has no caller outside `@flock/runtime` today; left as is, recorded here.

Fix: `headCommit` in `packages/integrations/src/build.ts` probes with `rev-parse --verify --quiet HEAD^{commit}`, where an unborn branch is exit 1 with no output and is distinguishable from any other Git failure; it is refused with "This checkout has no commit yet, so there is no base to pin the work to. Make a first commit, then try again". The re-read after capture uses the same probe, so a branch that becomes unborn mid-capture reads as a changed checkout rather than a failed inspection. `spawnSync` moved from `gitBytes` into `gitRun`, which both now use; the Git arguments, environment, timeouts and every other guard are unchanged. `main.ts` adds `BuildError` and `RecoveryError` to the known list. Which checkouts are accepted does not change: a repository with no commit was already refused, and is still refused.

Regression: `BUG-090 a checkout with no commit yet is refused with its own reason` (`tests/build.test.ts`), `BUG-090 a refused checkout keeps its code instead of an internal error` (`tests/cli.test.ts`, through the spawned CLI, asserting exit 2 and the code), and `BUG-090 a project with no commit yet cannot be started, and says why` (`tests/conductor-team.test.ts`, through `conductor.team.start`, asserting no agent started). Negative controls: with `build.ts` restored from `HEAD` the first test failed with "Git candidate inspection did not complete"; with `main.ts` restored from `HEAD` the CLI test failed with `{"code":"internal_error","message":"Local CLI operation failed"}` and exit 1. Both files were restored byte-identical afterwards.

Not done, and not claimed: the user's own project is still uncommitted, so the original screenshot cannot be cleared until it has a first commit. The desktop runs the pinned backend, so the app keeps the old behaviour until the pin moves to a commit carrying this fix. The chat card shows the backend's message as it is; no UI change was made and the app was not launched for this. No independent review.

Verified and committed by the CON-16 session over `1f5719f`, on the user's instruction to settle this before CON-10. Independent recheck on that candidate: root typecheck pass, lint 0/0, and all three regressions pass. Both negative controls were reproduced from scratch rather than taken on trust — `build.ts` restored from `HEAD` fails `BUG-090 a checkout with no commit yet is refused with its own reason`, and `main.ts` restored from `HEAD` fails `BUG-090 a refused checkout keeps its code instead of an internal error`; both files were restored to the fixed state and the diff confirmed unchanged. No code was altered in the course of verifying it. Status history preserved: the candidate above records where the work was written, this line records where it was proved and committed.
