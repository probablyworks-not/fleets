import type { ReactNode } from "react";
import {
  RegistryButton,
  RegistryCard,
  RegistrySkeleton,
  RegistryTableContainer,
  RegistryTable,
  RegistryTableHeader,
  RegistryTableBody,
  RegistryTableRow,
  RegistryTableHead,
  RegistryTableCell,
} from "./ui/registry";
import { ScrollArea } from "@base-ui/react/scroll-area";
import { Button, Icon } from "./primitives";
export function Card({
  title,
  children,
  onClick,
  selected = false,
}: {
  title: string;
  children: ReactNode;
  onClick?: () => void;
  selected?: boolean;
}) {
  const content = (
    <>
      <strong>{title}</strong>
      <span className="muted">{children}</span>
    </>
  );
  return onClick ? (
    <RegistryButton
      className="content-card clickable"
      aria-pressed={selected}
      onClick={onClick}
    >
      {content}
    </RegistryButton>
  ) : (
    <RegistryCard className="content-card">{content}</RegistryCard>
  );
}
export function Skeleton({
  label = "Loading",
  lines = 3,
}: {
  label?: string;
  lines?: number;
}) {
  return (
    <div className="skeleton-group" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <RegistrySkeleton
          key={i}
          className={`skeleton ${i === lines - 1 ? "short" : ""}`}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="empty" data-slot="empty">
      <Icon name="inbox" size={22} />
      <strong data-slot="empty-title">{title}</strong>
      <span className="muted" data-slot="empty-description">
        {description}
      </span>
      {action && <Button onClick={action.onClick}>{action.label}</Button>}
    </div>
  );
}
export type Column<Row> = {
  id: string;
  label: string;
  cell: (row: Row) => ReactNode;
};
export function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  onSelect,
}: {
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onSelect?: (row: Row) => void;
}) {
  return (
    <RegistryTableContainer
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      <RegistryTable className="data-table">
        <caption className="sr-only">{label}</caption>
        <RegistryTableHeader>
          <RegistryTableRow>
            {columns.map((c) => (
              <RegistryTableHead key={c.id} scope="col">
                {c.label}
              </RegistryTableHead>
            ))}
          </RegistryTableRow>
        </RegistryTableHeader>
        <RegistryTableBody>
          {rows.map((row) => (
            <RegistryTableRow key={rowKey(row)}>
              {columns.map((c, i) => (
                <RegistryTableCell key={c.id}>
                  {i === 0 && onSelect ? (
                    <Button variant="ghost" onClick={() => onSelect(row)}>
                      {c.cell(row)}
                    </Button>
                  ) : (
                    c.cell(row)
                  )}
                </RegistryTableCell>
              ))}
            </RegistryTableRow>
          ))}
        </RegistryTableBody>
      </RegistryTable>
    </RegistryTableContainer>
  );
}
export function ScrollRegion({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <ScrollArea.Root data-slot="scroll-area" className="scroll-root">
      <ScrollArea.Viewport
        data-slot="scroll-area-viewport"
        className="scroll-viewport"
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        <ScrollArea.Content className="scroll-content">
          {children}
        </ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar
        data-slot="scroll-area-scrollbar"
        className="scroll-track"
        orientation="vertical"
      >
        <ScrollArea.Thumb
          data-slot="scroll-area-thumb"
          className="scroll-thumb"
        />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}
