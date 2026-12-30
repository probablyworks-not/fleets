# Live provider runs — 2026-12-30

Status: **evidence, not a gate.** No gate was advanced by this work, and none may
be advanced on it without an independent reviewer. Owner: Claude session acting
as implementer, which is **not** an independent QA role.

Authorization: the user explicitly asked to run Codex and Claude with actual
agents. Five live tasks were run, each bounded, each on a disposable synthetic
fixture, with no retry loop. No credential was read or extracted, no global
Claude or Codex configuration was changed, and no production data was touched.

## The headline finding, and it corrects the record

**The environmental premise under the native-dispatch blocker does not hold in
this session.** [B4-07-NATIVE-DISPATCH-BLOCKER.md](B4-07-NATIVE-DISPATCH-BLOCKER.md)
records that a loopback `listen` from inside an agent session returns `EPERM`,
and that this is why every earlier attempt failed before a provider turn existed.
From this session the same probe **bound successfully**:

```
node -e '...net.createServer().listen(0,"127.0.0.1")...'   →  BOUND 57332
```

Every subsequent step then worked. This does not mean the earlier record was
wrong when written — it was accurate for that environment — but the restriction
it describes is not present here, and four BLOCKED records rest on it.

## What actually ran

All five completed. Marker tokens were generated per run, so a reply proves the
turn happened rather than being reproducible from an earlier transcript, and each
task required reading a file whose content the model could not otherwise know.

| #   | Path                                                      | Result                              | Elapsed | Evidence                                                                                             |
| --- | --------------------------------------------------------- | ----------------------------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Direct `codex exec`, `--sandbox read-only`                | exit 0, exact marker + file text    | 14 s    | session `01a2c5bf-a0ab-7e43-9ac4-3fdfc758c9a9`, model `gpt-6.2-sol`, effort low, approval on-request |
| 2   | Direct `claude -p --allowedTools Read`                    | exit 0, exact marker + file text    | 10 s    | —                                                                                                    |
| 3   | `t3 serve` + `t3 thread start --provider claudeAgent`     | `status: completed`, exact marker   | 6 s     | thread `mcp:06bc5e06-407f-438a-a703-79f0fcd69cd4`                                                    |
| 4   | `t3 serve` + `t3 thread start --provider codex`           | `status: completed`, exact marker   | 13 s    | thread `mcp:2885be1f-78b6-4604-b718-1735d1b76b27`                                                    |
| 5   | **Native writer**: `codex exec --sandbox workspace-write` | correct fix, verified independently | 22 s    | commit `4339338ddebf09ec10ff83af79f7d923f8e84f0e`                                                    |

The owned server was `t3 serve --mode desktop --host 127.0.0.1 --port 59501
--base-dir <disposable> --no-browser --log-level debug`, started by this session,
confirmed LISTEN by `lsof`, and stopped by PID when finished. Port closed after.

**Three recorded failure modes did not reproduce.** The Codex app-server
`Operation not permitted` (attempt 1 in the blocker), the Claude 100-second
timeout (attempt 3), and the T3 Codex approval pause that cancelled the run
(the 2026-12-29 follow-up) all completed normally instead. The approval pause
specifically did not occur because the models used a read tool rather than a
shell command; **no approval policy was amended** to achieve this, and none
should be.

## The native writer, which is the one that mattered

[tests/B4-03.md](../../tests/B4-03.md) records that the vertical slice's passing
commit was **manually authored**. This run replaced that with an agent-authored
one, on a disposable git repository:

- Baseline, before the agent: `node --test --experimental-strip-types check.mjs`
  → **1 pass, 2 fail**. The defect was real and the check caught it.
- The agent edited `investors.ts` only. `git diff --name-only` returned exactly
  `investors.ts`; **`check.mjs` was untouched**, so the agent did not weaken the
  test that judged it.
- After: **3 pass, 0 fail**, re-run by this session rather than taken from the
  agent's own claim. The agent _said_ all three passed; that statement was
  treated as worthless until the command was re-run independently.

Its diff replaced the filter with a seen-set loop that trims, drops empty
strings, keeps digit-prefixed names and dedups case-insensitively on first
spelling. Read and judged correct against the stated requirement.

## What this does NOT establish

This is the part that matters most, and none of it is softened:

- **Flock did not dispatch any of this.** Every run above drove the upstream
  `codex`, `claude` or `t3` CLI directly. Flock's own `run.start` still refuses
  unconditionally — `apps/cli/src/verification.ts` throws `invalid_state`,
  "Native scheduler/provider dispatch is unavailable in this CLI candidate".
  **The product's own intent → dispatch → completion path remains unexercised and
  unbuilt.** The gap was never only environmental; it is also missing code.
- **No independent QA.** B4-03 needs a distinct independent QA role. The session
  that ran the agent also judged its output. That is not independence, and the
  verification of the writer run should be repeated by someone else.
- **B2-08 is not satisfied.** Provider status with rate, quota and auth failure
  classification was not exercised: nothing hit a limit, nothing was refused for
  auth, and billing-account identity and the capability matrix remain unverified.
  One success does not characterise failure behaviour.
- **Nothing was run twice.** Five single runs are not a reliability claim, and
  a success rate of 5/5 over one attempt each says nothing about flakiness.
- **The fixture is synthetic and tiny.** A 6-line function behind a 3-case test
  is not evidence about real work on a real repository.
- **No gate moved.** B2-08, B2-10, B3-10, B4-03 and B4-07 keep their statuses in
  TASKS.md. Changing them requires a reviewer who did not do this work.

## Reproduction

Fixture `investors.ts`, SHA-256 `6b36d2256169c4f679ba78e1582fd5f4bc3236e0c8f1082cfbb03bc366548abb`,
**byte-identical before and after all four read-only runs**. Evidence logs
(stdout, stderr, markers, server log) are under the session scratchpad at
`/private/tmp/claude-501/s/855301380687/scratchpad/live/evidence`, which is
temporary by design: no provider transcript, credential or raw log was copied
into this repository.

## Recommended next step

Build native dispatch behind `run.start` so Flock itself drives a provider, then
re-run the writer scenario **through Flock** rather than beside it, with an
independent verifier. Until that exists, the project's central claim — that it
orchestrates agents doing real work — is still unproven, even though the agents
themselves demonstrably work from this machine.
