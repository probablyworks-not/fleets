# Pods / Flock

Pods / Flock is a local-first control plane for coding agents, with a macOS desktop app. You talk to one Conductor per project; it turns requests into tickets, proposes a team and one check, and runs the team after you approve. It is in development and has not been accepted for real work; see [TASKS.md](TASKS.md).

## Run the desktop app

Use Node 24.4.1 and pnpm 10.14.0, from `apps/desktop`:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm start                 # your saved workspace
pnpm start:test-workspace  # a separate test workspace
```

The app runs the backend from the last commit, not uncommitted changes.

## Start here
1. Merge the enclosed files into the Flock repository; preserve existing Analysis, design references, PDFs and RTFs. If a Git repo does not exist, initialize the dedicated Flock repository only when authorized. Inspect existing files before overwriting; compare docs if they changed since this snapshot.
2. Open a Claude Code or Codex session with Flock as its actual working directory. Both AGENTS.md and CLAUDE.md contain identical rules. Read PRODUCT.md, TASKS.md, Docs/engineering/ROADMAP.md and FOUNDATION-SPIKE.md. Resume the next eligible task in TASKS.md.
3. Foundation selects/pins T3, native provider and scheduler contracts against disposable fixtures. Exact package manager, scripts, versions, migrations and local server interface are determined and recorded by declared tasks, not assumed present.
4. Advance sequential milestone gates. Use task IDs in commits, session logs, bugs and ADRs. UI work proceeds under the exceptions recorded in AGENTS.md; backend gates are unchanged.

## Repository identity
Local project: `/Users/yash/Claude/Flock`. GitHub remote: [probablyworks-not/fleets](https://github.com/probablyworks-not/fleets), which is public. Push only when the user asks; keep secrets, private transcripts and saved workspace data out of commits.

## Foundation fixture
B0-02 inventory and exact baseline evidence: `spike/toolchain/B0-02.md`. The deliberately broken synthetic fixture under `spike/fixtures/foundation/` runs on observed Node 24.4.1 with no dependencies. Its required full baseline test deliberately exits 1; see its README and frozen contract. The reviewed provider, workflow and isolation receipts are linked in the [accepted B0-09 foundation decision](Docs/engineering/B0-09-FOUNDATION-DECISION.md).

## B1 workspace checks

Use Node 24.4.1 and pnpm 10.14.0. Install the locked development tools with lifecycle scripts disabled.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

Run `pnpm test:unit` or `pnpm test:integration` individually. The integration wrapper checks the frozen fixture's deliberate FIX-02 failure and fails on a skipped or changed baseline. [B1-01 evidence](tests/B1-01.md)

## Headless CLI

Run `pnpm --silent demo` for the deterministic restart fixture. The [CLI guide](apps/cli/README.md) lists setup, commands and JSON request fields.

## Temporary developer test bench

Run `pnpm dashboard` and open http://127.0.0.1:4177 to step through the real CLI disposable fixture, inject verification failures, inspect SQLite records and run targeted backend suites. See the [developer bench guide](apps/dev-dashboard/README.md). This is local-only testing tooling, not the product frontend or acceptance of B4.

## Documentation map
- PRODUCT.md: current product intent and scope.
- TASKS.md: canonical prioritized execution queue, dependencies, owners, files and exit criteria.
- BUGS.md: actual Pods bugs; historical pilot cases are not active bugs.
- CHANGELOG.md: user-visible/contract changes and planning status.
- AGENTS.md / CLAUDE.md: same enforceable rules; update both.
- Docs/engineering/: roadmap, architecture, data model, API, integration register, spike, verification, security, decisions, session log, memory, risk register, source register.
- .agents/skills and .claude/skills: mirrored repo-local guidance; read manually when discovery is unavailable.
- Docs original PRD/critique/CTO/design: synchronized prior planning sources.
- Docs/engineering/PILOT-MATRIX.md: fixture specifications and evaluation methodology (not actual customer data).
- Docs/engineering/templates/: task/change/bug/ADR/session/replay/source-import records.
- V3 HTML: simulated preview/QA only; not backend code.

First milestone proves one credible backend vertical slice, including protected failure and restart. No production agent actions, deploys, account changes, global hooks or cloud publication in planning. Keep generated evidence local and untracked; record only redacted references in docs.
