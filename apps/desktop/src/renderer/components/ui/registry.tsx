/* Adapted from shadcn/ui base-nova registry snapshots (MIT).
 * Exact source SHA-256s: src/theme/source-manifest.json; notice: public/licenses/shadcn-MIT.txt.
 * Pods uses the existing Graphite CSS, not Nova's default utility values.
 */
import type { ComponentProps } from "react";
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

export function RegistryButton(props: ComponentProps<typeof ButtonPrimitive>) {
  return <ButtonPrimitive {...props} data-slot="button" />;
}
export function RegistryInput(props: ComponentProps<"input">) {
  return <InputPrimitive {...props} data-slot="input" />;
}
export function RegistryTextarea(props: ComponentProps<"textarea">) {
  return <textarea {...props} data-slot="textarea" />;
}
export function RegistrySkeleton(props: ComponentProps<"div">) {
  return <div {...props} data-slot="skeleton" />;
}
export function RegistryCard(props: ComponentProps<"div">) {
  return <div {...props} data-slot="card" />;
}
export function RegistryCollapsible(props: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root {...props} data-slot="collapsible" />;
}
export function RegistryCollapsibleTrigger(
  props: CollapsiblePrimitive.Trigger.Props,
) {
  return (
    <CollapsiblePrimitive.Trigger {...props} data-slot="collapsible-trigger" />
  );
}
export function RegistryCollapsibleContent(
  props: CollapsiblePrimitive.Panel.Props,
) {
  return (
    <CollapsiblePrimitive.Panel {...props} data-slot="collapsible-content" />
  );
}
export function RegistryTableContainer(props: ComponentProps<"div">) {
  return <div {...props} data-slot="table-container" />;
}
export function RegistryTable(props: ComponentProps<"table">) {
  return <table {...props} data-slot="table" />;
}
export function RegistryTableHeader(props: ComponentProps<"thead">) {
  return <thead {...props} data-slot="table-header" />;
}
export function RegistryTableBody(props: ComponentProps<"tbody">) {
  return <tbody {...props} data-slot="table-body" />;
}
export function RegistryTableRow(props: ComponentProps<"tr">) {
  return <tr {...props} data-slot="table-row" />;
}
export function RegistryTableHead(props: ComponentProps<"th">) {
  return <th {...props} data-slot="table-head" />;
}
export function RegistryTableCell(props: ComponentProps<"td">) {
  return <td {...props} data-slot="table-cell" />;
}
