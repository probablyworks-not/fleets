import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Group, Panel, Separator } from "react-resizable-panels";
import { Button, Icon } from "../components/primitives";
import { fixtureDiff, visibleHunk, type DiffLine } from "./diff-model";
import "../styles.css";
import "./spikes.css";

const hunks = fixtureDiff();
const started = performance.now();
function Line({ line }: { line: DiffLine }) {
  return (
    <div className="diff-line" data-kind={line.kind}>
      <span className="diff-number">{line.old ?? ""}</span>
      <span className="diff-number">{line.next ?? ""}</span>
      <span
        aria-label={
          line.kind === "add"
            ? "Added"
            : line.kind === "remove"
              ? "Removed"
              : "Unchanged"
        }
      >
        {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
      </span>
      <code>{line.text}</code>
    </div>
  );
}
function DiffSpike() {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [firstPaint, setFirstPaint] = useState<number | null>(null);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() =>
        setFirstPaint(performance.now() - started),
      );
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  function toggle(id: number) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return (
    <main className="diff-spike">
      <header className="diff-spike-header">
        <h1>Diff workbench spike</h1>
        <span className="mono muted">
          Synthetic fixture · {hunks.length} hunks
        </span>
      </header>
      <Group
        id="diff-fixture-group"
        className="diff-group"
        orientation="horizontal"
      >
        <Panel id="diff-fixture-main" minSize={300} className="diff-primary">
          <div className="diff-primary-inner">
            <h2>Workspace</h2>
            <p className="muted">
              Resize the workbench to inspect document width, folding and scroll
              behavior.
            </p>
            <div className="diff-file-summary">
              <Icon name="fileDiff" /> fixture.ts{" "}
              <span className="mono muted">+40 −40</span>
            </div>
            <p className="muted">
              The fixture is generated locally, with no repository access.
            </p>
          </div>
        </Panel>
        <Separator
          data-diff-divider
          className="split-handle"
          aria-label="Workbench divider"
        />
        <Panel
          id="diff-fixture-workbench"
          defaultSize={640}
          minSize={340}
          maxSize={760}
          groupResizeBehavior="preserve-pixel-size"
          className="diff-workbench"
        >
          <div
            className="diff-workbench-inner"
            data-diff-workbench
            data-first-paint={firstPaint ?? ""}
          >
            <header className="diff-tabs">
              <Icon name="fileDiff" />
              <strong>fixture.ts</strong>
              <span className="mono muted">+40 −40</span>
            </header>
            <div className="diff-body">
              <article
                className="diff-document"
                data-diff-document
                aria-label="Unified diff"
                tabIndex={0}
              >
                {hunks.map((hunk) => {
                  const isExpanded = expanded.has(hunk.id);
                  const shown = visibleHunk(hunk, isExpanded);
                  return (
                    <section
                      className="diff-hunk"
                      key={hunk.id}
                      data-hunk={hunk.id}
                    >
                      <div className="diff-hunk-heading">
                        <span className="mono">@@ {hunk.before[0].old} @@</span>
                        <Button
                          variant="ghost"
                          size={24}
                          data-fold={hunk.id}
                          aria-expanded={isExpanded}
                          onClick={() => toggle(hunk.id)}
                        >
                          <Icon name={isExpanded ? "collapse" : "expand"} />
                          {isExpanded
                            ? "Fold context"
                            : `Show ${shown.hidden} lines`}
                        </Button>
                      </div>
                      {[...shown.before, ...shown.changed, ...shown.after].map(
                        (line, i) => (
                          <Line key={i} line={line} />
                        ),
                      )}
                    </section>
                  );
                })}
              </article>
              <aside
                className="diff-files"
                data-diff-files
                aria-label="Changed files"
              >
                <div className="muted">Changed files</div>
                <div className="diff-file-current">
                  <Icon name="fileDiff" />
                  fixture.ts
                </div>
              </aside>
            </div>
          </div>
        </Panel>
      </Group>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<DiffSpike />);
