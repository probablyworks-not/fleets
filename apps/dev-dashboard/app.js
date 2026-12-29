const $ = (id) => document.getElementById(id);
let state = null;
let previous = "";
let selectedType = "Verification receipts";
let selectedRow = 0;
let selectedLog = null;
let selectedSuite = null;
let requesting = false;
const token = document.querySelector('meta[name="flock-session"]').content;
const node = (tag, cls, text) => {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text !== undefined) element.textContent = text;
  return element;
};
const time = (value) =>
  new Date(value).toLocaleTimeString([], { hour12: false });
const tone = (text) =>
  /^(PASS|passed|approved|completed|closed|success|ready)$/i.test(text)
    ? "good"
    : /fail|tamper|declin|error|cancel/i.test(text)
      ? "bad"
      : /pending|block|unknown|waiting|refusal|uncertain|running|unavailable/i.test(
            text,
          )
        ? "warn"
        : "";
const tag = (value) =>
  node("span", "status " + tone(String(value)), String(value));
const records = (name) =>
  state.records.find((r) => r.name === name)?.rows ?? [];
const actionEnabled = (id) =>
  !requesting && state?.actions.some((a) => a.id === id && !a.disabled);
async function action(id) {
  if (!actionEnabled(id)) return;
  if (
    id === "reset" &&
    state.phase > 0 &&
    !confirm("Discard this disposable fixture and start again?")
  )
    return;
  requesting = true;
  render();
  try {
    const reply = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Flock-Session": token },
      body: JSON.stringify({ action: id }),
    });
    if (!reply.ok) throw Error((await reply.json()).error);
    previous = "";
    await refresh();
  } catch (e) {
    $("notice").className = "notice error";
    $("notice").textContent = e.message;
  } finally {
    requesting = false;
    render();
  }
}
for (const id of ["all", "next", "reset", "stale", "tamper"])
  $(id).addEventListener("click", () => action(id));
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("detail").textContent);
    $("copy").textContent = "Copied";
    setTimeout(() => ($("copy").textContent = "Copy"), 1100);
  } catch {
    $("copy").textContent = "Select JSON";
  }
});
function render() {
  if (!state) return;
  for (const id of ["all", "next", "reset", "stale", "tamper"])
    $(id).disabled = !actionEnabled(id);
  $("all").textContent = state.busy ? "Running…" : "Run full fixture";
  $("next").textContent =
    state.phase === 6
      ? "Fixture complete"
      : state.busy
        ? "Working…"
        : "Run next step";
  $("notice").className = state.error ? "notice error" : "notice";
  $("notice").textContent = state.error
    ? state.error + " · Reset the fixture to retry."
    : "Native agent dispatch is unavailable. The fixture repair is predefined, not agent-generated.";
  const metrics = [
    ["Workflow", state.phase + " / 6", state.phase === 6 ? "good" : ""],
    [
      "Goals / tasks",
      records("Goals").length + " / " + records("Tasks").length,
      "",
    ],
    ["Agent runs", records("Agent runs").length, ""],
    ["Verification receipts", records("Verification receipts").length, ""],
    [
      "Fixture release",
      state.gate?.releaseReady
        ? "Approved"
        : state.gate?.ready
          ? "Needs review"
          : "Not ready",
      state.gate?.releaseReady ? "good" : "warn",
    ],
  ];
  $("summary").replaceChildren(
    ...metrics.map(([label, value, cls]) => {
      const m = node("div", "metric");
      m.append(node("span", "", label), node("strong", cls, value));
      return m;
    }),
  );
  $("completion").textContent = state.phase + " / 6";
  $("steps").replaceChildren(
    ...state.phases.map((p, i) => {
      const step = node(
        "div",
        "step " +
          (i < state.phase ? "done" : i === state.phase ? "current" : ""),
      );
      const body = node("div");
      body.append(
        node("div", "step-label", p.label),
        node("div", "step-info", p.description),
      );
      step.append(
        node("div", "step-index", i < state.phase ? "✓" : String(i + 1)),
        body,
      );
      return step;
    }),
  );
  $("stale-result").textContent =
    state.faults.stale ?? "Available after repair.";
  $("tamper-result").textContent =
    state.faults.tamper ?? "Available before final verification.";
  const types = [
    "Projects",
    "Seshes",
    "Goals",
    "Tasks",
    "Agent runs",
    "Approvals",
    "Operational approvals",
    "Verification receipts",
    "Issues",
    "Artifacts",
    "Domain events",
    "Verification events",
  ];
  $("record-tabs").replaceChildren(
    ...types.map((name) => {
      const b = node(
        "button",
        "tab " + (name === selectedType ? "selected" : ""),
        name + " " + records(name).length,
      );
      b.type = "button";
      b.setAttribute("aria-pressed", String(name === selectedType));
      b.addEventListener("click", () => {
        selectedType = name;
        selectedRow = 0;
        renderRecords();
        renderTabs();
      });
      return b;
    }),
  );
  function renderTabs() {
    for (const b of $("record-tabs").children) {
      const on = b.textContent.startsWith(selectedType + " ");
      b.classList.toggle("selected", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }
  renderRecords();
  renderLogs();
  $("suites").replaceChildren(
    ...state.suites.map((s) => {
      const box = node("div", "suite"),
        head = node("div", "suite-head");
      head.append(node("h3", "", s.name), tag(s.result?.state ?? "Not run"));
      box.append(head);
      const desc = node(
        "div",
        "dim",
        s.result?.durationMs != null
          ? (s.result.durationMs / 1000).toFixed(1) + "s process duration"
          : "Local automated tests",
      );
      const actions = node("div", "suite-actions");
      const run = node("button", "secondary small", "Run tests");
      run.disabled = !actionEnabled("suite:" + s.key);
      run.addEventListener("click", () => {
        selectedSuite = s.key;
        action("suite:" + s.key);
      });
      const view = node("button", "secondary small", "View output");
      view.disabled = !s.result;
      view.addEventListener("click", () => {
        selectedSuite = s.key;
        $("suite-details").open = true;
        renderSuite();
      });
      actions.append(run, view);
      box.append(desc, actions);
      return box;
    }),
  );
  renderSuite();
}
function renderSuite() {
  const result = state.suites.find((s) => s.key === selectedSuite)?.result;
  $("suite-output").textContent =
    result?.output ||
    (result?.state === "running"
      ? "Test process running…"
      : "Run a suite to see its output.");
}
function renderRecords() {
  const rows = records(selectedType);
  $("record-title").textContent = selectedType;
  $("record-count").textContent = rows.length + " records";
  if (selectedRow >= rows.length) selectedRow = 0;
  if (!rows.length) {
    $("record-list").replaceChildren(
      node(
        "div",
        "empty",
        selectedType === "Agent runs"
          ? "No native agent runs recorded. Native dispatch is disabled in this fixture."
          : "No records yet. Advance the workflow to create actual backend records.",
      ),
    );
    $("detail").textContent = "No record selected.";
    return;
  }
  $("record-list").replaceChildren(
    ...rows.map((row, i) => {
      const b = node(
        "button",
        "record-row " + (selectedRow === i ? "selected" : ""),
      );
      b.type = "button";
      const label =
        row.title ??
        row.intent ??
        row.expectedResult ??
        row.actual ??
        row.expected ??
        row.kind ??
        row.type ??
        row.task_id ??
        row.id ??
        row.artifact_id ??
        "Record";
      const ref =
        row.id ??
        row.issueId ??
        row.task_id ??
        row.goal_id ??
        row.artifact_id ??
        row.run_id ??
        "Revision " + (row.revision ?? "");
      const left = node("span");
      left.append(
        node("strong", "", String(label).slice(0, 100)),
        node("span", "ref", String(ref)),
      );
      b.append(left);
      const status =
        row.status ??
        row.state ??
        row.stage ??
        row.decision ??
        (row.revision ? "v" + row.revision : null);
      if (status) b.append(tag(status));
      b.addEventListener("click", () => {
        selectedRow = i;
        renderRecords();
      });
      return b;
    }),
  );
  $("detail").textContent = JSON.stringify(rows[selectedRow], null, 2);
}
function renderLogs() {
  const logs = state.logs;
  $("log-count").textContent = logs.length + " events";
  if (!logs.length) {
    $("logs").replaceChildren(
      node("div", "empty", "Run the first step to see actual CLI operations."),
    );
    $("log-detail").textContent = "No command selected.";
    return;
  }
  if (!logs.some((l) => l.id === selectedLog)) selectedLog = logs.at(-1).id;
  $("logs").replaceChildren(
    ...logs
      .slice()
      .reverse()
      .map((log) => {
        const b = node(
          "button",
          "log-row " + (log.id === selectedLog ? "selected" : ""),
        );
        const d = node("span", "log-dot " + tone(log.outcome));
        const info = node("div");
        const title = node("div", "log-operation", log.operation);
        const stamp = node(
          "div",
          "log-time",
          time(log.at) + " · " + log.outcome,
        );
        info.append(title, stamp, node("div", "log-detail", log.detail));
        b.append(d, info);
        b.addEventListener("click", () => {
          selectedLog = log.id;
          renderLogs();
        });
        return b;
      }),
  );
  $("log-detail").textContent = JSON.stringify(
    logs.find((l) => l.id === selectedLog),
    null,
    2,
  );
}
async function refresh() {
  try {
    const result = await fetch("/api/state", { cache: "no-store" });
    if (!result.ok) throw Error("Connection failed");
    const raw = await result.text();
    $("connection").classList.add("ok");
    $("connection-text").textContent = "Connected";
    if (raw !== previous) {
      previous = raw;
      state = JSON.parse(raw);
      render();
    }
  } catch {
    $("connection").classList.remove("ok");
    $("connection-text").textContent = "Disconnected";
    for (const id of ["all", "next", "reset", "stale", "tamper"])
      $(id).disabled = true;
  }
}
refresh();
setInterval(refresh, 1000);
