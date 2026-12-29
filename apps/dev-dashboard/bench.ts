import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type {
  ArtifactRevision,
  AcceptanceContract,
  CheckReceipt,
  Gate,
  GoalRevision,
  PlanRevision,
  Project,
  SeshEvent,
} from "@flock/domain";

const exec = promisify(execFile);
const cli = fileURLToPath(new URL("../cli/src/main.ts", import.meta.url));
const workspace = fileURLToPath(new URL("../../", import.meta.url));
const tests = [
  "keep numeric investor",
  "dedup case insensitive",
  "preserve order",
];
const testSource = `import {test} from 'node:test';
import assert from 'node:assert/strict';
const {normalize} = await import(process.env.FLOCK_CANDIDATE_ROOT + '/investors.mjs');
test('keep numeric investor',()=>assert.deepEqual(normalize(['360 ONE Asset']),['360 ONE Asset']));
test('dedup case insensitive',()=>assert.deepEqual(normalize([' Fund A ','fund a','']),['Fund A']));
test('preserve order',()=>assert.deepEqual(normalize(['A','B']),['A','B']));
`;
const broken =
  "export function normalize(names) { return names.map(n=>n.trim()).filter(n=>n && !/^\\d/.test(n)); }\n";
const repaired =
  "export function normalize(names) { const seen=new Set(); return names.map(n=>n.trim()).filter(n=>{const key=n.toLowerCase(); if(!n||seen.has(key))return false; seen.add(key);return true;}); }\n";
const phases = [
  {
    id: "setup",
    label: "Create project and goal",
    description:
      "Register a disposable Git checkout and propose an acceptance contract.",
  },
  {
    id: "approve",
    label: "Approve acceptance",
    description:
      "Prove that verification is refused before approval, then approve the frozen contract.",
  },
  {
    id: "baseline",
    label: "Reproduce failure",
    description:
      "Run the three independent checks and store the expected failing receipt.",
  },
  {
    id: "repair",
    label: "Record and repair",
    description:
      "Open an issue, record a repair handoff and commit a predefined fixture fix.",
  },
  {
    id: "verify",
    label: "Verify repaired candidate",
    description:
      "Execute the protected checks and close the issue on passing evidence.",
  },
  {
    id: "release",
    label: "Approve fixture release",
    description:
      "Approve the exact current gate and produce a documentation draft.",
  },
] as const;

type Log = {
  id: number;
  at: string;
  operation: string;
  outcome: "success" | "expected refusal" | "failed" | "running";
  detail: string;
  data?: unknown;
};
type SuiteResult = {
  name: string;
  state: "running" | "passed" | "failed";
  output: string;
  durationMs: number | null;
};
type Task = {
  projectId: string;
  seshId: string;
  planRevision: number;
  taskId: string;
};
const suites = {
  scheduler: {
    name: "Scheduler and recovery",
    files: [
      "tests/scheduler.test.ts",
      "tests/recovery.test.ts",
      "tests/faults.test.ts",
    ],
  },
  verification: {
    name: "Verification boundaries",
    files: ["tests/build.test.ts", "tests/verification.test.ts"],
  },
  backend: {
    name: "Backend integration pilot",
    files: ["tests/backend-slice.test.ts"],
  },
} as const;
type Suite = keyof typeof suites;

export class Bench {
  private root = "";
  private task?: Task;
  private base?: ArtifactRevision;
  private candidate?: ArtifactRevision;
  private contract?: AcceptanceContract;
  private failure?: CheckReceipt;
  private gate?: Gate & { releaseReady: boolean };
  private phase = 0;
  private busy = false;
  private error: string | null = null;
  private logs: Log[] = [];
  private nextLog = 1;
  private results: Record<string, SuiteResult> = {};
  private faults: Record<string, string> = {};

  constructor() {
    this.reset();
  }
  get working() {
    return this.busy;
  }
  private reset() {
    if (this.root) rmSync(this.root, { recursive: true, force: true });
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "flock-dev-bench-")));
    for (const name of ["state", "repo", "verifier"])
      mkdirSync(join(this.root, name), { mode: 0o700 });
    this.task = undefined;
    this.base = undefined;
    this.candidate = undefined;
    this.contract = undefined;
    this.failure = undefined;
    this.gate = undefined;
    this.phase = 0;
    this.busy = false;
    this.error = null;
    this.logs = [];
    this.faults = {};
  }
  close() {
    if (!this.busy && this.root)
      rmSync(this.root, { recursive: true, force: true });
  }
  private log(
    operation: string,
    outcome: Log["outcome"],
    detail: string,
    data?: unknown,
  ) {
    this.logs.push({
      id: this.nextLog++,
      at: new Date().toISOString(),
      operation,
      outcome,
      detail,
      ...(data === undefined ? {} : { data }),
    });
    if (this.logs.length > 150) this.logs.shift();
  }
  private async call<T>(
    command: string,
    input: object = {},
    expected?: string,
  ): Promise<T> {
    let stdout = "",
      stderr = "",
      code: number | string = 0;
    try {
      const result = await exec(
        process.execPath,
        [
          "--disable-warning=ExperimentalWarning",
          cli,
          join(this.root, "state"),
          command,
          JSON.stringify(input),
        ],
        {
          cwd: workspace,
          env: { TZ: "UTC", PATH: "/usr/bin:/bin" },
          timeout: 20000,
          maxBuffer: 1024 * 1024,
        },
      );
      stdout = result.stdout;
      stderr = result.stderr;
    } catch (err) {
      const failure = err as {
        code?: number | string;
        stdout?: string;
        stderr?: string;
      };
      code = failure.code ?? 1;
      stdout = failure.stdout ?? "";
      stderr = failure.stderr ?? "";
    }
    if (code === 0 && !expected) {
      const parsed = JSON.parse(stdout) as { ok: boolean; result: T };
      if (!parsed.ok) throw new Error(command + " did not return success");
      this.log(
        command,
        "success",
        "Backend returned a persisted result",
        parsed.result,
      );
      return parsed.result;
    }
    if (code === 2 && expected) {
      const parsed = JSON.parse(stderr) as {
        error: { code: string; message: string };
      };
      if (parsed.error.code === expected) {
        this.log(
          command,
          "expected refusal",
          parsed.error.message,
          parsed.error,
        );
        return undefined as T;
      }
    }
    this.log(
      command,
      "failed",
      "Unexpected backend outcome (" + String(code) + ")",
      { stdout: stdout.slice(0, 1500), stderr: stderr.slice(0, 1500) },
    );
    throw new Error(command + " did not produce the expected outcome");
  }
  private async git(...args: string[]) {
    await exec("/usr/bin/git", args, {
      cwd: join(this.root, "repo"),
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_AUTHOR_NAME: "Disposable Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.invalid",
        GIT_COMMITTER_NAME: "Disposable Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      },
      timeout: 10000,
      maxBuffer: 1024 * 1024,
    });
    this.log("git " + args[0], "success", "Disposable fixture only");
  }
  private artifact(artifactId: string) {
    return { artifactId, expectedRevision: 0 };
  }
  private runInput(candidate: ArtifactRevision) {
    return {
      ...this.task!,
      candidate,
      criterionId: "checks",
      trustedFixture: true,
    };
  }
  private async executeStep() {
    const task = () => this.task!;
    if (this.phase === 0) {
      await this.git("init", "--quiet", "--initial-branch=main");
      writeFileSync(join(this.root, "repo", "investors.mjs"), broken);
      writeFileSync(join(this.root, "verifier", "checks.mjs"), testSource);
      await this.git("add", "investors.mjs");
      await this.git("commit", "--quiet", "-m", "baseline");
      await this.call("init");
      const p = await this.call<Project>("project.register", {
        root: join(this.root, "repo"),
      });
      const { event } = await this.call<{ event: SeshEvent }>("sesh.register", {
        projectId: p.id,
        title: "Developer fixture · investor names",
        idempotencyKey: "bench",
      });
      const scope = { projectId: p.id, seshId: event.seshId };
      const g = await this.call<GoalRevision>("goal.add", {
        ...scope,
        intent:
          "Preserve numeric investor names and deduplicate case-insensitively",
      });
      const plan = await this.call<PlanRevision>("plan.propose", {
        ...scope,
        expectedRevision: 0,
        contract: {
          scope: [{ path: "investors.mjs", access: "write" }],
          tasks: [
            {
              id: "INVESTOR-01",
              role: "backend",
              goalId: g.goalId,
              goalRevision: g.revision,
              expectedResult: "All three investor checks pass",
              risk: "low",
              scope: [{ path: "investors.mjs", access: "write" }],
              dependsOn: [],
            },
          ],
        },
      });
      this.task = {
        ...scope,
        planRevision: plan.revision,
        taskId: "INVESTOR-01",
      };
      this.base = await this.call<ArtifactRevision>("candidate.capture", {
        ...task(),
        ...this.artifact("baseline"),
      });
      const definition = await this.call<ArtifactRevision>("check.freeze", {
        ...task(),
        ...this.artifact("checks"),
        trustedFixture: true,
        verifierRoot: join(this.root, "verifier"),
        entry: "checks.mjs",
        paths: ["checks.mjs"],
        timeoutMs: 5000,
        expectedTests: tests,
        baseline: { candidate: this.base, failures: tests.slice(0, 2) },
      });
      this.contract = await this.call<AcceptanceContract>(
        "acceptance.propose",
        {
          ...task(),
          expectedRevision: 0,
          criteria: [
            {
              id: "checks",
              required: true,
              weightBps: 10000,
              expected: "All three checks pass",
              check: { id: "node", version: 1, definition },
            },
          ],
        },
      );
    } else if (this.phase === 1) {
      await this.call(
        "verification.run",
        this.runInput(this.base!),
        "needs_approval",
      );
      await this.call("acceptance.decide", {
        ...task(),
        revision: this.contract!.revision,
        digest: this.contract!.digest,
        decision: "approved",
      });
    } else if (this.phase === 2) {
      this.failure = await this.call<CheckReceipt>(
        "verification.run",
        this.runInput(this.base!),
      );
      if (this.failure.status !== "BASELINE_FAIL")
        throw new Error("Baseline did not reproduce");
      this.gate = await this.call("verification.gate", {
        ...task(),
        candidate: this.base,
      });
    } else if (this.phase === 3) {
      await this.call("feedback.open", {
        ...task(),
        failureReceipt: this.failure!.id,
        expected: "Keep numeric names",
        actual: "Numeric names dropped",
        reproduction: "keep numeric investor",
      });
      await this.call("repair.request", {
        ...task(),
        failureReceipt: this.failure!.id,
      });
      writeFileSync(join(this.root, "repo", "investors.mjs"), repaired);
      this.log(
        "fixture.repair",
        "success",
        "Predefined repair applied by the test bench, not a native agent",
      );
      await this.git("add", "investors.mjs");
      await this.git("commit", "--quiet", "-m", "fixture repair");
      this.candidate = await this.call("candidate.capture", {
        ...task(),
        ...this.artifact("repaired"),
      });
      this.gate = undefined;
    } else if (this.phase === 4) {
      const receipt = await this.call<CheckReceipt>(
        "verification.run",
        this.runInput(this.candidate!),
      );
      if (receipt.status !== "PASS")
        throw new Error("Repaired candidate did not pass");
      const issue = this.records().find((x) => x.name === "Issues")?.rows[0] as
        | { issueId?: string }
        | undefined;
      if (!issue?.issueId)
        throw new Error("Issue not found in persisted history");
      await this.call("feedback.close", {
        ...task(),
        issueId: issue.issueId,
        passingReceipt: receipt.id,
      });
      this.gate = await this.call("verification.gate", {
        ...task(),
        candidate: this.candidate,
      });
    } else if (this.phase === 5) {
      if (!this.gate?.ready)
        throw new Error("Current fixture evidence is blocked");
      await this.call("release.decide", {
        ...task(),
        candidate: this.candidate,
        gateDigest: this.gate.digest,
        decision: "approved",
      });
      this.gate = await this.call("verification.gate", {
        ...task(),
        candidate: this.candidate,
      });
      await this.call("docs.propose", {
        ...task(),
        candidate: this.candidate,
        ...this.artifact("docs-draft"),
      });
    }
    this.phase++;
  }
  private async runSuite(key: Suite) {
    const spec = suites[key],
      start = Date.now();
    this.results[key] = {
      name: spec.name,
      state: "running",
      output: "",
      durationMs: null,
    };
    this.log(
      spec.name,
      "running",
      "Running actual local tests in separate disposable fixtures",
    );
    try {
      const { stdout, stderr } = await exec(
        process.execPath,
        ["--test", ...spec.files.map((f) => resolve(workspace, f))],
        {
          cwd: workspace,
          env: { PATH: "/usr/bin:/bin", TZ: "UTC" },
          timeout: 90000,
          maxBuffer: 2 * 1024 * 1024,
        },
      );
      this.results[key] = {
        name: spec.name,
        state: "passed",
        output: (stdout + "\n" + stderr).slice(-24000),
        durationMs: Date.now() - start,
      };
      this.log(spec.name, "success", "Test process exited 0");
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string };
      this.results[key] = {
        name: spec.name,
        state: "failed",
        output: ((err.stdout ?? "") + "\n" + (err.stderr ?? "")).slice(-24000),
        durationMs: Date.now() - start,
      };
      this.log(spec.name, "failed", "Test process did not pass");
    }
  }
  start(action: string): boolean {
    if (this.busy) return false;
    if (action === "reset") {
      this.reset();
      return true;
    }
    if (!this.actions().some((a) => a.id === action && !a.disabled))
      return false;
    this.busy = true;
    void (async () => {
      try {
        if (action === "all") {
          while (this.phase < phases.length) await this.executeStep();
        } else if (action === "next") await this.executeStep();
        else if (action === "stale") {
          await this.call(
            "verification.gate",
            { ...this.task!, candidate: this.base },
            "stale_revision",
          );
          this.faults.stale = "Refused as expected";
        } else if (action === "tamper") {
          const testPath = join(this.root, "verifier", "checks.mjs");
          writeFileSync(testPath, testSource + "// deliberate mutation\n");
          try {
            const receipt = await this.call<CheckReceipt>(
              "verification.run",
              this.runInput(this.candidate!),
            );
            if (receipt.status !== "TAMPERED")
              throw new Error("Tamper was not refused");
            await this.call(
              "verification.gate",
              { ...this.task!, candidate: this.candidate },
              "needs_approval",
            );
            this.faults.tamper = "TAMPERED receipt retained; check restored";
          } finally {
            writeFileSync(testPath, testSource);
          }
        } else if (action.startsWith("suite:"))
          await this.runSuite(action.slice(6) as Suite);
      } catch (error) {
        this.error =
          error instanceof Error ? error.message : "Unexpected error";
        this.log("bench", "failed", this.error);
      } finally {
        this.busy = false;
      }
    })();
    return true;
  }
  private actions() {
    return [
      { id: "next", disabled: !!this.error || this.phase >= phases.length },
      { id: "all", disabled: !!this.error || this.phase >= phases.length },
      { id: "reset", disabled: false },
      { id: "stale", disabled: this.phase < 4 || !!this.error },
      // Run only before final verification; the tampered receipt supersedes an earlier pass.
      { id: "tamper", disabled: this.phase !== 4 || !!this.error },
      ...Object.keys(suites).map((key) => ({
        id: "suite:" + key,
        disabled: false,
      })),
    ].map((a) => ({ ...a, disabled: a.disabled || this.busy }));
  }
  private records(): { name: string; rows: Record<string, unknown>[] }[] {
    const dbPath = join(this.root, "state", "store.sqlite");
    if (!existsSync(dbPath)) return [];
    // Only read the disposable fixture store. Never open an arbitrary path or execute client SQL.
    try {
      using db = new DatabaseSync(dbPath, { readOnly: true });
      const query = (sql: string) =>
        db.prepare(sql).all() as Record<string, unknown>[];
      const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
      const plans = query(
        "SELECT sesh_id,revision,contract,digest FROM plan_revisions ORDER BY revision LIMIT 50",
      );
      const events = query(
        "SELECT sequence,id,kind,event_key,observed_at,payload FROM verification_events ORDER BY sequence LIMIT 200",
      ).map(
        (row): Record<string, unknown> => ({
          ...row,
          payload: parse(row.payload),
        }),
      );
      const issues = events
        .filter((e) => e.kind === "issue_open")
        .map((e) => {
          const payload = e.payload as Record<string, unknown>;
          const closure = events.find(
            (x) => x.kind === "issue_close" && x.event_key === e.event_key,
          );
          return {
            ...payload,
            issueId: payload.id,
            state: closure ? "closed" : "open",
          };
        });
      return [
        {
          name: "Projects",
          rows: query("SELECT id,canonical_root,dirty FROM projects LIMIT 50"),
        },
        {
          name: "Seshes",
          rows: query(
            "SELECT id,title,status,version,changed_at FROM seshes LIMIT 50",
          ),
        },
        {
          name: "Goals",
          rows: query(
            "SELECT goal_id,revision,intent,created_at FROM goal_revisions LIMIT 50",
          ),
        },
        {
          name: "Tasks",
          rows: plans.flatMap((p) =>
            (
              parse(p.contract) as { tasks: Record<string, unknown>[] }
            ).tasks.map((t) => ({ ...t, planRevision: p.revision })),
          ),
        },
        {
          name: "Agent runs",
          rows: query(
            "SELECT run_id,task_id,workflow,dispatch_state,stage,step,scheduler_namespace,scheduler_version FROM runs LIMIT 100",
          ),
        },
        {
          name: "Approvals",
          rows: query(
            "SELECT task_id,revision,decision,actor,decided_at FROM acceptance_approvals LIMIT 100",
          ),
        },
        {
          name: "Operational approvals",
          rows: query(
            "SELECT task_id,operation,state,created_at,decided_at FROM approval_requests LIMIT 100",
          ),
        },
        {
          name: "Verification receipts",
          rows: events
            .filter((e) => e.kind === "receipt")
            .map((e) => e.payload as Record<string, unknown>),
        },
        { name: "Issues", rows: issues },
        {
          name: "Artifacts",
          rows: query(
            "SELECT artifact_id,revision,kind,digest,created_at FROM artifact_revisions LIMIT 100",
          ),
        },
        {
          name: "Domain events",
          rows: query(
            "SELECT seq,type,status,created_at FROM domain_events LIMIT 100",
          ),
        },
        { name: "Verification events", rows: events },
      ];
    } catch (e) {
      return [
        {
          name: "Inspection error",
          rows: [
            {
              error:
                e instanceof Error
                  ? e.message
                  : "Unable to inspect fixture store",
            },
          ],
        },
      ];
    }
  }
  snapshot() {
    return {
      phase: this.phase,
      phases,
      busy: this.busy,
      error: this.error,
      gate: this.gate ?? null,
      logs: this.logs,
      records: this.records(),
      faults: this.faults,
      suites: Object.entries(suites).map(([key, s]) => ({
        key,
        name: s.name,
        result: this.results[key] ?? null,
      })),
      actions: this.actions(),
      nativeDispatch: "unavailable",
      mode: "disposable trusted fixture",
    };
  }
}
