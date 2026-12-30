/**
 * A disposable fixture for trying native dispatch by hand:
 *   pnpm native:trial <directory> setup [read|write]   (Claude only for now)
 *   pnpm native:trial <directory> serve            (leave running)
 *   pnpm native:trial <directory> prepare
 *   pnpm native:trial <directory> start <digest>   (real provider turn)
 *   pnpm native:trial <directory> status | events | reconcile | stop
 *   pnpm native:trial <directory> accept <requestId> | decline <requestId>
 *   pnpm native:trial <directory> advise ["goal"]  (Conductor advice preview)
 *   pnpm native:trial <directory> advise-start <digest>  (real provider turn)
 *   pnpm native:trial <directory> advise-status
 *
 * `setup` approves the acceptance contract of its own synthetic fixture only.
 * Nothing here runs a provider except `start` and `advise-start`.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [directory, step, ...rest] = process.argv.slice(2);
if (!directory || !step) {
  console.error("Usage: pnpm native:trial <directory> <step> [argument]");
  process.exit(2);
}
process.umask(0o077);
const script = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const node = ["--disable-warning=ExperimentalWarning"];

function call(state: string, command: string, input?: object): any {
  const result = spawnSync(
    process.execPath,
    [
      ...node,
      script("./main.ts"),
      state,
      command,
      ...(input ? [JSON.stringify(input)] : []),
    ],
    { encoding: "utf8", timeout: 120_000 },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
  return JSON.parse(result.stdout).result;
}

function setup(): void {
  const mode = rest[0] === "write" ? "write" : "read";
  const base = resolve(directory!);
  mkdirSync(base, { mode: 0o700 });
  const root = realpathSync(base);
  const repo = join(root, "repo");
  const state = join(root, "state");
  mkdirSync(repo);
  mkdirSync(state, { mode: 0o700 });
  const marker = `FLOCK_TRIAL_${randomBytes(8).toString("hex")}`;
  const file = mode === "write" ? "investors.mjs" : "notes.txt";
  writeFileSync(
    join(repo, file),
    mode === "write"
      ? "export function normalize(names) { return names.map(n=>n.trim()).filter(n=>n && !/^\\d/.test(n)); }\n"
      : `${marker}\n`,
  );
  const git = (...args: string[]) => {
    const result = spawnSync("/usr/bin/git", args, {
      cwd: repo,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      },
    });
    if (result.status !== 0) throw new Error(`git ${args[0]} failed`);
  };
  git("init", "--quiet", "--initial-branch=main");
  git("add", ".");
  git("commit", "--quiet", "-m", "baseline");
  if (mode === "write") {
    // Outside the repository and the worktree, so the writer cannot edit it.
    writeFileSync(
      join(root, "check.mjs"),
      `import {test} from 'node:test';
import assert from 'node:assert/strict';
const {normalize} = await import(process.env.FLOCK_CANDIDATE_ROOT + '/investors.mjs');
test('keep numeric investor',()=>assert.deepEqual(normalize(['360 ONE Asset']),['360 ONE Asset']));
test('dedup case insensitive',()=>assert.deepEqual(normalize([' Fund A ','fund a','']),['Fund A']));
test('preserve order',()=>assert.deepEqual(normalize(['A','B']),['A','B']));
`,
    );
  }

  call(state, "init");
  const project = call(state, "project.register", { root: repo });
  const { event } = call(state, "sesh.register", {
    projectId: project.id,
    title: "Native trial",
    idempotencyKey: "trial",
  });
  const sesh = { projectId: project.id, seshId: event.seshId };
  const intent =
    mode === "write"
      ? "In investors.mjs, keep investor names that start with a digit and deduplicate names case-insensitively, keeping the first spelling and the original order"
      : "Read notes.txt and report the marker on its first line exactly";
  const goal = call(state, "goal.add", { ...sesh, intent });
  const scope = [{ path: file, access: mode }];
  const plan = call(state, "plan.propose", {
    ...sesh,
    expectedRevision: 0,
    contract: {
      scope,
      tasks: [
        {
          id: "T",
          role: "backend",
          goalId: goal.goalId,
          goalRevision: goal.revision,
          expectedResult: intent,
          risk: "low",
          scope,
          dependsOn: [],
        },
      ],
    },
  });
  const task = { ...sesh, planRevision: plan.revision, taskId: "T" };
  const definition = call(state, "artifact.put", {
    ...task,
    artifactId: "check",
    expectedRevision: 0,
    kind: "verification.check",
    text: "{}",
  });
  const contract = call(state, "acceptance.propose", {
    ...task,
    expectedRevision: 0,
    criteria: [
      {
        id: "result",
        required: true,
        weightBps: 10000,
        expected: intent,
        check: { id: "manual", version: 1, definition },
      },
    ],
  });
  call(state, "acceptance.decide", {
    ...task,
    revision: contract.revision,
    digest: contract.digest,
    decision: "approved",
  });
  const launch = {
    ...task,
    runKey: "trial-1",
    instanceId: "claudeAgent",
    model: "claude-sonnet-5-6",
    effort: "low",
    timeoutMinutes: mode === "write" ? 30 : 5,
  };
  writeFileSync(
    join(root, "trial.json"),
    JSON.stringify({ mode, marker, launch }, null, 2),
  );
  console.log(
    `Fixture ready (${mode}, ${launch.instanceId}, ${launch.model}).` +
      (mode === "read" ? ` Expected marker: ${marker}` : "") +
      `\nNext, in its own terminal: pnpm native:trial ${root} serve`,
  );
}

if (step === "setup") setup();
else {
  const root = realpathSync(resolve(directory));
  const state = join(root, "state");
  const { launch } = JSON.parse(readFileSync(join(root, "trial.json"), "utf8"));
  const ref = { projectId: launch.projectId, runKey: launch.runKey };
  /** The advice input is kept, so preview and start consent to the same one. */
  const adviceFile = join(root, "advice.json");
  const advice = () => JSON.parse(readFileSync(adviceFile, "utf8"));
  const commands: Record<string, () => unknown> = {
    advise: () => {
      const { context } = call(state, "conductor.context", {
        projectId: launch.projectId,
      });
      const input = {
        projectId: launch.projectId,
        adviceKey: `advice-${randomBytes(4).toString("hex")}`,
        intent: rest[0] ?? "Add a CSV export of the investor names",
        contextId: context.contextId,
        instanceId: launch.instanceId,
        model: launch.model,
        effort: "low",
      };
      writeFileSync(adviceFile, JSON.stringify(input, null, 2));
      return call(state, "conductor.advise.prepare", input);
    },
    "advise-start": () =>
      call(state, "conductor.advise.start", {
        ...advice(),
        approvedDigest: rest[0],
      }),
    "advise-status": () =>
      call(state, "conductor.advise.status", {
        projectId: launch.projectId,
        adviceKey: advice().adviceKey,
      }),
    prepare: () => call(state, "run.prepare", launch),
    start: () =>
      call(state, "run.start", { ...launch, approvedDigest: rest[0] }),
    status: () => call(state, "run.status", ref),
    events: () => call(state, "run.events", ref),
    reconcile: () => call(state, "run.reconcile", ref),
    stop: () =>
      call(state, "run.stop", { ...ref, reason: "stopped by operator" }),
    accept: () =>
      call(state, "run.respond", {
        ...ref,
        requestId: rest[0],
        decision: "accept",
      }),
    decline: () =>
      call(state, "run.respond", {
        ...ref,
        requestId: rest[0],
        decision: "decline",
      }),
  };
  if (step === "serve") {
    const server = spawnSync(
      process.execPath,
      [...node, script("./native-server.ts"), state],
      { stdio: "inherit" },
    );
    process.exit(server.status ?? 1);
  }
  const run = commands[step];
  if (!run) {
    console.error(`Unknown step: ${step}`);
    process.exit(2);
  }
  console.log(JSON.stringify(run(), null, 2));
}
