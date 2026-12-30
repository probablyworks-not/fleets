# Pods desktop foundation — UI-0

This is the isolated frontend work area authorized by ADR-011. The UI-0 shell and component playground now build; **native launch is not yet verified**. No production state, provider dispatch, SQLite access from UI, or shared workspace dependency additions.

## Implemented foundation

- `src/theme/tokens.css`: Graphite variables and typography from the handoff, including dark color scheme. Fonts are not bundled yet.
- `src/theme/icons.ts`: typed lookup over the original Pods Garden icon asset. Mind Garden creature marks are separate and remain pending assets/rights.
- `src/fixture-bridge.ts`: Node-host-only experimental command boundary for disposable state under the system temporary directory. Allows exactly project.list/get, sesh.list, event.list with bounded validated fields, fixed CLI argv, restricted env, timeout and output limit. Actual CLI reads may open/migrate the fixture store; this is **not** a read-only SQLite guarantee. It never receives state location from any renderer; the shell exposes only the separate fixed summary IPC endpoint. No arbitrary shell or writes exposed.
- `tests/foundation.test.ts`: actual fixture CLI reads across processes, invalid input, busy guard, state-root denial, token values and icon provenance regression.

Run the focused tests with Node's test runner against `apps/desktop/tests/foundation.test.ts`. Root formatting, lint and typecheck include the new source. This focused suite remains separate from the backend integration manifest to avoid touching the shared lock/config and invalidating existing receipt pins.

## Next task: UI-0-03

The user established `frontend` at baseline `a26fb48` and confirmed registry access from their Mac terminal; Codex still receives ENOTFOUND. A pinned desktop-only package manifest and [dependency acquisition plan](DEPENDENCIES.md) now exist. The separate lock and script-disabled package inventory are required before any dependency is executed. Do not install unreviewed dependencies or build a substitute handwritten HTML product. Once registry access is available, audit exact package versions/licenses and transitive dependencies, create an isolated dependency lock or coordinate the root lock with the backend integrator, inspect install scripts and record rollback before installation. Then build the Electron sandboxed renderer/preload/main shell and shadcn/Base UI component catalogue (CMP-01–15 first). Replace default icons with the typed Pods assets. Verify no Lucide, real keyboard/focus, every variant, and screenshot against the reference. Run the stream/diff spikes (UI-0-04) before screen work.

Reference: `Docs/design/pods-ui/{DESIGN,EXECUTION,QA}.md`. Do not make a second product design or mark phase complete from this foundation alone.

## UI-0-03 shell candidate

From the desktop directory, `pnpm run typecheck`, `pnpm run build`, then `pnpm run start` after the pinned Electron binary has been deliberately installed. No dev server or production state is required. The launcher creates and cleans its own temporary CLI fixture and Electron profile; the renderer receives only a validated project count from a fixed IPC channel. BrowserWindow uses context isolation, sandbox, disabled Node integration, denied window/navigation/permission requests and a file-only session request policy. These are implemented safeguards, not independently proven until running-app QA.

The catalogue uses React, Tailwind v4, shadcn's shipped Tailwind utilities and Base UI primitives plus the existing Pods icon set. It covers initial button, input, select, menu, dialog, tab, checkbox/switch, tooltip, toast, skeleton/empty and disclosure examples. This is not the complete shadcn registry: actual registry component source acquisition/customization, full CMP-01–15 variants (including toggle groups, hover cards, data table, scroll/resize/sidebar primitives), bundled fonts, running-app keyboard/VoiceOver/screenshot tests, and both UI-0-04 spikes remain pending. No product screen or live execution.

## Reusable catalogue checkpoint

See [component implementation map](COMPONENTS.md). The initial catalogue now composes shared form, overlay, navigation and surface wrappers, plus existing icon/button primitives. Added static accessibility contract tests (`pnpm run test:components`). Native behavioral/layout QA and actual shadcn registry source import are not complete. Resizable panel work and measured UI-0-04 spikes remain gated.

### Worktree fixture dependency isolation

`pnpm run fixture:links` in desktop creates/validates the four existing workspace-only `@flock/*` links in ignored frontend `node_modules` using the root lock; the launcher runs this preflight automatically. It refuses links into other checkouts, including nested importer shadowing. This avoids accidentally loading main backends through the enclosing worktree directory. No root lock edit or full workspace install; run `node --test apps/desktop/tests/fixture-links.test.mjs` from workspace root for regression.

### Native smoke command

Run `pnpm run test:native` from this desktop directory in the normal macOS terminal. It builds the current candidate, launches a disposable fixture window, checks the catalogue and bridge, captures the window, then exits. A generated JSON report and screenshot are preserved under the printed ignored `.cache/native-smoke-*` path. This is an implementation smoke, not independent visual, keyboard, accessibility or security acceptance. Codex's native Electron process currently aborts with SIGABRT even for standalone `--version`; no native evidence was produced here. The user-installed binary and audit report are present.

The smoke emits `[native-smoke]` stage markers from launcher and Electron main. If the command fails, preserve the complete terminal output, particularly its last stage. The startup callback avoids an ESM readiness circular wait (BUG-042); native verification remains pending.

The latest smoke also sends keyboard input to its own disposable catalogue: dialog open/Escape focus return, checkbox Space, panel-tab arrow selection and close. It does not cover full keyboard navigation or independent QA.

The user-terminal 13-check native smoke passed before typography/registry adoption. Both required fonts are now bundled and seven registry adapters integrated; the current 14-check smoke verifies actual font load and selected keyboard behavior. See `DEPENDENCIES.md` and `src/theme/source-manifest.json` for assets and provenance.

Latest checkpoint: verified previous 19-check native report and added reusable resize, collapse/restore and per-window session layout to the component catalogue. Current smoke requires 23 checks; layout persistence is renderer-session only (not production cross-launch settings). Full Sidebar/peek, pointer/VoiceOver/visual QA and independent verification remain pending.

Latest catalogue: collapsible 216/44 px sidebar with explicit transient peek and native focus/dismissal checks. Prior resize checks passed; current 27-check smoke includes select focus handoff and sidebar states. Independent QA incomplete.

Current native smoke expects 31 checks, including portable desktop build digest/stability and disposable pointer drag/collapse/restore. The digest covers built host/renderer, desktop package/lock and three fixture scripts, not the binary or full backend. Use the report and screenshot against the exact candidate; see `tests/UI-0.md` for manual review and next spike preflight.

### UI-0-04 event baseline

Run `pnpm run test:spike-events` in the ordinary Mac terminal. The separate no-preload renderer measures synthetic fixed-height 10k event rendering, stop/replay/resume and gap detection; reports are kept under ignored `.cache/events-spike-*`. No backend/provider streaming, no library decision, no variable-height production thread. Re-run catalogue smoke against the multi-entry build before phase review.

### UI-0-04 diff baseline and combined native check

`pnpm run test:spike-diff` runs the synthetic, no-preload resizable diff fixture and preserves JSON plus wide/minimum-window screenshots under `.cache/diff-spike-*`. It measures fold/scroll, actual pointer resize and file column behavior, not production Git data or a selected diff dependency. `pnpm run test:ui0` builds once and runs the 31-check catalogue, 14-check event fixture and 16-check diff fixture sequentially, stopping on a failed exit.

Latest combined Mac run: 61/61 app-owned native checks (31 catalogue, 14 event, 16 diff) on build `363a346b511236106659673c5818520d91bcd6b5530d63db8ca1905b46e0be61`. See `tests/UI-0.md` for measured baselines, evidence and the outstanding library decision/independent QA. This is not production or phase acceptance.

### UI-1 first slice

`pnpm run start` now opens the separate fixture Home. Only three disposable Git repos made by the launcher can be registered; choose one of Captions, Upstarts or Notlinear in the native picker. The app reads real project/Session records through the CLI; state is deleted on exit, no real repo registration or dispatch. The catalogue and two spikes remain available through the existing native test modes. UI-1 native and combined acceptance are pending. See `tests/UI-1.md`.

### Combined UI-0/UI-1 test

Run `pnpm run test:ui01` from desktop in the ordinary Mac terminal. Runs local and scale checks, builds once and checks the catalogue, two risk spikes and a two-launch fixture project/Session smoke. Each native mode keeps ignored evidence; projects smoke uses fixed test-only picker selection and captures both launches before cleaning the private state. Real OS picker/drop, full keyboard/pointer/VoiceOver, screenshots and independent review still need manual QA. Normal `start` stays disposable and never touches real project state.

UI-2 presentation is now reachable through a selected project's Conductor button and existing Session rows. Drafts stay in renderer memory, all unavailable backend actions stay disabled and no new IPC is exposed. The existing combined `pnpm run test:ui01` command now includes 12 additional UI-2 presentation checks and two additional screenshot captures in the reopen evidence. Real backend integration and combined manual QA remain outstanding.

### UI-2 Conductor integration (2026-12-30)

The merged B4-08 candidate now powers the Conductor dock through fixed, scoped IPC and the disposable fixture CLI. Sending an intent persists a proposal, not a Session; explicit exact-digest confirmation creates or attaches a real goal, and the Session view reads persisted goals (first 50). Cancel, refresh and retry preserve backend identity and decisions. No provider is dispatched. Session messages, plan generation, acceptance and artifacts are still unavailable. Run the same `pnpm run test:ui01` from this directory in normal macOS Terminal for the combined suite (104 native checks on the current harness); manual and independent QA remain required.

### Manual fixture contract journey

After confirming a goal, use **Author fixture plan** to select the real goal and explicitly supply a relative read scope and expected result. Save the initial plan, define a manual check (text only), save it, select the stored definition and save the initial acceptance contract. Review the exact revision/digest and approve or decline. Use Load plan / Load contract for existing explicit revision readback; Workbench lists and opens scoped documents. No automatic planner, execution, check results, or live provider. The user-authored initial plan/contract is a narrowly scoped fixture path, not the final production UX.

### Conductor v2 compatibility

The merged candidate displays stored proposal v2 advice, questions, context and refusal evidence without invoking a model. Original goal and explicit digest-bound confirmation remain authoritative. No claim or execution actions are exposed. The subsequent deterministic staffing section describes the new scoped path.

### Deterministic staffing (UI-2)

Use **Staff fixture plan** in a confirmed Session with a stored goal. Choose the goal, select explicit roles and optional relative paths (read by default; write only for permitted roles and an explicit path), then save the initial staffed fixture plan. The backend resolves the stored goal revision and creates the plan and briefs atomically. Inspect dependencies, referenced required check IDs, scope, brief digest, assignment reference and stored context pack metadata. Context inspection returns reference metadata only, not memory bodies. **Load task briefs** reads an existing explicit plan revision. Acceptance remains an explicit human-authored per-task contract, not automatic check execution or proof that staffing requirements passed. The pinned role list matches B5-17; no model invocation, task claim or provider dispatch. No automatic replan or latest-head query. Native test now expects 117 combined assertions; run the usual test:ui01 in ordinary Terminal before combined manual and independent review.

## Current backend-test workspace (2026-12-30)

Normal `pnpm run start` now retains a local **test** profile across window close. `pnpm run start:fixture` retains the older practice-only disposable launcher used by the existing native checks. Build first with `pnpm run build`.

Use New project to select a local Git root (a `.git` directory is required). The three generated practice repositories contain a committed README marker, so a read-only task can target `README.md`. Registration/proposal/plan/contract actions do not launch an agent. The Session now has Conversation, Execution, Evidence and Checks; Workbench opens exact-revision artifact tabs.

To test a newer backend, its owner must first commit it. From this directory, `pnpm run start:test --backend /Users/yash/Claude/Flock FULL_40_CHARACTER_COMMIT_SHA` creates/reopens a separate profile for that exact commit. Replace the placeholder with the owner's actual SHA. The launcher exports committed backend bytes, verifies their source manifest and uses only intra-snapshot package links. Dirty files on main are excluded. No merge or dependency install occurs. Each candidate's profile stays separate; no silent database downgrade/migration between them.

The banner shows the backend SHA and state path. If the committed candidate supports native-run v1, click Start local native host, create/confirm a goal, load or author/staff its plan, save and approve its exact acceptance contract, then open Execution. Enter an **actual** provider instance ID and offered model (catalogue discovery is a pending backend API), effort and time bound; Prepare launch, inspect its scope/prompt/digest, check consent and Start approved launch. Read-only preparation does not run the agent. Observe run loads real stage/attempt/permissions/reply/usage, Restore launch restores its submission record, and Reconcile handles an uncertain outcome without redispatch. Stop is requested, not assumed confirmed. Worktree diff is read-only and scoped to the exact launch. Evidence shows historical receipts without claiming current release readiness.

The operator must approve the test workload and each permission. This iteration's automated tests did not launch any provider. Current committed main at inspection still lacks native-run v1; the new code is being completed in the backend owner's dirty worktree, so real dispatch remains unavailable until its committed candidate is supplied. No model/tool-output streaming or pause/resume is exposed by that draft API; those controls are not simulated.

Test profile pointers live in the ignored desktop `.cache` directory. Their private data directories currently live under the OS temporary directory and are **not removed by app close**, but OS cleanup can remove them; this is not production persistence/backup. Native host/runs can continue after the window closes; stop/reconcile them through the same profile. Deleting a pointer while work is active is not a reset procedure. Preserve the profile/candidate for recovery. `tests/UI-3-4.md` records current proof and remaining manual/native QA.

### Unified checkout integration

When the committed checkout contains native-run, normal test-workspace startup now selects and exports that same checkout's committed backend automatically. An explicit backend argument still overrides it. This removes the separate-checkout requirement after code integration; it does not run a model or import dirty source. Each backend commit retains a separate test profile. See Docs/engineering/INTEGRATION-STATUS.md for remaining desktop/runtime work and fresh combined evidence.
