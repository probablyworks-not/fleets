# B2 independent review

Reviewed 2026-12-28 against the local Flock checkout. This is a separate review of the implemented candidate, not an implementation change.

## Candidate and limits

- Canonical root: `/Users/yash/Claude/Flock`; branch `main`; Git reports no commits and all project files as untracked. There is no committed baseline or reviewable implementation diff. The original receipt hashes and session notes are the only prior-candidate record.
- Node `v24.4.1`, pnpm `10.14.0`. The existing dependency tree was present. A clean install was not run because the checkout has no commit/baseline and the prior receipt says the offline pnpm store could not reproduce a clean install. No provider call or subscription use was authorized or performed.
- Production implementation was not edited. Full suite results are current-tree evidence only; they do not replace the missing clean-install proof or the missing live native task.

## Independent outcome by task

| Task  | Outcome                        | Review result                                                                                                                                                                                                                                                   |
| ----- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2-01 | Re-pinned                      | Existing provider tests and source remain consistent with the earlier accepted receipt. No new native call.                                                                                                                                                     |
| B2-02 | Fail                           | Concurrent `reconcile` calls can both redispatch after two certain-absence results. BUG-016.                                                                                                                                                                    |
| B2-03 | Fail                           | Concurrent retry reconciliation performs the same effect twice; a retry can also be re-aimed across task scope; a revoked approval can prevent probing an already-completed effect. BUG-017 through BUG-019.                                                    |
| B2-04 | Partial                        | Current unit/integration evidence supports worktree confinement and lease fencing, but no actual concurrent lease-acquisition race was exercised in this review.                                                                                                |
| B2-05 | Fail                           | Cancelling while `start` is awaiting scheduler dispatch returns cancelled without cancelling the newly dispatched run. BUG-020.                                                                                                                                 |
| B2-06 | Pass for its isolated criteria | Deterministic classification and proposal validation are exercised; invalid and contradictory proposals do not reach the dispatcher. This does not establish full runtime composition.                                                                          |
| B2-07 | Partial                        | Approval and signal checks pass, including BUG-011/012 regressions. Concurrent delivery was not independently raced; the effect gate is not itself an idempotency journal, as the receipt notes.                                                                |
| B2-08 | Partial                        | Routing enforces the supplied account map and policy-declared effort levels. T3 does not provide verified billing-account identity or supported effort levels, so actual account/effort matching is not proven. Quota state also is not durable across restart. |
| B2-09 | Fail for milestone integration | The scan/recovery tests pass, but recovery relies on B2-02/B2-03/B2-05 boundaries that have reproduced concurrency/cancellation defects. Quota state is absent from the recovery scan, and there is no startup command composition.                             |
| B2-10 | Blocked                        | The fake fault suite passes. The required controlled live native task was not run because it uses a real provider account and subscription. The gate also cannot pass while the listed defects remain.                                                          |

These outcomes do not gate B2. No status is promoted to `DONE`.

## Reproduced and verified B2-008 through B2-015

No pre-fix Git revision exists in this checkout, so the original failing candidates could not be checked out and replayed. The current regression paths were exercised in the full suite and their implementation was reviewed directly:

- BUG-008: scheduler rejects a reconcile intent whose fingerprint differs from the stored run (`tests/scheduler.test.ts`, `reconcile refuses an intent that does not match the record`).
- BUG-009: retry re-evaluates permission and a revoked approval blocks a retry (`tests/policy.test.ts`, `a retry re-checks permission and a revoked approval stops it`).
- BUG-010: failed cancel is persisted as uncertain and further cancel is blocked until reconciliation (`tests/scheduler.test.ts`).
- BUG-011/012: request key cannot cross task/Sesh/plan scope; signal key cannot cross request (`tests/signals.test.ts`).
- BUG-013/014: malformed quota reset remains blocked; inherited object-member model/account names do not pass the allowlist (`tests/routing.test.ts`).
- BUG-015: orphaned attempt under an ended assignment is surfaced; current service wraps the paired writes in a SQLite transaction (`tests/recovery.test.ts`). The crash window itself is still not fault-injected, matching the receipt limitation.

The full current candidate suite passed: 1 unit and 167 integration tests, zero skips/cancellations. This confirms the regressions execute, but it is not a replay against pre-fix source.

## New findings

### BUG-016 — concurrent scheduler reconciliation dispatches twice (S1 integrity)

**Affected:** `packages/runtime/src/scheduler/service.ts`; B2-02/B2-10. **Current source SHA-256:** `9c728ef5760ac23c6a16c64bbbda7d6c563b66fb20a65e2b3ea378d348a761e8`.

**Reproduction:** Create an uncertain run by making the first `dispatch` reject. Start two `reconcile(projectId, runKey, sameIntent)` calls together. Hold both `locate` calls until both have returned `null`, then release them. **Expected:** one redispatch at most. **Actual:** both callers dispatch; one bind succeeds and the other rejects with `A confirmed external run cannot be rebound`. Two external runs may already exist, while only one is represented in SQLite. This is a real async race using the current SQLite store and injected scheduler boundary; the full suite's concurrent test only races `start`, not `reconcile`.

### BUG-017 — concurrent external-action reconciliation repeats an effect (S1 security/integrity)

**Affected:** `packages/runtime/src/policy/journal.ts`; B2-03/B2-09/B2-10. **Current source SHA-256:** `4a9b255d2a0138c3312164c6aae43f378cd37e24d16e2cbb36aeefe3601355f5`.

**Reproduction:** Make a permitted `fs.write` action uncertain by throwing from the initial effect. Start two `reconcile` calls with the same key/action. Hold both probes until both return `null`, then release them. **Expected:** one caller claims the retry and the other is refused. **Actual:** both probes run and both retry effects run (`effects: 2`); both calls report success and the final record is completed. The transaction and idempotency claim in `perform` do not protect the retry path.

### BUG-018 — retry reconciliation can re-aim an uncertain record across task scope (S2 integrity)

**Affected:** `packages/runtime/src/policy/journal.ts`; B2-03/B2-09. Same candidate hash as BUG-017.

**Reproduction:** Record an uncertain action for task A. Create a journal with the same store but a policy for task B in the same project. Retry using task B's action with the same idempotency key, operation and target. **Expected:** conflict because the stored action belongs to task A. **Actual:** the effect runs and the returned record is still attributed to task A (`requestedRetryTask: task-b`, `returnedRecordTask: task-a`). The match checks project, key, operation and target digest but not Sesh, plan revision, task, contract or actor.

### BUG-019 — denied retry skips reconciliation probe and loses known completion (S2 integrity)

**Affected:** `packages/runtime/src/policy/journal.ts`; B2-03/B2-09. Same candidate hash as BUG-017.

**Reproduction:** Make an approved `net.send` action uncertain. Revoke the approval, then call `reconcile` with a probe that returns a receipt proving the send already happened and a retry effect. **Expected:** probe first; if found, record completed without retrying. **Actual:** policy is checked before the probe, so the probe is never called and the record is changed to `denied` even though the effect is known to have happened. The fix for BUG-009 correctly blocks new effects after revocation, but its ordering loses evidence about an effect that already landed.

### BUG-020 — cancellation can return before an in-flight attempt dispatch completes (S1 integrity)

**Affected:** `packages/runtime/src/attempts/service.ts`; B2-05/B2-09/B2-10. **Current source SHA-256:** `6178e3445e5932406e4e284f3964375d5c88bf3fa572f7cbe24fba3960b1680d`.

**Reproduction:** Start an assignment with a scheduler adapter whose `dispatch` is held on a promise. Once dispatch is entered, call `attemptService.cancel` before the scheduler returns a run ID. **Expected:** cancellation is serialized with start, or the later run is cancelled before cancellation is reported complete. **Actual:** cancel sees an attempt with no `runId`, skips scheduler cancellation, and returns `cancelled`; after dispatch is released, the adapter has launched a run, the attempt gets a run ID, and start fails when the store trigger refuses changing the terminal attempt. Observed: `cancelReturned=cancelled`, `assignmentState=cancelled`, `attemptState=cancelled`, `attemptRunId=run-1`, `dispatches=1`, `cancels=0`. The task can continue running after the user receives a successful stop result.

## Other architectural and evidence gaps

- **No complete product runtime flow:** `apps/cli` does not compose the Conductor, routing, attempt, policy, scheduler and recovery services into a start-up/run command. `tests/faults.test.ts` composes them directly with injected peers. B4-01 remains the first command-flow composition task; a full intent-to-completion claim is not proven.
- **Provider account verification:** T3 capability data does not expose a stable billing-account identity or supported effort levels. B2-08 accepts the account map and effort policy from the caller. It can enforce that declared map, but cannot independently confirm the real native account or effort capability. No live native task was run during this review.
- **Durable quota:** a quota block is passed into each route request and is not stored for restart recovery. The implementation receipt already identifies this limitation.
- **Concurrency coverage:** current suite has a real process race for the B1 event journal and tests `start` claim contention, but does not race B2 scheduler reconcile, policy reconcile, approval delivery, or workspace lease acquisition. The first two B2 races were reproduced here and exposed defects.
- **Install and Git evidence:** no clean isolated install was repeated. No committed candidate exists, so prior/current code deltas cannot be independently reconstructed from Git.

## Commands and results

Candidate environment: Node `v24.4.1`, pnpm `10.14.0`.

| Command             | Result                                                               |
| ------------------- | -------------------------------------------------------------------- |
| `pnpm format:check` | Exit 0; all matched files formatted.                                 |
| `pnpm lint`         | Exit 0; 0 warnings/errors, 85 files.                                 |
| `pnpm typecheck`    | Exit 0.                                                              |
| `pnpm test`         | Exit 0; 1 unit + 167 integration passed, 0 failed/skipped/cancelled. |

The same tree has failing adversarial probes recorded under BUG-016 through BUG-020. Passing format, lint, typecheck and authored tests do not override those findings.
