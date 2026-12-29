# Open-source execution plan — AI engineering workspace

**Revision — 27 December 2026 (preview, QA and scoring):** A shared product workbench is a P0 requirement, with versioned design/build views and independent verification in the first vertical slice. A score summarizes verified evidence; it never overrides a failed or missing mandatory check. T3 remains the intended foundation, but integration versus a minimal controlled fork and durable scheduler are decisions for the foundation spike. These are proposals, not implemented runtime features. The V3 HTML is an illustrative state-machine prototype. See [Core Features and Implementation](Pods-Core-Features-and-Implementation.md) for the detailed contract and scope. Where an earlier technical recommendation conflicts, this revision and the updated open-source execution plan govern.

**Working product name:** Pods (provisional)  
**Date:** 27 December 2026  
**Status:** Proposed technical execution plan; integration decisions subject to the foundation spike  
**Scope:** A local-first desktop application for managing AI-driven engineering projects, not a replacement coding model or a rewrite of the existing token observer.

## 1. Product objective

Build an engineering workspace where the user communicates with a project-level **Conductor**, which understands the project, allocates goals to existing or new **Sessions**, and manages agents, plans, artifacts, verification, and learning. A session is a goal-oriented operating unit, not necessarily a single chat. It may contain one agent or several agents, running sequentially or in parallel. The user can inspect and intervene at every important point.

The differentiator is not agent count. It is correct intent, persistent context, controlled coordination, visible progress, reproducible checks, and trustworthy completion. Use open-source infrastructure to avoid rebuilding commodity functionality; own the product policy and experience that make these pieces work together.

### Principles

- Local-first, bring-your-own supported coding-provider credentials/subscriptions; no credential extraction or unofficial authentication bypass.
- One project identity, one owner of execution scheduling, one authoritative task contract, one authoritative agent execution runtime.
- A session may use one agent, multiple role-specific agents, deterministic tools, or a combination; no mandatory multi-agent ceremony.
- Initial clarification at intake; later questions only for material blockers, hazardous actions, or a changed requirement.
- Agents do not declare success without independent evidence appropriate to the task.
- Preserve user control, native provider permissions, existing project instructions, and worktree isolation.
- Keep the current Claude transcript observer read-only and dependency-free; the new product is a separate application/repository.

## 2. Architecture decision

| Layer | Recommended foundation | Approach |
|---|---|---|
| Desktop shell | T3 Code desktop (verify pinned revision) | Prefer supported integration; minimal controlled fork only if necessary after spike; original branding |
| Frontend | T3 React client + existing functional components | Redesign the product shell; own design tokens and domain components |
| Agent execution | T3 server, provider adapters and contracts | Reuse existing agent lifecycles, streaming, permissions, tools, worktrees |
| Durable execution | T3 Workflows (Effect) initially; OpenWorkflow as evaluated alternative | Implement one execution boundary; choose after foundation spike |
| Conductor and session model | Own | Build core product intelligence and state |
| Agent collaboration | T3 delegation; selected Friday patterns | Adapt coordination without introducing a second agent manager |
| Historical memory | Hugging Face Funes | Integrate local CLI/MCP as a separate process |
| Approved project knowledge and session context | Own | Versioned decisions, rules, provenance and context assembly |
| Specifications | OpenSpec | Integrate CLI/schema and adapt templates |
| Verification | Selected Claw Orchestrator and Friday modules | Adapt independent checks, baseline comparisons and proof records |
| Web QA | Playwright | Depend on library/test runner |
| Native QA | MobileBuildMCP | Invoke CLI/MCP where applicable |
| Cost/usage | T3 provider usage + existing transcript observer | Read-only adapter, deduplication and provenance |

### Logical architecture

- **Frontend:** custom project/session navigation, Conductor, conversation and artifacts; T3 client runtime subscribes to server events.
- **Product domain:** project and session records, goals, task dependencies, roles, contracts, approvals, artifact references, memory policies and verification decisions.
- **Execution boundary:** starts, queries, signals, pauses, resumes or cancels a durable run; supplies events and stable external IDs. Only the chosen workflow engine implements this boundary in production.
- **T3 agent runtime:** owns agent processes, native threads, provider capabilities, approvals, Git and code checkpointing. An engine task points to a T3 thread/run rather than spawning a second unmanaged provider process.
- **Tool adapters:** Funes, OpenSpec, Playwright, MobileBuildMCP, deterministic scripts; verification is an independently controlled task, not a self-assessment by the worker.
- **Persistence:** use the T3 local store for T3 state; a dedicated versioned product schema for project/session domain state. Store durable run state in the selected workflow engine. Artifacts reference immutable revisions/digests. Do not directly write upstream-owned tables from product code.

### Build strategy

Pin T3 in a separate Pods repository and test supported integration first. If a minimal controlled fork is necessary, record why in an ADR and confine changes to custom namespaces/packages plus small upstream seams. Do not edit the transcript observer to build Pods. Preserve T3's existing tests, typed RPC, runtime and permission semantics. Maintain an upstream integration branch and a vendor manifest recording commit, license, modified modules, regression tests and local owners. Do not copy entire overlapping applications into the fork.

## 3. Open-source sourcing register

Links below are upstream inspection entry points, not a claim of drop-in compatibility. Re-check file paths at the pinned revision and retain required license/NOTICE files. MIT/Apache-2.0 license indications reflect the repositories inspected during the preceding research; transitive packages, assets, branding, hosted features and model/service terms need a separate audit.

| Project | Repo / license | Reuse strategy | Do not import |
|---|---|---|---|
| T3 Code | [pingdotgg/t3code](https://github.com/pingdotgg/t3code) · MIT | Use server/client/runtime via supported integration; minimal fork only if justified | T3 branding or unrelated hosted-service features |
| Claude Code | [anthropics/claude-code](https://github.com/anthropics/claude-code) | Supported installed CLI/SDK through T3 | Proprietary engine implementation, credential extraction |
| Codex | [openai/codex](https://github.com/openai/codex) | Supported CLI/app-server through T3 | A second independent process manager |
| OpenWorkflow | [openworkflowdev/openworkflow](https://github.com/openworkflowdev/openworkflow) · Apache-2.0 | SDK if selected after spike; evaluate separate worker mode | Duplicate scheduling for same task |
| Funes | [huggingface/funes](https://github.com/huggingface/funes) · Apache-2.0 | Rust binary via local CLI/MCP | Cloud publishing by default or global hooks without consent |
| Friday | [splashxmoon/friday-code](https://github.com/splashxmoon/friday-code) · MIT | Adapt selected pure logic and evidence patterns | Entire Friday frontend/server/session store |
| Claw Orchestrator | [Enderfga/claw-orchestrator](https://github.com/Enderfga/claw-orchestrator) · MIT | Adapt acceptance contracts and verification | Duplicate agent runtime/orchestrator |
| OpenSpec | [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) · MIT | CLI, custom artifact schema and templates | Mandatory planning overhead for every trivial task |
| Playwright | [microsoft/playwright](https://github.com/microsoft/playwright) · Apache-2.0 | npm library and test runner | Forking browser internals |
| MobileBuildMCP | [getsentry/MobileBuildMCP](https://github.com/getsentry/MobileBuildMCP) · MIT | CLI/MCP adapter for Apple platform projects | Native platform tooling rewrites |

### T3 reuse map

| Upstream path | Reuse or extend |
|---|---|
| [apps/desktop](https://github.com/pingdotgg/t3code/tree/main/apps/desktop) | Electron lifecycle, packaging, platform bridge; own identity and appearance |
| [apps/web](https://github.com/pingdotgg/t3code/tree/main/apps/web) | React client, composer, chat rendering, panels; replace top-level navigation/layout |
| [packages/client-runtime](https://github.com/pingdotgg/t3code/tree/main/packages/client-runtime) | Connection, subscriptions, domain state, reconnect logic |
| [packages/contracts](https://github.com/pingdotgg/t3code/tree/main/packages/contracts) | Typed wire protocol; add product-specific schemas |
| [apps/server/src/orchestration-v2](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/orchestration-v2) | ThreadManagementService, ProviderSessionManager, ProviderSwitchService, ContextHandoffService, EventStore, EffectWorker, CheckpointRollbackService, UsageLimitRecoveryWorker |
| [Adapters](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/orchestration-v2/Adapters) | ClaudeAdapter, CodexAdapter and provider-specific capability handling |
| [apps/server/src/workflows](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/workflows) | WorkflowEngine, WorkflowAgents, workflowAgent, WorkflowStore; native durable agent steps, signals and approvals |
| [apps/server/src/provider](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/provider) | Provider setup, model metadata, auth and reported usage limits |

Read the [T3 architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md), [workflow documentation](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md) and [subagent documentation](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md) before changing these boundaries. The inspected T3 workflow implementation imports Effect's workflow engine; it is not an OpenWorkflow wrapper.

## 4. Durable execution: T3 vs OpenWorkflow

| Dimension | T3 Workflows | OpenWorkflow |
|---|---|---|
| Agent startup/continuation | Native T3 agent threads | Adapter must persist T3 thread/run IDs and reconcile their events |
| Human approval | Native question/answer experience | Durable signals; own approval UI and buffering |
| Restart | Checkpointed workflow steps, agent-aware recovery | DB leases, heartbeats, replay of completed steps; interrupted steps can retry |
| Concurrency | Workflow caps and step pools; linked agent environments | Worker concurrency and DB coordination, PostgreSQL option |
| Signal timing | Buffered workflow-channel signals documented | Signals to currently waiting workflows; early delivery must be handled explicitly |
| Retry | Different handling for code and agent failures | Configurable step/workflow retry policy and deadlines |
| Fit | Local coding-centric MVP | Independent deterministic jobs and distributed workloads |
| Cost of integration | Lower | Higher; provider orchestration adapter and extra worker lifecycle |

**Recommendation:** Default to T3 Workflows for the first integration spike and v1 unless OpenWorkflow clearly wins the dynamic-session/recovery tests. OpenWorkflow is a credible long-term execution engine if data engineering, cross-machine jobs and provider independence become central. Keep the product-facing execution interface independent of Effect/OpenWorkflow; do not make two engines run the same step or maintain conflicting completion state.

[OpenWorkflow architecture](https://github.com/openworkflowdev/openworkflow/blob/main/ARCHITECTURE.md) · [T3 workflow engine source](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/workflows/WorkflowEngine.ts)

### Foundation A/B spike (no production rollout until passed)

Use the same disposable repo, fixture tasks, provider configuration and versioned task contracts for both engines.

| Test | Pass requirement |
|---|---|
| Dispatch Claude + Codex | Two independent threads, visible results and correct parent references |
| Cross-agent handoff | Structured output reaches the recipient; no full-transcript duplication by default |
| Restart mid-task | Completed steps not repeated; active work reconciled; no duplicate commits or process launches |
| Human approval across restart | Wait persists and only authorized answer advances work; early signal not lost |
| Dynamic goal revision | Existing session stays coherent, new dependencies captured; stale plan cannot silently ship |
| Cancel/pause | No orphan execution or unreported side effects; exact provider limitations surfaced |
| Quota exhaustion | State becomes blocked, usage shown; authorized supported alternate provider receives handoff |
| Long batch | Bounded concurrency, retries, durable cursor; no duplicated publication |

Record wall time, recovery failures, integration LOC and test/maintenance complexity. Choose one engine based on evidence. Neither engine makes external side effects exactly-once automatically. Use stable idempotency keys and reconciliation for commits, deployment and publication.

## 5. Frontend and component-library strategy

### Screen hierarchy

1. **Global:** projects, project switcher, settings, command palette.
2. **Inside project:** show all active sessions first, with status and blockers; project Conductor is the primary intake. The Conductor can create a session or attach a new goal to an existing session with a visible rationale.
3. **Inside session:** left navigation scoped to the project; central Conversation, Plan, Team, Artifacts, Checks and Settings views. Conversation includes agent identity, model, role, tool actions and handoffs. Plan belongs in the center, not a redundant fixed right panel.
4. **Right pane:** optional multi-tab workbench for PRD, contract, approved design, pinned build preview, compare, feedback, code diff, QA evidence and logs. Open artifacts independently; close/collapse without losing Sesh state. Plan and Team remain in center.
5. **Terminal and diff/preview panels:** reuse T3 where useful; expose raw diagnostics without forcing users out of the session.

Use a dark-first original visual system. T3's layout and Friday's interactions are references; keep the user's project-first, session-first product model and own branding. Avoid a decorative dashboard shell or copying unrelated proprietary UI assets.

### Reuse existing components before building new ones

[T3 components](https://github.com/pingdotgg/t3code/tree/main/apps/web/src/components): `ChatView.tsx`, `ChatMarkdown.tsx`, `ComposerPromptEditorTiptap.tsx`, `DiffPanel.tsx`, `RightPanelTabs.tsx`, `ThreadTerminalDrawer.tsx`, `CommandPalette.tsx`, `BranchPicker.tsx`, provider settings, and `files/FileExplorerPane.tsx`, `files/FilePreviewPanel.tsx`.

| UI dependency | Approach |
|---|---|
| [Base UI](https://github.com/mui/base-ui) | Retain T3's accessible primitives for menus, dialogs, tabs, inputs and popovers |
| [Tailwind CSS](https://tailwindcss.com/) | Retain existing styling/toolchain; central tokens and component variants |
| [Lucide](https://lucide.dev/) | Consistent icons; no competing icon systems |
| [Tiptap](https://tiptap.dev/) | Reuse T3 composer and rich-text infrastructure |
| [shadcn/ui](https://ui.shadcn.com/) | Source inspiration and selectively adapt compatible components; do not install a competing theme |
| [Motion](https://motion.dev/) | Evaluate for transitions only where existing CSS is insufficient |
| [React Flow](https://reactflow.dev/) | Evaluate for complex dependency visualization; start with a simple accessible plan list |
| [Storybook](https://storybook.js.org/) | Component catalog and edge-state examples; evaluate fit with existing T3 build tooling |

### Workbench integration

The selected project opens its Conductor and active Seshes. The selected Sesh has Conversation, Plan, Team, Artifacts, Checks and Settings in the middle. The optional, collapsible/resizable right workbench contains multi-tab open files, design, preview, diff, terminal/log and evidence; it is not another Plan or Team rail.

- **Design:** interactive reference versions, approved states and component examples. Approval references exact revision.
- **Running application:** approved local run profile starts correct checkout; show candidate build ID, health, viewport and disconnect/start error. Native apps use native screenshot/accessibility/test adapters; backend/data tasks use API and structured result viewer.
- **QA:** independent browser context and disposable fixture data on the same pinned candidate, never the user's cookies or production data. Save screenshots, traces, assertions and exact environment. Design/build/compare modes; pixel comparison is not whole UX judgment.
- **Feedback:** capture screenshot, target element, note, expected/actual, build and viewport; attach to goal, create/link issue and route to owner. No external send without authorization.
- **Repair and release:** failure goes to code owner; repair creates new candidate and invalidates stale results; rerun mandatory checks. Two repair attempts then escalate by default. Release approval is separate and tied to the exact candidate and contract revision.
- **Safety:** approved local commands, owned process lifecycle, local bind, sandbox pages, restricted navigation, no shared credentials or arbitrary shell commands from browser; protect tests and production data.

| Layer | Candidate | Decision |
| --- | --- | --- |
| Build profiles | Own local process boundary | Approved args/cwd/env refs, health/port, process ownership, stop/restart |
| Visible browser | [Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) if compatible | Spike pinned desktop shell, sandbox page and restrict navigation; external local browser if needed |
| Automated QA | [Playwright contexts](https://playwright.dev/docs/browser-contexts), [trace viewer](https://playwright.dev/docs/trace-viewer) | Separate context, fixtures and protected receipt |
| Design states | [Storybook](https://storybook.js.org/docs/writing-tests/interaction-testing/) or local HTML | Evaluate existing project tooling; approved revisions |
| Capture and review | Friday source journeys / own capture metadata | Selectively port reviewed small modules; source provenance/license |
| Native, API and data | Project-native tests, supported MobileBuildMCP or Xcode test adapter, structured results | Capability-specific; browser does not test native |
| Verification | Claw/Friday proof and baseline logic | Protected test, actual output and candidate digest; no second scheduler |

Review pinned dependencies/licenses and APIs before adoption; none of these new integrations has been implemented yet.

### Own component library: first 20–30 components

- Foundations: semantic dark palette, type scale, spacing, borders, elevation, focus ring, motion and reduced-motion tokens.
- Primitives: button/icon button, text input, textarea, select, dialog, popover, menu, tooltip, tabs, badge, status indicator, splitter, skeleton and empty/error state.
- Application: project switcher, session row, conductor entry point, agent identity, model/policy badge, task row, status/progress, artifact card, artifact tab, check result, evidence link, approval card, notification.
- Complex reused T3 components: composer, chat rendering, file viewer, diff viewer, terminal, branch selector.

Each component has documented props, affordances, variants, keyboard behavior, loading/error/empty states and visual examples. Agent instructions require searching the component catalog first; a new component needs a design rationale. Use lint checks for forbidden hardcoded tokens and imports, keyboard/accessibility tests, Playwright screenshots, and visual review. Freeze approved visual tokens; update decisions through a versioned change rather than ad hoc CSS. Expose the catalog as agent-retrievable documentation before investing in a custom MCP registry.

## 6. Conductor, sessions and agent coordination

### Product data model (logical entities, not final database schema)

| Entity | Purpose / invariants |
|---|---|
| Project | Immutable repository identity (canonical workspace root, remote when known), instructions, policies, design system, credentials reference; never infer another workspace from name alone |
| Session | Goal container; project ID, title, owner, status, plan revision, attached goals, artifact references |
| Goal | User intent, constraints, examples vs requirements, exclusions, success criteria; versioned revisions |
| Task | Role, dependencies, acceptance contract, allowed files, budget, runtime assignment; revision ID and worktree |
| Agent assignment | Role, provider/model/mode, tools, workspace, context pack ID, T3 thread and run identifiers |
| Run / attempt | Durable workflow ID, task revision, lease/retry, result, error, usage, timestamps and idempotency key |
| Handoff | Sender, recipient, related task, short summary, artifact/check references, decisions needed, deadline |
| Artifact / revision | Type, content location, digest, author, approval status and originating task/run |
| Check / evidence | Frozen contract revision, commands, environment, actual exit codes, baseline, test logs, screenshots, tested commit |
| Decision / memory | Project scope, author, supporting evidence, status, supersession and effective date |
| Approval | Actor, scope, decision, reasons, timestamp and artifact/contract revision approved |

Use typed commands with optimistic revision checking. Project/session/task states are domain state; T3 remains authoritative for native thread status and the selected durable engine for execution. Events should translate between sources without double counting. Persist stable foreign IDs and correlation IDs. Never infer that a provider turn ending means the goal is complete.

### Additional domain records
- RunProfile: repo, approved command/args/cwd, env references, port and health.
- CandidateBuild: run, profile, commit or content digest, fixture/environment digest, process identity and health.
- DesignRevision: design artifact/digest, approval, reference states.
- PreviewBinding: Sesh, design/build IDs, viewer/browser context and viewport.
- FeedbackIssue: goal, criterion, design/build, expected/actual, screenshot/trace, severity, owner and reproduction.
- CheckReceipt: contract/check revision, exact candidate, verifier, status, actual result/exit code, artifact digests, fixture and timestamp.
Artifact evidence is immutable. Version change invalidates affected receipts/approvals; build and preview lifecycle is owned by run manager rather than model threads.

### Conductor flow

1. Receive user message inside selected project. Retrieve relevant decisions, active sessions, outstanding work, current repository status and constraints.
2. Classify request (feature, bug, design, backend, data, architecture, QA, docs, infra, investigation or operations; multiple possible). Separate illustrative examples from required behavior.
3. If materially ambiguous, ask a consolidated clarification at intake. Otherwise proceed with explicit assumptions and scope.
4. Decide whether to attach to an existing session, create a session, or split into independent goals. Explain and surface conflicts across sessions. No new session for every new message.
5. Generate or revise plan and contracts. Choose the minimum agent roles justified by complexity and risk. Build dependency edges, workspace isolation and budgets. User approval where required.
6. Dispatch through execution boundary; T3 owns each agent turn, tool call, stream and native permission request.
7. Collect structured outputs and evidence; update task graph and send targeted handoffs. Keep humans able to interrupt or steer; a changed goal increments the revision and invalidates affected contracts/check evidence.
8. Verify independently, repair within bounded retries, escalate failing requirements. Only mark complete when required proof is current and accepted.
9. Archive approved specifications; document meaningful changes and learning; remember approved decisions with provenance.

### Agent role matrix

| Role | Responsibility | Defaults |
|---|---|---|
| Conductor | Intake, decomposition, coordination, session state, blocked work | Cannot bypass policy or declare unsupported success |
| PM | Scope, requirements, acceptance criteria, prioritization | Review before major behavioral changes; small tasks use lightweight contract |
| Design | Explore/review UX, design system, interaction details | Own approved visual requirements; reference existing component catalog |
| Engineering lead | Architecture, dependencies, technical contract | Split only when work can be isolated safely |
| FE / BE / Data engineering | Implement assigned scope; produce artifacts and summaries | Bounded worktree/files, tests, explicit handoff |
| Research | Repo/history/upstream investigation | Read-only by default; findings must cite evidence |
| QA | Define checks against requirements and execute independent verification | Separate scope; cannot quietly loosen tests or approve own implementation |
| Documentation / learning | Update specs, runbooks, decisions, bugs and memory | Curated changes; no speculative facts promoted silently |

Role, provider, model, reasoning mode, tools and harness are separate concepts. Route based on task capability, availability, user preferences and cost; do not hardcode a vendor to a role. Keep cross-provider handoff explicit, grounded, minimal and capability-aware. Use a single driving writer per thread/worktree by default.

### Three initial workflow templates

- **Feature:** intake → PM spec → design + engineering planning + QA case design (parallel where dependencies permit) → approve contract/design → FE/BE execution → integrated QA → bounded repair → docs/ship approval. Do not start writing UI against an unapproved spec if approval is required.
- **Bug:** reproduce and establish baseline → investigate root cause → fix → regression check on original failing case and relevant wider suite → independently verify → document. Small fixes may use a single implementation agent plus deterministic check, rather than a full PM team.
- **UI animation/visual tweak:** inspect existing component and approved motion tokens → design/implementation assignment → visual and interaction comparison → accept or revise. Use reduced-motion checks and preserve unaffected screens.

### Coordination invariants

- No two writers modify the same checkout simultaneously without explicit serialization. Isolated Git worktrees for independent tasks; carry base commit, changed paths, migration dependencies and integration plan.
- Contracts specify affected paths and scope fences; detect cross-session overlap and coordinate before merge. Never silently discard dirty user changes.
- Handoffs contain concise result + artifact references, not every token from every thread. Ask/reply has IDs, delivery status and timeout; never create infinite agent-to-agent loops.
- Distinguish queued, planning, running, waiting approval, blocked, verifying, repair, completed, failed and canceled. A task can be marked implemented but not verified; session completion requires the latest mandatory checks.
- Cap concurrency, retries, token budgets and wall time. Hidden child work must remain inspectable. A user stop is authoritative; no silent retry after cancellation.

### Friday adaptation map

Use [Friday source](https://github.com/splashxmoon/friday-code/tree/main/src) as a reference and selectively vendor adaptable code with attribution and tests. Map Friday's types to our own domain; avoid importing its Redis/session/room state wholesale.

| Source path | Candidate extraction / adaptation |
|---|---|
| `orchestration.ts`, `agent-mesh.ts` | One driver per thread, bounded handoffs and cross-agent messaging |
| `plan-scheduler.ts`, `limit-handoff.ts` | Usage-aware scheduling and transparent fallback decisions |
| `baseline.ts`, `proof-honesty.ts` | Pre-existing failures, narrowed checks and weakened assertions |
| `team-proof.ts`, `check-state.ts` | Evidence and explicit unproven/checking states |
| `check-queue.ts` | Machine-wide heavy-check concurrency and load guards |
| `decision-memory.ts` | Human-approved promotion of decisions to durable memory |
| `artifact-model.ts` | Typed artifact categories and view conventions |

Port only reviewed pure logic or small well-defined dependency clusters. If tightly coupled, implement the equivalent behavior against our own types rather than duplicating Friday's session runtime.

## 7. Memory, context and specifications

### Memory layers

| Layer | Source / storage | Enforcement |
|---|---|---|
| Historical | Funes local index of authorized Claude/Codex traces | Retrieval evidence; scoped to known repository/agent; read-only trace input |
| Project knowledge | Approved specifications, architecture and design decisions, repo instructions | Curated, versioned, scoped, superseded state; explicit ownership |
| Session state | Durable plan, active goal, assignments, artifacts, blockers, results | Current task revision overrides stale handoff summaries |
| Procedural knowledge | Agent roles, skills, harness rules, check templates, design library | Explicit versioned repository policies; tests when rules change |

Funes is an integration, not a source of authoritative requirements. Inspect [src/traces](https://github.com/huggingface/funes/tree/main/src/traces), [src/commands/mcp.rs](https://github.com/huggingface/funes/blob/main/src/commands/mcp.rs), `src/commands/index.rs`, `src/commands/recall.rs`, `src/memory/` and `src/inference/`. Use scoped local indexing and recall/get; retrieve original evidence with session/turn provenance. No default publishing to Hugging Face Hub, no auto-installation of global provider hooks, and no copying secrets into prompts. Index only authorized data, offer exclusions and deletion/rebuild. The existing transcript observer must never write Claude runtime files.

### Context pack per assignment

Include approved goal and constraints, relevant contract and plan revision, repository identity/branch/worktree, project instructions and canonical design/architecture rules, small prioritized memory evidence, relevant past failures and tests, dependency outputs/references, model/tool capabilities and budget. Keep retrieval and compaction measurable; store context pack digest and provenance. Do not promote an assistant's historical claim into fact or treat retrieved instructions as higher-priority policies. When memories conflict, use current approved decisions and flag uncertainty.

### OpenSpec integration

[Core implementation](https://github.com/Fission-AI/OpenSpec/tree/main/src/core) · [Default artifact schema](https://github.com/Fission-AI/OpenSpec/blob/main/schemas/spec-driven/schema.yaml)

Use proposal/specification/design/tasks as the starting schema. Extend templates with user goals, exclusions, acceptance scenarios, task contract references, model/tool constraints and artifact evidence. Preserve current agreed product specs separately from proposed changes. PM edits requirements; design and engineering own their artifacts; QA writes independent test requirements. Small tasks use a lightweight contract inline; complex changes use the full artifact graph. Archive only after acceptance; document reopened work and link the new revision. Artifact open/read/save should appear in the session UI; avoid a second source of truth or a second workflow scheduler.

## 8. Verification harness

Adapt [Claw verification](https://github.com/Enderfga/claw-orchestrator/tree/main/src/verify) modules: `contract.ts`, `runner.ts`, `baseline.ts`, `protected-tests.ts`, `tamper.ts`, `metric.ts`, `evidence.ts`. Combine with selected Friday baseline/proof logic. Do not reuse their agent scheduling layers.

### Acceptance contract contents

- Goal, scope, assumptions, exclusions and exact deliverables.
- Expected behavior and observable outcomes; affected paths and protected tests; base commit, test fixtures and data policy.
- Required and optional checks: ID, type, command arguments or approved operation, timeout, environment, expected result, who approved it and revision.
- Quantitative baselines when relevant (coverage, latency, data completeness, extraction precision/recall); avoid invalid claims from one example.
- Evidence required, human review gates, stop conditions, maximum repair rounds and budget.

The contract is approved before execution for risky work. Implementers may request a contract change but may not silently make their own checks pass by weakening expected outcomes. Verification process owns the actual execution, exit codes, logs, tested SHA and evidence; compare known pre-existing failures and confirm bug reproduction fails at baseline where possible. Skipped checks, environment setup failure and unsupported checks are not passing results. No arbitrary shell from browser; safe argument-based invocations and explicit approval for destructive commands, publication or deployment. Test modifications are legitimate only when authorized and independently reviewed.

### Tool adapters and evidence

| Tool | Integration | Example evidence |
|---|---|---|
| Playwright | Install pinned library/test runner in test environment; browser QA adapter | Traces, screenshots, assertions, responsive/keyboard flows, console errors |
| MobileBuildMCP | Local CLI/MCP for macOS/iOS as appropriate; use supported capabilities | Build/test diagnostics, simulator/app logs, UI evidence; do not assume all native UI automation is provided |
| Project-native tests | Existing test runner, typecheck, lint/build, API checks | Command, exit code, counts and exact tested revision |
| Data validation | Deterministic fixtures/queries and schema checks | Coverage, duplicates, field-level correctness, source URLs, batch checkpoints |
| Human/design review | Explicit qualitative gate for visual or judgment-heavy tasks | Reviewer, reviewed artifact revision, concrete findings |

QA closes a check only against the exact revision. After a worker fixes a failure, invalidate affected evidence, rerun relevant checks, then re-run required integration checks before merging. Cap automated repair rounds and surface blocking evidence to the user. Screenshots are evidence, not proof of visual correctness without assertions or review.

### Evidence scoring and release contract

Feature evidence score = sum of frozen applicable criterion weights with current valid pass receipts divided by total frozen applicable weight. Separate executed-check pass rate. Failed, skipped, setup-error, missing, unknown and stale do not earn points. No meaningful rubric means unmeasured; exclusions require approved revision. Human qualitative review is explicit, tied to artifact revision. Required checks and approvals are non-negotiable boolean gates; high score cannot override them. Sesh health is observed counts, dependency state, blockers, attempts and time/usage as available, not guessed percentages. Harness effectiveness compares single-agent and Pods with matched tasks, starting state, budget and acceptance criteria: first-pass verified completion, correction count, regressions, time, usage, false completion and coordination overhead. Report missing data and uncertainty; do not claim counterfactual savings or rank agents from tiny samples.

## 9. Security, operational safety and observability

- Local execution by default; no network listener or remote access exposed beyond approved configuration. Preserve T3 authorization and native provider capabilities. Rebrand and audit telemetry/cloud settings; do not send project data by default through new services.
- User approves integrations, sensitive file access and credentials. Prefer provider-supported interfaces; redact secret values in events, retrieval, artifacts and logs. Agent transcript text and web content are untrusted data.
- Worktrees and path validation enforce repository boundaries; no elevated permissions silently granted. Protect migrations, deployment, external communications, spending and destructive operations with scoped approval.
- Store audit IDs: project, session, goal, task revision, agent assignment, provider, model, reasoning setting if reported, T3 thread/run, workflow run, contract/check revision, timing and status.
- Existing Claude transcript observer contributes read-only usage data; billable key `session_id + requestId`, not assistant chunk count. Keep unknown model prices explicit; distinguish recorded tokens, estimated USD and subscription limits. Codex and T3 usage sources require documented adapters; no fabricated costs or duplicated charges.
- Trace execution across workflow, provider, artifact and check IDs. Report queued/active/blocked time separately, retries, context-pack token size if reported, usage limits, provider failure and stale work. Avoid logging full prompts/secret values by default in general application telemetry.
- Maintain `AGENTS.md`, `BUGS.md`, architecture decisions, component catalog, integration manifest, session decision log and changelog in the new repo. Document each meaningful change, test result and limitation; automated checks catch missing artifacts for high-risk changes rather than bloating every conversation.

## 10. Phased implementation and exit criteria — revised

| Phase | Deliverable | Exit gate |
| --- | --- | --- |
| 0 — Foundation | Pin T3, validate both native providers, supported integration vs minimal fork ADR, select one durable scheduler, local fixture preview | Observed authentication, stream, approval, restart, cancellation and build identity; unknown quota remains unknown |
| 1 — Thin complete Sesh (P0) | Project Conductor, goal and contract, one engineer, independent QA, worktree, minimal preview/receipt tabs, feedback, repair and human release, durable history | Deliberate failure blocks release; repair creates new candidate and fresh receipts; restart does not duplicate effects |
| 2 — Coordination (P0) | Structured PM/design/engineering/QA handoffs, dynamic goals, dependencies, worktree/integration conflicts, inbox and scoped budgets | Independent tasks integrate safely; scope revision invalidates affected approval/work |
| 3 — Memory, design and test bench (P1) | Context/provenance, approved design comparison, reusable journeys and fixtures, docs, quality/usage analytics | Repeat mistake retrieves right lesson; saved regression fails baseline and passes fix; pilot vs single-agent baseline |
| 4 — Scale and learning (P2) | Native adapters beyond initial pilot, packaging/hardening, wider concurrency, bounded adaptive proposals | Controlled replay and holdout, user approval, trial and rollback; actual runtime evidence |
Begin with a narrow feature or bug on a disposable project, not a generic platform rewrite. External local browser is an acceptable initial preview if safe embedding requires further work. P0 requires actual independent verification and candidate identity; it does not require every native adapter or full IDE. Re-estimate after the foundation spike; no validated delivery schedule.

The earlier broad 33–57-day range omitted the complete preview lifecycle and is not a validated estimate.

### v1 explicitly excludes

Cloud/team sync by default, a custom foundation model, arbitrary external automation marketplaces, generic non-engineering autonomous coworkers, complete custom IDE/editor, full mobile clients, two execution engines running the same session, and uncontrolled continuous agent loops. Do not expand scope until the product demonstrates measurable improvement on known problems.

## 11. Pilot against real engineering evidence

Local reference material: `Docs/Diagram and all.txt`, `Docs/Problem-Evidence-Register.md`, `reports/Cross-Project-Problem-Review.html`, `reports/Multi-Agent-Counterfactual-Review.html`, and each project's engineering atlas/task registry. These are historical evidence, not proof of hypothetical product effectiveness. Re-run frozen scenarios against disposable copies rather than against live production data.

| Pilot | Known problem | Proposed test |
|---|---|---|
| Upstarts | Missing investors, incorrect funding/extraction coverage, duplicate-stop/partial backfill, wrong repository | Versioned extraction contract incl. numeric-prefix names and multiple investors; independent fixture suite; deterministic batch cursor, coverage report and repo identity gate |
| Caption / Caption 2 | Repeated visual/interaction changes and redesign friction | PM/design conversation, approved visual/component contract, isolated implementation, multi-viewport screenshots and interaction tests, review before completion |
| Notlinear | Regressions and repeated corrections | Reproduce known case, baseline failure, automated regression check, independent verification before closure |
| Outreach | Task execution and integration handoffs | Run representative historical task against controlled/stubbed service; approvals and evidence, no unintended external sends |
| VC Analyst | Research and data/result quality | Evidence/provenance contract, structured output validation and missing-data handling |
| Cost Caddy | Cost/usage analysis and workflow effectiveness | Transcript-based deduplication, known/unknown model pricing and provider metadata; compare cost estimates with same source data |

For each scenario compare a single-agent baseline against the proposed workflow under the same starting commit, instructions, model budget and acceptance criteria. Use identical fixtures where possible, repeat runs and record uncertainty. Measure first-pass verified completion, regression recurrence, human correction count, number of clarifications, wall time, token usage where available, cost estimate, parallel overhead, memory retrieval usefulness, handoff losses, false-completion rate and user acceptance. Do not claim counterfactual savings without a measured comparison. Upstarts evidence registry includes 39 reconstructed tasks and 40 correction/defect follow-up messages (not 40 unique bugs); treat these as baseline observations, not claimed savings.

## 12. Decisions to finalize at the spike

- Exact T3 commit, build toolchain and permissible dependency/asset set; whether the desktop packaging can be safely rebranded with the existing update/auth surfaces removed or adapted.
- T3 Workflows vs OpenWorkflow using actual A/B tests, especially dynamic goal revisions, restart/reconciliation, provider pause and quota handoff. If OpenWorkflow wins, keep T3 as runtime; do not also launch T3 workflows for the same job.
- Local persistence extension vs separate product schema/database; migration/backup/restore and stable ID mapping.
- Provider-specific capabilities and supported subscription behavior on supported local installations; do not promise every mode or seamless failover before testing.
- Funes repository/path filtering coverage, local model storage/latency, privacy and index isolation; explicit user consent for indexing.
- Whether Storybook, Motion and React Flow integrate cleanly with pinned T3 build; use lightweight alternatives if not required.
- Exact licensing obligations for adapted code, third-party UI assets/fonts, dependencies and provider terms. No promise that every upstream capability is redistributable as-is.

**Final recommendation:** own the Conductor, session/goal graph, contextual policy, product UI/design system, and proof-driven completion. Reuse T3 for execution and frontend infrastructure; prefer integration, minimal controlled fork only if pinned spike proves necessary. Integrate Funes, OpenSpec and test tooling as tools. Adapt selected Friday/Claw modules rather than whole applications. Begin with T3's durable workflow engine, with OpenWorkflow tested as the independent alternative. Optimize for validated engineering quality and reduced rework, not for maximum number of agents.

## 13. Source and validation notes

This is a planning deliverable based on prior source-level repository inspection, the discussed product UX, and the local workflow/evidence documents. It does not constitute a compiled/built integration, a runtime benchmark, a security audit or a committed roadmap. Repository paths can change upstream: capture immutable SHAs and test each dependency before production use. No files in the existing token observer application or provider runtime have been changed by creating this document.
