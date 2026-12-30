# UI-0/1/2 acceptance recheck — 2026-12-30

**Decision: acceptance BLOCKED.** Codex frontend-owner continuation, not a separate independent reviewer. This session did not author or change application code or frozen tests, but it cannot supply the required distinct reviewer identity or manual macOS acceptance. No phase/B-task promotion. New deliverable: [frontend phase contract](../Docs/engineering/FRONTEND-IMPLEMENTATION-CONTRACT.md), with detailed UI-3 and UI-4–7 specifications and written backend handoff.

## Candidate and preserved scope

Canonical worktree `/Users/yash/Claude/Flock/.worktrees/frontend`, branch `frontend`, HEAD `81b43b84f0410917415c179a6316b85b56068b5a`, backend base `2ff5bf7`. Entry dirty files preserved: BUGS, CHANGELOG, SESSION-LOG, TASKS, desktop DEPENDENCIES/README, root lock and UI-0/1/2 receipts. No application, backend, protected test, policy, standalone desktop lock or manifest edit. No merge, commit, push, provider invocation or production state. Main HEAD `8230e15ba09172707ded7c6a7ebfc27c65e40b16` and its E2E plan were read only. Main was not used to resolve workspace packages.

Node v24.4.1, pnpm 10.14.0. Root lock SHA-256 `bf508c497d2f95bf3ae01aa69e174db8a4f2a93843fbcc03894b7290686a98f5`; desktop lock `c18c5a43303681e74303be4c6cb9a35830b7d8f3fd4750b71fbe1c230e24a7e3`. Desktop build after recheck: `28c03e92f229d12b65e3aaca4b930cd9dee8be09bd51cc36aadd5a0a19fa099f`, 55 files. Documentation-only additions are outside this build fingerprint; root lock is pinned separately.

## Commands and results

| Environment / command                                                                                                                                           | Actual result                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owned frontend: `pnpm test`                                                                                                                                     | Unit 1/1, integration 398/400 pass, 2 optional Funes skips, 0 failures                                                                                         |
| Owned frontend: `pnpm typecheck`                                                                                                                                | FAILED to start: `tsc: command not found`; root node_modules/.bin absent. Chained lint/format were NOT RUN there. No alias into main accepted as a substitute. |
| Desktop: `pnpm test`                                                                                                                                            | Foundation/host 26/26, components 18/18 pass; 44 total                                                                                                         |
| Desktop: `pnpm run typecheck`                                                                                                                                   | PASS                                                                                                                                                           |
| Desktop: `pnpm run test:scale`                                                                                                                                  | PASS 1/1: 100 registered disposable projects, 51 paged distinct Sessions                                                                                       |
| Desktop: `pnpm run build`                                                                                                                                       | PASS; matches retained 55-file native fingerprint                                                                                                              |
| Fresh disposable archive plus exact entry dirty overlay: `pnpm install --frozen-lockfile --offline --ignore-scripts --ignore-pnpmfile --store-dir <copy>/store` | PASS, 277 reused, 0 downloaded. Cache copied to disposable store; user installed dependencies untouched. No lifecycle scripts or fresh Electron binary start.  |
| Fresh copy: `pnpm typecheck`, `pnpm lint`                                                                                                                       | Both PASS, lint 0 errors / 0 warnings (184 files)                                                                                                              |
| Fresh copy: `pnpm format:check`                                                                                                                                 | FAIL only unchanged generated `apps/desktop/pnpm-lock.yaml`; no formatting rewrite applied to approved lock                                                    |
| Fresh copy: `pnpm test`                                                                                                                                         | Unit 1/1; integration 398 pass / 2 optional skips / 0 fail                                                                                                     |
| Fresh copy: `pnpm --dir apps/desktop test`, `typecheck`, `build`                                                                                                | PASS: 44 tests, both strict TS configurations, emitted build                                                                                                   |
| `cmp AGENTS.md CLAUDE.md`                                                                                                                                       | PASS byte equality                                                                                                                                             |
| Desktop: `node scripts/launch.mjs --smoke`                                                                                                                      | FAIL environment launch: SIGABRT before report. No fresh native assertion or manual GUI pass. One attempt, no retry/security relaxation.                       |

Fresh-copy location: `/var/folders/2s/j05pftgn51vfsdcxbgylygd80000gn/T/flock-frontend-acceptance-zjo6h6y7`. Private logs: `/tmp/flock-frontend-fresh-install.log`, `/tmp/flock-frontend-fresh-checks.log`; diagnostic path pointer `/tmp/flock-frontend-acceptance-path`. Source files/lock were copied before this session's documentation additions. Isolated build was also fingerprinted after completion; see final recheck below. Temporary logs/copy are diagnostic, not durable independent approval receipts.

BUG-042 structural validation loaded YAML from HEAD root lock, unchanged standalone desktop lock and repaired root lock. All six original importers preserved; seventh desktop importer exactly equals desktop importer; packages and snapshots equal their union, including identical overlapping records. No changed version/integrity and no extra records. Frozen offline install now reproducibly passes in a fresh module tree. Status stays IMPLEMENTED_UNVERIFIED until distinct review and committed candidate pin.

## Retained native evidence recheck

All five reports bind the current build. Project-stage exact-key guard accepts 14 first-stage and 42 reopen keys, with no missing/extra/false keys. Total 117. First/reopen project `ed428a17-6dd9-4909-b9aa-bc1445b5af37` and Session `6f9cb8f6-7cdb-4c2b-aabb-c8a52fc4f52b` match. None of these reports was regenerated in this session.

| Retained report under apps/desktop/.cache  | Assertions | Recheck                                         |
| ------------------------------------------ | ---------- | ----------------------------------------------- |
| native-smoke-g4jTh7/native-smoke.json      | 31         | All true; retained report, not a new native run |
| events-spike-cIzEoh/events-spike.json      | 14         | All true; retained report, not a new native run |
| diff-spike-ieBByS/diff-spike.json          | 16         | All true; retained report, not a new native run |
| projects-smoke-kMKMli/projects-first.json  | 14         | All true; retained report, not a new native run |
| projects-smoke-kMKMli/projects-reopen.json | 42         | All true; retained report, not a new native run |

All nine retained image byte hashes recomputed and matched:

| Image under apps/desktop/.cache           | SHA-256                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| native-smoke-g4jTh7/native-smoke.png      | `a9d8665c3c4037bf0f27b3687150eb3dafdfb3db86db626c696efb42280281bb` |
| events-spike-cIzEoh/events-spike.png      | `cee86908724c93df399e9946ee6d27af344eb328bff77bb8c91ffb5f11f12413` |
| diff-spike-ieBByS/diff-spike-wide.png     | `af7016ecaa707c9b80790a9d2efe963cf4cd659d38680a653425dca9b57a7acd` |
| diff-spike-ieBByS/diff-spike.png          | `8f683b0d27118b0b8dabf17e416b6090063f4a621d404bce0f04814020f7450c` |
| projects-smoke-kMKMli/projects-first.png  | `af33ef630fae2c85d4a13480f7d8eb20349e783ad05c3f1e5dbcec819c15637b` |
| projects-smoke-kMKMli/ui2-conductor.png   | `9981a29e17ffe3e85cb24f600baa54168ad98f60202e2fe38d156428087224e6` |
| projects-smoke-kMKMli/ui2-session.png     | `9f1c9b1d3c529f1f65d876033bc06dcc4bc7224ca5e34db62d7fc97213c696c9` |
| projects-smoke-kMKMli/ui2-staffing.png    | `c280842167b0ba80e4ad7a742c94409c71436426341f5da54367a3ba29939f23` |
| projects-smoke-kMKMli/projects-reopen.png | `c280842167b0ba80e4ad7a742c94409c71436426341f5da54367a3ba29939f23` |

## Source review and functional coverage

Reviewed fixed host sender/frame/URL and arity guards, allowlisted argument-only CLI operations, private disposable state/root validation and project scope checks; no generic renderer shell/SQL/path command or dispatch channel. Reviewed contract-fixture path validation, read-only staffing role refusal, persisted brief/context digest references, exact artifact ID/revision/bytes/SHA-256 and UTF-8 limits, required-contract readback and clearing approval affordance before an uncertain decision. Current tests exercised these paths through actual isolated CLI records. This is bounded source/fixture review, not proof against every possible IPC attack or independent phase acceptance.

The existing goal → proposal → confirm → persisted Session → manual plan/criterion → exact approval and document readback, plus staffing/brief/context-reference flow, remain implemented and fixture-tested. Current-head discovery, automatic planner, complete paging, live conversation/dispatch, current backend freeze and UI-3 APIs remain blocked. Do not relabel empty context metadata as memory content or contract approval as test execution.

## Manual and design result mapping

| Canonical QA group                           | Observed evidence                                                                                                                                                                                                                                                                                     | Current acceptance result                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| QA-MAC-04, QA-F1.2/1.3 picker/drop           | Scripted picker bypass confirmed in main.mts; retained native chooseFixture uses fixed test result. Actual picker cancel/selection, Finder folder/file/duplicate and permissions not observed.                                                                                                        | BLOCKED manual GUI                                       |
| QA-KEY-01, QA-VO-01, QA-MAC-05, QA-MOTION-01 | Retained keyboard-driver assertions and SSR label/error/focus contracts reviewed. No actual VoiceOver/menu/keyboard-only/pointer/reduced-motion traversal.                                                                                                                                            | NOT RUN manual; unsupported menu entries remain deferred |
| QA-WIN-01, QA-LONG-01, QA-LOAD-01, QA-ERR-01 | Scale regression passes; retained diff spike covers 1280×800, 340–760 widths and file threshold. This does not establish the full project/Session screen at those states/sizes.                                                                                                                       | PARTIAL fixture evidence; manual NOT RUN                 |
| QA-F2.3/2.8/2.9 and state groups             | Real CLI proposal/cancel/confirm/replay/scope/goal readback tests pass; retained native route flow matches build. Model replies and unsupported alternate routing remain unavailable.                                                                                                                 | Fixture-tested; full manual/independent NOT RUN          |
| QA-F1.9, QA-F3.2 and state groups            | Real deterministic staffing, scope, briefs and context-reference tests pass. Template workflow, messaging owner and general replanning not supplied.                                                                                                                                                  | Fixture-tested subset; unsupported cases BLOCKED         |
| QA-F4.9 and state group                      | Real exact approval/decline/stale/foreign/digest and stored escaped document tests pass. General request-changes message flow unsupported.                                                                                                                                                            | Fixture-tested subset; manual/independent NOT RUN        |
| QA-SHOT-01, QA-ICON-01/02, QA-THEME-01       | Static exact Graphite/fonts/icons tests pass; inspected retained UI-2 Session and staffing PNG against F3.1 handoff. Current initial-authoring controls are a vertically expanded form; prototype conversation/live content is intentionally unavailable, not invented. No full visual-fidelity pass. | PARTIAL inspection; design acceptance pending            |

Staffing PNG has a partially off-screen header after scroll and omits lower acceptance controls; final reopen image repeats that capture byte-for-byte. This confirms an evidence coverage limitation, not a proven product clipping root cause. Native GUI must capture top/bottom and minimum-width states and verify reachable controls before repair is proposed. No new defect ID or speculative CSS fix.

No independent reviewer was impersonated or assigned. Full UI-0/1/2 acceptance remains BLOCKED; human macOS QA and a distinct reviewer are still needed. Next available work is contract review/backend handoff; UI-3 implementation waits for all entry gates. No B4-07 or phase approval inferred from this receipt.

## Final isolated build recheck

Fresh-copy fingerprint recomputed from emitted host/renderer plus declared config/launcher inputs: `28c03e92f229d12b65e3aaca4b930cd9dee8be09bd51cc36aadd5a0a19fa099f`, 55 files, exactly matches the owned desktop and all retained reports. This is an install/build reproducibility result, not a fresh GUI run.
