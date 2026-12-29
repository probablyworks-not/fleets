import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { openStore, sqliteSignals } from "@flock/store";
import { signalService, SignalError, type RequestInput } from "@flock/runtime";
import type { DatabaseSync } from "node:sqlite";

const bases: string[] = [];

after(async () => {
  for (const base of bases) await rm(base, { recursive: true, force: true });
});

const digest = "a".repeat(64);
const other = "b".repeat(64);

/** A controllable clock so deadlines are exact, not timing-dependent. */
function clockAt(startMs: number): {
  now: () => Date;
  advance(ms: number): void;
} {
  let at = startMs;
  return {
    now: () => new Date(at),
    advance(ms: number) {
      at += ms;
    },
  };
}

function ids(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function seed(db: DatabaseSync): void {
  db.prepare("INSERT INTO projects (id, canonical_root) VALUES (?, ?)").run(
    "p",
    "/tmp/p",
  );
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s", "p", "Signals fixture", "2026-12-28T00:00:00.000Z");
  db.prepare(
    "INSERT INTO seshes (id, project_id, title, status, version, changed_at) VALUES (?,?,?,'draft',1,?)",
  ).run("s2", "p", "Second fixture", "2026-12-28T00:00:00.000Z");
}

async function harness(startMs = Date.parse("2026-12-28T00:00:00.000Z")) {
  const path = await mkdtemp(join(tmpdir(), "flock-signal-"));
  bases.push(path);
  const db = openStore(join(path, "store.db"));
  seed(db);
  const clock = clockAt(startMs);
  const service = signalService(sqliteSignals(db), clock.now, ids("sig"));
  return { db, clock, service };
}

function ask(overrides: Partial<RequestInput> = {}): RequestInput {
  return {
    projectId: "p",
    requestKey: "push/main",
    seshId: "s",
    planRevision: 1,
    taskId: "T-1",
    operation: "vcs.push",
    targetDigest: digest,
    contractVersion: 3,
    summary: "Push 2 commits to origin/main",
    requestedBy: "conductor",
    deadlineSeconds: 600,
    validForSeconds: 300,
    ...overrides,
  };
}

test("raising a request pauses and performs nothing", async () => {
  const { service } = await harness();
  const raised = service.raise(ask());
  assert.equal(raised.created, true);
  assert.equal(raised.request.state, "pending");
  assert.equal(raised.request.validUntil, null);
  assert.equal(raised.earlySignals.length, 0);

  const gate = service.gate("p", "push/main");
  assert.equal(gate.state, "paused");
  assert.equal(gate.reason, "awaiting_decision");

  // The effect is never reached while the request is pending.
  let performed = 0;
  await assert.rejects(
    () => service.resume("p", "push/main", () => (performed += 1)),
    (error: unknown) =>
      error instanceof SignalError && error.code === "not_approved",
  );
  assert.equal(performed, 0);
});

test("raising the same request key again asks nobody a second time", async () => {
  const { service } = await harness();
  const first = service.raise(ask());
  const second = service.raise(ask());
  assert.equal(second.created, false);
  assert.equal(second.request.requestId, first.request.requestId);

  // A different question may not reuse a live key.
  assert.throws(
    () => service.raise(ask({ targetDigest: other })),
    (error: unknown) =>
      error instanceof SignalError && error.code === "conflict",
  );
});

test("a request key cannot be reaimed at another task (BUG-011)", async () => {
  const { service } = await harness();
  service.raise(ask());
  service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  // An approval given for sesh s / task T-1 must not authorize another task,
  // even when the operation, digest and contract version all match.
  for (const reaimed of [
    ask({ taskId: "T-OTHER" }),
    ask({ seshId: "s2" }),
    ask({ planRevision: 2 }),
  ]) {
    assert.throws(
      () => service.raise(reaimed),
      (error: unknown) =>
        error instanceof SignalError && error.code === "conflict",
    );
  }
  // The original approval is untouched.
  assert.equal(service.read("p", "push/main").taskId, "T-1");
});

test("a signal key cannot be reused for another request (BUG-012)", async () => {
  const { service } = await harness();
  service.raise(ask({ requestKey: "push/a" }));
  service.raise(ask({ requestKey: "push/b", taskId: "T-2" }));
  service.deliver({
    projectId: "p",
    signalKey: "shared",
    requestKey: "push/a",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  // Reusing the key for another question must be refused rather than
  // reported as a duplicate of a decision made about something else.
  assert.throws(
    () =>
      service.deliver({
        projectId: "p",
        signalKey: "shared",
        requestKey: "push/b",
        kind: "approve",
        actor: "yash",
        contractVersion: 3,
      }),
    (error: unknown) =>
      error instanceof SignalError && error.code === "conflict",
  );
  assert.equal(service.gate("p", "push/b").state, "paused");
  assert.equal(service.history("p", "push/b").length, 0);
});

test("an approval opens the gate and the effect runs once", async () => {
  const { service } = await harness();
  service.raise(ask());
  const delivered = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(delivered.signal.disposition, "applied");
  assert.equal(delivered.request?.state, "approved");
  assert.equal(delivered.request?.decidedBy, "yash");
  assert.ok(delivered.request?.validUntil);

  assert.equal(service.gate("p", "push/main").state, "open");
  const effects: string[] = [];
  const result = await service.resume("p", "push/main", (request) => {
    effects.push(request.targetDigest);
    return "pushed";
  });
  assert.equal(result, "pushed");
  assert.deepEqual(effects, [digest]);
});

test("a duplicate signal has no second effect", async () => {
  const { service } = await harness();
  service.raise(ask());
  const first = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  const again = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    // Even a different answer under the same key changes nothing.
    kind: "decline",
    actor: "someone-else",
    contractVersion: 3,
  });
  assert.equal(again.signal.signalId, first.signal.signalId);
  assert.equal(again.signal.kind, "approve");
  assert.equal(again.request?.state, "approved");
  assert.equal(service.history("p", "push/main").length, 1);
});

test("a second distinct signal cannot overturn a decision", async () => {
  const { service } = await harness();
  service.raise(ask());
  service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "decline",
    actor: "yash",
    contractVersion: 3,
  });
  const second = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/2",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(second.signal.disposition, "refused");
  assert.equal(second.request?.state, "declined");
  const gate = service.gate("p", "push/main");
  assert.equal(gate.state, "refused");
  assert.equal(gate.reason, "declined");
});

test("an early signal is retained but never applied", async () => {
  const { service } = await harness();
  const early = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(early.signal.disposition, "early");
  assert.equal(early.request, null);

  // The request that follows is still pending: an answer that predates the
  // question cannot be an answer to it.
  const raised = service.raise(ask());
  assert.equal(raised.request.state, "pending");
  assert.equal(raised.earlySignals.length, 1);
  assert.equal(raised.earlySignals[0]?.kind, "approve");
  assert.equal(service.gate("p", "push/main").state, "paused");

  let performed = 0;
  await assert.rejects(() =>
    service.resume("p", "push/main", () => (performed += 1)),
  );
  assert.equal(performed, 0);
});

test("a signal answering another contract version is stale", async () => {
  const { service } = await harness();
  service.raise(ask());
  const stale = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 2,
  });
  assert.equal(stale.signal.disposition, "stale");
  assert.equal(stale.request?.state, "pending");
  assert.equal(service.gate("p", "push/main").state, "paused");
});

test("a pending request times out and a late approval is refused", async () => {
  const { clock, service } = await harness();
  service.raise(ask({ deadlineSeconds: 60 }));
  clock.advance(61_000);

  const gate = service.gate("p", "push/main");
  assert.equal(gate.state, "refused");
  assert.equal(gate.reason, "timed_out");

  const late = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(late.signal.disposition, "refused");
  assert.equal(late.request?.state, "timed_out");

  let performed = 0;
  await assert.rejects(
    () => service.resume("p", "push/main", () => (performed += 1)),
    (error: unknown) =>
      error instanceof SignalError && error.code === "expired",
  );
  assert.equal(performed, 0);
});

test("expire settles overdue requests and leaves live ones alone", async () => {
  const { clock, service } = await harness();
  service.raise(ask({ requestKey: "push/main", deadlineSeconds: 60 }));
  service.raise(
    ask({ requestKey: "push/other", taskId: "T-2", deadlineSeconds: 600 }),
  );
  clock.advance(61_000);
  const settled = service.expire("p");
  assert.equal(settled.length, 1);
  assert.equal(settled[0]?.requestKey, "push/main");
  assert.equal(settled[0]?.state, "timed_out");
  assert.equal(service.read("p", "push/other").state, "pending");

  // Timing out is final: a sweep never turns into an approval.
  assert.deepEqual(service.expire("p"), []);
});

test("an approval expires and stops authorizing the effect", async () => {
  const { clock, service } = await harness();
  service.raise(ask({ validForSeconds: 120 }));
  service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(service.gate("p", "push/main").state, "open");
  clock.advance(120_000);
  const gate = service.gate("p", "push/main");
  assert.equal(gate.state, "refused");
  assert.equal(gate.reason, "approval_expired");

  let performed = 0;
  await assert.rejects(
    () => service.resume("p", "push/main", () => (performed += 1)),
    (error: unknown) =>
      error instanceof SignalError && error.code === "expired",
  );
  assert.equal(performed, 0);
});

test("a cancel signal closes the gate for good", async () => {
  const { service } = await harness();
  service.raise(ask());
  const cancelled = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "cancel",
    actor: "yash",
    contractVersion: 3,
    note: "no longer needed",
  });
  assert.equal(cancelled.request?.state, "cancelled");
  assert.equal(cancelled.request?.validUntil, null);
  assert.equal(service.gate("p", "push/main").reason, "cancelled");

  // Withdrawing an already decided request is a no-op, not an error.
  const withdrawn = service.cancel("p", "push/main", "withdrawn");
  assert.equal(withdrawn.state, "cancelled");
  assert.equal(withdrawn.decisionReason, "no longer needed");
});

test("cancel withdraws a pending request", async () => {
  const { service } = await harness();
  service.raise(ask());
  const withdrawn = service.cancel("p", "push/main", "plan revised");
  assert.equal(withdrawn.state, "cancelled");
  assert.equal(withdrawn.decisionReason, "plan revised");
  const later = service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "approve",
    actor: "yash",
    contractVersion: 3,
  });
  assert.equal(later.signal.disposition, "refused");
  assert.equal(later.request?.state, "cancelled");
});

test("malformed requests and signals are refused", async () => {
  const { service } = await harness();
  assert.throws(
    () => service.raise(ask({ targetDigest: "short" })),
    (error: unknown) =>
      error instanceof SignalError && error.code === "invalid_input",
  );
  assert.throws(
    () => service.raise(ask({ contractVersion: 0 })),
    (error: unknown) =>
      error instanceof SignalError && error.code === "invalid_input",
  );
  assert.throws(
    () => service.raise(ask({ deadlineSeconds: 604_801 })),
    (error: unknown) =>
      error instanceof SignalError && error.code === "invalid_input",
  );
  assert.throws(
    () => service.raise(ask({ summary: "control\u0007char" })),
    (error: unknown) =>
      error instanceof SignalError && error.code === "invalid_input",
  );
  service.raise(ask());
  assert.throws(
    () =>
      service.deliver({
        projectId: "p",
        signalKey: "ui/decision/1",
        requestKey: "push/main",
        kind: "yes" as "approve",
        actor: "yash",
        contractVersion: 3,
      }),
    (error: unknown) =>
      error instanceof SignalError && error.code === "invalid_input",
  );
  // Nothing invalid was recorded.
  assert.equal(service.history("p", "push/main").length, 0);
});

test("unknown requests are not found rather than silently open", async () => {
  const { service } = await harness();
  assert.throws(
    () => service.gate("p", "nope"),
    (error: unknown) =>
      error instanceof SignalError && error.code === "not_found",
  );
  await assert.rejects(
    () => service.resume("p", "nope", () => 1),
    (error: unknown) =>
      error instanceof SignalError && error.code === "not_found",
  );
});

test("the store refuses to rewrite a decision or forget a signal", async () => {
  const { db, service } = await harness();
  service.raise(ask());
  service.deliver({
    projectId: "p",
    signalKey: "ui/decision/1",
    requestKey: "push/main",
    kind: "decline",
    actor: "yash",
    contractVersion: 3,
  });
  const id = service.read("p", "push/main").requestId;
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE approval_requests SET state = 'approved' WHERE request_id = ?",
        )
        .run(id),
    /decided approval request cannot change state/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE approval_requests SET contract_version = 9 WHERE request_id = ?",
        )
        .run(id),
    /approval question is immutable/,
  );
  assert.throws(
    () => db.prepare("DELETE FROM approval_signals").run(),
    /Signal history is retained/,
  );
  assert.throws(
    () => db.prepare("UPDATE approval_signals SET kind = 'approve'").run(),
    /never rewritten/,
  );
  assert.throws(
    () => db.prepare("DELETE FROM approval_requests").run(),
    /Approval history is retained/,
  );
});
