# Verification, tests and completion

Initial plan: B0 selects test tooling; B1-01 declares exact install/lint/format/typecheck/unit/integration/fault commands in README and CI/local scripts. Run them before claiming task complete; separate live native integration behind explicit user approval. Fake adapter and fixture tests default. Never install hooks silently. A deterministic check may be sufficient for trivial change, but mandatory gate not optional.

## Contract schema
Approved criterion ID, scope/task/revision, expected observable behavior, required/optional flag, weight if score used, independent test ID/digest, setup/fixture/environment and protected paths/config, check runner explicit argv/timeout and permission, expected outcome, baseline expectation, evidence required, retry cap and reviewer. Freeze contract before implementation; only authorized revision changes criteria. Candidate identity includes repo, integrated tree SHA/digest, env/fixture, test version, process identity and build ID. Baseline failures distinct; if required baseline failure unresolved, block or versioned human waiver according to policy, never convert status to PASS.

## Layered testing
| Layer | Tests |
| --- | --- |
| Unit | state transitions, graph/cycle, expected revision, scope, policy, weighting, idempotency, artifact path guard, routing validation, context filtering |
| Store | schema migration empty/previous, FK/unique, transaction/outbox, replay, backup/restore, interrupted artifact write |
| Contract | fake provider/runtime and selected adapter event shape, capability unsupported/unknown/declined, approval signals, external ID correlation, CLI versioned errors |
| Integration | real fixture repo and selected provider with permission; worktree, build ID, independent check and evidence, merged tree regression |
| Fault | kill process before/after intent/checkpoint, uncertain side effect, replay event, duplicate/early signal, cancel, lease expiry with survivor, quota/auth error, dirty candidate, re-open old revision, disk error |
| Security | wrong project/path, symlink/traversal, prompt injection, protected test tamper/skip/timeout, external operation denial, secret redaction, local-only exposure, cross-project memory |
| Product pilot | one small real feature and intentional bug in disposable fixture; old fail/repaired pass; scope, docs, approval and restart; matched baseline and costs |
| Later preview | exact running build, separate browser contexts, viewport, accessible flow, screenshot/trace, native fixture and data validation, not screenshots alone |

## Receipt and score
Actual verifier outputs receipt with test command/scenario, tested contract/check/candidate digest, start/end timestamps, expected/actual, exit code, statuses PASS/FAIL/NOT_RUN/SKIPPED/SETUP_ERROR/BASELINE_FAIL/UNKNOWN/STALE, verifier identity, redacted logs/artifact digest and lineage. A new candidate invalidates affected current results but previous receipts remain history. Protected checks must fail when tampered, partially run, or not executed. Store approved weights and compute verified evidence share; no score without weights. No high score overrides mandatory blockers, human release approval or scope violations. Release ready != actually deployed.

## Completion sequence
Baseline reproduce → implementation → independent checks → failure owner fix (two attempts default) → re-evidence final integrated tree → separate user release approval → docs/history. For real defects, regression fixture should fail before fix and pass after; record when old version cannot be recreated. Agent's claim, tests authored by writer alone, green console, screenshots or passed lint alone are insufficient. Reviewer has distinct read-only authority; different provider optional but not sufficient.

## B3 implementation checkpoint — 2026-12-28

The local milestone fixture now executes actual Node tests against an independently located, manifest-pinned test file and disposable Git repository. It records the numeric-investor baseline failure, routes two distinct failed candidates to their owner, escalates after the cap, integrates a repair, detects stale candidate and modified protected check bytes, rechecks the repaired candidate, closes the issue, then requires separately authorized release review. A later receipt changes the evidence digest and invalidates the prior release decision. SQLite receipt history is backed up and restored.

The trust boundary is explicit: this runner accepts trusted fixtures only. Filesystem checks before and after execution and writer path checks are not OS isolation, and cannot stop an arbitrary malicious candidate from forging process output or modifying and restoring files. No unsupported general protection claim, real provider dispatch, deployment or upstream fixture replay. B3 gate is BLOCKED until independent review and remaining dependencies/evidence; see [B3-10](../../tests/B3-10.md).

## B4 CLI pilot — 2026-12-28

A new integration suite invokes the CLI repeatedly in fresh Node processes using a private state directory, real disposable Git checkout and disjoint verifier fixture. It reproduces the numeric-prefix investor bug and missing case-insensitive deduplication feature; a manually authored fixture commit repairs both and passes all three named tests. It exercises approved acceptance, explicit trust, path rejection, stale and tampered checks, mandatory gate, duplicate release refusal, owner repair, issue closure, ordered event cursor, blocked docs projection and history after goal revision. A simulated uncertain action is counted without exposing its synthetic marker and blocks check execution/release. A checksum-verified SQLite snapshot plus separately copied artifact object directory restores the documented draft and history; wrong digest rejected. This is not an automated backup of artifact objects during concurrently active workloads, nor a real native writer or provider-account/quotas test.
