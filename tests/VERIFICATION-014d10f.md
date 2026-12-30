# Independent verification evidence — 014d10f / 0b35193

Date: 2026-12-30, Asia/Kolkata. Verifier: this Codex QA session, not the implementation author. This report supplies evidence to the human reviewer; it does not accept a milestone or advance any task.

**The suites pass, but the reviewed candidate has reproduced safety defects.** A claimed brief in plan revision 1 does not prevent an overlapping claim in revision 2. Caller-owned scope objects can also be mutated after role validation to give `reviewer`, `qa`, and `pm` write scope. Architectural detectors miss namespace memory imports and destructured advice access. The pinned merge has four documentation conflicts, contradicting the brief's three-conflict baseline.

## Candidate identity and boundaries

| Item                       | Observed identity                                                                |
| -------------------------- | -------------------------------------------------------------------------------- |
| Canonical repository       | `/Users/yash/Claude/Flock`                                                       |
| Original checkout / branch | `main`, initially and finally `8a1f058e46aef92e339fd8911fcf2e0a96fe1b1d`         |
| Backend actually tested    | `014d10f9bde329951806857a77a8145789bc7240`, detached temporary clone             |
| Frontend actually combined | `0b35193dceaf3326657a603953ad1171da277ae1`                                       |
| Node / pnpm                | `v24.4.1` / `10.14.0`                                                            |
| Scratch directory          | `/tmp/flock-verification-014d10f.hNsxKv` (macOS canonical prefix `/private/tmp`) |
| Phase A directory          | Scratch `candidate/`                                                             |
| Phase B directory          | Scratch `integrated/`, branch `integration-check` in the temporary clone only    |

`main` had already advanced beyond the requested candidate before this session. `git diff 014d10f..main --stat` showed only the added `tests/VERIFY-INTEGRATED.md`. Verification nevertheless used the exact requested backend commit. No original branch was checked out, reset, merged, committed, or pushed.

Read AGENTS.md first, then the integrated brief, product/task/bug records, verification instructions and relevant domain/store/runtime references. Phase A's standard checks and principal adversarial probes preceded the Phase B merge. Later supplementary source inventory is identified separately below.

The only new repository file is this report. Temporary clones, dependency copies, logs, disposable SQLite databases, test fixtures and ignored build output are scratch execution artifacts. No existing implementation, test, policy, bug register, task status or receipt was edited by the verifier. The only manual merge resolutions were the three documentation files explicitly permitted in the brief, in the throwaway worktree.

## Phase A — independent backend verification

### Commands and actual results

Commands ran in scratch `candidate/`, detached at the backend hash above. Raw stdout/stderr is retained under the scratch directory.

| Exact command                       | Exit | Actual output / result                                                                                                                   | Log               |
| ----------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `git log -1 --format='%H %s'`       | 0    | `014d10f9bde329951806857a77a8145789bc7240 docs(bugs): BUG-042 lockfile does not cover apps/desktop`                                      | Tool observation  |
| `pnpm install --no-frozen-lockfile` | 1    | `ENOTFOUND ... undici-types-7.10.0.tgz ... getaddrinfo ENOTFOUND registry.npmjs.org` after retries                                       | `A-install.log`   |
| `pnpm lint`                         | 0    | `Found 0 warnings and 0 errors.`; **141 files**, 90 rules                                                                                | `A-lint.log`      |
| `pnpm typecheck`                    | 0    | `tsc --noEmit`, no diagnostics                                                                                                           | `A-typecheck.log` |
| `pnpm format:check`                 | 1    | Only `[warn] tests/UI-0.md`                                                                                                              | `A-format.log`    |
| `pnpm test`                         | 0    | Unit: **1 declared, 1 passed, 0 failed, 0 skipped**. Integration: **396 declared, 394 passed, 0 failed, 0 cancelled, 2 skipped, 0 todo** | `A-test.log`      |
| `cmp -s AGENTS.md CLAUDE.md`        | 0    | Equal bytes                                                                                                                              | Tool observation  |
| `git status --porcelain`            | 0    | Empty after Phase A                                                                                                                      | Tool observation  |

Install failed because this environment could not resolve the registry. To continue, copied the original checkout's existing `node_modules` into the disposable clone with `cp -R /Users/yash/Claude/Flock/node_modules/. node_modules/`. Tests were then executed anew against the pinned source; these are not results from a previous build. Dependency integrity and clean installation remain unverified. No source or lockfile was changed to make installation or checks pass.

Integration duration was `20013.84375 ms`; unit duration was `117.782875 ms`. The two skipped tests were:

- `live: real Funes returns provenance-carrying evidence`
- `live: a query sharing no terms with the trace still recalls it`

Both report `# SKIP`. Their environment-gated live behavior was not verified. No skip is counted as a pass. The 184-file lint baseline in the brief describes the combination, not this backend-only tree; Phase B reproduces 184.

### Per-row results

“Verified” below means the stated bounded behavior was independently exercised/read on this candidate. It does not mean the whole task or its dependencies are accepted. All named tests were run by `pnpm test`; no additional test file was written.

| Row   | Result                                 | Evidence and boundary                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B4-08 | **verified**                           | `tests/conductor-intake.test.ts` exercises proposal row counts, digest/authority/finality/expiry/reclassification refusals, duplicate replay and indistinguishable cross-project/missing responses, including CLI subprocess behavior. Independent stdin probe also observed all six product counts unchanged, equal not-found responses and `digest_mismatch`. See outputs below. No guard-removal proof is claimed. |
| B5-11 | **verified**                           | `tests/context-consumers.test.ts` checks exact task preimage, migration defaults, stored pack verification and consumer separation; the existing context tests pass. Independently extracted the historical preimage function from `17567f6:packages/domain/src/context.ts` in memory: its result is exactly the current task-consumer preimage. Full historical-database migration testing remains unverified.       |
| B5-12 | **verified**, current inventory only   | Current source and the architectural suite show access confined to the seven declared files; both export barrels still expose memory, so neither is a stale entry. The detector's ability to enforce this against other import forms is **refuted**, V-003. This row is not a claim that the detector prevents every future bypass.                                                                                   |
| B5-13 | **verified**                           | `tests/conductor-situation.test.ts` exercises persisted immutable snapshots, body-free knowledge references, fresh reassembly, scoped lookup, bounded Sessions, spec heads and digest coverage. Source records empty/unsupported/truncated contributors with reasons; verification and blockers are explicitly unsupported. No broader visibility into those unsupported sources is claimed.                          |
| B5-14 | **verified**                           | `tests/conductor-advisor.test.ts` exercises schema mismatch, named unknown fields, invented Sessions, unauthorized scope and invalid plans. `advisor.ts` refuses these envelopes rather than repairing them. No real model is wired or tested.                                                                                                                                                                        |
| B5-15 | **unverified**, system-wide claim      | The actual reducer tests, generated adversarial sweep and `isMonotonic` negative case pass. Its routing/scope/limit refusals are exercised. However, the architectural detector misses an ordinary destructuring bypass, V-004. The reducer's local behavior is supported; a claim that every external module is forced through it is not. No existing production bypass was found.                                   |
| B5-16 | **verified**                           | `tests/conductor-advised-proposal.test.ts` exercises preserved user intent, separate restatement, advice-bound idempotency, invalid advice before writes, and confirmation creating one Session/goal. No advice-generated text substitutes for the goal in the exercised path.                                                                                                                                        |
| B5-17 | **refuted**                            | Direct write requests are rejected, but a validated selection retains caller-owned scope entry objects. Mutating an entry after validation produces a domain-valid plan with write scope for each of `reviewer`, `qa`, and `pm`. V-002. This is a module API failure; no remote/CLI exploit is asserted.                                                                                                              |
| B5-18 | **verified**                           | `tests/conductor-assignment-context.test.ts` exercises references/digests, body absence in records/schema, body disappearance after forgetting, project isolation, exclusion of unapproved memory and injected consumer policy. The test demonstrates the policy seam, not a universally installed worker authorization policy.                                                                                       |
| B5-21 | **verified**                           | `tests/conductor-staffing.test.ts` exercises genuine parallel stages, unordered overlap returning the domain `PlanError`, stage dependencies and fan-out restrictions. Source returns the domain's `validatePlan` result rather than maintaining a second graph validator. Generated staging is acyclic; arbitrary-graph cycle refusal remains the domain validator's responsibility.                                 |
| B5-22 | **verified**, tested transaction scope | All 13 brief tests pass, including a failure after partial staffing that verifies rollback, digest/reference fields, no body column, immutable records, single-claim refusal/replay and storage enforcement. Actual multi-process contention was not tested. This does not establish B5-23 across revisions.                                                                                                          |
| B5-23 | **refuted**                            | Same-plan checks pass, including the injected store-port conflict case. A real SQLite fixture nevertheless allows two outstanding conflicting claims across revisions of the same Session, V-001. No implementation changes or races are needed to reproduce it.                                                                                                                                                      |

### Independent adversarial observations

Executed `node --disable-warning=ExperimentalWarning --input-type=module` with stdin against the pinned clone, importing the actual domain/runtime/store modules. Probe writes were confined to `adversarial.sqlite` in scratch. No implementation or test file was created or edited. Complete output is `A-adversarial.log`.

| Observation                               | Exact output/value                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Before propose                            | `{"seshes":0,"goal_revisions":0,"plan_revisions":0,"runs":0,"assignments":0,"workspace_leases":0}`              |
| After propose                             | `{"seshes":0,"goal_revisions":0,"plan_revisions":0,"runs":0,"assignments":0,"workspace_leases":0}`              |
| Cross-project proposal lookup             | `{"code":"not_found","reason":"not_found","message":"Proposal not found in project"}`                           |
| Missing proposal lookup                   | `{"code":"not_found","reason":"not_found","message":"Proposal not found in project"}`                           |
| Incorrect confirmation digest             | `{"code":"digest_mismatch","reason":"digest_mismatch","message":"Digest does not match the recorded proposal"}` |
| Second cross-revision claim               | `CROSS_REVISION_SECOND_CLAIM "ACCEPTED"`                                                                        |
| Both stored claims overlap                | `CROSS_REVISION_CONFLICT true`                                                                                  |
| Reviewer plan after scope alias mutation  | `READ_ONLY_ALIAS_PLAN [{"role":"reviewer","scope":[{"path":"src","access":"write"}]}]`                          |
| Other read-only roles                     | `MUTABLE_ROLE qa [{"path":"src","access":"write"}]`; same result for `pm` and `reviewer`                        |
| Namespace import scanner result           | `NAMESPACE_IMPORT_DETECTED []`                                                                                  |
| Destructuring advice scanner result       | `MONOTONIC_BYPASS_DETECTED false`                                                                               |
| Synthetic advice consumed outside reducer | `MONOTONIC_BYPASS_RESULT {"before":"conflict","after":"attach"}`                                                |
| Actual empty-store schema                 | `SCHEMA 30`                                                                                                     |

The cross-revision probe used actual plan and brief repositories/transactions. Its pack assembler was a deterministic injected reference port returning a synthetic context id/digest; it did not assemble real memory. That substitution has no role in the conflicting-claim decision and does not support any claim about pack validity. Stored assignment ids are brief claim strings, not real dispatched assignments; no execution was launched.

### Requested guard falsification — unverified under the hard constraint

The brief asks for at least four implementation guard reversions. The user's overriding instruction forbids editing **any** implementation, test or policy file. Therefore no guard was reverted, even in scratch. Earlier implementer pass/fail splits are not adopted as independent evidence.

| Guard spot-check requested         | Independent evidence obtained                                                     | Reversion result         |
| ---------------------------------- | --------------------------------------------------------------------------------- | ------------------------ |
| B4-08 recorded digest comparison   | Current source and bad-digest refusal exercised                                   | **unverified / not run** |
| B4-08 confirmation authority check | Current authorization/refusal and permissive-policy suite cases pass              | **unverified / not run** |
| B5-11 legacy task preimage         | Current test and historical-function comparison                                   | **unverified / not run** |
| B5-22/23 claim-time scope conflict | Current same-plan negative case passes; independent cross-revision counterexample | **unverified / not run** |

These are input/source spot-checks, not substitutes for mutation testing. No historical falsification count is re-pinned.

### No-dispatch inspection

Ran `rg -n '(from |import\(|require\(|provider|scheduler|lease|workspace)' packages/runtime/src/conductor/{staffing,briefs}.ts packages/store/src/briefs.ts` and read the matching implementations. Actual imports are domain, local contract/staffing/roles, Node crypto/SQLite types and the SQLite transaction helper. Provider/scheduler/workspace/lease mentions in those paths are explanatory comments, not contacts. Brief claim writes a record only. The independent proposal probe leaves `runs`, `assignments`, and `workspace_leases` at zero.

This establishes the inspected code path, not a guarantee against an arbitrary malicious injected port. No live provider, native task, scheduler dispatch or real worktree lease was exercised.

### Migrations 27–30 — partial evidence, full upgrade unverified

Source inspection confirms 30 appended migrations. Migration 27 creates proposal/confirmation records; 28 adds the two consumer columns with `DEFAULT 'task'` and an index; 29 adds situation records; 30 adds task briefs. No migration data-update statement was observed in these four SQL bodies. The normal suite and independent opened store observe schema version 30.

Historical source command: `git show 17567f6:packages/domain/src/context.ts`. Its `contextTaskPreimage` serializes the original three fields in order. The independent in-memory historical/current comparison printed `EXACT_HISTORICAL_TASK_PREIMAGE true`.

A custom stdin upgrade probe attempted populated schema-26 through schema-29 fixtures, row snapshots, old-pack digest verification and old-plan preservation. **It did not finish and is not passing migration evidence.** Preserve this failure history:

1. Initial probe failed on a noncanonical `/tmp` body directory: `ArtifactError: Expected a canonical directory without symlinks` (`A-migrations.log`).
2. First harness correction canonicalized the directory but failed private-directory validation: `ArtifactError: Artifact directory must be private and owned by the caller` (`A-migrations-recheck.log`).
3. Second harness correction reached a verifier API mistake: `TypeError: plans.current is not a function` (`A-migrations-final.log`). Stopped further repair attempts.

These are verifier harness setup errors, not reproduced product defects. No claim is made that every pre-existing pack/plan survives a populated 26/27/28/29 → 30 upgrade, or that all original rows were independently compared successfully. Production/user databases were never opened.

## Phase B — throwaway integration testing

This phase is not independent backend verification: it combines candidates and resolves allowed documentation conflicts.

### Merge reproduction and limitation

Executed in the temporary clone:

- `git worktree add -b integration-check /tmp/flock-verification-014d10f.hNsxKv/integrated 014d10f`
- In that worktree: `git -c core.hooksPath=/dev/null merge --no-commit --no-ff origin/frontend`
- `git diff --name-only --diff-filter=U`

Merge exited 1 and reported **four**, not three, conflicts:

- `BUGS.md`
- `Docs/engineering/ADRS.md`
- `Docs/engineering/ROADMAP.md`
- `Docs/engineering/SESSION-LOG.md`

There were **zero code conflicts**. `origin/frontend` in this local clone is exactly `0b35193dceaf3326657a603953ad1171da277ae1`; no fetch or push was performed.

For the three permitted engineering documents, retained both conflict sides in order and removed only marker/separator lines, then staged those three files. `BUGS.md` was not manually resolved because it lies outside the permitted resolution set. Its conflict is backend BUG-042 versus the frontend's qualified UI bug history. No history was deleted. The merge remains unfinished, with `BUGS.md` the sole unmerged path. There is no integrated commit/tree SHA and no claim of a completed merge.

For review identity, SHA-256 over sorted tracked non-Markdown files under `packages/`, `apps/`, `tests/`, plus root package/lock/workspace/TypeScript configuration, is `dbccb4f6064187b6a77d1a3a94d788f3f72443120adb2608e4bd2e3ed8b6d788` across 239 files. Each contribution is relative filename, NUL, then the binary SHA-256 of its bytes. This identifies the tested code/config combination without pretending the unresolved documentation has a merge commit.

### Commands and separate suite results

| Exact command                                                  | Exit | Actual result                                                                                                      | Log                       |
| -------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| `pnpm install --frozen-lockfile --offline`                     | 1    | `ERR_PNPM_OUTDATED_LOCKFILE`; 15 added desktop dependencies missing from the root lockfile. **BUG-042 reproduced** | `B-frozen.log`            |
| `npm_config_fetch_retries=0 pnpm install --no-frozen-lockfile` | 1    | `ENOTFOUND ... @types/node ... getaddrinfo ENOTFOUND registry.npmjs.org`                                           | `B-install.log`           |
| `pnpm lint`                                                    | 0    | 0 warnings, 0 errors, **184 files**, 90 rules                                                                      | `B-lint.log`              |
| `pnpm typecheck`                                               | 0    | `tsc --noEmit`, no diagnostics                                                                                     | `B-typecheck.log`         |
| `pnpm test`                                                    | 0    | Backend unit **1/1**; integration **396 declared, 394 passed, 0 failed, 2 skipped**                                | `B-test.log`              |
| `pnpm -C apps/desktop typecheck`                               | 0    | Renderer and host TypeScript checks both succeed                                                                   | `B-desktop-typecheck.log` |
| `pnpm -C apps/desktop test`                                    | 0    | Foundation **25 passed / 0 failed / 0 skipped**; then component **18 passed / 0 failed / 0 skipped**               | `B-desktop-test.log`      |
| `pnpm format:check`                                            | 1    | Only `[warn] apps/desktop/pnpm-lock.yaml`                                                                          | `B-format.log`            |
| `cmp -s AGENTS.md CLAUDE.md`                                   | 0    | Equal bytes in the combination                                                                                     | Tool observation          |

The no-frozen relaxation was attempted as requested; it did not yield a successful clean install. Continued with copies of the root's existing `node_modules` and the frontend checkout's existing desktop `node_modules`, both copied into scratch. No downloaded dependency, regenerated lockfile or changed source was used. Actual source checks and tests ran again there. Installed dependency reproducibility remains unverified.

Backend integration duration was `23217.065458 ms`. Desktop foundation duration was `29122.055208 ms`; components were `262.17 ms`. The desktop test script runs fixture-link checks, Node foundation tests, then an SSR component build/test. It launches no native Electron smoke.

**The root `pnpm test` runs no desktop tests.** These are separate backend and desktop results. Only the desktop fixture tests below establish a tested connection between them; passing two commands alone is not end-to-end integration proof.

### Semantic agreement at the exercised seam

| Question                                                               | Evidence / answer                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Old `ContextPack.task` / `taskDigest` shape still expected by desktop? | `rg -n '(ContextPack\|taskDigest\|consumerDigest\|\.task\b)' apps/desktop/src apps/desktop/tests` returned no matches, exit 1. Read fixture and renderer-facing types: desktop does not currently consume context packs. **No stale-shape use found**, but there is no desktop memory/context-pack integration to verify.                                                                           |
| Do desktop Conductor commands exist and use documented arguments?      | Yes. `projects-fixture.mts` sends `conductor.propose` with `projectId`, `intent`, `idempotencyKey`, and `conductor.confirm` with `projectId`, `proposalId`, `digest`, `decision`, `idempotencyKey`. These match `apps/cli/README.md` and `apps/cli/src/conductor.ts` at the pinned backend. `conductor.get` also matches.                                                                           |
| Is that only a static comparison?                                      | No. Desktop test `UI-2 real scoped proposal, cancel, creation and replay through the fixture bridge` passed against the actual CLI in this combined checkout (`19132.491584 ms`). It checks no Session before confirmation, digest refusal, cross-project refusal, real Session/goal identity, replay and cancellation. No fake CLI response stands in for that test.                               |
| Do contract/document fixtures invent backend capabilities?             | The connected fixture uses existing `plan.*`, `artifact.*`, and `acceptance.*` commands. Its plan is explicitly human-authored/read-only; check definitions are stored artifacts, not executed checks. The UI fixture test exercises these commands and persisted records. **No unsupported capability was found in the inspected connected seam.** This is not an exhaustive visual-content audit. |
| Does desktop reach live dispatch?                                      | Its command union is project/Session/goal, Conductor proposal/get/confirm, and contract/document operations. It exposes no run/attempt/provider dispatch operation. Confirmation requires `dispatched === false`; the fixture test checks it. Native input-dispatch helpers drive the app's own smoke UI and were not run. No provider connection was observed or invoked.                          |
| Do the halves agree overall?                                           | **They agree on the exercised disposable CLI seam.** Broader agreement is **unverified**: the merge is incomplete, installation is not reproducible here, context packs/staffing are not desktop-integrated, and native behavior was not tested. B2/B4 gates remain unchanged.                                                                                                                      |

## Findings and reproduction

### V-001 — High: overlapping claims escape across plan revisions

Affected: `packages/runtime/src/conductor/briefs.ts`, `packages/store/src/briefs.ts`; B5-23. **Reproduced.**

1. In a fresh SQLite store, register one project/Session and add a goal.
2. Validate a single backend role with `src` write scope. Staff it at expected revision 0, producing plan revision 1; claim its brief with `assignment-old`.
3. Staff the same request at expected revision 1, producing plan revision 2; claim its brief with `assignment-new`.
4. Query claimed `task_briefs` rows and compare their scopes with the domain's `scopesConflict`.

Expected: the outstanding first claim prevents the incompatible second claim. Actual: the second claim is accepted; both rows have non-null assignment ids and `src` write scope; `scopesConflict` returns true. Source cause: `claim` checks only `listBriefs(projectId, brief.seshId, brief.planRevision)`. That query excludes other revisions, so the conflicting first claim is invisible. No concurrent processes, trigger removal or direct database corruption is required.

The counterexample proves a staffing/claim invariant failure, not that two real providers executed. Cross-Session and cross-process cases were not separately tested. No fix applied. Owner regression should repeat the two-revision sequence and ensure the second incompatible claim is refused while the first is held.

### V-002 — High: shallow role-selection freeze preserves a mutable scope alias

Affected: `packages/runtime/src/conductor/roles.ts`, `packages/runtime/src/conductor/staffing.ts`; B5-17. **Reproduced for all three read-only roles.**

1. Keep a caller-owned scope entry with path `src`, access `read`.
2. Pass it to `validateRoleSelection` for `reviewer`.
3. After validation returns, change that original entry's access to `write`.
4. Pass the returned selection to `planFromSelection` with a valid goal request.

Expected: the validated capability is immutable, or staffing refuses the read-only role's write scope. Actual: a domain-valid plan contains `reviewer` with `src` write scope. Repeating for `qa` and `pm` gives the same result. `Object.freeze([...scope])` freezes the array, but does not copy/freeze its entry objects. Non-fan-out staffing reuses `entry.scope`, and the domain plan validator does not enforce the role catalogue.

This is an in-process public-module boundary failure. The synchronous CLI path creates fresh parsed entries and was not shown exploitable by an external request. No fix applied. Regression should mutate the original input entry after validation and check that no read-only-role plan gains write scope.

### V-003 — Medium: memory-import detector misses namespace access

Affected: `tests/context-single-door.test.ts`, `importedNames`; B5-12 architectural enforcement. **Detector claim refuted; no existing off-allowlist production access found.**

Extracted the actual `importedNames` function into memory, stripping only TypeScript type annotations, without editing the test file. Fed it a namespace import of `@flock/store` followed by access to the namespace's `sqliteMemory`. It returned `[]`. Its named-import regular expression never inspects namespace imports. The source walker also limits itself to `.ts`, omitting `.mts` and `.tsx`.

Expected: an outside component obtaining memory access is detected. Actual: this ordinary import form is invisible. The seven current allowlist entries remain legitimate: domain memory/context, store memory, both export barrels, and CLI memory/context. The test's stale-entry assertion also exempts every `index.ts` by filename rather than checking its actual exports; reading the present barrels confirms their current validity, but the test alone does not prove it.

No code violation was planted on disk, no suite mutation result is claimed and no fix applied. A future regression should exercise namespace and supported module-extension access as well as named imports.

### V-004 — Medium: advice scanner misses destructuring around the reducer

Affected: `tests/context-single-door.test.ts`, advice-reader detector; B5-15 architectural enforcement. **Reproduced predicate bypass.**

The detector recognizes chained `.suggestion.` or `.suggestion[...]` reads. A module can destructure `suggestion` from an envelope and then read `suggestion.routing`; the exact detector predicate returns false. An independent stdin module used this form on synthetic advice and selected `attach` from a `conflict` floor without calling the reducer. Output: `MONOTONIC_BYPASS_DETECTED false`, then `before: conflict, after: attach`.

Expected: the claimed architectural rule catches advice consumption outside its two permitted modules. Actual: this equivalent syntax is invisible. This does **not** show that the current production intake bypasses the reducer, or that the reducer itself lowers caution. It refutes the detector's completeness. No implementation/test file was changed and no fix applied.

### V-005 — Medium: a fifth vacuous safety assertion / misleading ready-set claim

Affected: `tests/conductor-briefs.test.ts`, test `two briefs whose scopes cannot be held at once are never both held`. **Confirmed by source and the cross-revision counterexample.**

The test staffs backend `src` write and design `design` write, then claims both and asserts their held scopes do not overlap. Those supplied scopes cannot overlap: the forbidden condition is not expressible in this test's inputs. Its comment says it tests the “ready set”, but the test never calls `ready`. This particular safety assertion therefore does not demonstrate rejection of an incompatible claim.

The next test is nonvacuous for its narrower purpose: it injects a widened same-plan brief through a fake store port and expects refusal. That companion test does not cover the real store's cross-revision query boundary, and the full green suite coexists with V-001. This finding is about the disjoint-only assertion and its coverage claim, not a claim that the entire brief suite is vacuous. No test changed.

### V-006 — Medium: merge baseline is stale for the pinned candidates

Affected: verification brief's “only 3 conflicts” fact. **Refuted.**

Reproduce the exact temporary worktree merge above. Expected three conflicts in the named engineering documents; actual four, with an additional `BUGS.md` conflict. There are still zero code conflicts. The permitted resolution boundary leaves Phase B's merge incomplete. No original branch was changed.

### V-007 — Known blocker: BUG-042 reproduced; clean install additionally unavailable here

`pnpm install --frozen-lockfile --offline` fails with `ERR_PNPM_OUTDATED_LOCKFILE`, listing the 15 desktop dependencies absent from the root workspace lockfile. This confirms BUG-042 without network access. Attempting the mandated no-frozen install then fails registry DNS resolution. Existing dependency copies allowed current-source tests, but do not establish reproducible installation. No lockfile repair applied.

### V-008 — Low: combined formatting baseline differs from the brief

On exact backend Phase A, only `tests/UI-0.md` fails formatting. On the combined candidate, frontend's version of that receipt is formatted; only the tracked `apps/desktop/pnpm-lock.yaml` is flagged. Both checks exit 1. The brief's claim that the combined failure is only `tests/UI-0.md` is refuted. Neither file was reformatted.

## What could not be checked

- **Native Electron smoke was not run.** No `test:native`, `test:ui01`, or `scripts/launch.mjs --smoke` invocation. The human reviewer owns this check, including display, interaction and visual evidence.
- Four isolated guard-reversion spot-checks: prohibited by the user's no-implementation/test/policy-edit constraint. Historical pass/fail splits remain unverified.
- Successful clean dependency installation; package integrity and registry resolution. Root frozen installation remains blocked by BUG-042.
- Fully resolved integrated merge / integrated commit: additional `BUGS.md` conflict falls outside the authorized resolution set.
- Completed populated migration upgrade matrix from versions 26–29, full before/after row preservation and all historical packs/plans. The verifier harness failed as recorded; no pass is inferred.
- Real multi-process claim races, cross-Session claim exclusion, worker dispatch, provider accounts/quota/effort and blocked B2-10/B4 live paths.
- Desktop consumption of generalized context packs or staffing: that seam is not currently implemented in the inspected UI paths.
- Full pointer/keyboard/VoiceOver behavior, native folder picker/drop, visual fidelity or screenshot correctness.
- No exhaustive proof that every possible module syntax is caught by the architectural tests; concrete misses were instead reported.

## Evidence retention and preservation

Raw logs and disposable fixtures remain under `/tmp/flock-verification-014d10f.hNsxKv`; no scratch worktree was discarded. These paths are temporary, not durable project evidence storage. The reproduced observations and aggregate results needed for review are embedded in this report.

| Evidence             | SHA-256                                                            |
| -------------------- | ------------------------------------------------------------------ |
| `A-test.log`         | `e6bc49acb86c8b5437b595b2e4e7d1c2131a4717b9842f0e21430da9a1306281` |
| `A-adversarial.log`  | `e3d71f66628af5fb2b46c731d6ab553d8cf3f645a898c3a97421737422ad94ff` |
| `B-merge.log`        | `350e9e158486a0cef6f67e216b1674978ea6d9821a067c9c94b0ed98e8a73807` |
| `B-test.log`         | `8ea8b8b8743bae27beea0806e7190374bfc22a292ae311291d3116da2fb107f5` |
| `B-desktop-test.log` | `68de49080b11e41c7ba9eaf6b6b9148ee559849b98a926ac76717a872a356252` |
| `B-frozen.log`       | `a41084fd32087e1e3eb1e95a58e56bcd2c85850dd1c328c95061598256a0dc50` |

A supplementary read-only source inventory after the Phase B checks corroborated the current memory access list, including the domain barrel's `export * from "./memory.ts"`; no later source mutation was performed.

Original `main` and `frontend` refs remain at the starting hashes in the identity table. The original frontend checkout remains clean. The original root has only this new untracked report. `AGENTS.md` and `CLAUDE.md` remain byte-identical. **Nothing was pushed, committed, deployed, fixed, or marked Verified/Done.** The next action belongs to the implementation owners for the reproduced findings and to the human reviewer for native smoke and acceptance.
