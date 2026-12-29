# Pods UI — phased execution plan, v0.2 DRAFT
2026-12-28. **For approval. The full design specification (DESIGN.md) and tests (QA.md) are written; no code yet.** Task IDs `UI-n` do not replace `TASKS.md` (`B0`–`B7`), which stays the single backend queue.

## 0. How to use these documents
| File | What it answers | Who reads it | When it changes |
| --- | --- | --- | --- |
| PRODUCT.md | Who it is for, stories, flows, priority | You; agents read only the IDs a task names | Scope changes |
| EXECUTION.md | What to build now, in what order | You and the build agent | Every phase |
| DESIGN.md | Mac app rules, tokens, icons, components, every screen, state and interaction | Build and QA agents | A design decision changes |
| QA.md | Test cases and evidence, by phase | QA agent | Before each phase, then at verification |
| BUGS.md (exists) | Defects | Everyone | As found |

Design assets: `screens/` (78 screenshots), `assets/` (the icon set) and the interactive prototype. If the prototype and DESIGN.md disagree, DESIGN.md wins. The older 34-screen flow book is out of date (old icons).

In the Flock repo: PRODUCT.md replaces the current one (old text intact, UI section appended). Put EXECUTION.md, DESIGN.md, QA.md, `screens/` and `assets/` together in `Docs/design/`. BUGS.md stays as it is.

Prompts for Claude Code, one session per role:

1. Approve: *"Read Docs/design/EXECUTION.md sections 1–6. Challenge the plan against the code. Change nothing."*
2. Check the spec (after you approve): *"Act as designer. For phase UI-n only, read its screens in DESIGN.md and tests in QA.md against the code. Do not code. List every question, gap or conflict."*
3. Build: *"Act as frontend engineer for UI-n. Read EXECUTION.md UI-n, the DESIGN.md screens for its flows, DESIGN.md sections 1–6 and QA.md phase UI-n. Reuse registry components. Report deviations instead of improvising."*
4. Verify (new session): *"Act as independent QA for UI-n. Run the app, execute QA.md UI-n, record evidence, log defects in BUGS.md. Do not edit implementation."*
5. Close: you review; only then start UI-(n+1).

## 1. Blocking fact
`AGENTS.md` says no frontend until backend **B4 is accepted and you ask**. Today B2 is not gated, B2-10 and B4-07 are blocked, and most B3/B4 work is implemented but unverified. So this plan can be approved now, but UI code needs one of:

| Option | Effect |
| --- | --- |
| A. Keep the rule | Design documents only until B4-07 |
| **B. Amend by ADR (recommended)** | UI-0 to UI-2 proceed against fixtures and existing commands, in their own paths; no claim of live agents. Backend gates unchanged |
| C. Drop the rule | Not advised: UI would be built on an unfrozen contract (frozen only at B4-06) |

## 2. Phases
| Phase | Delivers | Flows | Size | Backend needed |
| --- | --- | --- | --- | --- |
| UI-0 | Decisions, Electron shell, transport, two risk spikes | — | S–M | ADR; B6-05 pulled forward |
| UI-1 | Shell, foundations, add project, reopen | UF-01, 07 | M | Exists |
| UI-2 | Goal → approved contract | UF-02, 03, 08 (docs) | L | Expose Conductor |
| UI-3 | Verify → repair → release | UF-05, 06, 08 (diff) | L | Exists; add diff query |
| UI-4 | Live execution: **journey complete** | UF-04 | L | B2 gate, B4 dispatch |
| UI-5 | Daily use | UF-09–12 | L | B5-04, message record |
| UI-6 | Workbench preview, memory, agents, skills | UF-13–17 | XL, split later | B5, B6 |

**Why this sequence.** UI-0 first because transport and streaming shape every screen. UI-1 is the smallest usable thing and fixes components before they multiply. UI-3 comes before UI-4 because verification and release already work in the backend while dispatch does not; the candidate is produced outside the app, as the B4 CLI pilot does. UI-4's risk is still tackled early, by the UI-0 spike.

### UI-0 — Settle the seam
- **Objective:** remove the unknowns that would force rework. **Stories:** enables all.
- **Deliverables:** approved prototype version frozen as baseline; decisions D-0 to D-10; empty signed-or-unsigned Electron shell that reaches the backend; local transport ADR; command gap list; spike 1: streamed events into a virtualised thread (10,000 rows, stop, reconnect by cursor); spike 2: split pane with diff viewer at 1440×900.
- **Depends:** nothing. **Excludes:** product screens.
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
- **Depends:** UI-2; diff query. **Excludes:** browser preview, saved journeys, scores beyond gate state.
- **Accept:** fail, stale, tampered, skipped and unknown are each distinct and block release; release needs a separate action on the current candidate.
- **Exit:** the B4 bug fixture runs fail → repair → release through the app.

### UI-4 — Live execution (upcoming detail only after UI-3)
- **Stories:** US-04. **Screens:** conversation, tool-call cards, working state, stop (F3.6–3.7).
- **Depends:** B2-10 passed, dispatch enabled, message/event schema. **Excludes:** agent-to-agent chat, @mention.
- **Accept:** stop shows requested vs confirmed; uncertain is never shown as done; reconnect loses no event.
- **Exit:** one real task, goal to release, in the app.

### UI-5 and UI-6 (outline only)
UI-5: board, inbox, comments and @mention, branches, runs, settings. UI-6: preview and compare, memory, agents, skills, journeys, analytics; to be split once their backend exists. Criteria are written when they become upcoming.

## 3. Component strategy
No product frontend or component code exists to reuse; `apps/dev-dashboard` is test tooling. The prototype imitates shadcn styling with hand-written CSS, so it is a visual reference, not code.

**Recommendation:** React, TypeScript, Vite, Tailwind, **shadcn/ui on Base UI**, inside Electron, with the Pods Garden icon set for every icon (no Lucide). Base UI is now shadcn's default, and T3 Code's web app at the pinned commit also uses `@base-ui/react`, React, Tailwind, TanStack Router, Zustand, `@pierre/diffs` and `@legendapp/list`. Reusing those last two for diffs and long threads is proposed, pending spike 1 and 2 and a licence check.

Order: existing project component → shadcn → customised shadcn → custom (with a written reason). Likely custom: tool-call card, routing card, gate banner, plan stepper, agent mark. The registry is DESIGN.md section 5.

## 4. Architectural uncertainties
1. **No API for a UI.** The CLI runs one command and exits; no server, subscription or push. Local HTTP vs IPC is undecided (B6-05, ADR-010).
2. **No conversation data.** No message or agent record in the domain; the prototype's central screen has nothing behind it.
3. **Native execution unproven through Pods.** Provider spikes worked, but both later live tasks (Codex and Claude) failed to complete; B2-10 blocked.
4. **T3 as "foundation".** ADR choice is to drive an installed T3, not fork its UI, so the shell is new. A fork would change UI-1.
5. **Mac shell:** Electron, the easiest route here because the backend is already TypeScript on Node. Check in UI-0 that the backend (`node:sqlite`, Node 24.4.1) runs on the Node version Electron bundles.
6. **Provider data:** billing account and effort level are not observable; usage may be unknown. The UI must show unknown.

## 5. Decisions needed from you
| ID | Question | Recommendation |
| --- | --- | --- |
| D-0 | Frontend rule (section 1) | Option B |
| D-1 | "Session" (your latest) vs "Sesh" (brief, code) | Session in UI, `sesh` in code |
| D-2 | Plan: own tab, or inside Conversation with a compact modal (open canvas comment)? | Inside Conversation |
| D-3 | Persistent named agents and subagents: backend has roles only | Show roles until UI-6 |
| D-4 | Only 1440×900: what happens in a smaller window? | Minimum 1280 wide; workbench overlays |
| D-5 | Workbench squeezes documents to about 200px with files open | Collapse file column below 420px of document |
| D-6 | Mac shell (you asked for a Mac app) | Electron |
| D-7 | Do you own Mind Garden, or have the right to ship it? | Confirm before UI-1 ships |
| D-8 | Is the current prototype the approved baseline? | Approve per phase, not all at once |
| D-9 | The prototype now shows five colour schemes, one light; you asked for dark only | Do not build the picker |
| D-10 | Apple Developer account for signing | Needed before sharing the app with anyone else |

## 6. Shared rules for every phase
Mandatory: design tokens only (black neutral theme, no teal accent); registry components; keyboard and visible focus; reduced motion; every screen defines empty, loading, error, unavailable and long content; unknown is shown as unknown; nothing shown as verified without a receipt; no T3 or Friday branding. Adaptable: internal component structure and state management inside those rules.

## Progress
| Phase | Status |
| --- | --- |
| Plan and specification v0.2 | Awaiting approval |
