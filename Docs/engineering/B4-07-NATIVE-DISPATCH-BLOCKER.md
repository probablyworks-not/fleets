# Investigation brief — native provider dispatch does not execute

Written 2026-12-29 for the engineer picking this up. **Status: root cause unknown.** Everything below is recorded observation plus explicitly labelled hypothesis. Nothing here has been diagnosed; if it had, this would be a bug report instead.

Owner of the investigation is unassigned. B4-03 is QA-owned and B2-08 is Runtime-owned, so confirm ownership and write scope before changing anything.

## Why this matters

This single failure is the keystone under four blocked records:

| Record | Status  | Blocked on                                                                    |
| ------ | ------- | ----------------------------------------------------------------------------- |
| B2-08  | BLOCKED | provider status, rate/quota/auth failures; "actual account/effort unverified" |
| B2-10  | BLOCKED | needs **one controlled live native task** plus a reviewer                     |
| B3-10  | BLOCKED | gate check suite with an independent reviewer                                 |
| B4-03  | BLOCKED | native writer and a distinct independent QA role have never executed          |
| B4-07  | BLOCKED | accept the vertical slice; depends on B4-02..B4-06                            |

Everything in B5 beyond the memory work, and all of B6, hangs off B4-07. B5-01, B5-02, B5-03, B5-04 and B5-09 are TODO behind it, which is why B5-10 can only ever be PARTIAL today.

The substantive point: **the vertical slice has never been driven by an actual agent.** [tests/B4-03.md](../../tests/B4-03.md) records that the fixture feature works — case-insensitive investor dedup, baseline test fails, the fix passes — but the passing commit was **manually authored**. Flock's central claim, that it can orchestrate agents doing real work, is currently unproven end to end.

## What was actually observed

Three distinct attempts, three outcomes. Taken from [tests/B2-10.md](../../tests/B2-10.md) and [tests/B4-03.md](../../tests/B4-03.md); the hashes and thread ids there are authoritative.

**1. Direct `codex exec`, 2026-12-28.** Bounded and read-only:

```
codex exec --ephemeral --no-subagents --skip-git-repo-check --sandbox read-only
```

Fixture copy at `/tmp/flock-b2-10-codex.mbkkCu`, initial SHA-256 `6f26155b5258dd6259ed37a69dde4c057fb95dc26d49f4cbac1ad34205df67b3`. The task was to read the file and return a fixed acknowledgment.

> Failed during **local app-server initialization** with `Operation not permitted (os error 1)`, **before a thread or task was created**.

No provider turn occurred. `codex login status` reported `Logged in using ChatGPT`; CLI was v0.180.0. The fixture was not modified.

**2. Codex through the T3 scheduler, 2026-12-28.** Thread `mcp:842236fc-0153-4dbb-b2f5-e7591e893054`, run ordinal 1. CLI exit 1, status failed. Isolated projection: _provider session could not be opened; provider process exited code 1._ No unique fixture marker returned.

**3. Claude through the T3 scheduler, 2026-12-28.** Thread `mcp:c8889ecd-8135-43a2-a721-581c18814aec`, run ordinal 1. **CLI timeout at 100 seconds**; after the owned server was stopped, the persisted run was cancelled. No unique fixture marker observed.

In all three: fixture bytes unchanged, owned servers stopped, no retry, no credentials extracted, no account configuration modified.

**What does work.** The no-provider T3 scheduler probe passes after the BUG-023 fix. Read-only T3 capability discovery succeeds via `runtime.capabilities` — but **left both provider health classifications `unknown`**, which is the most useful clue in the record: discovery reaches T3 and T3 cannot tell us whether either provider is healthy. Native `run.start` refuses explicitly rather than pretending; that refusal is deliberate and is not the bug.

## Environment, re-checked 2026-12-29

| Thing                                       | Value                                                        |
| ------------------------------------------- | ------------------------------------------------------------ |
| codex CLI                                   | `codex-cli 0.180.0`, `Logged in using ChatGPT`               |
| Claude Code                                 | `2.1.358`                                                    |
| t3                                          | `v0.1.18` (adapter pinned `t3.workflows` version `0.1.18/2`) |
| Node / pnpm                                 | 24.4.1 / 10.14.0                                             |
| tmpdir write                                | works                                                        |
| `git init` + `git commit` in a scratch repo | works                                                        |

That last row matters. On 2026-12-29 a 41-file commit and a push to `origin/main` both succeeded from this checkout. The UI-0 record describes a `HEAD.lock … Operation not permitted` failure, and I initially suspected it was the same fault as the Codex one. **Treat that link as unsupported** — git works here now, so if the two share a cause, nothing currently demonstrates it.

## Hypotheses, strongest first — none tested

**H1 — the launching sandbox blocks the provider's local socket.** Best fit for the evidence. `Operation not permitted (os error 1)` arose during _app-server initialization_, before any thread existed, which is a local bind/IPC step and not a network or auth step. Both earlier attempts were launched from inside an agent session whose sandbox can deny socket binds to child processes. [spike/t3-workflow/b4-adapter-probe.ts](../../spike/t3-workflow/b4-adapter-probe.ts) imports `createServer` from `node:net` and binds a port, so the same restriction would hit the probe. **If H1 holds, this is not a Flock defect at all** — it is an artifact of how the tasks were launched, and the fix is to run them from a plain user terminal outside any agent sandbox. Test this first; it is the cheapest and it determines whether the other hypotheses are worth any time.

**H2 — ChatGPT-subscription auth is not usable from a non-interactive `codex exec`.** `codex login status` says logged in, but a subscription login can still refuse a headless or ephemeral invocation. Would explain exit 1 on session open (attempt 2) while discovery still succeeds.

**H3 — the 100 s bound is too short for a cold Claude provider session.** Attempt 3 was a timeout, not an error. A cold start that includes model load can exceed 100 s, in which case nothing is broken and the bound is simply wrong. Distinguishable from a hang by whether any stream activity occurs before the deadline.

**H4 — the T3 0.1.18 provider-session contract is wrong in our adapter.** BUG-023 already corrected a set of unsupported flags and response assumptions in this adapter, so a second contract error is plausible. Weakened by attempt 1 failing on a _direct_ `codex exec` with no T3 involved — that path cannot be an adapter bug, so H4 cannot explain all three.

**H5 — two separate faults.** Codex fails to initialize, Claude starts and is slow or hangs. The symptoms differ enough that one cause for both is an assumption, not a finding. Do not collapse them prematurely.

## What to do

1. **Separate the two providers.** Give Codex and Claude their own reproduction. Attempt 1 shares no code path with attempt 3.
2. **Test H1 before anything else.** Reproduce attempt 1's exact `codex exec` line from a plain user terminal, outside any agent session, same fixture shape. If it succeeds there and fails from inside a session, H1 is confirmed and the record should say the failure was an artifact of the launch environment, not of Flock.
3. **Capture real diagnostics.** The record has one error string and no stack, no stderr and no verbose log. Run with whatever verbose/log flag the pinned CLIs offer and attach the output. One error string is not a diagnosis.
4. **Root-cause before retrying live.** Each live attempt uses the user's subscription and is an external effect. Do not loop retries hoping for a different result.
5. **Only then** re-run the controlled live native task that B2-10 needs, and the native writer plus independent QA that B4-03 needs.

## Boundaries — these are not negotiable

- A live provider task is an **external effect on the user's own subscription**. Get explicit scoped approval for each one. The user has previously chosen to defer live runs rather than authorize them standing.
- **Never extract subscription tokens** or work around quota or rate limits.
- Disposable synthetic fixtures only. No production data, no real external sends.
- Do not modify global Claude or Codex configuration, the user's credential stores, or the token observer project.
- Do not advance any B2, B3, B4 or B5 gate as part of this investigation. Diagnosing the fault does not gate anything.
- If you cannot reproduce it, record it as **investigation / unverified** rather than inventing a fix. Per AGENTS.md rule 7, a fix needs reproduction, expected/actual, scope, root cause, regression test and recheck.
- Stop at the retry cap and escalate rather than grinding.

## Done means

A named root cause for each provider, with a captured reproduction; either a fix with a regression test, or an honest "not reproducible" with the evidence; receipts updated at [tests/B2-10.md](../../tests/B2-10.md) and [tests/B4-03.md](../../tests/B4-03.md) with actual commands and results; a BUG id per distinct defect found; and no gate moved. If H1 is confirmed, the most valuable output is the corrected record — that the blocker was the launch environment and the native path was never actually tested.

## Read these first

[tests/B2-10.md](../../tests/B2-10.md) (the Codex attempt and the B4 retry table), [tests/B4-03.md](../../tests/B4-03.md), [tests/B4-07.md](../../tests/B4-07.md), [packages/runtime/src/scheduler/t3-workflow.ts](../../packages/runtime/src/scheduler/t3-workflow.ts) (253 lines, the pinned adapter), [apps/cli/src/native-capabilities.ts](../../apps/cli/src/native-capabilities.ts) (72 lines, read-only discovery), [spike/t3-workflow/b4-adapter-probe.ts](../../spike/t3-workflow/b4-adapter-probe.ts) (manual probe, never run unattended), BUG-023 in [BUGS.md](../../BUGS.md), and AGENTS.md rules 5, 6 and 7.

## H1 comparison — 2026-12-29

**Investigation result: launch-environment restriction confirmed at the direct Codex boundary. No Flock code defect reproduced.** Owner: Codex investigator, main at `e93e4a41c3ccbba362165fccd661dc2aa0d6497d`; user confirmed sole write scope and authorized exactly one read-only live Codex task. No separate provider authorization was inferred.

The agent-session command `node -e 'const net=require("node:net"); const s=net.createServer(); s.on("error",e=>{console.error(e);process.exitCode=1}); s.listen(0,"127.0.0.1",()=>{console.log(JSON.stringify(s.address()));s.close()})'` returned exit 1, `Error: listen EPERM: operation not permitted 127.0.0.1`, code `EPERM`, syscall `listen`. No provider invoked. Terminal automation was refused by the computer-control environment, so the user personally ran `python3 /tmp/flock-native-h1.BrFsBJ/run.py` in plain macOS Terminal (TTY `/dev/ttys002`). The runner used the same Node command and exactly `codex exec --ephemeral --no-subagents --skip-git-repo-check --sandbox read-only`, with a fresh synthetic copy matching the original B2-10 fixture digest and an equivalent content-derived acknowledgment prompt (original verbatim prompt not retained). One attempt, bounded at 120 seconds, no retry.

- Plain Terminal socket probe: exit 0, stdout `{"address":"127.0.0.1","family":"IPv4","port":58709}`, stderr empty.
- Codex: exit 0, elapsed 12.15 seconds, stdout exactly `FLOCK_H1_aed1db35e69ba288 numeric-prefix names are lost.`. Independently reopened stderr shows the actual successful command `/bin/zsh -lc "rg -n -F 'Intentional foundation baseline defect:' investors.ts"` in the disposable fixture, returning the source comment, and the final acknowledgment. Native session `01a2c1a1-35a6-7c71-b2dc-30c5187cdf42`; CLI v0.180.0 reported model gpt-6.2-sol, provider openai, approval on-request, sandbox read-only, reasoning effort low, tokens used 6,045. Billing account identity and capability matrix not verified.
- The before/after fixture SHA-256, independently rechecked, is `6f26155b5258dd6259ed37a69dde4c057fb95dc26d49f4cbac1ad34205df67b3`. No fixture write. Nonfatal stderr included `failed to load models cache: trailing characters at line 1411 column 2`, the noninteractive approval warning, and configured MCP startup warnings (authentication required or pending); no global configuration or credentials were changed or inspected. The successful turn does not diagnose those warnings. Ambient MCP startup occurred despite the task's no-network-tools instruction; the observed model tool action was only the local read.
- Local evidence directory: `/private/tmp/flock-native-h1.BrFsBJ`. SHA-256: `receipt.json` = `b06c96dd85889f6e0ad0965b02983c98c23517389e7fb8e74c1d75cfaad9a29a`; `codex.stdout.log` = `f5104d7ba7e20c91b643de219644e817e5db7974d6eb4f06665a7748da33d90c`; `codex.stderr.log` = `46279da310159283e8a1b2ac50bf134f5641ed9a1e37c27b423315368c87858a`. Raw logs remain local and temporary; no credentials, full private transcript, or provider logs copied into the repository.

H1's practical prediction was met: plain Terminal binds and executes successfully; the agent environment cannot bind, and the earlier direct invocation failed before any thread. The exact resource denied by the original app-server EPERM was not traced at syscall level, so a specific socket syscall as the sole historical cause is not proven. The old B0-04 receipt also reports environment-sensitive native-home initialization and prior successful standalone provider lifecycle tests. Thus there is no basis to change Flock for the direct Codex failure. This does not reproduce or explain the separate T3 Codex failure or Claude timeout. Both remain investigation/unverified. No Flock adapter exercised, no regression fix or new BUG ID, no gate movement.

Next: separately approve one isolated T3 Codex read-only task from plain Terminal, capture server/child diagnostics and correlated native events before considering any code repair; then independently authorize a Claude probe with the original 100-second bound and capture progress/terminal state. Do not widen the timeout absent observed progress. Native writer, independent QA and full orchestration remain unverified.

## T3 Codex environment comparison — 2026-12-29

User separately authorized one supervised Codex task, and ran the temporary one-shot runner `python3 /tmp/flock-t3-codex-h1.5Iokgy/run.py` from plain macOS Terminal, TTY `/dev/ttys002`. Main candidate remains `e93e4a41c3ccbba362165fccd661dc2aa0d6497d`; disposable fixture only, no production source change.

- Owned server: `t3 serve --mode desktop --host 127.0.0.1 --port 59435 --base-dir /private/tmp/flock-t3-codex-h1.5Iokgy/t3 --no-browser --log-level debug /private/tmp/flock-t3-codex-h1.5Iokgy/fixture`. Startup completed. `t3 project add --base-dir /private/tmp/flock-t3-codex-h1.5Iokgy/t3 --title 'Synthetic H1 diagnostic' /private/tmp/flock-t3-codex-h1.5Iokgy/fixture` exited 0; pre-turn thread list exited 0 and was empty.
- Live argv: `t3 thread start --base-dir /private/tmp/flock-t3-codex-h1.5Iokgy/t3 --title 'H1 synthetic Codex' --provider codex --model gpt-6.2-sol --option reasoningEffort=low --wait --json /private/tmp/flock-t3-codex-h1.5Iokgy/fixture '<synthetic content-derived marker prompt>'`. Full verbatim synthetic prompt is in the local receipt, not copied here. The old B4 T3 model/argv was not retained; this is an equivalent launch diagnostic with the previously successful direct model, not an exact historical replay.
- CLI exit 2 after 15.61 seconds, not a timeout. stdout exactly `{"threadId":"mcp:5c2a0a0d-a67c-4eb8-81ff-7b5690ca0d33","runId":"run:thread:mcp%3A5c2a0a0d-a67c-4eb8-81ff-7b5690ca0d33:ordinal:1","status":"waiting","reply":null,"error":null}`. stderr: `Thread mcp:5c2a0a0d-a67c-4eb8-81ff-7b5690ca0d33 is waiting for an answer. Open it in T3 Code to respond.` Progress lists at 5.301 and 10.604 seconds both exit 0; waitingForInput changed from false to true, itemCount 2 to 5. Final list, show and configure exit 0; mode approval-required, pendingRequestCount 1, configured model gpt-6.2-sol and effort low.
- Native log corroborates `thread/started` at 12:21:51.193Z (native thread `01a2c1bf-ef1d-7952-8239-575b128195e7`), `turn/started` at 12:21:51.389Z (native turn `01a2c1bf-f08c-7aa2-bf67-c774bb1e01aa`), and `item/commandExecution/requestApproval` at 12:21:58.586Z for `/bin/zsh -lc "rg --no-config -n -o 'Intentional foundation baseline defect:.*' -- investors.ts"`, cwd exactly the disposable fixture. Native request item `exec-1f0c547f-6ff0-497a-a016-7ef7c9f334df`. Native thread reported model gpt-6.2-sol, low effort, CLI 0.180.0, and ephemeral false (T3 native session persisted normally; investigator did not access native home files).
- The approval was **not granted**: the harness stopped the owned server on CLI return. Server exit 0, listener closed. Read-only SQLite projection after shutdown shows command approval and run cancelled and responseCapability reason `Provider session was closed before this runtime request was resolved.` System notice: `Cancelled because the server shut down before the provider work completed.` No terminal native turn completion or expected acknowledgment. Fixture SHA-256 before/after `6f26155b5258dd6259ed37a69dde4c057fb95dc26d49f4cbac1ad34205df67b3`; only investors.ts remained.
- Local evidence directory `/private/tmp/flock-t3-codex-h1.5Iokgy`; SHA-256: receipt.json `4548b42d5819e35389b8594572eb127f4652e6fa784db6a25c202ed670a0e3e6`, live.stdout.log `d0d439bff33f251c93760d7aa099d5a411b2da84dc6968257a14307aea0461f3`, live.stderr.log `ebe71652826bc4d55ca32fcf602af55cddeb39eab4761ab51ada939d139ad6e3`, thread-show.stdout.log `ff089debd78eca869d54944a67d89a02bb10685401390bb287f9ae520b3e9a69`, native thread event log `83aec0f82f2bd4e578922a1ba964332aaa2e1e73564250361206dd4a1f7eb2f2`. Raw logs stay local, no credential files accessed.

**Finding:** T3 Codex native startup and turn progression demonstrated. The old T3 exit-1 provider initialization failure did not reproduce in plain Terminal. This current exit 2 is an expected supervised approval pause for a read-only command, not a new Flock bug, not a hang, and not task completion. A prompt saying no approval does not waive the provider policy. The diagnostic harness stopped by design and cannot resume that cancelled request. To complete a read-dependent task, separately authorize a new supervised turn, preserve its owned server while waiting, inspect the exact request and obtain explicit one-time approval of an in-scope command (never a persistent policy amendment); or use a tool-free diagnostic if testing startup only. No automatic retry, no timeout widening, no new BUG ID or gate advancement. Claude's older 100-second timeout remains unverified; separate Claude authorization was requested but not granted when the user asked about Codex.

## Claude and supervised Codex follow-up — 2026-12-29

The user ran each of two separately prepared one-shot scripts manually from plain Terminal. No provider request was made by the investigator's agent process. Main candidate remains e93e4a41c3ccbba362165fccd661dc2aa0d6497d; no implementation changed.

### Claude: completed

Command: `python3 /tmp/flock-t3-claude-h1.6fawbx0g/run.py`. Isolated T3 base `/private/tmp/flock-t3-claude-h1.6fawbx0g/t3`; explicit supervised default. Live CLI argv: `t3 thread start --base-dir /private/tmp/flock-t3-claude-h1.6fawbx0g/t3 --title 'H1 synthetic Claude' --provider claudeAgent --model claude-sonnet-5-6 --option effort=medium --wait --json /private/tmp/flock-t3-claude-h1.6fawbx0g/fixture '<synthetic content-derived marker prompt>'`. The prompt is preserved in the local receipt. Project registration and before/after list/show/configure exited 0. CLI exit 0, elapsed 5.005 seconds, original 100-second deadline unchanged. Exact stdout: `{"threadId":"mcp:5e615ca8-bc33-4ed3-9e00-5698fc109b83","runId":"run:thread:mcp%3A5e615ca8-bc33-4ed3-9e00-5698fc109b83:ordinal:1","status":"completed","reply":"FLOCK_CLAUDE_H1_76114479505eb4fc numeric-prefix names are lost.","error":null}`; stderr empty. No progress poll was necessary because completion occurred within the first polling interval.

Independent read-only examination of isolated projection: run completed, no runtime requests, mode approval-required, activeRunId null, exact assistant acknowledgment. Dynamic tool Read completed at 12:36:54.929Z; exact file path inside disposable fixture, returned content byte-for-text equal to current digest-pinned fixture. Native event log session 419985fa-8262-4e25-a6f4-5d739f938abb recorded result subtype success, is_error false, duration_ms 3842, num_turns 2. Observed model claude-sonnet-5-6, effort medium. Owned server exit 0, listener closed, fixture unchanged SHA-256 6f26155b5258dd6259ed37a69dde4c057fb95dc26d49f4cbac1ad34205df67b3, only investors.ts.

Evidence local: receipt.json SHA-256 c5783b84ef5614a4b94e32dbe9e7c8156cfea38096e397af0eedc4b5b6f7713c; live.stdout.log 61838c508be2ce9223c049537476f00e04f0c9f2ef3100f4db88ad9af0d7f51a; live.stderr.log e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855; native event log 948dac218ac8dd4716a65b924db9d4a60c0fdaae3d21715a616db273ea4ce343. No credential or raw transcript copied into repo.

**Conclusion:** the old Claude 100-second timeout did not reproduce; a real supervised T3 Claude read task completed and was independently checked against native/projection evidence. Historical hang versus cold start cannot be determined from this run. No timeout raised, no Claude product defect identified.

### Codex: diagnostic harness refused a valid shell wrapper (BUG-041)

Command: `python3 /tmp/flock-t3-codex-complete.s3cuc2fq/run.py`. Live CLI: `t3 thread start --base-dir /private/tmp/flock-t3-codex-complete.s3cuc2fq/t3 --title 'Supervised completion diagnostic' --provider codex --model gpt-6.2-sol --option reasoningEffort=low --wait --json /private/tmp/flock-t3-codex-complete.s3cuc2fq/fixture '<frozen read prompt>'`. Project registration exit 0. CLI exit 2 in 15.495 seconds, stdout exactly `{"threadId":"mcp:8b08a95a-74cc-4f91-8008-62a69c02fcae","runId":"run:thread:mcp%3A8b08a95a-74cc-4f91-8008-62a69c02fcae:ordinal:1","status":"waiting","reply":null,"error":null}`. stderr: `Thread mcp:8b08a95a-74cc-4f91-8008-62a69c02fcae is waiting for an answer. Open it in T3 Code to respond.` Runner reported `Unrecognized shell wrapper; refusing.` Read-only projection showed exact command `/bin/zsh -c "rg --no-config -n -o 'Intentional foundation baseline defect:.*' -- investors.ts"`, correct fixture cwd. Approval was never submitted; shutdown cancelled it and run, server exit 0, listener closed, unchanged fixture. No acknowledgment. The prior temporary validator recognized only -lc, not -c; this was a bug in investigator's temporary diagnostic harness, not Flock.

Preserved failed runner and receipt (SHA-256 aaba5ef03324f9e4f9f468c6487569f658e131862a7aff58cf9d205decce818d); corrected copy `/tmp/flock-t3-codex-complete-fixed.sevv406c/run.py` accepts -c and -lc only with exact frozen quoted rg literal; rejects added commands, redirects, other targets/wrappers/executables, unquoted expression. Offline regression executed the exact extracted old and corrected source blocks against captured command: original false, corrected true; eight corrected cases passed. No live recheck or retry, no permission weakening, no Flock code change. Further Codex attempt needs explicit retry authorization after escalation.

**Boundary:** Direct Codex and T3 Claude completion proven; T3 Codex native starts and approval pauses proven, but not completed read through T3 in these diagnostics. No product-native dispatcher or independent feature QA demonstrated; all five gates retain BLOCKED. The upstream T3 probes don't substitute for Flock intent→dispatch→completion. No gate advanced.

## Live runs from an agent session — 2026-12-30 (supersedes H1's environmental premise)

**The `EPERM` restriction this document is built on is not present in every agent session.** On 2026-12-30 a Claude session, with the user's explicit authorization to run real agents, bound a loopback socket from inside the session (`BOUND 57332`) where the H1 probe had returned `EPERM`, then ran five live tasks that all succeeded: direct `codex exec`, direct `claude -p`, `t3 thread start --provider claudeAgent`, `t3 thread start --provider codex`, and a write-enabled `codex exec` that authored a correct fix to a genuinely failing baseline.

**Three recorded failure modes did not reproduce**: the Codex app-server `Operation not permitted`, the Claude 100-second timeout, and the T3 Codex approval pause that cancelled the run. The approval pause did not occur because the models used a read tool rather than a shell command — **no approval policy was amended**, and none should be.

The earlier entries are **left unedited and were accurate for the environment they describe**; this one supersedes their environmental premise for the current state, per the rule that status history is appended and never erased.

**What has not changed, and is now the whole of the gap:** Flock still cannot dispatch. `run.start` in `apps/cli/src/verification.ts` refuses unconditionally with "Native scheduler/provider dispatch is unavailable in this CLI candidate". Every one of those five runs drove the upstream CLI **directly, not through Flock's adapter**. So the blocker was never purely environmental — it is also missing code, and that code is still missing. B2-08's failure classification, B4-03's independent QA and B4-07's acceptance are all still open, and **no gate was advanced**.

Full record, including what the runs do not establish: [LIVE-PROVIDER-RUNS-2026-12-30.md](LIVE-PROVIDER-RUNS-2026-12-30.md).
