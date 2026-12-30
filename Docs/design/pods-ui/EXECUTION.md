# Pods UI — phased execution plan, v0.3

2026-12-29. **User approved starting the staged frontend under ADR-011; individual phase exits still require QA and user review.** TASKS.md contains both backend and UI task status. DESIGN.md and QA.md remain the reference; phase scope overrides prototype-only behavior.

## 0. How to use these documents

| File             | What it answers                                                               | Who reads it                               | When it changes                         |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------- |
| PRODUCT.md       | Who it is for, stories, flows, priority                                       | You; agents read only the IDs a task names | Scope changes                           |
| EXECUTION.md     | What to build now, in what order                                              | You and the build agent                    | Every phase                             |
| DESIGN.md        | Mac app rules, tokens, icons, components, every screen, state and interaction | Build and QA agents                        | A design decision changes               |
| QA.md            | Test cases and evidence, by phase                                             | QA agent                                   | Before each phase, then at verification |
| BUGS.md (exists) | Defects                                                                       | Everyone                                   | As found                                |

Design assets: `screens/` (78 screenshots), `assets/` (the icon set) and the interactive prototype. If the prototype and DESIGN.md disagree, DESIGN.md wins. The older 34-screen flow book is out of date (old icons).

In Flock, retain this handoff in `Docs/design/pods-ui/`. The root PRODUCT.md remains the engineering brief; this PRODUCT.md provides UI flow requirements. BUGS.md stays canonical.

Prompts for Claude Code, one session per role:

1. Approve: _"Read Docs/design/EXECUTION.md sections 1–6. Challenge the plan against the code. Change nothing."_
2. Check the spec (after you approve): _"Act as designer. For phase UI-n only, read its screens in DESIGN.md and tests in QA.md against the code. Do not code. List every question, gap or conflict."_
3. Build: _"Act as frontend engineer for UI-n. Read EXECUTION.md UI-n, the DESIGN.md screens for its flows, DESIGN.md sections 1–6 and QA.md phase UI-n. Reuse registry components. Report deviations instead of improvising."_
4. Verify (new session): _"Act as independent QA for UI-n. Run the app, execute QA.md UI-n, record evidence, log defects in BUGS.md. Do not edit implementation."_
5. Close: you review; only then start UI-(n+1).

## 1. Approved boundary

D-0 / Option B accepted 2026-12-29 ([ADR-011](../../engineering/ADRS.md)): UI-0–UI-2 may proceed in isolated frontend paths against available commands and disposable fixtures. B2/B3/B4 remain independently gated; no real project effects or native dispatch. UI-3 onward requires B4-07 and phase approval; no backend task is silently advanced. UI-0 uses a provisional read-only fixture seam; production IPC remains B6-05.

## 2. Phases

| Phase | Delivers                                              | Flows                | Size | Backend needed                                                 |
| ----- | ----------------------------------------------------- | -------------------- | ---- | -------------------------------------------------------------- |
| UI-0  | Decisions, Electron shell, transport, two risk spikes | —                    | S–M  | ADR-011; provisional fixture bridge only (B6-05 remains gated) |
| UI-1  | Shell, foundations, add project, reopen               | UF-01, 07            | M    | Exists                                                         |
| UI-2  | Goal → approved contract                              | UF-02, 03, 08 (docs) | L    | Expose Conductor                                               |
| UI-3  | Verify → repair → release                             | UF-05, 06, 08 (diff) | L    | Exists; add diff query                                         |
| UI-4  | Live execution: **journey complete**                  | UF-04                | L    | B2 gate, B4 dispatch                                           |
| UI-5A | Layered memory and context inspector                  | UF-14                | L    | B5-05/06/07 + scoped API                                       |
| UI-5B | Daily use: board, team, inbox, comments, branches     | UF-09–12             | L    | B5 coordination + message record                               |
| UI-6A | Preview, compare, feedback, QA journeys               | UF-13, 16            | L    | B6-01/02/03/05                                                 |
| UI-6B | Agents, skills, tools and configuration               | UF-15                | L    | Versioned registry contracts                                   |
| UI-7  | Observed analytics                                    | UF-17                | M    | B5-09                                                          |

**Why this sequence.** UI-0 first because transport and streaming shape every screen. UI-1 is the smallest usable thing and fixes components before they multiply. UI-3 comes before UI-4 because verification and release already work in the backend while dispatch does not; the candidate is produced outside the app, as the B4 CLI pilot does. UI-4's risk is still tackled early, by the UI-0 spike.

### UI-0 — Settle the seam

- **Objective:** remove the unknowns that would force rework. **Stories:** enables all.
- **Deliverables:** approved prototype version frozen as baseline; decisions D-0 to D-10; empty signed-or-unsigned Electron shell that reaches the backend; local transport ADR; command gap list; spike 1: streamed events into a virtualised thread (10,000 rows, stop, reconnect by cursor); spike 2: split pane with diff viewer at 1440×900.
- **Depends:** ADR-011, pinned dependency/license audit. **Excludes:** product screens, production data, live runs.
- **Accept:** each spike has measured results; every gap has an owner task. **Exit:** you approve the ADRs.

### UI-1 — Foundations and projects

- **Stories:** US-01, US-07 (read-only). **Also:** Mac menu, window, folder picker, icon set. **Screens:** shell, sidebar, Home, add-project dialog, Session list (F1.1–1.3, F2.1–2.2 as list).
- **Components:** button, input, dialog, tabs, tooltip, menu, sidebar, resizable, scroll area, badge, empty, skeleton, toast.
- **Depends:** UI-0, D-0. **Excludes:** chat, board drag, workbench, agents.
- **Accept:** real `project.register` and `sesh.list`; wrong or duplicate folder shows the typed error; empty, loading, error, long-name and 100-project states; keyboard only; survives restart.
- **Exit:** independent QA pass, registry complete.

### UI-2 — Goal to approved contract

- **Stories:** US-02, 03. **Screens:** Conductor, routing proposal, Session, Plan, Checks (definition), document viewer.
- **Components:** composer, routing card, plan stepper, check list, markdown viewer, approval bar.
- **Depends:** UI-1; Conductor command. **Excludes:** agent replies, execution, comments.
- **Accept:** nothing is created without confirmation; approval shows the revision and digest it binds; a changed revision shows approval as stale.
- **Exit:** a goal reaches an approved contract without the CLI.

### UI-3 — Proof and release

- **Stories:** US-05, 06. **Screens:** Checks (results), evidence, diff, repair and release states (F3.4, F4.2–4.4, F6.1).
- **Components:** receipt view, diff viewer, gate banner, release dialog.
- **Depends:** UI-2; B4-07; diff query; phase approval. **Excludes:** browser preview, saved journeys, scores beyond gate state.
- **Accept:** fail, stale, tampered, skipped and unknown are each distinct and block release; release needs a separate action on the current candidate.
- **Exit:** the B4 bug fixture runs fail → repair → release through the app.

### UI-4 — Live execution (upcoming detail only after UI-3)

- **Stories:** US-04. **Screens:** conversation, tool-call cards, working state, stop (F3.6–3.7).
- **Depends:** UI-3; B2-10 and B4-07 passed, dispatch enabled, message/event schema; phase approval. **Excludes:** agent-to-agent chat, @mention.
- **Accept:** stop shows requested vs confirmed; uncertain is never shown as done; reconnect loses no event.
- **Exit:** one real task, goal to release, in the app.

### UI-5A through UI-7 (outline; refine one phase at a time)

- UI-5A: F2.7/13–16 and F3.5/21/22. Workspace, project and Session memory; files, candidate/approved learnings, versioned rules, inheritance, provenance, supersession, context pack selected/omitted reasons and scope validation. Once memory API is ready, prioritize this over UI-5B; earlier promotion requires explicit approval and prerequisites.
- UI-5B: board, inbox, branches, runs, settings, Team, comments and @mention. No drag or assignment that bypasses contract gates.
- UI-6A: preview, comparison, capture, feedback and saved QA journeys. Only actual candidate-bound evidence.
- UI-6B: agent, skill and tool library with versioned permissions/configuration; no fabricated metrics.
- UI-7: observed usage and performance analytics, unknown explicit.
  The existing QA.md UI-5/UI-6 cases retain IDs; map them to these phases by flow. Tests requiring unimplemented functionality are blocked/deferred, not passed. UI-3+ depends on B4-07.

## 3. Component strategy

No product frontend or component code exists to reuse; `apps/dev-dashboard` is test tooling. The prototype imitates shadcn styling with hand-written CSS, so it is a visual reference, not code.

**Selected:** React, TypeScript, Vite, Tailwind, **shadcn/ui on Base UI**, inside Electron, with the Pods Garden icon set for every icon (no Lucide). Base UI is now shadcn's default, and T3 Code's web app at the pinned commit also uses `@base-ui/react`, React, Tailwind, TanStack Router, Zustand, `@pierre/diffs` and `@legendapp/list`. Reusing those last two for diffs and long threads is proposed, pending spike 1 and 2 and a licence check.

Order: existing project component → shadcn → customised shadcn → custom (with a written reason). Keep owned primitives and variants in a shared registry, with a component playground and visual/keyboard/state tests. TanStack Router and Zustand when needed; Legend List, Pierre Diffs, dnd-kit, TanStack Table, react-markdown, xterm.js, Storybook and Playwright are phase-specific candidates, not blanket dependencies. Pin versions/licenses and lock only after validation. Likely custom: tool-call card, routing card, gate banner, plan stepper, agent mark. The registry is DESIGN.md section 5.

## 4. Architectural uncertainties

1. **No production API for a UI.** The CLI runs one command and exits; no server, subscription or push. ADR-011 proposes typed IPC and a provisional fixture-only CLI read bridge; production transport remains B6-05.
2. **No conversation data.** No message or agent record in the domain; the prototype's central screen has nothing behind it.
3. **Native execution unproven through Pods.** Provider spikes worked, but both later live tasks (Codex and Claude) failed to complete; B2-10 blocked.
4. **T3 as "foundation".** ADR choice is to drive an installed T3, not fork its UI, so the shell is new. A fork would change UI-1.
5. **Mac shell:** Electron, the easiest route here because the backend is already TypeScript on Node. Check in UI-0 that the backend (`node:sqlite`, Node 24.4.1) runs on the Node version Electron bundles.
6. **Provider data:** billing account and effort level are not observable; usage may be unknown. The UI must show unknown.

## 5. Decisions needed from you

| ID   | Question                                                                          | Recommendation                                        |
| ---- | --------------------------------------------------------------------------------- | ----------------------------------------------------- |
| D-0  | Frontend rule (section 1)                                                         | Accepted: Option B, ADR-011                           |
| D-1  | "Session" (your latest) vs "Sesh" (brief, code)                                   | Session in UI, `sesh` in code; handoff baseline       |
| D-2  | Plan: own tab, or inside Conversation with a compact modal (open canvas comment)? | Inside Conversation                                   |
| D-3  | Persistent named agents and subagents: backend has roles only                     | Show roles until UI-6                                 |
| D-4  | Only 1440×900: what happens in a smaller window?                                  | Minimum 1280 wide; workbench overlays                 |
| D-5  | Workbench squeezes documents to about 200px with files open                       | Collapse file column below 420px of document          |
| D-6  | Mac shell                                                                         | Electron selected; install and security spike pending |
| D-7  | Do you own Mind Garden, or have the right to ship it?                             | Confirm before UI-1 ships                             |
| D-8  | Is the current prototype the approved baseline?                                   | Approve per phase, not all at once                    |
| D-9  | The prototype now shows five colour schemes, one light; you asked for dark only   | Do not build the picker                               |
| D-10 | Apple Developer account for signing                                               | Needed before sharing the app with anyone else        |

## 6. Shared rules for every phase

Mandatory: design tokens only (black neutral theme, no teal accent); registry components; keyboard and visible focus; reduced motion; every screen defines empty, loading, error, unavailable and long content; unknown is shown as unknown; nothing shown as verified without a receipt; no T3 or Friday branding. Adaptable: internal component structure and state management inside those rules.

## Progress

| Phase       | Status                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Plan v0.3   | Early phases authorized, phase approvals remain                                                                                 |
| UI-0        | Blocked: tokens/icon lookup and fixture bridge implemented unverified; shell dependency acquisition and frontend branch pending |
| UI-1 onward | Not started                                                                                                                     |

## 2026-12-30 local backend testing exception

User authorized UI-3/4 implementation with self-review for this iteration before prior frontend acceptance/start gates. This permits the scoped local backend-test slice, not phase acceptance or later UI phases. Existing Graphite/registry/interaction requirements stay binding. Current Workbench/evidence/execution support and unsupported backend contracts are recorded in tests/UI-3-4.md and the frontend implementation contract. No uncommitted backend incorporation, fabricated agent output or implicit live dispatch.
