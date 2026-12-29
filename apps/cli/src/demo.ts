import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AcceptanceContract,
  ArtifactRevision,
  ContractApproval,
  GoalRevision,
  PlanRevision,
  Project,
  Sesh,
  SeshEvent,
  SeshProjection,
  TaskContract,
} from "@flock/domain";

export function runDemo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flock-cli-demo-")));
  const state = join(root, "state");
  const repository = join(root, "repo");
  mkdirSync(state, { mode: 0o700 });
  mkdirSync(repository);
  try {
    execFileSync("/usr/bin/git", ["init", "--quiet", "--template="], {
      cwd: repository,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
      },
      stdio: "pipe",
    });
    writeFileSync(join(repository, "fixture.txt"), "synthetic fixture\n");
    const entry = fileURLToPath(new URL("./main.ts", import.meta.url));
    function call<T>(command: string, input: object = {}): T {
      const stdout = execFileSync(
        process.execPath,
        [
          "--disable-warning=ExperimentalWarning",
          entry,
          state,
          command,
          JSON.stringify(input),
        ],
        {
          env: { TZ: "UTC" },
          encoding: "utf8",
          timeout: 15_000,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      const response: { ok: boolean; result: T } = JSON.parse(stdout);
      assert.equal(response.ok, true);
      return response.result;
    }
    const initialized = call<{ schemaVersion: number }>("init");
    const project = call<Project>("project.register", { root: repository });
    const register = {
      projectId: project.id,
      title: "Synthetic Sesh",
      idempotencyKey: "create-fixture",
    };
    const created = call<{ event: SeshEvent; replayed: boolean }>(
      "sesh.register",
      register,
    );
    const scope = { projectId: project.id, seshId: created.event.seshId };
    const goal = call<GoalRevision>("goal.add", {
      ...scope,
      intent: "Verify the synthetic fixture",
    });
    const plan = call<PlanRevision>("plan.propose", {
      ...scope,
      expectedRevision: 0,
      contract: {
        scope: [{ path: "fixture.txt", access: "read" }],
        tasks: [
          {
            id: "check-fixture",
            role: "verifier",
            goalId: goal.goalId,
            goalRevision: goal.revision,
            expectedResult: "Exact fixture bytes",
            risk: "low",
            scope: [{ path: "fixture.txt", access: "read" }],
            dependsOn: [],
          },
        ],
      },
    });
    const artifact = call<ArtifactRevision>("artifact.put-file", {
      ...scope,
      artifactId: "fixture-definition",
      expectedRevision: 0,
      kind: "check-definition",
      path: "fixture.txt",
    });
    const task = {
      ...scope,
      planRevision: plan.revision,
      taskId: "check-fixture",
    };
    const contract = call<AcceptanceContract>("acceptance.propose", {
      ...task,
      expectedRevision: 0,
      criteria: [
        {
          id: "exact-bytes",
          expected: "Synthetic fixture bytes",
          required: true,
          weightBps: 10_000,
          check: { id: "fixture-read", version: 1, definition: artifact },
        },
      ],
    });
    const ref = {
      ...task,
      revision: contract.revision,
      digest: contract.digest,
    };
    const approval = call<ContractApproval>("acceptance.decide", {
      ...ref,
      decision: "approved",
    });

    // Each invocation starts a fresh process and opens the same store afresh.
    const replay = call<typeof created>("sesh.register", register);
    const persisted = call<Sesh>("sesh.get", scope);
    const recoveredPlan = call<PlanRevision>("plan.get", {
      ...scope,
      revision: plan.revision,
    });
    const recoveredArtifact = call<{
      revision: ArtifactRevision;
      bytesBase64: string;
    }>("artifact.open", {
      ...scope,
      artifactId: artifact.artifactId,
      revision: artifact.revision,
    });
    const recoveredContract = call<{
      contract: AcceptanceContract;
      approval: ContractApproval;
    }>("acceptance.get", { ...task, revision: contract.revision });
    const required = call<AcceptanceContract["criteria"]>(
      "acceptance.required",
      ref,
    );
    const ready = call<TaskContract[]>("plan.ready", {
      ...scope,
      planRevision: plan.revision,
      tasks: [],
    });
    assert.equal(created.replayed, false);
    assert.deepEqual(replay, { ...created, replayed: true });
    assert.equal(persisted.id, scope.seshId);
    assert.equal(call<Project>("project.get", scope).id, project.id);
    assert.deepEqual(recoveredPlan, plan);
    assert.deepEqual(recoveredArtifact.revision, artifact);
    assert.equal(
      Buffer.from(recoveredArtifact.bytesBase64, "base64").toString(),
      "synthetic fixture\n",
    );
    assert.deepEqual(recoveredContract, { contract, approval });
    assert.deepEqual(
      required.map((item) => item.id),
      ["exact-bytes"],
    );
    assert.deepEqual(
      ready.map((item) => item.id),
      ["check-fixture"],
    );
    assert.deepEqual(call<SeshEvent[]>("event.pending", scope), [
      created.event,
    ]);
    assert.equal(
      call<boolean>("event.project", { ...scope, eventId: created.event.id }),
      true,
    );
    const projection = call<SeshProjection>("projection.get", scope);
    assert.equal(projection.seshId, scope.seshId);
    assert.equal(projection.status, "draft");
    assert.equal(
      call<boolean>("event.acknowledge", {
        ...scope,
        eventId: created.event.id,
      }),
      true,
    );
    assert.deepEqual(call<SeshEvent[]>("event.pending", scope), []);

    return {
      schemaVersion: initialized.schemaVersion,
      projectPersisted: true,
      status: persisted.status,
      goalRevision: goal.revision,
      planRevision: recoveredPlan.revision,
      artifactDigest: recoveredArtifact.revision.digest,
      contractRevision: recoveredContract.contract.revision,
      approval: recoveredContract.approval.decision,
      requiredChecks: required.map((item) => item.id),
      readyTasks: ready.map((item) => item.id),
      commandReplayed: replay.replayed,
      projection: projection.status,
      pendingEvents: 0,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  process.stdout.write(JSON.stringify(runDemo(), null, 2) + "\n");
}
