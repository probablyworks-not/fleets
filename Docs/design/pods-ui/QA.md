# Pods UI — QA test cases v0.2
Run against the **running Mac app**, never only the build. Record for each: result (Pass, Fail, Blocked, Not run), app commit, date, evidence (screenshot or recording). Log failures in BUGS.md with the test ID.
Default preconditions: clean macOS user data, seeded fixture project "Captions", window 1440×900. Requirement = the interaction or rule ID in DESIGN.md.

## A. Tests for every phase
| Test | Requirement | Preconditions | Actions | Expected |
| --- | --- | --- | --- | --- |
| QA-ICON-01 | Section 4 | Built app | Search source, lock file and bundle for lucide | No match |
| QA-ICON-02 | Section 4 | Any screen | Compare control icons with assets/pods-icons.svg | All from the set |
| QA-THEME-01 | Section 3 | macOS in Light mode | Open every page | App stays dark; no light surface |
| QA-KEY-01 | GS-08 | Each page of the phase | Use keyboard only | Every action reachable; focus visible; returns after dialogs |
| QA-VO-01 | GS-08 | VoiceOver on | Walk the main path | Controls and states are announced |
| QA-MOTION-01 | Section 3 | Reduce Motion on | Open Team, live run, menus | No movement or shimmer |
| QA-LOAD-01 | GS-01 | Backend delayed 2 s | Open each page | Skeletons; no empty state first |
| QA-ERR-01 | GS-03 | Force a command error | Do each write action | Cause, code, Retry; input kept |
| QA-OFF-01 | GS-04 | Stop the backend | Read and try to write | Banner; writes disabled; recovers without restart |
| QA-LONG-01 | GS-07 | 80-character names, 500 rows | Open lists and thread | No overlap; smooth scroll |
| QA-RESTART-01 | GS-10 | Panel open, draft typed | Quit and reopen | Page, width, documents and draft restored |
| QA-WIN-01 | MAC-02 | — | Resize to 1280×800, full screen, Split View | Nothing clipped |
| QA-MAC-01 | MAC-01 | Running app | Evaluate require and process in the window console | Both unavailable |
| QA-MAC-04 | MAC-04 | — | Pick and drop folders, including a refused one | Native picker; typed message |
| QA-MAC-05 | MAC-05 | — | Use every menu item and shortcut | Each does what it says |
| QA-MAC-07 | MAC-07 | Agents running | Close window, then Quit | Runs continue; Quit asks |
| QA-SHOT-01 | Screenshots | Fixture data | Compare each screen of the phase with screens/ | Layout, order, text and states match; differences logged |

## Phase UI-1
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F1.1-01 | IX-F1.1-01 | On F1.1 Home, no projects. Enter: First launch, or no project registered. | Click or Enter: Choose a folder button | Opens the New project dialog (SC F1-2) | Not run |
| QA-F1.1-02 | IX-F1.1-02 | On F1.1 Home, no projects. Enter: First launch, or no project registered. | Click: Agents, Inbox, Memory cards | Opens that workspace screen | Not run |
| QA-F1.2-01 | IX-F1.2-01 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Type: Project name | Enables Create project when not blank | Not run |
| QA-F1.2-02 | IX-F1.2-02 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Type: Purpose | Saved as the line agents read first; optional | Not run |
| QA-F1.2-03 | IX-F1.2-03 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Click: Choose a folder | Opens the native macOS folder picker; the chosen folder is listed with what was detected | Not run |
| QA-F1.2-04 | IX-F1.2-04 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Drop a folder from Finder: Choose a folder | Same as picking; dropping a file shows "Drop a folder" | Not run |
| QA-F1.2-05 | IX-F1.2-05 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Click or ⌘Return: Create project | Registers the folder, closes the dialog, shows Home with the new project | Not run |
| QA-F1.2-06 | IX-F1.2-06 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Click: Create project (blank name) | Nothing; button is disabled | Not run |
| QA-F1.2-07 | IX-F1.2-07 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Click: Cancel, close | Closes; nothing is created | Not run |
| QA-F1.2-08 | IX-F1.2-08 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Esc: Dialog | Same as Cancel; focus returns to the button that opened it | Not run |
| QA-F1.2-09 | IX-F1.2-09 | On F1.2 New project dialog. Enter: Choose a folder, or New → Project. | Tab / Shift+Tab: Dialog | Focus stays inside the dialog | Not run |
| QA-F1.3-01 | IX-F1.3-01 | On F1.3 New project, folder attached. Enter: A folder was chosen. | Click: Add another folder | Opens the picker again and appends the folder | Not run |
| QA-F1.3-02 | IX-F1.3-02 | On F1.3 New project, folder attached. Enter: A folder was chosen. | Click × on the row: Remove folder | Removes it; with none left the drop area returns | Not run |
| QA-F1.3-03 | IX-F1.3-03 | On F1.3 New project, folder attached. Enter: A folder was chosen. | Pick: Add the same folder twice | Refused with "Already added" | Not run |
| QA-F1.4-01 | IX-F1.4-01 | On F1.4 Home: New menu. Enter: New button on Home. | Click: New | Opens or closes the menu | Not run |
| QA-F1.4-02 | IX-F1.4-02 | On F1.4 Home: New menu. Enter: New button on Home. | Click: Feature, Bug, Enhancement, Project | Opens the matching dialog | Not run |
| QA-F1.4-03 | IX-F1.4-03 | On F1.4 Home: New menu. Enter: New button on Home. | Click: Agent | Opens New agent (SC F5-6) | Not run |
| QA-F1.4-04 | IX-F1.4-04 | On F1.4 Home: New menu. Enter: New button on Home. | Click: Rule | Opens workspace instructions | Not run |
| QA-F1.4-05 | IX-F1.4-05 | On F1.4 Home: New menu. Enter: New button on Home. | Esc: Menu | Closes | Not run |
| QA-F1.5-01 | IX-F1.5-01 | On F1.5 Home: search results. Enter: Typing in search (⌘K). | Type: Search field | Replaces Updates and Projects with results and a count | Not run |
| QA-F1.5-02 | IX-F1.5-02 | On F1.5 Home: search results. Enter: Typing in search (⌘K). | ⌘K from anywhere: Search field | Goes to Home and focuses the field | Not run |
| QA-F1.5-03 | IX-F1.5-03 | On F1.5 Home: search results. Enter: Typing in search (⌘K). | Click or Return: Result row | Opens that project, Session or task | Not run |
| QA-F1.5-04 | IX-F1.5-04 | On F1.5 Home: search results. Enter: Typing in search (⌘K). | Clear it or Esc: Search field | Returns to Home | Not run |
| QA-F2.1-01 | IX-F2.1-01 | On F2.1 Home: updates and projects. Enter: Launch with projects, or Home breadcrumb. | Click: Update row | Opens the Session or item that needs you | Not run |
| QA-F2.1-02 | IX-F2.1-02 | On F2.1 Home: updates and projects. Enter: Launch with projects, or Home breadcrumb. | Click: Open inbox | Opens Inbox (SC F6-2) | Not run |
| QA-F2.1-03 | IX-F2.1-03 | On F2.1 Home: updates and projects. Enter: Launch with projects, or Home breadcrumb. | Click: Project card | Opens the project on its Session board | Not run |
| QA-ST-F1.1 | F1.1 states | On F1.1 Home, no projects | Produce each listed state and edge case | Loading: three skeleton blocks; no empty state flashes before the list answers. / Error: "Pods could not read its database" with Retry and Open logs. | Not run |
| QA-ST-F1.2 | F1.2 states | On F1.2 New project dialog | Produce each listed state and edge case | Default: name field focused; Create project disabled until the name is not blank. / Submitting: button shows a spinner and reads "Creating…"; fields read-only; Esc ignored until it answers. / Error: message under the folder block with the typed cause (not a git checkout, already registered, not found, no permission); input is kept. / Permission denied: if macOS refuses the folder, explain and offer "Open System Settings". / Unsaved: closing with typed text discards without a prompt (nothing durable exists yet). | Not run |
| QA-ST-F1.3 | F1.3 states | On F1.3 New project, folder attached | Produce each listed state and edge case | Detected line: git, default branch, package manager, CLAUDE.md found or not. / Long path: truncated in the middle; full path in a tooltip. / Several folders: each has its own remove button. | Not run |
| QA-ST-F1.4 | F1.4 states | On F1.4 Home: New menu | Produce each listed state and edge case | Open: first item focused; arrows move; Return chooses; Esc closes and returns focus to New. | Not run |
| QA-ST-F1.5 | F1.5 states | On F1.5 Home: search results | Produce each listed state and edge case | Searches projects, Sessions and tasks by title, as you type. / More than 20 results: the list scrolls; the count stays visible. | Not run |
| QA-ST-F1.6 | F1.6 states | On F1.6 Home: no search results | Produce each listed state and edge case | Message: Nothing matches “query”. Count shows 0. | Not run |
| QA-ST-F2.1 | F2.1 states | On F2.1 Home: updates and projects | Produce each listed state and edge case | No updates: "Nothing needs you" card. / Long names: one line, truncated, tooltip. / Many projects: page scrolls; updates stay first. / Colour scheme swatches are drawn here; do not build them (decision D-9). | Not run |
| QA-ST-F2.4 | F2.4 states | On F2.4 Project: Overview | Produce each listed state and edge case | Read-only facts: purpose, folders, default branch, write scope, gates. / Unknown values read "Not reported". | Not run |
| QA-ST-F6.5 | F6.5 states | On F6.5 Home after creating a project | Produce each listed state and edge case | New card reads "No sessions yet" (or the purpose). | Not run |

## Phase UI-2
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F1.9-01 | IX-F1.9-01 | On F1.9 New Session dialog. Enter: New Session from a project (no visible entry point in the current prototype: see gap G-03). | Toggle: Member checkbox | Adds or removes that agent from the Session | Not run |
| QA-F1.9-02 | IX-F1.9-02 | On F1.9 New Session dialog. Enter: New Session from a project (no visible entry point in the current prototype: see gap G-03). | Choose: Workflow | Preselects the members for that template | Not run |
| QA-F1.9-03 | IX-F1.9-03 | On F1.9 New Session dialog. Enter: New Session from a project (no visible entry point in the current prototype: see gap G-03). | Click: Create Session | Creates the Session and opens it (prototype only closes) | Not run |
| QA-F2.3-01 | IX-F2.3-01 | On F2.3 Project: Conductor conversation. Enter: Conductor view before a goal is sent. | Return in the dock: Send a goal | Adds your message; the Conductor answers with a routing proposal (SC F2-8) | Not run |
| QA-F2.8-01 | IX-F2.8-01 | On F2.8 Routing proposal. Enter: The Conductor matched your goal. | Edit: Goal field | Changes the text that will be recorded | Not run |
| QA-F2.8-02 | IX-F2.8-02 | On F2.8 Routing proposal. Enter: The Conductor matched your goal. | Click: Add to Session | Records the goal on that Session; shows confirmation (SC F2-9) | Not run |
| QA-F2.8-03 | IX-F2.8-03 | On F2.8 Routing proposal. Enter: The Conductor matched your goal. | Click: Create a new Session instead | Creates one, queued if it writes the same files (SC F2-10) | Not run |
| QA-F2.9-01 | IX-F2.9-01 | On F2.9 Goal added to a Session. Enter: Add to Session. | Click: Open Session | Opens the Session conversation | Not run |
| QA-F3.2-01 | IX-F3.2-01 | On F3.2 Session: Plan. Enter: Plan tab. | Click or Space: Step | Expands: comes after, checks, can edit. One open at a time | Not run |
| QA-F3.2-02 | IX-F3.2-02 | On F3.2 Session: Plan. Enter: Plan tab. | Click: File chip | Opens it in the workbench | Not run |
| QA-F3.2-03 | IX-F3.2-03 | On F3.2 Session: Plan. Enter: Plan tab. | Click: Message owner | Conversation with @Owner in the composer | Not run |
| QA-F4.9-01 | IX-F4.9-01 | On F4.9 Workbench: contract. Enter: Open the exact revision. | Click: Approve v2 | Records approval of this revision and digest | Not run |
| QA-F4.9-02 | IX-F4.9-02 | On F4.9 Workbench: contract. Enter: Open the exact revision. | Click: Request changes | Opens Plan with a note to the owner | Not run |
| QA-ST-F1.9 | F1.9 states | On F1.9 New Session dialog | Produce each listed state and edge case | Fields: name, outcome, project, base branch, workflow, who is on it. / Creating: button spinner. Error: typed message above the buttons; values kept. / No agent selected: Create disabled. | Not run |
| QA-ST-F2.3 | F2.3 states | On F2.3 Project: Conductor conversation | Produce each listed state and edge case | Thinking: the three-dot line with elapsed time; dock send becomes Stop. / Error: the message stays with "Not sent. Retry". | Not run |
| QA-ST-F2.8 | F2.8 states | On F2.8 Routing proposal | Produce each listed state and edge case | Shows: existing Session or new, why, matched files, effect on the approved contract. / Goal text is editable before it is recorded. / Nothing is created until you press a button. / No match: the card offers only Create a new Session. / Stale: if the Session changed since the proposal, buttons disable with "Check again". | Not run |
| QA-ST-F2.9 | F2.9 states | On F2.9 Goal added to a Session | Produce each listed state and edge case | Confirms goal ID, scope change and contract version. | Not run |
| QA-ST-F2.10 | F2.10 states | On F2.10 New Session created from a goal | Produce each listed state and edge case | Says why it waits, when it waits. | Not run |
| QA-ST-F3.2 | F3.2 states | On F3.2 Session: Plan | Produce each listed state and edge case | Progress bar and Done / In progress / Waiting counts. Steps: Done, In progress, Waiting, Failed, Blocked. / No plan yet: "The plan appears when the contract is drafted". / Your open canvas comment asks for this inside the conversation (decision D-2). | Not run |
| QA-ST-F3.18 | F3.18 states | On F3.18 Plan: step expanded | Produce each listed state and edge case | Write scope in monospace. | Not run |
| QA-ST-F4.9 | F4.9 states | On F4.9 Workbench: contract | Produce each listed state and edge case | Shows revision, write scope per writer, required checks. Approval binds to this revision only. / Superseded revision: Approve disabled with a link to the latest. | Not run |

## Phase UI-3
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F3.4-01 | IX-F3.4-01 | On F3.4 Session: Checks. Enter: Checks tab. | Click: Check ID | Opens its evidence | Not run |
| QA-F3.4-02 | IX-F3.4-02 | On F3.4 Session: Checks. Enter: Checks tab. | Click: Approve release / Release blocked | As the banner | Not run |
| QA-F3.4-03 | IX-F3.4-03 | On F3.4 Session: Checks. Enter: Checks tab. | Click: Open CHK-04 receipt | Opens the receipt | Not run |
| QA-F3.8-01 | IX-F3.8-01 | On F3.8 Ready for release approval. Enter: All required checks pass. | Click: Approve | Releases that commit (SC F6-1); spinner until recorded; cannot be pressed twice | Not run |
| QA-F3.12-01 | IX-F3.12-01 | On F3.12 Failed check, repair under way. Enter: A required check failed. | Click: Suggestion chip | Sends that question | Not run |
| QA-F4.1-01 | IX-F4.1-01 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Work tab | Activity list | Not run |
| QA-F4.1-02 | IX-F4.1-02 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Agents tab | Agent runs | Not run |
| QA-F4.1-03 | IX-F4.1-03 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click / ×: Document tab | Shows / closes it; closing the last returns to Work | Not run |
| QA-F4.1-04 | IX-F4.1-04 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Show / hide files | Toggles the file column | Not run |
| QA-F4.1-05 | IX-F4.1-05 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Maximise | Panel fills the window; again restores | Not run |
| QA-F4.1-06 | IX-F4.1-06 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click or Esc: Close | Closes the panel (Esc ignored while typing or with a menu open) | Not run |
| QA-F4.1-07 | IX-F4.1-07 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Drag: Divider | Resizes between 340 and 760 px | Not run |
| QA-F4.1-08 | IX-F4.1-08 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Focus, ← →: Divider | Resizes by 16 px | Not run |
| QA-F4.1-09 | IX-F4.1-09 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Change page or tab: Panel | Panel closes | Not run |
| QA-F4.1-10 | IX-F4.1-10 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click draft: Approved v1.2 / Draft v1.3 | Shows the draft with changes marked | Not run |
| QA-F4.1-11 | IX-F4.1-11 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Comment button on a section | Opens the comment box (SC F4-16) | Not run |
| QA-F4.1-12 | IX-F4.1-12 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Worktree chip | Shows that checkout's files | Not run |
| QA-F4.1-13 | IX-F4.1-13 | On F4.1 Workbench: specification. Enter: Workbench, or any document link. | Click: Folder / file | Expands / opens | Not run |
| QA-F4.6-01 | IX-F4.6-01 | On F4.6 Workbench: what happened. Enter: Work tab. | Click: Activity row | Opens its document | Not run |
| QA-F4.6-02 | IX-F4.6-02 | On F4.6 Workbench: what happened. Enter: Work tab. | Click: Files row | Opens changes | Not run |
| QA-F4.8-01 | IX-F4.8-01 | On F4.8 Workbench: evidence receipt. Enter: Receipt link or check ID. | Click: Open trace | Opens the terminal log | Not run |
| QA-F4.17-01 | IX-F4.17-01 | On F4.17 Workbench: files hidden. Enter: Hide files. | Click: Hide files × in the column | Same as the header toggle | Not run |
| QA-F6.1-01 | IX-F6.1-01 | On F6.1 Released. Enter: Approve. | Click: Review the lesson | Learnings | Not run |
| QA-F6.1-02 | IX-F6.1-02 | On F6.1 Released. Enter: Approve. | Click: Run history | Runs | Not run |
| QA-ST-F3.4 | F3.4 states | On F3.4 Session: Checks | Produce each listed state and edge case | Results: Passed, Failed, Not run, Preexisting, Setup error, Unknown. Each has an icon and a word. / Required-but-missing blocks release, whatever any score says. / Edited file: its receipts read Stale. / Narrow window: table scrolls sideways; ID column stays. | Not run |
| QA-ST-F3.8 | F3.8 states | On F3.8 Ready for release approval | Produce each listed state and edge case | Names the exact commit. A newer commit disables Approve with "Checks are out of date". | Not run |
| QA-ST-F3.12 | F3.12 states | On F3.12 Failed check, repair under way | Produce each listed state and edge case | Shows owner, attempt count and what escalates. Release disabled with the reason. | Not run |
| QA-ST-F4.1 | F4.1 states | On F4.1 Workbench: specification | Produce each listed state and edge case | One panel: tabs (Work, Agents, open documents), document, file column. / Width 340–760 px; maximise available. Below 420 px of document the file column collapses (spec, D-5). / Loading: skeleton lines. Error: "Could not open" with Retry. Deleted file: says so, keeps the tab. | Not run |
| QA-ST-F4.2 | F4.2 states | On F4.2 Workbench: diff | Produce each listed state and edge case | Header: path, +/- counts, commit. Added and removed lines have +/- marks as well as colour. / Binary or over 5,000 lines: summary with "Open in editor". | Not run |
| QA-ST-F4.6 | F4.6 states | On F4.6 Workbench: what happened | Produce each listed state and edge case | Newest first. Empty: "Nothing has happened yet". | Not run |
| QA-ST-F4.8 | F4.8 states | On F4.8 Workbench: evidence receipt | Produce each listed state and edge case | Shows result, expected, actual, command, commit, contract revision, verifier, attempt, capture. Missing capture: says why. | Not run |
| QA-ST-F4.10 | F4.10 states | On F4.10 Workbench: terminal log | Produce each listed state and edge case | Read-only. Monospace, selectable, ⌘F searches within. Secrets redacted before storage. | Not run |
| QA-ST-F4.12 | F4.12 states | On F4.12 Workbench: nothing open | Produce each listed state and edge case | Explains how documents get here. | Not run |
| QA-ST-F4.17 | F4.17 states | On F4.17 Workbench: files hidden | Produce each listed state and edge case | Document takes the width. | Not run |
| QA-ST-F4.18 | F4.18 states | On F4.18 Workbench: maximised | Produce each listed state and edge case | Restore returns the earlier width. | Not run |
| QA-ST-F6.1 | F6.1 states | On F6.1 Released | Produce each listed state and edge case | Records commit and approver. No further release actions. | Not run |

## Phase UI-4
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F3.1-01 | IX-F3.1-01 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Project breadcrumb | Back to the board | Not run |
| QA-F3.1-02 | IX-F3.1-02 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Session tab | Conversation, Plan, Team, Checks or Memory; closes the workbench | Not run |
| QA-F3.1-03 | IX-F3.1-03 | On F3.1 Session: conversation. Enter: Open a Session. | Click: "n of 7 verified" | Opens Plan | Not run |
| QA-F3.1-04 | IX-F3.1-04 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Workbench | Opens or closes the right panel | Not run |
| QA-F3.1-05 | IX-F3.1-05 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Banner: Approve release / Release blocked | Approves when all required checks pass; otherwise disabled with the reason | Not run |
| QA-F3.1-06 | IX-F3.1-06 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Banner: Open the exact revision | Opens the contract in the workbench | Not run |
| QA-F3.1-07 | IX-F3.1-07 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Banner: Request changes | Opens Plan (spec: with a note field to the owner) | Not run |
| QA-F3.1-08 | IX-F3.1-08 | On F3.1 Session: conversation. Enter: Open a Session. | Scroll: Thread | Shows Jump to latest when away from the end | Not run |
| QA-F3.1-09 | IX-F3.1-09 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Jump to latest | Scrolls to the end | Not run |
| QA-F3.1-10 | IX-F3.1-10 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Copy message | Copies the text; icon turns to the pass colour, "Copied" for 1.4 s | Not run |
| QA-F3.1-11 | IX-F3.1-11 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Reply | Puts @Name in the composer and focuses it | Not run |
| QA-F3.1-12 | IX-F3.1-12 | On F3.1 Session: conversation. Enter: Open a Session. | Click or Space: Disclosure (Thought, Plan, Sources, Changed files, Checks) | Expands or collapses in place | Not run |
| QA-F3.1-13 | IX-F3.1-13 | On F3.1 Session: conversation. Enter: Open a Session. | Hover or focus: Inline reference (PRD, G-07) | Tooltip with title, version, one line | Not run |
| QA-F3.1-14 | IX-F3.1-14 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Artifact chip | Opens the document in the workbench | Not run |
| QA-F3.1-15 | IX-F3.1-15 | On F3.1 Session: conversation. Enter: Open a Session. | Click: File name in text or tree | Opens the diff | Not run |
| QA-F3.1-16 | IX-F3.1-16 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Receipt chip | Opens the receipt | Not run |
| QA-F3.1-17 | IX-F3.1-17 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Contract frozen: Restore | Hides later turns; "Undo restore" brings them back. Spec: asks first and changes no files | Not run |
| QA-F3.1-18 | IX-F3.1-18 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Team line | Expands the agents working | Not run |
| QA-F3.1-19 | IX-F3.1-19 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Agent line in team or run block | Opens that agent's run (SC F4-14) | Not run |
| QA-F3.1-20 | IX-F3.1-20 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Run block | Expands latest steps and to-do list | Not run |
| QA-F3.1-21 | IX-F3.1-21 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Source link: Project memory | Opens Memory | Not run |
| QA-F3.1-22 | IX-F3.1-22 | On F3.1 Session: conversation. Enter: Open a Session. | Move pointer to left edge: Sidebar (hidden by default) | Sidebar slides over; leaves when the pointer leaves | Not run |
| QA-F3.1-23 | IX-F3.1-23 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Sidebar hide | Closes it | Not run |
| QA-F3.1-24 | IX-F3.1-24 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Sidebar: Session or Completed row | Opens it | Not run |
| QA-F3.1-25 | IX-F3.1-25 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Sidebar: Completed | Expands | Not run |
| QA-F3.1-26 | IX-F3.1-26 | On F3.1 Session: conversation. Enter: Open a Session. | Click: Sidebar: queued row, completed row | Opens that Session | Not run |
| QA-F3.6-01 | IX-F3.6-01 | On F3.6 Session: tool calls shown. Enter: Expand an agent turn. | Click or Space: Tool card | Expands or collapses | Not run |
| QA-F3.6-02 | IX-F3.6-02 | On F3.6 Session: tool calls shown. Enter: Expand an agent turn. | Click: Folded lines | Shows the hidden lines | Not run |
| QA-F3.6-03 | IX-F3.6-03 | On F3.6 Session: tool calls shown. Enter: Expand an agent turn. | Click: Open in workbench | Opens the matching document | Not run |
| QA-F3.7-01 | IX-F3.7-01 | On F3.7 Session: agents working. Enter: Agents are running. | Click: Stop everything / composer Stop | Requests stop; shows "Stopping" until each agent confirms (SC F3-13) | Not run |
| QA-F3.7-02 | IX-F3.7-02 | On F3.7 Session: agents working. Enter: Agents are running. | Click: Code card: open, copy | Opens the diff / copies the code | Not run |
| QA-F3.9-01 | IX-F3.9-01 | On F3.9 Permission request in the thread. Enter: An agent needs a permission. | Click: Approve | Allows it for the stated run only | Not run |
| QA-F3.9-02 | IX-F3.9-02 | On F3.9 Permission request in the thread. Enter: An agent needs a permission. | Click: Deny | Refuses; the check is recorded as a setup error | Not run |
| QA-F3.13-01 | IX-F3.13-01 | On F3.13 Stopped. Enter: Stop. | Click: Resume | Continues from the last checkpoint | Not run |
| QA-F3.15-01 | IX-F3.15-01 | On F3.15 Composer: model. Enter: Model button. | Click: Model button | Opens the menu | Not run |
| QA-F3.16-01 | IX-F3.16-01 | On F3.16 Composer: effort. Enter: Effort button. | Click: Effort button | Opens the menu | Not run |
| QA-F4.13-01 | IX-F4.13-01 | On F4.13 Workbench: agent runs. Enter: Agents tab. | Click: Agent row | Opens its run | Not run |
| QA-F4.14-01 | IX-F4.14-01 | On F4.14 Workbench: one agent's run. Enter: Click an agent. | Click: All agents | Back to the list | Not run |
| QA-F4.14-02 | IX-F4.14-02 | On F4.14 Workbench: one agent's run. Enter: Click an agent. | Click: Step group | Expands thought and calls | Not run |
| QA-F4.14-03 | IX-F4.14-03 | On F4.14 Workbench: one agent's run. Enter: Click an agent. | Click: Footer action | As labelled | Not run |
| QA-ST-F3.1 | F3.1 states | On F3.1 Session: conversation | Produce each listed state and edge case | Loading: skeleton messages; composer disabled until the Session loads. / Empty: goal line and composer only. / Scrolled up: new content does not move you; Jump to latest appears. / Only your messages have a bubble; agent text sits on the page. / Over 500 messages: virtualised. | Not run |
| QA-ST-F3.6 | F3.6 states | On F3.6 Session: tool calls shown | Produce each listed state and edge case | Card: status dot, kind, title, verdict. Expanded: terminal block with $ command, folded middle, green and red lines. / Running: moving shimmer on the title, no verdict. Failed: fail colour and verdict text, never colour alone. / Output over 200 lines: folded; "Show n more lines". | Not run |
| QA-ST-F3.7 | F3.7 states | On F3.7 Session: agents working | Produce each listed state and edge case | Each agent shows step, elapsed time and write scope. Elapsed counts each second; stops when the window is hidden. / Reduced motion: no shimmer or typing effect; text updates only. / Connection lost: "Reconnecting…" banner; nothing is shown as done. | Not run |
| QA-ST-F3.9 | F3.9 states | On F3.9 Permission request in the thread | Produce each listed state and edge case | The agent waits; its status reads Needs you. The request also appears in Inbox. / No answer: stays pending; never defaults to allow. | Not run |
| QA-ST-F3.10 | F3.10 states | On F3.10 Permission allowed | Produce each listed state and edge case | One-line record of what was allowed. | Not run |
| QA-ST-F3.11 | F3.11 states | On F3.11 Permission denied | Produce each listed state and edge case | One-line record; the check stays a setup error, not a failure. | Not run |
| QA-ST-F3.13 | F3.13 states | On F3.13 Stopped | Produce each listed state and edge case | Stopped work is not failed and not done. Uncommitted changes stay in each worktree. | Not run |
| QA-ST-F3.15 | F3.15 states | On F3.15 Composer: model | Produce each listed state and edge case | Unavailable model: listed, disabled, with why. Applies to the next message. | Not run |
| QA-ST-F3.16 | F3.16 states | On F3.16 Composer: effort | Produce each listed state and edge case | If the provider cannot report it, show what was requested. | Not run |
| QA-ST-F4.13 | F4.13 states | On F4.13 Workbench: agent runs | Produce each listed state and edge case | Grouped: Needs you, Working, Waiting, Done. | Not run |
| QA-ST-F4.14 | F4.14 states | On F4.14 Workbench: one agent's run | Produce each listed state and edge case | States: Starting, Working, Waiting, Needs you, Failed, Stopped, Done. Footer actions match the state: Allow / Don’t allow, Review and approve, Try again, Resume, Message. | Not run |
| QA-ST-F4.15 | F4.15 states | On F4.15 Workbench: run needs you | Produce each listed state and edge case | The question and both answers stay pinned at the bottom. | Not run |

## Phase UI-5
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F1.7-01 | IX-F1.7-01 | On F1.7 New feature dialog. Enter: New → Feature. | Click Bug / New feature / Enhancement: Type | Switches wording and fields; typed text is kept | Not run |
| QA-F1.7-02 | IX-F1.7-02 | On F1.7 New feature dialog. Enter: New → Feature. | Click a project: Project | Selects it | Not run |
| QA-F1.7-03 | IX-F1.7-03 | On F1.7 New feature dialog. Enter: New → Feature. | Click High / Medium / Low: Priority | Selects it | Not run |
| QA-F1.7-04 | IX-F1.7-04 | On F1.7 New feature dialog. Enter: New → Feature. | Click: Add feature | Adds a task to the To do lane and closes | Not run |
| QA-F1.8-01 | IX-F1.8-01 | On F1.8 New bug dialog. Enter: New → Bug, or Add a task. | Click: Severity | Selects it | Not run |
| QA-F1.8-02 | IX-F1.8-02 | On F1.8 New bug dialog. Enter: New → Bug, or Add a task. | Click: Add bug | Adds BUG-n to the board (project Captions) or Home | Not run |
| QA-F2.2-01 | IX-F2.2-01 | On F2.2 Project: Session board. Enter: Open a project. | Click: Home breadcrumb | Home | Not run |
| QA-F2.2-02 | IX-F2.2-02 | On F2.2 Project: Session board. Enter: Open a project. | Click: Project tab | Session, Overview, Runs, Memory, Branches or Changelog | Not run |
| QA-F2.2-03 | IX-F2.2-03 | On F2.2 Project: Session board. Enter: Open a project. | Click or Return: Card | Session cards open the Session; task cards open the task in the workbench | Not run |
| QA-F2.2-04 | IX-F2.2-04 | On F2.2 Project: Session board. Enter: Open a project. | Drag to another lane: Task card | Moves it; moving to In progress assigns an agent and shows its progress steps | Not run |
| QA-F2.2-05 | IX-F2.2-05 | On F2.2 Project: Session board. Enter: Open a project. | Click: Move to In progress | Same as the drag, for keyboard and mouse users | Not run |
| QA-F2.2-06 | IX-F2.2-06 | On F2.2 Project: Session board. Enter: Open a project. | Esc or drop outside a lane: Card drag | Card returns; nothing changes | Not run |
| QA-F2.2-07 | IX-F2.2-07 | On F2.2 Project: Session board. Enter: Open a project. | Click: Add a task | New bug dialog | Not run |
| QA-F2.2-08 | IX-F2.2-08 | On F2.2 Project: Session board. Enter: Open a project. | Click: Conductor button | Shows or hides the chat dock | Not run |
| QA-F2.2-09 | IX-F2.2-09 | On F2.2 Project: Session board. Enter: Open a project. | Click: Chat dock close | Hides the dock; lanes take the width | Not run |
| QA-F2.2-10 | IX-F2.2-10 | On F2.2 Project: Session board. Enter: Open a project. | Type, Return: Dock message field | Sends to the Conductor; reply appears below. Shift+Return adds a line | Not run |
| QA-F2.2-11 | IX-F2.2-11 | On F2.2 Project: Session board. Enter: Open a project. | Click: Dock send | Sends; empty text does nothing | Not run |
| QA-F2.2-12 | IX-F2.2-12 | On F2.2 Project: Session board. Enter: Open a project. | Click: Dock attach | Opens the native file picker | Not run |
| QA-F2.5-01 | IX-F2.5-01 | On F2.5 Project: Branches. Enter: Branches tab. | Click: Branch row | Shows that checkout's tree | Not run |
| QA-F2.5-02 | IX-F2.5-02 | On F2.5 Project: Branches. Enter: Branches tab. | Click: Folder | Expands or collapses | Not run |
| QA-F2.5-03 | IX-F2.5-03 | On F2.5 Project: Branches. Enter: Branches tab. | Click: File | Opens its diff or content in the workbench | Not run |
| QA-F2.11-01 | IX-F2.11-01 | On F2.11 Project: Changelog. Enter: Changelog tab. | Click: Filter All / Features / Fixes / Enhancements | Filters the list | Not run |
| QA-F2.11-02 | IX-F2.11-02 | On F2.11 Project: Changelog. Enter: Changelog tab. | Click: Session name | Opens that Session | Not run |
| QA-F2.12-01 | IX-F2.12-01 | On F2.12 Project: Runs. Enter: Runs tab. | Click: Pause | Pauses after the current step; shows "Pausing" until confirmed | Not run |
| QA-F2.12-02 | IX-F2.12-02 | On F2.12 Project: Runs. Enter: Runs tab. | Click: Cancel | Confirm dialog; uncommitted work in worktrees is kept | Not run |
| QA-F3.3-01 | IX-F3.3-01 | On F3.3 Session: Team. Enter: Team tab. | Click or Return: Agent node | Shows its current task and scope | Not run |
| QA-F3.3-02 | IX-F3.3-02 | On F3.3 Session: Team. Enter: Team tab. | Click: Conductor node | Shows the Conductor | Not run |
| QA-F3.3-03 | IX-F3.3-03 | On F3.3 Session: Team. Enter: Team tab. | Click: Message | Conversation with @Name | Not run |
| QA-F3.3-04 | IX-F3.3-04 | On F3.3 Session: Team. Enter: Team tab. | Click: Details | Agent page | Not run |
| QA-F3.14-01 | IX-F3.14-01 | On F3.14 Composer: send to. Enter: @ button, or type @. | Click: @ button | Opens the menu | Not run |
| QA-F3.14-02 | IX-F3.14-02 | On F3.14 Composer: send to. Enter: @ button, or type @. | Click or Return: Agent row | Puts @Name at the start of the draft, replacing any other | Not run |
| QA-F3.14-03 | IX-F3.14-03 | On F3.14 Composer: send to. Enter: @ button, or type @. | Do it: Menu backdrop or Esc | Closes; draft kept | Not run |
| QA-F3.17-01 | IX-F3.17-01 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Type: Composer field | Draft updates | Not run |
| QA-F3.17-02 | IX-F3.17-02 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Return / Shift+Return: Composer field | Sends / new line; ignored while composing with an input method | Not run |
| QA-F3.17-03 | IX-F3.17-03 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Click: Attach | Native file picker; chips appear | Not run |
| QA-F3.17-04 | IX-F3.17-04 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Drag from Finder: Drop files on composer | Attaches them | Not run |
| QA-F3.17-05 | IX-F3.17-05 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Click: Attachment × | Removes it | Not run |
| QA-F3.17-06 | IX-F3.17-06 | On F3.17 Composer: draft and attachment. Enter: Type or attach. | Click: Send | Sends; hidden and replaced by Stop while agents run and the draft is empty | Not run |
| QA-F4.7-01 | IX-F4.7-01 | On F4.7 Workbench: feedback. Enter: Feedback document. | Click: New capture | Captures the preview to annotate | Not run |
| QA-F4.16-01 | IX-F4.16-01 | On F4.16 Comment on a section. Enter: Comment button on a block. | Click: Agent face | Addresses the comment to that agent | Not run |
| QA-F4.16-02 | IX-F4.16-02 | On F4.16 Comment on a section. Enter: Comment button on a block. | Type: Comment field | Draft | Not run |
| QA-F4.16-03 | IX-F4.16-03 | On F4.16 Comment on a section. Enter: Comment button on a block. | Click: Send to conversation | Adds the thread under the block and a quoted message in the conversation; blank does nothing | Not run |
| QA-F4.16-04 | IX-F4.16-04 | On F4.16 Comment on a section. Enter: Comment button on a block. | Click or Esc: Cancel | Closes; draft discarded | Not run |
| QA-F6.2-01 | IX-F6.2-01 | On F6.2 Inbox. Enter: Inbox. | Click: Item action | Opens the exact place to decide | Not run |
| QA-ST-F1.7 | F1.7 states | On F1.7 New feature dialog | Produce each listed state and edge case | Title is required. Type, project and priority are toggle groups; one choice each. / Enhancement uses the same dialog with its own wording. | Not run |
| QA-ST-F1.8 | F1.8 states | On F1.8 New bug dialog | Produce each listed state and edge case | Same as F1-7 with Severity instead of Priority. | Not run |
| QA-ST-F2.2 | F2.2 states | On F2.2 Project: Session board | Produce each listed state and edge case | Lanes: To do, In progress, Done, each with a count. / Empty lane: "Nothing here." / Loading: three skeleton cards per lane. / Card states: New, To do, Working, Verifying, Repairing, Waiting on you (the only attention colour), Verified, Released, Fixed. / Over 50 cards in a lane: virtualise. | Not run |
| QA-ST-F2.5 | F2.5 states | On F2.5 Project: Branches | Produce each listed state and edge case | Each row: branch, head, ahead count, one line. / No branches: "Only main so far". Git unreadable: typed error with Retry. | Not run |
| QA-ST-F2.6 | F2.6 states | On F2.6 Project: branch detail | Produce each listed state and edge case | Status letters M, A, D with +/- counts; a lock marks files outside the writer's scope. | Not run |
| QA-ST-F2.11 | F2.11 states | On F2.11 Project: Changelog | Produce each listed state and edge case | Entries come only from released Sessions. Empty: "Nothing released yet". | Not run |
| QA-ST-F2.12 | F2.12 states | On F2.12 Project: Runs | Produce each listed state and edge case | No runs: "No runs yet". Long history: virtualised, newest at the bottom. | Not run |
| QA-ST-F2.17 | F2.17 states | On F2.17 Board with chat closed | Produce each listed state and edge case | Lanes share the full width. | Not run |
| QA-ST-F3.3 | F3.3 states | On F3.3 Session: Team | Produce each listed state and edge case | Presence: Working, Idle, Needs you, Waiting. Motion shows who is passing work. / Reduced motion: static. Keyboard: agents are focusable in reading order. | Not run |
| QA-ST-F3.14 | F3.14 states | On F3.14 Composer: send to | Produce each listed state and edge case | Lists Session members with role; the chosen one is ticked. | Not run |
| QA-ST-F3.17 | F3.17 states | On F3.17 Composer: draft and attachment | Produce each listed state and edge case | Grows to 8 lines then scrolls. Draft is kept per Session. / File over 20 MB or unreadable: chip turns to error with reason. / Send failed: draft and files stay, with Retry. / Context meter: 41%, tooltip with tokens; "Not reported" when unknown. | Not run |
| QA-ST-F3.19 | F3.19 states | On F3.19 Team: Conductor selected | Produce each listed state and edge case | The Conductor has no write access, and says so. | Not run |
| QA-ST-F3.20 | F3.20 states | On F3.20 Team: agent needs you | Produce each listed state and edge case | Attention colour plus the words "Needs you". | Not run |
| QA-ST-F4.7 | F4.7 states | On F4.7 Workbench: feedback | Produce each listed state and edge case | Each: recipient, anchor, text, state. Empty: "No annotations yet". | Not run |
| QA-ST-F4.16 | F4.16 states | On F4.16 Comment on a section | Produce each listed state and edge case | Default recipient: the block's owner. Note: changing an approved criterion needs a contract revision. | Not run |
| QA-ST-F6.2 | F6.2 states | On F6.2 Inbox | Produce each listed state and edge case | Only decisions, conflicts and exceptions. Empty: "Nothing needs you". A new item raises a macOS notification and a Dock badge (spec). | Not run |
| QA-ST-F6.3 | F6.3 states | On F6.3 Workspace runs | Produce each listed state and edge case | As F2-12, across projects. | Not run |
| QA-ST-F6.4 | F6.4 states | On F6.4 Settings | Produce each listed state and edge case | Never shows a secret. Sign-in shows only what the provider tool reports. Paths open in Finder. | Not run |

## Phase UI-6
| Test | Requirement | Preconditions | Actions | Expected | Result |
| --- | --- | --- | --- | --- | --- |
| QA-F2.7-01 | IX-F2.7-01 | On F2.7 Memory: files. Enter: Memory tab, or Memory from Home. | Click: Files / Learnings / Instructions | Switches section | Not run |
| QA-F2.7-02 | IX-F2.7-02 | On F2.7 Memory: files. Enter: Memory tab, or Memory from Home. | Choose: File type | Filters files | Not run |
| QA-F2.7-03 | IX-F2.7-03 | On F2.7 Memory: files. Enter: Memory tab, or Memory from Home. | Type: Search files | Filters by name and title | Not run |
| QA-F2.7-04 | IX-F2.7-04 | On F2.7 Memory: files. Enter: Memory tab, or Memory from Home. | Click: File row | Opens the file in the workbench | Not run |
| QA-F2.13-01 | IX-F2.13-01 | On F2.13 Memory: learnings. Enter: Learnings section. | Choose: Agent filter | Shows that agent's learnings | Not run |
| QA-F2.13-02 | IX-F2.13-02 | On F2.13 Memory: learnings. Enter: Learnings section. | Click: Keep | Moves it to "Agents use these" | Not run |
| QA-F2.13-03 | IX-F2.13-03 | On F2.13 Memory: learnings. Enter: Learnings section. | Click: Dismiss / Remove | Removes it; an Undo line appears for 8 s | Not run |
| QA-F2.13-04 | IX-F2.13-04 | On F2.13 Memory: learnings. Enter: Learnings section. | Click: Make it a rule | Adds it to Rules and marks it "Added to rules" | Not run |
| QA-F2.14-01 | IX-F2.14-01 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click: Edit | Instructions become a text area (SC F2-15) | Not run |
| QA-F2.14-02 | IX-F2.14-02 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click or Space: Rule switch | Turns the rule on or off; saved immediately | Not run |
| QA-F2.14-03 | IX-F2.14-03 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click: Rule Edit | Rule becomes a field | Not run |
| QA-F2.14-04 | IX-F2.14-04 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Return / Esc: Rule field | Saves / cancels | Not run |
| QA-F2.14-05 | IX-F2.14-05 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click: Delete rule | Deletes, with "Rule deleted. Undo" | Not run |
| QA-F2.14-06 | IX-F2.14-06 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Type, Return: New rule field | Adds the rule; blank does nothing | Not run |
| QA-F2.14-07 | IX-F2.14-07 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click: Add rule | Same | Not run |
| QA-F2.14-08 | IX-F2.14-08 | On F2.14 Memory: instructions and rules. Enter: Instructions section. | Click: Edit project / workspace rules | Jumps one level up | Not run |
| QA-F2.15-01 | IX-F2.15-01 | On F2.15 Memory: editing instructions. Enter: Edit. | Type: Text area | Draft only | Not run |
| QA-F2.15-02 | IX-F2.15-02 | On F2.15 Memory: editing instructions. Enter: Edit. | Click or ⌘S: Save | Saves and returns to reading | Not run |
| QA-F2.15-03 | IX-F2.15-03 | On F2.15 Memory: editing instructions. Enter: Edit. | Click or Esc: Cancel | Discards the draft | Not run |
| QA-F2.16-01 | IX-F2.16-01 | On F2.16 Memory: no matching files. Enter: Search matches nothing. | Click: Show all files | Clears search and type filter | Not run |
| QA-F4.3-01 | IX-F4.3-01 | On F4.3 Workbench: Test Bench. Enter: QA document. | Click: Run the bench | Runs all cases | Not run |
| QA-F4.3-02 | IX-F4.3-02 | On F4.3 Workbench: Test Bench. Enter: QA document. | Click: Count tile | Filters by result; again clears | Not run |
| QA-F4.3-03 | IX-F4.3-03 | On F4.3 Workbench: Test Bench. Enter: QA document. | Click: Filter chip | Filters | Not run |
| QA-F4.3-04 | IX-F4.3-04 | On F4.3 Workbench: Test Bench. Enter: QA document. | Click or Space: Case | Expands (SC F4-4) | Not run |
| QA-F4.4-01 | IX-F4.4-01 | On F4.4 Test Bench: case open. Enter: Click a case. | Click: Run this case | Reruns it and writes a new receipt | Not run |
| QA-F4.4-02 | IX-F4.4-02 | On F4.4 Test Bench: case open. Enter: Click a case. | Click: Receipt | Opens it | Not run |
| QA-F4.5-01 | IX-F4.5-01 | On F4.5 Workbench: browser. Enter: Browser document. | Click: Back | Previous page | Not run |
| QA-F4.5-02 | IX-F4.5-02 | On F4.5 Workbench: browser. Enter: Browser document. | Click: Reload | Reloads | Not run |
| QA-F4.5-03 | IX-F4.5-03 | On F4.5 Workbench: browser. Enter: Browser document. | Click: Reset test data | Confirm, then reset the disposable data | Not run |
| QA-F5.1-01 | IX-F5.1-01 | On F5.1 Agents roster. Enter: Agents from Home or New menu. | Click: Agents / Skills / Tools tab | Switches library | Not run |
| QA-F5.1-02 | IX-F5.1-02 | On F5.1 Agents roster. Enter: Agents from Home or New menu. | Click: New agent / New skill / New tool | New agent page; new skill and tool are not designed | Not run |
| QA-F5.1-03 | IX-F5.1-03 | On F5.1 Agents roster. Enter: Agents from Home or New menu. | Click: Agent card | Agent page | Not run |
| QA-F5.1-04 | IX-F5.1-04 | On F5.1 Agents roster. Enter: Agents from Home or New menu. | Click: Agents breadcrumb | Roster | Not run |
| QA-F5.1-05 | IX-F5.1-05 | On F5.1 Agents roster. Enter: Agents from Home or New menu. | Click: Layout choice | Cards, list, table | Not run |
| QA-F5.2-01 | IX-F5.2-01 | On F5.2 Agent page. Enter: An agent. | Click: Edit | Edit mode (SC F5-3) | Not run |
| QA-F5.2-02 | IX-F5.2-02 | On F5.2 Agent page. Enter: An agent. | Click: Open its Session | Opens it | Not run |
| QA-F5.2-03 | IX-F5.2-03 | On F5.2 Agent page. Enter: An agent. | Click: Skill row | Skill page | Not run |
| QA-F5.3-01 | IX-F5.3-01 | On F5.3 Agent page: editing. Enter: Edit. | Click: Save | Saves and records who changed what | Not run |
| QA-F5.3-02 | IX-F5.3-02 | On F5.3 Agent page: editing. Enter: Edit. | Click or Esc: Cancel | Discards | Not run |
| QA-F5.4-01 | IX-F5.4-01 | On F5.4 Skills library. Enter: Skills tab. | Click: Skill row | Skill page | Not run |
| QA-F5.5-01 | IX-F5.5-01 | On F5.5 Skill page. Enter: A skill. | Click: Edit | Edit the text; saving makes a new version | Not run |
| QA-F5.5-02 | IX-F5.5-02 | On F5.5 Skill page. Enter: A skill. | Click: Holder | Agent page | Not run |
| QA-F5.6-01 | IX-F5.6-01 | On F5.6 New agent. Enter: New agent. | Click: Colour | Changes the creature colour | Not run |
| QA-F5.6-02 | IX-F5.6-02 | On F5.6 New agent. Enter: New agent. | Click: Shape | Changes the creature | Not run |
| QA-F5.6-03 | IX-F5.6-03 | On F5.6 New agent. Enter: New agent. | Click: Shuffle | Random colour and shape | Not run |
| QA-F5.6-04 | IX-F5.6-04 | On F5.6 New agent. Enter: New agent. | Click: Writes files / Read-only | Sets access | Not run |
| QA-F5.6-05 | IX-F5.6-05 | On F5.6 New agent. Enter: New agent. | Click: Role preset | Fills the form | Not run |
| QA-F5.6-06 | IX-F5.6-06 | On F5.6 New agent. Enter: New agent. | Click: Create agent | Creates and returns to the roster (prototype only returns) | Not run |
| QA-F5.6-07 | IX-F5.6-07 | On F5.6 New agent. Enter: New agent. | Click: Cancel | Roster, nothing saved | Not run |
| QA-F5.7-01 | IX-F5.7-01 | On F5.7 Tools library. Enter: Tools tab. | Click: Expandable row | Expands | Not run |
| QA-ST-F2.7 | F2.7 states | On F2.7 Memory: files | Produce each listed state and edge case | Sections: Files, Learnings, Instructions, with counts. / Scope is the page you are on: Session, project or workspace. | Not run |
| QA-ST-F2.13 | F2.13 states | On F2.13 Memory: learnings | Produce each listed state and edge case | Two groups: "New, waiting for you" and "Agents use these". Empty: "Nothing here yet." / Nothing new is used by agents until you press Keep. | Not run |
| QA-ST-F2.14 | F2.14 states | On F2.14 Memory: instructions and rules | Produce each listed state and edge case | Blank: "No instructions yet. Choose Edit to write some." / Rules inherited from a wider scope are listed read-only below. | Not run |
| QA-ST-F2.15 | F2.15 states | On F2.15 Memory: editing instructions | Produce each listed state and edge case | Unsaved: leaving the page asks Keep editing / Discard. Saving: button spinner. Error: text kept, message with Retry. | Not run |
| QA-ST-F2.16 | F2.16 states | On F2.16 Memory: no matching files | Produce each listed state and edge case | Message with one reset action. | Not run |
| QA-ST-F3.5 | F3.5 states | On F3.5 Session: instructions | Produce each listed state and edge case | Same component as project memory, at Session scope, with project rules inherited. | Not run |
| QA-ST-F3.21 | F3.21 states | On F3.21 Session: learnings | Produce each listed state and edge case | Only learnings from this Session. | Not run |
| QA-ST-F3.22 | F3.22 states | On F3.22 Session: files | Produce each listed state and edge case | Documents this Session produced. | Not run |
| QA-ST-F4.3 | F4.3 states | On F4.3 Workbench: Test Bench | Produce each listed state and edge case | Counts: Passed, Failed, Not run. Frozen cases cannot be removed. Running: per-case spinner and overall progress; Run disabled. | Not run |
| QA-ST-F4.4 | F4.4 states | On F4.4 Test Bench: case open | Produce each listed state and edge case | Steps, expected, received, location, receipt, owner. | Not run |
| QA-ST-F4.5 | F4.5 states | On F4.5 Workbench: browser | Produce each listed state and edge case | Sandboxed view with no access to Pods or your files. Server down: "Nothing is running at this address" with Retry. Links outside localhost open in your browser. | Not run |
| QA-ST-F4.11 | F4.11 states | On F4.11 Workbench: stored capture | Produce each listed state and edge case | Banner: stored capture, not a running app. Shows address, time, viewport, commit. | Not run |
| QA-ST-F5.1 | F5.1 states | On F5.1 Agents roster | Produce each listed state and edge case | Cards by default; list and table layouts exist in the prototype's logic without a visible switch (gap G-04). | Not run |
| QA-ST-F5.2 | F5.2 states | On F5.2 Agent page | Produce each listed state and edge case | Purpose, can and cannot, performance, subagents, skills; right column: now, tools, model, write scope. No data: "Not enough runs yet". | Not run |
| QA-ST-F5.3 | F5.3 states | On F5.3 Agent page: editing | Produce each listed state and edge case | Widening write scope does not change Sessions already approved. Unsaved: warn on leaving. Invalid path pattern: message under the field. | Not run |
| QA-ST-F5.4 | F5.4 states | On F5.4 Skills library | Produce each listed state and edge case | Row: name, what it does, runs, who holds it. | Not run |
| QA-ST-F5.5 | F5.5 states | On F5.5 Skill page | Produce each listed state and edge case | Full instruction text, usage, history. | Not run |
| QA-ST-F5.6 | F5.6 states | On F5.6 New agent | Produce each listed state and edge case | Role presets fill the form. Read-only agents get a read-only scope. Name blank or taken: Create disabled with reason. | Not run |
| QA-ST-F5.7 | F5.7 states | On F5.7 Tools library | Produce each listed state and edge case | Same row pattern; detail reuses the Skill page. | Not run |
## Phase crosswalk (2026-12-29, execution v0.3)
Retain all original QA IDs and expected facts. UI-5 cases for boards, coordination, comments, branches, runs and inbox map to UI-5B. Preview capture in UI-5 maps to UI-6A. UI-6 memory cases map to UI-5A, browser and saved test journeys to UI-6A, agent/skill/tool cases to UI-6B; analytics claims to UI-7. Cases requiring unavailable commands or later phases remain Blocked/Not run with explicit reason. UI-0 has separate technical evidence, not a screen acceptance pass. No test is waived by this crosswalk.
