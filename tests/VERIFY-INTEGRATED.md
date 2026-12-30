# Combined backend + frontend verification brief

Backend candidate: `main` at **`014d10f`**. Frontend candidate: `frontend` at **`0b35193`**.
Written 2026-12-30. For a verifier who did **not** write this code.
The human reviewer is the user; your output is evidence for them, not a verdict.

## Your role and its hard boundary

You are QA/verifier under `AGENTS.md`. That role is a policy boundary, not a label.

- **Never push. Never modify `main` or `frontend`.** Both are published branches.
- **Never edit implementation, test or policy files.** If a check fails, report
  it. Do not fix it, do not weaken it, do not skip it, do not mark it todo.
- **Never report a pass from agent text, an exit code alone, or a previous run.**
  Run each check yourself against the exact candidate.
- If you cannot reproduce something, record **unverified** or **investigation** —
  not a pass, and not a fix.
- A green suite is the floor, not the verdict.

Phase B below requires resolving three documentation conflicts. That is an edit,
so **Phase B is integration testing and not independent verification**. Keep the
two phases separate in your report and never let a Phase B edit touch code.

## Already established — confirm or refute, do not rediscover

The implementer measured the following. A differing number is a finding.

| Fact                                 | Value                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Merge `main` → `frontend`            | **4 conflicts, all documentation**: `BUGS.md` and `Docs/engineering/{ADRS,ROADMAP,SESSION-LOG}.md`. **No code conflicts.** **Corrected 2026-12-30 (finding V-006)**: this brief originally said 3. It was measured before BUG-042 was committed to `BUGS.md`, so a later commit of mine invalidated my own baseline. Resolve all four. |
| Backend suite (either branch merged) | unit 1/1; integration **400 declared, 398 pass, 0 fail, 2 skipped** after the BUG-043..047 fixes. It was **396/394** at `014d10f`, which is what a verifier pinned to that commit will see.                                                                                                                                            |
| The 2 skips                          | live-Funes tests; they skip unless `FLOCK_FUNES_BIN` and `FLOCK_FUNES_HOME` are set. **Not a failure.**                                                                                                                                                                                                                                |
| Desktop `pnpm -C apps/desktop test`  | **25 pass / 0 fail**, then **18 pass / 0 fail** (two suites)                                                                                                                                                                                                                                                                           |
| Lint on merged tree                  | 0 warnings, 0 errors, **184 files**                                                                                                                                                                                                                                                                                                    |
| Typecheck on merged tree             | exit 0                                                                                                                                                                                                                                                                                                                                 |
| `format:check`                       | exit 1. On the **backend** candidate: only `tests/UI-0.md`. On the **combined** tree: only `apps/desktop/pnpm-lock.yaml`, because the frontend holds an already-formatted copy of that receipt. **Corrected 2026-12-30 (finding V-008)**: this brief originally claimed `tests/UI-0.md` for both.                                      |
| Schema version                       | **30**                                                                                                                                                                                                                                                                                                                                 |
| `pnpm install --frozen-lockfile`     | **FAILS. This is BUG-042**, pre-existing on `frontend`, not caused by the merge or by B5. Use `--no-frozen-lockfile` and **report that you had to**.                                                                                                                                                                                   |

**The root `pnpm test` runs no desktop test whatsoever.** Backend and frontend
are two separate commands today. Treat "they both pass" as two results, never as
one integrated result, and say so.

## Phase A — backend verification, no edits (do this first)

Work in a read-only clone or a fresh worktree of `main` at `014d10f`.

```
git log -1 --format='%H %s'
pnpm install --no-frozen-lockfile
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
cmp -s AGENTS.md CLAUDE.md; echo $?     # must be 0
git status --porcelain                  # must be empty at the end
```

Rows under review, each `IMPLEMENTED_UNVERIFIED` with no review:

| Row   | Claim                                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B4-08 | A proposal creates **no** product state; confirmation is bound on digest, authority, finality, expiry and reclassification; a cross-project proposal is refused **identically** to a missing one |
| B5-11 | A `task` consumer hashes the **pre-B5-11 preimage exactly**, so packs stored before the change still verify                                                                                      |
| B5-12 | Nothing outside a 7-file allowlist imports `memoryService`, `sqliteMemory` or `MemoryRepository`                                                                                                 |
| B5-13 | Situational snapshot immutable, body-free, every non-contributing source recorded with a reason                                                                                                  |
| B5-14 | Advisor envelopes **refused rather than repaired**; unknown fields named not trimmed; a model can neither invent a Session nor widen its own scope                                               |
| B5-15 | **Monotonicity law**: caution never falls on any axis; every reduction attempt recorded as a refusal                                                                                             |
| B5-16 | The recorded goal is **always the user's own text**; advice sits inside the idempotency fingerprint                                                                                              |
| B5-17 | A read-only role (`reviewer`, `qa`, `pm`) can **never** hold write scope                                                                                                                         |
| B5-18 | Assignment context is references and body digests, never raw memory                                                                                                                              |
| B5-21 | Cycles and unordered write-scope overlap refused by the domain's own `validatePlan`, not a second copy                                                                                           |
| B5-22 | Briefs carry `context_id`/`context_digest`; `task_briefs` has **no column** for a body; single claim; staffing atomic                                                                            |
| B5-23 | Two briefs whose scopes cannot be held at once are never both claimed                                                                                                                            |

### What to attack, beyond re-running

1. **Are the guards real or decorative?** Each `tests/B*.md` receipt claims guards
   were falsified by reverting them in isolation. **Spot-check at least four**:
   revert the named guard, run the suite, confirm the claimed pass/fail split,
   restore. Report any that do not bite.
2. **Hunt vacuous tests.** `tests/B5-22.md` admits one test was vacuous and one
   guard is subsumed by a trigger; B5-13 and B5-18 each had one too. **This
   codebase has hit that failure mode four times.** Find the fifth: a test that
   passes because the thing it forbids cannot be expressed, not because code
   prevents it.
3. **Try to bypass the monotonicity law** from a module outside `advisor.ts` and
   `monotonic.ts`. An architectural test claims to catch it.
4. **Count rows before and after a propose** in `seshes`, `goal_revisions`,
   `plan_revisions`, `runs`, `assignments`, `workspace_leases`.
5. **Prove nothing dispatches.** Grep the B5-21..B5-23 paths for any provider,
   scheduler, lease or workspace contact.
6. **Migrations 27–30**: additive only, no row rewritten, `PRAGMA user_version`
   consistent, every pre-existing pack and plan still verifying.
7. **Is the single-door allowlist honest?** Confirm all 7 entries still hold
   access and none is stale.

## Phase B — integration, on a throwaway branch only

```
git worktree add -b integration-check <some-temp-dir> main
cd <some-temp-dir>
git merge frontend          # expect exactly 4 documentation conflicts
```

Resolve **only** those four documentation conflicts, keeping both histories
rather than deleting either side's entries. **If any code file conflicts, stop
and report it** — that contradicts the established facts above and is a finding.

Then run, and report each separately:

```
pnpm install --no-frozen-lockfile   # note BUG-042
pnpm lint
pnpm typecheck
pnpm test                            # backend
pnpm -C apps/desktop typecheck
pnpm -C apps/desktop test            # frontend, non-native
```

Then answer the question the suites cannot: **do the two halves actually agree?**

- B5-11 renamed `ContextPack.task`/`taskDigest` to `consumer`/`consumerDigest`.
  Does any desktop code, fixture or type still expect the old shape? A clean
  merge does not prove semantic agreement.
- Does the desktop talk to CLI commands that exist at `014d10f`, with the
  argument names `apps/cli/README.md` documents? Check `conductor.propose` and
  `conductor.confirm` especially.
- Do the desktop fixtures claim backend behaviour that the backend does not
  actually have? Fixtures are disposable by ADR-011; a fixture asserting a
  capability that does not exist is a finding, not a pass.
- Does anything in the desktop path reach a live provider or real dispatch? It
  must not: B2-10 is BLOCKED and UI-3 onward is gated.

**Do not run the native Electron smoke** (`pnpm -C apps/desktop test:native`,
`test:ui01`, or `scripts/launch.mjs --smoke`). It needs a real display and a
human watching it. Say explicitly in your report that it was not run and that
the human reviewer owns it.

## Output

Write **one** file, `tests/VERIFICATION-014d10f.md`, and change nothing else:

- Phase A, per row: **verified / refuted / unverified**, with exact commands and
  output.
- Phase B: the merge result, each suite's numbers, and your answer on semantic
  agreement between the halves.
- Every finding, with reproduction.
- A plain list of **what you could not check**, including the native smoke.
- Confirm `main` and `frontend` are untouched and nothing was pushed.

An unverified row reported as unverified is a correct result. An unverified row
reported as verified is a defect in the verification itself.
