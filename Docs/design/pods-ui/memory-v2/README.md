# Memory V2 screens — proposed, awaiting approval

Drawn 2026-12-31 (UIR-15, design step). Nothing here is implemented. The content in every image is sample data.

Placement follows the direction of 2026-12-31: Memory V2 appears **only inside the Memory tab of a project and of a Session**. No new page, Session tab, sidebar entry or side pane. Visual rules are those of [DESIGN.md](../DESIGN.md); the memory screens F2-7/13/14 and F3-5/21/22 stay as approved.

Each image exists at 1440×900 and, as `@1280x800`, at the minimum size. They are rendered from [memory-v2.html](memory-v2.html) (`#mv1` … `#mv8`).

Open that file in a browser to click through the pages: the bar at the bottom lists all eight, and section tabs, rows and buttons move between them. It is a mock: nothing is saved. In Learnings, every fact and learning is one sentence with its kind and source (user direction 2026-12-31); the `MV-4` image predates that change.

## Where it lives

| Memory tab of | Sections                                                        |
| ------------- | --------------------------------------------------------------- |
| Project       | Files · Learnings · Instructions · **Map**                      |
| Session       | Files · Learnings · Instructions · **Map** · **Sent to agents** |

Map has one selector for what to list: Places, Routes, Journeys, Traps, Findings, Decisions, History. Details open in the existing Workbench.

## Screens

| ID   | Image                                                      | What it is                                                                           | Backend                                                         |
| ---- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| MV-1 | [Project map](screens/MV-1-project-map.png)                | Files grouped by folder, with what is saved about each and what needs rechecking     | `atlas.snapshot`, `atlas.search`, `atlas.freshness`             |
| MV-2 | [A place](screens/MV-2-project-place.png)                  | One file: what imports it, what it imports, saved routes and traps, declared names   | `atlas.neighbourhood`                                           |
| MV-3 | [A route](screens/MV-3-project-route.png)                  | Steps, traps, failed leads, checks, unknowns, and why it needs rechecking            | `atlas.entry`, `atlas.revise`, `memory.revoke`, `memory.forget` |
| MV-4 | [A finding](screens/MV-4-project-finding.png)              | An agent's finding waiting in Learnings, with Keep and Dismiss                       | `atlas.entry`, `memory.decide`                                  |
| MV-5 | [Session map](screens/MV-5-session-map.png)                | The same map, marking what this Session's agents were given                          | `context.delivery.list`                                         |
| MV-6 | [Sent to agents](screens/MV-6-session-sent.png)            | Per run: what was sent, what was left out and why, what the agent said it used       | `context.delivery.list`, `memory.get`                           |
| MV-7 | [States](screens/MV-7-states.png)                          | No map, loading, no saved knowledge, build failed, backend stopped, forgotten source | —                                                               |
| MV-8 | [New or revised route](screens/MV-8-project-new-route.png) | The form for a route, journey, trap or finding                                       | `atlas.propose`, `atlas.revise`                                 |

## Interactions

| ID       | Control                   | Result                                                                         |
| -------- | ------------------------- | ------------------------------------------------------------------------------ |
| IX-MV-01 | Section                   | Switches; search text and selection are kept                                   |
| IX-MV-02 | List selector             | Changes what the list holds                                                    |
| IX-MV-03 | Search                    | Filters on Return; blank lists everything                                      |
| IX-MV-04 | Row                       | Click or Return opens it in the Workbench; Esc closes and returns focus        |
| IX-MV-05 | Build map / Rebuild       | Re-reads the code. Starts no agent. Does not recheck saved notes               |
| IX-MV-06 | Save a route or trap here | Opens MV-8 with the file filled in                                             |
| IX-MV-07 | Save for review           | Creates a candidate under "Waiting for you"; agents do not get it yet          |
| IX-MV-08 | Review                    | Opens the candidate as MV-3 with **Approve** and **Reject** in place of Revise |
| IX-MV-09 | Keep / Dismiss            | Approves or rejects. There is no Undo, because the backend has none            |
| IX-MV-10 | Revise route              | Opens MV-8 filled in; the result waits for approval again                      |
| IX-MV-11 | Revoke                    | Stops it being sent. The record stays                                          |
| IX-MV-12 | Forget…                   | Confirm dialog with a reason; removes the text for good                        |
| IX-MV-13 | Run row                   | Expands what that run was given                                                |

Rows and buttons take the 2 px focus ring; hover raises the surface one step; buttons drawn at 28 px get a 40 px hit area. Loading shows skeleton rows after 150 ms. Long lists page at 50 with "Show more" (the map search returns at most 50).

## Left out on purpose

The backend does not record these, so the screens do not show them:

- Calls, data access and runtime behaviour. Only imports are read from code.
- "Feature regions" with written responsibilities (the Memory V2 UI note's first screen). Places are grouped by folder.
- Adding a route to a task. There is no command for it.
- Which branch or commit the map was read from, and whether knowledge helped an outcome.

Journeys, Traps, Findings, Decisions and History reuse the list in MV-3; History lists withdrawn records without their text.

## Before implementation

- Approve or change: the two new sections, the folder-grouped list with a small import diagram (not a whole-project graph), and reviewing findings inside Learnings (no separate Activity section).
- Agent marks are placeholders. The Mind Garden creature art is not in the repository (DESIGN.md decision D-7).
- To confirm while wiring: a memory record names the run a finding came from, as MV-4 shows.
