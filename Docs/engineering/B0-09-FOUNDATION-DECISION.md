# B0-09 foundation decision

2026-12-28. **Accepted by the user on 2026-12-28.** Owner: Codex tech lead, Flock unborn main. B0-09 is closed and B1-01 may begin.

## Accepted choices

| Boundary | Selection |
| --- | --- |
| Agent execution | Installed T3 v0.1.18 on loopback, using supported local CLI for starts and queries and minimal version-checked RPC for native control and structured events. Discover provider instance and model identifiers from the running build, then use existing native logins in Supervised mode. |
| Scheduler | T3 Workflows alone. Pods owns versioned intent, permission and acceptance records. T3 owns run execution and checkpoints. Use explicit external action intent, identity and reconciliation before retry. |
| Product storage | Node's bundled `node:sqlite` with local SQLite 3.50.2 and content-addressed artifact files in a Pods-owned data root. Keep native and scheduler state separate. Use ordered transactional migrations, foreign keys, an event/outbox journal and tested backup/restore in B1. |
| Toolchain | Node 24.4.1 and pnpm 10.14.0 as the observed B1 baseline, strict TypeScript with Node's test runner. B1-01 locks the compiler, dependencies and scripts after the dependency audit. Node type stripping only checks syntax. |
| Permissions | Default deny for external, destructive and out-of-scope actions. Require loopback, scoped local sessions, Supervised runtime, explicit fixture boundaries and separate read-only verification. Bind approvals to revision and candidate. |
| Layout | `packages/domain`, `packages/store`, `packages/runtime`, `packages/verification`, `packages/integrations`, and `apps/cli` introduced as their tasks need them. Begin with domain/tooling in B1-01. |

## Evidence and limits

- B0-04 independently verified both providers and an offline quota scenario. The inspected upstream release tag points to `54edf6af83e72fefa86c2977afdd762b9075101c`. The installed macOS app reports v0.1.18 and observed `app.asar` SHA-256 is `dfee921beb9efc14c729e2009d294c4693b872e9fab2c63b531517c8e6eef1b7`. Provider identifiers observed in the installed bundle differ from the staged source. The bundle digest identifies the tested artifact; source-to-binary equivalence remains unverified. [Provider evidence](../../spike/providers/B0-04.md)
- B0-05 passed reviewed crash and signal scenarios with one reconciled synthetic effect. B0-06 independently accepted the no-install OpenWorkflow comparison. Preserve OpenWorkflow as an alternative if a future T3 required gate fails. [T3 workflow evidence](../../spike/t3-workflow/B0-05.md), [comparison](../../spike/openworkflow/B0-06.md)
- B0-07 independently verified scope denial, advisory overlap lock, candidate separation and owned-process stop on the shell fixture. Native provider tools still need their own defensive checks under the B2 gate. [Isolation evidence](../../spike/isolation/B0-07.md)
- The Node SQLite smoke check verified foreign-key rejection, transaction commit and rollback, and the expected row after close and reopen in a disposable database. The binding emitted its experimental warning. Migration compatibility and backup/restore require B1-02 proof. [Toolchain baseline](../../spike/toolchain/B0-02.md)
- The Friday/Claw audit supports later narrow verification adaptation with a separate import and regression review. [Friday record](../../imports/OSS-04/RECORD.md), [Claw record](../../imports/OSS-05/RECORD.md)

## Rollout and rollback

B1-01 starts only after acceptance. It establishes a clean install and declared check commands with a locked toolchain. B1-02 proves migrations and restore. B2 uses contract fixtures first, then scoped live smoke and fault rechecks before relying on this runtime. Stop on an unverified bundle/adapter change, permission mismatch, replay integrity failure or inability to reconcile an effect. Preserve stored receipts and any pending worktrees. Disable new dispatch, reconcile active runs, and require a superseding ADR before switching runtimes or schedulers.
