# Pods — product operating brief

**Status:** planning baseline, 27 December 2026. Working name Pods; local folder Flock. UI design is not final.

## Product
A local-first engineering control plane which receives a goal through a project Conductor, routes it to one or more persistent Seshes, selects the smallest justified set of agents, maintains context and artifact revisions, and delivers independently verified results that remain understandable after restart. The user owns project data and approval policy. Claude and Codex run via supported native integration; subscription/auth/usage capabilities must be tested.

## User and job
Solo technical founders and small teams managing several repositories and AI coding sessions. When returning to a feature or reporting a bug, recover intent, relevant decisions, changed code, previous attempts and tests; route work safely; verify actual behavior and preserve new learning. Reduce correction loops, wrong-repo edits, lost context, false completion, regression recurrence and wasted model usage. No quantified productivity claim until matched trials.

## Core journeys
1. Register a local repo with canonical root, read project instructions, configure allowed run profiles; retain stable project identity.
2. Tell project Conductor a goal; classify, retrieve relevant context, attach to existing Sesh or create new with explanation; approve material scope changes.
3. Execute a frozen contract with assigned owner(s), scoped worktree and bounded policy; stream events and save durable artifacts/attempts.
4. QA independently verifies pinned candidate from exact evidence; failed check routes back to owner, recheck, escalate after cap, approve release separately.
5. Reopen after hours/days; present actual state, blockers, worktree and latest receipt; reuse approved memory and regression fixtures.
6. Later UI: project-first dark shell; Conductor and active Seshes; Conversation/Plan/Team/Artifacts/Checks/Settings; optional multi-tab right workbench for design, live build, evidence, files, logs, feedback. UI is deferred and may change.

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

---

# Product UI — v0.1 DRAFT (2026-12-28, awaiting approval)

Appended to the operating brief above, which is unchanged. UI copy says **Session**; backend identifiers stay `sesh` (pending D-1 in EXECUTION.md).

**Platform:** a Mac desktop app (Apple silicon first), dark only, local only. Detail for every screen is in `Docs/design/DESIGN.md`.

## Personas and jobs
| ID | Persona | Job to be done |
| --- | --- | --- |
| P-1 | Solo technical founder, several repos and agent sessions | Hand over a goal, step away, come back to a truthful state and only the decisions that need me |
| P-2 | Member of a small team | See who owns what and what was actually proven, without reading transcripts |

**Core value:** a goal becomes a verified, approved change, and it is still understandable after a restart. Agent count and chat are not the value.

## User stories
| ID | Story | Expected outcome |
| --- | --- | --- |
| US-01 | As P-1 I register a local repo | Stable identity; wrong or duplicate folder refused |
| US-02 | I state a goal and see where it goes and why | Added to a Session or a new one, with my confirmation |
| US-03 | I approve scope and checks before work | Approval bound to an exact revision |
| US-04 | I watch work and can stop it | Real activity; stop is confirmed, not assumed |
| US-05 | I see what failed and who is repairing it | Evidence, owner, attempt count, escalation |
| US-06 | I release only what was proven | Gate blocks on failed, missing or stale evidence |
| US-07 | I reopen days later | State, blockers, worktree, last receipt |
| US-08 | I see all work and pending decisions | Board and inbox |
| US-09 | I give feedback on an exact thing | Routed to its owner with build and location |
| US-10 | I shape agents, skills and memory | Editable, versioned, scoped |

## Flow inventory and priority
Screens refer to DESIGN.md section 7 (F1.1 … F6.5). Backend: **Ready** = callable through the CLI today; **Partial**; **None**.

| ID | Flow | Pri | Stories | Screens | Backend today |
| --- | --- | --- | --- | --- | --- |
| UF-01 | Register project | P0 | US-01 | F1.1–1.3 | Ready |
| UF-02 | Goal → routing → Session | P0 | US-02 | F2.3 | Partial: Sesh and goal commands exist; Conductor logic is built but not exposed |
| UF-03 | Review and approve contract and checks | P0 | US-03 | F3.2, F3.4 | Ready |
| UF-04 | Execute, observe, stop | P0 | US-04 | F3.1, F3.6, F3.7 | None usable: `run.start` refuses; native gate B2-10 blocked |
| UF-05 | Verify, fail, repair, recheck | P0 | US-05 | F3.4, F4.3–4.4 | Ready for trusted fixtures only |
| UF-06 | Release decision | P0 | US-06 | F6.1 | Ready |
| UF-07 | Return and recover state | P0 | US-07 | F2.1, F2.2 | Partial: lists, events, `runtime.status` |
| UF-08 | Read documents, diffs, evidence | P0 | US-03, 05, 06 | F4.1–4.2 | Partial: artifacts yes, diff query none |
| UF-09 | Session board | P1 | US-08 | F2.2 | Partial |
| UF-10 | Decisions inbox | P1 | US-08 | F6.2 | None (B5-04) |
| UF-11 | Talk to agents, @mention, comment on a section | P1 | US-04, 09 | F3.1, F4.7 | None: no message record exists |
| UF-12 | Branches, runs, settings | P1 | US-07 | F2.5–2.6, F6.3–6.4 | Partial |
| UF-13 | Live preview, compare, visual feedback | P2 | US-09 | F4.5–4.7 | None (B6-01, B6-02) |
| UF-14 | Memory and instructions | P2 | US-10 | F2.7, F3.5 | None (B5-05 to B5-07) |
| UF-15 | Agents, skills, tools | P2 | US-10 | F5.1–5.6 | None: no agent registry |
| UF-16 | Saved test journeys | P2 | US-05 | F4.3 | None (B6-03) |
| UF-17 | Usage and performance analytics | P3 | US-10 | F5.2, F5.5 | None (B5-09) |

## Why this order
H/M/L. "Uncertainty" covers technical and UX.

| Flow group | Value | Frequency | Complexity | Uncertainty | Rework risk | Unlocks others |
| --- | --- | --- | --- | --- | --- | --- |
| UF-01, 07 | H | M | L | L | L | All |
| UF-02, 03, 08 | H | H | M | M | M | 04–06 |
| UF-05, 06 | H | H | M | L | M | Trust in everything |
| UF-04 | H | H | H | **H** | **H** | 10, 11 |
| UF-09–12 | M | H | M | M | M | — |
| UF-13–16 | M | M | H | H | M | — |
| UF-17 | L | L | M | M | L | — |

**Minimum complete journey:** UF-01 → 02 → 03 → 04 → 05 → 06 → 07, for one project, one Session, one implementer and one independent checker, with read-only documents and diffs (UF-08).

**Preserve:** existing CLI behaviour and error codes; gates that a score cannot override; separate spec and release approval; no production effects; local only.
