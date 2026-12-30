# End-to-end exercise of B5-01..B5-04 and B5-09

Status: IMPLEMENTED_UNVERIFIED. No independent review.
Date: 2026-12-30. Schema version 34.

## Why this exists

The five rows were delivered as tested mechanisms with **no production caller**:
each module was reachable from a unit test and from nothing else. That is not a
detail — a guarantee nothing calls is available, not enforced. This adds the
command surface and then drives all five through it.

## What was added

`apps/cli/src/coordination.ts`, 24 commands: `conductor.select`, `handoff.*`
(ask, answer, get, inbox, chain, cancel, sweep), `merge.*` (open, head, queue,
list, next, begin, complete, reject, overlaps), `revision.*` (assess, get, list)
and `usage.*` (record, metrics, history, current). Registered in
`apps/cli/src/commands.ts`.

One defect fixed while wiring: `ProviderError` was not in `main.ts`'s known-error
list, so a malformed usage report would have surfaced as an opaque
`internal_error` with exit 1, hiding a caller's bad input behind what looks like
a crash. It now returns `invalid_input` with exit 2, and the end-to-end test
asserts that.

The usage read path is handed `usageObserver`, which has no write method, so
"the observer remains read-only" holds at the command boundary and not only
inside the module.

## What the end-to-end test proves

`tests/coordination-e2e.test.ts`, 2 tests. The first drives one Session through
**fresh OS processes** against one persisted store, via the real CLI, importing
nothing from the runtime — if a command is not wired, the test cannot reach the
behaviour, which is the point. A real git repository is created, because
`project.register` inspects one.

The sequence: register project → register Session → add goal → `conductor.select`
(B5-01) → `conductor.staff` → ask QA a `verify-claim` (B5-02) → reviewer refused
→ QA answers → second reply refused → loop bound refused → open integration head
→ queue work → **recheck on the worker's tree refused with `digest_mismatch`**
(B5-03) → requeue → land with the recheck on the produced tree → revise the goal
→ `revision.assess` returns the merged, in-flight and voided-approval sets
(B5-04) → three identical usage polls collapse to one event, a changed report
corrects it (B5-09) → metrics show the corrected figure counted once and the
unreported count still `null` after a round trip through JSON, the CLI and
SQLite.

It closes by reading the store directly, because absence is the claim: `runs`
and `external_actions` are **empty**, while `task_handoffs` (1), `merge_queue`
(2), `goal_invalidations` (1) and `provider_usage_events` (2) hold exactly what
was recorded.

The second test asserts each command is in `--help`'s registry — a command that
is not listed cannot be invoked at all, which is precisely how these five rows
were unreachable before.

## What it does not prove, and cannot

- **No provider was contacted. No agent did any work.** Every tree digest is
  synthetic, every "result" is supplied by the test, and no git merge happens.
- This is an end-to-end exercise of **Pods' own control plane**, not of Flock
  orchestrating real work. The distinction is the whole of what B4-07 is for.
- **No independent review**, and the author of the commands also wrote the test.
- The recheck receipt ids are strings; nothing verifies them against the
  verification ledger.

## Checks on this candidate

`pnpm typecheck` exit 0. `pnpm lint` exit 0, 0 warnings and 0 errors over 156
files. `pnpm test` unit 1/1, integration **469 declared, 467 pass, 0 fail, 2
pre-existing Funes skips**. `pnpm format:check` exit 1 with only the known
pre-existing `tests/UI-0.md`.
