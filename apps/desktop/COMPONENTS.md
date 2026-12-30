# UI-0 component catalogue — implementation map

Design authority: `Docs/design/pods-ui/DESIGN.md` §3–6. Current candidate uses Base UI, shadcn Tailwind utilities and seven reviewed base-nova registry-derived adapters in `components/ui/registry.tsx` (button/input/textarea/card/skeleton/table/collapsible). Source acquisition of 21 items succeeded in the user terminal and SHA256 snapshots are recorded in `src/theme/source-manifest.json`; remaining adoption and revision provenance review are outstanding. Existing Pods styles and custom icons remain authoritative. No new dependencies in this checkpoint. All examples are local-only; none is product state or verified QA.

| Design IDs   | Owned module                  | Current implementation                                                                 | Remaining                                                                                              |
| ------------ | ----------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| CMP-01       | primitives.tsx                | 4 variants, 3 sizes, icon tooltip, disabled and width-preserving loading               | native focus, hover, active, motion QA                                                                 |
| CMP-02/03    | forms.tsx                     | reusable labeled input, search, textarea, errors, disabled and Base UI select          | keyboard/VoiceOver QA                                                                                  |
| CMP-04/05    | overlays.tsx                  | selectable radio/actions, disabled item, controlled dialog, local submit/error/dismiss | focus trap/return, pending keyboard QA                                                                 |
| CMP-06/08/15 | navigation.tsx                | tabs and counts, closable panel tabs, segmented control, disclosure                    | native close/focus/keyboard, all visual states                                                         |
| CMP-07       | surfaces.tsx                  | static/selectable card, one button for interactive card                                | composed NavCard/ProjectCard/StatTile variants in owning phases                                        |
| CMP-09       | forms.tsx                     | controlled check/switch, named checkbox list, disabled choice                          | native keyboard/VoiceOver and pointer QA                                                               |
| CMP-10/11    | primitives.tsx / overlays.tsx | tooltip, reference preview, info/error/8s local undo toast                             | visual/keyboard and reduced-motion QA                                                                  |
| CMP-12/13    | surfaces.tsx                  | skeleton/empty action, accessible table, first sticky column/header                    | exact layout and overflow native QA                                                                    |
| CMP-14       | surfaces.tsx / navigation.tsx | Base UI scroll area and active sidebar links                                           | resizable panel dependency audit, collapse/peek/persistence; UI-0-04 measured spike blocked on UI-0-03 |

Tests: `pnpm run test:components` builds only the static component contract test with Vite SSR and runs Node assertions (labels/error references, disabled loading semantics, one-button card, table caption, selected state and icon accessibility). This does not test actual browser events, focus order, pointer behavior, layout or native screenshots. The renderer catalogue is not UI-1.

Native smoke now checks selected keyboard actions on the local disposable catalogue; the next terminal run is required. Previous 8-check report verified the actual Graphite window, fixture and corrected button sizing.

Native smoke before font/registry adoption passed all 13 checks; the updated candidate adds actual font-loading verification. Host Grotesk and Geist Mono are now bundled, with original license notices and source digests.

Latest: 14/14 native checks passed on the font/initial adapter candidate. Twelve further registry structures/slots are adapted within existing wrappers, including select scrolling; 19 of 21 acquired definitions are represented by customized wrappers (Resizable and full Sidebar remain outstanding). The current 19-check smoke includes menu/select keyboard and dialog focus containment; native rerun required. Resize pin proposed in desktop manifest only; lock/materialization/audit pending.

Latest resize checkpoint: 19/19 previous native checks verified. CMP-14 now includes `components/resizable.tsx`, adapted from reviewed shadcn Resizable using Group/Panel/Separator, bounded per-window session storage with invalid-data fallback, collapse/restore and Graphite styling. This is 20/21 acquired source definitions represented; full Sidebar/peek remains outstanding. Desktop 19/19 local tests pass. Current 23 native checks pending; no pointer or cross-launch persistence verification. UI-0-04 measured spike remains gated.

BUG-045: native 21/23; keyboard resize and layout save verified. Collapse smoke selector was overwritten by shared button adapter, so collapse/restore remain unverified. Separate scoped hook and static regression now pass; native retry pending.

Latest sidebar checkpoint: previous native resize 4/4 passed; overall 22/23 due to BUG-046 select handoff. CMP-14 now has controlled desktop expanded/collapsed sidebar and temporary Base UI popover peek. 21/21 source snapshots represented in customized desktop wrappers, not a wholesale upstream API/mobile implementation. 20/20 local tests pass; four sidebar checks in next 27-check native smoke. No cross-launch sidebar preference, pointer/VoiceOver/independent visual QA or UI-0-04 spike.

### UI-2 presentation registry (user-approved timing exception)

CMP-17 GoalComposer/Conductor dock, CMP RoutingCard, PlanStepper, ContractApproval and DocumentViewer are shared in `src/renderer/components/goal-workspace.tsx`. Reuse Base UI/shadcn-derived controls and Pods icons. Presentation models are not command DTOs. Current runtime exposes only unavailable actions plus real existing project/Session identities; six component tests with isolated test data verify read-only/disabled semantics and escaped text. Plan is inside Conversation pending phase design acceptance; no full Markdown parser, artifact fetch or UI-3 workbench integration.

### UI-2 connected routing

GoalComposer and RoutingCard now consume the mapped B4-08 proposal and confirmation views on the disposable fixture path. Draft, loading, actual recommendation, exact digest, stale/refused, uncertain reply/retry and persisted receipt are distinct states. Only the recommended create/attach action is enabled for a pending proposal; a conflict cannot be confirmed. Session Conversation displays scoped persisted goals, not fabricated responses. PlanStepper, ContractApproval and DocumentViewer remain presentation-only until their contracts are wired. Tokens, fonts, icon system and dependencies are unchanged.

### Plan and acceptance fixture controls

`contract-workspace.tsx` composes existing fields, buttons, PlanStepper and ContractApproval with exact backend revisions and scoped document views. Explicit fixture authoring is one read-only task and one required criterion only; status never infers execution progress. Native select controls are limited to goal/task/definition inputs. The approved/stale distinction uses backend current-revision and goal checks; no optimistic approval and no raw HTML.

### Staffed plan and brief inspection

`PlanControls` retains the explicit manual fixture path and includes `StaffingControls` for a stored goal, controlled role selection (shared `CheckField`), relative scope fields and explicit save. Stored plan, task brief/check-reference/assignment metadata, and scoped context inspection share the existing serialized contract workspace. Blank scope declares none; read-only roles cannot select write. Context metadata uses existing safe React text rendering, never body access; check IDs and claim references are not execution outcomes.
