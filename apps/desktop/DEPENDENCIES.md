# UI-0-03 dependency acquisition checkpoint

Owner: Codex, `frontend`, baseline `a26fb48`. Status: proposed exact pins, **not adopted/tested**. Parent workspace manifest and lock remain unchanged. User's Mac terminal reported HTTP 200 from the public npm registry on 2026-12-29; Codex DNS still returns ENOTFOUND. The following registry metadata is user-supplied, not an independent tarball verification.

| Package              | Version | Reported license               | Reason                                                                   |
| -------------------- | ------- | ------------------------------ | ------------------------------------------------------------------------ |
| electron             | 45.8.2  | MIT                            | Native sandboxed desktop window and IPC                                  |
| react                | 19.3.1  | MIT                            | Renderer                                                                 |
| react-dom            | 19.3.1  | MIT                            | DOM renderer, paired version                                             |
| vite                 | 8.4.6   | MIT                            | Local renderer build                                                     |
| @vitejs/plugin-react | 6.4.0   | MIT                            | React/TSX transforms                                                     |
| tailwindcss          | 4.3.5   | MIT                            | Graphite token-backed utility styles                                     |
| @tailwindcss/vite    | 4.3.5   | MIT                            | Tailwind build integration                                               |
| @base-ui/react       | 1.10.0  | MIT                            | Accessible primitive foundation                                          |
| shadcn               | 4.24.1  | MIT                            | Dev-only component registry tooling; do not run generation until audited |
| sonner               | 2.0.8   | MIT                            | CMP-11 non-gate notifications                                            |
| @types/react         | 19.3.4  | MIT                            | Strict renderer types                                                    |
| @types/react-dom     | 19.3.0  | MIT                            | Strict DOM types                                                         |
| typescript           | 5.9.3   | Apache-2.0 (existing root pin) | Reuse existing compiler version                                          |
| @types/node          | 24.3.0  | MIT (existing root pin)        | Existing Node toolchain types                                            |

Node 24.4.1 and pnpm 10.14.0 match the root toolchain and the user-reported direct engines. Peer compatibility, transitive licenses, executable install scripts, integrity, vulnerability review and Electron embedded Node compatibility are pending. No lucide package may appear in the lock or shipped components. Font assets, styling helpers, virtual list and diff renderer are deferred until separately pinned/audited.

## Acquisition and safety gate

From `apps/desktop` only, use `pnpm install --ignore-workspace --ignore-pnpmfile --strict-peer-dependencies --lockfile-only --ignore-scripts` to create an isolated lock; then `pnpm install --ignore-workspace --ignore-pnpmfile --strict-peer-dependencies --frozen-lockfile --ignore-scripts --store-dir .pnpm-store` to materialize package files for review, without running their lifecycle scripts. Stop if the lock or install fails. Inventory with `node scripts/dependency-inventory.mjs`; output is ignored under `.cache/`. This is metadata collection, not a complete audit or approval: optional platform packages omitted from the inventory still require lock review, licenses require actual upstream terms, and lifecycle scripts require code inspection before execution. Do not run the CLI, Electron postinstall, or any build scripts until the review is complete. Compare root manifest/workspace/lock against HEAD after acquisition.

Rollback: leave backend/main untouched; stop the isolated desktop work, remove only desktop-owned generated lock/cache/installation directories if explicitly approved, and revert desktop manifest changes on its branch if the candidate is rejected. Do not overwrite the shared lock or merge an unaudited lock. Validation after audit: exact frozen install, strict typecheck/build, actual sandboxed Electron launch, focused fixture tests, component state/keyboard checks and screenshot evidence; then independent review. Until then UI-0-03 remains blocked.

Reported registry integrity values to compare with the resolved lock before adoption (not trusted as proof of installed bytes):

```text
electron@45.8.2 sha512-m8Nk0X0bvjDBzMiFaOAW55ZuL/Bd8E76RpWfKCLDnQSNck+pVjAVybLfSAd5ju6boPpZsetOKpTs/7/RND9mTQ==
react@19.3.1 sha512-QNhWdt7nrgVWWQG58QuGsAR3jv3Hbe4mb4vz7w2csnHavciZJgda1CPNaldF6eVxv90ud3jUXpKlHL69gO38yw==
react-dom@19.3.1 sha512-Y0bARz53lhEC1NMCASs0/j+faB/zqt3R8hpvg1e8+61ZVJ4UL0UdC4cBbXfZMcIuhrfgeILTLe+ZeBCavQPtKQ==
vite@8.4.6 sha512-b1z0zEJbkB03Zew5iB1JBhEDjfukt/W8pSMyfe+nkXt6H5Etws8QMNrupnu2+sbvy8zwHmW7He47DrYXSgpdAw==
@vitejs/plugin-react@6.4.0 sha512-U2On1kEbvl6L9okr8m5FMTwYmw/FWRStnoiDDJ0LrQFX7MlwliwaauD8xlBwCRGc+GcqqNdymcKd0fdDpAnbfw==
tailwindcss@4.3.5 sha512-FcQk9BuffmEHJP2G0XmB2SplU1aLTI7j07Kunk+U74Ny+XiWOtzXz9aujFZ/avntw1e2cOv/3PkgzflQ7gX2vQ==
@tailwindcss/vite@4.3.5 sha512-BCNiY0a1ZjdOHVqw7kyb7U72BwfMF3dfUuN+tQsLWky/J5JOI/r7abibglXfygrZhVO/3u3V+E25kkKTeMkXaQ==
@base-ui/react@1.10.0 sha512-2Q9d8oJc8kLosXENpQrEknEKWq21CRn/Ow9IPR1JeCWryZAse3mnfzLnKIhH4qbePSenfFP8rUuSG8lhCknBBg==
shadcn@4.24.1 sha512-5IRU24q2tnvgbdSq8ETiubSkOUci+HmcnRSWrOa1e1pXeiFdSbYbHNMF6/6/lgJeX6EK5matRuWUSv2LwqIFcA==
sonner@2.0.8 sha512-UM/ByIoFra8yzV75n1o0Puu0bw5U/9UNnDacrJNspekBewIfsQ3D6ez1nvlWpt7aTsO6rujQtifBpycwIivqlg==
@types/react@19.3.4 sha512-T+yZThgNTZ3fbdj82vUZZMO8JtHd6YiHXHhd65LkIyi8wrWmc3rMXgQsFM0M7AqNqkr+A0Yvvg9+Do6MlK5GbA==
@types/react-dom@19.3.0 sha512-ZI7bU42mZXXKHn/qNLEw2IrbiINU7X5+vfgdixBHkCNpYWXjKgfQ/P+uyGb5CjOLB9UcnTeg3rylQtV2hym44Q==
```

## Materialized candidate — 2026-12-29

User executed lock-only resolution and frozen installation with scripts disabled; actual local inventory confirmed 273 packages, 0 direct version mismatches, 0 missing declared licenses, no Lucide. Desktop lock SHA-256 `a8a8bac2a5eb96c1a60fbce3fd40a22907b3c050466e8c186032ac3d4ee9ccb0`; all 12 provided direct integrity values compared against matching lock entries. A transcription error in the React DOM recorded integrity was corrected against the original user output. License metadata: 231 MIT, 14 ISC, 9 Apache-2.0, 6 BSD-3-Clause, 4 BSD-2-Clause, 4 BlueOak-1.0.0, 2 MPL-2.0 (lightningcss), 1 CC-BY-4.0, 1 0BSD, 1 MIT OR CC0-1.0. Distribution notices/reciprocal obligations and optional non-Mac packages remain to be reviewed before any distribution. No publication authorized. Registry vulnerability advisory check remains pending (sandbox network unavailable); no claim of zero vulnerabilities.

Electron 45.8.2 has no npm lifecycle installer; its `index.js` lazily calls `install.js` when `path.txt` or binary is absent. Reviewed `install.js`: resolves version/platform/architecture, downloads through `@electron/get`, verifies bundled SHA256 checksums by default, and extracts using `@electron-internal/extract-zip` to the local package directory. Do not invoke lazy CLI until binary is deliberately acquired; do not run the 16 reported unrelated `prepare` scripts (several manipulate Git hooks). Use the exact installed `install.js` explicitly with local cache and clean overrides. The embedded runtime and local launch remain unverified pending this acquisition.

## Typeface and shadcn registry acquisition (proposed)

Use `node scripts/acquire-ui-sources.mjs` from desktop in the user's Mac terminal. It requests exact proposed `@fontsource-variable/host-grotesk@6.0.0` and `@fontsource-variable/geist-mono@6.0.1` metadata/archives (Fontsource lists OFL-1.1 and these releases), checks npm identity/license and SHA512 archive integrity, collects the pinned shadcn CLI metadata plus base-nova registry snapshots for CMP-01–15, and records file SHA256 digests under ignored `.cache/ui-sources-*`. No package installation, extraction, script execution or source changes. These are acquisition candidates only: check actual variable-package version availability, font license text and asset names; inspect registry source imports, dependencies, license and upstream revision, replace third-party icons with Pods icons and audit any newly needed dependencies before adoption. Snapshot hashes do not establish upstream commit provenance. Rollback: keep ignored acquisition files untracked; no manifest or lock changes made. DNS from Codex remains unavailable; script syntax checked but actual acquisition unverified.

### Acquired and reviewed assets

User acquisition completed with 26/26 recorded file hashes and both archive SHA512 values independently verified. `src/theme/source-manifest.json` pins font assets and the exact 21 registry response hashes. Fontsource OFL-1.1 font files are vendored unmodified; local CSS retains original Unicode ranges and uses the approved family aliases. Vite output includes the 20 byte-identical assets and both OFL notices. No npm installs or lock changes. shadcn MIT notice retained from the installed pinned package and corroborated by the upstream MIT license. Seven reviewed registry patterns were adapted under `src/renderer/components/ui/registry.tsx` to the existing Graphite classes and APIs, avoiding new class-variance/merge dependencies. Registry response contents are pinned by digest but the upstream commit could not be identified (npm metadata has no gitHead). Remaining sources are not yet adopted. `react-resizable-panels` is explicitly required by the acquired resizable source (`Group`, `Panel`, `Separator` API); exact version/peer/license/integrity review required before adding it. Rollback the owned font/adapter files and imports only; preserve existing Graphite tokens, lock and backend.

### Resize dependency pin pending lock resolution

User returned `react-resizable-panels@4.28.2`, MIT, React/React DOM ^18 or ^19, React types ^18.2.6 or ^19.0.0, integrity `sha512-Pb8LJPjQnlGwk5BOQvZkFewcme5II+uonn8toIoaAF298b7I2eUts26qvqszhqF0FuFNqUu/e6pSLyHyu+UVaA==`. Manifest is now pinned but isolated lock still has its prior digest. Run the existing lock-only script-disabled installation command, then `node scripts/verify-resizable-lock.mjs` before frozen script-disabled materialization; strict guard must pass or stop for review. The guard restores the previous digest by removing only the exact new resolution and peer snapshot; synthetic positive and four negative probes passed, real lock unverified. Then inspect package/license/lifecycle inventory and advisory audit before any import. Rollback before adoption: remove the new desktop manifest pin and restore the prior lock from reviewed snapshot if necessary; no shared lock changes. No new package executed or native resize implemented yet.

Resize acquisition completed: real additive lock guard passed, digest `c18c5a43303681e74303be4c6cb9a35830b7d8f3fd4750b71fbe1c230e24a7e3`. Installed 4.28.2 exact; no install/preinstall/postinstall/prepare script, MIT notice copied to public assets; local audit reports zero advisories (311 dependencies). Prior 19-check user-native report verified with this lock. Dependency now integrated into the reusable catalogue only, no shared manifest/lock changes. Current 23-check native run and independent QA still pending.

## Workspace frozen-install reconciliation — 2026-12-30 (BUG-042)

The original isolated acquisition instructions above describe the historical audit path. The root workspace lock now includes the desktop importer, preserving the audited standalone dependency/snapshot resolutions and the original backend records exactly. Both locks are retained because the audited standalone installation and native evidence fingerprint depend on the desktop lock. Future dependency changes must reconcile both locks without unreviewed resolution drift. A clean root workspace install with `pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile` now succeeds on Mac arm64 from the cached packages; for an offline equivalent use `--offline` with a complete verified package store. Scripts remain disabled on dependency installation. Electron executable availability is a separate approved acquisition step, not proven by a script-disabled package install. Do not run arbitrary postinstall hooks.

Owner reproduced failure before the fix and confirmed clean offline install, root and desktop tests, typechecks and build after it using a disposable copy. Root lock digest: `bf508c497d2f95bf3ae01aa69e174db8a4f2a93843fbcc03894b7290686a98f5`. Desktop lock digest remains `c18c5a43303681e74303be4c6cb9a35830b7d8f3fd4750b71fbe1c230e24a7e3`. No native build change or new dependency. Independent review remains required.
