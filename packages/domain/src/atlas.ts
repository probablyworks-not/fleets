// Memory V2. Routes, journeys, traps and findings are ordinary memory records
// whose structured details say where in the source they apply. They share the
// memory lifecycle: proposed, approved, revised, revoked and forgotten there.

export const atlasEntryTypes = ["route", "journey", "trap", "finding"] as const;
export type AtlasEntryType = (typeof atlasEntryTypes)[number];

export type AtlasAnchor = Readonly<{
  path: string;
  symbol: string | null;
  line: number | null;
  digest: string;
}>;

export type AtlasStep = Readonly<{
  id: string;
  text: string;
  /** Null: stated by the author and not observed in code. */
  anchor: AtlasAnchor | null;
  next: readonly string[];
  terminal: boolean;
}>;

export type AtlasEntry = Readonly<{
  version: 1;
  type: AtlasEntryType;
  trigger: string | null;
  anchors: readonly AtlasAnchor[];
  steps: readonly AtlasStep[];
  invariants: readonly string[];
  /** Regression references. Never a statement that they pass now. */
  checks: readonly string[];
  failedLeads: readonly string[];
  openQuestions: readonly string[];
}>;

const isAnchor = (value: unknown): value is AtlasAnchor => {
  const anchor = value as AtlasAnchor | null;
  return (
    typeof anchor?.path === "string" &&
    !anchor.path.startsWith("/") &&
    !anchor.path.split("/").includes("..") &&
    (anchor.symbol === null || typeof anchor.symbol === "string") &&
    typeof anchor.digest === "string"
  );
};

/**
 * The atlas part of a record's details, or null. Details are stored data that
 * anyone who may propose memory can write, so nothing about them is assumed.
 */
export function atlasEntryOf(
  details: Readonly<Record<string, unknown>>,
): AtlasEntry | null {
  const entry = details.atlas as AtlasEntry | undefined;
  const texts = (value: unknown) =>
    Array.isArray(value) && value.every((item) => typeof item === "string");
  return entry &&
    entry.version === 1 &&
    atlasEntryTypes.includes(entry.type) &&
    Array.isArray(entry.anchors) &&
    entry.anchors.every(isAnchor) &&
    Array.isArray(entry.steps) &&
    entry.steps.every(
      (step) =>
        typeof step?.id === "string" &&
        typeof step.text === "string" &&
        (step.anchor === null || isAnchor(step.anchor)) &&
        texts(step.next),
    ) &&
    texts(entry.invariants) &&
    texts(entry.checks) &&
    texts(entry.failedLeads) &&
    texts(entry.openQuestions)
    ? entry
    : null;
}

/** Every place an entry depends on. */
export function atlasAnchors(entry: AtlasEntry): readonly AtlasAnchor[] {
  const seen = new Map<string, AtlasAnchor>();
  for (const anchor of [
    ...entry.anchors,
    ...entry.steps.flatMap((step) => (step.anchor ? [step.anchor] : [])),
  ])
    seen.set(`${anchor.path}#${anchor.symbol ?? ""}`, anchor);
  return [...seen.values()];
}

export const atlasPlace = (anchor: Pick<AtlasAnchor, "path" | "symbol">) =>
  anchor.symbol ? `${anchor.path}#${anchor.symbol}` : anchor.path;

/** The words a person reviews and an agent is later sent. */
export function renderAtlasEntry(
  entry: AtlasEntry,
  title: string,
  summary: string,
): string {
  const list = (heading: string, items: readonly string[]) =>
    items.length ? [heading, ...items.map((item) => `- ${item}`)] : [];
  return [
    `${entry.type[0]!.toUpperCase()}${entry.type.slice(1)}: ${title}`,
    ...(entry.trigger ? [`When: ${entry.trigger}`] : []),
    summary,
    ...list("Places:", entry.anchors.map(atlasPlace)),
    ...(entry.steps.length
      ? [
          "Steps:",
          ...entry.steps.map(
            (step) =>
              `[${step.id}] ${step.text} (${
                step.anchor ? atlasPlace(step.anchor) : "not observed in code"
              })${step.next.length ? ` -> ${step.next.join(", ")}` : ""}${
                step.terminal ? " [end]" : ""
              }`,
          ),
        ]
      : []),
    ...list("Must hold:", entry.invariants),
    ...list("Regression references, not current results:", entry.checks),
    ...list("Dead ends already tried:", entry.failedLeads),
    ...list("Still unknown:", entry.openQuestions),
  ].join("\n");
}
