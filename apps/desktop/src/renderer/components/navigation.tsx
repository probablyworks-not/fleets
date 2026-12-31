import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { Popover } from "@base-ui/react/popover";
import {
  RegistryCollapsible,
  RegistryCollapsibleTrigger,
  RegistryCollapsibleContent,
} from "./ui/registry";
import { Button, Icon, IconButton } from "./primitives";
import type { PodsIconName } from "../../theme/icons";
export function TabSet({
  items,
  defaultValue,
  value,
  label,
  onValueChange,
  renderList,
}: {
  /** Set to drive the selection from outside. */
  value?: string;
  renderList?: (list: ReactNode) => ReactNode;
  items: readonly {
    id: string;
    label: string;
    count?: number;
    content: ReactNode;
  }[];
  defaultValue: string;
  label: string;
  onValueChange?: (value: string) => void;
}) {
  const list = (
    <Tabs.List data-slot="tabs-list" className="tab-list" aria-label={label}>
      {items.map((item) => (
        <Tabs.Tab
          data-slot="tabs-trigger"
          key={item.id}
          value={item.id}
          className="tab"
        >
          {item.label}
          {item.count !== undefined && (
            <span className="tab-count">{item.count}</span>
          )}
        </Tabs.Tab>
      ))}
    </Tabs.List>
  );
  return (
    <Tabs.Root
      data-slot="tabs"
      {...(value === undefined ? { defaultValue } : { value })}
      onValueChange={(value) => {
        if (typeof value === "string") onValueChange?.(value);
      }}
    >
      {renderList ? renderList(list) : list}
      {items.map((item) => (
        <Tabs.Panel
          data-slot="tabs-content"
          key={item.id}
          value={item.id}
          className="tab-panel"
        >
          {item.content}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
export function SegmentedControl({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  items: readonly { value: string; label: string; disabled?: boolean }[];
}) {
  return (
    <ToggleGroup
      data-slot="toggle-group"
      className="segmented"
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        if (next.length === 1) onChange(next[0]);
      }}
    >
      {items.map((item) => (
        <Toggle
          data-slot="toggle-group-item"
          key={item.value}
          value={item.value}
          disabled={item.disabled}
          className="segment control pods-size-28"
        >
          {item.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
export function Disclosure({
  label,
  children,
  defaultOpen = false,
}: {
  label: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <RegistryCollapsible defaultOpen={defaultOpen}>
      <RegistryCollapsibleTrigger className="control button pods-variant-ghost pods-size-28 disclosure-trigger">
        <span className="disclosure-chevron">
          <Icon name="chevronRight" />
        </span>
        {label}
      </RegistryCollapsibleTrigger>
      <RegistryCollapsibleContent className="tab-panel">
        {children}
      </RegistryCollapsibleContent>
    </RegistryCollapsible>
  );
}
// Desktop adaptation of base-nova Sidebar: controlled expanded/collapsed
// state, structural slots, and a separate transient peek using Base UI Popover.
export function SidebarNav({
  label,
  items,
  activeId,
  children,
  collapsed = false,
  onCollapsedChange,
  onSelect,
}: {
  label: string;
  items: readonly { id: string; title: string; icon?: PodsIconName }[];
  activeId: string;
  children?: ReactNode;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onSelect?: (id: string) => void;
}) {
  const contentId = useId();
  const [peekOpen, setPeekOpen] = useState(false);
  function links(onNavigate?: () => void) {
    return (
      <nav
        aria-label={label}
        className="sidebar-links"
        data-slot="sidebar-menu"
      >
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            data-slot="sidebar-menu-button"
            aria-current={item.id === activeId ? "location" : undefined}
            onClick={(event) => {
              if (onSelect) {
                event.preventDefault();
                onSelect(item.id);
              }
              onNavigate?.();
            }}
            title={item.title}
          >
            <Icon name={item.icon ?? "chevronRight"} />
            <span className="sidebar-item-title">{item.title}</span>
          </a>
        ))}
      </nav>
    );
  }
  return (
    <aside
      className="sidebar"
      data-slot="sidebar"
      data-state={collapsed ? "collapsed" : "expanded"}
    >
      <div className="sidebar-header" data-slot="sidebar-header">
        {!collapsed && <div className="sidebar-label">{label}</div>}
        {onCollapsedChange && (
          <Button
            variant="ghost"
            size={28}
            className="sidebar-control"
            data-sidebar-action="toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls={contentId}
            onClick={() => {
              setPeekOpen(false);
              onCollapsedChange(!collapsed);
            }}
          >
            <Icon name="panelLeft" />
          </Button>
        )}
      </div>
      {collapsed && (
        <Popover.Root open={peekOpen} onOpenChange={setPeekOpen}>
          <Popover.Trigger
            render={
              <Button
                variant="ghost"
                className="sidebar-control"
                data-sidebar-action="peek"
                aria-label="Peek sidebar"
              />
            }
          >
            <Icon name="layoutGrid" />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              side="right"
              align="start"
              sideOffset={8}
              className="sidebar-peek-positioner"
            >
              <Popover.Popup
                className="sidebar-peek"
                data-slot="sidebar-peek"
                aria-label={label}
              >
                <div className="sidebar-label">{label}</div>
                {links(() => setPeekOpen(false))}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      <div
        id={contentId}
        hidden={collapsed}
        className="sidebar-content"
        data-slot="sidebar-content"
      >
        {links()}
        {children && (
          <div className="sidebar-bottom" data-slot="sidebar-footer">
            {children}
          </div>
        )}
      </div>
    </aside>
  );
}

export type PanelTab = { id: string; label: string; content: ReactNode };
export function closePanelTab<T extends { id: string }>(
  items: readonly T[],
  activeId: string | null,
  closedId: string,
): { items: T[]; activeId: string | null } {
  const index = items.findIndex((item) => item.id === closedId);
  const remaining = items.filter((item) => item.id !== closedId);
  return {
    items: remaining,
    activeId:
      activeId === closedId
        ? ((remaining[index] ?? remaining[index - 1])?.id ?? null)
        : activeId,
  };
}

// Close controls are siblings, never nested buttons. Delete is the equivalent keyboard action.
export function PanelTabs({
  label,
  items,
  activeId,
  onChange,
  onClose,
}: {
  label: string;
  items: readonly PanelTab[];
  activeId: string | null;
  onChange: (id: string) => void;
  onClose: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  function close(id: string) {
    restoreFocus.current = true;
    onClose(id);
  }
  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const selected = root.current?.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    );
    (selected ?? root.current)?.focus();
  }, [items, activeId]);
  return (
    <div
      ref={root}
      tabIndex={-1}
      role="group"
      aria-label={label}
      className="panel-tabs"
    >
      {items.length ? (
        <Tabs.Root
          data-slot="tabs"
          value={activeId}
          onValueChange={(id) => {
            if (typeof id === "string") onChange(id);
          }}
        >
          <Tabs.List
            data-slot="tabs-list"
            className="panel-tab-list"
            aria-label={label}
            activateOnFocus
          >
            {items.map((item) => (
              <div
                key={item.id}
                className="panel-tab-item"
                data-selected={item.id === activeId || undefined}
              >
                <Tabs.Tab
                  data-slot="tabs-trigger"
                  className="panel-tab"
                  value={item.id}
                  onKeyDown={(event) => {
                    if (event.key === "Delete" || event.key === "Backspace") {
                      event.preventDefault();
                      close(item.id);
                    }
                  }}
                >
                  {item.label}
                </Tabs.Tab>
                <IconButton
                  name="x"
                  label={`Close ${item.label} (Delete)`}
                  onClick={() => close(item.id)}
                />
              </div>
            ))}
          </Tabs.List>
          {items.map((item) => (
            <Tabs.Panel
              data-slot="tabs-content"
              key={item.id}
              value={item.id}
              className="tab-panel"
            >
              {item.content}
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      ) : (
        <p role="status" className="muted">
          No tabs open
        </p>
      )}
    </div>
  );
}
