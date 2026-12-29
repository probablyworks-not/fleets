# UI-0 — implementation-author receipt (2026-12-29)

Status: UI-0 BLOCKED; UI-0-01 and UI-0-02 IMPLEMENTED_UNVERIFIED. UI-0-03 BLOCKED; UI-0-04 TODO. Owner Codex, actual unborn main. No independent review or user phase exit claimed. ADR-011 scopes the work to isolated frontend fixtures.

## Evidence

- `node --test apps/desktop/tests/foundation.test.ts`: 3 passed, 0 failed/skipped, including actual CLI over fresh temporary SQLite state with a Git fixture, restart, read project/session/event, typed unknown project, write rejection, invalid input, busy state, alias/root rejection and unchanged sentinel. Graphite variables match design (CSS-equivalent hex case and numeric formatting normalized); all 63 source SVG/JSON path entries present; lookup rejects unknown names.
- `pnpm format:check`: exit 0; all matched files formatted. `pnpm lint`: exit 0, 0 warnings/errors. `pnpm typecheck`: exit 0. Explicit focused test strict TypeScript check exit 0. `pnpm test`: exit 0, 1 unit + 188 integration passed, zero failures/skips. AGENTS.md/CLAUDE.md comparison exit 0. Root backend manifest/lock not edited.
- Registry checks `npm view @base-ui/react version license --fetch-retries=0 --fetch-timeout=5000` and equivalent React check returned ENOTFOUND registry.npmjs.org; available pnpm cache index contains six backend tooling packages only. No dependency installed or package pin asserted.
- Branch attempt `git switch -c frontend`: exit 255, cannot create .git/HEAD.lock (Operation not permitted). Follow-up `git symbolic-ref --short HEAD`: main; `git rev-parse --verify HEAD`: no revision. No branch or commit created.

## Limitations
No running Electron renderer, packaged app, real IPC, library component imports, font bundling, design screenshot comparison, live run or performance spikes. CLI seam is Node-only, fixture-root constrained and read-command-only but CLI can open/migrate its temporary database. Response payload remains unknown and requires per-command schemas before renderer exposure. The nonproduction scope means no production state, no arbitrary shell, no provider auth. No new backend defects reproduced. First token test failed due to formatting-only differences, then semantic comparison passed. Existing backend test pins remain unchanged.

## Candidate SHA-256
7abdc6dd608db2312e5a2a40761556c676cac73514506138bac48e75a767b896  apps/desktop/src/fixture-bridge.ts
36e40971cc33442551135ccf82bdcf4e601b00ee78360091f68439692af21cd2  apps/desktop/src/theme/tokens.css
5a77c05786a7974dd1a9a157926e14608d66932a53631f57bcd2d7948a44913e  apps/desktop/src/theme/icons.ts
00108e9c56d059f33f631387d9e56fdb4da6b2efac3af219ac677e22a14645aa  apps/desktop/tests/foundation.test.ts
2a7cc5baf5accd62e7212b482dce4d57c4c38de9a852b757b0aade8cc20db347  Docs/design/pods-ui/DESIGN.md
7e678e9d495a5e9f1f030c6319aa2a7bf1c176c41bd4d8f1bee4073e8b857230  Docs/design/pods-ui/assets/pods-icons.json
08239e8a96ec39dbf28e70c5b66496c873afc3cccd4bef966aaa6c8d1954ba4c  Docs/design/pods-ui/assets/pods-icons.svg

Next: obtain working registry access and user-managed baseline/branch, audit and pin dependencies, run UI-0-03, then risk spikes UI-0-04 and independent phase review. No UI-1 implementation before accepted UI-0.
