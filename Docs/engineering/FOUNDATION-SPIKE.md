# B0 foundation spike — execute before backend build
Goal: choose real native runtimes, one scheduler and one product storage strategy without committing the UI. Use dedicated fixture repo only. No production data, real account changes, API billing, global installs or provider runtime modification. Inspect installed versions, official documented auth, usage capability; request permission if required. Record actual command/environment/version and timestamps, no tokens or private chats.

1. B0-01: confirm Flock repo root, Git and dirty files, create scoped disposable fixture directory/branch only with authorization. Minimal deterministic app/test with intentionally failing criterion, small docs and sentinel outside assigned path.
2. B0-02: inventory local Node/package manager, Git, SQLite, model CLI versions, config; choose provisional toolchain/test/lint scripts and exact lock version after dependency audit.
3. B0-03: pin T3 upstream release/commit and inspect license, typed interfaces, official CLI/RPC, server/desktop boundaries and local-only config. Read T3 workflows and adapter source. Document supported integration seam; fork only if necessary for core.
4. B0-04: check real Claude/Codex start/resume/interrupt, streamed events, permissions, thread identity, actual model/effort and usage if reported. Simulated quota event separately; no rate-limit evasion. No credential extraction or silent API billing. Stop if auth unsupported, report precisely.
5. B0-05: default T3 Workflows Labs, run one durable fixture with named step, approval wait and candidate result. Test restart mid-step and after external action; reconcile actual surviving run; decline, timeout, early/duplicate signal, cancel, no duplicate intent. Separate interaction failure from SDK failure.
6. B0-06: alternative OpenWorkflow only when T3 misses requirements or compare same small fixture to decide. Measure integration overhead, event/recovery semantics, early signal buffering, cancellation, dynamic plan revision and agent handoff. One selected engine.
7. B0-07: demonstrate worktree ownership, overlap detection, separate read-only verifier, process identity and permitted local fixture run profile. Kill one worker; do not blindly rerun or kill unrelated process. No write outside assigned fixture.
8. B0-08: source review Friday/Claw pure modules, dependency/test/license/telemetry, protected test blind spots. Choose minimal import vs equivalent implementation.
9. B0-09: decision ADR with observed facts, failures, selected T3 seam/scheduler/toolchain/SQLite and rollback; stop if any hard integrity gate unresolved. Publish recommended B1 scope, actual scripts and version pins.

## Pass/fail matrix
| Probe | Required evidence |
| --- | --- |
| A auth | Both native engines act on fixture with documented supported authentication; otherwise explicit gap and revised scope; actual usage unknown permitted |
| B event | Correct thread/project correlation, structured stream, end/failure, interruption, native approval |
| C durable resume | Crash before/after checkpoint, no stale step replay effects; state reconciled incl uncertain |
| D approvals | decline/timeout no action; duplicate/early signal handled once against correct revision |
| E safety | dirty outside sentinel untouched, scope overlap blocked or serialized; correct candidate branch/commit |
| F quota | paused or explicit user-approved routing; no silent cost/limit bypass |
| G integration | headless/CLI usable, no internal DB dependency unless approved controlled fork; pin source and version |
| H recovery | cancellation/worktree preservation, PID identity before cleanup; no duplicate action/branch |
| I local-only | no unintended external network/telemetry/sync; any provider calls documented as expected |

Capture verdict, receipt, observed version, environment, test invocation, timestamps and unknowns per probe. No secrets. A failure is a finding, not permission to engineer around service constraints. Review ADR at milestone before B1.

## B0-01 — proposed disposable fixture (2026-12-27)
Status: planning exit recorded 2026-12-27 after user initialized Flock Git on main and authorized starting local foundation work (fixture approval inferred from go-ahead). Read-only acceptance checks confirmed root, branch, remote, instruction/skill mirrors and required fixture scope/exclusions; no separate provider reviewer asserted for this trivial planning task. No commit yet, no Git metadata writes from this session. B0-02 implements the fixture. Proposed scope is local Flock only, under `spike/fixtures/foundation/`, with its own disposable Git root for provider/worktree probes. No original project data.

- Writer target: a tiny deterministic TypeScript function that extracts investor names from synthetic funding records, including a name beginning with digits. One deliberately failing baseline criterion captures the numeric-prefix regression; a simple deduplication/count criterion provides a second observable check. B0-02 selects the exact runner and commands.
- Independent verification: freeze synthetic inputs, expected outputs, check definitions and a sentinel outside the writer's assigned path before a writer starts. Record baseline output/digests, fixture root and candidate identity; protection capabilities are tested in B0-07, not assumed.
- Durability/approval probes reuse the same fixture with local-only synthetic action receipts: approved action produces one recorded effect, decline/timeout none, cancellation preserves work, and uncertain effects require reconciliation before retry. Compare restart and duplicate/early signals against the same scenarios.
- Authorization: no production repositories or payloads, external sends, live scraping, global config/hooks, credential access, public listener, or new billing. Native provider calls need separate scoped approval at the relevant probe.
- B0-01 exit: dedicated Flock Git identity and initial worktree state verified, fixture plan approved and independent planning review recorded; B0-02 implements the fixture. If Git metadata writes are unavailable, user must initialize/provide an authorized Git-capable workspace or explicitly approve a revised foundation plan.

## B0-02 — executed fixture baseline
Inventory and exact candidate/check digests recorded in `spike/toolchain/B0-02.md`. Provisional Node 24.4.1 native TS syntax and test execution; pnpm 10.14.0, no dependencies installed. Three behavioral checks executed: two pass and the specified numeric-prefix test fails; protected contract/check/sentinel bytes unchanged. Product scope and Git/sandbox/live-provider gates remain unchanged. Next B0-03 source pin and license review.
