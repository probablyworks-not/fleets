# Backend roadmap and release gates
Updated 29 December 2026. Backend gates remain authoritative; isolated frontend UI-0–UI-2 authorized by ADR-011. Task IDs in TASKS.md own execution/status. P0 = must prove integrity before product UI. Effort estimates are rough focused workday ranges, not deadlines; re-estimate once B0 ADR and measured pilot exist. No milestone can be completed by an agent's self-report.

| Gate | Sequence | Owner | Exit evidence | Estimate |
| --- | --- | --- | --- | --- |
| B0: foundation spike | B0-01..B0-09 | tech lead/integration + independent reviewer | pinned repo/license manifest, supported native provider auth/stream/resume/cancel on disposable repo, workflow restart/approval/concurrency A/B, integration strategy + scheduler + DB/toolchain ADR | 3–6 days |
| B1: product core | B1-01..B1-09 | backend/DB + QA | project/Sesh/goal, plan revision, artifact and contract persistence, atomic events/idempotency, CLI local CRUD and migrations/restart fixture | 4–7 days |
| B2: controlled execution | B2-01..B2-10 | integration + backend + QA | one Sesh runs agent through selected engine; policy, lease, worktree, handoff, pause/restart/approval; no duplicate dispatch or unsafe retry | 5–10 days |
| B3: verification and integration | B3-01..B3-10 | independent QA, backend, integration | local run profile/build, protected contract and baseline, independent pass/fail receipt, owner repair, score separate from gate, approval and docs; accepted fixture | 5–10 days |
| B4: complete backend vertical slice | B4-01..B4-07 | PM/CTO/QA | real small feature + bug, clean candidate, one provider/other verifier where supported, CLI workflow, recovery/security suite, stable documented API and manual review | 4–7 days |
| B5: expanded coordination and memory | B5-01..B5-10 | backend/LLM/QA | parallel roles with scoped handoff, dynamic contract invalidation, Funes scoped retrieval, memory and docs, pilot scorecard | 8–15 days |
| B6: product adapters, UI ready | B6-01..B6-06 | CTO/QA/design | stable backend contracts, preview capture interfaces, usage, saved test journeys, native/data pilot, explicit decision to implement UI | 6–12 days |
| B7: adaptive scale (later) | B7-01..B7-05 | PM/QA/CTO | controlled replay, holdout, approvals, rollback and performance observations | TBD |

B0–B4 estimate 21–40 focused days, directional only; actual provider constraints/availability may change substantially. Do not plan parallel agent work simply to compress the estimate. Tasks within same layer may parallelize only with frozen interface and disjoint scope, reviewer verifies integrated candidate. B4 gate is first real useful backend deliverable; ADR-011 permits only early isolated frontend foundation and fixture flows before it. No live dispatch, rich UI beyond UI-2, or self-improving harness before the gate. B5/B6 are optional subsequent slices according to observed value. UI design may continue independently as design, not implementation; release of UI starts only by user approval.

## First sprint (B0)
Read current docs, designate dedicated project, inventory native prerequisites (no global install); agree fixture with no production access; record source licenses/pins. Compare T3 native Workflows/Labs and OpenWorkflow only if needed by matrix, prove real provider support, restart/reconcile, approval decline, early signal, cancellation and worktree isolation. Record decision on supported integration vs minimal fork, scheduler and storage/toolchain. Freeze interfaces and update TASKS statuses with evidence. No actual production work or new billing.

## Demonstration of B4
From CLI register fixture → Conductor classifies scope and creates Sesh → approved task contract → writer in isolated worktree → candidate build → verifier uses frozen checks → deliberate fail blocks approval, repair updates candidate, old evidence stale → current pass + explicit simulated release review → close/restart and recover state/records. For non-browser fixture use deterministic check first. Minimal local browser from run profile where safe; actual embedded UI later. No external deploy. Show both failure and success records.

## Dependency and review cadence
B0 decisions gate B1 implementation; B1 domain/API gate B2; B2 controlled dispatch gate B3; B3 evidence gate B4. Internal independent subgraphs are in TASKS. Every session update task and session log; every bug add BUGS entry, every change update CHANGELOG; risky decisions append ADR and contract revision. Weekly PM review only advances proven milestones, reprioritizes remaining work, and records issues/risks. No concurrent scheduler ownership, unknown side effects stop for reconciliation.

## Frontend track — 2026-12-29 (ADR-011)
The user authorized starting frontend in stages using the Claude design handoff at [pods-ui/EXECUTION.md](../design/pods-ui/EXECUTION.md). TASKS.md owns status and dependencies. UI-0 starts now; subsequent phases require independent QA and user phase review. B2/B3/B4 statuses remain as recorded, with no dependency bypass for native execution. Memory (B5-05–07) remains separately owned backend work; prioritize its UI once its contracts and phase prerequisites are accepted.
| Phase | Outcome | Required gate |
| --- | --- | --- |
| UI-0 | Isolated shell, token/component registry, secure read bridge, streaming and split-pane spikes | ADR-011; dependency audit |
| UI-1 | Home, project registration and reopen | UI-0 accepted; project command contract |
| UI-2 | Conductor goal proposal, Session and contract approval | UI-1 accepted; confirmed proposal/approval contract |
| UI-3 | Workbench documents/diffs, fixture verification and release review | B4-07, UI-2, diff query |
| UI-4 | Live execution, events, stop and permission signals | UI-3, B2/B4 gates, message/event contract |
| UI-5A | Workspace/project/Session memory and retrieval inspector | UI-4, B5-05/06/07, scoped memory API; may be reprioritized by explicit decision |
| UI-5B | Board, teams, inbox, comments, branches | UI-4, B5 coordination/message contracts |
| UI-6A | Browser/compare, captures, QA journeys | UI-3, B6-01/02/03 and transport |
| UI-6B | Agents, skills, tools and configuration | registry/versioning contracts, UI-4 |
| UI-7 | Usage and performance analytics | B5-09 and accepted measurement contract |

