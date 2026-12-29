# Multi-agent harness: critique, conductor design and build plan

**Revision — 27 December 2026 (preview, QA and scoring):** A shared product workbench is a P0 requirement, with versioned design/build views and independent verification in the first vertical slice. A score summarizes verified evidence; it never overrides a failed or missing mandatory check. T3 remains the intended foundation, but integration versus a minimal controlled fork and durable scheduler are decisions for the foundation spike. These are proposals, not implemented runtime features. The V3 HTML is an illustrative state-machine prototype. See [Core Features and Implementation](../Pods-Core-Features-and-Implementation.md) for the detailed contract and scope. Where an earlier technical recommendation conflicts, this revision and the updated open-source execution plan govern.

26 Dec 2026 · @yash

## Recommendation

Build a small TypeScript harness that runs on your own machine. It owns the conductor, the context, the memory and the quality gates. Claude and Codex supply the intelligence through their official SDKs, signed in with the plans you already pay for.

- **The conductor is code with one model call inside it.** The model proposes a plan. Code checks the plan, runs it, tracks state and enforces limits.
- **Most tasks should not get the full team.** Size and risk decide the team, and a copy change gets one engineer.
- **Agents hand over files, not conversations.** The PRD, API contract, test cases and QA report are the interface between roles.
- **The model that writes code never signs it off.** If Claude writes, Codex verifies, and the reverse.
- **Start with the bug-fix flow.** It proves both plans, the conductor, the gates and the log before the five-role feature flow depends on them.

What you need: Node, git, both command-line tools signed in on one machine, a repository for the harness, and about ten past Cost Caddy tasks to test it against.

### Updated interpretation of the recommendation
The original direct SDK harness is a fallback only if the T3 spike cannot provide required capabilities. Agents may collaborate through structured, bounded direct asks and versioned handoff artifacts. Independent verification means protected tests, separate verifier and actual observable receipts; using a different provider can help, but is not sufficient by itself. Auth and quota visibility are unverified until spike.

## Using your subscriptions

Both plans can power a harness you run for yourself. Selling it to other people changes the rules, mostly on the Claude side.

| Question | Claude plan | ChatGPT plan (Codex) |
| --- | --- | --- |
| Can my own harness use it? | Yes. The Agent SDK and `claude -p` [draw from your subscription limits](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) when you are signed in with your plan | Yes. `codex exec` [reuses your saved sign-in](https://learn.chatgpt.com/docs/non-interactive-mode), though OpenAI recommends API keys for automation |
| How do limits work? | Pro and Max have [five-hour and weekly limits](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan), shared with the Claude app. Max and Ultra have a separate weekly Fable limit | Plus has a [five-hour limit](https://learn.chatgpt.com/docs/pricing), estimated at 17 to 180 local messages on GPT-6.2 Sol. Pro has none. Weekly limits may apply |
| Can I write the inner tool loop too? | Not on the plan. Plan sign-in is [for Claude Code and Anthropic’s own apps](https://code.claude.com/docs/en/legal-and-compliance), so the Agent SDK’s loop has to stay | Yes. OpenAI documents [plan usage for open-source and locally hosted apps](https://developers.openai.com/siwc/token-sharing-open-source) |
| What if I sell it? | Use API keys. You may not [offer Claude.ai login or route requests through users’ plans](https://code.claude.com/docs/en/legal-and-compliance) | A paid or hosted app [goes through an interest form](https://developers.openai.com/siwc/token-sharing-open-source) |

Three traps to design around:

- **A stray API key.** If `ANTHROPIC_API_KEY` is set, Claude Code [bills that key instead of your plan](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan). The harness should refuse to start when it finds one.
- **Bare mode.** `claude --bare` [ignores your subscription login](https://code.claude.com/docs/en/headless), and Anthropic says it will become the default for `-p`. Pin the SDK version and test the sign-in at startup.
- **Policy changes.** Anthropic announced separate billing for Agent SDK use, then [paused it on June 15, 2026](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). Keep billing mode as a setting per provider, so a switch to API keys needs no rewrite.

## Critique of your flow

The core idea is right: one intake point, sessions with goals, only the roles needed, a PRD as the shared input, and memory at the end. Nine things need to change before it can run without you watching.

| On the board | Problem | Change |
| --- | --- | --- |
| Regressions go to the PM agent | The PM did not write the code, so this adds a handover to every bug | Send failures to the engineer who owns the code. Involve the PM only when the PRD itself is unclear |
| Design, engineering and QA all start from the PRD | Frontend needs the design, and frontend and backend need an agreed API | The engineering agent becomes a tech lead who writes the API contract first |
| Backend readiness comes after the backend agents | GitHub search and experiments are most useful before coding | Move research ahead of the PRD |
| Work converges straight into QA | Nothing merges the separate branches | Add an integration step before QA |
| The coding agent may verify itself on bug fixes | It repeats its own blind spots | Run automated checks first, then have the other provider review |
| The animation session ends at frontend | Nothing is verified | Add a build check and a screenshot review |
| No approval points | A wrong PRD wastes the whole run | You approve the PRD and the release on large tasks |
| No stopping rule | Agents can loop until the plan limit is gone | Two fix attempts, then stop and ask you |
| Twelve request categories | They describe the subject, not how much process it needs | Keep them as tags. Let size and risk pick the flow |

![Diagram: Failures go back to the engineer who owns the code (revised feature flow · two approvals, one fix loop)](images/chart-905a01e73f4adcb7.png)

+ Conductor · sizes the task
+ Research · code, memory, GitHub
+ PM · writes the PRD
+ You approve (highlighted) · the PRD
+ Tech lead · contract, task split
+ The API contract comes first, so frontend and backend can build at the same time
+ Design · UI, UX, animation
+ Frontend · own branch
+ Backend · own branch
+ QA · tests from the PRD
+ Integrate · merge the branches
+ Verify · checks, then other AI
+ Owner fixes · two tries, then you
+ You approve (highlighted) · the release
+ Docs, learnings · saved to memory
+ Conductor → Research
+ Research → PM
+ PM → You approve · the PRD
+ You approve · the PRD → Tech lead
+ Design → Frontend
+ Integrate → Verify
+ Verify → Owner fixes: fail
+ Owner fixes → Integrate
+ Verify → You approve · the release: pass
+ You approve · the release → Docs, learnings
+ Integrate ← Frontend; Backend; QA
+ Tech lead → Design; Frontend; Backend; QA

The final box lists “CD”. I read it as the “Changelog and Handover Doc” from your memory note. Please correct that if you meant continuous delivery.

Two studies support a small team by default. Anthropic found multi-agent systems use [about 15 times the tokens of a chat, against 4 times for a single agent](https://www.anthropic.com/engineering/multi-agent-research-system), and that most coding work splits less well than research. A study of 1,642 multi-agent runs put [about 44% of failures on system design, 32% on agents misaligning and 24% on verification](https://arxiv.org/html/2503.13657v3). Those are my sums of its per-failure figures.

## Architecture and conductor

![Diagram: You own everything except the two model engines (harness architecture · six parts you own, two engines you rent)](images/chart-d2a8ed918d4917ef.png)

+ You: command line first, task board later
+ Your harness (one local process)
  + Conductor · plans the task, starts · sessions, tracks state
  + Context builder · gives each agent only · what its job needs
  + Memory · project records, plus · lessons across projects
  + Router · picks provider, model and effort, and watches both plan limits
  + Gates and hooks · runs tests, blocks unsafe · steps, asks for your · approval
  + Run log and branches · records every event, one · git worktree per writer, resumes after a crash
+ Claude Agent SDK · signed in with your Claude plan · default for design and engineering · runs the inner tool loop
+ Codex SDK and app server · signed in with your ChatGPT plan · default for PM and QA · runs the inner tool loop
+ You: command line first, task board later → Your harness (one local process)
+ Your harness (one local process) → Claude Agent SDK
+ Your harness (one local process) → Codex SDK and app server

Both engines can run on your context alone. The Claude SDK [accepts a full replacement system prompt and can skip all project settings](https://code.claude.com/docs/en/agent-sdk/modifying-system-prompts). Codex’s app server accepts replacement base instructions when a thread starts. Both also report how much of each plan window is used. I confirmed the last two in the current packages (Agent SDK 0.3.358, Codex 0.180.0), but have not run them against your plans.

### How the conductor works

1. **Intake.** One model call reads the request, a repository summary and matching memory. It returns a plan in a fixed format: tags, size, risk, sessions, roles, dependencies and acceptance checks.
2. **Validation.** Code rejects a plan with unknown roles, circular dependencies, two writers on the same files, or no acceptance check.
3. **Execution.** Code starts each session when its inputs exist. Every writer gets its own git worktree.
4. **Gates.** A step finishes only when its output file is valid and its checks pass. An agent saying “done” does not count.
5. **Replanning.** The model is called again only after a gate fails twice, a limit is hit, or you change the goal.
6. **Close.** It writes the changelog and handover, and proposes learnings.

The conductor never writes code. It also asks you one question when a request is ambiguous and expensive, instead of guessing.

### How the harness uses Git

yash asked for Git branches so that several pieces of work can run at once. The steps below are Claude’s proposal, not yet confirmed.

1. **Start.** Every project is a Git repository. The harness creates one if it is missing.
2. **Branch.** Each task gets its own branch, started from the version you actually run. Each agent that writes code works in its own separate folder, called a worktree.
3. **Save.** The harness commits after each step that passes its checks, so any step can be undone.
4. **Combine.** Finished branches are merged one at a time, and the checks run again after each merge.
5. **Deliver.** After you approve, the harness merges into your main branch, rebuilds your app and shows which version is running.
6. **Clean up.** Merged branches and their folders are removed. Unfinished ones stay visible on the task board.

Only the harness merges. Agents never merge their own work.

### How it sizes your example tasks

| Task | Size | Team | Your approvals |
| --- | --- | --- | --- |
| Change the copy | Small | One engineer, automated checks | Final change |
| Fix the overlay | Small | One engineer, checks, screenshot review | Final change |
| Add filters | Medium | One engineer with a short spec, a verifier from the other provider | Final change |
| Add animations | Medium | Design, frontend, screenshot review | Final change |
| Backend capability test | Medium | One backend engineer, output is a findings note | None |
| Recipe Costing feature | Large | PM, design, tech lead, frontend, backend, QA | PRD and release |

Anything touching authentication, payments, database migrations or production moves up one size, whatever its length.

## The organisation: roles, models, skills and memory

Each role is one file: its instructions, skills, allowed tools, output format and default model. Adding a role means adding a file, not code.

The [agent handbook](https://claude.ai/artifact/5746X8jn4Gyjwyr947j2V4) describes the PM, design, coding and QA agents in full, with modes, skills, tools and example outputs.

### Roles and default models

These are my starting guesses, following your idea of Codex for PM and Claude for engineering. The test tasks in the build plan should correct them.

| Role | Hands over | Default | For hard tasks |
| --- | --- | --- | --- |
| Conductor | Plan | Claude Opus 5.6, medium effort | Same, high effort |
| Researcher | Findings with links | Claude Haiku 5.5 or GPT-6 Luna | Claude Sonnet 5.6 |
| PM | PRD with numbered acceptance checks | GPT-6.2 Sol, high effort | GPT-6.3 Astra |
| Design | Working screens and a complete contract | ChatGPT to explore, Claude Opus 5.6 to design | Same, high effort |
| Tech lead | API contract, task split | Claude Opus 5.6, high effort | Claude Fable 5.2 |
| Frontend, backend | Code and tests on a branch | Claude Sonnet 5.6 | Claude Opus 5.6 |
| QA | Test cases, pass or fail report | GPT-6.2 Sol | GPT-6.3 Astra |

The router moves up a level after one failed attempt. When a plan is nearly used up, it moves new work to the other provider and keeps one rule: writer and verifier stay on different providers. If only one provider is left, it pauses large work and tells you when the limit resets.

### Skills, subagents and hooks

- **Skills:** one shared library in the `SKILL.md` format. Both tools read it: Codex from [`.agents/skills`](https://learn.chatgpt.com/docs/build-skills.md), Claude through a [plugin loaded by local path](https://code.claude.com/docs/en/agent-sdk/overview). Start small, with only the skills marked First in the agent handbook, plus writing an API contract.
- **Subagents:** roles may use them for reading and research only. Just the conductor can start an agent that writes code. Claude [allows three levels of nesting by default](https://code.claude.com/docs/en/sub-agents), so set it to one.
- **Hooks:** define your own events, such as before a run, before a merge and after a failure. Use them for logging, formatting and checks.
- **Safety:** rely on sandboxes and permissions, not hooks. Codex notes that a [failing hook can let the action through](https://learn.chatgpt.com/docs/hooks.md).

### Context

Every agent starts fresh with a packet built by the harness: the goal, acceptance checks, input files, up to about eight relevant memories, the files it may change, and the required output format. On a retry it also gets the exact failure. It never gets another agent’s full conversation.

### Collaboration between agents

Agents in a session work as a team through a shared session board, where they can ask, challenge and review each other. You can read the board and step in at any time.

| Moment | Who talks | What comes out |
| --- | --- | --- |
| PRD review | Tech lead, design and QA challenge the PM’s draft | A stronger PRD before you approve it |
| Contract review | Frontend and backend comment on the tech lead’s API contract | A contract both sides accept |
| During the build | Any agent asks another a direct question, such as frontend asking design about an empty state | An answer, and an updated file if something changed |
| Contract change | Backend or frontend proposes a change | The tech lead decides, and the other side is told |
| Failed check | QA and the owning engineer work from the same evidence | A fix, or a corrected test case |
| Close | Every role adds one lesson | Proposed memory entries |

Three rules keep this useful and affordable:

- **Discussion is bounded.** Each review gets one round of comments and one revision. If agents still disagree, the conductor decides or asks you.
- **Decisions go into files.** A conclusion counts only once the PRD, contract or test cases are updated.
- **Small tasks skip it.** The board opens for medium and large tasks, because every exchange uses plan limits.

The conductor delivers the messages, so Claude and Codex agents can talk to each other. Direct questions arrive in phase 2 with the engineer and verifier, and the full set in phase 4.

### Memory

| Layer | Holds | Who can write |
| --- | --- | --- |
| Run | Plan, events, outputs of the current task | Harness, automatically |
| Project | PRDs, contracts, QA reports, changelog, handover, decisions, your corrections | Agents propose, the harness saves after the gates pass |
| System | Lessons that apply across projects, such as the login retry pattern or an animation style | Only you promote an entry |

Store memory as Markdown files in git, with a SQLite text index for search. You can read and correct it, and it works with any model. Each entry records its source task, date, evidence and scope. An entry that contradicts an older one replaces it instead of sitting beside it. Turn off the built-in memory in both tools, so there is one source of truth. Add semantic search only if text search misses things.

## Creating agents and improving them with use

The harness builds each agent from reusable parts, records how well each part does, and improves one part at a time. Agents may propose new skills, hooks, subagents and roles. None of those goes live until it beats the current version on your past tasks and you approve it. Only project memory and routing adjust on their own, inside limits you set.

The models themselves do not learn from your work. What gets better is everything around them: memory, skills, checks, roles and routing. You own all of it, so it stays with you if you change models.

### How an agent is created for a task

**An agent is a role, its skills, its tools, a model and a context packet.** It exists for one step and then closes. What it learned stays in the library.

1. **Split.** The conductor breaks the task into steps. Each step names its output, the files it may touch and what it depends on.
2. **Match a role.** Code picks the role that produces that output. An API contract goes to the tech lead.
3. **Add skills.** It adds up to three skills whose descriptions fit the step.
4. **Choose the model.** It starts from the role’s default. Once enough similar tasks are logged, their results adjust the choice.
5. **Decide how many.** Steps run in parallel only if neither needs the other’s output and they touch different files. Otherwise one agent does them in order.
6. **Fill a gap.** If no role fits, the conductor creates a temporary specialist from the closest role plus a short brief. It gets no more permissions than that role.

A specialist that succeeds in three separate tasks is proposed as a permanent role. For example, “Import supplier prices from Excel” might need a data import specialist. After the third import, you are asked whether to keep it.

### What the system can create

It always tries the smallest fix first. A new agent is the last choice, because every extra agent uses plan limits and adds another handover.

| What keeps happening | What it creates | Who approves |
| --- | --- | --- |
| An agent lacks a fact or preference about a project | Memory entry | Saved after the gates pass, and you can undo it |
| A rule is broken that code can check, such as edits outside the plan | Automatic check or hook | You |
| The same steps are explained or rediscovered | Skill | You |
| A role keeps doing the same long search before it starts | Read-only subagent | You |
| Work needs an output no role owns | New role | You |
| A model or team size does badly on one type of task | Routing rule | Automatic, inside limits you set |

Improving or deleting an existing part comes before adding a new one.

### How it learns

![Diagram: A change goes live only after it beats the old version and you approve it (How the harness improves itself · 6 steps, 2 ways out)](images/chart-c59e9794350da845.png)

+ 1\. Do the task · The log records failed checks and your corrections
+ 2\. Notice a pattern · The same problem has shown up in more than one task
+ 3\. Propose one change · The smallest fix, with the tasks that show the need
+ 4\. Test old against new · Both versions redo past tasks, some hidden from the author
+ 5\. You approve (highlighted) · You see the change, the evidence and the test result
+ 6\. Go live on trial · The next tasks use it, and the harness watches the results
+ Worse: return to the old version
+ No better: reject, keep reason
+ Outside the loop, where no agent can change them · Quality gates, hidden test tasks, permissions, approvals and plan limits
+ 1\. Do the task → 2. Notice a pattern
+ 2\. Notice a pattern → 3. Propose one change
+ 3\. Propose one change → 4. Test old against new
+ 4\. Test old against new → 5. You approve
+ 5\. You approve → 6. Go live on trial
+ 6\. Go live on trial → 1. Do the task
+ 4\. Test old against new → No better: reject, keep reason
+ 6\. Go live on trial → Worse: return to the old version

- **Signals:** your corrections, failed checks, instructions you repeat, bugs that come back, edits outside the plan, and work you redo by hand. Your corrections count most. An agent’s opinion of its own work does not count.
- **Review:** after every ten tasks, one agent reads the log for patterns. Something serious, such as lost data, is reviewed at once.
- **Proposal:** it states the change, the tasks behind it, what should improve and what could get worse. The other provider reviews it.
- **Test:** the old and new versions redo the tasks that showed the problem, plus others the author never saw. The new version must improve the first group without hurting the second.
- **Trial:** it runs on the next ten matching tasks. Each version is a git commit, so going back is one step.
- **Clean-up:** parts that go unused or stop helping are proposed for removal.

The numbers three and ten are my starting guesses. With one person’s tasks the results will be noisy, so treat a test as evidence for your decision, not proof.

### Why every change has to be tested

- **Skills that agents write for themselves often do not help.** In [SkillsBench](https://arxiv.org/abs/2602.12670v3), skills prepared by people raised the pass rate by 16.6 points on average. [Self-written ones scored slightly below having no skills](https://arxiv.org/html/2602.12670v3), and even the prepared skills made 16 of 84 tasks worse. Skill sets with at most three modules did better than larger ones.
- **More instructions cost more.** In [a study of repository instruction files](https://arxiv.org/html/2602.11988), files written by a model raised cost by 20 to 23% without improving success.
- **A system can learn to please its own test.** [A review of self-improving harnesses](https://lilianweng.github.io/posts/2026-07-04-harness/) recommends keeping the evaluator and permissions outside the loop, with hidden tests and human review.

So your corrections and accepted work should be the raw material for a skill, not an agent’s general idea of good practice.

### What it should learn first

This follows the ranking in the [problem map](https://claude.ai/artifact/Bdwep6hc53aEESWSQVvQ2z), which you have not confirmed yet.

1. **Resuming work.** When an agent asks for something already known, the harness adds it to the context packet for that task type.
2. **Proving changes.** Every confirmed bug adds a test, and every edit outside the plan tightens the check.
3. **Matching the design.** Each mismatch you point out becomes a design rule or a screenshot check.

### When each part arrives

| Phase | What evolves |
| --- | --- |
| 2 | Nothing yet. The log records signals, and finished bugs become test tasks |
| 3 | Project memory and context packets |
| 4 | Skills and automatic checks, with testing, approval and rollback |
| 5 | Roles, subagents, hooks and routing |

**It is working if**, compared with your first 30 tasks, the next 30 need fewer corrections from you, bring back fewer old bugs, and use no more of your plan limits per accepted task.

## Friday and other tools

Build your own, and borrow proven ideas from tools that already run both agents. None of the pages I read describes the combination you want: your role flow, your gates, and memory you own.

Two separate sites use the Friday name, and I could not confirm whether they are related. [The page you linked](https://www.tryfriday.ai/for/developers) presents Friday Code, a desktop coding agent and app builder. I could read only its summary, which does not say how it uses subscriptions. [Friday at tryfridaywork.com](https://www.tryfridaywork.com/) is closer to your description: it runs Claude Code and Codex on plans you already have.

| Tool | What it does | What to borrow |
| --- | --- | --- |
| [Friday (tryfridaywork.com)](https://www.tryfridaywork.com/) | Free, MIT-licensed desktop app. A lead agent splits a goal, and each agent gets its own worktree | [Handover built from the session log](https://www.tryfridaywork.com/guides/ai-agent-handoff) with no extra model call, and switching agents at a usage limit |
| [Orchestrator.inc](https://github.com/OrchestratorInc/agent-orchestrator) | Apache-licensed desktop app with a main agent, workers and a reviewer | Sending failed checks and review comments to the worker that owns the branch |
| [claw-orchestrator](https://github.com/Enderfga/claw-orchestrator) | MIT-licensed runtime with one interface over several agents | Acceptance checks the runtime runs itself, and failing any run that edits its own tests |
| [Claude Code’s own team features](https://code.claude.com/docs/en/agents) | Subagents, agent teams, workflows | Use subagents inside a role. The workers are all Claude, so they cannot be your conductor |

Friday’s own guide says its agents do not share memory. That is the gap your harness would fill.

### Make0: Brain and Hands

Make0 Brain is a good candidate for the memory layer. Make0 Hands does not replace Claude and Codex in this plan, because its pages describe Make0’s own models or your own API key, not your subscriptions.

| Part | What it is | Use in this harness |
| --- | --- | --- |
| [Make0 Brain](https://github.com/make0-official/brain-oss) | MIT-licensed local memory server in TypeScript. One SQLite file, offline search, versioned entries, separate scopes for personal and custom brains | Trial it in phase 3 for learnings and decisions, with one brain per project and one for shared lessons |
| [Hands app](https://make0.ai/hands) | Mac desktop app that runs several agents side by side | Interface ideas for the later task board |
| [Hands CLI](https://make0.ai/hands-cli) | Terminal coding agent for Make0’s models, API keys or local models | Borrow its lean mode: one tool and a short prompt |

In Make0, “brain” means memory only. Here the brain is the conductor, context builder and memory together, and the hands are Claude and Codex.

Conditions for using Brain:

- **Keep it behind your own memory interface**, so it can be replaced. The public repository dates from October 27, 2026, is still before version 1.0, and says it is tested on macOS only.
- **Keep PRDs, contracts and QA reports as files in git.** Brain limits an entry to 4,000 characters.
- **Let only the harness write to it.** By default, agents save entries directly, which would skip your quality gates.

**Keep the harness lean.** A [December 2026 study of Claude Code, Codex and Pi](https://arxiv.org/abs/2612.05657) found the choice of harness changes cost far more than success rate. Turning on subagents in Codex raised cost 3 times on one benchmark without improving results. Give each role only the tools it needs, and leave subagents off until a test task shows they help.

## How one task runs

The orchestrator (the conductor) decides who does what and when. The harness is everything around it that makes the work reliable: context, memory, checks, limits and the log. Here is “Add filters” from start to finish:

1. **You type the request.** The harness adds a short repository summary and matching memories, such as how an earlier list page was built.
2. **The conductor proposes a plan.** Medium size, one engineer, one verifier, and four acceptance checks. Code confirms the plan is valid.
3. **The harness prepares the engineer.** It creates a separate branch, then starts Claude with the spec, the relevant files and only the tools it needs.
4. **The engineer works.** If something is unclear, it posts a question on the session board. The conductor answers from the spec, or asks you.
5. **The harness checks the result itself.** It runs the build and tests, and takes a screenshot. A failure goes back to the engineer with the exact error.
6. **Codex verifies.** It sees the spec, the changes and the test results, but not the engineer’s explanation.
7. **You approve.** You see the change, the four checks and the plan usage.
8. **The harness closes the task.** It updates the changelog and proposes one lesson for memory.

## Learning from your own history

Your past sessions should decide how much of this harness you need. The analysis measures how you work with coding agents today, then turns each pattern into a design choice.

### What to collect

- Claude Code and Codex session files on your Mac, plus Cursor or other tools if you use them.
- Git history of the same projects, to see which changes needed a quick fix afterwards.
- Your existing instruction files, skills and hooks.

The analysis runs on your Mac and only reads the history. Passwords and keys are never reported, and only totals and short, cleaned quotes leave the machine. Chats in the Claude and ChatGPT apps are not in these files, so they would need a separate export.

### What each pattern would tell us

| What we measure | If it is common | Harness choice |
| --- | --- | --- |
| Task types and sizes | Most work is small | Make the one-engineer flow excellent before building the full team |
| Corrections after “done” | Agents claim success too early | Stronger automatic checks and a separate verifier |
| Vague first prompts, then many follow-ups | The goal gets clear only during the work | The conductor asks one or two questions and writes a short spec first |
| The same instruction repeated across sessions | Agents forget your rules | Save it as a memory, a skill or an automatic check |
| Several sessions open at once | You are already the conductor | Parallel branches and the task board move earlier |
| Moving work between Claude and Codex | You copy context by hand | Automatic handover, and routing based on where each did better |
| “Yes” and “continue” messages | You are approving routine steps | Fewer stops, with approval kept for risky steps |
| Long sessions that lose context | Tasks are too big for one conversation | Smaller tasks with a fresh context packet each |
| Usage limits reached | Plan capacity shapes your day | Cheaper models for simple steps, and pausing with resume |

### Steps

1. **Inventory.** Count sessions, dates and projects for each tool.
2. **Measure.** Separate what you typed from automatic messages, then count the patterns above.
3. **Read about 25 sessions.** Include smooth ones and those with the most corrections, and note the root cause of each problem.
4. **Check the labels.** Verify about 30 task labels by hand, so the totals can be trusted.
5. **Decide.** Produce your top patterns, your most repeated instructions, the share of work that needs one agent, two agents or a team, and the changes to this plan.

The result also gives you the ten past tasks for the comparison in the build plan, and the first entries for memory and skills.

## Build plan

Each phase ends in something you can use, and the next one starts only when its exit test passes.

1. **Connect both plans.** One interface with start, resume, stop and usage, and an adapter for each provider.
   - Exit test: with no API key set, both return a valid structured answer, resume a session, and report remaining plan usage.
2. **Bug-fix flow.** Conductor intake, one engineer in a worktree, automated checks, a verifier from the other provider, and a run log that includes your corrections.
   - Exit test: five real Cost Caddy bugs go from request to reviewed branch. Killing the process halfway loses nothing.
3. **Context and memory.** Context packets, project memory, search and learnings after each run.
   - Exit test: a repeat of an earlier bug type retrieves the right lesson, and you can see why it was chosen.
4. **Feature flow.** PM, tech lead, design, frontend, backend, QA, integration, the fix loop and both approvals. Tested proposals for skills and checks start here.
   - Exit test: one real feature, such as Recipe Costing, reaches a release approval with every acceptance check marked pass or fail.
5. **Scale.** Parallel sessions, routing by plan limits, system memory and a task board. Proposals for new roles, subagents, hooks and routing join here.
   - Exit test: three sessions run at once without file conflicts, and hitting one plan’s limit does not lose work.

**Measure against a single agent.** Run the ten past tasks through plain Claude Code and through the harness. Compare accepted results, your review time and plan usage. If the full team does not beat one agent for a task size, the conductor should stop using it there.

### Revised build sequence and proof requirements

The earlier numbered sequence is historical; use the following current sequence.

| Phase | Deliverable | Exit gate |
| --- | --- | --- |
| 0 — Foundation | Pin T3, validate both native providers, supported integration vs minimal fork ADR, select one durable scheduler, local fixture preview | Observed authentication, stream, approval, restart, cancellation and build identity; unknown quota remains unknown |
| 1 — Thin complete Sesh (P0) | Project Conductor, goal and contract, one engineer, independent QA, worktree, minimal preview/receipt tabs, feedback, repair and human release, durable history | Deliberate failure blocks release; repair creates new candidate and fresh receipts; restart does not duplicate effects |
| 2 — Coordination (P0) | Structured PM/design/engineering/QA handoffs, dynamic goals, dependencies, worktree/integration conflicts, inbox and scoped budgets | Independent tasks integrate safely; scope revision invalidates affected approval/work |
| 3 — Memory, design and test bench (P1) | Context/provenance, approved design comparison, reusable journeys and fixtures, docs, quality/usage analytics | Repeat mistake retrieves right lesson; saved regression fails baseline and passes fix; pilot vs single-agent baseline |
| 4 — Scale and learning (P2) | Native adapters beyond initial pilot, packaging/hardening, wider concurrency, bounded adaptive proposals | Controlled replay and holdout, user approval, trial and rollback; actual runtime evidence |
Begin with a narrow feature or bug on a disposable project, not a generic platform rewrite. External local browser is an acceptable initial preview if safe embedding requires further work. P0 requires actual independent verification and candidate identity; it does not require every native adapter or full IDE. Re-estimate after the foundation spike; no validated delivery schedule.

The selected project opens its Conductor and active Seshes. The selected Sesh has Conversation, Plan, Team, Artifacts, Checks and Settings in the middle. The optional, collapsible/resizable right workbench contains multi-tab open files, design, preview, diff, terminal/log and evidence; it is not another Plan or Team rail.

- **Design:** interactive reference versions, approved states and component examples. Approval references exact revision.
- **Running application:** approved local run profile starts correct checkout; show candidate build ID, health, viewport and disconnect/start error. Native apps use native screenshot/accessibility/test adapters; backend/data tasks use API and structured result viewer.
- **QA:** independent browser context and disposable fixture data on the same pinned candidate, never the user's cookies or production data. Save screenshots, traces, assertions and exact environment. Design/build/compare modes; pixel comparison is not whole UX judgment.
- **Feedback:** capture screenshot, target element, note, expected/actual, build and viewport; attach to goal, create/link issue and route to owner. No external send without authorization.
- **Repair and release:** failure goes to code owner; repair creates new candidate and invalidates stale results; rerun mandatory checks. Two repair attempts then escalate by default. Release approval is separate and tied to the exact candidate and contract revision.
- **Safety:** approved local commands, owned process lifecycle, local bind, sandbox pages, restricted navigation, no shared credentials or arbitrary shell commands from browser; protect tests and production data.

Feature evidence score = sum of frozen applicable criterion weights with current valid pass receipts divided by total frozen applicable weight. Separate executed-check pass rate. Failed, skipped, setup-error, missing, unknown and stale do not earn points. No meaningful rubric means unmeasured; exclusions require approved revision. Human qualitative review is explicit, tied to artifact revision. Required checks and approvals are non-negotiable boolean gates; high score cannot override them. Sesh health is observed counts, dependency state, blockers, attempts and time/usage as available, not guessed percentages. Harness effectiveness compares single-agent and Pods with matched tasks, starting state, budget and acceptance criteria: first-pass verified completion, correction count, regressions, time, usage, false completion and coordination overhead. Report missing data and uncertainty; do not claim counterfactual savings or rank agents from tiny samples.

Original historical correction evidence below remains unchanged; it is not measured savings.

### Proposed additions from three past projects

**Proposed by Claude, not yet confirmed by yash.** These come from the [review of Notlinear, Captions and Upstarts](https://claude.ai/artifact/JqMoeG7kmS8NJ8BLLitcAS). The suggested phases are part of the proposal.

| Addition | What it does | Why | Phase |
| --- | --- | --- | --- |
| Check the app you use | Records the project folder, branch and running app at the start. Before a task closes, rebuilds that app and shows its version | 44 of 144 Notlinear corrections were about the wrong copy of the code, or a fix that had not reached the desktop app | 2 |
| Count data work by state | Shows found, tried, complete, draft and failed. Only complete closes the task, and a change of method needs your approval | Upstarts saved 3,023 automatic drafts where you had asked for manual curation | 4 |
| Keep a list of what already works | Lists the behaviour that every rewrite, new version or packaged release must keep | The Captions permission bug came back in Captions2 | 4 |
| Turn repeated corrections into checks | Adds a check that blocks “done” when the same correction comes back, instead of only saving a memory | Old bugs returned in Notlinear, although its bug list was referenced 407 times | 4 |

**Four more, from VCAnalyst, Outreach and the cross-project review.** Also proposed by Claude, not yet confirmed by yash.

| Addition | What it does | Why | Phase |
| --- | --- | --- | --- |
| Planning-only mode | Blocks code changes until you say “build” | In Notlinear, an agent started coding when you had asked for design only | 2 |
| Carry warnings into later chats | When an agent says a file must not be committed, blocks it in every later chat until you allow it | In VCAnalyst, one chat refused to commit old scoring rules, and another chat committed them the next day | 3 |
| Limit the context size | Sets a maximum for what is sent to a model, and records what was included and why | In Notlinear, a request reached 1.34 million tokens for an 812-token chat | 3 |
| Try one before many | Runs one item and checks the remaining plan limits before starting parallel agents | In Outreach, 15 website crawls were started while the crawler was broken, and none found anyone | 5 |

### Repository layout

```text
harness/
  src/conductor/    plan format, validation, state machine
  src/engines/      claude and codex adapters
  src/context/      packet builder
  src/memory/       files, index, retrieval
  src/gates/        checks, hooks, approvals
  library/roles/    one file per role
  library/skills/   shared SKILL.md folders
  library/flows/    small, medium, large
  src/learning/     signals, proposals, trials, rollback
  evals/            past tasks for testing changes
```

### Main risks

- **Plan limits run out.** Large tasks use several agents. Start with at most two running at once.
- **Agents test their own assumptions.** QA writes tests from the PRD before seeing the code, and engineers cannot edit those tests.
- **Memory fills with noise.** Save few entries, require evidence, and delete ones that never get used.
- **Vendor changes.** Both SDKs move quickly. Pin versions and run the phase 1 exit test on every upgrade.

### Decisions for you

- [ ] Is this only for you, or will you sell it? The plan assumes only you. Selling it means API keys on the Claude side.
- [ ] Which plan levels do you have on each side? This sets how many agents can run at once.
- [ ] Is Cost Caddy the first project to test on, and which repository is it in?
