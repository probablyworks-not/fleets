# Headless Flock CLI

Use Node 24.4.1 and pnpm 10.14.0 from the workspace root. Initialize a dedicated private state directory, then pass one JSON object per command.

```sh
STATE="$(mktemp -d /private/tmp/flock-state.XXXXXX)"
pnpm --silent cli "$STATE" init
pnpm --silent cli "$STATE" project.register '{"root":"/absolute/canonical/repository"}'
pnpm --silent cli --help
pnpm --silent demo
```

The CLI exits after each command. On success it emits `{"ok":true,"result":...}` on stdout. Known command errors emit `{"ok":false,"error":{"code":...,"message":...}}` on stderr and exit 2. Unexpected errors exit 1. The supported launcher excludes Node's experimental warning from the JSON interface. SQLite remains experimental on the pinned Node baseline.

| Operation                                  | Request fields                                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `project.register`                         | `root`                                                                                                                             |
| `project.get`, `project.inspect`           | `projectId`; inspect also takes `root` and optional `requireClean`                                                                 |
| `conductor.propose`                        | `projectId`, `idempotencyKey`, `intent`, optional `examples`, `exclusions`, `title`, `correlationId`, `ttlSeconds`                 |
| `conductor.get`                            | `projectId`, `proposalId`                                                                                                          |
| `conductor.confirm`                        | `projectId`, `proposalId`, `digest`, `idempotencyKey`, `decision` as `confirm` or `cancel`, optional `correlationId`               |
| `sesh.register`                            | `projectId`, `title`, `idempotencyKey`, optional `correlationId`                                                                   |
| `sesh.cancel`, `sesh.reopen`               | `projectId`, `seshId`, `expectedVersion`, `idempotencyKey`, optional `correlationId`                                               |
| `sesh.get`, `goal.list`                    | `projectId`, `seshId`; goal list accepts optional `afterId` and `limit`                                                            |
| `sesh.list`                                | `projectId`, optional `afterId` and `limit`                                                                                        |
| `goal.add`, `goal.revise`                  | `projectId`, `seshId`, `intent`, optional `examples` and `exclusions`; revise also takes `goalId` and `expectedRevision`           |
| `goal.history`                             | `projectId`, `seshId`, `goalId`, optional `afterRevision` and `limit`                                                              |
| `plan.propose`                             | `projectId`, `seshId`, `expectedRevision`, `contract` with `scope` and `tasks`                                                     |
| `plan.get`, `plan.ready`                   | `projectId`, `seshId`; get takes `revision`; ready takes `planRevision` and `tasks` observations                                   |
| `artifact.put`, `artifact.put-file`        | `projectId`, `seshId`, `artifactId`, `expectedRevision`, `kind`, plus `text` or repository-relative `path` respectively            |
| `artifact.open`, `artifact.list`           | `projectId`, `seshId`; open takes `artifactId` and `revision` and returns `bytesBase64`; list takes optional `afterId` and `limit` |
| `acceptance.propose`, `acceptance.get`     | `projectId`, `seshId`, `planRevision`, `taskId`; propose takes `expectedRevision` and `criteria`; get takes `revision`             |
| `acceptance.decide`, `acceptance.required` | `projectId`, `seshId`, `planRevision`, `taskId`, `revision`, `digest`; decide also takes `decision` as `approved` or `declined`    |
| `event.list`, `event.pending`              | `projectId`, optional `limit`; event list also takes optional `afterSequence`                                                      |
| `event.acknowledge`, `event.project`       | `projectId`, `eventId`                                                                                                             |
| `projection.get`                           | `projectId`, `seshId`                                                                                                              |

For nested request examples, see [the fixture demo](src/demo.ts). The trusted local state owner is the CLI operator. Actor IDs are derived from the current OS user. An explicit decision approves an acceptance contract revision. Task readiness and contract approval do not schedule a run.

## B4 local verification workflow (candidate API v0)

All task commands below require `projectId`, `seshId`, `planRevision` and `taskId`. An immutable artifact reference is `{artifactId,revision,digest}`. Candidate/check/draft outputs are immutable Sesh artifacts. The current registered checkout and current goal/plan are validated before changing evidence.

| Command              | Additional fields                                                                                                                                           | Result                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| candidate.capture    | artifactId, expectedRevision                                                                                                                                | Captured candidate artifact                                                                                                          |
| check.freeze         | artifactId, expectedRevision, trustedFixture: true, verifierRoot, entry, paths, expectedTests, timeoutMs; optional baseline with candidate ref and failures | Frozen verifier definition, current Node executable pinned                                                                           |
| verification.run     | candidate ref, criterionId, trustedFixture: true                                                                                                            | Actual receipt; requires approved current acceptance                                                                                 |
| verification.history | none                                                                                                                                                        | Historical task receipts, including superseded plans                                                                                 |
| verification.events  | optional afterSequence, limit (1–200)                                                                                                                       | Scoped events and nextSequence/hasMore                                                                                               |
| verification.gate    | candidate ref                                                                                                                                               | Current clean fixture gate and separate release readiness                                                                            |
| repair.request       | failureReceipt                                                                                                                                              | Owner from approved plan task; bounded handoff (no provider dispatch)                                                                |
| feedback.open        | failureReceipt, expected, actual, reproduction                                                                                                              | Goal/task-linked issue                                                                                                               |
| feedback.close       | issueId, passingReceipt                                                                                                                                     | Regression closure event ID                                                                                                          |
| release.decide       | candidate ref, gateDigest, decision                                                                                                                         | Separate exact evidence decision; fixture-only, no deployment                                                                        |
| docs.propose         | candidate ref, artifactId, expectedRevision                                                                                                                 | Draft artifact; contains receipts, issues, gate/decision state or explicit blocker                                                   |
| runtime.status       | projectId only                                                                                                                                              | Redacted counts of unresolved runs/actions/attempts/approvals/leases; native dispatch unavailable, account unverified, quota unknown |
| run.get              | projectId and runId                                                                                                                                         | Scoped durable B2 checkpoint summary                                                                                                 |
| run.start            | task scope                                                                                                                                                  | Typed invalid_state while native dispatch is not activated                                                                           |

Existing event.list remains the B1 command-journal cursor. The independent B3 verification.events stream scans project-local ledger rows, returns only the requested task's events, and advances nextSequence past scanned rows even when no matching event appears. Continue while hasMore is true. Cursors are not interchangeable.

Workflow: register project → Sesh/goal/plan → candidate.capture and check.freeze → acceptance.propose and acceptance.decide → verification.run → repair/feedback as needed → new captured candidate and actual check → verification.gate → release.decide → docs.propose. Native agent scheduling/dispatch remains disabled; this does not claim a live end-to-end provider workflow. The user is the trusted OS operator; distinct approval operations do not establish independent human identity. Only acknowledged trusted fixtures with separately located manifest-pinned checks can run, and untrusted code is not sandboxed. Unsettled runtime state blocks new checks and release. The gate refuses dirty/current mismatch and changed protected bytes. Docs drafts never overwrite source docs.

### Read-only native capability discovery

`runtime.capabilities` takes `projectId`, `origin` (explicit IPv4 loopback T3 port), and `environmentId` (exact isolated T3 environment). Set `FLOCK_T3_MCP_BEARER` and `FLOCK_T3_RPC_BEARER` in the local environment using scoped short-lived read-only sessions; never pass bearer values in JSON or command-line arguments. This operation reads T3's pinned provider capabilities, subscription classification, supervised mode and model list; it does not request a provider turn, claim quota/account identity, or enable native dispatch. Missing sessions are refused, wrong origin or environment fails closed. A successful capability read is not a successful provider task. `run.start` remains unavailable until native orchestration and approval/ownership composition are verified.
