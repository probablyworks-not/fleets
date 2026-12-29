# Pods — design handoff

27 December 2026 · Dark desktop design system and clickable prototype
Canvas: https://claude.ai/artifact/XNqrW3b6GD929vn9WDvzUU

Five artboards: **Prototype 1440×900** (interactive — press Play), **Prototype at 1280×800 with the workbench open**, **Foundations**, **Components**, **State inventory**.
All data is simulated. No network calls, no agent execution, no provider auth, no file writes.

---

## 1. Direction

**"Instrument panel."** A calm graphite workbench where depth comes from four flat surfaces and one hairline, never from shadow, gradient or glass. The product's claim is *evidence*, so the design's job is to make ownership, continuity and proof legible at a glance and to refuse to overstate any of them. The one memorable element is the **gate ribbon** — five lifecycle segments under every Sesh title that only turn green when a receipt exists.

Three rules the whole system obeys:

1. **A colour never carries a state alone.** Every state is a fixed hue + a fixed Lucide icon + a fixed word.
2. **An agent's activity is never drawn in a verification colour.** "Working" is blue; "Verified" is green and requires a receipt.
3. **Unknown is shown as unknown.** No invented percentages, no quota meters the provider did not report, no progress bars standing in for a checklist count.

---

## 2. Implementation stack

| Layer | Choice | Why |
|---|---|---|
| App shell | T3 Code | Project/thread navigation, composer, terminal, checkout, diffs, approval inbox already exist. Pods adds the orchestration layer on top, not a second app. |
| Component behaviour | **Base UI** (`@base-ui/react`) | Unstyled, accessible primitives from the MUI team; shadcn/ui now initialises new items on Base UI and ships both flavours. Smaller surface than Radix, active roadmap. |
| Component source | **shadcn/ui**, Base UI flavour | Copy-in components we own and restyle. `npx shadcn create` → pick Base UI. |
| Icons | **Lucide** (`lucide-react`) | 24-grid, 2px stroke, round caps. The prototype's inline `<path d>` values are the real Lucide geometry, so each swaps 1:1 for the component. ISC licence. |
| Type | Inter (UI) + IBM Plex Mono (identifiers) | Neutral, dense, excellent at 10.5–13px. |
| CSS | Tailwind v4 `@theme` + CSS variables | Tokens below are written as shadcn slot names, so they drop into `globals.css` unchanged. |

### Base UI primitive → Pods component

| Pods component | Primitive | Pods-specific work |
|---|---|---|
| Sesh tab bar | `Tabs` | Count badge bound to failing checks |
| Workbench tabs | `Tabs` + `ScrollArea` | Per-Sesh tab set, neighbour-on-close, pointer-drag resize |
| Routing proposal | `Field`, `Separator` + shadcn Card/Button | Scope match, contract impact, editable goal |
| State badge | shadcn `Badge` | Fixed icon+word per state; eight distinct check results |
| Composer | `Field` + `Menu` + `Toolbar` | Role-level model policy, not a per-reply picker |
| Project switcher | `Menu` / `Combobox` | Local checkout + branch inside the row |
| Permission / release dialogs | `AlertDialog` | Bound to an exact artifact revision |
| Agent presence | `Tooltip` | Presence is never a verification claim |
| **Gate ribbon** | — | Pods original |
| **Evidence receipt** | `Collapsible` + table | Pods original |
| **Handoff receipt** | `Collapsible` | Pods original |
| **Check table** | shadcn `Table` | Eight result states, receipt drill-down |

---

## 3. Tokens

### Surfaces and neutrals (dark, the only theme for v1)

```css
--sidebar:          #101216;  /* left rail, title bar — the darkest plane  */
--background:       #15171B;  /* centre working surface, composer          */
--card:             #1B1E24;  /* workbench pane, cards, proposals          */
--popover:          #1B1E24;
--surface-sunken:   #0C0E11;  /* receipts, logs, inputs, inset lists       */
--muted / --accent: #20242B;  /* hover fill                                */
--border:           #2B3039;
--border-subtle:    #232830;  /* inside a card                             */
--border-strong:    #3A414D;  /* avatar rings, dashed evidence frames      */
--foreground:       #E6E8EC;  /* 13.4:1 on background                      */
--foreground-2:     #B4BBC6;  /*  8.1:1 — body copy, table cells           */
--muted-foreground: #9AA2AF;  /*  7.0:1 — metadata, 10.5px labels          */
--input:            #0C0E11;
--ring:             #8E9CF0;
--radius: 8px;  --radius-sm: 6px;  --radius-xs: 4px;
```

### Brand and state

```css
--brand:      #8E9CF0;  /* selection, links, focus, active tab — 7.0:1   */
--primary:    #5260CF;  /* the one filled button — white text 4.7:1      */

--state-pass: #6FCF97;  --state-pass-bg: #15241C;  /* check  · Verified  */
--state-run:  #78B4F0;  --state-run-bg:  #152231;  /* loader · Working   */
--state-attn: #E2A33C;  --state-attn-bg: #241D11;  /* triangle-alert · Needs you */
--state-fail: #EE7F86;  --state-fail-bg: #2A1518;  /* x      · Failed    */
--state-idle: #9AA2AF;  --state-idle-bg: #1E222A;  /* circle · Queued    */
                                                    /* circle-help · Unknown */
```

Every value above passes WCAG AA for normal text on its own surface. The muted grey passes at 7.0:1 even at 10.5px. Pairs that must be told apart differ in lightness as well as hue.

### Type and space

| Role | Size / weight / tracking |
|---|---|
| Screen title | 19 / 600 / −1.5% |
| Section heading | 15 / 600 / −1% |
| Body, conversation | 13 / 400 / 1.5 line-height |
| Metadata | 11.5 / 400 |
| Micro label | 10.5 / 600 / +7% uppercase |
| Mono | 11.5, IBM Plex Mono |

Monospace is reserved: paths, commit SHAs, check IDs, identifiers, commands, model strings. **If it can be pasted into a terminal or a search box it is mono; if it is a sentence it is not.**

Spacing 4 / 8 / 12 / 16 / 24. Control heights 20 (badge) / 24 (sm) / 28 (default). Rows 30–34px — this is a pointer-first desktop tool and density is what keeps a long Sesh readable; 44px targets are a concern for the later mobile client, not here.

### Layout

| Region | Width |
|---|---|
| Sidebar | 248 min, 320 max, `flex: 1 1 248px` |
| Centre | fluid, `flex: 999 1 560px`, content capped at **820px** reading measure |
| Workbench | 340–760, pointer-drag, default 460, closed until something is opened |

Three regions, never four. Each scrolls independently; the title bar, Sesh header and composer never scroll away. At 1280×800 with the workbench open the centre holds ~584px — proven on the Dense artboard. Below ~810px total the sidebar wraps above the content rather than clipping.

---

## 4. Interaction specifications

**Workbench tabs.** Opening a file already open focuses its tab rather than duplicating it. Closing the active tab selects its left neighbour. Collapsing the pane keeps the tab set; reopening restores it. The tab set is stored **per Sesh**, so returning to a Sesh restores what you had open. The bar scrolls horizontally and labels truncate; it never wraps to two rows. The pane resizes by pointer-drag on a 7px grip with `setPointerCapture`, clamped 340–760.

**Routing.** A goal sent to the Conductor produces an inline proposal — never a modal or a wizard — carrying the matched Sesh, why it matched (shared write scope), the effect on the approved contract, and the goal text in an editable field. Two actions: *Add to Sesh* / *Create a new Sesh instead*. If scope would widen, the card says reapproval is required before anything runs. If a new Sesh would write paths an active Sesh owns, the card shows a **conflict** and offers to queue behind it. The Conductor does not ask a routing question when the match is unambiguous.

**Approval.** Specification approval and release approval are different gates with different cards. Both bind to an exact revision: approving `TASK-CONTRACT.md v2` approves v2, and a later revision invalidates the approval **only for the scope it changed** — the State inventory board shows this as three areas still approved, one invalidated. Approval is never granted by an agent reporting success.

**The check loop.** Failed → routed to the agent that owns the changed file, with the receipt attached → one repair attempt → reverify on the **merged candidate**, not the writer's branch. Two failures escalate to the user with both receipts side by side; Pods does not retry a third time. The prototype's *Advance the simulation: re-verify* button walks this deterministically.

**Composer.** No per-message model picker. Provider and effort are role policy, shown in the composer as a single line and changed in Sesh settings. *Stop* appears whenever an agent in that Sesh is running and stops that Sesh only.

**Collapsing.** Repetitive system events (worktree creation, lease acquisition, contract freeze) collapse behind one reveal that states the count and the kinds. Agent-to-agent dialogue collapses behind a line naming the participants, the message count and the outcome. Long tool output expands rather than defaulting to a raw transcript.

**Accessibility.** Real `<button>`, `<a href>`, `<input>` + `<label>` everywhere, including in static artboards. Icon-only buttons carry `aria-label`. The gate ribbon carries an `aria-label` summarising the whole lifecycle, since the bars alone are not readable. Tabs use `aria-selected`, nav uses `aria-current`, collapsibles use `aria-expanded`. Focus ring is `2px var(--ring)` at `2px` offset. CSS transitions end under `prefers-reduced-motion: reduce`. Nothing pulses.

---

## 5. Screen and state inventory

| Screen | Entry | Exit |
|---|---|---|
| Projects | App launch, *All projects* | Open a project → Conductor |
| Project Conductor | Open a project, sidebar *Conductor* | Send a goal → routing proposal → Sesh; sidebar → Sesh |
| Sesh · Conversation | Sidebar, routing receipt, Inbox | Tabs; attachment → workbench |
| Sesh · Plan | Tab | Task detail → workbench file |
| Sesh · Team | Tab | Message an agent, inspect handoff |
| Sesh · Artifacts | Tab | Any row → workbench tab |
| Sesh · Checks | Tab, failing-check badge | Check ID → receipt in workbench; release gate → approval |
| Sesh · Settings | Tab | — |
| Workbench | Any artifact, receipt, diff or check opened from the centre | Close tab, collapse pane (tab set survives) |
| Inbox | Sidebar footer, badge | Jumps straight to the Sesh *and the exact artifact* |
| Runs | Sidebar footer | Pause / cancel / inspect event history |
| Memory | Sidebar footer, post-release prompt | Lesson detail, approve a trial |
| Settings | Sidebar footer | — |

### The ten states that must exist (State inventory artboard)

1. **Empty project** — one concrete starting prompt that fits the repository. No template grid, no tour.
2. **Routing conflict** — overlapping write scope; queue behind, or fold the goal into the existing Sesh.
3. **Reapproval required** — contract v2 → v3 invalidates one of four areas; the other three stand and work continues in them.
4. **Blocked on permission** — a scoped, expiring grant the user makes explicitly. Nothing is granted automatically.
5. **Released and archived** — receipts sealed to the commit, docs written, one candidate lesson proposed (unapproved).
6. **Check failed** — expected vs actual, commit, attempt number, routed to the owner. Gate reads *blocked*, not *pending*.
7. **Escalation** — repair budget spent; both attempts and receipts arrive together.
8. **Stale evidence** — a file changed after a receipt was written; affected passes are marked stale, never shown as passes, and the gate stays shut.
9. **Preview disconnected** — a stored capture with its commit and viewport, never implying a live app.
10. **Provider limits unknown** — no meter, no percentage, no dollars. A quota pause pauses; it never switches billing mode or routes around a limit.

### Check result taxonomy (all eight render in the Checks tab)

`Passed` · `Failed` · `Not run` · `Preexisting` (fails on base too — not a regression) · `Setup error` (test profile lacks a permission) · `Unknown` (runner exited without a receipt) · plus `Blocked` and `Waived` (versioned, attributed).

A receipt binds: contract revision · candidate commit · environment identity · command · result · verifier · attempt · timestamp · stored artifact.

---

## 6. What changed from the supplied HTML

| Supplied | Now | Why |
|---|---|---|
| Light sage/paper palette | Original dark graphite system | Brief asks for a dark all-day workspace with its own identity |
| `progress: 45%` on every Sesh card | `4 of 7 tasks verified`, `5 of 5 required checks pass` | An invented percentage is the exact dishonesty the product exists to remove |
| Card-grid workspace home | Compact row lists | Fewer boxes, more information per screen; matches a native workspace |
| Approval in a generic modal | Pinned decision in the timeline + approval bound to the revision in the workbench | You approve *a version*, not an idea |
| `Plan` / `Team` in a right rail **and** as centre tabs | Centre tabs only; the right pane is artifacts and tools exclusively | Brief forbids the duplication; it also wastes the pane |
| Generic "Sample pass" check rows | Eight result states, each with receipt identity | Preexisting ≠ setup error ≠ unknown ≠ fail |
| No agent-to-agent exchange | Collapsed dialogue + handoff receipts with owner and artifact version | The collaboration was invisible |
| Fabricated quota meters (18% / 32%) | "Usage and limits — not reported" | Never invent provider telemetry |
| Ad-hoc glyphs | Lucide geometry, named by export | Direct swap for `lucide-react` |
| Hand-rolled CSS names | shadcn/ui token slots | Drops into `globals.css`; Base UI behaviour underneath |

## 7. From the references

**Taken from T3 Code:** the native workspace shell; two-line rows carrying project, branch and relative time; a compact composer with attachment and a stop control; the workspace popover holding branch, changes and *Open in editor*; a settled/completed group collapsed at the bottom; global utilities as an unobtrusive sidebar footer.

**Taken from Friday (concepts, not appearance):** named agents with role and status lines; a handoff receipt row showing from → to, what was handed over and whether it was accepted; an inline team block in the conversation rather than a permanent rail; collapsed tool steps; and — the single most important borrowing — the **"Done · unverified"** distinction, which Pods hardens into a rule: an agent's self-report never colours a verification state.

**Deliberately rejected:** Friday's branded graphics, mascot avatars and colour language; a separate global task board (a one-line fix must not open a company); a permanently occupied right rail; per-reply model pickers; agent-avatar dashboards and any "virtual office" framing; progress percentages; a compulsory home dashboard; a second conversation selector.

---

## 8. Assumptions and open questions

Made and documented, not asked:

- **Sesh names are user-visible strings, not slugs.** The sidebar truncates at one line.
- **Agents are workspace-level identities assigned per Sesh.** Roles may be reused, combined or skipped; the prototype's seven-role team is the Feature template, not a minimum.
- **Model strings are shown as `provider · model · effort`** and treated as reported data, blank when unknown.
- **The workbench never writes.** Every local file change is an explicit, permitted action elsewhere.
- **One theme.** A light theme is possible — the tokens are slot-named — but is not designed and should not be assumed.
- **The Conductor is a role, not a persona.** It has a monogram and no name, so it never reads as an eighth teammate.

Still open, and worth deciding before build:

1. **Sesh archive policy** — how long completed Seshes stay in the sidebar before moving to search only.
2. **Multi-project Seshes** — the IA assumes one project per Sesh. Cross-repo work would need a second nesting level.
3. **Waiver UX** — a versioned waiver is referenced in Checks but not designed. It needs an author, a reason, a scope and an expiry.
4. **Inbox grouping** — currently flat across projects; may need grouping once more than ~15 items are typical.
5. **Keyboard map** — ⌘K search is drawn; the full shortcut set (Sesh switching, tab cycling, workbench toggle) is not yet specified.
6. **Terminal in the workbench** — shown as a read-only run log. Whether it becomes interactive depends on what T3 exposes.

Nothing here claims that agent orchestration, provider auth, tests or T3 integration are implemented. The CTO blueprint's architecture remains a proposal pending the integration spike.
