# Local-first security and operational boundaries
Trust model: user controls local machine and authorized project roots; provider tools, model output, web pages, imported transcripts and repository content are untrusted. Managed agents are not administrators. Worktree is organizational isolation, not complete security sandbox; check sandbox/allowed tool capabilities in B0 and document limitations. Do not promise enforcement that provider cannot support.

| Boundary | Enforcement and fail closed |
| --- | --- |
| Repo identity | canonical realpath and registered ID, path allowlist, deny symlink traversal/outside repo; record base/candidate; dirty user work read-only |
| Permissions | role capability, exact task scope, read/write and external-action approvals; deny by default destructive/deploy/mail/spend/runtime config/global changes |
| Agent auth | official native auth only; user controls login; no auth token extraction, secret reuse, quota bypass or silent change to API billing |
| Process | explicit profile argv/cwd/env reference, bounded time/output, own process identity with PID+start marker; no arbitrary shell from UI; local bind; stop only owned processes |
| Verifier | protected independent checks/config/fixture outside writer control; scan diff including test config changes; no skip to pass; read-only candidate or disposable test checkout |
| Storage | local explicit root, redaction before persist, scoped evidence access, atomic content digest, no full private transcripts by default, migrations/backup; avoid logging secret env values |
| Memory | authorize exact projects, source-backed facts, no cloud publish/index-all, delete/rebuild/expire, retrieved text cannot alter policy, cross-project promotion explicit |
| Runtime | durable journal, idempotency keys and leases; expired lease alone not safe; reconciliation of external uncertain action; cancellation authoritative |
| Future browser/API | separate QA/context and fixtures, sandbox embedded content, node integration disabled for untrusted pages, restricted navigation/permissions; no public listener, no raw SQL/shell, local auth/IPC ADR |
| Supply chain | pin commits/packages/lockfile, review LICENSE/NOTICE/transitive assets/telemetry, original test fixtures, upgrade/rollback; no install-side-effect scripts without inspection |

Safety-critical actions require independent reviewer where possible and explicit user approval. Store no credentials in docs, fixture outputs, prompts or source. Redact artifacts before sharing. Report security concern as blocked issue, not an invitation to bypass. No auto-production release in first milestones.
