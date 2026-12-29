# OSS-12 — B1-01 development toolchain

Owner: Codex backend session. Scope: development dependencies only. Source and license metadata verified using `npm view <exact spec> name version license engines --json`, and the lockfile records package integrity.

| Package | License | Reason |
| --- | --- | --- |
| [TypeScript 5.9.3](https://www.npmjs.com/package/typescript/v/5.9.3) | Apache-2.0 | Strict semantic typecheck, Node ESM resolution and erasable syntax checks. |
| [Node types 24.3.0](https://www.npmjs.com/package/@types/node/v/24.3.0) | MIT | Type definitions for the selected Node 24 runtime. Pulls undici-types 7.10.0 (MIT) for Node API definitions. |
| [Prettier 3.6.2](https://www.npmjs.com/package/prettier/v/3.6.2) | MIT | Deterministic formatting check scoped to B1 workspace files. |
| [Oxlint 1.38.0](https://www.npmjs.com/package/oxlint/v/1.38.0) | MIT | Local source lint. The locked macOS arm64 binary package is also MIT. Other platform binaries are optional lock entries and were not executed. |

No upstream files copied. The frozen install used a temporary pnpm store and disabled lifecycle scripts. Installed dependency manifests confirm the selected platform transitive licenses. Registry metadata resolution required scoped escalation after DNS failed in the standard sandbox. The offline clean install and check results are in [B1-01](../../tests/B1-01.md). Rollback removes these development-tool manifest and lockfile entries and corresponding scripts as one reviewed tooling change; no runtime adapter or data migrations depend on the packages.
