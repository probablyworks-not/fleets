# B2 handoff

Written 2026-12-28 by the Claude session that implemented B2-02 through B2-10, for the next session picking this up. Read `CLAUDE.md`/`AGENTS.md`, `PRODUCT.md`, `TASKS.md` and `BUGS.md` first; this file only tells you where things stand and what is left.

## State in one paragraph

B2-01 is DONE after a separate review. B2-02 through B2-09 are all **IMPLEMENTED_UNVERIFIED**: implemented, self-tested, receipts written, and **not reviewed by anyone but their author**. B2-10, the milestone gate, is **BLOCKED**. Store schema is at v15. All four declared checks pass: 1 unit and 167 integration tests, zero skips, zero cancellations. **B2 is not gated, so no B2 task may move to DONE and B3 must not start.**

## What exists

Nine runtime modules under `packages/runtime/src/`, each with a receipt in `tests/`:

| Task  | Module                            | Receipt          | What it owns                                                                     |
| ----- | --------------------------------- | ---------------- | -------------------------------------------------------------------------------- |
| B2-01 | `provider/`                       | `tests/B2-01.md` | T3 adapter, fake harness. The only DONE row.                                     |
| B2-02 | `scheduler/`                      | `tests/B2-02.md` | Run intent, claim-before-dispatch, reconcile, cancel. Migrations v9, v11.        |
| B2-03 | `policy/`                         | `tests/B2-03.md` | Default-deny permission, external action journal, intent→receipt. Migration v10. |
| B2-04 | `integrations/worktree,workspace` | `tests/B2-04.md` | Worktrees, scope leases, fencing tokens. Migration v12.                          |
| B2-05 | `attempts/`                       | `tests/B2-05.md` | Assignments, attempts, bounded retries, cancellation. Migration v13.             |
| B2-06 | `conductor/`                      | `tests/B2-06.md` | Deterministic classification, proposal validation. No migration.                 |
| B2-07 | `signals/`                        | `tests/B2-07.md` | Approval requests, gate, dedup, decline/timeout. Migration v14.                  |
| B2-08 | `routing/`                        | `tests/B2-08.md` | Provider health, quota pause, fallback, no mixed billing. Migration v15.         |
| B2-09 | `recovery/`                       | `tests/B2-09.md` | Startup scan and reconciliation. No migration.                                   |
| B2-10 | `tests/faults.test.ts`            | `tests/B2-10.md` | Fault suite and receipt review. **Gate not passed.**                             |

## What must happen next, in order

### 1. The live native task (needs the user to authorize it)

B2-10's second criterion. It was **not run**. It contacts a real provider under the user's existing native Claude or Codex login and spends their subscription, so it needs explicit scoped approval naming the provider and a disposable fixture project. Do not run it on your own judgement. `spike/providers/B0-04.md` is the precedent for how a live provider probe was recorded.

### 2. The independent review of B2-02 through B2-09

This is the blocker, and **it cannot be done by the author of the code, which includes any session continuing this one's work on those modules.** Reviewer independence is a policy boundary, not a role you can adopt. What the review must cover:

- Reproduce all four checks from a clean install and record the exact results. Note: the pnpm content store was empty during B2-01's review, so a clean _offline_ install could not be proven; that limitation is recorded in `tests/B2-01.md` and is still open.
- Re-pin the stale receipts. **Every receipt from B2-01 to B2-09 is stale**, with current hashes listed in `tests/B2-10.md`. Two categories are distinguished there: append-only shared files, which are benign, and genuine behavioural drift in `packages/runtime/src/attempts/service.ts` and five `packages/store/src/*.ts` decoders. The earlier receipts were deliberately left unrewritten — correcting another task's evidence is the reviewer's call.
- Re-confirm the eight defect closures found during implementation: BUG-008 through BUG-015. Five of those (BUG-011 to BUG-015) were found by the author probing their own work, which is exactly the kind of finding a reviewer should not take on trust.
- Attack the areas the receipts name as weakest. They are listed honestly and are the best place to start; see "known weak points" below.

### 3. Only then, B3-01

B3 depends on B2 being gated. Starting it now stacks unverified work on an ungated milestone.

## Known weak points, stated by the implementer

These are the places a reviewer is most likely to find something. All are recorded in the receipts; they are gathered here so they are not missed.

- **No real concurrency anywhere.** Every "two callers" guard — claim-before-dispatch, signal dedup, lease tokens, binding sequence numbers — is enforced by a transaction or a unique index and reasoned about, but no test ever runs two callers at once.
- **No injected crash mid-transaction.** BUG-015's root-cause fix wraps two writes in a transaction. No test can catch un-wrapping it, so that guarantee rests on reading the code. The negative control for it passed, and this is reported rather than counted as proven.
- **Billing accounts and effort levels are declared, not observed.** T3 v0.1.18 exposes neither, so B2-08's no-mixed-billing guarantee is only as good as the policy map the caller supplies. A wrong map is undetectable.
- **Quota state is not durable.** A provider blocked before a restart is not among recovery's findings.
- **Nothing is composed into a startup sequence or a command flow.** The services are wired together only inside `tests/faults.test.ts`. There is no CLI entry that starts a project, runs recovery and begins work; that is B4-01.
- **Classification is lexical, not semantic**, with a threshold and margin tuned on a small fixture of the author's own making, not against real goal data.
- **Recovery observes but does not resume**, and has no retry cap or escalation: an uncertain finding keeps a project unready forever.
- **A run returned to a plain intent is stalled.** After recovery clears an unconfirmed dispatch, `start()` refuses the existing claim, so only `reconcile` with the recorded intent can launch it. This is reported, not fixed, and is a rough edge for B4-01.

## Conventions worth knowing before you edit

- **Negative controls.** Every guard is proved by reverting it, confirming the matching test fails, and restoring the file byte-identical, verified by SHA-256. A control that _passes_ means the suite does not cover the guard; that happened five times across B2 and each one was a real gap. Report it rather than quietly fixing it.
- **Receipts are evidence, not prose.** Record the exact commands, exit codes, test counts and candidate hashes, plus honest limitations. Never claim a check that was not run.
- **Prettier owns the markdown tables.** Editing a `TASKS.md` row means matching the padded form (`| TODO   |`), and `pnpm format:check` covers `tests/*.md` too.
- **`AGENTS.md` and `CLAUDE.md` must stay byte-identical.** Verify with `cmp` after any change to either.
- **Append, never delete.** Task rows, bug entries and status history are preserved. Resolved bugs move to a resolved section; `## Open` is not emptied by deletion.
- **Row decoders in `packages/store/src/*.ts` are exported** so `recovery.ts` reuses them. Do not add a second, looser decoder for the same table.
- **Migrations only append** to the array in `packages/store/src/migrations/index.ts`. The next one is v16.

## Environment

Node 24.4.1, pnpm 10.14.0, strict TypeScript with `erasableSyntaxOnly` (no constructor parameter properties), Node's built-in test runner, `node:sqlite`. Checks are `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`. The pnpm content store was empty as of B2-01's review, so a frozen offline install cannot currently be reproduced.

## Repair continuation — 2026-12-28

An implementation session fixed BUG-016 through BUG-020 and added regressions, including concurrent reconciliation cases in the B2-10 fault suite. Store schema is now v17 (append-only migrations v16 and v17). B2-02, B2-03, B2-05 and B2-09 are IMPLEMENTED_UNVERIFIED and require independent review. The user authorized one Codex task on a disposable fixture; local app-server initialization failed with `Operation not permitted` before a provider turn, so B2-10 remains BLOCKED. See the appended repair section in `tests/B2-10.md` for exact evidence, hashes and checks. Prior receipt evidence remains unchanged; all B2-01 through B2-09 pins that cover changed files are stale again.

## B3-01 continuation — 2026-12-28

Following the user's instruction to begin B3 while B2 verification continues, B3-01 was implemented on the current checkout despite the unmet B2-10 dependency. It remains IMPLEMENTED_UNVERIFIED pending independent review. The current contract, limitations and hashes are in `tests/B3-01.md`. B3-02 and later tasks have not started; B2's status is unchanged.
