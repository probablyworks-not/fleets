# Changelog

All meaningful changes here, with task IDs and links. Categories Added, Changed, Fixed, Security, Removed; Breaking: for incompatible contracts. Append in same change; never mark unreleased implementation as shipped.

## [Unreleased] — 2027-01-01 (the record: ADR-025)

### Added

- CON-18: **ADR-025 — the Conductor runs and remembers**, proposed. It states what the single consent covers, why the project folder is the boundary, why the budget is derived by code, the `auto`/`think` event table, the evidence split for learning, why the cross-project index carries no bodies, and why one Conductor has two surfaces rather than a project agent and a session agent. Each with its cost, and with "no model has run any of this" said plainly.
- CON-18: `ARCHITECTURE.md` gains a Conductor runtime section — the Conductor is rows and not a process, stateful through storage rather than residency, with a stage machine over unchanged plan, grant and acceptance machinery, `auto` by default so cost does not grow with the number of agents working, narration built from records, and memory reached only through the one door.
- CON-18: `DATA-MODEL.md` records migrations 38 to 41: `conductor_log` and the partial unique indexes that admit each turn event once, the three situational sources that close B5-13's `source_unsupported` gap, `conductor_runs` with its append-only events and **no ticket table** — tickets are derived from `tickets.derived` and `ticket.staffed` — and the `memory_sources` rebuild widening the kind CHECK to `memory`.
- CON-18: `PRODUCT.md` journey 2 describes the run rather than a classification, and a new journey 6 names asking the Conductor in the dock or inside a Sesh.

### Changed

- CON-18: ADR-024 is superseded in three clauses, named in both the register and `API-CONTRACT.md`. Sessions are created and staffed before any click; the person approves once over one digest while the Conductor still approves nothing itself; memory is part of the work after all. The rest of ADR-024 stands, and `conductor.chat.ticket` and `conductor.team.*` stay callable, so CON-01..04's evidence is not invalidated.

### Fixed

- CON-18: `DATA-MODEL.md` said the core-workspace migrations brought the schema to version 38. Counting the array they are 36 and 37, so it was 37. The off-by-one was in the file and never in the code; the line now records the correction rather than being quietly changed. The current version is 41.

### Not done

- `Docs/memoryv2/README.md`, which the plan names, does not exist on this branch — it is untracked in the main checkout and was never brought over, so nothing in it was swept and it may still contradict ADR-025.
- ADR-025 is proposed, not accepted. No model has run any of CON-06..19; acceptance waits on a live run under the UIR-18 gate, an independent reviewer and the user.

## [Unreleased] — 2027-01-01 (knowledge across projects, and across chats)

### Added

- CON-14: `memory.index` lets the Conductor see what other projects settled — titles and summaries, never a body. The query has no `body_digest` in it and a row holds only a digest anyway, so there is nothing to leak; the rule that only the Conductor may read it lives in the domain, because a worker agent's pack comes through the same door. `memory.effective` is untouched and a test says so, so the project fence B5-05 was verified on keeps holding for everything that writes code.
- CON-14: `conductor.pull` brings one entry over on the person's yes. A copy, and a candidate whatever its authority was elsewhere — a decision made about another codebase is a proposal here until somebody says it holds here too — and never `verified` on arrival, because what made it verified was checked against another project's files. Its provenance names where it came from.
- CON-14: the chat shows what other projects know in its own block, with one instruction: offer, do not use. The field is optional and assembled in one place, so the specification, team-plan and session-answer briefs cannot carry it; a product manager and a planning agent stay fenced to this project because the index is never built for them.
- CON-15: a standing decision the person states in chat becomes `user_decision` memory at project scope, approved, with the conversation turn as its source and the person's own words as its body. The reply says what was recorded, so a wrong capture is visible in the same breath.
- CON-15: a decision is kept only when its quote is found in what the person actually wrote. `user_decision` outranks every rule and observed fact in the project, so one they did not say would outrank everything else on the strength of a model having thought they said it. There is no weaker kind of "the person decided this": an unanchored claim is dropped, not stored.

### Changed

- CON-14: migration 41 adds `memory` to the source kinds, for knowledge brought over from another project. None of the eight existing kinds says that, and filing real provenance under the wrong heading is the one approximation the provenance table must not carry.

### Fixed

- CON-14: rebuilding `memory_sources` for migration 41 dropped the table's triggers with it, which made provenance rewritable and quietly deletable. Two existing tests caught it; the triggers are recreated in the migration, word for word as migration 21 declared them.

## [Unreleased] — 2027-01-01 (the Conductor in two places)

### Added

- CON-19: `conductor.ask {seshId, text}` wakes the Conductor inside a Session and asks it what is happening there. It answers from that Session's records — the accepted plan, the live run and its branch, the task graph with the agent on each task and its state, what the agents have said to each other, the paths it holds right now and what is blocked in it — and it is **one turn of the same conversation**, recorded against its Session, so asking there and asking in the dock reach the same Conductor with the same memory. Not a second agent, and not a second conversation that knows less.
- CON-19: the answer says what it cannot see. Each source is read on its own, and one that cannot be read becomes a declared blind spot rather than an absence, because "there is none" and "I could not look" are different facts and a reader must be able to tell them apart. A task is reported finished only when its check passed; an agent saying it is done is not a record of it being done.
- CON-19: asking cannot become acting. A reply shaped exactly like a team proposal is read as prose and creates nothing, and the prompt says that a request to change the work needs planning and approval first. There is no shortcut into the work because the request arrived in a Session rather than the dock.

### Fixed

- CON-19: the guard that refuses a second team plan for a ticket already running was also refusing a _question_ about one — so the Session Conductor could only have been asked about work that was not running, which is the opposite of what it is for. The guard now covers the proposal alone.
- CON-19: a blocker recorded against a Session kept its `seshId` through to the chat's situation, which had been dropping it. Nothing could be read out of the snapshot per Session before this.

## [Unreleased] — 2027-01-01 (the Conductor narrates)

### Added

- CON-17: a run tells its own story. Every event it records becomes a plain line — what was asked, what the work was judged to be and on whose numbers, which role was asked for and could not be had with the reason in full, what the product manager was sent to write, what came back, what the tickets are and where they came from, what was approved, what is running and how far it got. `conductor.run.*` returns it as `narration`, separate from the approval card, because one is a decision to be made and the other is an account of work.
- CON-17: no sentence comes from a model, and a test reads the module's own source to keep it that way — it may import only the role catalogue and the sizing table, both declarations, and may read no payload field that holds what a model said. A narration that drifted into paraphrasing a reply would still read perfectly well, which is why it is not left to review.
- CON-17: the vocabulary is a type. A run's `note` is typed against `runEventTypes`, so an event the narration has no line for does not compile, and the three events that deliberately say nothing are declared with their reasons. A type nobody declared is dropped rather than guessed at, and a line is produced only when the payload carries what it needs, so an event recorded empty is skipped instead of yielding a sentence with a blank in it.
- CON-17: while a run is going, each ticket reports where it has got to — how many of its tasks are verified and who is working — read from the team's own projection at the one point the run is already reading it, never from anything an agent said.

## [Unreleased] — 2027-01-01 (one run, one approval)

### Added

- CON-10: `conductor.run.start` takes a request and carries it to the point where consent is actually needed — size it, have a product manager specify it when the size calls for one, read that specification back and derive the tickets from its numbered checks, staff each ticket's team, then stop at one summary. `conductor.run.status` is the step and the host driver calls it, so a run moves with no window open and resumes after a restart. `.approve`, `.stop` and `.list` complete the surface. The four buttons between a person and their own request are gone from this path.
- CON-10: the product manager runs as an ordinary ticket with a frozen check, so "the specification is written and readable" becomes a check receipt like every other claim of completion, and that check had to fail before the agent started, because the document did not exist. A document that clears it and is still refused by the parser stops the run and relays the parser's own words.
- CON-10: who writes a derived ticket comes from the specification — the requirement group's side — and who assesses it comes from the envelope. A requirement group the kind of work staffs nobody to write stops the run by name rather than being staffed with read-only roles and looking complete.
- CON-10: the provider a run was started with is read back out of its records at every later stage, because after the first command the caller is the host driver, which has no window and made no choice.

### Changed

- CON-10: the driver's pass also steps unsettled Conductor runs, and skips any run standing at `awaiting_approval` — that one is waiting on a person, not on time. A run whose step throws is reported as data like a team run's, so one project's breakage cannot stop the host.

### Fixed

- CON-10: a run's stages read the grant from the run's own record instead of asking whether it is live. A grant stops being live the moment its run completes, which is exactly the moment the `specifying` stage needs to look at it, so every specification reported "the scoping run ended before it began". Found by a test, not in the wild.
- CON-10: a blocked ticket no longer counts towards a run completing. Completion comes from check receipts and a block is their absence; the run now ends naming what blocked.

## [Unreleased] — 2027-01-01 (the run record, and one thing to approve)

### Added

- CON-10: `conductor_runs` and `conductor_run_events` (migration 40) give the work a person asked for one identity. The row is the current stage and is mutable so the driver can read it in one query; the events beside it are immutable, so how a run reached its stage, refusals included, is never rewritten by a retry.
- CON-10: a role the person named is staffed whenever the work can use it, and when it cannot, the reason is said in plain words with the kind of work named and somewhere else to ask. Nothing is substituted in silence. Assessors are added regardless and are declared when nobody asked for them, because an unexplained reviewer is the same failure from the other direction.
- CON-10: one digest covers the envelope, the specification revision and every ticket's identity, criteria, agents, check and write paths. If anything changes between being shown and being approved, the approval is refused — nobody consents to one plan and receives another. The summary text is built from those same fields rather than from model output.

## [Unreleased] — 2027-01-01 (the run loop leaves the window)

### Added

- CON-16: the host drives approved team runs. Beside the heartbeat it reads which grants the records say are live and advances each one step, so work carries on with the Conductor dock closed and resumes after a restart. It advances and approves nothing: every run was approved when its grant was issued, and an expired or stopped grant stops appearing in the query. A failing step is reported as data and skipped, because the driver runs inside a host that must outlive any one project.
- CON-16: a declared transition table marks every event `auto` or `think`. `auto` means code handles it and no model runs; `think` means one Conductor turn, and must justify in writing what the approved plan leaves open. Only five events wake it, so the cost does not grow with the number of agents working. `permission_requested` is `auto` deliberately: it goes to the person, and waking a model would put one between an agent and its consent.

### Changed

- CON-16: the Conductor chat reads and renders; it no longer moves work along. The `driven` set, the advance interval, the Continue button and the "Not moving on" line are gone, and the status poll now runs whenever a turn is in flight or a run is live — including a run nobody has the window open for. Before this the run loop was a `setInterval` in the renderer, so closing the dock stopped the work and reopening the app silently stopped every run. Stop team is still one click.

### Fixed

- CON-16: `handlingOf("__proto__")` answered `undefined` rather than a handling. A plain property read on the frozen table returns `Object.prototype`, which is truthy and carries no `handling`; it now uses `Object.hasOwn`. Found by a test written for the case, not in the wild.

## [Unreleased] — 2027-01-01 (a refusal keeps its reason)

### Fixed

- BUG-090: a project whose repository has no commit yet is refused by name. `captureCandidateIdentity` read the base commit with `rev-parse HEAD`, which exits 128 on an unborn branch, so the one case the guard below it described — "no supported committed base" — could never reach it, and Approve and start died on a generic inspection failure instead. `headCommit` probes with `rev-parse --verify --quiet HEAD^{commit}`, where an unborn branch is exit 1 with no output and nothing else is, and says what to do: make a first commit. Which checkouts are accepted does not change.
- BUG-090: `BuildError` and `RecoveryError` join the CLI's list of errors whose own code and message are reported. The catch-all exists for unexpected faults; a typed refusal falling into it became `internal_error` with exit 1 and the reason dropped, which is what the desktop showed as "Local CLI operation failed". `RoutingError` is still absent and has no caller outside `@flock/runtime` today.

## [Unreleased] — 2027-01-01 (the Conductor sizes the work; code owns the budget)

### Added

- CON-09: a declared table maps the size of a piece of work to what it may cost — minutes, repairs, how many tickets a specification may become, how many tasks one ticket's team may hold, and a floor under risk. The Conductor may say three words from closed sets (size, risk, category) and nothing else: `parseSizeProposal` discards every other field, so a reply carrying `runMinutes: 600` is read as if it had not. An unreadable proposal falls back to the more careful option, never the cheaper one.
- CON-09: work whose text names authentication, payments or a data migration moves up one size, matched on whole words and reported by name. A budget that silently doubled is indistinguishable from a bug, so the reason travels with the envelope.
- CON-09: three decisions with one source each — the category names the template, because a bug is a bug at any size; the size fixes the numbers and the risk floor, which only ever raises; and the specification stage runs only where the size calls for one and the template staffs somebody who may write it, so `quick` and `bug` skip it without that being stated twice. `rolesForRisk`, written and tested since CON-06 with no caller until now, turns the result into the selection.

### Changed

- CON-09: `runMinutes`, `repairsPerTask` and `maxTeamTasks` were three separate literals and are now three reads of the table's medium row — exactly their previous values, so no behaviour changes and no earlier evidence goes stale. A budget can no longer be changed in one place and not the other.

## [Unreleased] — 2027-01-01 (the PRD stage: the Conductor asks, and code judges the answer)

### Added

- CON-08: a product requirements document is a stage with a parser behind it. `parsePrd` decides whether a PRD exists — every declared section in order, user stories at least one of which reads as a story, flows, both halves of the functional requirements named even when one is empty, and a numbered acceptance list. A refused document returns coded problems with a sentence each, and gets one bounded repair. Neither the product manager nor the Conductor judges this: a writer grading its own handover and a model asserting that a document is fine are the two failures the row exists to prevent.
- CON-08: acceptance checks must read 1..n exactly once each, because a ticket cites a check by its number and a list that skips or repeats one makes that citation ambiguous. Requirement groups and checks must cover each other in both directions: a group citing a check that does not exist is refused, and so is a check no group claimed — a criterion nothing will be measured against reads as scope and behaves as a silent cut.
- CON-08: `ticketsFromPrd` copies each criterion out of the approved document with its number kept, so a Session's goal traces to the line it came from. It rewrites nothing and invents nothing, which is why the derivation is code and not a prompt. Tickets come out backend-before-frontend and carry only their side's writing role; the plan adds reviewers and QA, because a PRD does not staff its own assessor.

## [Unreleased] — 2027-01-01 (the Conductor explores a project and says what it found)

### Added

- CON-13: `conductor.explore` is a bounded read-only pass over the project that leaves what it learned in memory, so the next turn, Session and staffed agent start from it instead of from nothing. It is the same supervised turn shape as the conversation — empty folder, no tools — with its own brief and its own reply shape.
- CON-13: what a finding becomes is decided by code, not by the model. Each claimed place is looked up with `anchorAt` and its digest computed from the file; a finding whose every place resolved is an approved `observed_fact`, and an invented path, a partly-wrong finding or a finding with no places at all stays a candidate `inference` — still given to agents, labelled unproven. Neither is stored as `verified`: where a finding points was checked, not whether it is true.
- CON-13: the Conductor reports its own pass from counts code produced — checked facts, unverified notes, what could not be stored, what was discarded for having the wrong shape — because a model is not a witness to what was written.

### Security

- CON-13: a place only resolves inside the tracked, non-withheld files the brief listed, so naming a secrets file as the home of a finding yields an unverified note and no read. Places that did not resolve are kept in the record rather than dropped, since they are why the finding is unverified.

## [Unreleased] — 2027-01-01 (the Conductor reads memory and its own situation)

### Added

- CON-11: the Conductor you talk to now sees approved project knowledge and its own situational snapshot. It previously read neither — its brief was a file list, a README and the chat history — while a `conductor` context consumer and a snapshot built for exactly this had existed, unreachable from the app, since B5-11 and B5-13. Knowledge is retrieved against the person's message, through the same door and the same authority ladder every agent's pack uses.
- CON-11: the brief says what the Conductor cannot see. Sources that contributed nothing are listed under "What you cannot see. Say so plainly rather than guessing", so an empty section reads as "nothing is known" rather than "nothing is wrong". Work in flight is shown with the paths it holds, so a team plan avoids a collision instead of being refused by the lease layer after the fact.

## [Unreleased] — 2027-01-01 (the Conductor's snapshot stops being blind)

### Added

- CON-12: the Conductor's situational snapshot projects check outcomes, the workspace leases held right now across every Session, and what is blocked. Two of those three were recorded as `source_unsupported` on every snapshot since B5-13, so a Conductor could not see that a check had failed. A check's status is carried as the text the receipt recorded: FAIL, SKIPPED and STALE mean different things, and a receipt with no status reads `unknown` rather than passing by default.
- CON-12: `collisionsWith` answers which work in flight a proposed scope would clash with, before anyone is staffed. The lease layer already refuses two writers on one path; knowing first is what lets the Conductor order the work instead of racing it.

## [Unreleased] — 2027-01-01 (roles that can do their job, and contracts that chain)

### Changed

- CON-06: the product manager writes. It held `mayWrite: false` with no scope, and a plan where nothing changes anything is refused, so a PM could never be staffed and "let the PM scope it" silently became the tech lead. `pm` now writes, fenced to `docs/prd` by a new `pm_writes_outside_prd` boundary: it specifies work without implementing it. Added `frontend` and `fullstack`; `feature` gains `frontend`; new `scope` template staffs a PM with a reviewer, because a PRD nobody reads is not reviewed work.
- CON-07: a role reaches its agent as a contract rather than a word. Each role declares what it hands over and, in both directions, who reads it next and what they take — the PRD carries user stories because the designer builds from them, the design contract enumerates every state because QA tests them, and QA reports per acceptance check and per designed state. `chainBreaks()` reports any place the two directions disagree. `taskPrompt` renders that contract in place of `(role: pm)`; before this, a PM and a backend engineer received identical instructions apart from five characters.

### Fixed

- CON-06: `frontend` sharing the implementation stage with `backend` made two unordered tasks that both default to writing `src`, which `validatePlan` refuses — the `feature` template could not be staffed at high risk. `frontend` now sits in its own later stage.

## [Unreleased] — 2027-01-01 (model and effort picker)

### Changed

- UIR-19: the Conductor chat has one model and effort menu with search, favourites and a Codex sign-in explanation, in place of a plain list. The chosen effort is now sent; it was always Medium. Self-review only.

### Fixed

- UI-BUG-089: the default model is the newest Opus, not the oldest.

## [Unreleased] — 2027-01-01 (readable agent replies)

### Fixed

- UI-BUG-088: replies from the Conductor and agents now show headings, bold, lists, tables and code instead of Markdown marks, and the chat composer has a single focus edge. Self-review only.

## [Unreleased] — 2027-01-01 (folder refusal messages)

### Fixed

- UI-BUG-087: adding a project now says why a folder was refused: no Git, inside another project, a Git worktree, Git data elsewhere, a symlink or unreadable. Self-review only.

## [Unreleased] — 2026-12-31 (Conductor conversation and saved data)

### Added

- A conversation with the Conductor in each project, stored in an append-only log. One message is one read-only turn by the model you choose; it may ask once for tracked files; secrets files are never sent (CON-01, CON-03, ADR-024).
- Tickets the Conductor suggests become Sessions with a goal only when you click Create ticket; they appear in To do (CON-02).
- Plan the team on a ticket: the Conductor proposes the tasks and one check, you approve them on one card, and it runs the team and reports the result. The check must fail on the project before any agent starts (CON-04).
- `pnpm start` in the desktop app keeps projects and history in Application Support across backend versions, with a backup before an upgrade (HIST-01).

### Changed

- New session opens the Conductor.
- `pnpm start` now means the saved data; the practice workspace is `pnpm start:test-workspace`.

## [Unreleased] — 2026-12-31 (design repair: Plan, Checks, shell, Memory, agents)

### Added

- Plan shows the steps of the stored plan with their state and contract; Checks shows the required checks, their receipts and the gate (UIR-10, UIR-13).
- Projects show a Session board in three lanes, a Runs list and Memory; Home shows what is open and searches projects and Sessions; the Session list is a sidebar that opens from the left edge or ⌘B (UIR-04, UIR-05).
- Memory has Files, Learnings and Instructions again, beside the Map and Context delivery views (UIR-14).
- Agents have a roster, a profile and a form of their own (UIR-06).

### Changed

- Closing the window in the persistent workspace hides it and keeps the app running; Quit still checks the host and asks before stopping work (UIR-16).
- The agent dialog in a Session now handles membership and task assignment only.
- The Conductor card is shown as the Conductor's message and says "Session".
- Agents are edited in the Settings card of their profile.

### Fixed

- Sending no longer risks a double post or a cleared draft, and Stop team is never silently dropped.
- Memory shows the full text before Keep; editing a rule keeps its body and other fields.
- Results from an earlier plan revision or build are no longer shown as verified or passed.
- Typed text survives tab changes; failed reads are no longer shown as empty (UI-BUG-065..082).

### Fixed

- A record added while Memory was open appears when its section is opened.

## [Unreleased] — 2026-12-31 (design repair: Conversation and Team)

### Changed

- Session tabs are Conversation / Plan / Team / Checks / Memory. Conversation shows the goal, each agent run, the messages it stored and its outcome, with team consent, permission requests and a composer. Team shows the Conductor and members with a selected-agent panel. Agents, team consent, single-task execution and evidence moved into these; none was removed. Desktop only, no backend change (UIR-08, UIR-09, UIR-11; implemented, unverified; not exercised against a running provider).

### Fixed

- The composer no longer says there is no agent while the records are still loading (UI-BUG-062).
- The core smoke test no longer fails when another app's window covers it (UI-BUG-063).

## [Unreleased] — 2026-12-31 (backend: Claude Max 20x)

### Fixed

- A Claude Max 20x subscription, which the host calls "Claude Ultra", was refused at every launch (BUG-059). Approved by the user; uncommitted, so the pinned test workspace does not have it yet.

## [Unreleased] — 2026-12-31 (design repair: Conductor and header)

### Changed

- The Conductor is a chat panel beside the project's Sessions, not a separate page. The model planning form is under "Plan with a model" in the panel header.
- One 40px header carries the breadcrumb, Session tabs, status and actions. Test workspace details and "Start local native host" are behind "Test workspace".

### Fixed

- Sending a goal could return `busy` while the Conductor screen loaded (UI-BUG-060).
- The core smoke test could exit 0 without running (UI-BUG-061).

## [Unreleased] — 2026-12-31 (design repair: capture)

### Added

- UIR-15 design step: proposed Memory V2 screens MV-1..8 inside the project and Session Memory tab. Proposal only, not implemented.
- UIR-01: `pnpm run capture` in `apps/desktop` screenshots the running app at 1440×900 and 1280×800 in a throwaway profile, with the visible text and build identity recorded beside each image. Test tooling only.

## [Unreleased] — 2026-12-30 (core workspace: host, agents, Codex isolation)

### Added

- `host.status`, `host.shutdown`, `run.list`; `run.status` reports the deadline, requested settings and why a permission request cannot be accepted.
- Named project agents: `agent.capabilities/create/update/disable/get/list`, `session.member.add/remove/list`, `task.assign/assignments`. None of them starts a worker.
- A task assigned to a named agent launches as launch version 2 (`run.prepare` with `agentId`): the approved knowledge for that Session, agent, role, project and machine follows the prompt, consent covers its digest, and `context.delivery.list` shows what was sent and what the agent said it used. Version 1 launches are unchanged.
- Dependent tasks launch through their assigned agent once every dependency is verified on its current bytes, starting from that work. `team.prepare/authorize/advance/status/stop` run an approved plan one step at a time with independent checks, a bounded number of repairs and a reviewer verdict; `message.send/list` and the `MESSAGE-TO`, `ANSWER` and `VERDICT` reply lines carry questions, handoffs and reviews into each recipient's next run. Sequential only; parallel writers are refused. Fixture-tested.
- `conductor.advise.prepare` with `includeKnowledge` sends approved project and global knowledge with the advice request, with the same consent digest and delivery record as a task run. A confirmed goal staffed by the Conductor runs as a team end to end (fixture-tested).
- `candidate.capture` with `runKey` commits a successful run's worktree onto its own branch and identifies it, so protected checks and the gate run on what the agent actually produced. Ignored files, changes outside the write scope or a redirected Git pointer refuse it.
- A Flock-owned Codex home, so Codex can be launched without the person's configuration or rules (ADR-020). Fixture-tested only; no live Codex run.

- Memory V2 core: `atlas.build/snapshot/neighbourhood/search/entry/freshness/propose/revise`. A rebuildable index of TypeScript files, declarations and static imports; routes, journeys, traps and findings as ordinary memory records pinned to source. A changed or moved place is marked in views and in what an agent is sent. A `FINDING` line in an agent's reply becomes a candidate a person reviews (ADR-023).
- Knowledge about the task's own words is now taken first within each authority level.
- Fixed: the native host no longer exits when its server is slow to name its environment (BUG-058). A code-map import written for a built `.mjs`, `.cjs` or `.js` file now reaches its source.

### Security

- A permission request whose reason is blank, truncated or past its deadline cannot be accepted. A second host on the same state is refused. Codex is refused over a repository `.codex` folder.

## [Unreleased] — 2026-12-30 (desktop-started native host)

### Fixed

- BUG-054: the native server gets the user name from the operating system, so a host started by the desktop app can read the provider's login. Self-review only.

## [Unreleased] — 2026-12-30 (native dispatch behind run.start, B4-01/B2-08)

### Added

- Live Conductor advice (B5-19): `conductor.advise.prepare/start/status/stop`, schema 36, ADR-019. One live advice turn completed.
- `plan.heads`: the current plan with each task's acceptance head in one read.
- `run.prepare`, `run.start`, `run.status`, `run.respond`, `run.stop`, `run.reconcile`, `run.events`; a Flock-owned T3 server (`pnpm native:serve`) and a disposable hand trial (`pnpm native:trial`, [guide](Docs/engineering/NATIVE-TRIAL.md)). Schema 35. Contract: API-CONTRACT "Native execution v1", ADR-018. Unreviewed; one live read-only Claude run has completed through Flock.

### Fixed

- BUG-048 and BUG-049: the provider adapter could not route to either Claude or Codex.
- BUG-050: model, usage and permission requests were invisible on real T3; an unobserved model no longer counts as success.
- BUG-051 (critical): launched agents inherited the owner's Claude permission rules. BUG-052 and BUG-053: step limit visibility and six dispatch defects.

### Changed

- **Breaking:** `run.start` no longer always refuses; it requires a configured server and an exact consent digest. `runtime.status.nativeDispatch` may be `configured`. A run confirmed never dispatched no longer counts as unresolved.

## [Unreleased] — 2026-12-30 (B5 coordination: the five unblocked rows)

### Added

- **B5-01 minimal role selection** (IMPLEMENTED_UNVERIFIED, not reviewed). Two of
  this row's three halves already existed and said so in their own headers: B5-17
  declared the template catalogue and B5-21 built the task graph. What was missing
  was its first acceptance word — **how few roles the work actually needs**.
  `minimalRoleSelection` and `rolesForRisk` add that, with a new declared
  `minimumRoles` per template. **Escalation is declared, not inferred**: low is the
  template's own floor, medium adds its independent assessors, high is everything
  it declares. Two assertions are **properties over the whole catalogue** rather
  than examples — escalation is monotone (low ⊆ medium ⊆ high, for all five
  templates), and **every tier that staffs a writer also staffs an independent
  assessor**, which is the reason the minimum is written by hand instead of
  computed as "the writers". The result goes back through `validateRoleSelection`,
  so BUG-044's per-entry freeze and the read-only-role rule still hold. Scope for a
  role a tier does not staff is **refused, not dropped**: quietly ignoring it would
  hide what the caller asked for. 9 tests. Evidence [B5-01](tests/B5-01.md).

- **B5-02 direct bounded ask and handoff** (IMPLEMENTED_UNVERIFIED, not reviewed).
  One question from a brief to a role, with a deadline, a context pack by
  reference, and exactly one reply. **Asking is not dispatching** — a test asserts
  no row appears in `runs`, `external_actions` or `assignments`. Message kinds are
  **declared, not free text**: each names the single role accountable for it, so a
  question to the wrong role is refused rather than sitting in an inbox nobody
  owns; the PM, designer and QA channels the row named all exist. Four bounds,
  each in code **and** in the schema: depth capped at 3; **one question of one kind
  per role per chain**, because `PM asks QA asks PM asks QA` is the actual shape of
  an agent loop and a unique index refuses its second step; one reply, by trigger
  and WHERE clause; and an expired handoff that cannot be answered. The bound is
  per chain, not a permanent ban. 17 tests, every assertion reading persisted rows
  with a movable clock so a deadline genuinely passes. Migration 31.
  Evidence [B5-02](tests/B5-02.md).

- **B5-03 serial integration order over parallel work** (IMPLEMENTED_UNVERIFIED,
  not reviewed). B5-22/B5-23 gave parallel work its start; this is what happens
  when two workers who legitimately ran in parallel both finish. **It does not
  perform a merge** — no git, no worktree, no branch. It owns the order and the
  gate, and the git work stays behind the B2-04 worktree boundary rather than being
  reimplemented worse. Seriality is a **unique partial index**, so a second
  mid-merge row for a Session is unwritable, and a test reaches past the service to
  prove it. Order is dependency-then-task-id and **beginning out of order is
  refused**, so a recorded ordinal describes what happened rather than what someone
  attempted. The clause that matters: **completing requires a receipt whose
  candidate digest is the tree the merge produced** — a receipt from the worker's
  own tree is evidence about a different tree, refused by digest comparison and not
  trusted by provenance. The head moves only on a successful completion, which
  correctly makes every still-queued candidate stale, because each was proven on a
  tree that no longer exists. A merge producing the head it started from is
  refused: an unchanged tree proves nothing. 14 tests. Migration 32.
  Evidence [B5-03](tests/B5-03.md).

- **B5-04 dynamic goal revisions and dependency invalidation**
  (IMPLEMENTED_UNVERIFIED, not reviewed). `reviseGoal` has existed since B1 and is
  used unchanged; this records the **consequence**. **Staleness is transitive** —
  a review of a stale implementation is a stale review — and deliberately scoped to
  the revised goal, because widening it to the whole plan would make every revision
  look catastrophic and teach everyone to ignore the report. Work in flight is
  **named, never cancelled here**: stopping live work is an external effect and a
  person's call. **Old approval no bypass**: `authorizes` is the single place that
  question is answered, and `requireCurrentApproval` **throws rather than returning
  a boolean**, because a boolean is easy to forget to check and what is being
  checked is whether a person agreed to this work. Affected and unapproved are
  reported as different facts. One answer per revision step: a replay repeats, a
  contradiction is refused, because the first finding is what the plan was
  replanned against. 14 tests. Migration 33. Evidence [B5-04](tests/B5-04.md).

- **B5-09 provider usage dedup, corrections and attempt/time metrics**
  (IMPLEMENTED_UNVERIFIED, not reviewed). The dedup key is a digest over **what the
  provider said**, excluding when Pods looked — including the observation time
  would make every poll a new event, which is the bug it exists to prevent; a test
  polls one unchanged turn six times and asserts the token figure is not inflated
  sixfold. A changed report **supersedes rather than overwrites**, so the record
  keeps what was believed and when it changed while metrics read only the current
  report. **Unknown stays unknown**: every count is nullable, there is no default
  of zero anywhere, "unknown" is never written as if it were a model name, and
  every total carries `{ total, reported, unknown }` so no figure can be read as
  covering more than it does — when nothing was reported the total is `null`, not
  `0`, because a zero there is indistinguishable from a real zero and gets summed
  as a measurement. Provider time and Pods' own observation span are reported as
  **separate quantities**, and an end-before-start duration counts as unknown
  rather than being subtracted from a real total. The observer is read-only **by
  type**: `UsageReader` has no write path, and both sides compute metrics through
  one pure function so they cannot drift. Counts come from the routing service's
  existing `observeUsage` rather than a second reading of the same fields. 13
  tests. Migration 34. Evidence [B5-09](tests/B5-09.md).

- **A command surface for all five rows, and an end-to-end exercise of them**
  (IMPLEMENTED_UNVERIFIED, not reviewed). The five rows above were delivered as
  tested mechanisms with **no production caller** — reachable from a unit test and
  from nothing else, which makes a guarantee available rather than enforced.
  `apps/cli/src/coordination.ts` adds 24 commands (`conductor.select`,
  `handoff.*`, `merge.*`, `revision.*`, `usage.*`), and
  `tests/coordination-e2e.test.ts` drives one Session through **fresh OS
  processes** against one persisted store via the real CLI, importing nothing from
  the runtime — if a command is not wired, the test cannot reach the behaviour.
  It closes by reading the store directly, because absence is the claim: `runs`
  and `external_actions` are **empty** while the four new tables hold exactly what
  was recorded. **No provider is contacted and no agent does any work**: every
  tree digest is synthetic. This is end-to-end over Pods' own control plane, not
  evidence that Flock orchestrates real work — which is what B4-07 exists for.
  Evidence [B5-E2E](tests/B5-E2E.md).

- Suite: **400 declared / 398 pass → 469 declared, 467 pass, 0 fail, 2 pre-existing
  Funes skips**. `pnpm lint` 0 warnings 0 errors over 156 files; `pnpm typecheck`
  exit 0; schema version 30 → 34.

### Fixed

- Two defects in this session's own new code, caught before any commit and recorded
  rather than quietly repaired. **No BUG id was assigned, because neither ever
  reached a candidate.** (1) `answer` recorded a handoff's expiry _inside the
  transaction it then aborted by throwing_, so the expiry was rolled back with the
  refusal — found by a test asserting persisted state instead of the return value,
  and the same trap was then avoided deliberately in B5-03's `complete`. (2) The
  merge queue's partial unique index surfaced as a raw SQLite error where the
  `MergeStore` interface promises `false`; fixed in the service (explicit serial
  check, so a caller gets a reason) and the adapter (constraint translated, not
  leaked).

- **`ProviderError` was not a known error in the CLI's top level**, so a malformed
  usage report would have surfaced as an opaque `internal_error` with exit 1 —
  hiding a caller's own bad input behind what reads as a crash. Found while wiring
  the command surface; it now returns `invalid_input` with exit 2, asserted end to
  end.

## [Unreleased] — 2026-12-30 (desktop accepts native-run backend 03c80ec)

### Fixed

- UI-BUG-054: the desktop host accepts the isolated-agent launch field and permission requests up to 64,000 characters. Tests use a fake adapter; no real agent has been run from the app. Independent review pending.

## [Unreleased] — 2026-12-30 (frontend frozen workspace install)

### Fixed

- BUG-042: reconcile the root workspace lock with the audited standalone desktop lock, preserving existing dependency versions, integrities, and snapshots. Clean Mac arm64 offline frozen install with scripts disabled passes; root and desktop regressions, typecheck, lint and identical desktop build pass. Independent lock and install review pending; no native acceptance gate advanced.

## [Unreleased] — 2026-12-30 (deterministic staffing desktop integration)

### Added

- UI-2: explicit role selection and bounded relative scope, initial plan generation through the merged Conductor staffing command, persisted task briefs with role, dependencies, required check IDs and digest-bound scoped context reference inspection. No claim/dispatch, automatic advisor, memory bodies, or inferred check results. Existing manual plan and approval retained. Expanded native journey: 117/117 passed on exact candidate; combined independent and manual acceptance pending. See tests/UI-2.md.

## [Unreleased] — 2026-12-30 (Conductor v2 desktop compatibility)

### Changed

- UI-2 reads and validates the merged Conductor proposal v2 candidate, renders original goal separately from stored advice, human review, questions, context and refused reductions. No new mutation channel, advisor invocation or dispatch. 399 root tests passed (2 optional skips), 43 desktop passed, focused advice fixture readback passed; native rerun required. See tests/UI-2.md.

## [Unreleased] — 2026-12-30 (native smoke repair)

### Fixed

- UI-BUG-051: exact project smoke assertion identities (13 first, 35 reopen) replace stale 30-count gate; missing, false, extra or substituted assertions fail. Preserve both UI-2 PNGs and require complete successful evidence. Prior 109/109 true assertions but overall false report retained; fresh native verification pending.

## [Unreleased] — 2026-12-30 (contract fixture integration)

### Added

- UI-2: real exact-revision plan and acceptance readback, manually authored initial read-only fixture task and check definition, explicit digest-bound approve/decline with stale refusal, scoped artifact list and verified safe-text viewer. 42 local desktop checks pass. No automatic plan generation, full revision discovery, production state or dispatch; phase acceptance remains pending. See tests/UI-2.md.

## [Unreleased] — 2026-12-30 (desktop Conductor integration)

### Added

- UI-2: connected scoped disposable-fixture proposal, exact-digest create/attach/cancel, idempotent retry and persisted Session/goal readback against B4-08 in incoming main `411aaa0`. No new dependencies, backend code edits or dispatch; plan, acceptance, documents and messages remain pending. 41/41 desktop local tests passed; combined 104-check native harness and independent acceptance remain unverified. See `tests/UI-2.md`.

## [Unreleased] — 2026-12-29 (memory foundation)

### Added

### Fixed

- **Independent verification found two high-severity safety defects in the B5 work and both are fixed** (2026-12-30). A Codex QA session reproduced them against candidate `014d10f`; the implementer confirmed both by reading the source and re-running the reproductions before changing anything.

- **BUG-043 — a held claim did not block a conflicting claim in a later plan revision.** Staff a Sesh with `backend` holding `src` write and claim it; restaff the Sesh and claim the new `backend` brief; **both are held**, with overlapping write scope, needing no concurrency, no trigger removal and no tampering. Cause: `claim` read its siblings with `listBriefs(projectId, seshId, brief.planRevision)` — **conflict is a property of the Sesh, not of one revision of its plan**, and the query encoded the wrong noun. Fixed with `listSeshBriefs`, while dependency resolution stays within the brief's own revision because `dependsOn` names that plan's task ids. Regression-tested over persisted rows; falsified at 13 pass / 1 fail. **This defeated the guarantee B5-23 exists to provide**, and the B5-22 falsification that "bit" did so only against the single-revision case the suite could express.

- **BUG-044 — a validated role selection could be widened through the caller's own alias.** `Object.freeze([...scope])` freezes the _array_ and leaves the caller's **entry objects** shared and mutable, so setting `access = "write"` after validation returned produced a domain-valid plan giving `reviewer`, `qa` and `pm` write scope — the exact boundary B5-17's receipt called "a policy boundary, not a pretend identity". **A validated capability the caller can still edit is not a capability; it is a suggestion.** Entries are now copied and frozen individually; falsified at 9 pass / 2 fail, and the verifier's original reproduction now returns `read`. Stated honestly: the CLI parses fresh objects per request, so no external request was shown to exploit it — it is an in-process module-boundary defect, and that module is the boundary this project relies on.

- **BUG-045 — the fifth vacuous assertion, and the one I did not find.** The test meant to prove an incompatible claim is refused staffed two briefs whose scopes **cannot** overlap and asserted they do not overlap; its comment claimed to test the "ready set" while never calling `ready`. Replaced with one that calls `ready`, checks pairwise non-conflict over the set actually offered, and claims every offered brief. After B5-13's digest, B5-15's reducer binding and B5-18's body column, this is the fifth — and the first found by someone other than me, because **falsifying a guard only tests the cases the suite can already express**.

- **BUG-046 and BUG-047 — two architectural detectors did not bind.** The memory single-door scanner returned `[]` for `import * as store from "@flock/store"` followed by `store.sqliteMemory(...)`, and read only `.ts` while the desktop host is written in `.mts`/`.cts`. The monotonicity scanner matched only `.suggestion.`/`.suggestion[`, so `const { suggestion } = envelope` — which the verifier used to pick `attach` from a `conflict` floor without the reducer — was invisible. **A rule a rename defeats is not a rule.** Both hardened, with the bypasses added as positive self-tests and the advice predicate extracted into a named function so scanner and self-test cannot drift; each falsified at 6 pass / 1 fail. **No off-allowlist access or production bypass existed** — the enforcement was the defect, not the code it guards. Limitation kept: these remain regexes over source text, not type-aware analysis, and no claim is made that every syntax is caught.

- **Corrected my own stale baselines in the verification brief**, both reported as findings: the merge produces **four** documentation conflicts, not three (my own later BUG-042 commit invalidated the number I had measured), and the combined `format:check` flags `apps/desktop/pnpm-lock.yaml`, not `tests/UI-0.md`.

- Suite after the fixes: **400 declared, 398 pass, 0 fail, 2 pre-existing Funes skips**, up from 396/394. Four fixes, each falsified by reverting it in isolation.

### Added

- **Published to `origin/main` at `a140463` on 2026-12-30** on explicit user instruction, setting upstream tracking for `main`, which had none. Ten commits from B4-08 onward, including another session's `411aaa0` native-dispatch investigation that was already on `main`. **Publication is not verification**: every row below marked IMPLEMENTED_UNVERIFIED is still unreviewed and no gate moved.

- B5-21 a role selection becomes an ordered task graph (IMPLEMENTED*UNVERIFIED, not reviewed): `planFromSelection` turns B5-17's validated selection into a `PlanContract` and hands it to the domain's **own** `validatePlan`, so cycles, dangling dependencies and unordered tasks with overlapping write scope are refused by the single place that rule already lives rather than by a second copy that could drift — a test asserts the refusal arrives as a `PlanError`, which would break if staffing ever grew its own version. Two orderings carry meaning rather than taste. **Stages, not a chain**: `backend` and `design` share a stage, because a chain was the obvious implementation and is the wrong one — it would order everything, so nothing would ever be unordered, so the scope-conflict rule could never fire. **The reviewer goes after the verifier**, because a review reads the diff \_and the evidence*, and ordering it beside QA would let a review land before the checks it is meant to weigh. An absent role closes the gap instead of stranding the roles after it. The plan grant is **computed from the staffed tasks**, so a caller cannot widen a plan's authority past the roles it actually staffed. Fan-out is a property of the template and not of the caller's wishes; under a template that permits it every task of a later item waits on the first item finishing; an item **narrows** a role's scope and never widens it, and a read-only role stays read-only however the item is written. Evidence: 11 tests in `tests/conductor-staffing.test.ts`, five guards proven to bite. **Corrected while testing: two fixtures used the `design` role under the `feature` template, which does not declare it — the catalogue was right and the fixtures were wrong**, so the fixtures were fixed. Stated plainly: staging is a **declared table, not a reasoned or learned order**, and risk derived from `mayWrite` alone is a placeholder, not an assessment.

- B5-22 and B5-23 task briefs, each carrying its context by reference, and no two conflicting briefs ever held at once (IMPLEMENTED*UNVERIFIED, not reviewed): **this is the row that closes the gap B5-17 and B5-18 named in their own receipts** — the role catalogue had no consumer and no path handed anybody a pack. Migration 30 adds `task_briefs`, STRICT, immutable by trigger, claimable by one assignment only and retained on delete; schema version 30. **Deliberately not the `assignments` table**: an assignment carries a lease, a fencing token and a process identity, which are what authorize a process to act, and writing a brief there would mean **inventing a lease for work nobody is doing** — a fake lease is worse than an honest second record. A brief is staffing; an assignment is execution. A brief stores `context_id` and `context_digest` and **B5-18's lesson is applied directly**: the absence of knowledge text is asserted against the \_schema* rather than only the data, because B5-18 discovered a leak test can pass purely because storage has nowhere to put a body. Forgetting a memory leaves the brief intact and still verifying with the body reading **null, never stale text**. On conflict, `validatePlan` holds the property of the _plan_ while `claim` holds the property of the _moment_, and a test proves the second is not a restatement of the first by widening a brief's scope behind the service's back and confirming the claim still refuses. Claiming out of order is refused, so a reviewer cannot start before the evidence it reads; a brief is claimed once, enforced at the service, by a trigger, and by a replay of the same claim. One change to shared code: `sqlitePlans` gained the **same `inTransaction` flag `sqliteCommandJournal` took in B4-08 for the same reason**, default unchanged, with every pre-existing plan test passing. Evidence: 13 tests in `tests/conductor-briefs.test.ts` against a real store; nine guards proven to bite. Suite 396 declared, 394 pass, 0 fail, 2 pre-existing Funes skips; receipts `tests/B5-22.md` and `tests/B5-23.md`. **No dependency added.**

- **Two falsification attempts in B5-22 did not bite, and both are reported rather than dropped.** The atomicity test was found to be **vacuous**: moving plan validation inside the write, and then removing the transaction entirely, both left all 12 tests green, because the refusal being tested is thrown while the contract is built and therefore always before any write. **Closed in the same change** by adding a thirteenth test that forces a failure _after_ the plan is appended and the first brief is inserted; re-falsified by removing the transaction at 12 pass / 1 fail. The guarantee is real and is delivered by **transaction rollback**, not by the ordering, which is only a fail-fast convenience. Separately, the storage `WHERE assignment_id IS NULL` clause has **no reachable failure mode of its own** while the claimed-once trigger exists; it is kept as defence in depth and recorded as **subsumed rather than proven**, because calling it independently verified would be false.

- **Honest statement of what is still missing after B5-21 through B5-23.** The deterministic half of the staffing gap is closed: a selection becomes an ordered plan, every task becomes a brief, every brief carries a pack, and conflicting briefs cannot both be held. **Nothing dispatches.** No provider, scheduler, workspace or lease is touched; `conductor.brief.claim` has no production caller; `ready` reports dependencies as _claimed_ rather than _completed_, because there is no completion signal to read and calling a claimed dependency done would be a lie. The execution halves of B5-02 and B5-03 remain BLOCKED behind B2-08 and the B2-10 gate, and B5-19 and B5-20 remain unauthorized and unstarted.

- B5-17 the declared role catalogue and B5-18 assignment context by reference (IMPLEMENTED*UNVERIFIED, not reviewed): the two rows that make "all the agents are like PM, design and QA agents" a declared thing rather than a prompt. B5-17 defines seven roles (`pm`, `tech-lead`, `backend`, `design`, `qa`, `reviewer`, `docs`) and five templates (`feature`, `bug`, `quick`, `design`, `data-batch`), both **deeply frozen**; the advisor may select from them and `validateRoleSelection` decides, with **no model anywhere in the path**. Required checks are referenced **by id only**, so verification records remain the single source of truth and a catalogue can never define a check. Two safety boundaries are enforced where a selection is validated rather than described in documentation: **a read-only role — `reviewer`, `qa`, `pm` — may never hold write scope**, whoever asked and whatever the template says, because reviewer independence is a policy boundary and not a pretend identity; and **one item before many** for `data-batch`, the only fan-out template. It **refuses rather than trims**: an unknown role or template is refused \_naming the declared set*, a role outside its template is refused, an empty selection is refused, a duplicated role is refused because two agents holding one role is an ownership conflict and not a staffing decision, and every template must include a reviewer. Evidence: 9 tests in `tests/conductor-roles.test.ts`, five guards proven to bite. **Stated plainly: nothing consumes the catalogue yet** — B5-16 carries `roles` and `template` without applying them and no row wires them to assignment, which is a real gap and not a formality.

- B5-18 proves that **every assignment receives its context by reference and never raw memory**, and deliberately adds **no production code**: the property is structural and the work was proving it holds for an `assignment` consumer rather than only a task. Forgetting a memory leaves the selection intact with `missingBodies` naming it and the body reading **null, never stale text**. Scope isolation is by construction through `memory.effective` — a foreign memory is not even an omission, because it was never a candidate — and an unapproved record reaches no worker. B5-11's authorization seam is used for real: a worker confined to `assignment-001`/`backend` is refused a different id, a different role and a different consumer kind. **The no-leak guarantee was found to be structural by trying to break it**: planting a body field on an in-memory pack leaked nothing because `context_pack_items` has no column for one, so the schema is now asserted directly — no pack column named `body`, `text` or `content`, and no pack table containing the secret — and falsified by adding a `body` column to the migration. That attempt is **recorded as non-biting rather than dropped**, with the reason. Evidence: 7 tests in `tests/conductor-assignment-context.test.ts`, two guards biting. Suite for both rows: 372 declared, 370 pass, 0 fail, 2 pre-existing Funes skips; receipts `tests/B5-17.md` and `tests/B5-18.md`. **No dependency added.** Limitation stated rather than implied: **no assignment path calls this yet** (B5-02 and B5-03 are TODO), so it proves the property an assignment will have, not that a worker has been handed one.

- Cleanup found by `pnpm lint` on the B5-17/B5-18 candidate: a dead `target` lookup in `intake.ts`, left unused when B5-16 moved target resolution into the reducer. Removed; no behaviour change, suite unchanged at 372/370.

- **The authorized run of ADR-017 ends here.** B5-11 through B5-18 are implemented and unreviewed; **B5-19 (live advisor wiring) and B5-20 (held-out human-judged evaluation) are not authorized and were not started**. Until B5-20 exists, **no claim that the advisor is better than the deterministic floor may be made**, and none is made here.

- B5-16 advisor-enriched proposals (IMPLEMENTED_UNVERIFIED, not reviewed): `conductor.propose` accepts an optional situational snapshot and advice envelope. **Proposal content schema version 2**, carrying `contextId`, `contextDigest`, `restatedIntent`, `questions`, `needsHuman`, advice provenance and `refusals`. The floor is built first, then advice is validated and reduced **inside the same transaction and inside the authority boundary**: obtaining advice is asynchronous and belongs to a transport, but **deciding what it is allowed to change is not** and does not leave the service. Routing may only be raised — a `create` the advisor would make an `attach` stays a `create` and the attempt is recorded as a refusal with its axis and reason, while a raised outcome says so in the recorded reason. **The recorded goal is always the user's own text**; a restatement is a separate field for a person to read, and making it overwrite the goal fails the suite. Advice must name the snapshot it answers, an id and digest must be given together, and a mismatched envelope digest is `context_mismatch` — a proposal can never carry advice about a situation nobody recorded, because then nothing could check it. Advice sits **inside the idempotency fingerprint**, so replaying a key with different advice is `idempotency_conflict` rather than a silent swap of what a person will be shown. `needsHuman` deliberately does **not** block `conductor.confirm`, which is itself a person; it tells an automated caller to stop, and only a `conflict` recommendation makes a proposal unconfirmable. A proposal still creates nothing, advised or not, and **all 24 pre-existing B4-08 tests pass unchanged**, which is the compatibility evidence for the schema bump. Evidence: 8 tests in `tests/conductor-advised-proposal.test.ts`, five guards proven to bite; suite 356 declared, 354 pass, 0 fail, 2 pre-existing Funes skips; receipt `tests/B5-16.md`. **No dependency added.** Stated plainly: **no advice is produced anywhere** — the CLI accepts an envelope and never invents one, because no model is wired — so nothing here is evidence that real advice helps; and `template`, `roles` and a suggested plan are validated and carried but **not yet acted on**.

- B5-14 and B5-15, the advisor port and **the monotonicity law** (IMPLEMENTED_UNVERIFIED, not reviewed): the heart of ADR-017. **No model and no provider contact anywhere in either.** B5-14 defines what advice looks like and validates it, **refusing rather than repairing** — an unsupported envelope schema **fails closed** instead of being interpreted, advice whose `contextDigest` does not match the snapshot is `stale_revision` rather than merged, an **unexpected field is named and refused rather than quietly trimmed** because an extra key is the shape of an attempt to smuggle something past validation, a suggested plan goes through the domain's own `validatePlan` plus the request's fanout limit and scope authority, and a routing suggestion may only name a Session it was actually shown — **a model can neither invent a Session nor widen its own permission**. The deterministic `fakeAdvisor` exercises the whole path offline, and its own comment states it is **not a simulation of a model's judgement**. B5-15 enforces the law: `reduceWithAdvice` returns the **more cautious** of the floor's decision and the advisor's on every axis, never the advisor's alone, because **a prompt is not an enforcement mechanism**. The caution order is `attach` < `create` < `conflict`, which means **a confident `attach` is the riskiest thing an advisor can propose** — a duplicate Session is a mistake a person sees and fixes at once, while a wrong merge silently mixes unrelated work and surfaces much later. `create`→`conflict` is permitted and `conflict`→`attach` is not; risks and questions are additive and the floor's always survive; scope may only narrow; a task limit may only fall; needing a person is sticky; and an equal-caution switch of merge target is refused too, because the same label on a different target is still a different decision. Every reduction of caution is recorded as an `AdviceRefusal` with an axis and a reason, so nothing is dropped silently here either. Evidence: 16 tests in `tests/conductor-advisor.test.ts` including a sweep of **1,500+ reduced decisions** each asserted monotonic, which **asserts its own non-vacuity** (that caution was actually raised somewhere and advice actually refused somewhere) plus a test proving the property checker itself can fail; nine guards proven to bite by reverting each in isolation. **A gap was found while writing the receipt and closed in the same change rather than deferred**: the law bound only callers that used the reducer, so the architectural test now also fails if any module outside `advisor.ts` or `monotonic.ts` reads an envelope's `suggestion` fields, falsified at 5 pass / 1 fail. Suite 348 declared, 346 pass, 0 fail, 2 pre-existing Funes skips; receipts `tests/B5-14.md` and `tests/B5-15.md`. **No dependency added.** Stated plainly: monotonicity says caution cannot fall, **not** that raising it was correct — an advisor that raises caution on everything is monotonic and useless, and usefulness stays unmeasured until B5-20.

- B5-13 the Conductor's situational snapshot (IMPLEMENTED*UNVERIFIED, not reviewed): `conductor.context`, `conductor.context.get` and `conductor.context.verify`. Migration 29 adds `conductor_contexts`, `conductor_context_sessions`, `conductor_context_specs` and `conductor_context_omissions`, all STRICT and immutable by trigger; schema version 29. **No model is consulted.** The snapshot follows ADR-014's discipline rather than inventing a second one: no edit path, references and counts but never bodies, and nothing dropped silently. **Knowledge arrives through the shared door and only through it** — the runtime receives an injected function returning a pack \_reference*, never a memory repository, and the pack is assembled for a `conductor` consumer whose id **is the snapshot's own id**, so a pack and the situation that used it are traceable in both directions; a test asserts no memory body text appears anywhere in a serialized snapshot. Five sources are declared and every one contributing nothing is recorded with a reason; **`verification` and `blockers` are honestly recorded as `source_unsupported` on every snapshot** because B5-09 and B2-07 own them and they are not projected yet, so a reader can tell "nothing is wrong" from "nothing is known". A Session with no goal and a specification at version 0 are included rather than filtered out, because the Conductor needs to know they exist. **B5-12 earned its place one row after landing**: the knowledge wiring was first written as a new module importing `sqliteMemory`, the single-door test failed naming file and symbol, and the wiring was moved behind the door that was already open rather than widening it. Evidence: 10 tests in `tests/conductor-situation.test.ts`, six guards proven to bite; **a gap found by falsification and closed rather than quietly fixed** — removing omissions from the digest preimage initially left every test green, because stored and recomputed digests dropped them consistently, so a tenth test now exercises `situationPreimage` directly across seven variants. Suite 330 declared, 328 pass, 0 fail, 2 pre-existing Funes skips; receipt `tests/B5-13.md`. **No dependency added.** Stated limitation: the Conductor still cannot see verification outcomes or blockers, which is a real gap in situational awareness and not a formality.

- B5-12 context is the one door onto memory, enforced (IMPLEMENTED*UNVERIFIED, not reviewed): an architectural test that reads Flock's own source and fails if a component opens a second door. **No violation existed to fix** — the audit found only six files hold memory access and nothing in `packages/runtime` or `packages/integrations` did, so this turns an existing property into an enforced one, landed deliberately \_before* B5-13 through B5-18 add the consumers that would otherwise hold a repository of their own. Forbidden are the symbols that **grant access** — `memoryService`, `sqliteMemory`, `MemoryRepository` — while types that merely describe memory (`MemoryError`, `MemoryScope`, `MemoryKind`, `MemoryEvidence`) are deliberately permitted, because naming a scope in an error is not reading knowledge and the B5-06 evidence seam carries no authority by construction. The detector reads **import statements only**, so a comment discussing `sqliteMemory` is not a violation, which is asserted directly. The door is seven files with each reason recorded in the test; a second test fails on a **stale** allowlist entry, since one naming a file that no longer holds access would quietly widen the rule, and a fourth guards against a vacuous pass by asserting the scan sees real source. Proven to bite by committing each violation and restoring: a **type-only** `MemoryRepository` import in the Conductor gave 2 pass / 2 fail naming file and symbol, and a stale entry gave 3 pass / 1 fail. Suite 320 declared, 318 pass, 0 fail, 2 pre-existing Funes skips; receipt `tests/B5-12.md`. Stated extent rather than overclaimed: it is a **static import rule, not runtime reachability**, it covers `packages` and `apps` only, enforcement is a test rather than a build barrier, and `apps/cli/src/memory.ts` remains a legitimate human inspection path that this task does not close.

- **ADR-017 accepted as written by the user on 2026-12-30**, authorizing B5-11 through B5-18 in dependency order. B5-19 and B5-20 are not authorized. Acceptance of the ADR is not acceptance of any implementation.

- B5-11 the context subject generalizes from a task to any consumer (IMPLEMENTED_UNVERIFIED, not reviewed): `ContextConsumer {kind, id, role, title, goal}` over `task`, `conductor`, `assignment`, `verifier`, `reviewer` and `client`, making `context.assemble` the **one shared read surface** — the Conductor's intake, an agent's assignment, the verifier, a reviewer and a client all read through it under the same authority ladder with the same recorded omissions. `memory.effective` remains the only selection path, unchanged, so nothing unapproved or out of scope can enter a pack whoever asks. **Backward compatibility is enforced rather than hoped for**: a `task` consumer hashes exactly the three fields the pre-B5-11 subject hashed, in the same order, so **every pack assembled before this change still verifies against its recorded digest**, while any other kind additionally hashes its kind and role so two consumers differing only in who they are cannot collide. Migration 28 is additive — two columns defaulting to `task`, a true description of every row that already existed — and rewrites no row; schema version 28. A second injected policy `ContextConsumerAuthorization` separates "what knowledge exists" from "who may ask for it on whose behalf", so an assignment cannot obtain a reviewer's context by relabelling itself; its default permits whatever the scope policy already permitted, and a refusal names the consumer kind and writes **no pack at all** rather than returning a silently narrowed one. Breaking: `ContextPack.task`/`taskDigest` are now `consumer`/`consumerDigest`, which **makes B5-07's receipt stale on those fields** — its guarantees are unchanged and all 17 of its tests pass against the new surface without modification. Evidence: 8 tests in `tests/context-consumers.test.ts`, four guards proven to bite by reverting them in isolation; suite 316 declared, 314 pass, 0 fail, 2 pre-existing Funes skips; receipt `tests/B5-11.md`. **No dependency added.** Until B5-12 lands, "one shared door" is an intent and not an enforced property: nothing yet stops a component reading memory directly.

- **Corrected in place:** the B4-08 entry below first recorded its migration as **26 with schema version 26**. It is **migration 27, schema version 27** — 26 was the pre-existing spec-scenarios migration. The code always appended last and was correct; only the number written into the records was wrong. Corrected in `tests/B4-08.md`, `TASKS.md`, this file and the session log.

- ADR-017 **proposed, not accepted** (2026-12-30): a context-aware Conductor, designed on user instruction and **not implemented**. Three layers ordered by authority — the deterministic floor decides, a model advises, a human confirms. Its load-bearing rule is the **monotonicity law**: an advisor may only make the system more cautious. It may turn `create` into `conflict` but never `conflict` into `attach`; it may add a risk or a clarifying question but never remove one; it may narrow scope, fanout or budget but never widen one. This is enforced by a reducer that returns the more cautious of the floor's answer and the advisor's, proven by property tests over adversarial suggestion sets, because **a prompt is not an enforcement mechanism**. Second decision: **context becomes a shared service no component bypasses** — memory (B5-05) stays the sole authority, `memory.effective` stays the only selection path, and `context.assemble` generalizes from a task subject to any `{kind, id, role}` consumer so the Conductor, agent assignments, the verifier, reviewers and a future client all read through one audited door with one omission record and one authority ladder. Agents receive references and body digests, never raw memory. Costs recorded rather than glossed: advisor output is non-deterministic, so proposals become auditable but **no longer reproducible from the goal text alone**, and that is not claimed back. New TODO rows B5-11 through B5-20. **B5-19 is the only row needing a live model** and arrives BLOCKED behind native dispatch (B2-08, B2-10); B5-11 through B5-18 are deterministic and need no provider contact. Until B5-20's held-out human-judged evaluation lands, **no claim that the advisor is better than the floor may be made**.

- B4-08 Conductor proposal and confirmation commands (IMPLEMENTED_UNVERIFIED, not reviewed, not accepted): `conductor.propose`, `conductor.get` and `conductor.confirm`, closing the gap the UI-2 backend handoff named — "Conductor propose/route is described in API-CONTRACT.md but absent in CLI". Migration 27 adds `conductor_proposals` and `conductor_confirmations`, both STRICT, with triggers that refuse any edit to a proposal's content, digest, recommendation, target or proposer, refuse a second decision, and refuse deletion of either a proposal or a receipt; schema version 27. **A proposal creates nothing**: it writes one proposal row and the tests assert the row counts of `seshes`, `goal_revisions`, `plan_revisions`, `runs`, `assignments` and `workspace_leases` are unchanged by it, and still zero for plans, runs, assignments and leases after a confirmation. `conductor.confirm` is the only path that creates or attaches, and it carries a literal `dispatched: false` — no provider, scheduler or workspace is touched. Confirmation is bound on five axes, each with its own refusal: content digest (`digest_mismatch`), authority (`unauthorized`), finality (`already_decided`, enforced again by the storage update's own `WHERE` clause), freshness (`expired`) and the current world (`stale_revision`, when reclassification no longer gives the same outcome and target, or the attach target's version moved, or it is no longer draft). A proposal in another project is refused **identically** to one that does not exist, so the refusal is not an existence oracle. Duplicates replay: the same confirm key returns the original receipt and creates nothing twice, a new key on a decided proposal is `already_decided`, and a create registers through the journaled `sesh.register` path keyed by the proposal id so even a bypassed receipt check yields one Session. Routing reuses the **unchanged** deterministic B2-06 classifier; `assumptions` and `risks` are derived from the same scores the caller can see, always state that routing compares goal wording only, and **no model is consulted anywhere in this path**. **No dependency added.** Evidence: 24 tests in `tests/conductor-intake.test.ts` — 23 against a real SQLite store plus one driving the real CLI binary end to end over a real `git init` fixture — five guards proven to bite by reverting them in isolation; full suite 308 declared, 306 pass, 0 fail, 2 pre-existing Funes skips; receipt `tests/B4-08.md`. The contract is a **candidate**: B4-06's freeze and the UI-2 phase gate remain separate decisions, and B2-10, B4-03 and B4-07 stay BLOCKED.

- OSS-08 and OSS-09 **evaluated against running processes** (2026-12-29, ADR-016): both candidate tools installed and run, closing the gap the B5-06 and B5-08 receipts left open. **Neither adopted as a dependency**; nothing entered the Flock workspace. New `packages/integrations/src/funes.ts` — a real read-only `MemoryEvidenceSource` over `funes recall`, invoking one subcommand with `shell: false` and argument vectors only, refusing `hf://` memories, and yielding no evidence on failure so approved knowledge never depends on it. New `tests/funes.test.ts`: five deterministic tests pinning the text contract and the evidence/knowledge separation, plus two live tests skipped unless `FLOCK_FUNES_BIN` and `FLOCK_FUNES_HOME` are set — **7/7 against real Funes 1.15.0**, 5 pass and 2 skip offline, so the suite installs nothing. Measured: OpenSpec **silently applies a stale delta** (validating B5-08's `stale_revision` refusal), Funes recalls across a **zero-term-overlap query** (validating the B5-06 seam), warm recall 0.23–0.44 s, index 80 KB for 6 chunks.

### Fixed

- **Corrected desk-evaluation errors that only an install could reveal**: **both tools ship telemetry enabled by default** and write a persistent anonymous identifier outside the project before any opt-out applies (`~/.funes/install-id`, `~/.config/openspec/config.json`). The OSS-08 record's claim that no telemetry was observed in Funes is corrected in place as **wrong**. Funes' footprint is **194 MB of binary plus ~711 MB of models** — ~905 MB before indexing anything — against a desk estimate discussing only a ~250 MB index. `funes recall` has **no JSON output**, so the adapter depends on a text contract that can change silently.
- BUG-040 (found and fixed in the same change, never shipped): the Funes adapter's `HOME` override duplicated **709 MB** of model cache per adapter home and turned warm recall into a 52.8 s cold one. `FUNES_HOME` already relocates the memory, so the override isolated nothing. Now opt-in, with an explicit shared `modelCache`; verified at **0.79 s with no duplicate cache** against a fresh home.
- BUG-035 frequency **re-measured and corrected twice**: the 3-of-4 "most runs" figure recorded against B5-06 did not reproduce, then a 1-in-15 figure also proved unreliable. Across ~24 runs it fails about 1 in 5, heavily clustered. An A/B test (3 runs with `tests/funes.test.ts` registered, 3 without) failed **1 of 3 either way**, so the new test is not a contributor. No single batch gives a trustworthy rate. Still owned by B3, still unfixed.

### Added

- B5-08 delta specifications (M4, IMPLEMENTED_UNVERIFIED, not accepted): OpenSpec's model implemented natively with **zero dependencies**; **OpenSpec is not installed** (OSS-09, ADR-015), and no compatibility with its artifacts is claimed. Migration 25 adds `specs`, `spec_versions`, `spec_requirements`, `spec_changes`, `spec_change_deltas` and `spec_change_decisions`; schema version 25. A spec starts empty at version 0 and changes only through a change proposal carrying `add`/`modify`/`remove` deltas that a human decides on: a proposed requirement writes no requirement row, and the spec does not move until acceptance. Accepting appends a new immutable version; a rejected or withdrawn proposal never becomes a version and its history is preserved. A decision binds to the proposal's exact digest and is final, enforced in the service and by the storage update's own WHERE clause. A `modify`/`remove` names the digest of the requirement it describes and is rechecked against the current head at acceptance, so a stale proposal is refused rather than reapplied and stays undecided rather than half-applied. Requirements reference an acceptance contract and a check by id and never store a check definition, so verification records remain the single source of truth. Eleven `spec.*` commands. Evidence: 14 tests in `tests/specs.test.ts`, five guarantees proven to bite by reverting them in isolation; receipt `tests/B5-08.md`.

- B5-07 context packs (M3, IMPLEMENTED_UNVERIFIED, not accepted): working context implemented as a **generated versioned snapshot, not a fifth editable store** (ADR-014). Migration 24 adds `context_packs`, `context_pack_items` and `context_pack_omissions`, all STRICT and immutable by trigger; schema version 24. `context.assemble` selects from `memory.effective`, so candidate, rejected, superseded, revoked, expired and other-project memory cannot enter a pack by construction. Ordering is deterministic and fully tie-broken — exact task match, then kind authority, then query relevance, then effective date, then memory id — so relevance never outranks authority and a query reorders within authority rather than filtering applicable knowledge out. **Nothing is dropped silently**: budget exhaustion, the item limit, an unresolved conflict and an unreadable body are each recorded as an omission with a reason. An equal-authority conflict about the same subject **omits every side** rather than choosing one. Items hold a memory reference and a body digest and never body text, so `memory.forget` still removes the content and the inspector reports a null body instead of a stale copy. Six `context.*` commands. **No dependency added.** Evidence: 17 tests in `tests/context.test.ts`, five guarantees proven to bite by reverting them in isolation; receipt `tests/B5-07.md`.

- B5-06 memory retrieval (M2, IMPLEMENTED_UNVERIFIED, not accepted): SQLite FTS5 search over curated memory. Migration 23 adds the `memory_search` virtual table; schema version 23. `memory.recall` returns `knowledge` (approved, in-effect, in-scope, joined to the same effective-knowledge predicate as `memory.effective`, so unapproved and out-of-scope entries are excluded by construction) separately from `evidence` (historical material from an external adapter, with no lifecycle, no approval and no authority). `memory.reindex` rebuilds the derived index from canonical state and `memory.search-drift` reports divergence. Twenty-one `memory.*` commands. **Funes is not installed**: the adapter seam is read-only by contract and exercised by a fixture, because installing the binary touches `~/.local/bin`, user `PATH` and session-boundary hooks outside the authorized repository and needs separate scoped approval. **No dependency added.** Evidence: 8 new acceptance tests (45 in `tests/memory.test.ts`), three guarantees proven to bite by reverting them in isolation; receipt `tests/B5-06.md`.

- B5-05 **accepted at the human reviewer gate and moved to VERIFIED** (2026-12-29), with dependency B4-07 still BLOCKED — an explicit out-of-order decision by the user, recorded in ADR-013. Accepts B5-05 only: B2, B3 and B4 gates are unchanged, B4-07's own criteria are untouched, and no UI work is authorized beyond ADR-011. B5-06 becomes dependency-eligible; acceptance does not by itself authorize starting it.

- B5-05 event-ledger review fixes: migration 22 (schema version 22) recreates `memory_events_no_replace` covering the `(memory_id, transition_sequence)` unique key and adds the partial unique index `memory_events_one_deletion`. `memory.events.pending` now takes the scope it reads and filters in SQL rather than after `LIMIT`, so a scope-restricted consumer is never starved behind events it may not read; acknowledgement refuses an unknown and an unreadable sequence identically. `writeState` asserts it is inside a transaction. Fixes BUG-036 (blocking), BUG-037, BUG-038 and BUG-039, each with a regression test proven to fail against its own pre-fix code. ADR-012 corrected on two inaccuracies it stated: the uniqueness guarantee and the ledger's start at migration 21.

- B5-05 memory foundation (M1, IMPLEMENTED_UNVERIFIED, not accepted): scoped versioned memory records in `packages/domain/src/memory.ts` and `packages/store/src/memory.ts`, schema migration 19 adding `memories`, `memory_revisions`, `memory_sources`, `memory_state`, `memory_decisions`, `memory_transitions` and `memory_tombstones` with immutability triggers. Global, project, Sesh and agent-role scopes; candidate/approved/rejected/superseded/revoked/expired lifecycle; approval bound to an exact revision digest; provenance references to artifacts, bugs, tasks, check receipts, approvals, events, documents and user statements; deterministic authority ordering with explicit conflict surfacing; recorded deletion with tombstone; Markdown projection derived from the same canonical state. Evidence: `tests/memory.test.ts`, 17 assertions against real persisted state; receipt `tests/B5-05.md`.
- Fourteen headless `memory.*` CLI commands in `apps/cli/src/memory.ts`, wired through `apps/cli/src/commands.ts`; `MemoryError` codes now surface as typed CLI failures. A private `memory-objects` content-addressed directory keeps memory bodies separate from Sesh artifact objects.
- B5-05 memory domain events (ADR-012), added on explicit user instruction: migration 21 adds `memory_events` and `memory_event_outbox` with immutability and retention triggers; schema version 21. Every `memory_state` transition emits exactly one event inside the transition's own transaction, so a refused or rolled-back transition leaves no event and an event never exists without its transition; `forget` emits `memory.forgotten` with a null transition sequence. Three new commands: `memory.events` (scoped cursor read), `memory.events.pending` and `memory.events.acknowledge` (authorized per event scope). Events carry no memory content and cannot cause a transition. **Design consequence recorded in ADR-012: Flock now has three event ledgers — `domain_events` (Sesh), `verification_events`, `memory_events` — with no total order across them; unifying them is deferred work needing its own task.** `domain_events` was deliberately not widened: its `sesh_id`, `sesh_version` and `draft|canceled` status are NOT NULL and SQLite cannot drop NOT NULL by ALTER, so widening would rebuild the table B1-06's frozen evidence was taken against. Evidence: six new tests in `tests/memory.test.ts` (33 total), each proven to fail with emission disabled.
- OSS-08 (Funes) and OSS-09 (OpenSpec) desk-evaluation records with pinned commits, licenses, boundaries and rollback; Make0 Brain rejected as a second authoritative memory database. **No dependency added to the workspace.**

### Fixed

- BUG-024: a state directory created before B5-05, or restored from a backup, lacked `memory-objects` and failed every later CLI command. `statePaths` now creates that derived directory on open instead of only during `init`.

### Changed

- B5-05 independent review (2026-12-29) requested changes; the candidate is not accepted. Overstated acceptance claims in `tests/B5-05.md` corrected in place: case 10 (transactional consistency between memory transitions and events) recorded **UNMET** because memory emits no domain events, cases 8 and 9 recorded partially met. `Docs/engineering/API-CONTRACT.md` corrected: `memory.decide` takes `revision`, not `expectedRevision`. Review record: `Docs/engineering/B5-05-INDEPENDENT-REVIEW.md`.

### Fixed

- BUG-025, BUG-026, BUG-031 and BUG-032, the four blocking defects from the independent review, each with a regression test proven to fail against the pre-fix code: a single state-writing path that always appends a transition, body unlink moved to after the transaction commits, authority ranking applied in SQL with a whole-scope keyset cursor and `conflicts()` paging every entry in effect, and `backupMemoryBodies`/`restoreMemoryBodies` with a new `memory.verify` command (15 memory commands in total). Recheck: `pnpm test` 209/209, memory tests 21/21.

### Known defects

- BUG-027, BUG-028, BUG-029, BUG-030, BUG-033 and BUG-034 are now **fixed** as well: canonical second-precision timestamps, expiry validated against the resolved effective date, revision digests recomputed on read, a `memory_state` delete guard in migration 20 (schema version 20), reentrant transactions with snapshot-consistent reads, and validated body-digest removal. Each has a regression test proven to fail against the pre-fix code. `pnpm test` 215/215, memory tests 27/27.
- Acceptance case 10 remains unmet: memory emits no domain events. That is an open design decision, not a defect.
- BUG-035: `tests/build.test.ts:140` is a pre-existing load-sensitive timing flake, unrelated to memory, recorded rather than retried away.
- Superseded by the Fixed entry above: BUG-025, BUG-026, BUG-031 and BUG-032 were originally recorded here as unfixed. Blocking: BUG-025 state and audit history diverge when a superseding memory is forgotten; BUG-026 body objects unlinked before commit, a data-loss window; BUG-031 authority ordering and conflict surfacing are page-local, which falsifies a guarantee documented in `MEMORY.md`; BUG-032 memory bodies are outside backup and restore, so a restored store can serve approved knowledge whose content is unrecoverable.

### Security

- Stored memory content is inert: authorization stays injected into the memory service, and a hostile memory that asks to be treated as policy changes nothing about who may act (covered by test 15).
- Cross-project reads are refused and reported as `not_found`; cross-project promotion is refused outright as `unsupported` in this phase.

## [Unreleased] — 2026-12-27

### Added

- Planning-only backend-first execution scaffold: identical Claude/Codex instructions, granular tasks, milestone gates, technical contracts, integration sourcing, risks, test plan, mirrored skills and documentation templates.
- Reconciled earlier PRD/architecture/design work with P0 evidence/preview workflow; included V3 simulated reference.

### Not implemented

No provider integration, runtime, storage migrations, server, CLI, test runner, hooks, preview server or UI implementation. All runtime tasks remain unstarted.

### Changed — B0-01 foundation intake

- Confirmed dedicated Flock folder and missing Git repository; proposed synthetic foundation fixture and recorded approval/access blocker in TASKS and SESSION-LOG. Documentation only; no backend or fixture implementation.

### Changed — B0-01 remote selection

- Recorded the user-selected empty public GitHub remote `probablyworks-not/fleets`; local Git setup and publication remain pending. No uploads or runtime changes.

### Changed — B0-01 start authorization

- Recorded authorization to begin local foundation work, fixture acceptance assumption, and confirmed Git access blocker. No code, fixture, or remote changes.

### Changed — B0-01 planning exit

- User initialized the dedicated local Git repository on main; verified root, remote and current untracked state, then opened B0-02. Nothing staged, committed or pushed.

### Added — B0-02 foundation fixture

- Observed local prerequisite versions and created a dependency-free synthetic TypeScript fixture with frozen contract, test inputs and sentinel. Verified intentional baseline failure plus two successful checks and preserved protected digests. No product backend, native agent call, dependency install or remote publication.

### Added — B0-03 T3 source audit

- Recorded installed T3 v0.1.18, matching released source SHA, license, integration seam and toolchain/security gaps. CLI-first candidate, no fork, package installs or runtime changes.

### Changed — B0-04 provider capability preflight

- Recorded native login readiness and denied loopback bind; no live provider calls or server started. B0-04 blocked, dependent runtime probes unstarted.

### Added — B0-08 verification source audit

- Pinned Friday and Claw, documented MIT license, direct dependency maps, test source coverage, protected-check gaps and adaptation/rollback policy. No imports or upstream tests run. Frozen synthetic baseline rechecked unchanged.

### Changed — B0-04 resumed preflight

- Verified both native login statuses, a disposable fixture Git commit, and isolated T3 loopback startup and shutdown. Rechecked the frozen fixture baseline. Live provider lifecycle proof remains pending.

### Changed — B0-04 supervised launch evidence

- Recorded the approved synthetic T3 launch attempts, confirmed Supervised mode on the failed Codex thread, and captured the Claude launch failure and Codex App Server EPERM. Rechecked fixture integrity and listener shutdown. B0-04 remains blocked.

### Changed — B0-04 local startup isolation

- Reproduced the Codex startup EPERM outside T3 and verified that a local initialize handshake succeeds with an empty temporary Codex home. Subscription-backed startup remains blocked.

### Changed — B0-04 scoped native rerun

- Recorded native Codex startup and correlated terminal model rejection under Supervised T3, plus the repeated Claude launch failure. Both providers remain short of lifecycle acceptance.

### Changed — B0-04 Codex supervised turn

- Queried account-visible Codex models and completed a Supervised synthetic T3 turn with the advertised default. Claude and the remaining lifecycle checks still gate B0-04.

### Changed — B0-04 Claude diagnosis and Codex resume

- Identified and reproduced the Claude adapter lookup failure in T3. Verified Codex Supervised continuation across a server restart on the same native thread.

### Changed — B0-04 Claude startup trace comparison

- Recorded successful Claude driver construction followed by failed adapter lookup after startup, narrowing the next diagnostic to provider and orchestration registry visibility.

### Changed — B0-04 Claude supervised turn

- Identified the installed T3 build's Claude adapter through read-only registry queries. Completed a Supervised synthetic turn using its advertised Sonnet model.

### Changed — B0-04 native lifecycle evidence

- Verified same-native-thread Claude resume and native command decline and active-turn interruption for both providers. Evidence is pending the separate reviewer gate.

### Changed — B0-04 independent acceptance

- Added an offline quota scenario and passed the separate review of provider lifecycle and quota evidence.

### Added — B0-07 isolated worktree and run-profile probe

- Verified writer scope denial, same-scope lease rejection, independent baseline checkout and PID-bound stop preserving the writer's edit. Separate reviewer reproduced the result.

### Added — B0-05 T3 Workflows durability evidence

- Verified crash recovery, early and duplicate signals, approval timeout and decline, cancellation, and recovery of one synthetic effect. Separate reviewer reproduced the fault runs.

### Added — B0-06 scheduler comparison

- Compared the observed T3 results against OpenWorkflow's documented capabilities and recorded the basis for retaining one scheduler.

### Added — B0-09 proposed foundation decision

- Recorded the reviewed foundation evidence, proposed runtime and storage choices, and the approval gate before B1-01.

### Changed — B0-09 accepted

- Recorded user approval of the foundation decision and unlocked B1-01.

### Added — B1-01 TypeScript workspace

- Added strict typechecking, locked development tooling, lint, format checking, and unit and frozen fixture integration checks. Verified a clean frozen install and fixed the nested runner's inherited context.

### Added — B1-02 SQLite store boundary

- Added transactional schema upgrades, foreign-key enforcement, and standalone SQLite snapshots with checksum-verified restore to a new file.

### Added — B1-03 project identity and repository policy

- Added SQLite-backed project registration, exact-root Git inspection, redacted origin metadata and a clean-worktree precondition. The new migration preserves prior project records without granting them a repository identity.

### Added — B1-04 Seshes and immutable goal revisions

- Added project-scoped Sesh registration and listing, append-only goal history, versioned cancellation and reopening, and migration v4 with rollback and restore coverage.

### Added — B1-05 versioned plan and task graph

- Added scoped plan proposals, risk and scope validation, immutable snapshots and deterministic ready-task selection. Verified prior database upgrade and checksum-verified restore.

### Added — B1-06 command journal and event outbox

- Added atomic journaled Sesh lifecycle commands, project-scoped idempotent retries, durable event delivery state, and a replayable status projection. Tested process exit before commit and concurrent retries.

### Added — B1-07 content-addressed artifacts

- Added immutable artifact revisions, guarded repository file import, scoped and digest-verified reads, and retry recovery after interrupted publication.

### Added — B1-08 acceptance contracts and approvals

- Added immutable contract revisions with weighted criteria, required checks, explicit scoped approval or decline, and proof references bound to the current contract and candidate.

### Added — B1-09 headless CLI and integration gate

- Added local JSON commands and a deterministic process-restart demo for project, Sesh, plan, artifact and acceptance persistence, plus journal replay and projection.

### Added — B2-01 offline-tested T3 provider adapter

- Added Supervised native provider discovery, start, continuation, observation and controls with a fake T3 and fake transport contract harness.

### Changed — B2-01 independent acceptance

- Recorded the separate reviewer's PASS for the offline-tested T3 provider adapter after reproducing the candidate hashes, a clean frozen install and all declared checks. Documented that the offline install property could not be reproduced because the local pnpm store is empty. No candidate, contract or dependency change.

### Added — B2-02 scheduler boundary and durable run state

- Added the scheduler port with a T3 workflow adapter behind an injected command peer, the durable run record in migration v9, run-key idempotency with claim-before-dispatch, uncertainty that blocks blind retry, reconcile-owned redispatch, monotonic restart-safe checkpoints, and single-scheduler ownership enforced in the service and in database triggers. Offline tests only; awaiting independent review.

### Added — B2-03 permission policy and external action journal

- Added default-deny permission evaluation with a closed operation registry, task scope and contract binding, real-path containment that defeats symlink escape, protected read-only paths, process argv, cwd and environment allowlists, and approvals bound to scope, revision, operation and exact target with expiry. Added the managed external action journal in migration v10, recording intent before the effect and the receipt after, journaling denials as evidence, refusing duplicate and concurrent effects, and blocking every retry of an uncertain action until reconciliation. Redacted summaries keep no argument, environment or query values. Offline tests only; awaiting independent review.

### Fixed — BUG-008, BUG-009 and BUG-010 reconcile-path defects

- Scheduler reconcile now verifies the supplied intent against the recorded fingerprint instead of dispatching a substituted payload. External action retries re-evaluate permission, so an approval revoked after an uncertain outcome no longer allows the effect, and a retry cannot substitute a different action. A failed cancel is recorded uncertain in migration v11 and blocks further cancels until reconciled, instead of leaving a possibly cancelled run marked live. Five regression tests added, each confirmed to fail against the unfixed code.

### Added — B2-04 worktree ownership, scope leases and fencing

- Added linked Git worktree lifecycle confined outside the repository root, with branch and base-commit validation performed at the boundary rather than delegated to Git, and bounded allowlisted invocation. Added write-scope leases with monotonic never-reused fencing tokens, recorded process identity, and expiry that authorizes no work while still holding the scope. Disjoint writers run in parallel and overlapping scope is refused by the domain rule the plan graph already uses, now exported as `scopesConflict`. Uncommitted work is preserved: a dirty worktree refuses release and can be abandoned with its changes intact. Migration v12 retains immutable lease history. Offline and local only; awaiting independent review.

### Added — B2-05 assignments, attempts, bounded retries and cancellation

- Added one-owner-per-task assignments with an explicit attempt cap, attempts mapped to scheduler runs by deterministic run key so a repeated start cannot duplicate a dispatch, lease re-checked on every start, bounded retries that close the assignment at the cap, idempotent cancellation after which nothing relaunches, uncertain dispatch that blocks relaunch, and survivor reconciliation that reclaims an assignment only when its process is certainly gone. Migration v13 retains immutable assignment and attempt history. Offline and local only; awaiting independent review.

### Added — B2-06 Conductor classification and proposal validation

- Added deterministic pre-model goal classification that reads only the intent and returns attach, create or conflict with every candidate score for audit, independent of input order. Ambiguity is reported for a person to resolve rather than guessed, canceled Seshes are excluded, and a goal in another script starts its own Sesh instead of being refused. Added structured proposal validation reusing the domain plan rules for cycles, dangling dependencies and scope conflict, with bounded fanout, scope-authority enforcement so a model cannot widen its permission, and refusal of any proposal that contradicts or redirects the deterministic classification. Invalid model output never reaches the dispatcher. Awaiting independent review.

### Added — B2-07 approval signals, pause/resume, decline/timeout and dedup

- Added approval requests raised before any gated effect, with the effect reachable only while the request is approved and that approval still inside its validity window: pending, declined, timed out, cancelled and expired all keep it from being called. The request key pins the whole question including its scope, so an approval cannot be reaimed, and one signal key has one effective delivery, enforced by a unique index as well as by the service. A signal answering a different contract version is stale and leaves the request pending. A signal arriving before its request is retained for the record and never applied, so nobody's approval is inferred from an answer to a question they were not shown. The decision deadline and the approval's validity are separate, and timing out is a refusal that never becomes an approval. Every delivery is recorded with its disposition. Migration v14 retains immutable approval and signal history. Offline and local only; awaiting independent review.

### Fixed — BUG-011 and BUG-012 approval identity defects

- A request key now pins the Sesh, plan revision and task as well as the operation, target digest and contract version, so an approval given for one task can no longer authorize another through a reused key. A signal key delivered again for a different request is refused as a conflict instead of being reported as a duplicate of a decision made about something else. Both found by probing beyond the test suite; two regression tests added, each confirmed to fail against the unfixed code.

### Added — B2-08 provider status, quota and auth handling, model/effort and context handoff

- Added provider health derived from observed capabilities by a closed ordered mapping in which unknown is a real state and is never read as ready, including for an instance the provider did not report. An unhealthy provider is an explicit block or pause and never a substitution: authentication failure, unavailability and unknown state all block with their reason even when a ready sibling exists and a fallback is permitted, because a fallback covers a quota block and not a broken provider. A quota block pauses with the reported reset time, and moving work off it happens only under a fallback the user declared, within one billing account unless crossing was explicitly permitted. A Sesh stays on the account it was first bound to, with bindings appended and never edited. Allowed models and their effort levels are declared by policy rather than inferred, and a ready instance must also offer the model. A change of instance or model is reported as a context handoff and never marked resumable. Unreported token counts stay unknown and are named, never defaulted to zero, and a total is produced only when every count is known. Migration v15 retains immutable provider binding history. Offline and local only; awaiting independent review.

### Fixed — BUG-013 and BUG-014 routing trust defects

- A quota reset time is now believed only when it parses and round-trips as an ISO instant, so unreadable provider text no longer reads as a cleared block and can no longer authorize further spending. Model and billing-account lookups use own-property access, so a model named after an Object.prototype member can no longer bypass the policy allowlist and crash on an inherited value instead of being refused. Both found by probing beyond the test suite; two regression tests added, each confirmed to fail against the unfixed code.

### Added — B2-09 startup reconciliation and action recovery

- Added a read-only scan across the durable boundaries that reports what a crash left behind, proven not to write by hashing the database file, and a recovery pass that settles only what the owning boundary can establish and turns everything else into an explicit blocking uncertainty. A crash around launch asks the scheduler and either adopts an existing run or establishes that it certainly never arrived, never dispatching anything itself. A mutation recorded without a receipt is never retried and holds the project for a person. An attempt whose owner is certainly gone is abandoned, one still holding its lease is left unchanged, and one whose process state is unknown is left exactly as it is. An overdue approval is timed out, which is a refusal and the only finding that does not block. An expired lease is surfaced and never released, because its worktree may hold uncommitted work. Readiness is explicit and one resolved finding never makes a project ready while another stands. Store-side scans reuse the owning stores' own row decoders, which are now exported, so recovery cannot read a row more loosely than the boundary that wrote it. Offline and local only; awaiting independent review.

### Fixed — BUG-015 attempt orphaned under an ended assignment

- Ending an assignment and its live attempt is now a single transaction in both `cancel` and `reconcileSurvivor`, closing the crash window that could leave a live attempt under a terminal assignment. The recovery scan no longer filters by assignment state, so an orphan left by an earlier crash is reported rather than silently making a readiness claim false, and it is closed through the attempt boundary. Found by probing beyond the test suite. This changed B2-05 source, so that task's receipt is stale for `packages/runtime/src/attempts/service.ts`.

### Added — B2-10 fault suite and receipt review (gate not passed)

- Added an end-to-end fault suite composing the real scheduler, attempt, approval, policy-journal, recovery and provider boundaries over one SQLite store, with faults injected at each seam and every effect an injected function whose call count is asserted. It covers the run event stream from a fixture, no duplicate effect under transport faults and concurrent claims, stop that stays stopped and a failed stop that blocks until reconciled, resume that waits for a real approval, four kinds of out-of-scope effect each refused with the effect uncalled, and a mutation whose outcome is unknown blocking every retry until a certain probe authorizes exactly one. The receipt review found that every B2-01 to B2-09 receipt is stale for shared files, in two categories, with current hashes recorded for re-pinning; the B2-05 receipt is stale for a file whose behaviour changed. The gate itself is **not passed**: the one controlled live native task it also requires was not run, because it would contact a real provider under the user's native login without authorization, so B2 remains ungated and no B2 task becomes DONE.

### Changed — B2 independent review (2026-12-28)

- Re-pinned stale file hashes in B2-01 through B2-09 receipts while preserving each original hash table. Current-tree format, lint, typecheck and 1-unit/167-integration test suite passed. Independent adversarial probes found BUG-016 through BUG-020 in concurrent scheduler reconciliation, action retry reconciliation, retry scope binding, approval/probe ordering and cancellation during an in-flight start. B2 remains ungated; production implementation was not modified, and the live native task was not run.

### Fixed — B2 review defects (implementation unverified)

- Added durable compare-and-set claims for scheduler redispatch and uncertain action retries, bound retry identity to the complete originating task and contract scope, and moved approval re-evaluation after the read-only completion probe. Added assignment cancellation-request persistence so a cancellation racing a start waits for the run reference and cancels it before closing the assignment. Migrations v16 and v17 append the required state. Regression coverage includes concurrent scheduler and action reconciliation in the B2-10 fault suite, plus BUG-016 through BUG-020 cases. The selected Codex live task could not start: local app-server initialization returned `Operation not permitted` before a provider turn. Current candidate checks and hashes are recorded in the B2-10 repair update. B2 remains ungated pending the live task and independent review.

### Added — B3-01 local run-profile boundary (implemented, unverified)

- Added version 1 approved run profiles with content-bound approval metadata, explicit argv/cwd/environment, exact candidate identity, child-process ownership, health and terminal checkpoints. Candidate capture binds Git HEAD, tracked diff/index and non-ignored untracked bytes, and rechecks the checkout for concurrent changes. Changed candidates and wrong repository identities fail before launch. Added five local integration tests using temporary fixtures and a real short-lived child process. No dependency added. Status remains IN_PROGRESS until full checks, review and remaining limitations are resolved.

### Added — B3 verification candidate (implemented, unverified)

- Deterministic frozen Node TAP checks with named expected outcomes, baseline-failure distinction, verifier manifest, exact candidate and executable binding, timeout/output bounds and protected-path preflight.
- Schema v18 append-only, hashed verification events; receipt lineage, evidence-only weighted score, mandatory blockers, bounded owner repair, deduplicated goal/task-linked issues and separate digest-bound release review.
- Scoped, clean, approved fast-forward serial Git integration; fixture rechecks the final candidate without deployment. B3-01 fixes BUG-021 and BUG-022. No package or copied upstream source added.
- B3-10 exercises the real disposable Git/SQLite/Node fixture; independent review and B2-10 remain blocked. General untrusted-code isolation, upstream fixture replay, provider repair dispatch and divergent merge support are not proved.

### Added — B4 local CLI slice (candidate, not gated)

- CLI candidate capture and frozen check creation, actual B3 receipt execution, scoped historical cursor, owner repair, issue feedback, current fixture gate/release review and immutable docs draft. Native run.start refuses explicitly; read-only runtime.status and run.get expose bounded checkpoint/uncertainty information without raw action summaries.
- Real disposable CLI pilot implements case-insensitive investor deduplication and repairs numeric-prefix names by a manually authored fixture commit; checks approval, stale/tampered proof, duplicate decision, uncertainty, blocked docs, historical receipt and verified SQLite backup with separately copied artifact objects. No native provider task, production edits, external action or UI.

### Fixed — actual T3 integration contract (BUG-023)

- Replaced unsupported workflow flags and response assumptions with the installed v0.1.18 CLI's real start/show/list/cancel contract; scope-hashed keys, bounded reconciliation, actual persisted timestamps and terminal cancellation confirmation. New adapter identity prevents old-key adoption.
- Added explicit read-only `runtime.capabilities` using short-lived local scoped T3 sessions supplied via environment; no credentials returned/persisted; native command dispatch still unavailable. CLI awaits read-only discovery before closing SQLite. Workspace runtime link only, no external dependency added.
- Actual no-provider T3 probe passed start/replay/scoped lookup/reopen/wait/cancel plus provider capability discovery. Codex fixture failed with provider process exit 1; Claude fixture timed out and persisted cancelled. Neither returned marker or changed fixture. No retry, provider fallback or gate advancement.

### Added — temporary developer test bench

- Local-only dashboard for the real headless CLI and disposable Git/SQLite fixture. Stepwise or full workflow, approval refusal, predefined repair, stale and tampered evidence injection, read-only record inspection, execution log, and targeted scheduler/recovery, verification and backend pilot suites. No native provider calls or production UI implementation. No milestone advancement.

### Added — UI-0 isolated frontend foundation (2026-12-29)

- ADR-011 records user-approved UI-0–UI-2 fixture-only exception and updated phases, including separate memory, daily coordination, preview, registry and analytics phases. Backend gates unchanged.
- Isolated `apps/desktop` adds Graphite tokens and typed custom icon lookup from the handoff plus bounded, allowlisted read-only fixture CLI bridge with independent test entry. No product screen, Electron installation or live dispatch. UI-0-01/02 implemented unverified; dependency acquisition and requested frontend branch blocked. See [UI-0 receipt](tests/UI-0.md).

### Added — B5-10 memory pilot selection harness (2026-12-29)

- Five sanitized pilot fixtures grounded in the recorded failure classes, each with a memory-ON arm and an empty cold project, asserting against actual persisted state. Required knowledge reached in every case, cold arm 0 in every case, zero cross-project leaks, equal-authority conflicts withheld rather than resolved.
- Pass rate, correction count, wall-clock and token usage are **declared missing, not estimated** — three of B5-10's four dependencies are unmet, so no agent can run. A test forbids improvement language in the scorecard. Partial and unverified; no milestone advanced.

### Added — spec scenarios and the requirement↔memory link (migration 26)

- Named `WHEN`/`THEN` scenarios on accepted requirements and on proposal deltas, immutable by trigger and inside both digests, so editing a scenario makes a competing delta stale and a decision cannot approve unproposed behaviour. Closes the gap the OpenSpec evaluation found; **OpenSpec still not installed and not a dependency**.
- A requirement may name the memory revision that motivated it, by reference only — never the memory's text, so recorded deletion still works. Shape-validated only: the cited memory is not resolved, and the link is one-directional. Both limitations are recorded rather than papered over.

### Fixed — BUG-035 build-profile flake

- `tests/build.test.ts` waited a fixed 50 ms for a child process to exit and then asserted it had; under suite load it sometimes had not. It now polls the observed state to a deadline. No product code changed, no assertion weakened. 12 consecutive full-suite runs at 282/0, against ~5 failures in ~24 runs before; a clustered flake cannot be proven absent by any finite run count.

### Investigation — native dispatch H1 comparison (2026-12-29)

- User-authorized direct Codex task succeeded outside the agent execution environment (12.15 s, exit 0, actual fixture read, exact acknowledgment, unchanged SHA-256). Agent-session loopback bind failed with EPERM; normal Terminal bind succeeded. Recorded [evidence and limitations](Docs/engineering/B4-07-NATIVE-DISPATCH-BLOCKER.md#h1-comparison--2026-12-29).
- Documentation only; no implementation defect reproduced, no fix or new BUG ID, no gate advancement. T3 Codex and Claude outcomes remain separate investigations.

### Investigation — T3 Codex supervised pause (2026-12-29)

- A plain-Terminal isolated T3 Codex turn started and reached supervised approval for an in-scope read command. CLI exit 2 waiting, 15.61 s; shutdown cancelled the request, no acknowledgment. Old provider startup error not reproduced. Documentation only; no implementation fix, bug ID or gate movement.

### Investigation — Claude native completion and temporary Codex harness correction (2026-12-29)

- One T3 Claude supervised read task completed, actual Read tool and result verified in isolated evidence. Prior timeout not reproduced. Second T3 Codex task paused for approval and diagnostic harness rejected valid -c wrapper; BUG-041 offline fix in scratch only, no further live execution or Flock source change. No gate advancement.

## [Unreleased] — 2026-12-30 (E2E execution planning)

### Changed

- Added [real-agent end-to-end execution plan](Docs/engineering/END-TO-END-EXECUTION-PLAN.md) and [backend Claude handoff](Docs/engineering/CLAUDE-E2E-HANDOFF.md), aligned with existing B2–B6 and UI phase gates. Updated tracker/roadmap to distinguish published upstream-provider evidence, branch-scoped frontend fixture evidence and missing Flock dispatch composition. Documentation only; no implementation, policy, dependency or gate change.

## [Unreleased] — 2026-12-30 (Memory V2 planning)

- Added [Memory V2 planning package](Docs/memoryv2/README.md), including product requirements, UI-agent handoff and coding-agent handoff with worked examples, phase exits and verification expectations. Documentation only; existing memory/backend/frontend gates remain unchanged.

### UI-0-03 — dependency acquisition preparation (2026-12-29)

- On the isolated frontend worktree, added exact proposed desktop dependency pins and metadata-only inventory tooling. User terminal registry works; Codex DNS does not. No packages executed or verified; no shared workspace changes.

- UI-0-03: script-disabled desktop lock materialized; built a sandbox-configured Electron shell, fixture-only launcher/preload and Graphite Base UI component playground. Native binary and actual launch/QA pending. BUG-040 local host temp-root mismatch corrected with regression.

- UI-0-03 catalogue refinement: reusable form/overlay/navigation/surface components; segmented controls, radio menu, dialog states, reference preview, selectable card, table, scroll area, and undo toast examples; static component accessibility checks. No new dependencies. Native launch/QA not yet verified.

- UI-0-03 BUG-041: fixed nested-worktree dependency resolution by preparing and checking only local ignored workspace links; reject foreign aliases. Prior mixed-candidate test results invalidated.

- UI-0-03 native checkpoint: installed binary observed and app-owned fixture-only native smoke command added, with local screenshot/report and signal diagnostics. Build passes; Codex native launch aborts before evidence. No QA acceptance or phase advance.

- UI-0-03 BUG-042: avoid entry-level awaiting Electron readiness; add opt-in startup diagnostics and regression. Native user-terminal result remains unverified.

- UI-0-03: user Mac native smoke passed after BUG-042; inspected screenshot and corrected Tailwind size/outline class collision (BUG-043). Added regression and native sizing check; current candidate awaits recheck.

- UI-0-03: verified native BUG-043 correction; added reusable closable panel tabs, checkbox list, named controls and targeted app-owned native keyboard checks. Current native run pending.

- UI-0-03: BUG-044 recorded four native keyboard failures; isolated key dispatch and added focus snapshots. Prepared data-only font and shadcn source acquisition command. Native rerun and download review pending.

- UI-0-03: native keyboard smoke passed 13/13. Verified source acquisition, bundled Host Grotesk and Geist Mono plus notices, adopted seven reviewed registry adapters without new npm dependencies, added font digest and registry regression checks. Current native font smoke pending.

- UI-0-03: verified native 14/14 including bundled fonts, aligned remaining existing registry wrappers and added targeted menu/select/dialog focus checks. Proposed exact resize dependency and strict additive lock verification; lock/install/audit and current native retest pending.

- UI-0-03: verified 19/19 native checks and additive desktop resize lock/audit; added reusable Graphite split panels, session-local layout persistence, collapse/restore and four native resize assertions. Current 23-check native rerun pending.

- UI-0-03 BUG-045: previous native 21/23, resize and storage passed. Corrected collapse/restore smoke targeting overwritten button slot; added static regression and stage diagnostics. Next native rerun pending.

- UI-0-03: native resize four checks passed; intermittent select handoff recorded as BUG-046 with bounded focus observations. Added controlled collapsible sidebar and Base UI transient peek, static regression and four native assertions. Current 27-check native rerun pending.

- UI-0-03: pin desktop build digest in native smoke, add pointer resize drag/collapse/restore and fingerprint regression; 31 native checks pending, manual review and spike preflight documented.

- UI-0-03: verified 31/31 native catalogue-only checks and pinned evidence; BUG-046 not reproduced. UI-0-04: isolated synthetic 10k event baseline, replay/gap tests, fixed-height windowing, no-preload native benchmark; combined candidate recheck and native timings pending.

- UI-0-04: synthetic unified diff and resizable workbench baseline, D-5 file column threshold, native two-window drag/scroll/fold measurement harness and combined UI-0 command. No new dependency or backend change; native results pending.

- UI-0: recorded combined Mac native implementation evidence (61/61), verified build and screenshot digests and measured both synthetic risk baselines. Comparative library/ADR review and independent phase acceptance remain outstanding. No source or dependency change.

- UI-0 exit preparation: recorded proposed design decisions and UI-1 contract gaps/owner mapping in the existing receipt; implementation and independent gate unchanged.

- UI-0/UI-1: combined QA timing and six UI-1 tasks recorded per user direction; retain individual evidence and independent acceptance gate before UI-2. Planning only.

- UI-1-01–05 first slice: isolated projects Home and fixed fixture IPC, native folder selection token, real disposable repository registration, project cards and paged read-only Session list, local search/typed states; focused real CLI regression. Combined native QA not run. No backend or dependency change.

- UI-1: shared sidebar collapse/peek, native menu actions, bounded Finder-drop selection and discarded token refusal; actual CLI scale test and two-launch fixture smoke harness. Combined UI-0/UI-1 check prepared, native/independent acceptance pending.

- UI-0/UI-1: recorded successful Mac combined native implementation smoke (84/84), pinned exact build and screenshot digests, confirmed fixture project and Session identity on restart. Independent/manual QA and phase acceptance pending.

- UI-1 independent review repair: serialized latest project reads, guarded Cmd+Return registration and specific file-drop guidance (BUG-047–049), five new regressions and native shortcut assertion; new native evidence and manual acceptance pending.

### Frontend integration checkpoint (2026-12-29)

- Recorded exact repaired UI-0/UI-1 native 85/85 and independent evidence/regression review; manual QA and phase acceptance outstanding. Added UI-2 contract handoff and phased integration strategy. No source, dependency, backend or Git changes.

### UI-2 presentation implementation (2026-12-29)

- User-approved timing exception: added Conductor workspace, local scoped drafts, routing card, actual listed Session navigation, Conversation/Checks, plan stepper, approval and document pane. Backend-dependent actions disabled, unknown data explicit, no new IPC/dependencies/backend writes. 39/39 local tests; added 12 native presentation assertions for next combined run.

### Local monorepo integration checkpoint

2026-12-29 integration checkpoint: frontend fd2c81e plus committed backend main e93e4a4, merge pending user staging/commit. All 36 auto-merged backend paths match MERGE_HEAD byte-for-byte; no backend implementation edited. Five shared docs reconciled, historical UI records retained and frontend issue IDs qualified as UI-BUG-040–049 to avoid independent backend numbering. Root `pnpm test`: unit 1/1, integration 282 pass / 2 optional live Funes skips / 0 fail (284 total); desktop `pnpm test` 39/39, typecheck and build pass. Direct root oxlint 0/0 on 160 files and root tsc --noEmit pass. Root Prettier check warns only on generated desktop pnpm-lock.yaml; lock preserved unchanged. Desktop fingerprint 2ef20a00c91f5a9596d93a08fb5244606f33c282bd197ea0c18d8b166323db53/53; this does not pin the incoming backend. Combined native and manual QA still pending on merged candidate; no phase or B-task advancement. Conductor proposal/confirmation not present in committed backend; ongoing main edits excluded. No push.

## 2026-12-30 — Frontend acceptance recheck and upcoming phase contract

- Preserved and revalidated BUG-042 root-lock repair using structural comparison and fresh offline script-disabled frozen install; reproduced identical desktop build, all 44 desktop tests, scale, root tests and strict checks. Retained 117 native assertions and nine PNG hashes rechecked; fresh native launch SIGABRT means no manual/independent phase acceptance. Existing generated desktop lock format failure remains recorded.
- Added tests/UI-012-ACCEPTANCE-2026-12-30.md and Docs/engineering/FRONTEND-IMPLEMENTATION-CONTRACT.md: detailed UI-3 workbench/proof/repair/release flow and UI-4–7 component/state/backend/QA requirements. Written dependency handoff prepared for backend owner. No application/backend/test/dependency changes, merge, live dispatch or phase advance.

## 2026-12-30 — Local backend test workspace and UI-3/4 controls

- User authorized self-reviewed implementation before previous frontend start gates, with no backend acceptance implied; mirrored instruction/ADR/roadmap records.
- Added persistent local test-project registration, per-commit backend export/hash pin, explicit local-host setup, exact-revision Workbench tabs/split, historical evidence and scoped native execution consent/status/events/permission/stop/reconcile/restore/diff. No dependencies, backend merge or provider calls; native backend candidate is still uncommitted and excluded.
- 58 desktop tests plus scale pass; root tests/typecheck/lint and desktop build pass, generated desktop lock format warning persists. Native SIGABRT means current GUI/manual QA remains unverified. Preserved all 117 original native assertion identities, without treating their prior build reports as current. Full phase completion and backend API gaps in tests/UI-3-4.md.

## 2026-12-30 — Unified local integration candidate and full-plan comparison

- Combined committed backend e4f7029 and desktop a1c3dc5 in an independent local clone; six shared-document conflicts retain both histories. Original repository Git metadata denied branch creation; originals untouched.
- Unified desktop startup now defaults to the same checkout's committed native backend export. Additive regression failed before and passes after; explicit pins and disposable modes remain.
- Added current backend/frontend gap comparison and S0–S7 crosswalk in Docs/engineering/INTEGRATION-STATUS.md. Combined root 495 integration +1 unit pass/2 optional skips; desktop 61 and scale pass, strict typechecks/build/lint pass. Generated desktop lock format warning persists. No provider run or gate promotion.

## 2026-12-30 — Scoped core agent workspace milestone

Added CORE-AGENT-WORKSPACE-SCOPE.md: projects, named Claude/Codex agents, Conductor orchestration, actual collaboration, protected code checks and full shared memory/Memory V2, with three incremental acceptance slices. Browser/visual QA client, broad configuration/analytics and adaptive work deferred. Planning only; no implementation or live run implied.

## 2026-12-30 — Core desktop frontend implementation

- Consumed the published core-desktop/1 revision 6 contract against a committed backend export; no backend implementation change or new dependency.
- Added health-aware startup, consented shutdown before window destruction, bounded native errors and conservative permission expiry/truncation handling. Current plan/acceptance reads replace revision guessing for the core journey.
- Added project-agent configuration/membership/assignment, explicitly consented Conductor advice with recovery pointer, sequential team scheduling, native supervision, paged messages/handoffs, produced-candidate diff/capture, protected check freezing via a host-owned folder picker, check/gate/repair review.
- Added layered knowledge lifecycle and the Memory V2 source map, equivalent graph/list, routes/findings/journeys, freshness/correction and separate delivery/acknowledgement/evidence inspection. Unknown and unsupported behavior remains explicit.
- Added start:core with the pinned backend and a disposable bug/protected-check fixture; additive native smoke preserves existing assertion identities. Deterministic/frontend tests pass; native GUI and live provider acceptance remain unverified after an application-registration SIGABRT. Independent review is deferred; no push.

## 2026-12-31 — Reference-led correction started

Added a 78-screen design inventory and prioritized fidelity/flow audit. Added mandatory F-screen/IX mapping and before/after native visual checks to mirrored engineering instructions. Fixed blank optional atlas query serialization with a failing-then-passing regression. Conversation, navigation, team-map and memory-layout restoration remain in progress; no visual completion claimed.

## 2026-12-31 — UI repair tasks

Added the canonical UIR-01..18 repair queue with screenshot and backend mappings, dependency order and explicit per-task visual/functional/live evidence requirements. Browser/advanced-library work remains deferred; previous implemented-unverified states are not promoted.
