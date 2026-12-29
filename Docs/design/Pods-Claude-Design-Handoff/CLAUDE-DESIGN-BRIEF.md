# Pods — design brief for Claude Design

**Revision — 27 December 2026 (preview, QA and scoring):** A shared product workbench is a P0 requirement, with versioned design/build views and independent verification in the first vertical slice. A score summarizes verified evidence; it never overrides a failed or missing mandatory check. T3 remains the intended foundation, but integration versus a minimal controlled fork and durable scheduler are decisions for the foundation spike. These are proposals, not implemented runtime features. The V3 HTML is an illustrative state-machine prototype. See [Core Features and Implementation](../../Pods-Core-Features-and-Implementation.md) for the detailed contract and scope. Where an earlier technical recommendation conflicts, this revision and the updated open-source execution plan govern.
27 December 2026 • Desktop-first engineering workspace • Design exploration and prototype

## Your assignment
Act as our product designer and interaction architect. Build a coherent, clickable dark desktop prototype of Pods, using the supplied interactive HTML as the behavioral starting point, the reference atlas as interaction research, and the CTO blueprint as engineering context. Improve the visual design significantly; do not simply reskin the HTML. Our intended base is the open-source T3 Code implementation, subject to technical validation. Friday is a reference for natural agent collaboration, not a visual template to clone. Give Pods its own identity and design system.

Read the attached files before designing. If a dated technical recommendation conflicts with this brief's UI flow, use this brief for the UX. Show the core workflow first, then the rest of the product. Keep the design usable by a solo product builder managing several repositories and long-running sessions. Make reasonable assumptions and document them; do not interrupt the work for trivial choices.

## 1. Product and mental model
Pods is a local-first control plane for Claude and Codex agents, not another chat wrapper or an AI company simulator. The user works in projects, speaks to a project Conductor, and maintains ongoing Seshes (always capitalize Sesh; plural Seshes; never call them rooms). A Sesh has an outcome, goals, a team, a plan, files and verifiable results. An agent has a persistent identity, role, provider/model settings, task assignments and permissions. Agents can collaborate directly and the user can address an agent in context. The Conductor coordinates and routes; it is not another mandatory worker in every task. Complex features use specialists; a small bug should not initiate an entire company workflow.

The product's promise: fewer repeated corrections, less context loss, less accidental overwriting, and credible evidence that work actually works. This promise is not yet measured. The UI must make ownership, continuity and evidence legible without requiring the user to manage a team manually.

Historical examples informing the design:
- Captions: multiple rounds of redesign led to rework. PM and designer should exchange alternatives and resolve acceptance criteria before engineering; visual QA verifies the actual running app, not a self-reported screenshot.
- Notlinear: recurring formatting and layout regressions. Preserve previously fixed cases as regression fixtures; show evidence and route failures back to the owner.
- Upstarts: missing investors, inconsistent funding tables and interrupted data backfills. Show source data, batch checkpoints, counts and a reconciliation gate before scaling.
- Outreach: repeated corrections and event attribution/duplication issues. Use a narrowly scoped contract and repeatable checks.
- VC Analyst: source coverage and evidence matter more than agent headcount. Show provenance and synthesis.
These are qualitative examples, not proof Pods would have eliminated the failures.

## 2. Foundation vs differentiation
T3 Code: preserve the familiar native workspace shell where practical — project/thread discovery, search, recent activity, compact composer including attachment, model and reasoning selection (when applicable), pause/cancel, terminal, local checkout/branch and diff, editor launch, workspace and permissions controls. Keep shortcuts and split-pane behavior familiar. Inspect actual T3 components before production implementation; avoid unnecessary custom infrastructure.

Friday: borrow the interaction concepts of named agents, role/status visibility, direct agent dialogue, observable handoffs, owned tasks, independent review, isolated worktrees, and a browser proof workbench. Do not copy its branded graphics, exact visual hierarchy or proprietary appearance. The public repository screenshots in Reference-Atlas.html are cited for comparison; they may differ from the installed build. See the atlas for image-specific notes.

Pods owns the project-level Conductor, Sesh lifecycle, task/acceptance contracts, gate state, evidence receipts, approval policy, memory provenance and immutable run history. Distinguish the app shell from the orchestration control plane. Do not design a separate T3 and Friday experience glued together.

## 3. Primary information architecture
Desktop window: three regions only.
- Left: project-aware navigation. At workspace level list projects, search, and a small number of global utilities. Opening a project drills into its own sidebar with back/project switcher, Conductor at the top, Active Seshes immediately beneath, then queued/paused and recent completed Seshes (collapsible). Show status, short goal, last activity and actionable badge only as needed. A new Sesh is a secondary shortcut; natural language to Conductor is primary.
- Middle: the main working surface. Project Conductor chat, or one selected Sesh. Sesh tabs: Conversation, Plan, Team, Artifacts, Checks, Settings. Plan and Team belong here, never in a redundant permanent right rail.
- Right: optional, user-controlled workbench. Open a file, evidence receipt, diff, browser preview, terminal or workspace details from the middle. Keep multiple tabs with close/reorder/select; preserve open tab set per Sesh. Resizable, collapsible, independent scroll. The conversation or plan remains visible while reading a PRD. Default closed until needed; no permanent empty rail.

Use project breadcrumb, Sesh title and an objective status. Global navigation (inbox, agents, memory, runs, settings) should remain accessible without displacing project context; use an unobtrusive toolbar or sidebar footer. Do not introduce a compulsory dashboard, card grid or a second conversation selector.

## 4. Core flow to prototype end-to-end
Use Captions as the main scenario and realistic example data; label the prototype as simulated.

A. Enter Captions. Start on the project Conductor conversation with active Seshes visible in left nav. Include a concise current-work summary in the conversation when useful, not a competing dashboard. User sends a goal: “Improve the selector so I can see the last message and verify the destination before sending screenshots.”
B. Conductor proposes adding that goal to the existing “Screenshot → agent handoff” Sesh; show matched scope, why, impact on current contract, an editable goal, and a clear Add to Sesh action. Alternative Create new Sesh. If changes affect approved scope, show reapproval before executing; otherwise record goal and continue. A different goal, e.g. “Investigate offline capture recovery”, can create a new Sesh after the Conductor explains its routing. Show queued dependencies or conflict rather than silently adding scope. Do not ask a trivial routing question every time.
C. Selecting the Sesh opens the shared Conversation. User sees real agent identities, roles, status, and a readable chronological dialogue. PM clarifies requirement, Design proposes options, PM responds, QA prepares checks; engineering sees the approved outcome. Include @mention, attachment, composer and one expandable agent-to-agent exchange with handoff/owner. Group repetitive system events behind a compact reveal; show a timeline of substantive changes.
D. PM produces PRD.md and task contract. Clicking the attachment opens the right workbench; open acceptance contract as a second tab without closing PRD. Display draft vs approved versions, author, source, version and gate context. Approve/request changes against the exact revision. If a contract changes, old approval is invalidated only for affected scope and shown clearly.
E. Tech lead freezes interface contract, ownership and dependencies; design and QA can work in parallel as appropriate; frontend/backend work in independent worktrees when split is useful. Plan shows ready, running, blocked and verified items, prerequisite links, assigned roles, write scope, check requirements, and critical path. Provide task details without a separate project-management maze.
F. QA verifies on the actual build. Example failure: selector attaches to wrong target conversation. Show failing check and receipt, expected/actual, commit/build ID, owner and attempt number. Route back to the engineer, integrate and reverify. Two failed attempts escalate with evidence; no endless loop. Show recovery from failed to verified in simulation, and preexisting/setup-error/unknown distinct from a new regression.
G. Release approval is separate from specification approval. Present approved scope, commit/diff, accepted check results and blockers; no release while mandatory evidence missing. Allow request changes. After release, archive cleanly, write docs, and propose a sourced lesson for memory. “Complete” only after required gates AND user approval, not agent optimism.

## 5. Required screens and component details
### Workspace / project Conductor
Project list (compact names with active counts and local checkout context); project sidebar drill-in, conductor composer, current active Sesh links, routing proposal embedded in chat, goal-to-existing/new choice, blocked/permission/approval states, history search. Empty project should have one natural starting prompt. Provide direct access to the relevant Sesh from routing result.

### Sesh Conversation
Read like a high-quality chat tool, not a Slack imitation or a wall of cards. Agent avatar/name/role, timestamp and provider/model when useful; agent status doesn't masquerade as a verified task state. Use concise handoff blocks (“Design → Frontend: approved selector spec”), inline files, test outcome, and approval markers. Important human decisions pinned while needed, then become timeline receipts. Controls for @mention, attachments, stop/pause and relevant model/effort policy; the user should not have to select a model for every agent reply. Show who is currently responding and what they own. Expand long tool output rather than defaulting to raw transcripts; allow source history/navigation.

### Plan
Goal list, scope, owners, task dependency list or compact graph with readable linear alternative; risk/blocked explanation, checkpoint and revision. Separate waiting on agent, dependency, user or permission. Show actual completed checklist count, not invented progress percentage. Task detail can open a workbench file. Different workflows for feature, bug, data pipeline, research and design exploration. No universal rigid workflow.

### Team
Persistent role identity plus per-Sesh assignments, provider, actual configured model/effort, presence (idle/working/blocked/needs you/offline), task and current write scope, worktree and permissions (QA read-only to implementation/protected tests; infrastructure can create approved test artifacts separately). Direct message within project context, inspect handoff and workload. Roles may be reused, combined or skipped for small tasks. No agent profile card clutter.

### Artifacts
File list/tree: PRD.md, TASK-CONTRACT.md, ACCEPTANCE.md, DESIGN.md, BUGS.md, RUNLOG.jsonl, LEARNINGS.md, screenshots, traces and diffs. Metadata: artifact type, path, source, revision, author, changed time, approved/draft status. Open multiple files in right pane. Rendered markdown/source/diff views; link check IDs to evidence. Show draft revision vs locked approved copy. Workbench tab behavior: opening existing tab focuses it; close active tab selects neighbor, collapse doesn't discard open tabs. Horizontal tab scrolling, no content overflow, keyboard navigation. Local file changes require explicit permitted action. Preview must not imply a live connection in a mockup.

### Checks
Clear summary of required/passed/failed/not run/preexisting/setup error/unknown. Each check traces to acceptance criterion and exact build/commit, command/result, screenshot or trace, time and verifier. Show partial runs separately from pass. Distinguish independent verifier from executing agent. Drill down into evidence in workbench. Retry ownership and attempt count. Release gate explicitly blocked or ready. Protected tests, permissions and approval policy cannot be altered by worker agents.

### Workbench (right)
Multipurpose, not a dashboard. File tabs, rendered document/source/diff, browser evidence with viewport and capture metadata, terminal/run log with copy/select, Git changes and branch/worktree information, editor launch. Integrate T3's existing workspace/terminal/checkout affordances wherever reasonable. Preview is an artifact viewer for mock; design live preview connection/disconnected state. Support collapsible pane, drag resize, full-width document mode, sticky tab bar, preserve context when navigating the middle. Don't add a fourth panel.

### Inbox, Runs, Memory, Settings
Inbox: actionable decisions, approvals, conflicts and exceptions, filtered by project, jumps straight to Sesh and exact artifact.
Runs: live stage/checkpoint, assigned agent, provider usage, pause/resume/cancel, retry and crash recovery; read-only chronological event history. Indicate waiting for dependencies vs model vs user. Show quota/rate status only when provider actually reports it; unknown means unknown.
Memory: separate project records and cross-project approved lessons. Candidate lesson links to source correction/check, scope/version, proposed change, replay against old version with holdout tests, human approval, trial and rollback. A lesson is not truth until validated; agents cannot edit hidden tests or gates. MVP can be a compact searchable list with source drilldown rather than a memory dashboard.
Settings: Sesh workflow, allowed providers/models/effort, task scope/read-write permissions and approval policy; distinguish editable choices from enforced policy. Global provider auth, local paths, usage/limits and shortcuts. Never show secrets or pretend a provider is authenticated.

## 6. Visual direction — design a distinct dark system
Target: calm, focused, native developer workspace with exceptional typographic hierarchy. T3 provides the interaction foundation; Friday inspires the liveliness of collaboration. Pods should feel purpose-built, precise and quiet. Design for all-day use.
- Start with original graphite/charcoal neutrals: canvas around #15171B, left/nav around #101216, elevated viewer around #1B1E24, border around #2B3039, primary text #E6E8EC, muted text #9AA2AF. These are suggestions, not a prescribed palette. Explore a restrained cool accent (e.g. muted periwinkle) and test contrast. Do not reuse competitor branding.
- State colors semantic only: blue/cool for work in progress, amber for needs decision, red for failure/blocked, green for verified/passed, neutral for queued/unknown. Pair color with icon/text; never rely on color alone. Agent identities subtly distinct; avoid rainbow badges or mascot art.
- Use a system sans or equivalent readable UI font, 13–14px body and clear 18–22px titles, relaxed chat line-height; monospaced text for paths, identifiers and code. Small metadata remains legible. Reasonable spacing scale (4/8/12/16/24), restrained 6–10px radii, thin dividers, little shadow. Create light depth with surfaces, not gradients/glass effects.
- Desktop widths: ~224–264px sidebar; fluid center with chat reading measure ~650–850px; optional workbench ~380–660px. Design at 1440×900, then test 1280×800 with right pane open, and narrower by collapse/full-screen modes. Header/footers stable, independent scrolling; no clipped tabs, overflowing text or hidden actions.
- Use compact native row lists, actual files, inline action cards when necessary, well-designed empty states, hover and focus feedback. Avoid decorative numbers, filler labels, excessive boxes, duplicate headers, fake metrics, giant empty hero area and constant pulsing animation.
- Accessibility: keyboard traversal and visible focus; icons have labels/tooltips, accessible contrast aiming at WCAG AA (4.5:1 for normal text), no color-only state, reduced motion, resizable panes, readable long text and error states.

## 6A. Preview and score interaction — V3

The selected project opens its Conductor and active Seshes. The selected Sesh has Conversation, Plan, Team, Artifacts, Checks and Settings in the middle. The optional, collapsible/resizable right workbench contains multi-tab open files, design, preview, diff, terminal/log and evidence; it is not another Plan or Team rail.

- **Design:** interactive reference versions, approved states and component examples. Approval references exact revision.
- **Running application:** approved local run profile starts correct checkout; show candidate build ID, health, viewport and disconnect/start error. Native apps use native screenshot/accessibility/test adapters; backend/data tasks use API and structured result viewer.
- **QA:** independent browser context and disposable fixture data on the same pinned candidate, never the user's cookies or production data. Save screenshots, traces, assertions and exact environment. Design/build/compare modes; pixel comparison is not whole UX judgment.
- **Feedback:** capture screenshot, target element, note, expected/actual, build and viewport; attach to goal, create/link issue and route to owner. No external send without authorization.
- **Repair and release:** failure goes to code owner; repair creates new candidate and invalidates stale results; rerun mandatory checks. Two repair attempts then escalate by default. Release approval is separate and tied to the exact candidate and contract revision.
- **Safety:** approved local commands, owned process lifecycle, local bind, sandbox pages, restricted navigation, no shared credentials or arbitrary shell commands from browser; protect tests and production data.

Feature evidence score = sum of frozen applicable criterion weights with current valid pass receipts divided by total frozen applicable weight. Separate executed-check pass rate. Failed, skipped, setup-error, missing, unknown and stale do not earn points. No meaningful rubric means unmeasured; exclusions require approved revision. Human qualitative review is explicit, tied to artifact revision. Required checks and approvals are non-negotiable boolean gates; high score cannot override them. Sesh health is observed counts, dependency state, blockers, attempts and time/usage as available, not guessed percentages. Harness effectiveness compares single-agent and Pods with matched tasks, starting state, budget and acceptance criteria: first-pass verified completion, correction count, regressions, time, usage, false completion and coordination overhead. Report missing data and uncertainty; do not claim counterfactual savings or rank agents from tiny samples.

Deliver a coherent Captions Sesh flow: approve sample PRD/design, open design reference and live-build tab, compare and annotate. Run sample QA with wrong destination, assign frontend owner, simulate repair/new candidate, invalidate old receipts, rerun, then human release approval. Add design/build/compare, viewport and disconnected states; user, PM/design, QA see exact build identity. Preserve all six center tabs and right multi-tab workbench. Prototype may simulate actions but must label data and outputs. The weights are illustrative; engineering must define approved per-contract weights. No agent execution, actual tests, screenshot capture or live browser in V3.

## 7. Prototype scope and output
Priority 0: project Conductor, existing/new Sesh routing, nested project sidebar, six Sesh tabs, multi-tab right workbench (design/build/compare, feedback and evidence), score, approval and independent check loop. Design this as one continuous interaction, not disconnected screenshots.
Priority 1: team direct messages/coordination, inbox, runs/recovery, provider/usage controls, scoped memory and settings, secondary scenario Upstarts (batch/validation) or Notlinear (regression).
Later: template marketplace, rich fleet dashboards, cross-device sync, full embedded IDE and more providers. Don't turn this prototype into an IDE rewrite.

Deliver:
1. A polished clickable desktop HTML prototype with the primary flow fully navigable. Mock data and deterministic interactions are fine; clearly label simulation. No network calls or actual agent actions.
2. A screen/state inventory with entry/exit paths and essential error/empty/blocked states. Include primary flow at both target desktop sizes.
3. A compact design-system spec: color/typography/spacing/radii, state tokens, icon rules, layout grid, reusable components, and interaction details. Explain what to reuse from T3 and what Pods needs to build.
4. A short rationale: what changed from supplied HTML, which Friday/T3 interaction patterns informed it, what was intentionally rejected, and design decisions/assumptions remaining.
5. HTML export and a single handoff document so engineering can implement this accurately. Do not claim actual agent orchestration, auth, tests or integration are implemented. Production coding is not the task.

## 8. Definition of good
- From opening a project I can immediately see active Seshes and talk to the Conductor.
- I can send a new goal without manually starting a team; see where it went and why.
- I understand who is working, what they own, which model and why they're blocked without reading raw logs.
- I can open PRD, contract and evidence simultaneously in the right workbench and keep the center context.
- I navigate Conversation / Plan / Team / Artifacts / Checks / Settings; no duplicated plan or team in the workbench.
- I see what is verified, what is unverified, and where the exact evidence lives. Failure returns to its owner; approval prevents unsafe release.
- Visual layout holds at 1440×900 and 1280×800 with a readable dark UI, no accidental clipping, and original design personality.
- The result feels like an engineering workspace, not a generic admin dashboard or a clone of Friday/T3.
