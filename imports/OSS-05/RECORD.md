# OSS-05 — Claw Orchestrator targeted source audit (B0-08)

Owner: current Codex integration/QA source reviewer; 2026-12-27. [Pinned source](https://github.com/Enderfga/claw-orchestrator/tree/f2333fab00d9bdf992dab6dfac1e5aaa0d04a3b8), exact ref/tree and per-file retrieval. MIT license (LICENSE blob 67016c40f19d9c092c334187c16215ca0faa2613); retain copyright and permission notice for later copies. Reviewed skills/references/verification.md plus the modules and tests below. No upstream code copied, installed or executed.

Manifest @enderfga/claw-orchestrator 8.16.1, Node >=22.0.0, test script vitest run; declared runtime packages include ACP/MCP SDKs, commander, cross-spawn, diff and re2js. None selected for import now.

## Dependency map and boundary

| src/verify module | Direct imports beyond Node built-ins | Use in Pods |
| --- | --- | --- |
| contract.ts | none | normalized typed argv, mandatory result semantics, canonical fingerprints |
| runner.ts | logger, validation, kernel/exec, baseline, contract, protected-tests, metric, tamper | adapt check sequencing/timeouts via own process runner; no kernel |
| baseline.ts | kernel/exec | Git baseline/change and candidate fingerprint ideas |
| protected-tests.ts | kernel/exec, concurrency, contract (type) | snapshot and compare test/config/script bytes; supplement with actual writer isolation |
| tamper.ts | kernel/exec, baseline, contract, protected-tests | known-failing canary, source test-ref detection |
| metric.ts | re2js, kernel/exec, tamper, contract | optional metric-baseline comparison; no dependency selected |
| evidence.ts | logger (type), kernel/exec, baseline, contract | evidence contract and immutable receipt design, own artifact store |
| check-env.ts | contract (type), kernel/secrets | minimal env concept, no upstream secrets manager |

Do not import Claw's scheduling/kernel, agent launcher, secrets or infrastructure. Prefer narrow own implementations; any later extraction requires recursive dependency closure/pinned lockfile, notices and reviewed tests. Defer optional metrics and screenshot/HTTP checks until appropriate backend/preview stages.

## Protected-check blind spots

- Snapshot coverage depends on path recognition, explicit paths and accessible Git listing; upstream permits missing snapshots or other-repo checks without refuting in some contexts. Pods must fail closed for a required protection/identity check. Preserve independent contract, fixture, scripts, dependency lock, config and runner outside writer scope.
- Manifest checking is selective rather than an entire byte lock (e.g. unrelated dependencies/scripts may change); ignored/untracked/external inputs, symlink targets, executable/environment substitution and transient rewrites require independently enforced read-only paths, candidate+runner digests and approved process/env. Hashing is detection, not enforcement.
- Canary supports Vitest, Jest, pytest, Go and Node test; unknown commands/compound wrappers, filtered configs that never execute canary, copy size limit (256 MiB), ignored data and linked dependency directories can leave runner unjudged. It cannot prove all expected test cases executed, or defeat an adversary selectively handling known tests. A required unknown/unexecuted check blocks release.
- Source test-runner references are pattern-based; false negatives and positives possible; no substitute for adversarial fixture or independent runner. Environment filtering by secret-looking names is not a sandbox and an allowlisted variable may itself contain sensitive material.
- Git fingerprint does not establish process identity or all runtime inputs; compare exact candidate, contract/version, protected data, runner/runtime and environment receipt; verify post-check unchanged. No base commit exists in current root.
- Exit code alone, non-required checks, optional canaries, retry successes or a screenshot file never establish Pods gate. Require expected cases and actual observations; no score override. Fixer cannot edit frozen tests or accept its own output.

## Tests reviewed (source only)

src/__tests__/verify/protected-tests.test.ts: edited/deleted tests, committed edits, scripts/config, index/attributes/quoted paths, symlink, self-restoring edits, no snapshot/other repo/unborn repo; the latter permissive behaviors are instructive gaps. runner.test.ts: argv, cwd, exit, timeout, required vs optional, cancellation, retry bound, fake exec and nonresponsive HTTP. tamper.test.ts: pass-on-base rejection, missing base fail-closed, recognized/unknown canaries, forced success wrappers, test-select flags, canary ignores and dependency linking, production test references.

B3-03/04/05 test plan: reject missing baseline/snapshot, wrong repo, stale candidate/check digests, no tests/partial run, modified protected file or runner, symlink/outside scope, broken/ignored config, setup error, forced success, timeout, cancellation and candidate change during check. Execute known failure before repair and same frozen test after; preserve independent receipt, no arbitrary repair by verifier. Test both own negative fixtures and approved upstream fixtures at the pin; none executed here. Rollback: remove optional adapter, invalidate its receipts, revert to independently frozen deterministic runner; no scheduler or persistent schema change from this audit.

## B3 adaptation checkpoint — 2026-12-28

Local narrow implementation in `packages/domain/src/verification.ts` and `packages/integrations/src/checks.ts`; no upstream code copied, package installed, transitive dependency or license notice imported. Original pinned MIT source audit above remains provenance for the reviewed concepts. Independent expected-test manifest, strict named-result classification, baseline binding, stale/tamper refusal and proof-linked score are locally authored. Flock's existing synthetic foundation investor fixture is adapted and executed by `tests/verification.test.ts`. The upstream test fixtures themselves were not ported or executed in this session; independent review and upstream fixture replay remain pending. Protection here is preflight/check-before-and-after, not isolation against arbitrary candidate code.
