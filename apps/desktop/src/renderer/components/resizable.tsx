import { useRef, useState, type ReactNode } from "react";
import {
  Group,
  Panel,
  Separator,
  useGroupRef,
  usePanelRef,
} from "react-resizable-panels";
import { Button } from "./primitives";

type SavedSplit = { right: number; expanded: number };
const fallback: SavedSplit = { right: 40, expanded: 40 };
const validExpanded = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 25 &&
  value <= 60;

export function parseSplitLayout(raw: string | null): SavedSplit {
  try {
    const value = JSON.parse(raw ?? "null");
    if (
      value &&
      validExpanded(value.expanded) &&
      (value.right === 0 || validExpanded(value.right))
    ) {
      return { right: value.right, expanded: value.expanded };
    }
  } catch {
    // Invalid or unavailable storage must not prevent the catalogue from loading.
  }
  return { ...fallback };
}
function readLayout(key: string) {
  try {
    return parseSplitLayout(sessionStorage.getItem(key));
  } catch {
    return { ...fallback };
  }
}

// Adapted from shadcn base-nova Resizable's Group/Panel/Separator composition.
// Layout storage is intentionally local to the current disposable renderer window.
export function ResizableSplit({
  id,
  label,
  primary,
  secondary,
}: {
  id: string;
  label: string;
  primary: ReactNode;
  secondary: ReactNode;
}) {
  const storageKey = `pods:split:${id}`;
  const leftId = `${id}-primary`;
  const rightId = `${id}-secondary`;
  const [initial] = useState(() => readLayout(storageKey));
  const [collapsed, setCollapsed] = useState(initial.right === 0);
  const saved = useRef(initial);
  const group = useGroupRef();
  const layoutFor = (right: number) => ({
    [leftId]: 100 - right,
    [rightId]: right,
  });
  function remember(right: number) {
    if (right !== 0 && !validExpanded(right)) return;
    saved.current = {
      right,
      expanded: right === 0 ? saved.current.expanded : right,
    };
    setCollapsed(right === 0);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(saved.current));
    } catch {
      // Layout remains usable if the renderer has no storage.
    }
  }
  function toggle() {
    const right = collapsed ? saved.current.expanded : 0;
    const actual = group.current?.setLayout(layoutFor(right));
    if (actual) remember(actual[rightId]);
  }
  return (
    <div className="split-example">
      <div className="split-header">
        <strong>{label}</strong>
        <Button
          size={24}
          data-resize-toggle={id}
          aria-controls={rightId}
          aria-expanded={!collapsed}
          onClick={toggle}
        >
          {collapsed ? "Restore panel" : "Collapse panel"}
        </Button>
      </div>
      <Group
        id={id}
        groupRef={group}
        orientation="horizontal"
        data-slot="resizable-panel-group"
        className="split-group"
        defaultLayout={layoutFor(initial.right)}
        onLayoutChanged={(layout) => remember(layout[rightId])}
      >
        <Panel
          id={leftId}
          minSize="40%"
          data-slot="resizable-panel"
          className="split-content"
        >
          {primary}
        </Panel>
        <Separator
          data-slot="resizable-handle"
          className="split-handle"
          aria-label={`${label} divider`}
        />
        <Panel
          id={rightId}
          minSize="25%"
          maxSize="60%"
          collapsible
          collapsedSize="0%"
          data-slot="resizable-panel"
          className="split-content"
        >
          <div inert={collapsed} aria-hidden={collapsed || undefined}>
            {secondary}
          </div>
        </Panel>
      </Group>
    </div>
  );
}

// Product workbench composition of the same registered split primitives.
// Pixel bounds differ from the catalogue's percent-based demonstration.
export function WorkbenchLayout({
  id,
  children,
  pane,
}: {
  id: string;
  children: ReactNode;
  pane: ReactNode;
}) {
  const panel = usePanelRef();
  const storageKey = `pods:workbench:${id}`;
  const [initial] = useState(() => {
    try {
      const n = Number(sessionStorage.getItem(storageKey));
      return n >= 340 && n <= 760 ? n : 480;
    } catch {
      return 480;
    }
  });
  return (
    <Group
      orientation="horizontal"
      id={`workbench-${id}`}
      className="workbench-layout"
      data-slot="resizable-panel-group"
    >
      <Panel id={`${id}-content`} minSize={300} className="session-content">
        {children}
      </Panel>
      {pane && (
        <>
          <Separator
            className="split-handle"
            aria-label="Workbench divider"
            data-slot="resizable-handle"
            onKeyDownCapture={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                event.stopPropagation();
                const size = panel.current?.getSize().inPixels ?? initial;
                panel.current?.resize(
                  Math.max(
                    340,
                    Math.min(
                      760,
                      size + (event.key === "ArrowLeft" ? 16 : -16),
                    ),
                  ),
                );
              }
            }}
          />
          <Panel
            id={`${id}-workbench`}
            panelRef={panel}
            defaultSize={initial}
            minSize={340}
            maxSize={760}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size) => {
              try {
                sessionStorage.setItem(storageKey, String(size.inPixels));
              } catch {
                /* optional layout preference */
              }
            }}
          >
            {pane}
          </Panel>
        </>
      )}
    </Group>
  );
}
