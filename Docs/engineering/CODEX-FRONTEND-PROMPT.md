# Codex: finish the pending desktop frontend

You are Codex, taking over the remaining desktop frontend work in Pods (Flock). Claude builds the Conductor coordinator on another branch. CON-04 is committed there as `e28cb8e`; your branch predates it, and the user or Claude merges the two later.

## Where to work

- Folder: `/Users/yash/Claude/Flock/.worktrees/desktop-ui`, branch `core/desktop-ui`, cut from `core/backend`. Dependencies are already installed there.
- Confirm the branch, HEAD and `git status` before writing. Read `AGENTS.md`, `PRODUCT.md`, `TASKS.md`, `BUGS.md`, `Docs/engineering/DESIGN-FIDELITY-AUDIT.md`, and `Docs/design/pods-ui/{DESIGN,PRODUCT,EXECUTION,QA}.md`.
- Commit on your branch. Do not push, merge or rebase onto `core/backend` unless the user says so. The repository is public.

## What you own, and what you do not

You own `apps/desktop/**`, except these, which Claude is changing:

- `apps/desktop/src/renderer/components/conductor-chat.tsx`
- `apps/desktop/src/host/core-workspace.mts` (the list of backend operations)
- the `.chat-*` rules in `apps/desktop/src/renderer/goal-workspace.css`
- the `conductor-chat` step in `apps/desktop/src/host/native-capture.mts`
- the `<ConductorChat …>` element and its props in `apps/desktop/src/renderer/projects.tsx`

Do not edit `apps/cli/**`, `packages/**` or the root `tests/**`. If a screen needs data or a command that does not exist, add a contract gap row (next free `CG-` number) to `DESIGN-FIDELITY-AUDIT.md` and leave the control out or show it as unavailable. Do not add a second store, scheduler or provider loop.

## Work, in this order

Put each item in `TASKS.md` under its UIR ID with yourself as owner before you start it.

1. **Agents and Settings from Home** (F2-1, F5-1, F6-4). The user said they cannot find either. Add the Home "Agents" tile and a Settings screen opened by `⌘,` and from the app menu.
   - Agents are stored per project (CG-03). Group the roster by project and record that difference. Do not fake a shared roster.
   - Settings: providers and models from `agent.capabilities`, which needs a running host; say so plainly when there is none. Local folders are the ones the app really uses, supplied by the desktop host. Never show a secret or claim a sign-in the provider tool did not report.
2. **Home updates** (F2-1, F6-5). List only stored things that need the user: a run waiting for a permission answer, a blocked or failed team run. Otherwise "Nothing needs you". Each row opens its Session.
3. **See the states that have never been seen in the app**: F3-7 working, F3-9 to F3-11 permission, F3-12 repairing, F3-13 stopped, F3-20 needs you, F4-14, F4-15 (UIR-12, UIR-13, CG-04). Seed them in the capture harness with records clearly labelled as samples, compare with the references and fix.
4. **Compare every core screen still marked "Not yet compared"** in the reference inventory of `DESIGN-FIDELITY-AUDIT.md` (start with F1-1 to F1-4, F1-6, F2-9, F2-10, F2-16, F2-17, F3-14) and fix the differences (UIR-05, UIR-07, UIR-17).
5. **Behaviour the scripts do not cover** (UIR-16, UIR-17): keyboard only, focus return, reduced motion, long names and text, offline and error states, the Quit dialog, reopening from the Dock. Walk each flow forward, back and after a reload.
6. **UI-BUG-085**: the restart step of `--projects-smoke` takes about 43 to 48 seconds against a 45-second limit. Find out why. Do not raise the limit without a reason you can show.

Not yours: Memory screens and Memory V2 (the user deferred them), the Conductor chat and coordinator (CON-04, CON-05), task or bug cards and drag between lanes (no records), Overview, Branches, Changelog, attachments, per-message model or effort, release approval.

## Design rules

- Before changing a screen, open its image in `Docs/design/pods-ui/screens/` and note its F-screen and IX IDs. `DESIGN.md` wins over the image, the image over the prototype.
- No invented screens, tabs or developer forms. Where no reference exists, record the gap and ask the user before building.
- Show only real records. Never invent messages, activity, receipts or availability.
- Capture before and after at 1440×900 and 1280×800 and look at the images.

## Checks before you hand over

From `apps/desktop`: `pnpm typecheck`, `pnpm test`, `pnpm capture`, then `PODS_BUILD_DIR=dist-capture node scripts/launch.mjs` with `--smoke`, `--projects-smoke` and `--core-smoke`. From the root: `pnpm lint` and `pnpm format:check` (`apps/desktop/pnpm-lock.yaml` already fails it). `pnpm capture` uses the committed backend, so commit first if a change reaches the host.

Do not run `pnpm start`: it opens the user's saved data. Do not start the native host or any provider. A live run needs the user's consent for the provider, model, repository, time and number of agents (UIR-18).

## Hand over

Update `TASKS.md`, `BUGS.md`, `CHANGELOG.md`, `Docs/engineering/SESSION-LOG.md` and the audit matrix in the same commits. Mark work `IMPLEMENTED_UNVERIFIED` until someone else has checked it. Report: what changed, the commands and results, the captures folder, what you could not do and why, and the commit hashes.
