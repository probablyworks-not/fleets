// B5-09 — observed provider usage: a repeated poll is not a second event, a
// changed report is a correction rather than an overwrite, and a count the
// provider never reported stays unknown instead of becoming zero. Every
// assertion reads actual persisted state from a real SQLite store.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  ProviderError,
  observeUsage,
  providerUsage,
  usageObserver,
  usageReportDigest,
} from "@flock/runtime";
import type { RunSnapshot, UsageReport } from "@flock/runtime";
import { openStore, sqliteUsage } from "@flock/store";

function openFixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "flock-usage-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openStore(join(dir, "store.sqlite"));
  t.after(() => {
    if (db.isOpen) db.close();
  });
  db.exec(
    "INSERT INTO projects (id, canonical_root) VALUES ('project', '/synthetic')",
  );
  let nowMs = Date.parse("2026-12-30T12:00:00Z");
  const store = sqliteUsage(db);
  const usage = providerUsage(
    store,
    (() => {
      let n = 0;
      return () => `usage-${String(++n).padStart(3, "0")}`;
    })(),
    () => new Date((nowMs += 1000)),
  );
  return { db, store, usage };
}

function report(overrides: Partial<UsageReport> = {}): UsageReport {
  return {
    projectId: "project",
    runId: "run-1",
    taskId: "backend",
    attempt: 1,
    provider: "codex",
    nativeThreadId: "thread-1",
    nativeTurnId: "turn-1",
    model: "gpt-6.2-sol",
    effort: "low",
    inputTokens: 1_000,
    cachedInputTokens: 200,
    outputTokens: 300,
    reasoningOutputTokens: 50,
    startedAt: "2026-12-30T11:59:00Z",
    endedAt: "2026-12-30T11:59:12Z",
    ...overrides,
  };
}

test("polling the same unchanged turn records one event, not many", (t) => {
  const { db, usage } = openFixture(t);
  const first = usage.record(report());
  assert.equal(first.disposition, "recorded");

  // Exactly what `observe` produces: the same turn, read again and again.
  for (let poll = 0; poll < 5; poll += 1) {
    const again = usage.record(report());
    assert.equal(again.disposition, "duplicate");
    assert.equal(again.event.usageId, first.event.usageId);
  }

  assert.equal(
    db.prepare("SELECT count(*) AS n FROM provider_usage_events").get()?.n,
    1,
  );
  const metrics = usage.metrics("project", "run-1");
  assert.equal(metrics.turns, 1);
  assert.equal(metrics.observations, 1);
  // The figure that would have been inflated sixfold by counting each poll.
  assert.equal(metrics.inputTokens.total, 1_000);
});

test("the digest ignores when Pods looked and covers what the provider said", () => {
  // Two reads of one unchanged turn must agree, or dedup would depend on the
  // caller polling carefully.
  assert.equal(usageReportDigest(report()), usageReportDigest(report()));
  // And any change in what was reported must not.
  for (const change of [
    { outputTokens: 301 },
    { model: "gpt-6.2-pro" },
    { effort: "high" },
    { nativeTurnId: "turn-2" },
    { attempt: 2 },
    { endedAt: "2026-12-30T11:59:13Z" },
  ] as Partial<UsageReport>[]) {
    assert.notEqual(
      usageReportDigest(report(change)),
      usageReportDigest(report()),
      `${JSON.stringify(change)} must change the digest`,
    );
  }
});

test("a changed report for one turn corrects rather than overwrites", (t) => {
  const { db, usage } = openFixture(t);
  const first = usage.record(report({ outputTokens: 300 }));
  // The provider revised its own count, as they do when a turn finishes.
  const corrected = usage.record(report({ outputTokens: 480 }));

  assert.equal(corrected.disposition, "correction");
  assert.equal(corrected.superseded?.usageId, first.event.usageId);

  // Both rows are there: the record keeps what was believed and when it changed.
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM provider_usage_events").get()?.n,
    2,
  );
  assert.equal(usage.history("project", "run-1").length, 2);

  // But the metrics read the current report, so nothing is double-counted.
  const current = usage.current("project", "run-1");
  assert.equal(current.length, 1);
  assert.equal(current[0]!.outputTokens, 480);
  const metrics = usage.metrics("project", "run-1");
  assert.equal(metrics.turns, 1);
  assert.equal(metrics.corrections, 1);
  assert.equal(metrics.outputTokens.total, 480);
});

test("an unreported count stays unknown and is never summed as zero", (t) => {
  const { db, usage } = openFixture(t);
  usage.record(report({ nativeTurnId: "turn-1", reasoningOutputTokens: null }));
  usage.record(
    report({
      nativeTurnId: "turn-2",
      inputTokens: 500,
      reasoningOutputTokens: 20,
    }),
  );

  // NULL in the column, not 0.
  assert.equal(
    db
      .prepare(
        "SELECT reasoning_output_tokens AS r FROM provider_usage_events WHERE native_turn_id = 'turn-1'",
      )
      .get()?.r,
    null,
  );

  const metrics = usage.metrics("project", "run-1");
  // The sum covers only what was reported, and says so.
  assert.deepEqual(metrics.reasoningOutputTokens, {
    total: 20,
    reported: 1,
    unknown: 1,
  });
  assert.deepEqual(metrics.inputTokens, {
    total: 1_500,
    reported: 2,
    unknown: 0,
  });
});

test("when nothing was reported the total is null, never zero", (t) => {
  const { usage } = openFixture(t);
  usage.record(
    report({
      inputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      reasoningOutputTokens: null,
    }),
  );
  const metrics = usage.metrics("project", "run-1");
  // A zero here would be indistinguishable from a real zero, and would be
  // added to other runs as if it were a measurement.
  assert.deepEqual(metrics.inputTokens, {
    total: null,
    reported: 0,
    unknown: 1,
  });
  assert.deepEqual(metrics.outputTokens, {
    total: null,
    reported: 0,
    unknown: 1,
  });
});

test("an unknown model or effort is explicit, not a substituted label", (t) => {
  const { db, usage } = openFixture(t);
  usage.record(report({ nativeTurnId: "turn-1", model: null, effort: null }));
  usage.record(
    report({
      nativeTurnId: "turn-2",
      model: "claude-sonnet-5-6",
      effort: "medium",
    }),
  );

  // The string "unknown" is never written as if it were a model name.
  const labels = db
    .prepare(
      "SELECT model, effort FROM provider_usage_events ORDER BY native_turn_id",
    )
    .all()
    .map((row) => {
      const { model, effort } = row as { model: unknown; effort: unknown };
      return { model, effort };
    });
  assert.deepEqual(labels, [
    { model: null, effort: null },
    { model: "claude-sonnet-5-6", effort: "medium" },
  ]);

  const metrics = usage.metrics("project", "run-1");
  assert.deepEqual(metrics.models, ["claude-sonnet-5-6"]);
  assert.deepEqual(metrics.efforts, ["medium"]);
  // And the gap is reported rather than left to be inferred from a short list.
  assert.equal(metrics.modelUnknown, true);
  assert.equal(metrics.effortUnknown, true);
});

test("attempt and time metrics count attempts, provider time and observed span", (t) => {
  const { usage } = openFixture(t);
  // Two attempts of one task, three turns between them.
  usage.record(report({ nativeTurnId: "turn-1", attempt: 1 }));
  usage.record(
    report({
      nativeTurnId: "turn-2",
      attempt: 2,
      startedAt: "2026-12-30T12:05:00Z",
      endedAt: "2026-12-30T12:05:30Z",
    }),
  );
  // A turn the provider reported no timing for at all.
  usage.record(
    report({
      nativeTurnId: "turn-3",
      attempt: 2,
      startedAt: null,
      endedAt: null,
    }),
  );

  const metrics = usage.metrics("project", "run-1");
  assert.equal(metrics.turns, 3);
  assert.equal(metrics.attempts, 2);
  // 12s from turn-1 plus 30s from turn-2. turn-3 contributes nothing and is
  // counted as unknown rather than as zero seconds of work.
  assert.equal(metrics.providerTimeMs, 42_000);
  assert.equal(metrics.providerTimeUnknownTurns, 1);
  // Observation span is Pods' own clock, labelled separately because it is a
  // different quantity from what the provider spent.
  assert.equal(metrics.observedSpanMs, 2_000);
});

test("an inconsistent provider duration is unknown, not a negative total", (t) => {
  const { usage } = openFixture(t);
  usage.record(
    report({
      startedAt: "2026-12-30T12:00:30Z",
      endedAt: "2026-12-30T12:00:00Z",
    }),
  );
  const metrics = usage.metrics("project", "run-1");
  // Subtracting it from a real total would quietly corrupt every other figure.
  assert.equal(metrics.providerTimeMs, null);
  assert.equal(metrics.providerTimeUnknownTurns, 1);
});

test("counts from a provider snapshot survive the trip into the ledger", (t) => {
  const { usage } = openFixture(t);
  // The fixture is a real snapshot shape, read by the routing service's own
  // `observeUsage`, so the ledger records one reading of the numbers rather
  // than a second interpretation of them.
  const snapshot = {
    ref: { projectId: "project", instanceId: "codex", runId: "run-1" },
    status: "completed",
    nativeThreadId: "thread-1",
    nativeTurnId: "turn-1",
    model: "gpt-6.2-sol",
    usage: {
      inputTokens: 6_045,
      cachedInputTokens: null,
      outputTokens: 120,
      reasoningOutputTokens: null,
    },
    quota: null,
    approvals: [],
  } as unknown as RunSnapshot;

  const observed = observeUsage(snapshot);
  assert.deepEqual([...observed.unknown].sort(), [
    "cachedInputTokens",
    "reasoningOutputTokens",
  ]);

  const outcome = usage.record({
    projectId: "project",
    runId: "run-1",
    taskId: "backend",
    attempt: 1,
    provider: "codex",
    nativeThreadId: snapshot.nativeThreadId,
    nativeTurnId: snapshot.nativeTurnId!,
    model: snapshot.model,
    // The snapshot carries no effort, so it stays unknown rather than being
    // guessed from the model name.
    effort: null,
    inputTokens: observed.inputTokens,
    cachedInputTokens: observed.cachedInputTokens,
    outputTokens: observed.outputTokens,
    reasoningOutputTokens: observed.reasoningOutputTokens,
    startedAt: null,
    endedAt: null,
  });
  assert.equal(outcome.disposition, "recorded");

  // Re-observing the same unchanged snapshot is still one event.
  assert.equal(usage.record({ ...outcome.event }).disposition, "duplicate");
  const metrics = usage.metrics("project", "run-1");
  assert.equal(metrics.inputTokens.total, 6_045);
  assert.equal(metrics.cachedInputTokens.total, null);
  assert.equal(metrics.cachedInputTokens.unknown, 1);
  assert.equal(metrics.effortUnknown, true);
});

test("the observer can read and compute, and has no way to write", (t) => {
  const { store, usage } = openFixture(t);
  usage.record(report());
  usage.record(report({ outputTokens: 999 }));

  // Handed only the read side of the store.
  const observer = usageObserver({
    listForRun: (projectId, runId) => store.listForRun(projectId, runId),
  });

  assert.equal(observer.history("project", "run-1").length, 2);
  assert.equal(observer.current("project", "run-1").length, 1);
  // Identical figures to the recorder's, because both call one pure function.
  assert.deepEqual(
    observer.metrics("project", "run-1"),
    usage.metrics("project", "run-1"),
  );
  // An observer that can write is not an observer.
  for (const method of ["record", "insertEvent", "supersede", "transaction"]) {
    assert.equal(
      (observer as unknown as Record<string, unknown>)[method],
      undefined,
      `the observer must not expose ${method}`,
    );
  }
});

test("a malformed count is refused rather than coerced into a number", (t) => {
  const { usage } = openFixture(t);
  for (const bad of [
    { inputTokens: -1 },
    { inputTokens: 1.5 },
    { outputTokens: Number.NaN },
  ] as Partial<UsageReport>[]) {
    assert.throws(
      () => usage.record(report(bad)),
      (error: unknown) =>
        error instanceof ProviderError && error.code === "invalid_input",
      `${JSON.stringify(bad)} must be refused`,
    );
  }
  // Coercing a provider bug would turn it into a confident number.
  assert.throws(
    () => usage.record(report({ attempt: 0 })),
    (error: unknown) =>
      error instanceof ProviderError && error.code === "invalid_input",
  );
  assert.throws(
    () => usage.record(report({ provider: "some-other-provider" as "codex" })),
    (error: unknown) =>
      error instanceof ProviderError && error.code === "invalid_input",
  );
});

test("an observed event is immutable and retained", (t) => {
  const { db, usage } = openFixture(t);
  const recorded = usage.record(report());
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE provider_usage_events SET output_tokens = 1 WHERE usage_id = ?",
        )
        .run(recorded.event.usageId),
    /immutable/,
  );
  assert.throws(
    () =>
      db
        .prepare("DELETE FROM provider_usage_events WHERE usage_id = ?")
        .run(recorded.event.usageId),
    /retained/,
  );
  // And the correction link is write-once: an event is superseded by one event.
  usage.record(report({ outputTokens: 480 }));
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE provider_usage_events SET superseded_by = 'forged' WHERE usage_id = ?",
        )
        .run(recorded.event.usageId),
    /superseded once/,
  );
});

test("two runs keep their own figures", (t) => {
  const { usage } = openFixture(t);
  usage.record(report({ runId: "run-1", inputTokens: 100 }));
  usage.record(report({ runId: "run-2", inputTokens: 700 }));
  assert.equal(usage.metrics("project", "run-1").inputTokens.total, 100);
  assert.equal(usage.metrics("project", "run-2").inputTokens.total, 700);
  assert.equal(usage.metrics("project", "run-3").turns, 0);
  // An empty run reports no total rather than a total of zero.
  assert.equal(usage.metrics("project", "run-3").inputTokens.total, null);
  assert.equal(usage.metrics("project", "run-3").observedSpanMs, 0);
});
