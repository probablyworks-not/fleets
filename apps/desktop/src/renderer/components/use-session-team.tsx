// One owner for a Session's records and its team run, shared by the thread, the
// Team screen and the header. It lives above the tabs so switching tab does not
// stop advancement. The backend remains the only scheduler.
import { useEffect, useRef, useState } from "react";
import type { Json } from "../../host/core-workspace.mts";
import { readRunView } from "../../host/run-view.mts";
import type { ContractConnection } from "./contract-workspace";
import { record, rows, text, useCore } from "./core-workspace";
import {
  readMember,
  readTeam,
  type Member,
  type Row,
} from "../session-records";

type Records = {
  members: Member[];
  messages: Row[];
  runs: Row[];
  assignments: Row[];
  team?: Row;
  heads?: Row;
  /** Everything the Team screen needs; messages may still be arriving. */
  teamLoaded: boolean;
  loaded: boolean;
  /** A read that failed is not an empty result, so each is tracked. */
  membersRead: boolean;
  messagesRead: boolean;
  runsRead: boolean;
};
const empty: Records = {
  members: [],
  messages: [],
  runs: [],
  assignments: [],
  teamLoaded: false,
  loaded: false,
  membersRead: false,
  messagesRead: false,
  runsRead: false,
};
const messageLimit = 2000;

/** The one refusal a person meets just by reading: the host is not running. */
function plain(error?: string): string | undefined {
  return error?.includes("native server")
    ? "The local host is not running, so live run details cannot be read. Start it from Test workspace, then try again. (invalid_state)"
    : error;
}

export type SessionTeam = ReturnType<typeof useSessionTeam>;
/** A run a person opened, held apart from the one that is running now. */
export type Inspected = { run?: Row; error?: string };

export function useSessionTeam(connection?: ContractConnection) {
  // Separate callers: a background read must never swallow a person's action,
  // and a run that cannot be read must not put its error on every screen.
  const reader = useCore(connection),
    runner = useCore(connection),
    actor = useCore(connection),
    // Stop has its own caller so a pending answer cannot swallow it.
    stopper = useCore(connection);
  const [records, setRecords] = useState<Records>(empty);
  const [run, setRun] = useState<Row>();
  const [inspected, setInspected] = useState<Record<string, Inspected>>({});
  const [auto, setAuto] = useState(false);
  const [notice, setNotice] = useState("");
  const [prepared, setPrepared] = useState<Row>();
  const [minutes, setMinutes] = useState("30");
  const [repairs, setRepairs] = useState("1");
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID());
  const sent = useRef<{ identity: string; key: string } | undefined>(undefined);
  // A refresh asked for while one is under way runs afterwards, not never.
  const again = useRef(false);
  const refreshing = useRef(false),
    advancing = useRef(false),
    mounted = useRef(true);

  async function readRun(api: typeof reader, runKey: string) {
    const status = await api.call("run.status", { runKey });
    if (status !== undefined && mounted.current) setRun(record(status));
  }

  /** Queued rather than dropped, so opening two runs reads both. */
  async function inspectRun(runKey: string) {
    if (!connection) return;
    let next: Inspected;
    try {
      const result = await connection.run((api) =>
        api.core({
          projectId: connection.projectId,
          sessionId: connection.sessionId,
          operation: "run.status",
          input: { runKey },
        }),
      );
      next = result.ok
        ? { run: record(result.result) }
        : { error: plain(`${result.error.message} (${result.error.code})`) };
    } catch {
      next = { error: "Response unavailable. Open the run again." };
    }
    if (mounted.current)
      setInspected((previous) => ({ ...previous, [runKey]: next }));
  }

  /** `full` also rereads what a running team cannot change. */
  async function refresh(full = true) {
    if (!connection) return;
    if (refreshing.current) {
      again.current ||= full;
      return;
    }
    refreshing.current = true;
    try {
      const next: Partial<Records> = {};
      if (full) {
        const members = await reader.call("session.member.list");
        if (members !== undefined) {
          next.members = rows(record(members).members).map(readMember);
          next.membersRead = true;
        }
        const heads = await reader.call("plan.heads");
        if (heads !== undefined) next.heads = record(heads);
        const assigned = await reader.call("task.assignments");
        if (assigned !== undefined)
          next.assignments = rows(record(assigned).assignments);
      }
      const team = await reader.call("team.status");
      if (team !== undefined) next.team = readTeam(record(team));
      const runs = await reader.call("run.list", {}, true);
      if (runs !== undefined) {
        next.runs = rows(runs).filter((r) => r.seshId === connection.sessionId);
        next.runsRead = true;
      }
      // Each read takes a while and they run one at a time, so the team is
      // shown before the message history rather than after it.
      if (full && mounted.current)
        setRecords((previous) => ({ ...previous, ...next, teamLoaded: true }));
      const messages: Row[] = [];
      let after = 0;
      let complete = false;
      while (messages.length < messageLimit) {
        const page = await reader.call("message.list", {
          afterSequence: after,
          limit: 200,
        });
        if (page === undefined) break;
        const found = rows(record(page).messages);
        messages.push(...found);
        const cursor = record(page).nextAfterSequence;
        complete = found.length < 200 || typeof cursor !== "number";
        if (complete) break;
        after = cursor as number;
      }
      if (complete || messages.length >= messageLimit) {
        next.messages = messages;
        next.messagesRead = true;
      }
      if (!mounted.current) return;
      setRecords((previous) => ({
        ...previous,
        ...next,
        teamLoaded: true,
        loaded: true,
      }));
      if (next.team?.state === "running") {
        const current = rows(next.team.tasks).find(
          (t) => t.state === "running",
        );
        const runKey = Array.isArray(current?.runKeys)
          ? current.runKeys.at(-1)
          : undefined;
        if (typeof runKey === "string") await readRun(reader, runKey);
      } else if (next.team) setRun(undefined);
    } finally {
      refreshing.current = false;
      if (again.current && mounted.current) {
        again.current = false;
        void refresh();
      }
    }
  }

  async function advance(grantId?: string) {
    if (advancing.current) return;
    advancing.current = true;
    try {
      const value = await runner.call(
        "team.advance",
        grantId ? { grantId } : {},
      );
      if (!mounted.current) return;
      if (value === undefined) {
        setAuto(false);
        return;
      }
      const result = record(value);
      // Ordinary progress is already on screen; only refusals need words.
      setNotice(
        ["started", "running", "busy", "complete"].includes(text(result.state))
          ? ""
          : [text(result.state), text(result.detail, "")]
              .filter(Boolean)
              .join(" · "),
      );
      if (!["started", "running", "busy"].includes(text(result.state)))
        setAuto(false);
      if (typeof result.runKey === "string")
        await readRun(runner, result.runKey);
      await refresh(false);
    } finally {
      advancing.current = false;
    }
  }

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, []);

  const team = records.team;
  const running = auto || team?.state === "running";
  const step = useRef<() => Promise<void>>(async () => {});
  step.current = () =>
    auto ? advance(text(team?.grantId, "")) : refresh(false);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void step.current(), 3000);
    return () => clearInterval(timer);
  }, [running]);

  const revision = record(record(records.heads).plan).revision;
  const options = {
    planRevision: typeof revision === "number" ? revision : 0,
    executeCandidateChecks: true,
    timeoutMinutes: Number(minutes),
    maxRepairs: Number(repairs),
  };
  const approvals =
    run && typeof run.runKey === "string"
      ? (readRunView(run, run.runKey)?.approvals ?? [])
      : [];

  return {
    ...records,
    run,
    auto,
    running,
    notice,
    prepared,
    minutes,
    repairs,
    approvals,
    planRevision: options.planRevision,
    pending: actor.pending,
    stopping: stopper.pending,
    error: plain(stopper.error ?? actor.error ?? runner.error ?? reader.error),
    inspected,
    refresh,
    inspectRun,
    setMinutes(value: string) {
      setMinutes(value);
      setPrepared(undefined);
    },
    setRepairs(value: string) {
      setRepairs(value);
      setPrepared(undefined);
    },
    async prepare() {
      const value = await actor.call("team.prepare", options);
      if (value !== undefined) {
        setPrepared(record(value));
        setIntentKey(crypto.randomUUID());
      }
    },
    async authorize() {
      if (!prepared) return;
      const value = await actor.call("team.authorize", {
        ...options,
        approvedDigest: prepared.digest,
        idempotencyKey: intentKey,
      });
      if (value !== undefined) {
        setPrepared(undefined);
        setNotice("Team authorized. Choose Run ready tasks to begin.");
        await refresh();
      }
    },
    start() {
      setNotice("");
      setAuto(true);
      void advance(text(team?.grantId, ""));
    },
    pause() {
      setAuto(false);
      setNotice(
        "Automatic advancement stopped. A running worker continues until you stop the team.",
      );
    },
    async stop() {
      if (stopper.pending) return;
      setAuto(false);
      const value = await stopper.call("team.stop", {
        grantId: team?.grantId ?? null,
      });
      if (value === undefined) {
        setNotice("The stop was not sent. Choose Stop team again.");
        return;
      }
      setNotice(
        "Stop requested. Reconcile any unsettled run before authorizing again.",
      );
      await refresh();
    },
    async respond(requestId: string, decision: "accept" | "decline") {
      if (!run) return;
      const value = await actor.call("run.respond", {
        runKey: run.runKey,
        requestId,
        decision,
      });
      if (value === undefined) return;
      if (auto) await advance(text(team?.grantId, ""));
      else await readRun(actor, text(run.runKey));
    },
    async reconcile(runKey: string) {
      const value = await actor.call("run.reconcile", { runKey });
      if (value === undefined) return;
      const next = record(value);
      setInspected((previous) => ({ ...previous, [runKey]: { run: next } }));
      if (run?.runKey === runKey) setRun(next);
      await refresh();
    },
    /** Returns true once the backend has stored the message. */
    async send(agentId: string, body: string, replyTo?: string) {
      const input: Record<string, Json> = {
        agentId,
        body,
        kind: replyTo ? "answer" : "note",
        ...(replyTo ? { replyTo } : {}),
      };
      // A retry of the same text reuses its key, so it cannot post twice.
      const identity = JSON.stringify(input);
      if (sent.current?.identity !== identity)
        sent.current = { identity, key: crypto.randomUUID() };
      const value = await actor.call("message.send", {
        ...input,
        idempotencyKey: sent.current.key,
      });
      if (value === undefined) return false;
      sent.current = undefined;
      // Stored is enough to say so. Rereading takes seconds and must not hold
      // the composer, where a second Enter would post the same text again.
      void refresh();
      return true;
    },
  };
}
