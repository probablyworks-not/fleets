# Independent verification brief — all IMPLEMENTED_UNVERIFIED rows

Candidate commit: **`a51cafc`** (code candidate `a140463`; `a51cafc` adds only records).
Written 2026-12-30. For a verifier who did **not** write this code.

## Your role and its boundary

You are QA/verifier under `AGENTS.md`. That role is a policy boundary, not a
label:

- **Do not edit any implementation, test or policy file.** If a check fails,
  report it. Do not fix it, do not weaken it, do not skip it.
- **Do not mark anything verified on agent text, an exit code alone, or a
  previous run.** Re-run the checks yourself against this exact commit.
- A score never overrides a gate. Honest limitations are required.
- If you cannot reproduce something, record it as **unverified or
  investigation**, not as a pass and not as a fix.

At the end, `git status --porcelain` must be empty. If it is not, say so and
list what changed — that is itself a finding.

## Rows under review

| Row   | Claim to check                                                                                                                                                                                                                    |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B4-08 | `conductor.propose`/`get`/`confirm`. A proposal creates **no** product state; confirmation is bound on digest, authority, finality, expiry and reclassification; a cross-project proposal is refused identically to a missing one |
| B5-11 | Context subject generalizes to any consumer; a `task` consumer hashes the **pre-B5-11 preimage exactly**, so older packs still verify                                                                                             |
| B5-12 | No component outside the declared allowlist imports `memoryService`, `sqliteMemory` or `MemoryRepository`                                                                                                                         |
| B5-13 | Conductor situational snapshot is immutable, body-free, and records every non-contributing source with a reason                                                                                                                   |
| B5-14 | Advisor envelope validation **refuses rather than repairs**; unknown fields named, not trimmed; a model can neither invent a Session nor widen its own scope                                                                      |
| B5-15 | **The monotonicity law**: `reduceWithAdvice` never lowers caution on any axis; every reduction attempt is recorded as a refusal                                                                                                   |
| B5-16 | Advised proposals at content schema version 2; the recorded goal is always the user's own text; advice sits inside the idempotency fingerprint                                                                                    |
| B5-17 | Role/template catalogue; a read-only role (`reviewer`, `qa`, `pm`) can **never** hold write scope; refusals rather than trimming                                                                                                  |
| B5-18 | An assignment's context is references and body digests, never raw memory                                                                                                                                                          |
| B5-21 | A role selection becomes an ordered graph; cycles and unordered write-scope overlap are refused by the domain's own `validatePlan`                                                                                                |
| B5-22 | Task briefs carry `context_id`/`context_digest` and no knowledge text; `task_briefs` has no column for a body; single claim; staffing is atomic                                                                                   |
| B5-23 | Two briefs whose scopes cannot be held at once are never both claimed                                                                                                                                                             |

## Required checks — run all four, record exact output

```
git log -1 --format='%H %s'          # must be a51cafc
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm format:check                     # expected: exit 1, ONLY tests/UI-0.md
pnpm test
cmp -s AGENTS.md CLAUDE.md; echo $?   # must be 0
```

Recorded by the implementer for this candidate, for you to confirm or refute:
lint 0 warnings/0 errors over 141 files; typecheck exit 0; `format:check` exit 1
with only `tests/UI-0.md`; tests unit 1/1 and **integration 396 declared, 394
pass, 0 fail, 2 skipped** (the 2 skips are live-Funes tests that skip unless
`FLOCK_FUNES_BIN` and `FLOCK_FUNES_HOME` are set). Schema version **30**.

**A differing number is a finding, not a rounding error.**

## What to actually scrutinise, beyond re-running the suite

A green suite is the floor, not the verdict. Specifically:

1. **Are the guards real or decorative?** Each receipt in `tests/B*.md` claims
   guards were falsified by reverting them in isolation. Spot-check at least
   three by reverting the named guard yourself, running the suite, and
   restoring. Confirm the claimed pass/fail split.
2. **Are any tests vacuous?** B5-22's receipt admits one test was vacuous and
   one guard is subsumed by a trigger. Look for others: a test that passes
   because the thing it forbids is impossible to express, not because code
   prevents it. This is the failure mode this codebase has hit **three** times.
3. **Does the monotonicity law bind non-reducer callers?** B5-15 claims an
   architectural test catches any module outside `advisor.ts`/`monotonic.ts`
   reading `envelope.suggestion`. Try to bypass it.
4. **Does a proposal really create nothing?** Count rows in `seshes`,
   `goal_revisions`, `plan_revisions`, `runs`, `assignments` and
   `workspace_leases` before and after a propose.
5. **Does anything dispatch?** Grep the B5-21..B5-23 paths for provider,
   scheduler, lease or workspace contact. The claim is that **nothing does**.
6. **Migrations 27–30**: additive only, no row rewritten, `PRAGMA user_version`
   consistent, and every pre-existing pack/plan still verifying.
7. **Is the single-door allowlist honest?** `tests/context-single-door.test.ts`
   names seven files. Confirm the list matches reality and contains no stale
   entry.

## Output

Write `tests/VERIFICATION-a51cafc.md` with, per row: **verified / refuted /
unverified**, the exact commands and output you ran, every finding, and the
limits of what you checked. Do not change any other file.

State plainly anything you could not check. An unverified row reported as
unverified is a correct result; an unverified row reported as verified is a
defect in the verification.
