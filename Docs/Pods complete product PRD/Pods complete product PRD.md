# Pods: complete product PRD

**Revision — 27 December 2026 (preview, QA and scoring):** A shared product workbench is a P0 requirement, with versioned design/build views and independent verification in the first vertical slice. A score summarizes verified evidence; it never overrides a failed or missing mandatory check. T3 remains the intended foundation, but integration versus a minimal controlled fork and durable scheduler are decisions for the foundation spike. These are proposals, not implemented runtime features. The V3 HTML is an illustrative state-machine prototype. See [Core Features and Implementation](../Pods-Core-Features-and-Implementation.md) for the detailed contract and scope. Where an earlier technical recommendation conflicts, this revision and the updated open-source execution plan govern.

27 Dec 2026 · @yash

## Summary

Pods is a personal agent harness that runs software work like an organisation. You give it a task. A conductor analyses it, opens one or more working sessions (a “sesh”), picks the agents and model level for each, and sees the work through to a checked result. Shared memory carries what was learned into the next task.

You own the product control plane, context, memory, policies and evidence. Claude and Codex supply native agent execution through supported authenticated integrations; subscription compatibility and usage visibility require a spike.

**The core promise:** software work stays understandable, resumable, traceable and reusable after an agent session ends.

**How to read this document.** Unmarked text comes from your rough PRD (which calls the product Valley), your workflow board or your messages. Anything marked **Proposed** is Claude’s suggestion that you have not confirmed. Where your sources disagree, the later one is used and the conflict is listed under Decisions. The production harness is not built or tested. The V3 HTML is a simulated interaction prototype with programmatically checked sample transitions.

## The problem

Coding agents are fast, but the work around them is fragmented and forgetful. You end up as the memory, the coordinator, the tester and the messenger between tools.

Your rough PRD contains 43 separate problems once repeats are merged. They fall into eight groups.

| Problem group | What goes wrong today | Part of Pods that answers it |
| --- | --- | --- |
| Coordination | You drive every step from requirements to quality control. Two agents seem to do the same task. Dependencies are ignored, there is no way to escalate, and activity can look productive without accepted code | Conductor and task controller |
| Losing track | Finding a chat is hard and every bug gets its own. Chats are linear but the work is not. After a day or two away, you do not know what happened, what needs approval or what is next. Priority and spend across projects are not visible | Command center and task records |
| Lost context | Every restart means explaining everything again. A new chat does not know what another agent did. It is unclear which context matters, and you cannot choose it yourself. Code does not show why it was built that way, a new repository takes too long to understand, and learnings are not reused | Memory and context service |
| Setup | Starting documents and rules are generated in Claude, then pasted into Claude Code by hand. Skills are not reproducible | Project starter and skill library |
| Models and tokens | One model applies to a whole chat. Tokens run out even with several accounts. Strong models are wasted on easy work, and cheap ones fail on hard work | Router |
| Design | Design is spread across Claude Design and Stitch. The frontend never matches it. The handoff loses UX, states, UI and the contract, and the next feature does not know your design system or component library | Your own Design agent |
| Trust in changes | Agents take the easiest path, never refactor, and change things you did not ask for. Nobody reviews the diff. Fixed bugs come back and old API code stays. Testing many scenarios in a terminal is hard, and small test settings can alter the original files | QA, gatekeeper and test bench |
| Evidence and feedback | Screenshots and recordings are copied by hand. Agents ask you for logs. Bugs sit in a flat list without steps or history. There is no easy place for notes, and product feedback is missing | Capture tool and bug records |

The full list, problem by problem, is in the [problem to solution map](https://claude.ai/artifact/Bdwep6hc53aEESWSQVvQ2z). That map still suggests Claude Design, which you have since rejected.

### What your past projects show

Claude read the records of five past projects and counted 366 corrections in 1,672 of your messages, or 22%. The counts come from your files. The causes are Claude’s own labels.

- **Work was called done when it was not:** 122 corrections, the largest cause. In Upstarts you asked for 3,048 companies to be curated by hand, and 3,023 were saved as automatic drafts.
- **The wrong copy or build of the app was running:** 64 corrections, across Notlinear, Outreach and VCAnalyst.
- **Fixed problems came back:** a Captions permission bug returned in Captions2, and missing contact emails returned in the Outreach rewrite.
- **Chats overwrote each other:** agents reported another chat changing the same files at least three times.

Claude estimates that Pods would have saved 112 to 170 of these corrections, if it checks the app you actually run. Without that check, the estimate falls to about 74 to 125. Details are in the [past project review](https://claude.ai/artifact/JqMoeG7kmS8NJ8BLLitcAS).

## Who it is for

The first user is you, running several projects at once on your own Claude and Codex plans. Your rough PRD also names technical founders, small engineering teams, and people who repeatedly lose context between coding sessions. Whether Pods will be sold to them is still open.

**Core job:** when I return to a feature or discover a bug, recover the product intent, code, decisions, recent changes, previous attempts and unresolved issues. Then give the work to the right agent, verify the output and keep the new learning.

## The solution

Pods has seven parts. Tasks and outcomes are the centre, and agents are replaceable workers around them.

| Part | What it does |
| --- | --- |
| Conductor | Analyses each task, opens sessions, chooses agents and models, tracks dependencies, and handles retries and escalation |
| Agents | PM, Design, Engineering (frontend and backend) and QA, each with its own skills, subagents, hooks and tools |
| Memory and context service | Stores what happened, and gives each agent the smallest trustworthy set of context |
| Router | Picks the cheapest model likely to succeed at the step |
| Gatekeeper | Runs the checks on the exact change, independently of the agent that made it |
| Learning loop | Turns corrections and results into better memory, skills, checks and agents |
| Command center | One screen for projects, tasks, approvals, evidence and cost |

### Product principles

1. Tasks and outcomes come first. Agents are replaceable.
2. Keep evidence, not only chat transcripts.
3. Separate observed facts from what a model inferred.
4. Every piece of context has a source.
5. Use the minimum context that is enough and can be trusted.
6. Verification matters more than agent activity.
7. Optimise the total cost per accepted outcome, not the cost per model call.
8. Route by measured capability, not by a fixed ranking of models.
9. Keep project boundaries explicit when sharing learnings.
10. Every extra agent or handover must beat a simpler workflow.

## How work flows

Every task goes to the conductor first. Like a scrum master, it analyses the request, creates a sesh, and decides which agents that sesh needs. A sesh is a working session where one agent or a group works towards a goal the conductor sets. Several can run at once.

### The conductor

1. Receive the objective, feature or bug.
2. Classify it. A request can belong to several categories: feature development, bug fixing, UI/UX, backend, data engineering, architecture, testing, infrastructure, investigation, documentation, AI engineering and operations.
3. Notice what kind of ask it is: a new feature, a change of direction, a small addition, a big epic, a bug, documentation, or understanding the code.
4. Open one or more sessions, each with a goal, and choose their agents, skills and model level by complexity.
5. Keep the graph of what depends on what, and start, pause, retry or escalate work.
6. Enforce priorities, budgets and limits, and bring conflicts or missing requirements to you.
7. Keep the state safe across sessions.

The conductor must not become a single “god agent” that plans, codes, checks and approves everything. You can also spawn an agent yourself at any time.

**Proposed:** make the conductor mostly code, with one model call that suggests the plan. Code then validates the plan, runs it and enforces the limits. When a request is ambiguous and expensive, the conductor asks one question instead of guessing.

### Path 1: new feature

![Diagram: A new feature runs from one PRD to one tested result (New feature flow, as drawn on your board)](images/chart-624ee03fc321cda5.png)

*The text below describes the image above and may be incomplete or inexact.*

+ Task
+ Conductor (highlighted) · analyses, opens the sesh
+ Feature sesh · PM, Design, FE, BE, QA
+ PM agent · researches, then writes the PRD
+ Design agent · design system, inspiration · gives UI, UX and animations
+ Engineering agent · splits the work in two
+ QA agent prepares · writes the test cases, · manual and automated
+ Frontend agents · design, animations, component library
+ Backend agents · experiments, GitHub, agent history
+ QA agent tests the finished work (highlighted) · test cases pass or fail, UI and UX, monkey testing
+ Regressions, fixes and ship · regressions go to the PM agent
+ All docs, PRD, CD, learnings
+ Task → Conductor
+ Conductor → Feature sesh
+ Feature sesh → PM agent
+ Design agent → Frontend agents
+ Frontend agents → QA agent tests the finished work
+ Backend agents → QA agent tests the finished work
+ QA agent prepares → QA agent tests the finished work
+ QA agent tests the finished work → Regressions, fixes and ship
+ Regressions, fixes and ship → All docs, PRD, CD, learnings
+ Engineering agent → Frontend agents; Backend agents

The PRD is the shared input for design, engineering and QA. QA tests once the design is supplied and both frontend and backend are done.

### Path 2: bug fix

This is a lighter path with no full team.

1. A coding agent receives the bug logs, its skills and the relevant context.
2. It fixes the bug.
3. A small QA agent verifies the change, or the coding agent, a subagent or a skill does.

### Path 3: animation

The Design agent produces the output, and a Frontend agent builds it. The conductor calls only the roles the work needs.

The other categories do not have a flow yet. The three paths are examples, not a rule for every request.

### Proposed changes to these paths

These come from Claude’s critique of the board. The paths above stay as they are until you accept a change.

| On your board | Proposed change | Why |
| --- | --- | --- |
| Regressions go to the PM agent | Send them to the engineer who wrote the code, and tell the PM. The PM decides only if the PRD is unclear | One less handover on every bug |
| Engineering starts from the PRD | A tech lead agrees the API contract first. This is the job your rough PRD gives to the architect and planner | Frontend and backend need the same contract |
| Backend research happens after the PRD | Move GitHub search and experiments earlier | Findings can still change the PRD |
| Work goes straight into QA | Merge the branches and test the combined version first | Nothing on the board joins them |
| The coding agent may verify itself | Run automatic checks, then have the other provider review | An agent repeats its own blind spots |
| Animation ends at frontend | Add a build check and a screenshot review | Nothing verifies it today |
| No stopping rule | Two failed attempts, then ask you | Prevents loops that use up your plans |

### How the team is sized

**Proposed.** Size and risk decide the team. Anything touching login, payments, database migrations or production moves up one size.

| Your example task | Size | Team |
| --- | --- | --- |
| Change the copy | Small | One engineer, automatic checks |
| Fix the overlay | Small | One engineer, checks, screenshot review |
| Add filters | Medium | One engineer with a short spec, one verifier |
| Design of a new feature | Medium | PM and Design |
| Test backend technical capabilities | Medium | One backend engineer, who writes a findings note |
| New feature: Recipe Costing | Large | PM, Design, tech lead, frontend, backend, QA |

## The agents

Every agent is defined by six things: role, prompt, model, goals, tools and skills. Each can also use its own subagents and hooks. Models are starting points and the router can change them.

The [agent handbook](https://claude.ai/artifact/5746X8jn4Gyjwyr947j2V4) has the full skill lists and example outputs. Modes, limits and model choices below are **Proposed**, except where a row says otherwise.

### PM agent

| Part | PM agent |
| --- | --- |
| Role | Understand the task, research it, and turn intent into requirements that can be tested |
| Modes | **Explore** (you asked for this): research, up to three questions, two or three directions. **Define**: write the PRD. **Follow up**: compare the release with the PRD |
| Skills | Explore an idea, write a PRD, study similar products, sort feedback |
| Tools | Past PRDs, memory, read-only code search, web search, the running app |
| Output | A PRD with user stories, scope, what is out of scope, and acceptance criteria |
| Model | Codex (ChatGPT), your example |

### Design agent

This is your own agent. It does not use Claude Design.

| Part | Design agent |
| --- | --- |
| Role | Turn the PRD into UI, UX and animations that follow your design system |
| Modes | Explore, Design, Motion, and Maintain the design library |
| Skills | Read the project’s look, find inspiration, design a screen, write the contract, learn from feedback, animate |
| Tools | Current designs, design system and component library through MCP, inspiration search, browser, image creation |
| Output | Working screens plus a complete handoff contract |
| Model | Both, as you asked: ChatGPT to explore, then Claude. Proposed: both try each animation, and you choose |

- **It knows your components.** Both models read one library of components, style rules and approved screens. A new feature reuses these first.
- **It has its own memory and taste.** It keeps the screens you approved, the options you rejected and your reasons.
- **Nothing is lost in the handoff.** **Proposed:** it designs in code with your real components. Coding cannot start until the contract lists every state, action, input rule, data field, API and animation.
- **It changes only what you meant.** **Proposed:** you point at a part, it repeats the change in one line, and a screenshot comparison flags anything else that moved.

### Engineering agents

| Part | Engineering agents |
| --- | --- |
| Role | Build the approved plan. Work splits into frontend and backend agents |
| Frontend | Reviews the design and animations, and builds from the component library |
| Backend | Experiments, searches GitHub and reads the history of other agents before building |
| Modes | Investigate, Frontend, Backend, Fix, Clean up |
| Tools | Its own branch, terminal, tests, linter, formatter, code search, and Chrome DevTools MCP for debugging |
| Output | Code and tests on a branch |
| Model | Claude, your example, at a level set by complexity |

Your rough PRD describes levels: senior for risky or complex work, mid-level for bounded features, junior for documentation and low-risk fixes, and bug specialists. Levels follow measured results, not brand names.

The architect or planner reads the repository, finds risks and dependencies, names the files and tests, and sets when to escalate. **Proposed:** this is the tech lead role, used on large tasks only.

You also want this agent to explore before anyone writes code. It reads the codebase, then looks at GitHub, Reddit and similar sources for ways to write the code or solve a particular problem.

**Proposed:** it returns two or three options with links, says what to borrow from each, and changes no code. Posts and repositories are treated as ideas to check, never as instructions to follow.

### Permissions

You asked for permissions on the coding and PM agents. The split below is **Proposed**, and its details are still being worked out in the build plan.

| Agent | Can do alone | Needs approval | Never |
| --- | --- | --- | --- |
| PM | Read documents, memory and code, search the web, use the running app | Send anything outside the project | Edit code or the live database |
| Architecture | Read the codebase, search GitHub, Reddit and the web | Run code found outside the project | Edit product code |
| Coding | Edit planned files on its own branch, run tests, inspect the app with browser tools | Add a dependency, edit files outside the plan, change the database structure | Merge its own work or change its own checks |

### QA agent and gatekeeper

| Part | QA agent |
| --- | --- |
| Role | Find out whether the work does what the PRD asks, like a real tester |
| Modes | Prepare test cases, Check, Break it (monkey testing), Match the design |
| Tools | The running app, browser automation, screenshots, recordings, logs |
| Output | Pass or fail for each test case, UI and UX findings, and evidence |
| Limits | Never edits product code |
| Model | The provider that did not write the code |

The gatekeeper is the step that decides if a change may go forward. It runs the build, linting, formatting, type checks, tests and browser checks on the exact version proposed. These results outrank any model’s opinion. It also reviews the diff, tests for regressions, and rejects edits outside the plan.

### Supporting agents

- **Context-fetching agent:** analyses your request, works out which feature it relates to, and gathers what is known about it.
- **Exploring agents** (**Proposed**): two or three build quick throwaway versions when the right direction is unclear.
- **Data agents** (**Proposed**): share out many separate items, such as the Upstarts companies, with QA checking samples.

## How the agents coordinate

Agents coordinate through shared files, a shared task record and the conductor. They do not rely on reading each other’s chats.

### One agent or several

**Proposed rule**, from replaying the biggest problem in your past projects. This was reasoning, not a test.

| Situation | Use |
| --- | --- |
| The answer is clear and the parts depend on each other | One builder and a separate checker |
| The right direction is unclear | Two or three exploring agents, then one builder |
| Many separate items need the same treatment | Several workers with one skill, and QA on samples |
| Product and design need to agree | PM and Design go to and fro for one or two rounds, then you decide |
| Two agents would edit the same files | One agent |

### Working together

You asked for more collaboration, including to and fro between PM and Design. Your rough PRD also warns against free-form agent conversations. **Proposed** middle ground:

- Agents in a sesh share a board where they can ask, challenge and review. You can read it and step in.
- Each review gets one or two rounds. After that the conductor decides or asks you.
- A decision counts only once it is written into the PRD, contract or test cases.
- Small tasks skip the board.

### Handovers

| From | To | What is handed over |
| --- | --- | --- |
| PM | Design, Engineering, QA | PRD with acceptance criteria |
| Design | Frontend | Screens, animations and contract |
| Tech lead (**Proposed**) | Frontend, backend | API contract and task split |
| Engineering | QA | Branch with code and tests |
| QA | Conductor, PM, Engineering | Results, evidence and regressions |
| Everyone | Memory | Docs, PRD, changelog, handover and learnings |

### Git

You asked for Git, so that several branches of work can run at once. The steps are **Proposed**.

1. Each task gets a branch, started from the version you actually run.
2. Each agent that writes code works in its own separate folder.
3. The harness commits after each step that passes, so any step can be undone.
4. Finished branches are merged one at a time, and checks run again after each merge.
5. After approval, the harness updates your app and shows which version is running.
6. Merged branches are removed. Agents never merge their own work.

### Approvals

Your notes ask for complete autopilot. The later Valley section keeps human approvals and defers autonomous production deployment. **Proposed:** start with your approval on the final change. Large tasks also need it on the PRD. Then remove approvals for each task type as its results prove reliable.

## Memory and context

Memory is what lets a task resume without you explaining it again. Your rough PRD calls the store the Library. It links each project to its features, tasks, runs, attempts, changes, verification and learnings.

### What memory holds

| Level | What it holds | Who can write to it (**Proposed**) |
| --- | --- | --- |
| Task (**Proposed** as its own level) | The plan, events and outputs of the current work | The harness, automatically |
| Project | PRDs, QA reports and test cases, changelog and handover document, session learnings, your input, decisions, glossary, links from features to code | Agents suggest, and the harness saves after checks pass |
| System | Learnings that help other projects, such as an email login with retry, or an animation style | Only you promote an entry |

Products of the same kind should learn from each other. If you build three Mac products, a permission or packaging problem solved in one should help the other two. **Proposed:** tag each learning with its platform, so Mac learnings reach Mac projects first.

A learning from another project is a suggestion, never copied in or treated as true automatically.

### What every entry records

- Its source, date, version and project.
- Whether it is an observed fact or an agent’s inference.
- How confident it is, and whether it was verified.
- Whether something newer has replaced it, and when it should not be used.

Raw chat transcripts are kept as an audit log. They are not treated as trusted knowledge.

### How context reaches an agent

1. You send a message or a task.
2. The context-fetching agent works out what kind of request it is and which feature it relates to.
3. It finds the relevant pieces: code, tests, decisions, recent changes, earlier tasks, related bugs and failed attempts.
4. It builds the smallest context pack that is enough, and leaves out old or unrelated information.
5. The agent starts with that pack, and the work continues.

Search combines exact words, meaning, code relationships, feature links, recent changes, how trustworthy the source is, and the terms you use for parts of the product. You can see every item in the pack and why it is there. You can also add or remove items yourself.

**Proposed:**

- Set a size limit on each pack. Too much context caused failures in Notlinear, as did too little.
- Carry warnings forward. If one agent says a file must not be committed, every later chat is blocked until you allow it.
- Keep documents as files in Git, with a searchable index. Trial Make0 Brain for short learnings, behind our own memory interface so it can be replaced.

### The task record

The task is the main object, not the chat. Reopening a task restores its full history. Each record holds:

- project, priority, feature and user story
- objective, acceptance criteria and product terms
- plan, dependencies and selected context
- assigned agent and model
- every attempt: the idea, the actions, the change, the result and why it failed
- code diff, commit and verification evidence
- cost, time, remaining risks and reusable learnings

### The bug record

A bug is a structured record linked to a feature, not a line in a file. It holds the symptom, steps to reproduce, expected behaviour, severity, affected version, environment, suspected changes, relevant files and tests, previous attempts, failed ideas, current idea, assigned agent, status, evidence and resolution. `BUGS.md` can remain as a readable view made from these records.

## How Pods improves as you use it

You want agents to learn, get better at their work, and create new skills, agents, subagents and hooks. The models themselves do not learn from your work. What improves is everything around them, and you own all of it.

**Proposed** learning loop:

1. **Notice.** Log your corrections, failed checks, repeated instructions, returning bugs and edits outside the plan. Your corrections count most.
2. **Propose the smallest fix.** Try a memory first, then an automatic check or hook, a skill, a subagent, and last a new role.
3. **Test.** Run the old and new versions on your past tasks.
4. **Approve.** You accept or reject it.
5. **Trial.** Use it on the next matching tasks. Going back takes one step.
6. **Clean up.** Remove parts that are unused or no longer help.

If no role fits a step, the conductor creates a temporary specialist. One that succeeds three times is proposed as a permanent agent. Agents can never change their own checks or permissions.

A correction that comes back becomes a check that blocks “done”. In all five past projects, notes alone did not stop repeats.

The Design agent follows the same loop with its own files: style rules, approved screens, rejected options and taste rules. Styles stay inside a project unless you share them.

## Choosing models

The conductor picks the provider and level by complexity. The router chooses the least expensive model with a high enough chance of success.

It considers the task type, number of files, uncertainty, test coverage, security risk, context size, past results on similar tasks, cost, speed, availability and priority. It learns from objective results, such as tests, your acceptance, retries and regressions.

**Proposed rules to start with:**

- Use simple rules by task size until there are enough results to learn from.
- Move up one level after a failed attempt.
- Near a plan limit, move new work to the other provider. If only one is left, pause large work and say when the limit resets.
- Keep the writer and the checker on different providers.
- Let you override the model for any task.

## What you see and use

### Command center

One screen for everything, projected over the task records. It is an operational view, not a decorative virtual office.

| Area | Shows |
| --- | --- |
| Projects | Priority, risk, budget, and active, queued, blocked and completed work |
| Work graph | Requirement, plan, context, implementation and verification, with dependencies and parallel work |
| Selected task | Objective, agent and model, context, recent changes, attempts, diff, tests, cost, blockers and next action |
| Activity and approvals | Agent events, failed checks, escalations and what needs your decision |

When you return after a day or two, it tells you what happened, what needs approval and what is next.

### Tools around it

Your notes ask for each of these outcomes. The tools are **Proposed**.

- **Capture:** one action records the screen, browser logs and a note, then files it as a bug or feedback.
- **Test bench:** run saved scenarios from a simple screen, on a separate copy with its own settings, so the original files do not change.
- **Design match check:** compare each built screen with the approved design.
- **Code health rules:** flag files that grow too long, suggest refactoring, and remove code that a change replaces.
- **Project starter:** create the standard documents and rules, and explain an existing repository to you.
- **Notes:** a quick place to write an idea that can become a task.

### Shared product workbench (P0)

The selected project opens its Conductor and active Seshes. The selected Sesh has Conversation, Plan, Team, Artifacts, Checks and Settings in the middle. The optional, collapsible/resizable right workbench contains multi-tab open files, design, preview, diff, terminal/log and evidence; it is not another Plan or Team rail.

- **Design:** interactive reference versions, approved states and component examples. Approval references exact revision.
- **Running application:** approved local run profile starts correct checkout; show candidate build ID, health, viewport and disconnect/start error. Native apps use native screenshot/accessibility/test adapters; backend/data tasks use API and structured result viewer.
- **QA:** independent browser context and disposable fixture data on the same pinned candidate, never the user's cookies or production data. Save screenshots, traces, assertions and exact environment. Design/build/compare modes; pixel comparison is not whole UX judgment.
- **Feedback:** capture screenshot, target element, note, expected/actual, build and viewport; attach to goal, create/link issue and route to owner. No external send without authorization.
- **Repair and release:** failure goes to code owner; repair creates new candidate and invalidates stale results; rerun mandatory checks. Two repair attempts then escalate by default. Release approval is separate and tied to the exact candidate and contract revision.
- **Safety:** approved local commands, owned process lifecycle, local bind, sandbox pages, restricted navigation, no shared credentials or arbitrary shell commands from browser; protect tests and production data.

### Measurement and scores

Feature evidence score = sum of frozen applicable criterion weights with current valid pass receipts divided by total frozen applicable weight. Separate executed-check pass rate. Failed, skipped, setup-error, missing, unknown and stale do not earn points. No meaningful rubric means unmeasured; exclusions require approved revision. Human qualitative review is explicit, tied to artifact revision. Required checks and approvals are non-negotiable boolean gates; high score cannot override them. Sesh health is observed counts, dependency state, blockers, attempts and time/usage as available, not guessed percentages. Harness effectiveness compares single-agent and Pods with matched tasks, starting state, budget and acceptance criteria: first-pass verified completion, correction count, regressions, time, usage, false completion and coordination overhead. Report missing data and uncertainty; do not claim counterfactual savings or rank agents from tiny samples.

## Harness and subscriptions

The harness runs on your machine and is yours. Claude and Codex run underneath it, signed in with your own plans.

| You own | Claude and Codex supply |
| --- | --- |
| Conductor, sessions, context, memory, skills, routing, checks, task records and the command center | The intelligence, plus each tool’s own inner working loop |

- **Personal use:** Anthropic says its plan limits [assume ordinary, individual usage](https://code.claude.com/docs/en/legal-and-compliance.md) of Claude Code and the Agent SDK. Codex’s command line [reuses your saved sign-in](https://learn.chatgpt.com/docs/non-interactive-mode.md), although OpenAI calls API keys the right default for automation.
- **If you sell it:** Anthropic does not allow other developers to offer Claude.ai login or send their users’ requests through a plan. The Claude side would need API keys.
- **Proposed:** build it in TypeScript with the official SDKs, and keep each provider behind one shared interface so either can be replaced.

The reference product is [Friday](https://www.tryfriday.ai/for/developers). You also liked the brain and hands split at [Make0](https://make0.ai/open-source). In Pods, the brain is the conductor, context and memory, and the hands are Claude and Codex.

### Safety

Agents get only the permissions their step needs and run in a sandbox. Secrets are hidden from logs and context, risky commands need approval, and every important action is recorded.

## Requirements and acceptance checks

Pods meets this PRD when each check below passes. The phase column is **Proposed**.

| # | Requirement | It works when | Phase |
| --- | --- | --- | --- |
| 1 | Every task goes through the conductor | A new feature request produces a feature sesh with PM, Design, frontend, backend and QA, and a bug or animation gets only the roles it needs | 2, 4 |
| 2 | Claude and Codex work together on your plans | One task uses both, with no API key set | 1 |
| 3 | Work can be resumed | You reopen a task after days away and continue without explaining it again | 2, 3 |
| 4 | Context is chosen and explained | The pack shows each item, its source and why it is there, and you can edit it | 3 |
| 5 | Bugs are structured records | A bug holds its evidence, attempts and status, and is linked to a feature | 2 |
| 6 | Changes are checked independently | The exact version is built, linted, type checked and tested by something other than its author | 2 |
| 7 | Changes stay in scope | An edit outside the plan is blocked or sent to you | 2 |
| 8 | “Done” means done in the app you run | **Proposed:** the harness rebuilds that app and shows its version before closing the task | 2 |
| 9 | Fixed bugs stay fixed | **Proposed:** every fixed bug adds a test that runs on later changes | 2 |
| 10 | The PRD is the shared input | Design, Engineering and QA all receive the approved PRD | 4 |
| 11 | The build matches the design | The handoff contract is complete, and QA compares every state with the design | 4 |
| 12 | QA tests like a person | Test cases, UI and UX findings, and monkey testing are reported with pass or fail | 4 |
| 13 | Regressions are not lost | Each one is recorded, reaches the PM, and is fixed and retested | 4 |
| 14 | Learning is kept | Every finished task saves its docs, changelog, handover and learnings | 3 |
| 15 | Pods improves with use | A repeated correction leads to a tested, reversible change | 4, 5 |
| 16 | Several sessions run safely | Three run at once on separate branches without overwriting each other | 5 |
| 17 | Large jobs show real progress | **Proposed:** the task counts complete, draft and failed items separately, and tries one item before starting many | 4 |
| 18 | Planning stays planning | **Proposed:** in planning mode, no code changes until you say “build” | 2 |
| 19 | Models are used well | Each step records its model, cost and result, and a plan limit does not lose work | 2, 5 |
| 20 | You can see all projects in one place | The command center shows active, queued, blocked and finished work, and pending approvals | 5 |
| 21 | Learnings move between projects | A problem solved in one Mac product appears as a suggestion, with its source, when another Mac product meets it | 5 |

### Additional acceptance checks — preview and quality
| Requirement | It works when |
| --- | --- |
| Project/Sesh routing | Related goal attaches or creates Sesh with rationale; affected approval is re-requested |
| Multi-tab workbench | PRD, approved design and preview open together; collapse/reopen preserves tab context |
| Pinned runtime | Start approved local fixture and show exact candidate; no wrong-checkout pass |
| Independent QA | User and QA access same pinned candidate with separate test state; protected checks run on disposable data |
| Feedback to repair | Issue carries expected/actual, build and evidence; owner repairs; stale receipts invalidated |
| Score | Mandatory failure blocks release despite high score; unknown/skipped cannot be recorded as pass |
| Release approval | Current proof and human approval on exact candidate; changed build reopens affected verification |
| Recovery | Restart without duplicate effects or lost artifacts |

## Scope

This follows your rough PRD, with later decisions applied.

| Build first | Build next | Not yet |
| --- | --- | --- |
| Projects and priorities | Parallel independent tasks | Dozens of agents always running |
| Task records and full timeline | Rule-based model routing (picking a level by task size starts earlier) | Reliability based on agent personalities |
| Structured bugs | Cost and quality analytics | Free-form agent chat without limits |
| Links between features, tasks and code | Suggestions across projects | Automatic deployment to production |
| Task dependency graph | Reusable workflow templates | Orchestration rules that change themselves |
| Context pack you can inspect, and glossary | Library of reusable code | Automatic copying of code between projects |
| Claude and Codex (the rough PRD said one integration) | Scheduling across all projects | A learned router without enough data |
| Automatic tests, minimal shared preview and independent browser checks | Rich design comparison and more providers | A decorative virtual office |
| Retry, escalation, evidence score and release gate | Saved test journeys and analytics | Fully autonomous scheduling across projects |
| Learnings saved at the end of a task |  |  |
| Cost, token, time and result tracking |  |  |

### First workflow

Start with an existing feature that now has a bug, as your rough PRD recommends.

1. You pick a project and report the bug.
2. Pods links it to a feature and its past tasks, and gathers the context.
3. The planner proposes a limited fix and how to verify it.
4. The router picks a model, and an engineering agent makes the change.
5. The verifier tests that exact version.
6. Pods accepts it, asks for a repair, escalates, or asks you.
7. It saves the cause, the fix and the failed approaches.
8. Reopening the task shows the whole story.

### Build phases — revised

| Phase | Deliverable | Exit gate |
| --- | --- | --- |
| 0 — Foundation | Pin T3, validate both native providers, supported integration vs minimal fork ADR, select one durable scheduler, local fixture preview | Observed authentication, stream, approval, restart, cancellation and build identity; unknown quota remains unknown |
| 1 — Thin complete Sesh (P0) | Project Conductor, goal and contract, one engineer, independent QA, worktree, minimal preview/receipt tabs, feedback, repair and human release, durable history | Deliberate failure blocks release; repair creates new candidate and fresh receipts; restart does not duplicate effects |
| 2 — Coordination (P0) | Structured PM/design/engineering/QA handoffs, dynamic goals, dependencies, worktree/integration conflicts, inbox and scoped budgets | Independent tasks integrate safely; scope revision invalidates affected approval/work |
| 3 — Memory, design and test bench (P1) | Context/provenance, approved design comparison, reusable journeys and fixtures, docs, quality/usage analytics | Repeat mistake retrieves right lesson; saved regression fails baseline and passes fix; pilot vs single-agent baseline |
| 4 — Scale and learning (P2) | Native adapters beyond initial pilot, packaging/hardening, wider concurrency, bounded adaptive proposals | Controlled replay and holdout, user approval, trial and rollback; actual runtime evidence |
Begin with a narrow feature or bug on a disposable project, not a generic platform rewrite. External local browser is an acceptable initial preview if safe embedding requires further work. P0 requires actual independent verification and candidate identity; it does not require every native adapter or full IDE. Re-estimate after the foundation spike; no validated delivery schedule.

## How success is measured

**Main measure:** verified tasks completed each week without you rebuilding the context by hand.

| Area | What to track |
| --- | --- |
| Context | Time to resume a feature, important context missed, wrong-project information, tokens per accepted task, share of entries with a source |
| Execution | Pass rate on the first check, final acceptance rate, time to completion, retries, escalations, your interventions per task, wrong files changed |
| Quality | Regressions within 7 and 30 days, reopened tasks, rejections, reverts, acceptance criteria covered |
| Cost | Cost per attempt, per verified task and per accepted task, waste on failed attempts, savings against using only the strongest model |
| Learning | Tasks that produced useful knowledge, fewer repeated failures, successful reuse, outdated entries |

**Prove the design before scaling it:**

- **Memory:** compare a fix made with a Pods context pack to one made with only the repository and the bug report.
- **Retrieval:** label the evidence that mattered in past tasks, and check that Pods finds it.
- **Agents:** compare one strong agent with the full flow. Keep the flow only where it wins on quality, cost or time.
- **Routing:** compare the strongest model everywhere, simple rules, and routing by results.
- **Across projects:** check whether suggestions help similar tasks, and whether any do harm.

## Risks

| Risk | How Pods limits it |
| --- | --- |
| Too many agents add handovers, delay and confusion | Smallest team that fits, and bounded discussion |
| Wrong or old memories damage later work | Sources, verification status and replacement of old entries |
| Search finds related but useless context | Combine exact matches and code links with meaning |
| Weak checks let mistakes scale | Automatic checks first, then an independent reviewer |
| Activity looks like progress | Tasks close on evidence |
| Plan limits run out | Small context, limits on agents, and pause and resume |
| Information leaks between projects | Clear project boundaries |
| Reused code hides dependencies, licences or security problems | Record its source, version, licence, tests and limits before reuse |
| Agents explain their own failures wrongly | Learn from objective results |
| Providers change models, prices or rules | Replaceable provider connections and no fixed ranking |
| Agents expose secrets or run harmful commands | Sandbox, least permission, audit log and approvals |

## Decisions for you

### Where your sources disagree

| Topic | One source says | Another says | Used in this PRD |
| --- | --- | --- | --- |
| Autopilot | Your notes: complete autopilot | Valley section: human approvals, no autonomous deployment | Approvals first, then fewer as results prove reliable |
| Self-improvement | Your 27 December message: the product evolves as you use it | Valley section: no self-modifying orchestration yet | It proposes and tests changes, and you approve |
| Agents talking | Your later messages: collaborative, to and fro | Valley section: no free-form agent conversations | One or two rounds, with results written to files |
| Regressions | Your board: to the PM agent | Claude’s proposal: to the engineer | Board version, until you decide |
| Design source | Your notes: Claude Design and Stitch | Your later message: your own Design agent | Your own Design agent |
| Provider by role | Your message: PM on Codex, engineering on Claude | Valley section: do not tie brands to seniority | Your example as the default, changed by results |

### Questions still open

- [ ] How much autopilot do you want at the start?
- [ ] Must every new skill and agent wait for your approval, or can low-risk ones go live after passing tests?
- [ ] Is Pods only for you, or will you sell it?
- [ ] Which Claude and ChatGPT plans do you have?
- [ ] Which project is the first test, and where is its repository? Cost Caddy is assumed.
- [ ] Is that app built with React, and does it have a component library? Which five to ten screens do you like?
- [ ] What does “CD” mean in the last box of your board? Claude’s guess is “Changelog and Handover Doc”, from your memory note.
- [ ] Two lines in your conductor note are unfinished: “Each Sesh will have” and “It has various at its disposal”. What should they say?
- [ ] What does “product feedback is missing” refer to: feedback from users, or yours to the agents?
- [ ] Is the final name Pods or Valley?

## Sources

**Your originals:** the rough PRD with its images (Yash Prd), Agent Workflow - Understanding PRD, Diagram and all, the board screenshots, and your messages of 26 and 27 December 2026.

**Worked out since, mostly proposed by Claude:** [build plan](https://claude.ai/artifact/JSPt1N29CBmE4Hw1JSza4u), [agent handbook](https://claude.ai/artifact/5746X8jn4Gyjwyr947j2V4), [problem to solution map](https://claude.ai/artifact/Bdwep6hc53aEESWSQVvQ2z) and [past project review](https://claude.ai/artifact/JqMoeG7kmS8NJ8BLLitcAS).
