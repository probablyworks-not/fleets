import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  fixtureDiff,
  visibleHunk,
  HUNK_COUNT,
  FILE_COLUMN_WIDTH,
  DOCUMENT_MIN_WIDTH,
} from "../src/renderer/spikes/diff-model.ts";

test("diff fixture preserves ordered old/new numbering with added and removed lines", () => {
  const hunks = fixtureDiff();
  assert.equal(hunks.length, HUNK_COUNT);
  const rows = hunks.flatMap((h) => [...h.before, ...h.changed, ...h.after]);
  assert.equal(rows.length, 880);
  assert.equal(rows.filter((row) => row.kind === "add").length, 40);
  assert.equal(rows.filter((row) => row.kind === "remove").length, 40);
  for (const side of ["old", "next"] as const)
    assert.deepEqual(
      rows.flatMap((r) => (r[side] === undefined ? [] : [r[side]])),
      Array.from({ length: 840 }, (_, i) => i + 1),
    );
});
test("folding preserves changes and expands the exact hidden context", () => {
  for (const hunk of fixtureDiff()) {
    const collapsed = visibleHunk(hunk, false),
      expanded = visibleHunk(hunk, true);
    assert.equal(collapsed.hidden, 16);
    assert.equal(expanded.hidden, 0);
    assert.deepEqual(collapsed.changed, expanded.changed);
    assert.equal(
      collapsed.before.length +
        collapsed.changed.length +
        collapsed.after.length,
      6,
    );
    assert.equal(
      expanded.before.length + expanded.changed.length + expanded.after.length,
      22,
    );
  }
});
test("file-column query matches handoff document-width threshold", () => {
  const css = readFileSync(
    new URL("../src/renderer/spikes/spikes.css", import.meta.url),
    "utf8",
  );
  assert.match(
    css,
    new RegExp(
      `@container workbench \\(width < ${FILE_COLUMN_WIDTH + DOCUMENT_MIN_WIDTH}px\\)`,
    ),
  );
  assert.match(css, new RegExp(`flex:\\s*0 0 ${FILE_COLUMN_WIDTH}px`));
});
