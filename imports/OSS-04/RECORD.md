# OSS-04 — Friday Code targeted source audit (B0-08)

Owner: current Codex integration/QA source reviewer; 2026-12-27. [Pinned source](https://github.com/splashxmoon/friday-code/tree/3d90096f46ffc1ad0149d638ed8cbc4b4d1eb218), ref resolved exactly using GitHub tree and per-file retrieval. MIT license (LICENSE blob 5c54def520e60ea3cf5687708463333f6f8e4d11); preserve copyright and permission notice if later copying code. No code copied, no package dependency or runtime installed. Scope is source review, not a claim of passing upstream tests.

Manifest friday-work 0.4.24, Node >=22, test script node scripts/test.mjs. Full package includes Redis, desktop/UI, PTY, AI and MCP dependencies; none are needed by our planned concepts. No full package install.

## Import boundary and dependency map

| Module reviewed | Direct dependencies | Recommended use |
| --- | --- | --- |
| src/claims.ts | receipt.ts, types.ts | Advisory classification of text claims and check kinds; not a receipt |
| src/proof-honesty.ts | receipt.ts, types.ts | Partial suite detection, weakened-check flags, diagnostic parser |
| src/baseline.ts | types.ts, receipt.ts | Distinguish named baseline failures from candidate failures; unknown output/setup must not pass |
| src/rules.ts | types.ts | Advisory pattern/line/path/command checks; no dynamic rule adoption |
| src/check-need.ts | code-review.ts, preview-check.ts, proof-offer.ts, receipt.ts, claims.ts | Advisory check prioritization only, no release gate exemptions |

Pure functions have no direct third-party imports in the selected files; their local dependency closure is not automatically approved. Use locally authored narrow interfaces in B3-03 rather than vendoring Friday's session/runtime, UI or hook machinery. If any extraction is proposed, recursively audit the relevant local imports and actual package lock first; review pin, license/notice, test and rollback. No third-party package selected here.

## Integrity limitations and disposition

- Command/claim recognition is regex and transcript dependent; unknown runner, missing output, or a shell wrapper can evade it. Treat it as a warning, never actual proof from agent text.
- checkNeed can skip docs/config, already-checked tree and no-tests changes; its diff-derived non-cryptographic treeKey can miss context, unobserved changes, or collisions. Pods always runs the frozen mandatory checks on an exact candidate digest, including config/contract changes; absence of tests is not pass.
- A type diagnostic in an untouched file is not necessarily preexisting (a changed dependency may induce errors there). Require same exact check on known baseline.
- Diff-based weakened-check detection is not a protection boundary; protected bytes/config/runner and independent access control must be enforced separately. Baseline/flaky failure is never a release pass merely because renamed or retried.
- Model-drafted standing rules are suggestions only, never policy mutations.

## Tests reviewed (source only)

test/baseline.test.ts: named runner failures, unknown setup, comparison, original commit in separate copy. test/check-need.test.ts: claims, skipped docs/config, changed-after-check, risk, already-checked trees. test/proof-honesty.test.ts: narrowed suite, weakened assertions, failed-to-start checks, type diagnostics, bounded repair; also permits flaky/preexisting conditions in its own verdict policy. Pods must explicitly tighten this behavior.

B3-03 test plan: preserve synthetic failure FIX-02; assert filtered/zero tests, stale candidate, shell-wrapper errors, setup/timeout, changed check script, baseline regression and cross-file type errors never create false pass. Re-run upstream fixtures only in an approved isolated pinned checkout with reviewed dependencies; no upstream tests executed here. Rollback: keep advisory functions behind local interface, remove optional adapter and continue frozen deterministic checks; invalidate affected receipts and re-run. No release or global hooks.

## B3 adaptation checkpoint — 2026-12-28

Local narrow implementation in `packages/domain/src/verification.ts` and `packages/integrations/src/checks.ts`; no upstream code copied, package installed, transitive dependency or license notice imported. Original pinned MIT source audit above remains provenance for the reviewed concepts. Independent expected-test manifest, strict named-result classification, baseline binding, stale/tamper refusal and proof-linked score are locally authored. Flock's existing synthetic foundation investor fixture is adapted and executed by `tests/verification.test.ts`. The upstream test fixtures themselves were not ported or executed in this session; independent review and upstream fixture replay remain pending. Protection here is preflight/check-before-and-after, not isolation against arbitrary candidate code.
