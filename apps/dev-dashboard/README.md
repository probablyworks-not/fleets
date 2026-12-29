# Temporary developer test bench

User-authorized backend test tooling, not the product UI or milestone acceptance.

## Start

From the Flock workspace, run `pnpm dashboard` and open http://127.0.0.1:4177. Stop with Ctrl-C. To use a different local port, set `FLOCK_DASHBOARD_PORT` (1024–65535).

## Test

- **Run full fixture** executes the six-step CLI scenario automatically; **Run next step** advances one step at a time.
- After step 4, before step 5, use the tamper control to retain a tampered receipt and restore the verifier. Replay stale evidence to demonstrate refusal of the old candidate.
- Inspect actual SQLite records (read-only) and command responses; click a row to view its JSON. The execution log covers the current fixture.
- Run scheduler/recovery, verification-boundary and backend integration suites independently, and inspect their real test output.
- Reset discards only the disposable fixture. Suite outputs remain visible, independent of fixture acceptance evidence.

## Boundaries

The bench uses a new private temporary Git/SQLite fixture per reset, the existing headless CLI and a separate verifier. The repair is predefined, not agent-generated. No native provider calls, external actions, production repository mutations, arbitrary command inputs or production state paths are supported. HTTP binds only to 127.0.0.1; mutation requests require a current session token and exact origin. This is not an OS sandbox for arbitrary code or a security boundary against other local processes. Normal idle shutdown removes the fixture; interrupted runs may leave temporary directories. No deployment or public hosting. A passing fixture release does not advance B2/B3/B4 gates.

Run the complete repository test suite with `pnpm test` independently of the dashboard.
