# Trying native dispatch by hand

For the Flock owner and an independent verifier. Uses a disposable synthetic
fixture. Only the `start` step contacts a provider, and it uses your existing
native Claude or Codex subscription. Run it from a plain terminal at the
repository root.

```sh
TRIAL=/private/tmp/flock-trial-1            # must not exist yet; Claude only
pnpm native:trial $TRIAL setup read         # or: setup write
pnpm native:trial $TRIAL serve              # terminal 1, leave running

pnpm native:trial $TRIAL prepare            # terminal 2; read the launch
pnpm native:trial $TRIAL start <digest>     # real provider turn
pnpm native:trial $TRIAL status             # repeat until a terminal stage
pnpm native:trial $TRIAL events
```

`prepare` creates nothing. Its digest covers the prompt, provider, model,
effort, base commit and bounds; `start` refuses any other digest.

If `status` shows a permission request, read its `detail`, then
`accept <requestId>` or `decline <requestId>`. Nothing is approved for you.
`stop` cancels. `reconcile` settles an unknown dispatch and never redispatches.
Call `status` once after a run ends: that records the result and releases the
worktree lease, and a new run is refused until it has.

**Bounds of one `start`:** one run, up to two provider turns (T3 0.1.18 retries
a failed turn once by itself), and the fixture's step timeout: 5 minutes for
`read`, 30 for `write`. Time waiting for your answer counts. A new
attempt needs a new run key and a new consent. Edit `runKey` in
`$TRIAL/trial.json`.

## What a pass looks like

- Read: `stage` `completed`, `attempt` `succeeded`, `reply` contains the marker
  printed by `setup`, `changed` empty, `repositoryUnchanged` true.
- Write: `changed` is exactly `investors.mjs`, `outOfScope` empty, then run the
  check yourself against the worktree shown by `status`:
  `FLOCK_CANDIDATE_ROOT=<worktreePath> node --test $TRIAL/check.mjs`
  (before the run, against `$TRIAL/repo`, it fails 2 of 3).

`verified` is always false. A finished run is not a verified result.

## Not covered

No Flock-recorded verification of a writer's worktree yet: `verification.run`
accepts only the registered repository root. No context pack or memory reaches
the agent. Tasks with dependencies are refused. The frontend cannot start or
watch a run (UI-3 and UI-4 are gated).

## Conductor advice

With the same server running:

```sh
pnpm native:trial $TRIAL advise "Add a CSV export of the investor names"  # preview
pnpm native:trial $TRIAL advise-start <digest>                            # real turn
pnpm native:trial $TRIAL advise-status                                    # until settled
```

`ready` shows the suggestion and suggested roles. It creates nothing: feed its
`propose` object to `conductor.propose`, then confirm. `refused` gives the
reason; nothing is retried.
