# Design fidelity audit — 2026-12-31

Owner: Codex. Worktree `.worktrees/backend-core`, branch `core/backend`, parent `518cd694ffc03367c4f295f4f518f4213ab49781`. User authorized reference-led audit and corrections. No new design is authorized by this audit. Backend implementations and provider execution are outside this repair slice.

## Why the gap occurred

The implementation treated the core functionality scope as permission to compose new backend-control screens. It reused visual tokens but did not enforce the approved information architecture or F-screen/IX mappings. Conversation remained a placeholder despite messages becoming available. Self-authored component tests validated those invented compositions, not reference fidelity. Native launch failures were recorded, but the handoff still described a complete frontend before a successful visual/flow check. This was an implementation and verification failure; the references were present.

## Findings ordered by user impact

| ID    | Reference                             | Actual observation                                                                                                                          | Cause / correction                                                                                                                                                                                                                                     |
| ----- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DF-01 | F3-1; IX-F3.1-02/11                   | Conversation contains goal/plan/acceptance/debug forms and a disabled composer, not an agent thread                                         | `goal-workspace.tsx` hardcodes conversation unavailable; messages only exist in `TeamWorkspace`. Restore the designed thread using real persisted user/agent messages and actual run outcomes; do not seed invented conversations or pretend to stream |
| DF-02 | F3-1..5                               | Session tabs are Conversation/Agents/Team and tasks/Memory/Execution/Evidence/Checks; the reference is Conversation/Plan/Team/Checks/Memory | Restore reference navigation; relocate operations into their designed owners/workbench rather than deleting capabilities                                                                                                                               |
| DF-03 | F3-3, F3-19/20                        | Team is scheduling and message forms, not TeamMap + selected-agent panel                                                                    | Compose real Session membership/assignments/status into focusable Garden nodes and the approved panel; Message links back to the shared composer                                                                                                       |
| DF-04 | F5-1/2/3/6                            | Agent creation is an inline Session form                                                                                                    | Restore roster/detail/new-agent route and the specified bounded form; appearance persistence needs an explicit backend capability gap if absent                                                                                                        |
| DF-05 | F1-1, F2-1/2, CMP-16                  | Debug banner dominates every page, pushing the page header and content down                                                                 | Move diagnostics behind existing inspection/settings affordance; keep a concise actionable offline state, retain all consent requirements                                                                                                              |
| DF-06 | F2-7/13/14; F3-5/21/22 + Memory V2 UI | Map/Knowledge/Context delivery replaces the original memory layout                                                                          | Restore Files/Learnings/Instructions at the correct scope; add the approved V2 extension without erasing those flows                                                                                                                                   |
| DF-07 | GS-03; atlas optional search          | Opening Map sends query:"" and produces Expected nonblank text                                                                              | Reproduced by gateway regression: fail before, 8/8 pass after. Omit blank optional query in renderer and host. Actual reopened-app check still pending                                                                                                 |
| DF-08 | F3-2, GS-02/03                        | No plan renders revision Unknown · Unknown and manual revision controls instead of a useful empty state                                     | Distinguish absent/loading/failure/current data; show the designed next action; no fabricated revision or status                                                                                                                                       |
| DF-09 | MAC-07                                | Current window close path requests quit, whereas reference says close keeps runs alive                                                      | Resolve lifecycle mismatch using the current host contract; native consent/ownership rules must remain intact                                                                                                                                          |

## Native evidence and limitations

User supplied current Session/Agents/Team/Memory screenshots. Original references are 1440×900. Direct shell launch on this session aborted with SIGABRT before app checks. The user opened the app normally; CUA then captured actual Home and project Session-list screenshots and corresponding AX trees. Those captures visibly confirm the dominating debug banner and content displacement. Session navigation through CUA was unreliable: no AX change on a click, then noWindowsAvailable/invalidUIElement, even though reattaching found the project window. This does not establish successful Session interaction or any visual pass. No provider was started, no private Session data was modified, and no normalized pixel-diff score is claimed. Reference/detail comparison so far covers F3-1/2/3, F5-6 and F2-7; all 78 images are indexed below, not all visually reviewed.

## Repair sequence

1. Fix optional-query defect and enforce design-reference requirements in mirrored AGENTS/CLAUDE instructions (implemented; tests pass; app recheck pending).
2. Restore Conversation/Plan/Team ownership and shared message navigation, using the approved F3 layouts and real records.
3. Restore compact header/primary page layout, roster/new-agent and project/Session memory navigation.
4. Recheck each repaired screen and its transitions with current native captures at 1440×900 and 1280×800, keyboard/focus, empty/error/offline/permission states. Review remaining in-scope references; keep browser/advanced library features deferred.

## Native capture — 2026-12-31 (Claude, UIR-01)

`pnpm run capture` in `apps/desktop` builds into `dist-capture/` and drives the real Electron app in a throwaway profile that neither reads nor writes the saved test workspace. It takes each reachable screen at 1440×900 and 1280×800 and stores the visible text, heading, selected tab and build identity beside each image in `capture.json`. It starts no native host and no provider.

Evidence: `apps/desktop/.cache/capture-DGlwSh/` (ignored by Git), 38 images, 0 failed steps, desktop build `2568f80a5383d8913e68c7e817ab6182b30d254747c84f4809651f23639c81a7` (67 files), backend pin `518cd694ffc03367c4f295f4f518f4213ab49781`.

This replaces the earlier launch limitation: Electron starts normally from a Claude shell. The `SIGABRT` recorded above has not reproduced here. The record holds DOM text and route state, not the macOS accessibility tree, so VoiceOver and keyboard behaviour are still unchecked. Screens that need a named agent, a run or a permission request could not be reached: `agent.create` validates against a running host, which probes the real provider CLIs.

### Added findings

| ID    | Reference        | Actual observation at 1440×900                                                                                            | Task           |
| ----- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------- |
| DF-10 | F2-1, IX-F3.1-22 | Titlebar plus permanent sidebar; reference Home has neither. Updates list and Agents / Inbox / Memory tiles are absent    | UIR-04, UIR-05 |
| DF-11 | F2-3, F2-8       | Conductor leads with a provider/model/effort/path form; the routing proposal is below the fold and the dock has no thread | UIR-07         |
| DF-12 | CMP-16, F3-1     | Banner, three stacked breadcrumb rows, title and status put Session tabs at y≈436; reference header is 40px               | UIR-04, UIR-08 |
| DF-13 | F3-3, F3-5       | Plan digest, project ID, checkout path, source hash and snapshot ID are primary content in Team and Memory                | UIR-11, UIR-15 |

DF-07 recheck in this candidate: Memory → Map loads two places, searching `math` returns them, and a blank search returns them with no `Expected nonblank text`. Backend refusal handling was not exercised.

### Progress 2026-12-31 (self-reviewed captures, not independent acceptance)

DF-11 addressed: dock as drawn in F2-3, form moved to a dialog. DF-12 partly addressed: one 40px header; Session tab names and set are unchanged (UIR-08). DF-13 only for the proposal digest. DF-10 open. Still differs from F2-3: permanent sidebar, no project tabs, no Conductor greeting in the main column, no paperclip.

Conductor conversation (2026-12-31, CON-03, `capture-P8XcYw`, labelled sample turns): F2-3 dock and F2-2 board, both sizes. Differs from F2-3: the dock has a model menu and a line saying what is sent, neither drawn, both required for consent; ticket suggestion cards are not drawn; no Conductor greeting in the main column; no paperclip. F3-14 (Conductor in the Session mention menu) is not built (CON-05).

Conductor team card (CON-04, `capture-BskPls`, sample plan): no reference screen draws a proposed team or its approval; it is a card in the F2-3 dock. The started-team card has not been captured.

### Contract gaps found so far (for UIR-02)

| ID    | Reference   | Gap                                                                                                                               |
| ----- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| CG-01 | F3-1, F3-14 | `message.send` accepts only a Session member agent; a person cannot post to the Session or to the Conductor                       |
| CG-02 | F5-6        | `AgentConfig` has no colour, shape or "what should it own?" field                                                                 |
| CG-03 | F5-1        | The roster is drawn as shared by every project; backend agents are project-scoped                                                 |
| CG-04 | F5, F3-3    | Populated agent and team screens cannot be tested without a running host that probes real providers, or a fake one                |
| CG-05 | F2-8        | "Create a new Session instead" and editing the goal before it is recorded have no backend decision; only confirm and cancel exist |
| CG-06 | F3-3, F5-2  | No agent page or roster route is built, so "Details" and agent management open in a dialog from Team |
| CG-07 | F3-3, F3-7  | No presence record. Presence is derived from the team grant's task states and a run's pending permission requests |
| CG-08 | CMP-27      | Mind Garden creature art is not in the repository; agents and the Conductor use Pods Garden icons |
| CG-09 | F3-1, F3-6  | No tool-call, thought, source or artifact records reach the desktop per turn (`run.events` is not exposed), so those rows are absent |
| CG-10 | F3-1, F3-8  | No release decision command, so there is no "Approve release" banner or card |
| CG-11 | F3-1, F3-15..17 | No attachment, per-message model or effort, or context-percentage record for the composer |

## Team screen and conversation thread — record mapping (2026-12-31)

Written before the change (Claude, UIR-08/09/11). "Record" is what the element is drawn from; an element with no record is left out or shown as unavailable.

| Screen / IX | Element | Record and operation |
| --- | --- | --- |
| F3-1, IX-F3.1-02 | Conversation / Plan / Team / Checks / Memory | Existing components, moved; no new operation |
| F3-1, IX-F3.1-03 | "n of m verified" and agent marks in the header; opens Plan | `team.status` task states; absent without a grant |
| F3-1 | Goal divider and your bubble | `goal.list` intent and `createdAt` |
| F3-1 | Agent turn: name, role, time | `run.list` (`agent`, `createdAt`); `session.member.list` |
| F3-1 | Text in a turn | `message.list` bodies whose `sourceRunKey` is that run. A final reply is not shown as streaming |
| F3-1 | Delivery line under a message | `message.list` `deliveries` and `expired`. Delivery is not acknowledgement or proof |
| F3-1, F3-7, F3-13 | Working, passed checks, failed, stopped | `team.status` task state and events; `run.list` attempt |
| F3-9, IX-F3.9-01/02 | Permission card | `run.status` approvals; `run.respond` |
| F3-1, IX-F3.1-11, IX-F3.14-01..03 | Composer, `@` menu, Reply | `message.send` to one member (CG-01) |
| IX-F3.7-01 | Composer Stop | `team.stop` |
| F3-8/9 placement | Team consent (no drawn reference) | `team.prepare`, `team.authorize`, `team.advance`; decision card in the thread |
| F3-3, IX-F3.3-01/02 | Map of the Conductor and members | `session.member.list`; presence per CG-07 |
| F3-3, F3-19, F3-20 | Selected panel: role, state, task, write scope | `plan.heads` task, `team.status`, agent `permission` |
| IX-F3.3-03 | Message | Opens Conversation with that agent as recipient |
| IX-F3.3-04 | Details | Dialog with the agent's configuration and runs (CG-06) |

Result (2026-12-31, F3-1 and F3-3 opened beside captures at 1440×900 and 1280×800): conversation column, goal divider, bubble, turns and composer, and the team panel and selected-node underline, follow the references. Remaining differences: the app sidebar is present on Session screens, the header type and selected-tab fill differ, "Test workspace" is an extra header control (UIR-04/07); agents use the bot icon (CG-08); two members sit in a line either side of the Conductor. Not compared on screen: F3-7, F3-9, F3-13, F3-20 and the IX-F3.9 controls, because no run was live.

## Screen → source → record matrix (Claude, 2026-12-31, self-reviewed)

All paths are under `apps/desktop/src/renderer`. "Compared" means a current capture of the built app was looked at beside the reference; it is not independent visual acceptance and no pixel score was taken. Operations are the desktop transport's; none is new in this repair.

| Screens | Source | Reads and writes | Differs from the reference |
| --- | --- | --- | --- |
| F1-5, F2-1 Home | `components/project-pages.tsx` (`Home`), `projects.tsx` | project list, `sessions` per project | No Updates, Inbox, colour scheme or bottom tiles; no workspace "New" menu |
| F2-2 board | `SessionBoard`, `boardState` | `sessions`, `team.status` | Cards are Sessions only; no task or bug cards, drag or "Add a task"; no Overview, Branches, Changelog tabs |
| F2-12 runs | `ProjectRuns` | `run.list` | A list; no run detail card, event history, Pause or Cancel |
| F3-1 sidebar | `components/session-sidebar.tsx` | loaded Sessions | No progress or queued markers |
| F2-3, F2-8..10 Conductor | `components/goal-workspace.tsx` | Conductor propose, get, decide | Goal is not editable on the card; no "new Session instead" (CG-05); no attachment |
| F3-1, F3-6, F3-14, F3-17 thread | `components/session-thread.tsx` | `message.*`, `run.list`, team records | See CG-06..11 |
| F3-2, F3-18, F4-9 Plan | `components/plan-screen.tsx` | `plan.heads`, contract and acceptance calls | Step title is the role; only the contract file chip |
| F3-3, F3-19, F3-20 Team | `components/team-screen.tsx` | `agent.list`, `session.member.*`, `task.assignments`, `team.status`, `message.*` | Garden creature art is not in the repository |
| F3-4, F4-8 Checks | `components/checks-screen.tsx` | `verification.history`, `verification.gate` | No release approval (not in the transport) |
| F2-7, F2-13, F2-14, F2-16, F3-5, F3-21, F3-22 Memory | `components/memory-sections.tsx`, `memory-workspace.tsx` | `artifact.list`/`open`, `memory.*` | No written instructions, rule switch or Undo; files show ID and kind; Map and Context delivery are the pre-V2 views |
| F5-1, F5-2, F5-3, F5-6 agents | `components/agents-pages.tsx` | `agent.*`, `run.list` | Per project, not workspace; F5-3 edits in the Settings card, with Name, Role and Access kept there and Purpose read-only; no creature picker, stored purpose, tools, write paths, skills, subagents or performance tiles |

Evidence: saved-record captures (a copy of the workspace with the authorized Codex run) and seeded captures under `apps/desktop/.cache/`; the exact folders are in SESSION-LOG.

## Reference inventory

Scope is read from each screen name and its `DESIGN.md` section: 52 core, 16 deferred, 10 awaiting a design or contract decision. It is not a visual comparison; each task compares its own references before editing.

| Reference image                       | Scope                                              | Visual comparison |
| ------------------------------------- | -------------------------------------------------- | ----------------- |
| `F1-1-empty-home.png`                 | Core · UIR-05                                      | Not yet compared  |
| `F1-2-new-project.png`                | Core · UIR-05                                      | Not yet compared  |
| `F1-3-folder-picked.png`              | Core · UIR-05                                      | Not yet compared  |
| `F1-4-home-new-menu.png`              | Core · UIR-05                                      | Not yet compared  |
| `F1-5-home-search.png`                | Core · UIR-05                                      | Compared          |
| `F1-6-home-search-none.png`           | Core · UIR-05                                      | Not yet compared  |
| `F1-7-new-feature.png`                | Decision · no task records in the desktop contract | Not yet compared  |
| `F1-8-new-bug.png`                    | Decision · no task records in the desktop contract | Not yet compared  |
| `F1-9-new-session.png`                | Decision · G-03, no visible entry point            | Not yet compared  |
| `F2-1-home.png`                       | Core · UIR-05 (Updates needs event mapping)        | Compared          |
| `F2-10-routed-new.png`                | Core · UIR-07                                      | Not yet compared  |
| `F2-11-changelog.png`                 | Deferred · changelog                               | Not yet compared  |
| `F2-12-project-runs.png`              | Deferred · project runs                            | Compared          |
| `F2-13-memory-learnings.png`          | Core · UIR-14                                      | Compared          |
| `F2-14-memory-instructions.png`       | Core · UIR-14                                      | Compared          |
| `F2-15-instructions-editing.png`      | Core · UIR-14                                      | Not yet compared  |
| `F2-16-memory-no-match.png`           | Core · UIR-14                                      | Not yet compared  |
| `F2-17-board-chat-closed.png`         | Core · UIR-05                                      | Not yet compared  |
| `F2-2-project-sessions.png`           | Decision · task lanes need mutable task status     | Compared          |
| `F2-3-conductor-chat.png`             | Core · UIR-07                                      | Compared          |
| `F2-4-overview.png`                   | Deferred · overview                                | Not yet compared  |
| `F2-5-branches.png`                   | Deferred · branches                                | Not yet compared  |
| `F2-6-branches-leo.png`               | Deferred · branches                                | Not yet compared  |
| `F2-7-memory.png`                     | Core · UIR-14                                      | Compared          |
| `F2-8-routing-proposal.png`           | Core · UIR-07                                      | Compared          |
| `F2-9-routed-existing.png`            | Core · UIR-07                                      | Not yet compared  |
| `F3-1-session.png`                    | Core · UIR-08/09                                   | Compared          |
| `F3-10-permission-allowed.png`        | Core · UIR-12                                      | Not yet compared  |
| `F3-11-permission-denied.png`         | Core · UIR-12                                      | Not yet compared  |
| `F3-12-repairing.png`                 | Core · UIR-13                                      | Not yet compared  |
| `F3-13-stopped.png`                   | Core · UIR-12                                      | Not yet compared  |
| `F3-14-mention-menu.png`              | Core · UIR-09                                      | Not yet compared  |
| `F3-15-model-menu.png`                | Decision · no per-message model in contract        | Not yet compared  |
| `F3-16-effort-menu.png`               | Decision · no per-message effort in contract       | Not yet compared  |
| `F3-17-attachments-draft.png`         | Decision · no message attachments in contract      | Not yet compared  |
| `F3-18-plan-step-open.png`            | Core · UIR-10                                      | Compared          |
| `F3-19-team-conductor.png`            | Core · UIR-11                                      | Not yet compared  |
| `F3-2-plan.png`                       | Core · UIR-10                                      | Compared          |
| `F3-20-team-needs-you.png`            | Core · UIR-11                                      | Not yet compared  |
| `F3-21-session-learnings.png`         | Core · UIR-14                                      | Compared          |
| `F3-22-session-files.png`             | Core · UIR-14                                      | Compared          |
| `F3-3-team.png`                       | Core · UIR-11                                      | Compared          |
| `F3-4-checks.png`                     | Core · UIR-13                                      | Compared          |
| `F3-5-session-memory.png`             | Core · UIR-14                                      | Compared          |
| `F3-6-tool-calls.png`                 | Decision · no tool-call stream in contract         | Not yet compared  |
| `F3-7-live.png`                       | Core · UIR-12                                      | Not yet compared  |
| `F3-8-released-ready.png`             | Decision · no release action in contract           | Not yet compared  |
| `F3-9-permission-ask.png`             | Core · UIR-12                                      | Not yet compared  |
| `F4-1-workbench-prd.png`              | Core · UIR-08                                      | Not yet compared  |
| `F4-10-terminal.png`                  | Deferred · terminal                                | Not yet compared  |
| `F4-11-preview-capture.png`           | Deferred · browser capture                         | Not yet compared  |
| `F4-12-nothing-open.png`              | Core · UIR-08                                      | Not yet compared  |
| `F4-13-agents-runs.png`               | Core · UIR-12                                      | Not yet compared  |
| `F4-14-agent-run-detail.png`          | Core · UIR-12                                      | Not yet compared  |
| `F4-15-agent-run-needs-you.png`       | Core · UIR-12                                      | Not yet compared  |
| `F4-16-comment-box.png`               | Decision · no comment records in contract          | Not yet compared  |
| `F4-17-files-hidden.png`              | Core · UIR-08                                      | Not yet compared  |
| `F4-18-maximised.png`                 | Core · UIR-08                                      | Not yet compared  |
| `F4-2-workbench-code.png`             | Core · UIR-13                                      | Not yet compared  |
| `F4-3-workbench-qa.png`               | Core · UIR-13                                      | Not yet compared  |
| `F4-4-qa-case-open.png`               | Core · UIR-13                                      | Not yet compared  |
| `F4-5-workbench-browser.png`          | Deferred · browser                                 | Not yet compared  |
| `F4-6-workbench-work.png`             | Core · UIR-12                                      | Not yet compared  |
| `F4-7-workbench-feedback.png`         | Deferred · feedback                                | Not yet compared  |
| `F4-8-receipt.png`                    | Core · UIR-13                                      | Compared          |
| `F4-9-contract.png`                   | Core · UIR-10/13                                   | Compared          |
| `F5-1-agents.png`                     | Core · UIR-06                                      | Compared          |
| `F5-2-agent.png`                      | Core · UIR-06                                      | Compared          |
| `F5-3-agent-edit.png`                 | Core · UIR-06                                      | Compared          |
| `F5-4-skills.png`                     | Deferred · skills                                  | Not yet compared  |
| `F5-5-skill.png`                      | Deferred · skills                                  | Not yet compared  |
| `F5-6-new-agent.png`                  | Core · UIR-06                                      | Compared          |
| `F5-7-tools.png`                      | Deferred · tools                                   | Not yet compared  |
| `F6-1-released.png`                   | Deferred · release                                 | Not yet compared  |
| `F6-2-inbox.png`                      | Deferred · inbox                                   | Not yet compared  |
| `F6-3-runs.png`                       | Deferred · workspace runs                          | Not yet compared  |
| `F6-4-settings.png`                   | Deferred · settings                                | Not yet compared  |
| `F6-5-home-updates-empty-project.png` | Core · UIR-05                                      | Not yet compared  |
