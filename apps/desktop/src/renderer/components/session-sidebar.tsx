// IX-F3.1-22..26: the Session sidebar is hidden until the pointer reaches the
// left edge (or ⌘B, sent by the app menu), slides over the page and leaves with
// the pointer.
import { useEffect, useRef } from "react";
import { Button, Icon } from "./primitives";
import type { SessionView } from "../../host/projects-fixture.mts";

export function SessionSidebar({
  projectName,
  sessions,
  activeId,
  open,
  onOpenChange,
  onHome,
  onProject,
  onOpen,
}: {
  projectName: string;
  sessions: readonly SessionView[];
  activeId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onHome: () => void;
  onProject: () => void;
  onOpen: (session: SessionView) => void;
}) {
  // Opened by hover, it closes with the pointer; opened on purpose, it stays.
  const hovered = useRef(false);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        !open ||
        event.defaultPrevented ||
        document.querySelector("[role=dialog],[role=listbox],[role=menu]")
      )
        return;
      // One Escape closes one thing: the form behind must not also cancel.
      event.preventDefault();
      onOpenChange(false);
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, onOpenChange]);
  const choose = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  const row = (session: SessionView) => (
    <button
      type="button"
      key={session.id}
      className="side-row"
      aria-current={session.id === activeId ? "location" : undefined}
      title={session.title}
      onClick={choose(() => onOpen(session))}
    >
      <Icon name="message" />
      <span>{session.title}</span>
    </button>
  );
  const canceled = sessions.filter((s) => s.status === "canceled");
  return (
    <>
      <button
        type="button"
        className="side-edge"
        data-sidebar-action="toggle"
        aria-expanded={open}
        aria-label={open ? "Hide Sessions" : "Show Sessions"}
        onPointerEnter={() => {
          if (!open) {
            hovered.current = true;
            onOpenChange(true);
          }
        }}
        onClick={() => {
          hovered.current = false;
          onOpenChange(!open);
        }}
      >
        <Icon name="panelLeft" />
      </button>
      {open && (
        <aside
          className="side-panel"
          data-slot="sidebar"
          aria-label="Sessions"
          onPointerLeave={() => {
            if (hovered.current) onOpenChange(false);
          }}
        >
          <div className="side-head">
            <button type="button" className="crumb" onClick={choose(onHome)}>
              Home
            </button>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Hide
            </Button>
          </div>
          <button
            type="button"
            className="side-row"
            onClick={choose(onProject)}
          >
            <Icon name="folder" />
            <span>{projectName}</span>
          </button>
          <p className="side-label">Sessions</p>
          {sessions.filter((s) => s.status !== "canceled").map(row)}
          {!sessions.length && <p className="muted">No Sessions yet.</p>}
          {canceled.length > 0 && (
            <details>
              <summary className="side-label">
                Canceled · {canceled.length}
              </summary>
              {canceled.map(row)}
            </details>
          )}
        </aside>
      )}
    </>
  );
}
