// The handoff is the single source; no generic icon package or duplicate paths.
import iconPaths from "../../../../Docs/design/pods-ui/assets/pods-icons.json" with { type: "json" };

export type PodsIconName = keyof typeof iconPaths;
export const podsIconNames: readonly PodsIconName[] = Object.freeze(
  Object.keys(iconPaths) as PodsIconName[],
);

export function podsIconPath(name: unknown): string | undefined {
  return typeof name === "string" && Object.hasOwn(iconPaths, name)
    ? iconPaths[name as PodsIconName]
    : undefined;
}

export const podsIconGeometry = Object.freeze({
  viewBox: "0 0 24 24",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
} as const);
