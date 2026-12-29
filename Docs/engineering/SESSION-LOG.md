# Session log — append-only working records

Read latest entries at new session. Use concise structured note (template below); no private prompts, reasoning, secrets or raw logs. Session records are not the same as actual runtime Seshes. Store redacted receipt refs. Durable changes belong in ADR, BUGS, TASKS, CHANGELOG, memory as appropriate.

## 2026-12-27 — planning setup

- Role: PM/CTO planning. Changes: documentation scaffold, task dependency map, source integration work orders, initial ADRs, skills, test/security/pilot plans. Prior PRD and design aligned.
- Scope: documentation only; UI deferred. Flock folder read permitted, write outside current workspace not permitted. Scaffold created as separate package, not applied to original repo.
- Evidence: plan documentation, identical root instruction files verified before packaging; no live runtime, source import, auth or tests executed. Existing V3 simulated sample references remain unchanged.
- Next: B0-01 in actual Flock working directory; do not start backend code until B0 foundation decisions. Current blocker: need writable Flock project context and authorization to run supported native fixtures as required.

## 2026-12-27 13:01 UTC — B0-01 foundation intake

- Owner: current Codex session (tech lead). Scope: documentation and read-only project inspection, no provider or implementation changes. Status history: READY → IN_PROGRESS (intake) → BLOCKED.
- Root: `/Users/yash/Claude/Flock` (`pwd -P`); product and engineering docs identify Pods/Flock, not CC token observer. `git rev-parse --show-toplevel`, `git branch --show-current`, and `git status --short` each returned not-a-git-repository; `.git` absent. Branch/dirty state unavailable, not clean. Existing files preserved; no runtime source/fixture/package layout present.
- Reviewed canonical requirements, task dependencies, memory/architecture, spike, verification and security; proposed fixture recorded in FOUNDATION-SPIKE.md. No architecture ADR accepted and no dependency/tool installed.
- Evidence: `cmp -s AGENTS.md CLAUDE.md` exit 0; `diff -qr .agents/skills .claude/skills` exit 0 before edits. No configured format/lint/typecheck/unit/integration commands; not run. No runtime bug reproduced; BUGS unchanged.
- Blocker/unblock owner: user — approve dedicated Git initialization and planned synthetic fixture; current environment reserves `.git` as read-only, so Git-capable access or user initialization is required. Independent review/approval pending. B0-02 remains TODO until B0-01 exit. No live native provider calls authorized or attempted.

## 2026-12-27 13:08 UTC — B0-01 remote selection

- Owner: current Codex session (tech lead); status BLOCKED → BLOCKED. User selected `https://github.com/probablyworks-not/fleets` as intended remote; no change to product architecture or local root.
- Read-only GitHub repository metadata (repository ID 1513765856): public, default branch name main, size 0; branches endpoint returned an empty array. Local `git rev-parse --show-toplevel` and `git status --short` failed because no Git repository exists; branch/dirty state unavailable. Git metadata remains read-only in this workspace. No remote changes, commits, uploads or authentication changes.
- Added repository identity to README; updated TASKS and CHANGELOG. Git-capable access, fixture approval and independent planning review remain pending; public publication needs a separately approved file scope (or a user-selected private remote). No product bug or runtime change. No runtime test commands configured. Instruction and skill mirrors matched before changes.

## 2026-12-27 13:15 UTC — B0-01 start authorization/recheck

- Owner: current Codex session (tech lead); BLOCKED → BLOCKED. User authorized starting; assumed acceptance of the previously proposed local synthetic fixture. Keep the selected remote public as observed, but no publication or GitHub changes in this scope.
- `pwd -P` confirmed `/Users/yash/Claude/Flock`; `git rev-parse --show-toplevel`, `git branch --show-current`, `git status --short` all failed (no repository); `.git` absent and reserved read-only by workspace permissions. `git --version` returned 2.50.1 (Apple Git-155); workspace root itself writable. No init attempted against restricted metadata.
- User action needed: initialize dedicated local Git repository and set the selected remote using a Git-capable environment; no push required. Subsequent Git metadata writes/worktree probes need authorized Git-capable access. Independent planning review remains pending. B0-02 not started. Runtime checks not configured or run; no actual bug.

## 2026-12-27 13:17 UTC — B0-01 planning exit / B0-02 start

- Owner: current Codex session, tech lead then backend, branch `main` (unborn, no commits). User initialized Git and origin, then supplied result. B0-01 BLOCKED → IN_PROGRESS → DONE (planning-only); B0-02 TODO → IN_PROGRESS.
- Verified via `pwd -P`, `git rev-parse --show-toplevel`, `git branch --show-current`, `git remote -v`, and `git status --short --untracked-files=normal`: expected canonical root, main, correct origin; 13 untracked top-level entries, no staged changes. `git rev-parse --verify HEAD` failed as expected for unborn branch. No staged/pushed files and no prior project touched.
- Planning review: read-only Python assertions checked root, branch, exact remote, instruction/skill mirrors, absence of proposed fixture and plan scope (synthetic records, deliberate failure, sentinel, exclusion of production, reconciliation, scoped future live approvals). All passed; reviewed plan section SHA256 `36852b45d5dc8de244c1a188c4d1c65a74c788e0327718cb83e1a7061932f265`. Same session performed deterministic planning check, not an independent model or security proof; user independently performed Git setup. User go-ahead interpreted as fixture approval. No runtime checks required for planning exit.
- B0-02 scope: `spike/toolchain/`, `spike/fixtures/foundation/` (target inside separate future disposable repo, protected checks outside writer target), related documentation only. No dependency installs, native provider calls, remote actions or root Git mutations. Actual CLI version inventory taken read-only; record in toolchain evidence. Later Git metadata write/worktree access remains restricted; resolve before live probes.

## 2026-12-27 13:19 UTC — B0-02 fixture baseline

- Owner: current Codex session (backend), `main` unborn. B0-02 IN_PROGRESS → VERIFIED → DONE; B0-03 TODO → READY. Scope `spike/toolchain/`, `spike/fixtures/foundation/` and docs. No tracked baseline exists; only new scoped fixture files and specified docs changed.
- Inventory and dependency-free provisional tool choices documented in `spike/toolchain/B0-02.md`; observed Node 24.4.1, pnpm 10.14.0, macOS arm64 26.3, system SQLite 3.51.0, Claude 2.1.358 and Codex 0.180.0 (version only, PATH-alias warning). No install or auth.
- Frozen contract/fixture tests/sentinel hashed before target implementation. `node --check target/src/investors.ts` and `node --check protected/investors.test.ts` exit 0. Full `node --test protected/investors.test.ts` exit 1 with two passes/one expected FIX-02 failure, no skips/cancellations. Separate read-only deterministic TAP recheck asserted counts, exact test names/failure, unchanged protected and candidate digests, and exited 0 at wrapper level. No repaired candidate, isolated verifier or other model claimed. Same-session review permitted for this trivial fixture setup; B0-07 protects checks later.
- Evidence receipt: `spike/toolchain/B0-02.md`; content hashes only because no Git commit. No actual Pods bug, no lint/format/typecheck configured (tsc not on PATH), no native/integration/fault runs. `cmp -s AGENTS.md CLAUDE.md` and `diff -qr .agents/skills .claude/skills` exit 0. Root remains untracked, no stage/commit/push. Next B0-03 pin T3 source/license/seam, no runtime install prior to review. Later Git-capable access for fixture root/worktrees needed.

## 2026-12-27 13:23 UTC — B0-03 start

- Owner: current Codex session (integration), main unborn, existing untracked planning/fixture files preserved. B0-03 READY → IN_PROGRESS; user requested continuation and completing B0. Source review only before import; no installs or global configuration edits.
- Reconfirmed root, origin, branch, untracked status and mirror checks (exit 0); B0-02 DONE. Read-only GitHub source review found installed T3 CLI v0.1.18, matching released tag `v0.1.18` at commit `54edf6af83e72fefa86c2977afdd762b9075101c`; main separately inspected but is not the release under test.

- B0-03 IN_PROGRESS → VERIFIED → DONE (source audit); B0-04 TODO → READY. Evidence `imports/OSS-01/RECORD.md`, exact release pin and MIT/trademark, documented CLI/RPC/MCP/provider/workflow seams, source toolchain mismatch, telemetry and permission gaps. Installed version and help independently observed; no source or packages imported, no runtime claim.

## 2026-12-27 — B0-04 native capability probe

- Owner: current Codex session, integration, main unborn. B0-04 READY → IN_PROGRESS. User requested completing B0; scoped interpretation: existing native subscription only on synthetic fixture; no new billing/auth changes, no writes to user config or credential stores, no global installs.
- Native CLI status calls from fixture target using allowlisted environment (no credential variables): `claude auth status` exit 1, loggedIn false, authMethod none, apiProvider firstParty; `codex login status` exit 0, ChatGPT authenticated. No raw auth status stored, no secret read or extracted. Claude live probe blocked until user reauthenticates through supported native method.

- Loopback preflight: Python socket bind to `127.0.0.1:0` raised PermissionError [Errno 1] Operation not permitted. No T3 server started, no native model calls or workflow runs. B0-04 IN_PROGRESS → BLOCKED; B0-05/06/07/09 remain TODO with unmet dependencies. See spike/providers/B0-04.md. User/native login and authorized local listener/Git-capable execution environment are required.

## 2026-12-27 — B0-08 source audit start

- Owner: current Codex session (integration/QA source review), main unborn; B0-03 DONE, B0-08 TODO → IN_PROGRESS. Read-only pinned upstream inspection, scoped evidence docs under imports/OSS-04 and OSS-05. No import, package install, global configuration change, or execution of upstream code.

- B0-08 IN_PROGRESS → VERIFIED → DONE (source-audit exit only). Reviewed 24 pinned files (including six upstream test files) across exact Friday and Claw refs. Read-only structural validation confirmed all returned source bodies nonempty, valid blob SHA format, both MIT license texts with permission grants. Decision: local narrow adaptation only; protect check inputs independently and fail closed. Audit deliverables imports/OSS-04/RECORD.md and imports/OSS-05/RECORD.md. Same-session source review, no independent agent reviewer or upstream executed tests; B3-03 import gate still mandatory.
- Regression recheck: from spike/fixtures/foundation, `shasum -a 256 protected/CONTRACT.md protected/investors.test.ts protected/sentinel.txt target/package.json target/tsconfig.json target/src/investors.ts` matched all six B0-02 digests. Both `node --check target/src/investors.ts` and `node --check protected/investors.test.ts` exit 0. `node --test --test-reporter=tap protected/investors.test.ts` exit 1, 3 tests, 2 pass, exact expected FIX-02 failure, zero skips/cancellations. `cmp -s AGENTS.md CLAUDE.md`, `diff -qr .agents/skills .claude/skills` exit 0. No semantic typecheck/lint/format/integration/fault commands configured; not run. BUGS unchanged (no product defect). No Git stage/commit/push, new dependencies or billing.
- B0 checkpoint: 4/9 tasks DONE (01/02/03/08); 04 BLOCKED; 05/06/07/09 TODO. Resume B0-04 after user native Claude login and local loopback/Git-capable access. No B1 until B0-09 approved decision.

## 2026-12-27 13:48 UTC — B0-04 resumed preflight

- Owner: Codex integration session, Flock main unborn. B0-04 BLOCKED → IN_PROGRESS → BLOCKED on live supervised provider proof. Earlier login and loopback blockers cleared. Scoped approvals covered ephemeral loopback, temporary fixture Git setup, and bounded T3 boot/stop.
- Receipt: [B0-04](../../spike/providers/B0-04.md). Both native status commands exited 0, fixture commit `204927aa52e87c5d4cbcfaa687b6a932509d41fd` was clean, T3 answered on the owned loopback listener and exited 0 on stop. Flock Git metadata was not modified.
- Recheck: both Node syntax checks exit 0, all six B0-02 digests match, TAP exit 1 with the intentional FIX-02 failure (2 pass, no skips or cancellations). No product defect. No configured product lint/format/typecheck/integration runs.
- Next: verify supervised settings and obtain live provider approval before running B0-04 lifecycle probes. B0-05/06/07/09 remain TODO. Architecture approval remains a separate gate before B1.

## 2026-12-27 18:12 UTC — B0-04 approved supervised launch

- Owner: Codex integration session, Flock unborn main. Status BLOCKED → IN_PROGRESS → BLOCKED. Scope: approved synthetic Claude and Codex starts using isolated T3 v0.1.18 and existing native subscriptions.
- [Receipt](../../spike/providers/B0-04.md): Codex thread persisted with Supervised permissions, then its native app server exited with EPERM. Claude launch returned an opaque error and project thread listing remained empty before Codex started. Stopped both owned T3 sessions and confirmed listeners were gone.
- Rechecked fixture HEAD, clean status, all six frozen hashes, syntax checks, and TAP baseline (2 pass, deliberate FIX-02 failure, zero skips/cancellations). No product defect. Product format/lint/semantic typecheck/integration commands remain unconfigured.
- Next: B0-04 in an authorized scoped environment where both native provider processes can start. B0-05/06/07/09 remain gated. Runtime and scheduler decisions are pending.

## 2026-12-27 21:39 UTC — B0-04 local startup isolation

- Owner: Codex integration session, Flock unborn main. BLOCKED → BLOCKED. Direct Codex stdio initialize reproduced EPERM with native home defaults and succeeded with an empty temporary CODEX_HOME. No provider turn, fixture change, or confirmed Pods defect. [Receipt](../../spike/providers/B0-04.md).
- Verified clean fixture porcelain and instruction and skill mirrors. No product commands configured. Next remains a supervised probe where the native subscription session can start within the approved scope.

## 2026-12-27 21:47 UTC — B0-04 scoped native rerun

- Owner: Codex integration session, Flock unborn main. BLOCKED → IN_PROGRESS → BLOCKED. Reviewed scoped execution allowed Codex native startup through T3. Two Supervised turns failed on unsupported account models. Claude returned a generic error before a thread ID was available.
- [Receipt](../../spike/providers/B0-04.md): native Codex thread and terminal event observed, neither provider returned the expected reply. Owned servers exited cleanly. Fixture HEAD and six frozen hashes matched. No confirmed Pods defect.
- Next: diagnose Claude launch and discover account-specific Codex model availability through a supported read-only interface. B0-05/06/07/09 remain gated.

## 2026-12-27 22:08 UTC — B0-04 supervised Codex start and completion

- Owner: Codex integration session, Flock unborn main. BLOCKED → IN_PROGRESS → BLOCKED. A native read-only model list supplied the advertised default. One Supervised Codex T3 turn completed with the exact synthetic reply. [Receipt](../../spike/providers/B0-04.md).
- Verified Supervised mode, project/thread correlation, owned server shutdown and fixture integrity. Claude launch and remaining lifecycle checks gate the next B0 tasks.

## 2026-12-28 05:25 UTC — B0-04 Claude lookup and Codex resume

- Owner: Codex integration session, Flock unborn main. BLOCKED → IN_PROGRESS → BLOCKED. T3 trace isolated Claude's failure to adapter lookup during thread creation. Named-instance retry with the installed executable reproduced it. No Pods defect or T3 fix claimed.
- Codex resumed across restart on the same native thread with a new completed turn. Verified both server stops, fixture HEAD, clean status, and frozen hashes. Interrupt and native approval proof remain open. [Receipt](../../spike/providers/B0-04.md).

## 2026-12-28 05:28 UTC — B0-04 Claude startup trace comparison

- Owner: Codex integration session, Flock unborn main. BLOCKED → BLOCKED. With explicit Codex disable and a twelve-second wait, Claude driver construction completed but orchestration lookup still failed. Shutdown and fixture integrity rechecked. [Receipt](../../spike/providers/B0-04.md).

## 2026-12-28 06:15 UTC — B0-04 Claude registry mismatch resolved

- Owner: Codex integration session, Flock unborn main. BLOCKED → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Same-process snapshot and orchestration capabilities identified the installed adapter as `claudeAgent`. Corrected the isolated launch and observed the expected Claude reply in Supervised mode. [Receipt](../../spike/providers/B0-04.md).
- Verified server shutdown and frozen fixture integrity. Claude resume and native interrupt and approval checks still gate B0-04. No Pods runtime defect reproduced.

## 2026-12-28 07:32 UTC — B0-04 native lifecycle evidence

- Owner: Codex integration session, Flock unborn main. IMPLEMENTED_UNVERIFIED → IN_PROGRESS → IMPLEMENTED_UNVERIFIED pending separate review. Both providers completed start, same-native-thread resume, native command approval decline and active-turn interruption. [Receipt](../../spike/providers/B0-04.md).
- Checked native events against T3 projection, clean fixture and six hashes, owned exits and absent listeners. No Pods runtime defect. Next B0-04 reviewer gate, then B0-05 and B0-07.

## 2026-12-28 07:34 UTC — B0-04 independent review and B0-05 intake

- Owner: Codex integration session, Flock unborn main. Separate reviewer passed raw lifecycle and independently reran the offline quota fixture with two passes. B0-04 IMPLEMENTED_UNVERIFIED → DONE. [Receipt](../../spike/providers/B0-04.md).
- B0-05 TODO → IN_PROGRESS under current Codex runtime session, with deterministic isolated T3 Workflows only. B0-07 is independently eligible.

## 2026-12-28 07:37 UTC — B0-07 scoped worktree and process

- Owner: Codex verification probe, Flock unborn main. TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. [Evidence](../../spike/isolation/B0-07.md). An isolated process could edit only the assigned file, an overlapping lease was denied, stopping the owned process preserved the dirty writer, and independent checkout baseline and protected hashes matched. Separate review pending.

## 2026-12-28 — B0-07 independent acceptance

- Owner: Codex verification probe, Flock unborn main. IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer checked preserved candidate and reran scoped probe exit 0. [Evidence](../../spike/isolation/B0-07.md).

## 2026-12-28 — B0-05 accepted, B0-06 comparison prepared

- Owner: Codex runtime spike, Flock unborn main. B0-05 IN_PROGRESS → DONE after separate reviewer reproduced all three fault harnesses. [Evidence](../../spike/t3-workflow/B0-05.md).
- B0-06 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. [Comparison](../../spike/openworkflow/B0-06.md). T3 passed, so OpenWorkflow is a documented alternative and was not installed. Separate comparison review pending.

## 2026-12-28 07:41 UTC — B0-06 accepted, B0-09 proposal

- Owner: Codex tech lead, Flock unborn main. B0-06 IMPLEMENTED_UNVERIFIED → DONE after separate review. B0-09 TODO → IN_PROGRESS → BLOCKED pending user approval of the [foundation decision](B0-09-FOUNDATION-DECISION.md).
- Node 24.4.1 with bundled SQLite 3.50.2 passed temporary foreign-key rejection, commit/rollback and reopen smoke. Binding emitted an experimental warning. No product package installation, format/lint/typecheck or integration scripts configured.
- Next: user approval for the recorded ADR, then B1-01 only.

## 2026-12-28 08:05 UTC — B0-09 accepted, B1-01 intake

- Owner: Codex backend session, Flock unborn main. User approved B0-09. B0-09 BLOCKED → DONE. B1-01 TODO → IN_PROGRESS. Scope is workspace, development tools, and frozen fixture checks.

## 2026-12-28 — B1-01 workspace candidate

- Owner: Codex backend session, Flock unborn main. B1-01 IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Fresh offline frozen install and all declared checks passed. Recorded BUG-001 and its correction, package licenses and exact candidate hashes. [Receipt](../../tests/B1-01.md).

## 2026-12-28 — B1-01 independent acceptance

- Owner: Codex backend session, Flock unborn main. B1-01 IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer repeated the offline frozen install and format, lint, typecheck and test commands, with two passes and no skips. Verified candidate and protected fixture hashes and installed licenses. BUG-001 resolved. [Receipt](../../tests/B1-01.md).
- Next eligible task: B1-02 SQLite store boundary, migrations and backup/restore.

## 2026-12-28 — B1-02 intake

- Owner: Codex store implementation, Flock unborn main. B1-02 TODO → IN_PROGRESS after verified B1-01. Scope: SQLite connection and schema version boundary, transactional migration tests, and checksum-verified backup and restore to new paths.

## 2026-12-28 — B1-02 independent acceptance

- Owner: Codex store implementation, Flock unborn main. B1-02 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer reproduced the frozen offline install and all declared checks with 10 passes and no skips. Candidate and baseline hashes matched. BUG-002 resolved. [Receipt](../../tests/B1-02.md)
- Node SQLite remains experimental. Restore publishes to a new offline path. No blocker for the scoped B1-02 contract. Next eligible task: B1-03 project identity and repo policy.

## 2026-12-28 — B1-03 intake

- Owner: Codex domain implementation, Flock unborn main. B1-03 TODO → IN_PROGRESS after verified B1-02. Scope: local project registration, canonical repository inspection and identity checks, persisted metadata, migration v3, and synthetic Git fixture tests.

## 2026-12-28 — B1-03 independent acceptance

- Owner: Codex domain implementation, Flock unborn main. B1-03 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Reviewer caught a hidden-index clean-policy gap, then independently verified the repaired candidate. BUG-003 and BUG-004 resolved. Fresh offline frozen install and declared checks passed with 15 tests and no skips. [Evidence](../../tests/B1-03.md)
- Scope: caller-authorized standalone primary Git worktrees. Linked worktrees and unsupported configurations remain outside this contract. No blocker for B1-03. Next task: B1-04 Sesh and immutable goal revisions.

## 2026-12-28 — B1-04 intake

- Owner: Codex domain implementation, Flock unborn main. B1-04 TODO → IN_PROGRESS after independent B1-03 acceptance. Scope: project-scoped Seshes, immutable goal revision history, draft/canceled lifecycle, migration v4 and synthetic checks.

## 2026-12-28 — B1-04 independent acceptance

- Owner: Codex domain implementation, Flock unborn main. B1-04 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer reproduced a fresh frozen offline install, all declared checks and 21 passes with zero skips. Candidate and protected fixture digests matched. No defect or blocker in the implemented contract. [Receipt](../../tests/B1-04.md)
- Next backlog task: B1-05 plan and task graph. B1-06 event/outbox is independently eligible.

## 2026-12-28 — B1-05 intake

- Owner: Codex domain implementation, Flock unborn main. B1-05 TODO → IN_PROGRESS after independent B1-04 acceptance. Scope: append-only plan versions, validated task graph and scope/risk contracts, and deterministic dependency readiness.

## 2026-12-28 — B1-05 independent acceptance

- Owner: Codex domain implementation, Flock unborn main. B1-05 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Reviewer identified a filesystem alias gap and independently verified the fixed ASCII-scoped candidate. BUG-005 resolved. Clean offline install and all declared checks passed with 27 tests and zero skips. [Receipt](../../tests/B1-05.md)
- No blocker for the scoped contract. Filesystem authorization, approvals and scheduler admission remain later gates. Next in backlog order: B1-06 event/outbox and command journal.

## 2026-12-28 — B1-06 intake

- Owner: Codex store implementation, Flock unborn main. B1-06 TODO → IN_PROGRESS. B1-02 and B1-04 are independently accepted. Scope: journaled Sesh lifecycle commands, atomic log/outbox, replayable status projection and crash evidence.

## 2026-12-28 — B1-06 independent acceptance

- Owner: Codex store implementation, Flock unborn main. B1-06 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer reproduced clean offline install and 33 passing tests with zero skips, including process-exit rollback, competing retries and replay. Candidate and baseline hashes matched. BUG-006 resolved. [Receipt](../../tests/B1-06.md)
- No blocker in the journaled Sesh lifecycle scope. Publisher and other command types remain later work. Next task: B1-07 content-addressed artifacts.

## 2026-12-28 — B1-07 intake

- Owner: Codex store implementation, Flock unborn main. B1-07 TODO → IN_PROGRESS after independent B1-06 acceptance. Scope: immutable scoped metadata, digest-addressed bytes, guarded registered-repository file imports, and incomplete publication recovery.

## 2026-12-28 — B1-07 independent acceptance

- Owner: Codex store implementation, Flock unborn main. B1-07 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Reviewer reproduced frozen offline install, format, lint, typecheck and 38 passing tests with no skips. Reviewed candidate and fixture digests matched. No new product bug or blocker. [Receipt](../../tests/B1-07.md)
- Next task: B1-08 acceptance contracts and approvals. Metadata restore requires retained artifact files. Out-of-band cleanup of abandoned stages remains outside the automatic store operations.

## 2026-12-28 — B1-08 intake

- Owner: Codex domain implementation, Flock unborn main. B1-08 TODO → IN_PROGRESS after B1-05 and B1-07 acceptance. Scope: immutable acceptance contract revisions, project/Sesh/task scoping, weighted required checks, explicit approval and proof binding.

## 2026-12-28 — B1-08 independent acceptance

- Owner: Codex domain implementation, Flock unborn main. B1-08 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer reproduced the frozen offline install, all declared checks and 43 passing tests with no skips. Candidate and baseline hashes matched. No new defect or blocker within scoped contract. [Receipt](../../tests/B1-08.md)
- Next task: B1-09 headless CLI and integration gate. Check execution and scoring remain later work.

## 2026-12-28 — B1-09 intake

- Owner: Codex CLI implementation, Flock unborn main. B1-09 TODO → IN_PROGRESS after reviewed B1-03 through B1-08. Scope: local JSON CLI, deterministic process-restart demo and integration gate.

## 2026-12-28 — B1-09 independent acceptance and B1 exit

- Owner: Codex CLI implementation, Flock unborn main. B1-09 IN_PROGRESS → IMPLEMENTED_UNVERIFIED → DONE. Separate reviewer reproduced the frozen clean install, all declared checks, 45 passes without skips, the deterministic demo and one-line typed CLI diagnostics. Candidate and baseline fixture hashes matched. BUG-007 resolved. [Receipt](../../tests/B1-09.md)
- B1 complete. No blocker for the local single-user CLI. No server or provider activity in this task. Next eligible task: B2-01 selected provider adapter and fake contract harness.

## 2026-12-28 — B2-01 intake

- Owner: Codex integration implementation, Flock unborn main. B2-01 TODO → IN_PROGRESS after B1-09 and B0-09 acceptance. Scope: native provider port, local T3 transport and offline protocol fixtures. No live provider calls.

## 2026-12-28 — B2-01 independent acceptance

- Owner: Claude review session, Flock unborn main. B2-01 IMPLEMENTED_UNVERIFIED → DONE. The implementer's handoff to a separate reviewer was interrupted before a verdict was recorded; this session completed that review only, and made no change to the candidate. All nine candidate hashes reproduced byte-for-byte. Clean install in an isolated copy with no pre-existing dependency tree, then format, lint, typecheck and test each exited 0 with 1 unit and 49 integration passes, zero skips and zero cancellations. All five provider scenarios passed. [Receipt](../../tests/B2-01.md)
- Limitation: the offline install property was not reproduced. The global pnpm store is empty, so `--offline` failed on `oxlint@1.38.0`; the user authorized a network-backed frozen install. The lockfile stayed frozen, so versions and integrity hashes are the pinned ones. Restoring the pnpm store is an environment task and no BUGS entry was opened, but later reviews cannot claim an offline install until it is restored.
- No live provider call, listener, T3 startup or billing change in this review. Next eligible tasks: B2-02 scheduler adapter and durable run state, and B2-03 permission policy, which is independently eligible on B1-08 and B2-01.

## 2026-12-28 — B2-02 intake and implementation

- Owner: Claude runtime implementation, Flock unborn main. B2-02 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED after accepted B2-01. Scope: the scheduler port and T3 workflow adapter, the durable run record with migration v9, and the idempotency, single-scheduler and reconciliation boundary. No live T3 call, workflow start, agent launch or listener.
- Implemented run-key idempotency with claim-before-dispatch, intent recorded before the external call, uncertain outcomes that refuse blind retry, reconcile-owned redispatch only on certain absence, monotonic checkpoints that survive restart, and single-scheduler ownership enforced in both the service and database triggers. Format, lint, typecheck and test each exited 0 with 1 unit and 59 integration passes, zero skips. A negative control confirmed the concurrency guard is actually load-bearing. [Receipt](../../tests/B2-02.md)
- Not done here and not claimed: live CLI flag confirmation (B2-10), attempts and leases (B2-05), approval signals (B2-07), startup reconciliation sweeps (B2-09). The implementer cannot accept this task; a separate reviewer must verify before DONE. Next: independent review of B2-02, then B2-03 permission policy, which is independently eligible.

## 2026-12-28 — B2-03 intake and implementation

- Owner: Claude security implementation, Flock unborn main. B2-03 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Dependencies B1-08 and B2-01 are both accepted, so the task was eligible while B2-02 awaits review. Scope: default-deny permission policy, scope and approval binding, path and process guards, and the managed external action journal with migration v10. No external send, spawn, network request or provider call.
- Implemented a closed operation registry, real-path containment that defeats symlink and symlinked-parent escape while allowing the ordinary create case, protected paths that stay readable but never writable, argv/cwd/env allowlists, approvals bound to scope, contract revision, operation and exact target digest with expiry, redacted summaries, and an intent-before-effect journal whose uncertain state refuses every retry until reconcile settles it. Format, lint, typecheck and test each exited 0 with 1 unit and 71 integration passes, zero skips. [Receipt](../../tests/B2-03.md)
- Five negative controls confirmed the guards are load-bearing. One control initially passed and exposed that the denial assertions checked the reason string but not the outcome; the assertions were hardened and the control then failed correctly. Recorded in the receipt rather than silently corrected.
- Not claimed: effect execution adapters, worktree and lease work (B2-04), approval signal flow (B2-07), reconciliation sweeps (B2-09), and the time-of-check to time-of-use gap between decision and effect. The implementer cannot accept this task. Next: independent review of B2-02 and B2-03, then B2-04.

## 2026-12-28 — B2-02 and B2-03 review: FAIL, both remain unverified

- Reviewer: the same Claude session that implemented both tasks. This is a self-review and does not satisfy the reviewer-independence boundary, so neither task may move to DONE on it. Both stay IMPLEMENTED_UNVERIFIED and still need a genuinely separate reviewer.
- Reproduction passed. Clean copy at `/private/tmp/claude-501/s/894345677862/scratchpad/flock-b22-b23-review-1798463627` with no pre-existing dependency tree, frozen install, then format, lint, typecheck and test each exited 0 with 1 unit and 71 integration passes and zero skips. All B2-03 candidate hashes matched.
- Verdict FAIL on substance. Three defects found and recorded: BUG-008 scheduler reconcile dispatches a substituted intent it never checks against the stored fingerprint (S2 integrity, reproduced by probe); BUG-009 external action reconcile retries without re-evaluating permission, so a revoked approval does not stop an external send (S2 security, reproduced by probe); BUG-010 a failed scheduler cancel records no uncertainty (S3, found by inspection). Both reproduced defects are on reconcile paths, which the suites exercised only on the success route.
- Evidence hygiene: the B2-02 receipt is stale for four shared files, because B2-03 changed `package.json`, `packages/runtime/src/index.ts`, `packages/store/src/index.ts` and `packages/store/src/migrations/index.ts` after it was written. The B2-02 receipt must be re-pinned against the current tree before any acceptance. All B2-02 task-specific files still match.
- Next: fix BUG-008, BUG-009 and BUG-010 with regression tests, re-pin the B2-02 receipt, then obtain a separate reviewer for both tasks. B2-04 depends on B2-03 and should not start until these are settled.

## 2026-12-28 — BUG-008, BUG-009 and BUG-010 fixed with regression tests

- Owner: Claude runtime and security implementation, Flock unborn main. B2-02 and B2-03 both remain IMPLEMENTED_UNVERIFIED; the fixes were written by the same session that wrote the original code, so a separate reviewer is still required before either moves to DONE.
- BUG-008: scheduler `reconcile` now validates the intent and refuses a mismatched fingerprint, project or run key with `conflict`. BUG-009: the external action retry argument is now `{ action, effect }`, policy is re-evaluated before any retry, the action must match the recorded key, project, operation and target digest, refusals are journaled as denials, and a malformed retry is typed `invalid_input`. BUG-010: migration v11 adds `cancel_uncertain`, a failed cancel records it and blocks further cancels until `reconcileCancel` settles the run; a cancel that never landed clears the flag.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 76 integration passes, zero skips, up from 71. Five regression tests added. Three negative controls each failed the matching regressions and the candidate was restored byte-identical after every control. The two original attack probes no longer reproduce: the substituted intent is refused, and the revoked approval stops the retry at one send instead of two.
- Both receipts were re-pinned against the repaired tree and now match it exactly, which also clears the stale B2-02 hashes caused by B2-03's shared-file edits. BUG-008, BUG-009 and BUG-010 moved to resolved pending that independent review. Next: separate reviewer for B2-02 and B2-03, then B2-04.

## 2026-12-28 — B2-04 intake and implementation

- Owner: Claude Git implementation, Flock unborn main. B2-04 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Dependency deviation: B2-03 is IMPLEMENTED_UNVERIFIED rather than DONE, so this dependency is unmet under the normal rule; the user authorized starting after it was raised twice. A later change to B2-03's permission contract may invalidate part of this evidence.
- Implemented linked worktree lifecycle with boundary-side branch and commit validation and bounded, allowlisted Git invocation; lease ownership with monotonic never-reused fencing tokens, recorded process identity and expiry that authorizes nothing yet releases nothing; scope conflict judged by `scopesConflict`, newly exported from the domain so the plan graph and the runtime share one rule; dirty preservation through refusal and abandonment; and migration v12 with retained, immutable lease history. Format, lint, typecheck and test each exited 0 with 1 unit and 84 integration passes, zero skips, up from 76. [Receipt](../../tests/B2-04.md)
- Four negative controls each failed the matching scenarios and the files were restored byte-identical. Two defects were found and fixed while building: the service leaked a domain `PlanError` for a malformed scope, and branch validation accepted `pods/../escape` by relying on Git to refuse it.
- Not claimed: a sandbox around whatever runs inside a worktree, reaping of expired leases, serial integration and merge order (B3-09), or attempt and retry mapping (B2-05). Four B2 tasks now await a separate reviewer. Next: independent review of B2-02, B2-03 and B2-04, or B2-05 on the same authorization.

## 2026-12-28 — B2-05 intake and implementation

- Owner: Claude runtime implementation, Flock unborn main. B2-05 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Dependency deviation continues: B2-02 and B2-04 are both unverified, on the user's standing authorization to proceed and defer independent review.
- Implemented assignments with one open owner per task and an explicit 1 to 10 attempt cap; attempts mapped to scheduler runs by deterministic run key so a repeated start reuses the in-flight attempt; lease re-checked on every start through the workspace authority; bounded retries that close the assignment at the cap or refuse as retry_exhausted; idempotent cancellation that makes the assignment terminal and cannot relaunch; uncertain dispatch that blocks relaunch; and survivor reconciliation that reclaims only a certainly-gone process, treating unknown as not gone. Migration v13 adds assignments and attempts with terminal and identity triggers and retained history.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 94 integration passes, zero skips, up from 84. Six negative controls; one initially produced a syntax error instead of a behavioral change, was identified as an invalid control and redone before being counted. [Receipt](../../tests/B2-05.md)
- A lint warning about an unused import exposed that the lease authority was a stub rather than the real service. An end-to-end scenario was added composing the real workspaceService, a real Git worktree and the real schedulerService, so the B2-04 and B2-02 seams are proven at runtime.
- Not claimed: real process-identity observation (B2-09), provider or quota leases, failure routing and repair policy (B3-07), deriving attempt outcomes from observed run state (B2-07), usage records (B5-09). Next: B2-06 Conductor classification, which depends on B1-08 and B2-01 only.

## 2026-12-28 — B2-06 intake and implementation

- Owner: Claude PM/runtime implementation, Flock unborn main. B2-06 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Dependencies B1-08 and B2-01 are both DONE, so this task carries no dependency deviation.
- Implemented deterministic pre-model classification over intent only, scoring open Seshes by normalized Jaccard similarity with stable ordering; attach, create and conflict outcomes with an explicit threshold and margin and all candidate scores returned for audit; examples and exclusions kept out of classification entirely; and a proposal validator that reuses the domain's validatePlan for graph and scope rules, caps fanout, refuses scope outside the caller's authority, and refuses any proposal that contradicts or redirects the classification. Nothing invalid reaches the dispatcher.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 101 integration passes, zero skips, up from 94. Six negative controls each failed the matching scenarios with the sources restored byte-identical. [Receipt](../../tests/B2-06.md)
- Defect found by my own probe rather than by the suite: an intent in a non-ASCII script normalized to empty and was refused as invalid_input, which would lock a user out of the Conductor for writing in their own language. It now classifies as create, with a regression covering a Japanese and a punctuation-only intent. A lint warning also caught an unused import left from a rewrite.
- Not claimed: semantic matching, tuned thresholds (B5-10 pilot data), prompt assembly or model selection (B5-07), composition into the command flow (B4-01). Next: B2-07 approval signals, pause and resume, which depends on B2-05 and B2-06.

## 2026-12-28 — B2-07 intake and implementation

- Owner: Claude runtime implementation, Flock unborn main. B2-07 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. Dependency deviation continues: B2-05 and B2-06 are both unverified, on the user's standing authorization to proceed and defer independent review.
- Implemented approval requests raised before any gated effect, with pause and resume expressed as a gate that opens only for an approval still inside its validity window, so the effect function is not called at all while pending, declined, timed out, cancelled or expired. Request keys are idempotent and pin the whole question including its scope; one signal key has one effective delivery, enforced by a unique index as well as by the service; a signal answering a different contract version is stale and leaves the request pending; an early signal is retained but never applied; the decision deadline and the approval's validity are separate and timing out is always a refusal. Every delivery is recorded with its disposition. Migration v14 adds approval_requests and approval_signals with decided-once, immutability and retained-history triggers.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 118 integration passes, zero skips, up from 101. Twelve negative controls each failed the matching scenarios with the service restored byte-identical, verified by SHA-256. [Receipt](../../tests/B2-07.md)
- Two defects found by my own probe of the identity keys rather than by the suite, both recorded with reproductions. BUG-011, S2: the request key did not pin the scope, so an approval given for one Sesh and task authorized another through the same key. BUG-012, S3: a signal key reused for a different request was reported as a duplicate, returning a decision that had never been delivered for that request. Both fixed with regressions and both original probes re-run and refused.
- Deliberate departure recorded as a limitation, not a bug: a retained early signal is never applied, because applying it would honour an answer to a question nobody had been shown. B0-05 observed retention without saying whether retention implies delivery; auto-apply would be a contract change.
- Not claimed: a background timer for deadlines (B2-09 sweeps them), interrupting an effect whose approval expires mid-flight, binding the gate to a specific performed effect (B2-03's journal, composed in B4-01), and a concurrency race on the two tables. Next: B2-08 provider status, rate, quota and auth failures, which depends on B2-01 and B2-07.

## 2026-12-28 — B2-08 intake and implementation

- Owner: Claude runtime implementation, Flock unborn main. B2-08 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. B2-01 is DONE; B2-07 is unverified, so the dependency deviation continues on the user's standing authorization.
- Implemented provider health derivation with unknown as a first-class non-routable state, routing that prefers where a Sesh already runs and otherwise the policy's order without regard to health, explicit blocks for authentication, availability and unknown state that are never resolved by substitution, quota pauses carrying the reported reset and auto-resume flag, fallback only where the user declared one and only across accounts where crossing was explicitly permitted, durable per-Sesh billing bindings that are appended and never edited, policy-declared models and effort levels checked against what the instance actually offers, context handoffs that never claim a resumable native thread, and usage observation in which an unreported count stays unknown and is never totalled as zero. Migration v15 adds provider_bindings with immutability and retained-history triggers.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 140 integration passes, zero skips, up from 118. Eleven negative controls, both source files restored byte-identical and verified by SHA-256. [Receipt](../../tests/B2-08.md)
- The first test run caught a design fault of mine: selection picked the first usable instance, so a quota-blocked provider was silently routed around even with fallback set to none, which is precisely what this task's exit criteria forbid. Selection was restructured around a preferred instance chosen without regard to health.
- Two negative controls initially passed, exposing that my own suite did not cover the task's central rule: a blocked provider had never been tested against a ready sibling, and the mixed-billing check on the ready path was unreached. Two scenarios were added before the controls were counted. A third attempted control passed because a duplicate guard catches the same case; that is reported in the receipt rather than counted.
- Two defects found by probing beyond the suite, both recorded with reproductions. BUG-013, S2: an unreadable quota reset time read as a cleared block, so untrusted provider text could authorize further spending. BUG-014, S2: a model named after an Object.prototype member bypassed the policy allowlist and crashed on an inherited value instead of being refused. Both fixed with regressions and both probes re-run and refused.
- Not claimed: observed billing identity or effort capability, which T3 v0.1.18 does not expose and which are therefore declared by policy; durable quota state across restarts (B2-09); usage accumulation and records (B5-09); context packing (B5-07); composition into assignments (B4-01); a concurrency race on the binding table. Next: B2-09 startup reconciliation and action recovery, which depends on B2-05 and B2-07.

## 2026-12-28 — B2-09 intake and implementation

- Owner: Claude runtime and store implementation, Flock unborn main. B2-09 TODO → IN_PROGRESS → IMPLEMENTED_UNVERIFIED. B2-05 and B2-07 are both unverified, so the dependency deviation continues on the user's standing authorization.
- Implemented a read-only cross-boundary scan and a recovery pass that writes only through the owning services and performs no external effect. Every scenario composes the real scheduler, attempt and approval services over a real SQLite store, with only the scheduler transport faked and its dispatch and locate counts asserted. No migration was needed; the store side is queries that reuse the owning stores' row decoders, now exported so recovery cannot decode a row more loosely than the writer.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 156 integration passes, zero skips, up from 140. Eleven negative controls with the touched sources restored byte-identical and verified by SHA-256. [Receipt](../../tests/B2-09.md)
- Two design faults of mine were caught by the suite's first run. I expected reconcile without an intent to redispatch, which it correctly refuses because the run record keeps only a fingerprint and the payload is not recoverable. Following that through found the real issue: once recovery clears an unconfirmed dispatch, no ordinary path will launch that run, because start() refuses a claim it did not create. Reporting it as settled and the project as ready would have been a false claim, so it is reported as needing the recorded intent re-offered, with the scenario asserting that start() is refused and reconcile with the intent dispatches exactly once.
- Two negative controls initially passed. One exposed that no scenario produced the unchanged disposition, because the harness lease authority always refused; a scenario was added. The other, un-wrapping the two writes that end an assignment, is not catchable by any test without a real crash, and is reported as a correctness argument rather than counted as a proven guard. A third control was excluded as too broad.
- BUG-015 found by probing beyond the suite: an attempt left live under an ended assignment was invisible to the scan, making the readiness claim false. Root cause was in B2-05, where cancel and reconcileSurvivor each wrote the attempt and assignment separately; both pairs are now one transaction and the scan reports and closes such orphans. Because that changed B2-05 source, the B2-05 receipt is now stale for packages/runtime/src/attempts/service.ts and must be re-pinned by the reviewer. Recorded in TASKS.md as well.
- Not claimed: injected-crash proof of atomicity, project isolation as a scenario rather than a probe, resuming anything, durable quota state still open from B2-08, a retry cap or escalation ladder, and real process-identity observation. Next: B2-10, the milestone gate, which depends on every other B2 task and is the last row in B2.

## 2026-12-28 — B2-10 fault suite and receipt review, gate left open

- Owner: Claude QA, Flock unborn main. B2-10 TODO → IN_PROGRESS → BLOCKED. Every dependency B2-03 to B2-09 is unverified, the ordinary condition of a gate that runs before its own reviewer; the deviation stands on the user's standing authorization.
- The user was asked whether to run the gate's controlled live native task and chose to have the fault suite completed with the live run left for separate authorization. That run was therefore not performed and is not claimed: it would contact a real provider under their native login and spend their subscription. B2 is not gated and no B2 task may move to DONE on this receipt.
- Delivered the fault suite as tests/faults.test.ts: eleven scenarios composing the real scheduler, attempt, approval, policy-journal, recovery and provider boundaries over one real SQLite store, with faults injected at each seam and no external effect of any kind. Covers the fixture event stream, duplicate suppression and terminal stop, no duplicate dispatch under transport faults or a concurrent claim, stop that stays stopped, a failed stop blocking until reconciled, resume gated on a real approval with duplicate signals collapsing to one effect, four out-of-scope refusals with the effect uncalled and kept as denied evidence, an approval that cannot be reaimed, an unknown-outcome mutation blocking every retry until a certain probe authorizes exactly one, and the approved path end to end.
- Evidence: format, lint, typecheck and test each exited 0 with 1 unit and 167 integration passes, zero skips, up from 156. Six negative controls, each breaking a guard in a production module to ask whether this suite catches it, all six files restored byte-identical and verified by SHA-256. [Receipt](../../tests/B2-10.md)
- One control initially passed, and it is the finding of this task: the suite as first written did not gate the claim-before-dispatch guard, because its duplicate scenarios were sequential and short-circuited before reaching the concurrency check. B2-02 covers that guard, so it was not unguarded, but the gate did not gate it. A scenario was added and the control then failed.
- Receipt review: every B2-01 to B2-09 receipt is stale. Each task's own module files still match; the drift is in shared files. Append-only and benign for package.json, both export barrels, the migration array, the two workspace package.json files and pnpm-lock.yaml, whose four external dependencies are unchanged and still pinned. Behavioural for packages/runtime/src/attempts/service.ts via the BUG-015 fix, and for five store files whose row decoders were exported in B2-09. Current hashes are listed in the B2-10 receipt for re-pinning. The earlier receipts were deliberately not rewritten: correcting another task's evidence is the reviewer's call, and rewriting nine receipts would destroy the record of what each actually verified.
- Not claimed: the live native task, any real provider behaviour, faults inside SQLite, the filesystem or Node, an injected crash mid-transaction, genuine concurrency, and any startup or command flow binding these services together, which is B4-01. Next: B2 is complete as far as it can go without the live run and the separate reviewer. The queue continues at B3-01, but B3 depends on B2 being gated, so the honest next step is the independent review of B2-02 through B2-09 plus the authorized live native task.

## 2026-12-28 — B2 handoff written

- Owner: Claude, Flock unborn main. No task status changed. Wrote [B2-HANDOFF.md](B2-HANDOFF.md) for the next session, gathering the B2 state, the two authorizations still needed, the ordered next steps, the eight known weak points the receipts name, and the repository conventions. No code or test changed; format check reconfirmed clean.

## 2026-12-28 — B2 independent review

- Owner: independent Codex reviewer, Flock local `main` with no commits; every project file was already untracked. Scope was read-only production review of B2-02 through B2-09, re-pin stale B2-01 through B2-09 receipts, replay the current BUG-008 through BUG-015 regressions, and probe concurrency, approval integrity, routing identity and task-flow composition. No production source was changed.
- Current-tree checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` all exited 0. Suite: 1 unit and 167 integration passes; zero failures, skips or cancellations. No clean install was repeated, and no pre-fix Git revision exists to replay earlier failures.
- Re-pinned stale hashes in B2-01 through B2-09 receipts with append-only current candidate tables; original receipt pins remain intact. Findings: BUG-016 concurrent scheduler reconcile dispatch, BUG-017 duplicate concurrent action retry, BUG-018 cross-task retry re-aim, BUG-019 revoked approval skips probe of already-landed action, BUG-020 cancel/start race can leave a live dispatched run after cancel reports success.
- B2-02, B2-03, B2-05 and B2-09 are blocked; B2-04 and B2-07 remain implemented-unverified; B2-06 is verified for its isolated criteria; B2-08 is blocked pending actual provider billing-account/effort verification. B2-10 stays blocked: its controlled live native task was not run. Details and reproduction steps: [B2 independent review](B2-INDEPENDENT-REVIEW.md).

## 2026-12-28 — B2 review defect repairs and B2-10 continuation

- Owner: Codex implementation session, Flock `main` with no commits and pre-existing untracked workspace. Fixed BUG-016 through BUG-020 in scheduler, policy journal/store and attempt cancellation. Added durable dispatch/retry CAS claims, full retry-scope binding, probe-before-permission ordering, and persisted cancel requests during in-flight starts. Appended store migrations v16 and v17.
- Added isolated regression tests and two true barrier-controlled concurrency cases to `tests/faults.test.ts`. Focused check `node --test tests/faults.test.ts tests/attempts.test.ts tests/scheduler.test.ts tests/policy.test.ts`: exit 0, 56 passed, zero skipped or cancelled. `pnpm typecheck`: exit 0. Initial `pnpm format:check` identified six changed files; those were formatted. Lint identified one unused import, removed.
- User authorized Codex on a disposable fixture for B2-10. `codex login status` confirmed authenticated status. One read-only task against a temporary synthetic fixture failed before thread creation because local app-server startup returned `Operation not permitted (os error 1)`. No provider turn occurred; no retry/bypass attempted. Fixture was not changed. B2-10's live criterion remains unmet.
- B2-02, B2-03, B2-05 and B2-09 moved from BLOCKED to IMPLEMENTED_UNVERIFIED. BUG-016 through BUG-020 have implementation regressions passing but await independent review. B2-10 remains BLOCKED; B2 is not gated. Full final checks, current hashes and remaining gate limits are appended to [B2-10 receipt](../../tests/B2-10.md). No commit, push or publication.

## 2026-12-28 — B3-01 run-profile implementation intake

- Owner: Codex backend session, Flock `main` unborn with pre-existing untracked workspace. User explicitly asked to start B3 while B2 verification continues; B3-01's B2-10 dependency remains unmet and this deviation is recorded, not treated as B2 acceptance.
- Scope: versioned approved local run profile, exact candidate capture, scoped process launch/ownership, process health/checkpoint. No frontend, provider call, public listener, production tree or new package. Existing B0-07 is the separate OS sandbox evidence; this boundary does not claim a worktree is a sandbox.
- Implementation underway in `packages/integrations/src/build.ts`: frozen profile approval digest, exact argv and explicit environment, canonical in-root cwd, candidate binding to HEAD/tracked diff/index/untracked bytes and dirty status, no-shell child spawn, process identity and terminal checkpoint. Regressions in `tests/build.test.ts` use temporary Git roots and a real short-lived child. Five tests pass in the focused run. Full declared checks and exact candidate receipt are pending. Task B3-01 is IN_PROGRESS; no B3-02 or later task has started.

## 2026-12-28 — B3-01 candidate checks complete

- B3-01 is IN_PROGRESS → IMPLEMENTED_UNVERIFIED. The user explicitly authorized starting B3 while B2 remains under verification; B2-10 is still blocked and no B2 gate is claimed.
- Final declared checks on the current B3-01 candidate: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm test` all exited 0. Test suite: 1 unit and 180 integration tests passed, no failures, skips or cancellations. `cmp -s AGENTS.md CLAUDE.md` exited 0. Focused `node --test tests/build.test.ts` passed 5 tests.
- Implementation and limitations are recorded in [B3-01 receipt](../../tests/B3-01.md). The profile manager only owns processes started by its current instance; app readiness and re-attachment after manager restart remain unsupported. Ignored files/installed dependency bytes are not individually hashed. Independent review is required before VERIFIED/DONE. No B3-02 work, commit or publication.

## 2026-12-28 — B3 implementation checkpoint

- User requested completion of all B3 after the earlier instruction to begin in parallel with B2 verification. B3-01 corrected BUG-021 and BUG-022; B3-02 through B3-09 implementation candidates recorded in TASKS.md and receipts. B3-10 fixture exercised; gate remains BLOCKED. B2-10 unchanged.
- Scope: frozen trusted-fixture checks, candidate integrity, SQLite v18 ledger, score, owner handoff, goal-linked issue lifecycle, serial fast-forward integration and current digest-bound separate release review. No native provider, upstream runtime imports, deployment, frontend, production target or Git publication.
- Focused 11 tests passed; full 1 unit and 186 integration passed, lint and typecheck pass; AGENTS and CLAUDE match. Actual fixture evidence and limitations in [B3-10](../../tests/B3-10.md). No independent review, upstream fixture execution or OS-enforced arbitrary-code protection claimed. B4 not started.

## 2026-12-28 — B4 authorized parallel implementation

- User explicitly approved beginning B4 while B2/B3 verification is outstanding. B4-01 local CLI verification workflow wired; B4-02 draft artifacts and B4-04 local bug regression candidate implemented, B4-03 native writer and independent QA blocked, B4-05/06 partial, B4-07 pending user acceptance. B2/B3 gate statuses unchanged. No B5 work.
- Candidate sources: apps/cli/src/verification.ts, verification-events.ts, commands.ts, inputs.ts; tests/backend-slice.test.ts; package.json integration suite. No dependency/migration. Actual real fixture tests and CLI request contract documented; no production target, native task, deployment, remote, UI or Git publication.
- Pilot includes immutable receipt/history, protected candidate check, repair handoff, issue closure, separate local release decision, docs draft and blocked draft, stale goal, cursor, simulated unresolved action and real SQLite backup/restore plus copied private artifact objects. Native provider dispatch explicitly unavailable; no independent reviewer. Candidate results/pins in B4 receipts.

- Final executed B4 checks: focused CLI pilot passed; full `pnpm test` 1 unit and 187 integration passed, zero failures/skips/cancellations; `pnpm lint` 0 warnings/errors; `pnpm typecheck` exit 0; AGENTS/CLAUDE byte comparison exit 0. B4-01 through B4-07 receipts preserve statuses and source pins. B3-10 retains earlier hashes and re-pins only updated package.json test runner.

## 2026-12-28 — B4 native follow-up

- User approved continuing native execution work. Installed t3 v0.1.18; native Codex and Claude CLI login checks reported authenticated, local loopback bind succeeded. Real T3 start/list/show/cancel probe found mock contract drift BUG-023. Corrected adapter and two regressions; actual owned-server smoke passed start/replay/scoped locate, SQLite reopen waiting checkpoint and confirmed cancel. Read-only native capability probe via CLI boundary returned Codex unknown auth/subscription and unavailable; Claude authenticated but subscription unsupported by current adapter and supervision unknown. No routing eligibility asserted.
- One Codex task and one separately planned Claude read-only task on distinct disposable synthetic projects: Codex created T3 thread but failed (provider session could not be opened, child exited 1); Claude waited until 100s bound, owned server stopped, persisted run cancelled. Neither produced exact unique marker; both input fixtures unchanged. No real feature writer or independent review; no further live requests. T3 servers stopped. Details in B2-10 and B4-03.
- Statuses unchanged (B2-02 implemented unverified, B2-08/10/B3-10 blocked, B4-01/05/06 in progress, B4-03/07 blocked). Native read-only diagnostic uses new workspace dependency link, no external dependency/migration. Current full suite 1 unit + 187 integration passed; lint/typecheck and instruction parity passed. Re-pins retain previous historical receipts.

## 2026-12-28 — temporary developer test bench

- User requested a visual way to inspect and test the backend without starting the final frontend. Owner: Codex local backend session; main unborn, all existing untracked files preserved. New developer-only scope in `apps/dev-dashboard/`, with package launch script and TypeScript check inclusion; no production runtime or store changes, new dependencies, commit or publication.
- Bound HTTP to 127.0.0.1:4177; fixed allowed actions, exact origin/session token checks, isolated temporary Git/SQLite/verifier fixture, read-only record inspection and command output. Manually predefined repair; no native provider execution. A busy or invalid action is refused. Suite commands run with restricted environment.
- HTTP smoke: cross-origin POST and out-of-order tamper refused. All six steps completed; receipts BASELINE_FAIL, TAMPERED and PASS retained, stale candidate refused, exact fixture release approved with 10000 bps; actual agent runs 0. Browser rendered connected dashboard. Post-final-change fresh server ran all three suite buttons successfully. New `tests/dev-dashboard.test.ts` independently exercises fixture controls, both evidence faults and reset (implementation-author regression, not independent gate review).
- Final declared checks: `pnpm format:check`, `pnpm lint` (0 warnings/errors), `pnpm typecheck`, `pnpm test` (1 unit + 188 integration, no failures/skips/cancellations), `cmp AGENTS.md CLAUDE.md` exit 0. No new reproduced production bug. B2/B3/B4 status unchanged. Current server left running with a fresh fixture for interactive testing; no final UI work.

## 2026-12-29 — UI-0 start

User authorized the prior proposed frontend stack and phased implementation. Owner: Codex frontend, unborn main; existing files untracked and preserved. ADR-011 permits UI-0 through UI-2 only on fixtures. UI-0-01/02 in progress; no backend/provider/store edits, no global config, no agents spawned. UI-0-03 blocked by npm registry ENOTFOUND and cache inventory (no React/Electron/Base UI/Vite/Tailwind packages). UI-0-04 waits on shell. B-gates unchanged. Scope: isolated apps/desktop and frontend planning records; no shared package/lockfile edits.

- UI-0-01/02 implementation checkpoint: Graphite tokens and 63 source icons validated; real private fixture reads across CLI processes, event cursor, typed missing project, rejected writes and bad request, busy guard and state alias denial covered. Three focused tests passed; existing format/lint/typecheck and backend suite (1 unit + 188 integration) passed. No independent QA. UI-0-01/02 IMPLEMENTED_UNVERIFIED, UI-0 BLOCKED awaiting dependency access and shell; see UI-0 receipt.
- User explicitly requested branch `frontend` and all frontend changes there. `git switch -c frontend` exited 255 (HEAD.lock Operation not permitted); verified symbolic HEAD remains main, no commits, no frontend branch. No staging, commit, deletion or remote. A baseline commit and writable Git/worktree are required for actual separation. Existing untracked files preserved.

- 2026-12-29 B5-05 memory foundation (M1). Owner current Claude backend engineer; branch unborn `main`, existing files untracked and preserved; no commit, push or publication. Previous status TODO → new status IMPLEMENTED_UNVERIFIED. Started on explicit user authorization while B2-B4 verification continues; **dependency B4-07 is BLOCKED and remains unmet, and no B2/B3/B4 gate was advanced or accepted.** Scope written: `packages/domain/src/memory.ts`, `packages/store/src/memory.ts`, `apps/cli/src/memory.ts`, migration 19 in `packages/store/src/migrations/index.ts`, one export line each in the domain and store indexes, a `memory.*` branch in `apps/cli/src/commands.ts`, `MemoryError` in `apps/cli/src/main.ts`, `memory-objects` in `apps/cli/src/state.ts`, `tests/memory.test.ts`, `package.json` test registration, `imports/OSS-08/RECORD.md`, `imports/OSS-09/RECORD.md`. Verification actually run on 2026-12-29: `pnpm lint` 0 warnings 0 errors, `pnpm typecheck` clean, `pnpm test` 205/205 pass (17 of them new memory tests), headless CLI exercised end to end (propose → wrong-digest refusal → approve → effective → render → promote refusal). `pnpm format:check` reports one pre-existing warning in `tests/UI-0.md`, which belongs to Codex's concurrent UI-0 work and was deliberately not modified. BUG-024 reproduced and fixed during the task. OSS-08 Funes and OSS-09 OpenSpec recorded as desk evaluations with pinned commits; Make0 Brain rejected; zero dependencies added. Not DONE: independent review and the B4-07 dependency are outstanding. Next dependency: B5-06 local retrieval, which must not start before this candidate is reviewed.

- 2026-12-29 B5-05 independent review. Owner: review run on user instruction; two read-only reviewers, no repository file modified by either. Status unchanged at IMPLEMENTED_UNVERIFIED — **review outcome CHANGES REQUESTED, candidate not accepted.** Verified and held: all five command results re-run and reproduced exactly (`pnpm lint` 0/0, `pnpm typecheck` clean, `pnpm test` 205/205, memory tests 17/17, `format:check` one pre-existing `tests/UI-0.md` warning), the full CLI walkthrough, scope isolation under adversarial probing, approval/digest binding, content inertness, clean file ownership against Codex's UI-0 window, zero dependencies added, and all three pinned OSS commits with verbatim upstream quotes. Reproduced ten defects recorded as BUG-025..BUG-034, four blocking: BUG-025, BUG-026, BUG-031, BUG-032. Acceptance case 10 recorded UNMET (memory emits no domain events); cases 8 and 9 corrected to partially met. Corrections applied this change: `tests/B5-05.md` acceptance table and limitations, `Docs/engineering/API-CONTRACT.md` (`memory.decide` takes `revision`, not `expectedRevision`), and this scope list. Files written: `BUGS.md`, `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`, `Docs/engineering/API-CONTRACT.md`, `tests/B5-05.md`, `TASKS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md`. **Correction to the 2026-12-29 B5-05 implementation entry above:** its scope list named code, tests and imports but omitted the documentation files that task also changed — `Docs/engineering/MEMORY.md`, `DATA-MODEL.md`, `API-CONTRACT.md`, `ADRS.md`, `SESSION-LOG.md`, `CHANGELOG.md`, `BUGS.md`, `TASKS.md` and `tests/B5-05.md`. No production code was edited during the review. Next dependency: fix the four blocking defects with their named regression tests, then a human reviewer gate; B5-06 must not start.

- 2026-12-29 B5-05 blocking-defect fixes. Owner current Claude backend engineer on explicit user instruction; branch unborn `main`; no commit, push or publication. Status remains IMPLEMENTED_UNVERIFIED — **still not accepted.** Fixed BUG-025 (single state-writing path that always appends a transition; collateral revocation attributed to the deleting actor), BUG-026 (`remove()` reports orphaned digests, `forget()` discards only after commit), BUG-031 (authority ranked in SQL, whole-scope keyset cursor, `conflicts()` pages everything in effect) and BUG-032 (`backupMemoryBodies`/`restoreMemoryBodies`, new `memory.verify`). Each regression test was **proven to fail against the pre-fix code** by reverting that fix in isolation, running only that test, and restoring. Files written: `packages/store/src/memory.ts`, `packages/domain/src/memory.ts`, `packages/store/src/index.ts`, `apps/cli/src/memory.ts`, `tests/memory.test.ts`, `BUGS.md`, `tests/B5-05.md`, `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`, `Docs/engineering/MEMORY.md`, `Docs/engineering/API-CONTRACT.md`, `TASKS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md`. One pre-existing assertion in `tests/memory.test.ts` was relaxed to be order-insensitive within a conflict group, since the id tiebreak direction changed and group membership is the actual guarantee. Recheck 2026-12-29: lint 0/0, typecheck clean, `pnpm test` 209/209, memory tests 21/21, `format:check` one pre-existing `tests/UI-0.md` warning (Codex-owned, untouched). One earlier full-suite run failed `tests/build.test.ts:140`; characterised over five further runs as the pre-existing load-sensitive flake BUG-035, unrelated to memory, and recorded rather than retried away. Outstanding: BUG-027, BUG-028, BUG-029, BUG-030, BUG-033, BUG-034; acceptance case 10 unmet; B4-07 unmet; human reviewer gate. Next dependency: user decision on the six open defects and on whether memory should emit domain events; B5-06 must not start.

- 2026-12-29 B5-05 remaining-defect fixes. Owner current Claude backend engineer on explicit user instruction; branch unborn `main`; no commit, push or publication. Status remains IMPLEMENTED_UNVERIFIED — **still not accepted.** Fixed the six non-blocking review defects: BUG-027 (canonical second-precision timestamps, making the effective query's TEXT comparison sound), BUG-028 (window validated against the resolved `effectiveFrom`, zero-length windows refused), BUG-029 (revision digest recomputed from row and provenance on every read; tampered rows refused and approvals cannot bind to them), BUG-030 (migration 20 adds `memory_state_no_delete`; schema version 20), BUG-033 (reentrant store transaction, snapshot-consistent `record()`, `get()` and `history()`), BUG-034 (body digest validated before unlink and on read). Each regression test was proven to fail against its pre-fix code by reverting that fix alone. Writing the BUG-033 test exposed that the first fix covered only `effective()` while `get()` still assembled from four unwrapped store calls; that gap was closed. The BUG-034 premise was corrected: the column CHECK already blocked the traversal through SQL, so the fix is defence in depth and the test asserts the guard directly rather than staging an unreachable attack. Files written: `packages/store/src/memory.ts`, `packages/domain/src/memory.ts`, `packages/store/src/migrations/index.ts`, `tests/memory.test.ts`, `BUGS.md`, `tests/B5-05.md`, `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`, `Docs/engineering/MEMORY.md`, `TASKS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md`. Recheck 2026-12-29: lint 0/0, typecheck clean, `pnpm test` 215/215, memory tests 27/27, `format:check` one pre-existing `tests/UI-0.md` warning (Codex-owned, untouched), AGENTS.md/CLAUDE.md byte-identical. CLI re-exercised: millisecond timestamp and past expiry refused with typed errors, `memory.verify` reports a deleted body. External probes for BUG-025, BUG-027, BUG-029 and BUG-031 no longer reproduce. Outstanding: acceptance case 10 unmet (no domain events — design decision pending), B4-07 unmet, human reviewer gate, BUG-035 flake owned by B3. Next dependency: user decision on domain events for memory; B5-06 must not start.

- 2026-12-29 B5-05 memory domain events. Owner current Claude backend engineer on explicit user instruction ("emit domain events and keep track of this, it will impact the design"); branch unborn `main`; no commit, push or publication. Status remains IMPLEMENTED_UNVERIFIED — **still not accepted.** Design decision recorded as **ADR-012**: memory transitions emit events on their own append-only ledger rather than on `domain_events`, because that table is Sesh-shaped (`sesh_id`, `sesh_version` and a `draft|canceled` status are NOT NULL, with an FK to `seshes`) and SQLite cannot drop NOT NULL by `ALTER TABLE`, so widening it would rebuild the table B1-06's frozen evidence was taken against; `verification_events` already set the precedent for a second ledger, and the envelope shape was kept identical so a later unification is mechanical. Migration 21 adds `memory_events` and `memory_event_outbox`; schema version 21. Emission sits inside `writeState`, the single state-changing path, so the event shares the transition's transaction. `forget` emits `memory.forgotten` with a null transition sequence, since a deletion removes the transitions it would otherwise name, and the event carries no memory content. Acknowledgement is authorized per event scope through a new `eventsBySequence` repository read rather than granted to any caller holding a sequence number. Three CLI commands added: `memory.events`, `memory.events.pending`, `memory.events.acknowledge`. **Acceptance case 10 moves from UNMET to met**, with a test that proves a refused transition — stale digest, unauthorized actor, foreign scope — and a rolled-back state write each leave neither a transition nor an event. Files written: `packages/store/src/migrations/index.ts` (appended, nothing renumbered), `packages/store/src/memory.ts`, `packages/domain/src/memory.ts`, `apps/cli/src/memory.ts`, `tests/memory.test.ts`, `Docs/engineering/ADRS.md`, `Docs/engineering/MEMORY.md`, `Docs/engineering/DATA-MODEL.md`, `Docs/engineering/API-CONTRACT.md`, `tests/B5-05.md`, `TASKS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md`. Recheck 2026-12-29: `pnpm lint` 0 warnings 0 errors on 107 files, `pnpm typecheck` clean, `pnpm test` 221/221, `node --test tests/memory.test.ts` 33/33, `pnpm format:check` one pre-existing `tests/UI-0.md` warning (Codex-owned, untouched). All six event tests were **proven to fail against the pre-event code**: disabling emission in `writeState` alone turned exactly those six red (27 pass / 6 fail). CLI exercised against a real store: `memory.events` returns the proposal event, `memory.events.pending` then `memory.events.acknowledge` delivers once (`acknowledged: 1`, then empty), a negative cursor is refused `invalid_input`, and after `memory.forget` the ledger retains both events while the record is gone. **Design debt recorded, not hidden:** three event ledgers and three sequence spaces now exist with no total order across them; merging by `created_at` is not a total order either. Outstanding: B4-07 unmet, human reviewer gate open (this change has had no independent review and is not covered by the 2026-12-29 review, which predates it), BUG-035 flake owned by B3. Next dependency: independent review of the event ledger, then the human reviewer gate; B5-06 must not start.

- 2026-12-29 B5-05 event-ledger independent review and fixes. Owner current Claude backend engineer; review run on user instruction by two read-only reviewers, neither given the implementing session's reasoning; branch unborn `main`; no commit, push or publication. Status remains IMPLEMENTED_UNVERIFIED — **still not accepted.** **Review outcome CHANGES REQUESTED, one blocking.** Every finding was reproduced independently before being accepted. Fixed BUG-036 (blocking: `pendingEvents` filtered by scope after `LIMIT`, permanently starving a scope-restricted consumer behind more than one page of unreadable events — reproduced at 121 events with its own event at sequence 121 and an empty page; the scope predicate moved into SQL and the query now drives from the outbox so `memory_event_outbox_pending` is used), BUG-037 (`INSERT OR REPLACE` on `(memory_id, transition_sequence)` destroyed a row with no trigger firing when foreign keys are off; immutability had rested on an incidental outbox foreign key rather than the stated guard), BUG-038 (acknowledgement distinguished unreadable from nonexistent, an existence oracle across scope boundaries) and BUG-039 (ADR-012 claimed a uniqueness guarantee the schema did not enforce for `memory.forgotten` rows, since SQLite treats NULLs as distinct in a UNIQUE index). Migration 22 appended; migration 21 **not** edited, its evidence being recorded. Each regression test was proven to fail with its own fix reverted in isolation: BUG-037 1 failure, BUG-036 3 failures, BUG-038 1 failure. Also corrected, all my own errors the reviewers caught: the receipt said "fourteen headless commands" when there are eighteen; the receipt and `MEMORY.md` cited migration 19 and `schemaVersion 19` for a store now reporting 22, which is stale evidence rather than a typo; test 10e asserted on an actor unauthorized in every scope and would have passed with per-event scope filtering deleted; `eventOf` hardcoded `schemaVersion: 1` instead of reading and validating the column as the Sesh mapper does; `Object.hasOwn(forgotten, "content")` was vacuous and now checks every stored column for the proposal's text; three bare `assert.throws` now match `MemoryError` plus code; and `writeState` asserts it is inside a transaction instead of relying on convention. ADR-012 corrected on two further inaccuracies: the ledger begins at migration 21 and so is not a complete history on an upgraded store, and each scope's outbox carries one delivery cursor and so supports one consumer. Files written: `packages/store/src/migrations/index.ts` (appended), `packages/store/src/memory.ts`, `packages/domain/src/memory.ts`, `apps/cli/src/memory.ts`, `tests/memory.test.ts`, `BUGS.md`, `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`, `Docs/engineering/ADRS.md`, `Docs/engineering/API-CONTRACT.md`, `Docs/engineering/MEMORY.md`, `tests/B5-05.md`, `TASKS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md`. Recheck 2026-12-29: `pnpm lint` 0 warnings 0 errors on 107 files, `pnpm typecheck` clean, `pnpm test` 225/225, memory tests 37/37, `pnpm format:check` one pre-existing `tests/UI-0.md` warning (Codex-owned, untouched — the declared format gate is therefore **red at handoff** and is not reported as green), AGENTS.md/CLAUDE.md byte-identical. CLI re-exercised: `init` → schemaVersion 22, scoped `memory.events.pending` returns the event, an unknown sequence is refused `not_found` with the same message as an unreadable one, a real sequence acknowledges once and pending is then empty. **Reviewer-stated limits not resolved:** no git history exists so scope attribution rests on file mtimes; both reviewers are the same model family as the implementer and **neither is the human reviewer gate**; concurrency tested single-process only; mid-transaction process kill and consumer-crash recovery unexercised. Outstanding: B4-07 unmet, human reviewer gate open, BUG-035 flake owned by B3. Next dependency: human reviewer gate on B5-05; B5-06 must not start.

## 2026-12-29 — UI-0-03 dependency acquisition checkpoint

- Owner Codex, `frontend` at user-created `a26fb48`, verified clean before work. UI-0-03 remains BLOCKED pending script-disabled terminal acquisition and review. User supplied direct registry versions, engines, licenses and integrity; sandbox DNS remains ENOTFOUND. Scoped changes: `apps/desktop/package.json`, `apps/desktop/DEPENDENCIES.md`, inventory script, desktop README and frontend status/evidence notes. No backend edits, root workspace/lock change, package execution, Git commit or push. Next: isolated lock and inventory review, then actual shell and QA.
- Declared checks: focused foundation 3/3; lint 0/0, typecheck exit 0, unit 1/1, integration 224/225 (existing BUG-035 reproduced; no retries, no backend edits). Initial format check identified only owned UI-0 receipt; formatted it. See `tests/UI-0.md` for final format result. No independent acceptance.

## 2026-12-29 — UI-0-03 shell candidate

- Owner Codex, frontend worktree at a26fb48 plus pending isolated changes; user installed 273 package files with scripts disabled, lock digest and direct pins inspected. Root manifest/workspace/lock unchanged. Added host/preload, fixed fixture-summary channel, Node fixture helper/launcher, Vite + React/Tailwind/shadcn utilities, initial Base UI catalyst catalogue, focused regression and documentation. UI-0-03 remains BLOCKED (Electron binary missing; native app untested, actual shadcn component registry and full state coverage incomplete). BUG-040 reproduced and fixed in host helper temp-root propagation. No native provider calls, production state, backend code edits or publication.
- Final checks: desktop strict typecheck/build exit 0; focused foundation plus host regression 4/4; root lint and typecheck clean, unit 1/1, integration 224/225 (BUG-035 known). Root format remains red solely on generated desktop lock, preserved rather than reformatted; AGENTS/CLAUDE equal. `pnpm run start` correctly refused missing pinned Electron binary. Candidate digests and exact limitations in `tests/UI-0.md`. User-terminal audit/explicit binary install and native verification next.\nEOF

# replace accidental literal backslash-n at end of journal if present

python3 - <<'PY'
from pathlib import Path
p=Path('Docs/engineering/SESSION-LOG.md');s=p.read_text().replace('Base UI catalyst catalogue','Base UI component catalogue');s=s.replace('native verification next.\\n','native verification next.\n');p.write_text(s)
PY
../../node_modules/.bin/prettier --write tests/UI-0.md
cmp AGENTS.md CLAUDE.md; git diff --exit-code -- package.json pnpm-workspace.yaml pnpm-lock.yaml; git status --short

## 2026-12-29 — UI-0-03 catalogue refinement

- Codex, `frontend`, baseline `a26fb48` plus prior uncommitted owned frontend candidate; no main writes. User requested continuation. Electron binary/audit report still absent; DNS failed for npm/GitHub/shadcn. Added shared form, overlay, navigation and surface wrappers and interactive catalogue examples within UI-0-03, no dependency changes. `pnpm run typecheck`, `pnpm run build`, `pnpm run test:components` pass; SSR assertions 4/4 and focused fixture/host 4/4. Vite warns main chunk 503.35 kB; local preview attempt `vite preview --host 127.0.0.1 --port 4178 --strictPort` denied EPERM; no native/visual evidence. UI-0-03 remains BLOCKED, registry generation/remaining states, fonts and native QA pending; UI-0-04 not started. No new production bug reproduced.

- BUG-041 reproduced: ancestor `main` package links resolved backend dependencies from the wrong checkout; root typecheck failed as Claude changed memory contract. Added non-destructive generated local workspace alias preparation/entry checks and launcher preflight, with three disposable tests (3/3) and actual 12 importer resolutions inside frontend. Corrected root typecheck passes, focused fixture/host/link tests 7/7, static component 4/4. Prior mixed-worktree root and CLI fixture evidence cannot establish isolated candidate validity; superseded rather than erased. No backend source or main edits.
- Corrected fresh root integration (after local alias preparation) 225/225 passed; BUG-035 not claimed fixed. Desktop `pnpm test` combines link preflight, fixture/host/link tests and static component contracts. Final evidence in `tests/UI-0.md`.

## 2026-12-29 — UI-0-03 native launch checkpoint

- Codex, frontend branch/worktree verified at baseline a26fb48 with owned pending changes. Electron 45.8.2 installed; embedded Node 24.24.0 works; audit report zero advisories for 310 reported dependencies. User requested build/start: build passed, native start failed. Standalone Electron --version also SIGABRT. Added bounded opt-in native smoke command, fixed read-only renderer observations and screenshot/report persistence in ignored desktop cache; no live state. Fresh desktop typecheck/build pass, smoke exit 1 (SIGABRT, no report). Native verification must run from user's Mac terminal. No independent QA, registry/fonts/remaining variants incomplete; UI-0-03 BLOCKED, no phase advance. No backend modifications or push.
- Post-change desktop tests 11/11. Nested root script tool lookup failed; direct parent-installed oxlint pass (124 files), prettier check red on generated desktop lock only, digest preserved. Root scripts not claimed green; AGENTS/CLAUDE equal and shared root lock unchanged.

## 2026-12-29 — UI-0-03 native startup investigation

- Codex, frontend, a26fb48 plus owned candidate. User-terminal smoke built then timed out and was killed by launcher, no report. BUG-042 source-level regression reproduced before fix: module-scope readiness await; replaced with callback, kept pre-ready profile setup and security boundary, added opt-in diagnostics. Native root cause remains provisional. Desktop strict typecheck/build pass, focused tests 12/12, direct root typecheck/lint pass; formatting red on generated desktop lock only. Codex smoke still SIGABRT before entry; repeat on user Mac. Native phase gate remains open, no backend edits or push.

## 2026-12-29 — UI-0-03 native smoke success and visual correction

- Codex, frontend worktree, a26fb48 plus owned candidate. User terminal passed all seven native startup/bridge checks after BUG-042; local PNG/report inspected and digest matched. Screenshot revealed utility collision (BUG-043), reproduced in compiled CSS and failing static regression; namespaced classes across reusable controls and added native sizing/outline check. Desktop typecheck/build and 13/13 tests pass; updated native run pending. UI-0-03 remains BLOCKED on complete registry/fonts/variants and independent QA. No backend edits, shared lock edits, commits or pushes.

## 2026-12-29 — UI-0-03 component refinement

- Codex, frontend a26fb48 plus owned candidate; user's second native report and screenshot verified, BUG-043 no longer reproduced on prior build. Added panel tabs and checkbox list, focused keyboard smoke checks on disposable controls and static tests. Strict desktop typecheck/build, 15/15 focused tests, direct root typecheck/lint pass; generated lock formatting remains known red. Current native keyboard behavior still unverified; registry/fonts/remaining variants and independent QA pending. UI-0-04 not started, no backend changes or push.

## 2026-12-29 — UI-0-03 keyboard investigation and acquisition preparation

- Codex frontend a26fb48 plus owned candidate. Read prior native report (9/13, four keyboard failures) and verified screenshot digest. BUG-044 open; test driver explicitly maps Chromium input, records focus and selected state and independently attempts tab close, no security/preload change. Desktop typecheck/build and 16/16 tests, direct root typecheck/lint pass; format remains red solely on generated lock. Codex DNS still blocked; data-only pinned font and registry snapshot script syntax checked, user-terminal acquisition not run here. No backend edits, Git writes, push or phase advance.

## 2026-12-29 — UI-0-03 source adoption

- Codex frontend a26fb48 plus owned candidate. Mac report 13/13 passed, BUG-044 no longer reproduced. All 26 acquisition hashes verified; extracted 20 WOFF2 assets from reviewed exact OFL archives and retained licenses. Seven shadcn base-nova registry adapters with MIT notice and source snapshot hashes, no new dependency or token changes. Build/typecheck and 18/18 focused tests, root direct lint/typecheck pass; built fonts match all source digests. Native typography and current interactions rerun pending; remaining registry/resizing dependency and independent QA not accepted. No backend change, commit or push.

## 2026-12-29 — UI-0-03 registry and resize dependency checkpoint

- Codex frontend a26fb48 plus owned changes. Mac font/native 14/14 evidence verified. Adapted 12 registry patterns/slots in existing wrappers with no visual redesign; added five native keyboard checks. Desktop build/typecheck and 18/18 tests, direct root lint/typecheck pass. Proposed resizable 4.28.2 manifest pin from user metadata, original desktop lock unchanged (temporarily mismatched); synthetic additive guard accepts exact delta and refuses four bad cases. Actual lock resolution/materialization/advisory review and current native 19 checks pending. No backend edits, shared lock edits, provider calls, commit or push. UI-0-04 not started.

## 2026-12-29 — UI-0-03 split panes

- Codex frontend a26fb48 plus owned candidate. Verified user native 19/19, screenshot and exact additive lock; local audit zero advisories. Integrated reviewed 4.28.2 resize primitive and license, reusable window-session split layout and collapse/restore, storage fallback test. Desktop 19/19 local tests/build/typecheck pass; next native 23 checks pending. No production persistence, full sidebar, independent QA, UI-0-04, backend changes, Git write or push.

## 2026-12-29 — UI-0-03 resize smoke target

- Codex frontend a26fb48 plus owned changes. Verified user native 21/23 report + screenshot; resize and storage pass, collapse/restore failed due to missing DOM selector. New scoped hook preserves shared button slot, regression before/after reproduced, unchanged native criteria and stronger diagnostics. Desktop 19/19 tests/build/typecheck pass. Native retry required. No backend edits, dependency changes, Git writes or phase advance.

## 2026-12-29 — UI-0-03 sidebar

- Codex frontend a26fb48 plus owned changes. Verified native 22/23 and screenshot hash; BUG-045 resize all four pass. BUG-046 select intermittent focus handoff hypothesis, preserve failure and require actual option focus. Sidebar desktop structure now adapts final acquired registry definition; uses explicit transient peek, 216/44 px, no mobile sheet or persistent state. Desktop 20/20 tests/build/typecheck pass. Native 27 checks and independent QA pending; no backend changes, Git writes, dependency changes or phase advance.

## 2026-12-29 — UI-0-03 evidence and pointer QA

- Codex frontend a26fb48 plus owned changes. No newer Mac report after 22/23, so sidebar/BUG-046 remain unverified. Added desktop build fingerprint/stability check and app-owned pointer resize checks without weakening prior native criteria. 21/21 local tests, typecheck/build pass; local digest 879e3749f68643bb3e3175cb923c6d1fd516a4d2bf948b250e69164bbdec8a15. Manual checklist and UI-0-04 preflight documented; native 31-check run and independent QA pending. No backend/manifest/lock edits, commits or pushes.

## 2026-12-29 — UI-0-04 event baseline

- Codex frontend a26fb48 plus owned changes. Verified 31/31 prior Mac catalogue evidence and build/screenshot digests; UI-0-03 IMPLEMENTED_UNVERIFIED, no independent QA. Started same-phase UI-0-04 fixture baseline on implementation evidence: separate no-preload Electron page, contiguous synthetic events, stop/replay/resume, virtual range, measurements. 24/24 local tests, strict build/typecheck pass; desktop lock identical. User native combined smoke + benchmark pending, next diff spike pending, no production transport, backend edits, Git writes or phase advance.

## 2026-12-29 — UI-0-04 diff baseline

- Codex frontend a26fb48 plus owned changes. Main separately advanced to e93e4a4; no sync/merge or edits to main. No new event-spike native evidence. Added isolated no-preload diff fixture using existing resize primitive, folded context and D-5 column behavior. 27/27 local tests and strict build/typecheck/lint pass; combined build digest 363a346b511236106659673c5818520d91bcd6b5530d63db8ca1905b46e0be61. Combined native suite and independent QA pending, no comparative library claim, backend change, Git write or phase advance.

## 2026-12-29 — UI-0 combined native evidence

- Codex, frontend at a26fb48; main separately e93e4a4. Verified all three user-terminal native reports (31+14+16 checks) and exact build/screenshot digests against the unchanged candidate. Both synthetic baselines measured; full detail and remaining review checklist in tests/UI-0.md. UI-0-03 IMPLEMENTED_UNVERIFIED; UI-0-04 IN_PROGRESS pending proposed library/ADR decision, independent QA and user approval. Documentation only; no backend edits, dependency changes, commit, push or gate advance.

## 2026-12-29 — UI-0 exit readiness / UI-1 preflight

- Frontend worktree verified at a26fb48, main e93e4a4. User directed finish/start UI-1; recorded design baseline hash, proposed decision dispositions, actual project and Session CLI limitations, fixture restart plan and owner mappings in existing receipt. Await explicit optional library deferral and independent QA delegation/receipt; no implementation or phase status change. No main edits, dependency changes, commit or push.

## 2026-12-29 — Combined UI-0/UI-1 QA scope

- User requested testing together. Codex recorded narrow ADR-011 timing addendum allowing fixture-only UI-1 implementation on UI-0 implementation evidence, explicit six-task breakdown in TASKS.md, roadmap and combined QA matrix in tests/UI-1.md. UI-0 remains unverified; independent QA and user review of both phases mandatory before UI-2. No backend changes, Git writes, dependency change or implementation in this planning checkpoint.

## 2026-12-29 — UI-1 first implementation slice

- Codex frontend a26fb48, main e93e4a4 untouched. Implemented separate UI-1 fixture renderer, fixed validated project IPC and one-shot folder selection, Home/sidebar/register/read-only Sessions and search. Real CLI fixture test and existing suite pass 28/28; initial test journal response assumption corrected. Desktop strict typecheck/build pass; direct root lint/typecheck pass before final search wrapper. Fingerprint dfa14ae46ec464a09a090066dd0042733c3b751e73cddd69f74080cc82e080a8, lock unchanged. Native UI-1/combined QA and restart/100-project/Mac UX remain pending. No backend edits or Git writes.

## 2026-12-29 — UI-1 shell and combined QA harness

- Codex frontend a26fb48, main e93e4a4 untouched. Shared sidebar, fixed native menu/drop/discard channels, actual scale fixture (100 projects, 51 long Sessions with 50+1 paging). Local 28/28 and scale 1/1 pass, strict typecheck/build pass; direct root lint/typecheck pass before last harness refinement. New two-launch smoke with pre/post project and Session identity, one combined native command; not run here. Build aea4336839aca9e4c39554c3bfb0b3f6ae02789e72e3a3210a06802110c64a13 (53 files), lock unchanged. UI-1-01–05 implemented unverified, UI-1-06 in progress; manual and independent gate unchanged. No backend edits or Git writes.

## 2026-12-29 — Combined UI-0/UI-1 native result

- Codex frontend a26fb48, main e93e4a4 unchanged. Read and matched five native reports, 84/84 checks and six screenshots on build aea4336839aca9e4c39554c3bfb0b3f6ae02789e72e3a3210a06802110c64a13. Same project and Session IDs across two app launches. Author visual inspection noted bounded fixture layout versus full handoff; no independent visual approval. UI-1-06 IN_PROGRESS, no phase advance; documentation-only, no dependency/backend/Git changes.

- UI-0/UI-1 acceptance preparation: exact-candidate per-QA-ID reviewer checklist added to tests/UI-1.md; verified no Lucide references in desktop source, lock and compiled renderer. Await independent review authorization/receipt and user decision; no source or status change.

## 2026-12-29 — Independent UI review and repair

- Separate reviewer approved by user verified prior 84/84 exact-build/report/PNG evidence, no unconditional acceptance; findings BUG-047–049. Codex frontend repaired three findings with focused pre/post checks and behavior tests, 33/33 tests, lint/typecheck/build pass; new fingerprint 98e080b109918b76702d2c7e2de7465852e3a8e6a0aba7be226e8e504f88fb67/53; native 85-check combined rerun/independent manual review pending. UI-2 preflight found Conductor CLI missing on both branches; backend owner must expose fixture-safe no-dispatch proposal/confirmation. No backend edits, lock changes, commit or push.

- Independent targeted re-review returned 5/5 focused tests, three fixes accepted at source level; no additional regression identified. Native/manual acceptance still pending.

## 2026-12-29 — Repaired UI candidate and UI-2 integration preflight

- Frontend at a26fb48 plus existing UI changes; main e93e4a4 plus backend owner's ongoing working changes. Independent and author checks match exact build `98e080b109918b76702d2c7e2de7465852e3a8e6a0aba7be226e8e504f88fb67`/53 with 85/85 native checks and six PNG hashes. Independent 5/5 focused repair tests passed. No open app observed for actual macOS manual checks; full phase QA still outstanding.
- UI-2 marked BLOCKED, with contract/preflight receipt. Main exposes Sesh, goal, plan, acceptance and artifact command families but no Conductor proposal/confirmation. Proposed incremental backend integration at pinned committed checkpoints, no automatic merge and no reading production state. B4-06/B6-05/B6-06 ownership unchanged; no source or lock changes, Git writes, new dependencies or push.

## 2026-12-29 — UI-2 presentation start

- User approved revised sequence: UI-only now, backend integration and combined manual QA after exposed contract. Frontend branch a26fb48, main e93e4a4 unchanged. No app-owned backend changes or Git writes. Added six reusable presentation components, actual existing Session navigation and per-project/per-Session transient drafts. Missing backend actions disabled and data not fabricated; six new component tests, 39/39 total local tests; strict typecheck/build pass. Final complete local 39/39 and direct root lint/typecheck passed after focus refinement. Final fingerprint `2ef20a00c91f5a9596d93a08fb5244606f33c282bd197ea0c18d8b166323db53`/53, lock unchanged. Native suite extended to 97 assertions, awaiting user Mac run on combined candidate. UI-2-01–06 bounded implementation unverified; UI-2-07 blocked. All manual/independent QA and real command integration required.
