# Codex: bring the desktop app up to the live backend

You own the frontend in this worktree (`.worktrees/frontend`, branch `frontend`).
Read `AGENTS.md`, `PRODUCT.md`, `TASKS.md`, `BUGS.md` and `tests/UI-3-4.md`
first.

## Where things stand (2026-12-30)

- Your UI-3/4 work is committed as `10f1251`, with two fixes on top of it
  (UI-BUG-054: the app rejected every launch from the new backend).
- The backend to pin is **`f194fb2df3f35989d0ddf8ce93dd6b1bd811087c`** (branch
  `b4-01-native-dispatch`). Read its interface from the commit, not from
  anyone's working tree:
  - `git show f194fb2:Docs/engineering/NATIVE-RUN-HANDOFF.md`
  - `git show f194fb2:Docs/engineering/API-CONTRACT.md` ("Native execution v1")
  - `git show f194fb2:apps/cli/src/native-trial.ts` (exact inputs that work)
- Launch: `pnpm run build && node scripts/launch.mjs --test-workspace --backend <main checkout> f194fb2df3f35989d0ddf8ce93dd6b1bd811087c`

**Seen working** by driving the app's window from a script against that commit:
project listed, Session created through the Conductor screen, read-only plan and
acceptance contract saved and approved, local host started, launch prepared and
shown with its consent box. The practice repository was registered through the
backend command, so the macOS folder dialog was not exercised.

**Not exercised:** Start from the app (no agent has ever run from it), permission
buttons, stop, reconcile and restore against a real run, Evidence and Checks
tabs, the folder dialog. The CLI has run Claude live; the app has not.

## Work, in this order

Write a failing test before each fix.

1. **UI-BUG-055, the host outlives the app (reproduced).** Close the window:
   `native-server.ts` and its `t3 serve` child keep running and
   `t3/server.json` stays. Stop the host on quit. A run that is still live
   depends on that host, so warn and ask before stopping it. From reading the
   code, not reproduced: "Start local native host" answers "configured" whenever
   `server.json` exists, so a stale file would block a restart. Check the host
   is alive instead.
2. **UI-BUG-056, real errors are hidden (reproduced).** The backend said
   `Provider is auth_required: the native login is not authenticated`; the app
   showed "The Session or contract is no longer current. (invalid_state)",
   because `projects-fixture.mts` replaces every message by its code. Show the
   backend's own bounded message for `run.*` commands, as plain text.
3. **Status fields the app drops** (from code). Show `deadlineAt` (a request
   left unanswered past it ends the run), `repositoryUnchanged` and
   `worktreeUnreadable`. Disable Accept when `detailTruncated` is set (it is
   already disabled when there is no detail). A file-change request's detail is
   only the file name: say so beside Accept.
4. **Launch form.** Provider instance and model start blank and the timeout
   starts at 10. The backend accepts only Claude now (`claudeAgent`; tested with
   `claude-sonnet-5-6`) and defaults to 30 minutes. Start from those, and show
   `agentSettings` in the launch review.
5. **Plan revision.** Replace the typed "Plan revision" number with `plan.heads`
   `{projectId, seshId}`.
6. **A write task.** The hand-written plan is read-only, so a write run cannot
   be tried from the app. Staffing appears able to give a role write access to a
   path; confirm that in the app, or add a way to author one write task. The
   backend refuses a task that has dependencies.
7. **Conductor advice.** The Conductor screen uses fixed routing only. Add
   `conductor.advise.prepare/start/status/stop` with its own consent step (one
   real model turn, needs the local host), then pass a `ready` result's
   `propose` object to `conductor.propose` with an `idempotencyKey`.
8. **Flaky window test.** In this worktree's `.cache`, 4 of about 20 recorded
   `--smoke` runs failed, each on a different check (`resizePointerDrag`,
   `resizeCollapsed`, `selectKeyboardChoice`, dialog focus). Find the cause. One
   unproven lead: a window hidden behind others throttles its timers. Do not
   weaken checks or retry until green.

## Limits

- Edit frontend paths and shared records only. Never edit or run the backend's
  working tree. If the backend needs a change, write it down as a request with a
  reproduction.
- Do not press Start or run advice (both use a real model) without the user's
  explicit approval naming provider, model, repository and limit. Practice
  repositories only.
- Run status is not verification: keep `verified: false` visible. Show unknown
  values as unknown. Render agent text as text.
- Keep the existing visual style.
- Do not commit or push unless the user asks.

## Before you report

In `apps/desktop`: `pnpm run test`, `pnpm run typecheck`, `pnpm run test:scale`,
`pnpm run build`, then `node scripts/launch.mjs` with `--smoke`,
`--events-spike`, `--diff-spike` and `--projects-smoke`. The repository root in
this worktree has no installed tools; say what you could not run. Update
`BUGS.md`, `CHANGELOG.md`, `TASKS.md` and `Docs/engineering/SESSION-LOG.md`.
Report what passed, what failed, what you did not try, and the commit you pinned.
