# Pods desktop foundation — UI-0

This is the isolated frontend work area authorized by ADR-011. It is **not a launchable desktop app yet**. No production state, provider dispatch, SQLite access from UI, or shared workspace dependency additions.

## Implemented foundation

- `src/theme/tokens.css`: Graphite variables and typography from the handoff, including dark color scheme. Fonts are not bundled yet.
- `src/theme/icons.ts`: typed lookup over the original Pods Garden icon asset. Mind Garden creature marks are separate and remain pending assets/rights.
- `src/fixture-bridge.ts`: Node-host-only experimental command boundary for disposable state under the system temporary directory. Allows exactly project.list/get, sesh.list, event.list with bounded validated fields, fixed CLI argv, restricted env, timeout and output limit. Actual CLI reads may open/migrate the fixture store; this is **not** a read-only SQLite guarantee. It never receives state location from any renderer, and no renderer or IPC endpoint exists yet. No arbitrary shell or writes exposed.
- `tests/foundation.test.ts`: actual fixture CLI reads across processes, invalid input, busy guard, state-root denial, token values and icon provenance regression.

Run the focused tests with Node's test runner against `apps/desktop/tests/foundation.test.ts`. Root formatting, lint and typecheck include the new source. This focused suite remains separate from the backend integration manifest to avoid touching the shared lock/config and invalidating existing receipt pins.

## Next task: UI-0-03

Registry DNS failed with ENOTFOUND; the local pnpm cache has no required frontend packages. Do not install unreviewed dependencies or build a substitute handwritten HTML product. Once registry access is available, audit exact package versions/licenses and transitive dependencies, create an isolated dependency lock or coordinate the root lock with the backend integrator, inspect install scripts and record rollback before installation. Then build the Electron sandboxed renderer/preload/main shell and shadcn/Base UI component catalogue (CMP-01–15 first). Replace default icons with the typed Pods assets. Verify no Lucide, real keyboard/focus, every variant, and screenshot against the reference. Run the stream/diff spikes (UI-0-04) before screen work.

Reference: `Docs/design/pods-ui/{DESIGN,EXECUTION,QA}.md`. Do not make a second product design or mark phase complete from this foundation alone.
