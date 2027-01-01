# Pods — product operating brief

**Status:** planning baseline, 27 December 2026. Working name Pods; local folder Flock. UI design uses the Claude pods-ui handoff as phase-reviewed reference; ADR-011 authorizes isolated early UI work.

## Product
A local-first engineering control plane which receives a goal through a project Conductor, routes it to one or more persistent Seshes, selects the smallest justified set of agents, maintains context and artifact revisions, and delivers independently verified results that remain understandable after restart. The user owns project data and approval policy. Claude and Codex run via supported native integration; subscription/auth/usage capabilities must be tested.

## User and job
Solo technical founders and small teams managing several repositories and AI coding sessions. When returning to a feature or reporting a bug, recover intent, relevant decisions, changed code, previous attempts and tests; route work safely; verify actual behavior and preserve new learning. Reduce correction loops, wrong-repo edits, lost context, false completion, regression recurrence and wasted model usage. No quantified productivity claim until matched trials.

## Core journeys
1. Register a local repo with canonical root, read project instructions, configure allowed run profiles; retain stable project identity.
2. Tell the project Conductor a goal; it sizes the work, has it specified where the size calls for a specification, derives the tickets from that specification, creates the Seshes and staffs them, and stops once with one summary to approve. Approve all of it or one ticket at a time; approve material scope changes. See ADR-025.
3. Execute a frozen contract with assigned owner(s), scoped worktree and bounded policy; stream events and save durable artifacts/attempts.
4. QA independently verifies pinned candidate from exact evidence; failed check routes back to owner, recheck, escalate after cap, approve release separately.
5. Reopen after hours/days; present actual state, blockers, worktree and latest receipt; reuse approved memory and regression fixtures.
6. Ask the Conductor what is happening — in the dock about the whole project, or inside a Sesh about the agents working in it. One Conductor, one memory; it answers from records and says plainly where it cannot see.
7. Later UI: project-first dark shell; Conductor and active Seshes; Conversation/Plan/Team/Artifacts/Checks/Settings; optional multi-tab right workbench for design, live build, evidence, files, logs, feedback. UI is staged under ADR-011 and may change only through phase review.

## Scope / priority
- P0 backend: project identity; Sesh/goal state; contract and artifact versioning; durable execution and provider adapter; ownership and worktree; approval, evidence, score and mandatory gates; CLI/headless local demo; crash recovery; feedback/bug records and docs.
- P1: richer PM/design/engineering/QA graph; context pack retrieval and Funes, OpenSpec, reusable test bench, quality/cost measurements, local run profiles across project types and browser preview bridge.
- P2: rich UI, advanced native/remote adapters, cross-project approved knowledge, adaptive routing and tested reversible harness improvement, wider scale. UI-0–UI-2 may start on disposable fixtures under ADR-011; UI-3 onward requires B4 acceptance and phase approval. P1 backend retains its own gates.
- Out: full IDE rewrite, cloud sync/default telemetry, automatic production deployment, generic coworker marketplace, parallel writers in same checkout, new inner model tool loop, second scheduler for same run, unapproved auth or quota workaround.

## Quality
Feature evidence coverage computed from approved weighted criteria; no missing/stale/skipped/failed points, no rubric means unmeasured. Mandatory gate independent of score. Sesh health is observed counts, not inferred progress. Harness effectiveness measured with matched historical fixtures/control baseline and actual reported usage. User feedback is a traceable issue with expected/actual, exact build and owner.

## Nonfunctional
macOS local first; local data only, no public listeners; crash recovery and idempotent managed effects; stable IDs, offline access to records, migrations/backups, scoped permissions, audit provenance and no secret logging. Use fixture app, not production, as initial target. Actual release/deploy requires explicit user action.
## Canonical references
Docs/Pods complete product PRD/Pods complete product PRD.md; Docs/Open-Source-Execution-Plan.md; Docs/Pods-Core-Features-and-Implementation.md; Docs/engineering/ROADMAP.md. Latest approved ADR wins on technical choice; earlier Claude proposals and analysis remain evidence, not mandate.

UI-specific user stories and acceptance: [pods-ui/PRODUCT.md](Docs/design/pods-ui/PRODUCT.md), [phased execution](Docs/design/pods-ui/EXECUTION.md). The engineering product brief remains canonical for safety and backend scope.
