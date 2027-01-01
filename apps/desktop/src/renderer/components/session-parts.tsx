// Pieces the thread and the Team screen share.
import { Button, Icon } from "./primitives";
import { Disclosure } from "./navigation";
import { Markdown } from "./markdown";
import { RecordDetails, record, text } from "./core-workspace";
import type { SessionTeam } from "./use-session-team";
import type { Row } from "../session-records";
import type { PodsIconName } from "../../theme/icons";

export function AgentMark({
  icon = "bot",
  size = 14,
}: {
  icon?: PodsIconName;
  size?: number;
}) {
  return (
    <span className="agent-mark" aria-hidden="true">
      <Icon name={icon} size={size} />
    </span>
  );
}

/** What the backend reports about one run, including anything unknown. */
export function RunDetail({ team, run }: { team: SessionTeam; run: Row }) {
  const requested = record(run.requested);
  return (
    <section className="run-detail" aria-label="Run">
      <p className="mono">
        {text(run.runKey)} · {text(run.stage)} · deadline{" "}
        {text(run.deadlineAt, "none")}
      </p>
      {run.detail && <p>{text(run.detail)}</p>}
      <p>
        Requested model {text(requested.model)} · observed model{" "}
        {text(record(run.thread).model)} · isolated settings{" "}
        {text(requested.agentSettings)}
      </p>
      <p className="mono">{text(run.worktreePath)}</p>
      <p>
        Repository unchanged: {text(run.repositoryUnchanged)} · worktree
        unreadable: {text(run.worktreeUnreadable)}
      </p>
      <Markdown text={text(run.reply, "No final reply observed")} />
      <Disclosure label="Observed usage and changed paths">
        <RecordDetails value={run.usage} />
        <RecordDetails value={run.changed} />
        <RecordDetails value={run.outOfScope} />
      </Disclosure>
      <Button
        disabled={team.pending}
        onClick={() => void team.reconcile(text(run.runKey))}
      >
        Reconcile worker
      </Button>
    </section>
  );
}
