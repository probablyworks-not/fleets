# Run commands: handoff to the frontend

For the frontend owner building the execution screens (UI-4). Backend branch
`b4-01-native-dispatch`. Pin a commit; do not read the backend's working tree.
Unreviewed, not a frozen contract. The command table is in
[API-CONTRACT](API-CONTRACT.md) under "Native execution v1".

## Calling

```sh
node apps/cli/src/native-server.ts <state-dir>   # long-running; SIGTERM stops it
node apps/cli/src/main.ts <state-dir> <command> '<json>'
```

The server needs `t3` on `PATH`, prints `Native server ready on 127.0.0.1:<port>`
and writes `<state-dir>/t3/server.json`. The state directory must be private to
the user. Success is one JSON line on stdout, `{ "ok": true, "result": … }`.
Failure is on stderr, `{ "ok": false, "error": { "code", "message" } }`, exit 2
for a known refusal and 1 otherwise. Never hand the renderer a command, path or
token: fix them in the host.

## Before a run can be prepared

`project.register`, `sesh.register`, `goal.add`, `plan.propose`, then
`artifact.put`, `acceptance.propose` and an approving `acceptance.decide`.
[native-trial.ts](../../apps/cli/src/native-trial.ts) is a working example of the
exact inputs. The repository must be clean. A task with dependencies is refused.

## Flow

1. `run.prepare` with `projectId`, `seshId`, `planRevision`, `taskId`, `runKey`,
   `instanceId` (`claudeAgent` or `codex`), `model`, `effort`, optional
   `timeoutMinutes`. Returns `{ digest, launch }` and creates nothing.
2. Show the user `launch`: prompt, provider, model, effort, write scope, base
   commit, `timeoutMinutes`, `maxProviderTurns` (2).
3. On explicit consent only, `run.start` with the same input plus
   `approvedDigest`. Returns `{ runKey, dispatched, runId, schedulerRunId,
worktreePath }`. A repeat of the same run key returns `dispatched: false`.
4. Poll `run.status` (`projectId`, `runKey`). **Polling is what settles the run
   and releases its worktree lease**, so keep polling to a terminal `stage`
   (`completed`, `failed`, `cancelled`), and once again after reopening the app.
5. For each entry in `approvals` (`id`, `kind`, `detail`), show `detail` as
   untrusted text and send `run.respond` with `requestId` and `decision`
   `accept` or `decline`. Never answer automatically.
6. `run.stop` needs a `reason`. `run.reconcile` is for an unknown dispatch.
   `run.events` pages with `afterSequence` and `limit`.

## A real `run.status` result

From the live read-only run of 2026-12-30, on a disposable fixture:

```json
{
  "runKey": "trial-1",
  "stage": "completed",
  "attempt": "succeeded",
  "detail": null,
  "reply": "The marker on the first line of `notes.txt` is: …",
  "thread": {
    "model": "claude-sonnet-5-6",
    "status": "completed",
    "nativeTurnId": null
  },
  "approvals": [],
  "usage": {
    "inputTokens": 65663,
    "cachedInputTokens": 55714,
    "outputTokens": 76,
    "reasoningOutputTokens": 0
  },
  "quota": null,
  "changed": [],
  "outOfScope": [],
  "repositoryUnchanged": true,
  "verified": false
}
```

The full result also carries `runId`, `schedulerRunId`, `worktreePath`, `note`
and the thread's ids.

## Show honestly

- `verified` is always `false`. A succeeded attempt is not a verified result.
- `null` model, usage or quota means unknown, not zero.
- `reply` and `detail` are agent text. Render them as text, never as markup.
- A non-empty `outOfScope` fails the attempt; the worktree is kept.

## Not proven live

Restart during a run, and Codex. Read, write, decline, accept, stop and one
advice turn have run live on Claude. A file-change request's `detail` is only the
file name: say so beside the accept button.

## Changes — 2026-12-30, later

- Claude only for now. `launch.agentSettings` is `isolated`; show it.
- Default `timeoutMinutes` is 30. Show `deadlineAt`: a request left unanswered past it ends the run.
- Disable accept when an approval has no `detail` or has `detailTruncated`.
- `plan.heads` replaces guessing revision numbers. Conductor advice commands are in API-CONTRACT; `ready` results go to `conductor.propose`.
