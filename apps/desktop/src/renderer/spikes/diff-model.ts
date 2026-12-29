// Deterministic benchmark data, not a parser or a Git repository query.
export type DiffLine = {
  kind: "context" | "remove" | "add";
  text: string;
  old?: number;
  next?: number;
};
export type DiffHunk = {
  id: number;
  before: DiffLine[];
  changed: DiffLine[];
  after: DiffLine[];
};
export const HUNK_COUNT = 40;
export const FILE_COLUMN_WIDTH = 160;
export const DOCUMENT_MIN_WIDTH = 420;
export function fixtureDiff(): DiffHunk[] {
  let old = 1,
    next = 1;
  return Array.from({ length: HUNK_COUNT }, (_, id) => {
    const context = (n: number): DiffLine[] =>
      Array.from({ length: n }, () => ({
        kind: "context",
        text: `  const fixture_${old} = ${old};`,
        old: old++,
        next: next++,
      }));
    return {
      id,
      before: context(10),
      changed: [
        { kind: "remove", text: `  const value_${id} = false;`, old: old++ },
        { kind: "add", text: `  const value_${id} = true;`, next: next++ },
      ],
      after: context(10),
    };
  });
}
export function visibleHunk(hunk: DiffHunk, expanded: boolean) {
  return {
    before: expanded ? hunk.before : hunk.before.slice(-2),
    changed: hunk.changed,
    after: expanded ? hunk.after : hunk.after.slice(0, 2),
    hidden: expanded ? 0 : hunk.before.length + hunk.after.length - 4,
  };
}
