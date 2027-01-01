# Proposed backend architecture

TypeScript local modular monolith with boundary interfaces; avoid microservices. Exact Node/package manager/SQLite library/validation/test tool versions selected and locked in B0. Proposed workspace: packages/domain (pure types/invariants), packages/store (SQLite migrations/repos/events/artifact index), packages/runtime (agent adapter + one workflow adapter + policy), packages/verification (checks/receipts/gates), packages/integrations (Git, run profiles, approved context adapters), apps/cli (local commands), apps/local-api (transport later if needed), tests/fixtures, tests/integration, tests/faults. Names are proposed until B0-09. Do not create packages for hypothetical future functionality.

## Authority boundaries
| Component | Authority | Not allowed |
| --- | --- | --- |
| Pods domain/store | Project, Sesh, goals/plans, contracts, task revisions, policies, approvals, evidence, link to provider IDs | direct writes to upstream DB or transcript |
| Selected workflow engine | Scheduling, durable step/checkpoint, signals/recovery | override product gate or independent acceptance |
| T3/native adapters | Agent thread/process, provider-native tool loops, auth and native permissions | authoritative complete/released state |
| Policy/worktree manager | Scope, resource leases, approved operation identity and action journal | silently expand access, kill unrelated process |
| Verifier | Execute protected checks, capture independent evidence | edit implementation or relax frozen contract |
| Artifacts/memory | Immutable content/ref, approved knowledge, provenance | auto-promote untrusted model or historical text |
| CLI/local API | Validated commands, query projection | arbitrary commands, raw SQL, secrets or UI-owned state |

Dataflow: CLI -> validate project and command/idempotency key -> domain transaction and outbox -> scheduler adapter -> provider adapter/managed action -> normalized event+receipt -> projection -> CLI queries. Durable engines may replay; domain event ID and command key are unique, outbox delivery at least once, idempotent consumers. No claim of exactly-once external side effects. External intent before action; reconcile actual effect after uncertain crash before retry. Cancel stops scheduling, preserves worktree; approval decline/timeout blocks. Human approvals must be scoped/versioned/actor-bound.

## Modules and dependencies
Domain has no T3, network, SQLite imports; store implements repository ports and migration. Runtime depends on ports, not vendor internals. Adapter normalized lifecycle start/resume/interrupt/query/event/permission/usage; distinguish supported/unknown/unavailable. Scheduler external run ID/stage correlation; one owner, no duplicate secondary dispatcher. Verify consumes approved check definitions and immutable candidate, runs allowed fixture commands separately. Build manager owns approved processes and health/cleanup, bind local, no public listener. Context builder uses approved facts + scoped historical evidence; prompt and schema version digests; store hash/citations and omissions. Model proposes plans; code validates graph/authority/budgets and dispatches, never grants permission.

## States (explicit separate dimensions)
- Sesh: draft/planned/active/waiting/paused/blocked/verification/review/accepted/canceled/failed; aggregate from goal/tasks, not provider turn.
- Task revision: proposed/approved/ready/running/implemented/verification/verified/needs_repair/blocked/canceled/failed/stale. Approval is separate record; changing revision invalidates downstream proof.
- Attempt: queued/leased/running/waiting_user/waiting_quota/succeeded/failed/canceled/uncertain; provider thread status is observational.
- Candidate: created/building/healthy/failed/stopped/stale. Verification: pass/fail/not_run/skipped/setup_error/baseline_fail/unknown/stale. Release: blocked/ready/approved/declined/released (actual deployed state only on explicit authorized action + receipt; no deploy in P0).
Guard transitions, reject stale expected revision; record actor, reason, timestamp and causation. Repair count per revision default two; escalate. Explicit scope-change signal adds goal revision rather than mutating approved contract.

## Persistence
SQLite transactions, foreign keys, unique idempotency + event sequence, WAL if selected and tested, migrations backed up and tested; no storing raw high-frequency token streams in all domain events. Artifacts files under explicit app data root, address by digest, atomic write then register/event, orphan cleanup only approved ownership; path traversal/symlink rejection. No source secrets. Failed transactions cannot advance projection. On startup reconcile incomplete intent, worktree/process/provider IDs and leases; expired lease alone does not authorize duplicate action. Persist schema/adapter versions to handle upgrade.

## Conductor runtime (ADR-024, ADR-025)

The Conductor is not a process, a daemon or a session held open. It is rows: an append-only conversation log, a run record with a stage, typed run events, and a situation snapshot recomputed per turn. Each turn is one bounded supervised read-only provider turn in an empty folder that ends; nothing is held between turns, and every turn reassembles its knowledge from durable records — **stateful through storage, not residency**. That is what makes it survive a restart and what makes resting cost nothing.

A run has one stage machine (`sizing → specifying → deriving → staffing → awaiting_approval → running → complete | stopped | failed`) layered over the existing plan, grant and acceptance machinery, which is unchanged. Advancing it is pure code driven from the host's existing heartbeat, never from a window; a declared transition table marks every event `auto` (code advances it, no model call) or `think`, and `auto` is the default so the number of Conductor turns does not grow with the number of agents working. Narration of a run is built from its recorded events, never from model text.

The Conductor reads memory only through the single memory door the one-door test enforces; `packages/runtime` imports no memory and receives an injected assembler instead. Cross-project knowledge is a separate index query returning titles and summaries with no body, readable only by a `conductor` consumer, and that restriction is enforced in the domain rather than in the command layer because worker packs are assembled through the same door.

## Architectural acceptance
No product module imports SDK outside adapters. No UI import in backend. Test in disposable repos and simulated provider in CI. Actual auth/usage/limitations only in explicit live integration runs. Same API/service commands support CLI and later UI; no second implementation.
