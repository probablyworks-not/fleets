# Pods — design specification v0.2 (2026-12-28, awaiting approval)
Mac desktop app, dark only. Screens: 1440×900, in `screens/`. Flows and priority: PRODUCT.md. Build order: EXECUTION.md. Tests: QA.md.

**How to read the "Prototype" column.** *Works* = behaves like this in the clickable prototype. *Drawn only* = the control is visible but does nothing yet; build the stated behaviour. *Spec only* = not drawn; proposed here. Everything marked Drawn only or Spec only, and every state not visible in a screenshot, is a proposal until you approve it.

**Precedence:** this file, then the screenshot, then the prototype. If something is missing, stop and ask; do not invent it.

## 1. Mac app
| ID | Rule |
| --- | --- |
| MAC-01 | Electron with React, TypeScript and Vite. The backend runs in Electron's Node process side; the window has no Node access (context isolation on, sandbox on) and talks through a small typed bridge. |
| MAC-02 | Window: opens 1440×900, minimum 1280×800, remembers size and position. Hidden title bar with inset traffic lights; the Header is the drag region; leave 80 px at its left. |
| MAC-03 | Full screen, Split View and zoom work. Below 1280 the workbench overlays the content. |
| MAC-04 | Folder and file pickers are the native macOS ones. Folders and files can be dropped from Finder. |
| MAC-05 | Menu bar: Pods (About, Settings ⌘,, Quit ⌘Q), File (New ⌘N, New project ⇧⌘N, Close window ⌘W), Edit (standard), View (Sidebar ⌘B, Workbench ⌘J, zoom), Window, Help (Open logs). |
| MAC-06 | Notifications only for "needs you"; Dock badge = open inbox count. |
| MAC-07 | Closing the window keeps runs going; Quit with agents running asks "Stop and quit" or "Cancel". |
| MAC-08 | Data in ~/Library/Application Support/Pods; logs in ~/Library/Logs/Pods; worktrees as set in Settings. |
| MAC-09 | First release: Apple silicon .dmg. Signing and notarisation need an Apple Developer account (decision D-10). No auto update in v1. |

## 2. Shortcuts
| Keys | Action | Prototype |
| --- | --- | --- |
| ⌘K | Search | label only |
| Return / ⇧Return | Send / new line | Works |
| Esc | Close menu, dialog, then workbench | Works |
| ⌘Return | Confirm a dialog | Spec only |
| ⌘S | Save an edit | Spec only |
| ⌘N, ⇧⌘N, ⌘B, ⌘J, ⌘, | As in MAC-05 | Spec only |
| ⌘1–⌘6 | Tabs of the current page | Spec only |

## 3. Visual foundations (mandatory)
**Colour (Graphite):** 
```css
  --g0:#090909; --g1:#0C0C0C; --g2:#111111; --g3:#171717; --g4:#1D1D1D; --g5:#272727; --g6:#2F2F2F; --g7:#3A3A3A; --g8:#4D4D4D; --g9:#636363; --g10:#888888; --g11:#A6A6A6; --g12:#BFBFBF; --g13:#DEDEDE; --g14:#EFEFEF; --g15:#FFFFFF;
  --brand:#EFEFEF; --primary:#EDEDED; --primary-hover:#FFFFFF; --primary-foreground:#121212;
  --state-pass:#9CC77A; --state-attn:#E0B25C; --state-fail:#EE8A84; --state-run:#D9D9D9; --shade:rgba(0,0,0,.5);
  --background:var(--g2); --foreground:var(--g14); --foreground-2:var(--g12);
  --card:var(--g3); --card-foreground:var(--g14); --popover:var(--g3); --popover-foreground:var(--g14);
  --sidebar:var(--g1); --sidebar-foreground:var(--g12); --sidebar-accent:var(--g4); --sidebar-border:var(--g5);
  --muted:var(--g4); --muted-foreground:var(--g11); --secondary:var(--g4); --secondary-foreground:var(--g14);
  --accent:var(--g4); --accent-foreground:var(--g14); --destructive:var(--state-fail); --destructive-foreground:var(--g2);
  --border:var(--g5); --input:var(--g0); --ring:var(--brand);
  --radius:8px; --radius-sm:6px; --radius-xs:4px;
  --surface-sunken:var(--g0); --border-subtle:var(--g4); --border-strong:var(--g7);
  --state-pass-bg:color-mix(in srgb, var(--state-pass) 15%, var(--g2)); --state-run-bg:color-mix(in srgb, var(--state-run) 13%, var(--g2));
  --state-attn-bg:color-mix(in srgb, var(--state-attn) 15%, var(--g2)); --state-fail-bg:color-mix(in srgb, var(--state-fail) 15%, var(--g2));
  --state-idle:var(--g11); --state-idle-bg:var(--g4); --you:var(--g13); --you-ink:var(--g2);
  --font-mono:"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --font-sans:"Host Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-family:var(--font-sans);
  font-size:13.5px; line-height:1.48; font-variant-ligatures:none; color:var(--foreground); background:var(--background);
```
Use these as shadcn theme variables; no literal colours in components.

| Area | Rule |
| --- | --- |
| Type | Host Grotesk for interface text, Geist Mono for paths, IDs, code, times, counts. Bundle both in the app (no font requests). |
| Sizes | 13.5 body, 12.5 secondary, 11.5 meta, 10.5 group label, 18 page title. |
| Spacing | 4 px grid: 4, 8, 12, 16, 24, 32. Rows 30–34 px. Header 40 px. Reading column max 900 px. |
| Radius | 4 chips, 6 controls, 8 cards, 12 composer and dialogs. |
| Motion | 120–220 ms for open and close; creatures breathe 3.4 s. Under Reduce Motion: no movement, shimmer or typing effect. |
| State | Always icon or word plus colour. Unknown is shown as unknown. |
| Allowed to vary | Internal component structure and state management. |

## 4. Icons
**Lucide is not used.** Controls use the Pods Garden set drawn for this app (`assets/pods-icons.svg` and `.json`): 24 grid, 2 px stroke at 24, rendered 11–16 px. Projects and agents use the Mind Garden creatures. shadcn components import Lucide by default: replace every such import with `<Icon name>`, do not install `lucide-react`, and fail the build if it appears (test QA-ICON-01). Confirm you have the right to ship Mind Garden (D-7).

Names: `search`, `chevronRight`, `chevronLeft`, `chevronDown`, `updown`, `check`, `x`, `circle`, `ban`, `alert`, `circleAlert`, `help`, `minus`, `loader`, `arrowRight`, `arrowUp`, `arrowDown`, `arrowLeft`, `fileText`, `fileDiff`, `image`, `terminal`, `database`, `inbox`, `history`, `book`, `settings`, `paperclip`, `square`, `lock`, `panel`, `panelLeft`, `clock`, `at`, `shield`, `folderOpen`, `camera`, `trendingUp`, `layoutGrid`, `chartColumn`, `users`, `plus`, `copy`, `reply`, `commit`, `brain`, `route`, `flask`, `bug`, `flag`, `bot`, `eye`, `listTodo`, `listChecks`, `ellipsis`, `message`, `briefcase`, `folder`, `crown`, `shuffle`, `sparkle`, `expand`, `collapse`

## 5. Component registry
Order of preference: existing project component (none yet), shadcn on Base UI, customised, custom.

| ID | Components | Type | Built from | Variants | States | Behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| CMP-01 | Button | library | shadcn Button (Base UI) | default, outline, ghost, destructive; sizes 20 / 24 / 28 px; icon-only | default, hover, focus-visible, active, disabled, loading | One default button per view. Icon-only needs an aria-label and tooltip. Loading keeps its width. |
| CMP-02 | Input, Textarea, SearchInput | library | shadcn Input, Textarea | text, search, multiline | default, focus, disabled, invalid | Label always present (visible or for screen readers). Error text below, never placeholder-only. |
| CMP-03 | Select | library | shadcn Select | — | closed, open, highlighted, selected, disabled | Base UI keyboard behaviour. |
| CMP-04 | DropdownMenu | library | shadcn Dropdown Menu | action items, radio items | open, highlighted, checked, disabled | Opens on click; arrows, Return, Esc; focus returns to trigger. |
| CMP-05 | Dialog | library | shadcn Dialog | form dialog, confirm | open, submitting, error | Focus trapped; Esc and close button; width 480 px; content scrolls, footer stays. |
| CMP-06 | Tabs, SubNav | customised | shadcn Tabs | header tabs with underline; panel tabs with close | selected, hover, focus, with count | Left and right arrows move. Counts are text, not colour. |
| CMP-07 | Card, NavCard, ProjectCard, StatTile, SummaryTiles | library | shadcn Card | static, clickable | default, hover, focus, selected | A clickable card is one button. |
| CMP-08 | ToggleGroup, FilterGroup, SegmentedControl | library | shadcn Toggle Group | single choice | on, off, focus | Arrow keys move. |
| CMP-09 | Checkbox, CheckboxList, Switch | library | shadcn Checkbox, Switch | — | checked, unchecked, disabled, focus | Space toggles. Switch changes save immediately. |
| CMP-10 | Tooltip, HoverCard | library | shadcn Tooltip, Hover Card | label; reference preview | open on hover and focus | 300 ms delay. Never the only place for a required fact. |
| CMP-11 | Toast | library | shadcn Sonner | info, error, undo | 8 s for undo | Never for decisions or gate results. |
| CMP-12 | Skeleton, EmptyState | library | shadcn Skeleton, Empty | — | loading; empty with one action | Skeleton matches the final layout. |
| CMP-13 | DataTable | library | shadcn Table | sticky header | row hover, focus | Sideways scroll, first column fixed. |
| CMP-14 | ScrollArea, ResizablePanels, Sidebar | library | shadcn Scroll Area, Resizable, Sidebar | — | dragging, collapsed, peeking | Panel width saved per window. |
| CMP-15 | Disclosure | library | shadcn Collapsible | thought, sources, files, step | closed, open | Trigger is a button; chevron turns 140 ms. |
| CMP-16 | Header | custom | — | Home / project / Session / agent | — | One 40 px bar: breadcrumb, tabs, status, Workbench. It is the window drag region. It moves with the content when the panel opens. |
| CMP-17 | Composer, AttachmentChip, ChatDock | customised | shadcn Textarea + Dropdown Menu | Session composer, Conductor dock | empty, drafting, sending, running (Stop), error | Draft kept per Session. |
| CMP-18 | ChatMessage, AgentMessage | custom | — | yours (bubble), agent (no bubble) | complete, streaming, failed to send | Copy and Reply appear on hover and focus. |
| CMP-19 | ToolCallCard, LogView, CodeStream | custom | shadcn Collapsible | read, run, edit, check | running, passed, failed, folded | Status dot plus word. |
| CMP-20 | GateBanner, GateCard, ApprovalCard, ReleaseCard, PermissionCard | customised | shadcn Alert | blocked, ready, released, permission | default, submitting, stale | Disabled actions state why in text. |
| CMP-21 | RoutingCard | custom | shadcn Card | existing, new | proposed, confirming, done, stale | Nothing is created without a click. |
| CMP-22 | PlanStepper | custom | shadcn Collapsible | vertical | done, in progress, waiting, failed, blocked | One step open at a time. |
| CMP-23 | KanbanLane, WorkCard | custom | drag with dnd-kit (proposed) | Session, task | idle, dragging, drop target, moving | Every drag has a button equivalent. |
| CMP-24 | Workbench, PanelTabs, DocumentViewer, FileTree, CommentThread, CommentComposer, AgentPicker | custom | shadcn Resizable, Tabs, Textarea | document types in F4 | open, maximised, files hidden | One panel, never two side by side. |
| CMP-25 | DiffViewer | library (proposed) | @pierre/diffs | unified | added, removed, folded | Pending licence and spike check. |
| CMP-26 | PageLists: ActivityList, RunList, RunFeed, ResultList, FeedbackList, EventLog, Timeline, UpdateRow, InboxItem, ListRow, FileRow, BranchRow, FolderRow, FolderDrop | custom | one shared Row component | title, meta, status, action | default, hover, focus, selected | Built from one Row so spacing and focus match. |
| CMP-27 | AgentMark, ProjectMark, TeamMap, AgentPanel, ColorPicker, ShapePicker | custom | Mind Garden creature paths | 16–40 px; still, breathing | working, idle, needs you | Name always beside the mark. Motion off under reduced motion. |
| CMP-28 | BrowserPane, CaptureView, ReceiptView, ContractView, TestBench, TestCaseRow, BarChart, RunCard, DefinitionList, LiveAgentRow, RunBlock, StatusFooter, SuggestionChips, LearningCard, AgentCard, ProfileColumns, Markdown | custom / customised | composed from the rows above | per screen | per screen | No new primitives: compose Button, Card, Row, Collapsible. |

## 6. Rules for every screen
| ID | State | Rule |
| --- | --- | --- |
| GS-01 | Loading | Skeleton after 150 ms; never show an empty state before data answers. |
| GS-02 | Empty | Say what belongs here and give one next action. |
| GS-03 | Error | Plain cause, the typed error code in small mono, Retry. Keep what the person typed. |
| GS-04 | Offline or backend stopped | Top banner; reading stays, actions that write are disabled. |
| GS-05 | Permission or unavailable | Show the control disabled with the reason; do not hide it. |
| GS-06 | Saving | Button spinner; "Saved" for 2 s; unsaved edits warn before leaving. |
| GS-07 | Long content | Truncate one-line labels with tooltip; wrap prose; virtualise past 50 cards or 200 rows. |
| GS-08 | Focus | Visible 2 px ring; logical order; focus returns after dialogs, menus, panel. |
| GS-09 | Hover | Raises surface one step; never reveals the only route to an action. |
| GS-10 | Restart | Reopening restores page, panel width, open documents and drafts. |

## 7. Screens


## F1 — Create things

### F1.1 Home, no projects
![F1.1](screens/F1-1-empty-home.png)

Flow UF-01 · US-01 · Backend: project.list  
**Enter:** First launch, or no project registered.  
**Leave:** Choose a folder, New menu, Agents / Inbox / Memory cards.  
**Components:** Button, Card, EmptyState, NavCard

**States and edge cases**
- Loading: three skeleton blocks; no empty state flashes before the list answers.
- Error: "Pods could not read its database" with Retry and Open logs.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.1-01 | Choose a folder button | Click or Enter | Opens the New project dialog (SC F1-2) | Works |
| IX-F1.1-02 | Agents, Inbox, Memory cards | Click | Opens that workspace screen | Works |

### F1.2 New project dialog
![F1.2](screens/F1-2-new-project.png)

Flow UF-01 · US-01 · Backend: project.register  
**Enter:** Choose a folder, or New → Project.  
**Leave:** Create project, Cancel, close button, Esc.  
**Components:** Dialog, Input, Textarea, FolderDrop, Button

**States and edge cases**
- Default: name field focused; Create project disabled until the name is not blank.
- Submitting: button shows a spinner and reads "Creating…"; fields read-only; Esc ignored until it answers.
- Error: message under the folder block with the typed cause (not a git checkout, already registered, not found, no permission); input is kept.
- Permission denied: if macOS refuses the folder, explain and offer "Open System Settings".
- Unsaved: closing with typed text discards without a prompt (nothing durable exists yet).

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.2-01 | Project name | Type | Enables Create project when not blank | Works |
| IX-F1.2-02 | Purpose | Type | Saved as the line agents read first; optional | Works |
| IX-F1.2-03 | Choose a folder | Click | Opens the native macOS folder picker; the chosen folder is listed with what was detected | Spec only |
| IX-F1.2-04 | Choose a folder | Drop a folder from Finder | Same as picking; dropping a file shows "Drop a folder" | Spec only |
| IX-F1.2-05 | Create project | Click or ⌘Return | Registers the folder, closes the dialog, shows Home with the new project | Works |
| IX-F1.2-06 | Create project (blank name) | Click | Nothing; button is disabled | Works |
| IX-F1.2-07 | Cancel, close | Click | Closes; nothing is created | Works |
| IX-F1.2-08 | Dialog | Esc | Same as Cancel; focus returns to the button that opened it | Works |
| IX-F1.2-09 | Dialog | Tab / Shift+Tab | Focus stays inside the dialog | Spec only |

### F1.3 New project, folder attached
![F1.3](screens/F1-3-folder-picked.png)

Flow UF-01 · US-01 · Backend: project.inspect  
**Enter:** A folder was chosen.  
**Leave:** Create project or Cancel.  
**Components:** Dialog, FolderRow

**States and edge cases**
- Detected line: git, default branch, package manager, CLAUDE.md found or not.
- Long path: truncated in the middle; full path in a tooltip.
- Several folders: each has its own remove button.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.3-01 | Add another folder | Click | Opens the picker again and appends the folder | Works |
| IX-F1.3-02 | Remove folder | Click × on the row | Removes it; with none left the drop area returns | Works |
| IX-F1.3-03 | Add the same folder twice | Pick | Refused with "Already added" | Spec only |

### F1.4 Home: New menu
![F1.4](screens/F1-4-home-new-menu.png)

Flow UF-01 · US-01 · Backend: —  
**Enter:** New button on Home.  
**Leave:** Choose an item, Esc, click outside.  
**Components:** DropdownMenu

**States and edge cases**
- Open: first item focused; arrows move; Return chooses; Esc closes and returns focus to New.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.4-01 | New | Click | Opens or closes the menu | Works |
| IX-F1.4-02 | Feature, Bug, Enhancement, Project | Click | Opens the matching dialog | Works |
| IX-F1.4-03 | Agent | Click | Opens New agent (SC F5-6) | Works |
| IX-F1.4-04 | Rule | Click | Opens workspace instructions | Works |
| IX-F1.4-05 | Menu | Esc | Closes | Works |

### F1.5 Home: search results
![F1.5](screens/F1-5-home-search.png)

Flow UF-07 · US-07, US-08 · Backend: project.list, sesh.list  
**Enter:** Typing in search (⌘K).  
**Leave:** Open a result, or clear the field.  
**Components:** SearchInput, ResultList

**States and edge cases**
- Searches projects, Sessions and tasks by title, as you type.
- More than 20 results: the list scrolls; the count stays visible.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.5-01 | Search field | Type | Replaces Updates and Projects with results and a count | Works |
| IX-F1.5-02 | Search field | ⌘K from anywhere | Goes to Home and focuses the field | Spec only |
| IX-F1.5-03 | Result row | Click or Return | Opens that project, Session or task | Works |
| IX-F1.5-04 | Search field | Clear it or Esc | Returns to Home | Spec only |

### F1.6 Home: no search results
![F1.6](screens/F1-6-home-search-none.png)

Flow UF-07 · US-07 · Backend: —  
**Enter:** A query matches nothing.  
**Leave:** Edit or clear the query.  
**Components:** EmptyState

**States and edge cases**
- Message: Nothing matches “query”. Count shows 0.

### F1.7 New feature dialog
![F1.7](screens/F1-7-new-feature.png)

Flow UF-09 · US-08 · Backend: None today  
**Enter:** New → Feature.  
**Leave:** Add feature, Cancel.  
**Components:** Dialog, Input, Textarea, ToggleGroup

**States and edge cases**
- Title is required. Type, project and priority are toggle groups; one choice each.
- Enhancement uses the same dialog with its own wording.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.7-01 | Type | Click Bug / New feature / Enhancement | Switches wording and fields; typed text is kept | Works |
| IX-F1.7-02 | Project | Click a project | Selects it | Works |
| IX-F1.7-03 | Priority | Click High / Medium / Low | Selects it | Works |
| IX-F1.7-04 | Add feature | Click | Adds a task to the To do lane and closes | Works |

### F1.8 New bug dialog
![F1.8](screens/F1-8-new-bug.png)

Flow UF-09 · US-08 · Backend: None today  
**Enter:** New → Bug, or Add a task.  
**Leave:** Add bug, Cancel.  
**Components:** Dialog, ToggleGroup

**States and edge cases**
- Same as F1-7 with Severity instead of Priority.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.8-01 | Severity | Click | Selects it | Works |
| IX-F1.8-02 | Add bug | Click | Adds BUG-n to the board (project Captions) or Home | Works |

### F1.9 New Session dialog
![F1.9](screens/F1-9-new-session.png)

Flow UF-02 · US-02 · Backend: sesh.register, goal.add  
**Enter:** New Session from a project (no visible entry point in the current prototype: see gap G-03).  
**Leave:** Create Session, Cancel.  
**Components:** Dialog, Input, Textarea, Select, CheckboxList

**States and edge cases**
- Fields: name, outcome, project, base branch, workflow, who is on it.
- Creating: button spinner. Error: typed message above the buttons; values kept.
- No agent selected: Create disabled.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F1.9-01 | Member checkbox | Toggle | Adds or removes that agent from the Session | Works |
| IX-F1.9-02 | Workflow | Choose | Preselects the members for that template | Spec only |
| IX-F1.9-03 | Create Session | Click | Creates the Session and opens it (prototype only closes) | Spec only |


## F2 — Project and Conductor

### F2.1 Home: updates and projects
![F2.1](screens/F2-1-home.png)

Flow UF-07 · US-07, US-08 · Backend: project.list, event.list  
**Enter:** Launch with projects, or Home breadcrumb.  
**Leave:** A project, an update, Inbox, Agents, Memory.  
**Components:** UpdateRow, ProjectCard, NavCard

**States and edge cases**
- No updates: "Nothing needs you" card.
- Long names: one line, truncated, tooltip.
- Many projects: page scrolls; updates stay first.
- Colour scheme swatches are drawn here; do not build them (decision D-9).

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.1-01 | Update row | Click | Opens the Session or item that needs you | Works |
| IX-F2.1-02 | Open inbox | Click | Opens Inbox (SC F6-2) | Works |
| IX-F2.1-03 | Project card | Click | Opens the project on its Session board | Works |
| IX-F2.1-04 | Colour swatch / scheme menu | Click | Changes scheme. Not in scope: dark only | Works |
| IX-F2.1-05 | Sample-data toggle | Click | Prototype only; never ship | Works |

### F2.2 Project: Session board
![F2.2](screens/F2-2-project-sessions.png)

Flow UF-09 · US-08 · Backend: sesh.list, projection.get  
**Enter:** Open a project.  
**Leave:** Card, tabs, Conductor, Home.  
**Components:** Header, Tabs, KanbanLane, WorkCard, ChatDock

**States and edge cases**
- Lanes: To do, In progress, Done, each with a count.
- Empty lane: "Nothing here."
- Loading: three skeleton cards per lane.
- Card states: New, To do, Working, Verifying, Repairing, Waiting on you (the only attention colour), Verified, Released, Fixed.
- Over 50 cards in a lane: virtualise.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.2-01 | Home breadcrumb | Click | Home | Works |
| IX-F2.2-02 | Project tab | Click | Session, Overview, Runs, Memory, Branches or Changelog | Works |
| IX-F2.2-03 | Card | Click or Return | Session cards open the Session; task cards open the task in the workbench | Works |
| IX-F2.2-04 | Task card | Drag to another lane | Moves it; moving to In progress assigns an agent and shows its progress steps | Works |
| IX-F2.2-05 | Move to In progress | Click | Same as the drag, for keyboard and mouse users | Works |
| IX-F2.2-06 | Card drag | Esc or drop outside a lane | Card returns; nothing changes | Spec only |
| IX-F2.2-07 | Add a task | Click | New bug dialog | Works |
| IX-F2.2-08 | Conductor button | Click | Shows or hides the chat dock | Works |
| IX-F2.2-09 | Chat dock close | Click | Hides the dock; lanes take the width | Works |
| IX-F2.2-10 | Dock message field | Type, Return | Sends to the Conductor; reply appears below. Shift+Return adds a line | Spec only |
| IX-F2.2-11 | Dock send | Click | Sends; empty text does nothing | Works |
| IX-F2.2-12 | Dock attach | Click | Opens the native file picker | Drawn only |

### F2.3 Project: Conductor conversation
![F2.3](screens/F2-3-conductor-chat.png)

Flow UF-02 · US-02 · Backend: goal.add (Conductor command missing)  
**Enter:** Conductor view before a goal is sent.  
**Leave:** Send a goal.  
**Components:** ChatMessage, ChatDock

**States and edge cases**
- Thinking: the three-dot line with elapsed time; dock send becomes Stop.
- Error: the message stays with "Not sent. Retry".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.3-01 | Send a goal | Return in the dock | Adds your message; the Conductor answers with a routing proposal (SC F2-8) | Works |

### F2.4 Project: Overview
![F2.4](screens/F2-4-overview.png)

Flow UF-07 · US-07 · Backend: project.get  
**Enter:** Overview tab.  
**Leave:** Any tab.  
**Components:** DefinitionList

**States and edge cases**
- Read-only facts: purpose, folders, default branch, write scope, gates.
- Unknown values read "Not reported".

### F2.5 Project: Branches
![F2.5](screens/F2-5-branches.png)

Flow UF-12 · US-07 · Backend: None today (git query needed)  
**Enter:** Branches tab.  
**Leave:** A branch, a file.  
**Components:** BranchRow, FileTree

**States and edge cases**
- Each row: branch, head, ahead count, one line.
- No branches: "Only main so far". Git unreadable: typed error with Retry.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.5-01 | Branch row | Click | Shows that checkout's tree | Works |
| IX-F2.5-02 | Folder | Click | Expands or collapses | Works |
| IX-F2.5-03 | File | Click | Opens its diff or content in the workbench | Works |

### F2.6 Project: branch detail
![F2.6](screens/F2-6-branches-leo.png)

Flow UF-12 · US-07 · Backend: git query  
**Enter:** A branch is selected.  
**Leave:** Another branch.  
**Components:** FileTree

**States and edge cases**
- Status letters M, A, D with +/- counts; a lock marks files outside the writer's scope.

### F2.7 Memory: files
![F2.7](screens/F2-7-memory.png)

Flow UF-14 · US-10 · Backend: artifact.list (partial)  
**Enter:** Memory tab, or Memory from Home.  
**Leave:** Another memory section.  
**Components:** SubNav, Select, SearchInput, FileRow

**States and edge cases**
- Sections: Files, Learnings, Instructions, with counts.
- Scope is the page you are on: Session, project or workspace.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.7-01 | Files / Learnings / Instructions | Click | Switches section | Works |
| IX-F2.7-02 | File type | Choose | Filters files | Works |
| IX-F2.7-03 | Search files | Type | Filters by name and title | Works |
| IX-F2.7-04 | File row | Click | Opens the file in the workbench | Works |

### F2.8 Routing proposal
![F2.8](screens/F2-8-routing-proposal.png)

Flow UF-02 · US-02 · Backend: goal.add, sesh.register  
**Enter:** The Conductor matched your goal.  
**Leave:** Add to Session, Create a new Session.  
**Components:** RoutingCard, Textarea, Button

**States and edge cases**
- Shows: existing Session or new, why, matched files, effect on the approved contract.
- Goal text is editable before it is recorded.
- Nothing is created until you press a button.
- No match: the card offers only Create a new Session.
- Stale: if the Session changed since the proposal, buttons disable with "Check again".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.8-01 | Goal field | Edit | Changes the text that will be recorded | Spec only |
| IX-F2.8-02 | Add to Session | Click | Records the goal on that Session; shows confirmation (SC F2-9) | Works |
| IX-F2.8-03 | Create a new Session instead | Click | Creates one, queued if it writes the same files (SC F2-10) | Works |

### F2.9 Goal added to a Session
![F2.9](screens/F2-9-routed-existing.png)

Flow UF-02 · US-02 · Backend: goal.add  
**Enter:** Add to Session.  
**Leave:** Open Session.  
**Components:** RoutingCard

**States and edge cases**
- Confirms goal ID, scope change and contract version.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.9-01 | Open Session | Click | Opens the Session conversation | Works |

### F2.10 New Session created from a goal
![F2.10](screens/F2-10-routed-new.png)

Flow UF-02 · US-02 · Backend: sesh.register  
**Enter:** Create a new Session instead.  
**Leave:** Open Session.  
**Components:** RoutingCard

**States and edge cases**
- Says why it waits, when it waits.

### F2.11 Project: Changelog
![F2.11](screens/F2-11-changelog.png)

Flow UF-12 · US-07 · Backend: release.decide history  
**Enter:** Changelog tab.  
**Leave:** A Session name.  
**Components:** FilterGroup, Timeline

**States and edge cases**
- Entries come only from released Sessions. Empty: "Nothing released yet".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.11-01 | Filter All / Features / Fixes / Enhancements | Click | Filters the list | Works |
| IX-F2.11-02 | Session name | Click | Opens that Session | Works |

### F2.12 Project: Runs
![F2.12](screens/F2-12-project-runs.png)

Flow UF-12 · US-07 · Backend: run.get, event.list  
**Enter:** Runs tab.  
**Leave:** Any tab.  
**Components:** RunCard, EventLog

**States and edge cases**
- No runs: "No runs yet". Long history: virtualised, newest at the bottom.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.12-01 | Pause | Click | Pauses after the current step; shows "Pausing" until confirmed | Drawn only |
| IX-F2.12-02 | Cancel | Click | Confirm dialog; uncommitted work in worktrees is kept | Drawn only |

### F2.13 Memory: learnings
![F2.13](screens/F2-13-memory-learnings.png)

Flow UF-14 · US-10 · Backend: None today (B5)  
**Enter:** Learnings section.  
**Leave:** Keep, dismiss, make a rule.  
**Components:** LearningCard, Select

**States and edge cases**
- Two groups: "New, waiting for you" and "Agents use these". Empty: "Nothing here yet."
- Nothing new is used by agents until you press Keep.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.13-01 | Agent filter | Choose | Shows that agent's learnings | Works |
| IX-F2.13-02 | Keep | Click | Moves it to "Agents use these" | Works |
| IX-F2.13-03 | Dismiss / Remove | Click | Removes it; an Undo line appears for 8 s | Spec only |
| IX-F2.13-04 | Make it a rule | Click | Adds it to Rules and marks it "Added to rules" | Works |

### F2.14 Memory: instructions and rules
![F2.14](screens/F2-14-memory-instructions.png)

Flow UF-14 · US-10 · Backend: docs.propose (partial)  
**Enter:** Instructions section.  
**Leave:** Edit, add, inherited link.  
**Components:** Markdown, Switch, Input, Button

**States and edge cases**
- Blank: "No instructions yet. Choose Edit to write some."
- Rules inherited from a wider scope are listed read-only below.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.14-01 | Edit | Click | Instructions become a text area (SC F2-15) | Works |
| IX-F2.14-02 | Rule switch | Click or Space | Turns the rule on or off; saved immediately | Works |
| IX-F2.14-03 | Rule Edit | Click | Rule becomes a field | Works |
| IX-F2.14-04 | Rule field | Return / Esc | Saves / cancels | Works |
| IX-F2.14-05 | Delete rule | Click | Deletes, with "Rule deleted. Undo" | Works |
| IX-F2.14-06 | New rule field | Type, Return | Adds the rule; blank does nothing | Works |
| IX-F2.14-07 | Add rule | Click | Same | Works |
| IX-F2.14-08 | Edit project / workspace rules | Click | Jumps one level up | Works |

### F2.15 Memory: editing instructions
![F2.15](screens/F2-15-instructions-editing.png)

Flow UF-14 · US-10 · Backend: docs.propose  
**Enter:** Edit.  
**Leave:** Save, Cancel.  
**Components:** Textarea

**States and edge cases**
- Unsaved: leaving the page asks Keep editing / Discard. Saving: button spinner. Error: text kept, message with Retry.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.15-01 | Text area | Type | Draft only | Works |
| IX-F2.15-02 | Save | Click or ⌘S | Saves and returns to reading | Works |
| IX-F2.15-03 | Cancel | Click or Esc | Discards the draft | Works |

### F2.16 Memory: no matching files
![F2.16](screens/F2-16-memory-no-match.png)

Flow UF-14 · US-10 · Backend: —  
**Enter:** Search matches nothing.  
**Leave:** Show all files.  
**Components:** EmptyState

**States and edge cases**
- Message with one reset action.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F2.16-01 | Show all files | Click | Clears search and type filter | Works |

### F2.17 Board with chat closed
![F2.17](screens/F2-17-board-chat-closed.png)

Flow UF-09 · US-08 · Backend: —  
**Enter:** Close the dock.  
**Leave:** Conductor button.  
**Components:** KanbanLane

**States and edge cases**
- Lanes share the full width.


## F3 — Inside a Session

### F3.1 Session: conversation
![F3.1](screens/F3-1-session.png)

Flow UF-04, UF-11 · US-04, US-09 · Backend: sesh.get; no message record yet  
**Enter:** Open a Session.  
**Leave:** Tabs, Workbench, breadcrumb.  
**Components:** Header, Tabs, GateBanner, AgentMessage, ArtifactChip, Composer

**States and edge cases**
- Loading: skeleton messages; composer disabled until the Session loads.
- Empty: goal line and composer only.
- Scrolled up: new content does not move you; Jump to latest appears.
- Only your messages have a bubble; agent text sits on the page.
- Over 500 messages: virtualised.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.1-01 | Project breadcrumb | Click | Back to the board | Works |
| IX-F3.1-02 | Session tab | Click | Conversation, Plan, Team, Checks or Memory; closes the workbench | Works |
| IX-F3.1-03 | "n of 7 verified" | Click | Opens Plan | Works |
| IX-F3.1-04 | Workbench | Click | Opens or closes the right panel | Works |
| IX-F3.1-05 | Banner: Approve release / Release blocked | Click | Approves when all required checks pass; otherwise disabled with the reason | Works |
| IX-F3.1-06 | Banner: Open the exact revision | Click | Opens the contract in the workbench | Works |
| IX-F3.1-07 | Banner: Request changes | Click | Opens Plan (spec: with a note field to the owner) | Works |
| IX-F3.1-08 | Thread | Scroll | Shows Jump to latest when away from the end | Works |
| IX-F3.1-09 | Jump to latest | Click | Scrolls to the end | Works |
| IX-F3.1-10 | Copy message | Click | Copies the text; icon turns to the pass colour, "Copied" for 1.4 s | Works |
| IX-F3.1-11 | Reply | Click | Puts @Name in the composer and focuses it | Works |
| IX-F3.1-12 | Disclosure (Thought, Plan, Sources, Changed files, Checks) | Click or Space | Expands or collapses in place | Works |
| IX-F3.1-13 | Inline reference (PRD, G-07) | Hover or focus | Tooltip with title, version, one line | Works |
| IX-F3.1-14 | Artifact chip | Click | Opens the document in the workbench | Works |
| IX-F3.1-15 | File name in text or tree | Click | Opens the diff | Works |
| IX-F3.1-16 | Receipt chip | Click | Opens the receipt | Works |
| IX-F3.1-17 | Contract frozen: Restore | Click | Hides later turns; "Undo restore" brings them back. Spec: asks first and changes no files | Works |
| IX-F3.1-18 | Team line | Click | Expands the agents working | Works |
| IX-F3.1-19 | Agent line in team or run block | Click | Opens that agent's run (SC F4-14) | Works |
| IX-F3.1-20 | Run block | Click | Expands latest steps and to-do list | Works |
| IX-F3.1-21 | Source link: Project memory | Click | Opens Memory | Works |
| IX-F3.1-22 | Sidebar (hidden by default) | Move pointer to left edge | Sidebar slides over; leaves when the pointer leaves | Works |
| IX-F3.1-23 | Sidebar hide | Click | Closes it | Works |
| IX-F3.1-24 | Sidebar: Session or Completed row | Click | Opens it | Works |
| IX-F3.1-25 | Sidebar: Completed | Click | Expands | Works |
| IX-F3.1-26 | Sidebar: queued row, completed row | Click | Opens that Session | Drawn only |

### F3.2 Session: Plan
![F3.2](screens/F3-2-plan.png)

Flow UF-03 · US-03 · Backend: plan.get  
**Enter:** Plan tab.  
**Leave:** Step files, Message owner.  
**Components:** PlanStepper

**States and edge cases**
- Progress bar and Done / In progress / Waiting counts. Steps: Done, In progress, Waiting, Failed, Blocked.
- No plan yet: "The plan appears when the contract is drafted".
- Your open canvas comment asks for this inside the conversation (decision D-2).

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.2-01 | Step | Click or Space | Expands: comes after, checks, can edit. One open at a time | Works |
| IX-F3.2-02 | File chip | Click | Opens it in the workbench | Works |
| IX-F3.2-03 | Message owner | Click | Conversation with @Owner in the composer | Works |

### F3.3 Session: Team
![F3.3](screens/F3-3-team.png)

Flow UF-11 · US-04 · Backend: None today  
**Enter:** Team tab.  
**Leave:** An agent.  
**Components:** TeamMap, AgentPanel

**States and edge cases**
- Presence: Working, Idle, Needs you, Waiting. Motion shows who is passing work.
- Reduced motion: static. Keyboard: agents are focusable in reading order.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.3-01 | Agent node | Click or Return | Shows its current task and scope | Works |
| IX-F3.3-02 | Conductor node | Click | Shows the Conductor | Works |
| IX-F3.3-03 | Message | Click | Conversation with @Name | Works |
| IX-F3.3-04 | Details | Click | Agent page | Works |

### F3.4 Session: Checks
![F3.4](screens/F3-4-checks.png)

Flow UF-05 · US-05, US-06 · Backend: verification.history, verification.gate  
**Enter:** Checks tab.  
**Leave:** A check, the receipt.  
**Components:** SummaryTiles, DataTable, GateCard

**States and edge cases**
- Results: Passed, Failed, Not run, Preexisting, Setup error, Unknown. Each has an icon and a word.
- Required-but-missing blocks release, whatever any score says.
- Edited file: its receipts read Stale.
- Narrow window: table scrolls sideways; ID column stays.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.4-01 | Check ID | Click | Opens its evidence | Works |
| IX-F3.4-02 | Approve release / Release blocked | Click | As the banner | Works |
| IX-F3.4-03 | Open CHK-04 receipt | Click | Opens the receipt | Works |

### F3.5 Session: instructions
![F3.5](screens/F3-5-session-memory.png)

Flow UF-14 · US-10 · Backend: None today  
**Enter:** Memory tab → Instructions.  
**Leave:** Project rules link.  
**Components:** Memory views

**States and edge cases**
- Same component as project memory, at Session scope, with project rules inherited.

### F3.6 Session: tool calls shown
![F3.6](screens/F3-6-tool-calls.png)

Flow UF-04 · US-04 · Backend: events (needs tool records)  
**Enter:** Expand an agent turn.  
**Leave:** Collapse.  
**Components:** ToolCallCard

**States and edge cases**
- Card: status dot, kind, title, verdict. Expanded: terminal block with $ command, folded middle, green and red lines.
- Running: moving shimmer on the title, no verdict. Failed: fail colour and verdict text, never colour alone.
- Output over 200 lines: folded; "Show n more lines".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.6-01 | Tool card | Click or Space | Expands or collapses | Works |
| IX-F3.6-02 | Folded lines | Click | Shows the hidden lines | Drawn only |
| IX-F3.6-03 | Open in workbench | Click | Opens the matching document | Works |

### F3.7 Session: agents working
![F3.7](screens/F3-7-live.png)

Flow UF-04 · US-04 · Backend: None: dispatch refused  
**Enter:** Agents are running.  
**Leave:** Stop, or the work ends.  
**Components:** LiveAgentRow, CodeStream, Composer

**States and edge cases**
- Each agent shows step, elapsed time and write scope. Elapsed counts each second; stops when the window is hidden.
- Reduced motion: no shimmer or typing effect; text updates only.
- Connection lost: "Reconnecting…" banner; nothing is shown as done.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.7-01 | Stop everything / composer Stop | Click | Requests stop; shows "Stopping" until each agent confirms (SC F3-13) | Works |
| IX-F3.7-02 | Code card: open, copy | Click | Opens the diff / copies the code | Works |
| IX-F3.7-03 | Skip ahead: finish the repair | Click | Prototype only; never ship | Works |

### F3.8 Ready for release approval
![F3.8](screens/F3-8-released-ready.png)

Flow UF-06 · US-06 · Backend: release.decide  
**Enter:** All required checks pass.  
**Leave:** Approve or Request changes.  
**Components:** ApprovalCard

**States and edge cases**
- Names the exact commit. A newer commit disables Approve with "Checks are out of date".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.8-01 | Approve | Click | Releases that commit (SC F6-1); spinner until recorded; cannot be pressed twice | Works |

### F3.9 Permission request in the thread
![F3.9](screens/F3-9-permission-ask.png)

Flow UF-04 · US-04 · Backend: None today  
**Enter:** An agent needs a permission.  
**Leave:** Approve, Deny.  
**Components:** PermissionCard

**States and edge cases**
- The agent waits; its status reads Needs you. The request also appears in Inbox.
- No answer: stays pending; never defaults to allow.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.9-01 | Approve | Click | Allows it for the stated run only | Works |
| IX-F3.9-02 | Deny | Click | Refuses; the check is recorded as a setup error | Works |

### F3.10 Permission allowed
![F3.10](screens/F3-10-permission-allowed.png)

Flow UF-04 · US-04 · Backend: —  
**Enter:** Approve.  
**Leave:** —  
**Components:** PermissionCard

**States and edge cases**
- One-line record of what was allowed.

### F3.11 Permission denied
![F3.11](screens/F3-11-permission-denied.png)

Flow UF-04 · US-04 · Backend: —  
**Enter:** Deny.  
**Leave:** —  
**Components:** PermissionCard

**States and edge cases**
- One-line record; the check stays a setup error, not a failure.

### F3.12 Failed check, repair under way
![F3.12](screens/F3-12-repairing.png)

Flow UF-05 · US-05 · Backend: repair.request  
**Enter:** A required check failed.  
**Leave:** Recheck.  
**Components:** GateBanner, RunBlock, SuggestionChips

**States and edge cases**
- Shows owner, attempt count and what escalates. Release disabled with the reason.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.12-01 | Suggestion chip | Click | Sends that question | Works |

### F3.13 Stopped
![F3.13](screens/F3-13-stopped.png)

Flow UF-04 · US-04 · Backend: run.get  
**Enter:** Stop.  
**Leave:** Resume.  
**Components:** RunBlock

**States and edge cases**
- Stopped work is not failed and not done. Uncommitted changes stay in each worktree.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.13-01 | Resume | Click | Continues from the last checkpoint | Works |

### F3.14 Composer: send to
![F3.14](screens/F3-14-mention-menu.png)

Flow UF-11 · US-09 · Backend: None today  
**Enter:** @ button, or type @.  
**Leave:** Choose, Esc, click outside.  
**Components:** DropdownMenu

**States and edge cases**
- Lists Session members with role; the chosen one is ticked.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.14-01 | @ button | Click | Opens the menu | Works |
| IX-F3.14-02 | Agent row | Click or Return | Puts @Name at the start of the draft, replacing any other | Works |
| IX-F3.14-03 | Menu backdrop or Esc | — | Closes; draft kept | Works |

### F3.15 Composer: model
![F3.15](screens/F3-15-model-menu.png)

Flow UF-04 · US-04 · Backend: runtime.status  
**Enter:** Model button.  
**Leave:** Choose, Esc.  
**Components:** DropdownMenu

**States and edge cases**
- Unavailable model: listed, disabled, with why. Applies to the next message.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.15-01 | Model button | Click | Opens the menu | Works |

### F3.16 Composer: effort
![F3.16](screens/F3-16-effort-menu.png)

Flow UF-04 · US-04 · Backend: not observable  
**Enter:** Effort button.  
**Leave:** Choose, Esc.  
**Components:** DropdownMenu

**States and edge cases**
- If the provider cannot report it, show what was requested.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.16-01 | Effort button | Click | Opens the menu | Works |

### F3.17 Composer: draft and attachment
![F3.17](screens/F3-17-attachments-draft.png)

Flow UF-11 · US-09 · Backend: artifact.put  
**Enter:** Type or attach.  
**Leave:** Send.  
**Components:** Composer, AttachmentChip

**States and edge cases**
- Grows to 8 lines then scrolls. Draft is kept per Session.
- File over 20 MB or unreadable: chip turns to error with reason.
- Send failed: draft and files stay, with Retry.
- Context meter: 41%, tooltip with tokens; "Not reported" when unknown.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F3.17-01 | Composer field | Type | Draft updates | Works |
| IX-F3.17-02 | Composer field | Return / Shift+Return | Sends / new line; ignored while composing with an input method | Works |
| IX-F3.17-03 | Attach | Click | Native file picker; chips appear | Works |
| IX-F3.17-04 | Drop files on composer | Drag from Finder | Attaches them | Spec only |
| IX-F3.17-05 | Attachment × | Click | Removes it | Works |
| IX-F3.17-06 | Send | Click | Sends; hidden and replaced by Stop while agents run and the draft is empty | Works |

### F3.18 Plan: step expanded
![F3.18](screens/F3-18-plan-step-open.png)

Flow UF-03 · US-03 · Backend: plan.get  
**Enter:** Click a step.  
**Leave:** Click again.  
**Components:** PlanStepper

**States and edge cases**
- Write scope in monospace.

### F3.19 Team: Conductor selected
![F3.19](screens/F3-19-team-conductor.png)

Flow UF-11 · US-04 · Backend: —  
**Enter:** Click the hub.  
**Leave:** —  
**Components:** AgentPanel

**States and edge cases**
- The Conductor has no write access, and says so.

### F3.20 Team: agent needs you
![F3.20](screens/F3-20-team-needs-you.png)

Flow UF-11 · US-04 · Backend: —  
**Enter:** An agent is blocked on you.  
**Leave:** Answer it.  
**Components:** AgentPanel

**States and edge cases**
- Attention colour plus the words "Needs you".

### F3.21 Session: learnings
![F3.21](screens/F3-21-session-learnings.png)

Flow UF-14 · US-10 · Backend: None  
**Enter:** Memory → Learnings.  
**Leave:** —  
**Components:** LearningCard

**States and edge cases**
- Only learnings from this Session.

### F3.22 Session: files
![F3.22](screens/F3-22-session-files.png)

Flow UF-14 · US-10 · Backend: artifact.list  
**Enter:** Memory → Files.  
**Leave:** A file.  
**Components:** FileRow

**States and edge cases**
- Documents this Session produced.


## F4 — Workbench

### F4.1 Workbench: specification
![F4.1](screens/F4-1-workbench-prd.png)

Flow UF-08 · US-03, US-09 · Backend: artifact.open  
**Enter:** Workbench, or any document link.  
**Leave:** Close, Esc.  
**Components:** Workbench, PanelTabs, DocumentViewer, CommentThread, FileTree

**States and edge cases**
- One panel: tabs (Work, Agents, open documents), document, file column.
- Width 340–760 px; maximise available. Below 420 px of document the file column collapses (spec, D-5).
- Loading: skeleton lines. Error: "Could not open" with Retry. Deleted file: says so, keeps the tab.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.1-01 | Work tab | Click | Activity list | Works |
| IX-F4.1-02 | Agents tab | Click | Agent runs | Works |
| IX-F4.1-03 | Document tab | Click / × | Shows / closes it; closing the last returns to Work | Works |
| IX-F4.1-04 | Show / hide files | Click | Toggles the file column | Works |
| IX-F4.1-05 | Maximise | Click | Panel fills the window; again restores | Works |
| IX-F4.1-06 | Close | Click or Esc | Closes the panel (Esc ignored while typing or with a menu open) | Works |
| IX-F4.1-07 | Divider | Drag | Resizes between 340 and 760 px | Works |
| IX-F4.1-08 | Divider | Focus, ← → | Resizes by 16 px | Spec only |
| IX-F4.1-09 | Panel | Change page or tab | Panel closes | Works |
| IX-F4.1-10 | Approved v1.2 / Draft v1.3 | Click draft | Shows the draft with changes marked | Drawn only |
| IX-F4.1-11 | Comment button on a section | Click | Opens the comment box (SC F4-16) | Works |
| IX-F4.1-12 | Worktree chip | Click | Shows that checkout's files | Works |
| IX-F4.1-13 | Folder / file | Click | Expands / opens | Works |

### F4.2 Workbench: diff
![F4.2](screens/F4-2-workbench-code.png)

Flow UF-08 · US-05 · Backend: diff query missing  
**Enter:** A file or commit link.  
**Leave:** Close.  
**Components:** DiffViewer, FileTree

**States and edge cases**
- Header: path, +/- counts, commit. Added and removed lines have +/- marks as well as colour.
- Binary or over 5,000 lines: summary with "Open in editor".

### F4.3 Workbench: Test Bench
![F4.3](screens/F4-3-workbench-qa.png)

Flow UF-16 · US-05 · Backend: verification.run (fixtures only)  
**Enter:** QA document.  
**Leave:** A case.  
**Components:** TestBench, FilterGroup

**States and edge cases**
- Counts: Passed, Failed, Not run. Frozen cases cannot be removed. Running: per-case spinner and overall progress; Run disabled.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.3-01 | Run the bench | Click | Runs all cases | Works |
| IX-F4.3-02 | Count tile | Click | Filters by result; again clears | Works |
| IX-F4.3-03 | Filter chip | Click | Filters | Works |
| IX-F4.3-04 | Case | Click or Space | Expands (SC F4-4) | Works |

### F4.4 Test Bench: case open
![F4.4](screens/F4-4-qa-case-open.png)

Flow UF-16 · US-05 · Backend: verification.history  
**Enter:** Click a case.  
**Leave:** Click again.  
**Components:** TestCaseRow

**States and edge cases**
- Steps, expected, received, location, receipt, owner.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.4-01 | Run this case | Click | Reruns it and writes a new receipt | Works |
| IX-F4.4-02 | Receipt | Click | Opens it | Works |

### F4.5 Workbench: browser
![F4.5](screens/F4-5-workbench-browser.png)

Flow UF-13 · US-09 · Backend: None (B6)  
**Enter:** Browser document.  
**Leave:** Close.  
**Components:** BrowserPane

**States and edge cases**
- Sandboxed view with no access to Pods or your files. Server down: "Nothing is running at this address" with Retry. Links outside localhost open in your browser.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.5-01 | Back | Click | Previous page | Drawn only |
| IX-F4.5-02 | Reload | Click | Reloads | Drawn only |
| IX-F4.5-03 | Reset test data | Click | Confirm, then reset the disposable data | Drawn only |

### F4.6 Workbench: what happened
![F4.6](screens/F4-6-workbench-work.png)

Flow UF-08 · US-07 · Backend: event.list  
**Enter:** Work tab.  
**Leave:** A row.  
**Components:** ActivityList

**States and edge cases**
- Newest first. Empty: "Nothing has happened yet".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.6-01 | Activity row | Click | Opens its document | Works |
| IX-F4.6-02 | Files row | Click | Opens changes | Works |

### F4.7 Workbench: feedback
![F4.7](screens/F4-7-workbench-feedback.png)

Flow UF-11 · US-09 · Backend: feedback.open, feedback.close  
**Enter:** Feedback document.  
**Leave:** New capture.  
**Components:** FeedbackList

**States and edge cases**
- Each: recipient, anchor, text, state. Empty: "No annotations yet".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.7-01 | New capture | Click | Captures the preview to annotate | Drawn only |

### F4.8 Workbench: evidence receipt
![F4.8](screens/F4-8-receipt.png)

Flow UF-05 · US-05 · Backend: artifact.open, verification.history  
**Enter:** Receipt link or check ID.  
**Leave:** Open trace.  
**Components:** ReceiptView

**States and edge cases**
- Shows result, expected, actual, command, commit, contract revision, verifier, attempt, capture. Missing capture: says why.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.8-01 | Open trace | Click | Opens the terminal log | Works |

### F4.9 Workbench: contract
![F4.9](screens/F4-9-contract.png)

Flow UF-03 · US-03 · Backend: acceptance.get, acceptance.decide  
**Enter:** Open the exact revision.  
**Leave:** Approve, Request changes.  
**Components:** ContractView

**States and edge cases**
- Shows revision, write scope per writer, required checks. Approval binds to this revision only.
- Superseded revision: Approve disabled with a link to the latest.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.9-01 | Approve v2 | Click | Records approval of this revision and digest | Drawn only |
| IX-F4.9-02 | Request changes | Click | Opens Plan with a note to the owner | Works |

### F4.10 Workbench: terminal log
![F4.10](screens/F4-10-terminal.png)

Flow UF-08 · US-05 · Backend: verification.events  
**Enter:** Open trace.  
**Leave:** Close.  
**Components:** LogView

**States and edge cases**
- Read-only. Monospace, selectable, ⌘F searches within. Secrets redacted before storage.

### F4.11 Workbench: stored capture
![F4.11](screens/F4-11-preview-capture.png)

Flow UF-13 · US-09 · Backend: None (B6)  
**Enter:** A capture link.  
**Leave:** Close.  
**Components:** CaptureView

**States and edge cases**
- Banner: stored capture, not a running app. Shows address, time, viewport, commit.

### F4.12 Workbench: nothing open
![F4.12](screens/F4-12-nothing-open.png)

Flow UF-08 · US-07 · Backend: —  
**Enter:** Panel with no document.  
**Leave:** Open something.  
**Components:** EmptyState

**States and edge cases**
- Explains how documents get here.

### F4.13 Workbench: agent runs
![F4.13](screens/F4-13-agents-runs.png)

Flow UF-04 · US-04 · Backend: run.get  
**Enter:** Agents tab.  
**Leave:** An agent.  
**Components:** RunList

**States and edge cases**
- Grouped: Needs you, Working, Waiting, Done.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.13-01 | Agent row | Click | Opens its run | Works |

### F4.14 Workbench: one agent's run
![F4.14](screens/F4-14-agent-run-detail.png)

Flow UF-04 · US-04 · Backend: events (missing)  
**Enter:** Click an agent.  
**Leave:** All agents.  
**Components:** RunFeed, StatusFooter

**States and edge cases**
- States: Starting, Working, Waiting, Needs you, Failed, Stopped, Done. Footer actions match the state: Allow / Don’t allow, Review and approve, Try again, Resume, Message.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.14-01 | All agents | Click | Back to the list | Works |
| IX-F4.14-02 | Step group | Click | Expands thought and calls | Works |
| IX-F4.14-03 | Footer action | Click | As labelled | Works |

### F4.15 Workbench: run needs you
![F4.15](screens/F4-15-agent-run-needs-you.png)

Flow UF-04 · US-04 · Backend: —  
**Enter:** Agent is blocked.  
**Leave:** Allow or not.  
**Components:** StatusFooter

**States and edge cases**
- The question and both answers stay pinned at the bottom.

### F4.16 Comment on a section
![F4.16](screens/F4-16-comment-box.png)

Flow UF-11 · US-09 · Backend: feedback.open  
**Enter:** Comment button on a block.  
**Leave:** Send, Cancel.  
**Components:** CommentComposer, AgentPicker

**States and edge cases**
- Default recipient: the block's owner. Note: changing an approved criterion needs a contract revision.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.16-01 | Agent face | Click | Addresses the comment to that agent | Works |
| IX-F4.16-02 | Comment field | Type | Draft | Works |
| IX-F4.16-03 | Send to conversation | Click | Adds the thread under the block and a quoted message in the conversation; blank does nothing | Works |
| IX-F4.16-04 | Cancel | Click or Esc | Closes; draft discarded | Works |

### F4.17 Workbench: files hidden
![F4.17](screens/F4-17-files-hidden.png)

Flow UF-08 · US-07 · Backend: —  
**Enter:** Hide files.  
**Leave:** Show files.  
**Components:** Workbench

**States and edge cases**
- Document takes the width.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F4.17-01 | Hide files × in the column | Click | Same as the header toggle | Works |

### F4.18 Workbench: maximised
![F4.18](screens/F4-18-maximised.png)

Flow UF-08 · US-07 · Backend: —  
**Enter:** Maximise.  
**Leave:** Restore.  
**Components:** Workbench

**States and edge cases**
- Restore returns the earlier width.


## F5 — Agents, skills, tools

### F5.1 Agents roster
![F5.1](screens/F5-1-agents.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** Agents from Home or New menu.  
**Leave:** An agent, a tab, New agent.  
**Components:** Tabs, AgentCard

**States and edge cases**
- Cards by default; list and table layouts exist in the prototype's logic without a visible switch (gap G-04).

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.1-01 | Agents / Skills / Tools tab | Click | Switches library | Works |
| IX-F5.1-02 | New agent / New skill / New tool | Click | New agent page; new skill and tool are not designed | Works |
| IX-F5.1-03 | Agent card | Click | Agent page | Works |
| IX-F5.1-04 | Agents breadcrumb | Click | Roster | Works |
| IX-F5.1-05 | Layout choice | Click | Cards, list, table | Spec only |

### F5.2 Agent page
![F5.2](screens/F5-2-agent.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** An agent.  
**Leave:** Edit, a skill, its Session.  
**Components:** ProfileColumns, StatTile, BarChart

**States and edge cases**
- Purpose, can and cannot, performance, subagents, skills; right column: now, tools, model, write scope. No data: "Not enough runs yet".

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.2-01 | Edit | Click | Edit mode (SC F5-3) | Works |
| IX-F5.2-02 | Open its Session | Click | Opens it | Works |
| IX-F5.2-03 | Skill row | Click | Skill page | Spec only |

### F5.3 Agent page: editing
![F5.3](screens/F5-3-agent-edit.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** Edit.  
**Leave:** Save, Cancel.  
**Components:** Textarea, Select, Input

**States and edge cases**
- Widening write scope does not change Sessions already approved. Unsaved: warn on leaving. Invalid path pattern: message under the field.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.3-01 | Save | Click | Saves and records who changed what | Spec only |
| IX-F5.3-02 | Cancel | Click or Esc | Discards | Works |

### F5.4 Skills library
![F5.4](screens/F5-4-skills.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** Skills tab.  
**Leave:** A skill.  
**Components:** ListRow

**States and edge cases**
- Row: name, what it does, runs, who holds it.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.4-01 | Skill row | Click | Skill page | Works |

### F5.5 Skill page
![F5.5](screens/F5-5-skill.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** A skill.  
**Leave:** Holder, Edit.  
**Components:** ProfileColumns, BarChart

**States and edge cases**
- Full instruction text, usage, history.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.5-01 | Edit | Click | Edit the text; saving makes a new version | Drawn only |
| IX-F5.5-02 | Holder | Click | Agent page | Works |

### F5.6 New agent
![F5.6](screens/F5-6-new-agent.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** New agent.  
**Leave:** Create, Cancel.  
**Components:** ColorPicker, ShapePicker, Select, SegmentedControl

**States and edge cases**
- Role presets fill the form. Read-only agents get a read-only scope. Name blank or taken: Create disabled with reason.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.6-01 | Colour | Click | Changes the creature colour | Works |
| IX-F5.6-02 | Shape | Click | Changes the creature | Works |
| IX-F5.6-03 | Shuffle | Click | Random colour and shape | Works |
| IX-F5.6-04 | Writes files / Read-only | Click | Sets access | Works |
| IX-F5.6-05 | Role preset | Click | Fills the form | Works |
| IX-F5.6-06 | Create agent | Click | Creates and returns to the roster (prototype only returns) | Spec only |
| IX-F5.6-07 | Cancel | Click | Roster, nothing saved | Works |

### F5.7 Tools library
![F5.7](screens/F5-7-tools.png)

Flow UF-15 · US-10 · Backend: None  
**Enter:** Tools tab.  
**Leave:** A tool.  
**Components:** ListRow

**States and edge cases**
- Same row pattern; detail reuses the Skill page.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F5.7-01 | Expandable row | Click | Expands | Spec only |


## F6 — Release and oversight

### F6.1 Released
![F6.1](screens/F6-1-released.png)

Flow UF-06 · US-06 · Backend: release.decide  
**Enter:** Approve.  
**Leave:** Memory, Run history.  
**Components:** ReleaseCard

**States and edge cases**
- Records commit and approver. No further release actions.

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F6.1-01 | Review the lesson | Click | Learnings | Works |
| IX-F6.1-02 | Run history | Click | Runs | Works |

### F6.2 Inbox
![F6.2](screens/F6-2-inbox.png)

Flow UF-10 · US-08 · Backend: None (B5-04)  
**Enter:** Inbox.  
**Leave:** An item.  
**Components:** InboxItem

**States and edge cases**
- Only decisions, conflicts and exceptions. Empty: "Nothing needs you". A new item raises a macOS notification and a Dock badge (spec).

| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-F6.2-01 | Item action | Click | Opens the exact place to decide | Works |

### F6.3 Workspace runs
![F6.3](screens/F6-3-runs.png)

Flow UF-12 · US-07 · Backend: run.get, event.list  
**Enter:** Runs.  
**Leave:** —  
**Components:** RunCard, EventLog

**States and edge cases**
- As F2-12, across projects.

### F6.4 Settings
![F6.4](screens/F6-4-settings.png)

Flow UF-12 · US-07 · Backend: runtime.status  
**Enter:** ⌘, or Settings.  
**Leave:** —  
**Components:** DefinitionList

**States and edge cases**
- Never shows a secret. Sign-in shows only what the provider tool reports. Paths open in Finder.

### F6.5 Home after creating a project
![F6.5](screens/F6-5-home-updates-empty-project.png)

Flow UF-01 · US-01 · Backend: project.register  
**Enter:** Create project.  
**Leave:** Open it.  
**Components:** ProjectCard

**States and edge cases**
- New card reads "No sessions yet" (or the purpose).

### Shared interactions without their own screenshot
| ID | Control | Action | Result | Prototype |
| --- | --- | --- | --- | --- |
| IX-X-01 | Task document: Move to | Click To do / In progress / Fixed | Moves the task; progress steps appear for In progress | Works |
| IX-X-02 | Task document: Open the session / See the evidence | Click | Opens them | Works |
| IX-X-03 | Team map: Pause motion | Click | Stops or restarts the animation | Spec only |
| IX-X-04 | Composer backdrop | Click outside a menu | Closes the menu | Works |

## 8. Gaps: not designed yet
| ID | Gap |
| --- | --- |
| G-01 | Workbench **Compare** and **Design** modes from your spec are not in the current prototype. |
| G-02 | No screens for new skill, new tool, or skill editing. |
| G-03 | The New Session dialog exists but nothing visible opens it. |
| G-04 | Agent list and table layouts exist in code with no switch. |
| G-05 | First-run provider sign-in check, and "provider not installed", are not drawn. |
| G-06 | Delete or remove project, rename or close a Session: no design. |
| G-07 | Loading, error and offline states are specified in words (GS-01 to GS-05) but not drawn. |

## 9. Decisions and rejected ideas
| Status | Decision |
| --- | --- |
| Approved by you | Dark only, no teal accent. One desktop size, MacBook 13-inch. Mind Garden icons for projects, chats, agents. No Lucide. Mac desktop app. UI word is "Session". One right panel with files beside the document. Center-aligned agent and skill pages. |
| Rejected by you | Project overview as the front page; separate plan-card styling you called ugly; extra screen sizes; a second pane for files. |
| Open | D-1 to D-10 in EXECUTION.md. |
