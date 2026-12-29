import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const renderer = () =>
  readFileSync(
    new URL("../src/renderer/projects.tsx", import.meta.url),
    "utf8",
  );
const modal = () =>
  readFileSync(
    new URL("../src/renderer/components/overlays.tsx", import.meta.url),
    "utf8",
  );
test("project reads are serialized and superseded selections never issue queued reads", () => {
  assert.match(renderer(), /queue\.current\.latest\(/);
});
test("registration modal opts into command-return confirmation with a guarded handler", () => {
  assert.match(renderer(), /shortcut: true/);
  assert.match(modal(), /isConfirmShortcut\(event\)/);
});
test("Finder file drops get a folder-specific message before the bridge is invoked", () => {
  assert.match(renderer(), /folderDropError\(/);
  assert.match(renderer(), /webkitGetAsEntry/);
});

test("rapid A → B → C navigation avoids overlap, skips B, and ignores stale A", async () => {
  const { createSerialQueue } = await import(
    "../src/renderer/interaction-contract.ts"
  );
  const queue = createSerialQueue();
  let active = "A";
  let busy = false;
  const calls: string[] = [];
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = async (id: string) => {
    assert.equal(busy, false);
    busy = true;
    calls.push(id);
    if (id === "A") await delay;
    busy = false;
    return id;
  };
  const a = queue.latest(
    () => active === "A",
    () => read("A"),
  );
  await Promise.resolve();
  active = "B";
  const b = queue.latest(
    () => active === "B",
    () => read("B"),
  );
  active = "C";
  const c = queue.latest(
    () => active === "C",
    () => read("C"),
  );
  release();
  assert.equal(await a, undefined);
  assert.equal(await b, undefined);
  assert.equal(await c, "C");
  assert.deepEqual(calls, ["A", "C"]);
  await assert.rejects(
    queue.run(async () => {
      throw Error("failed");
    }),
  );
  assert.equal(await queue.run(async () => "next"), "next");
});
test("confirm shortcut and folder metadata distinguish valid from invalid actions", async () => {
  const { isConfirmShortcut, folderDropError } = await import(
    "../src/renderer/interaction-contract.ts"
  );
  const enter = {
    key: "Enter",
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
  };
  assert.equal(isConfirmShortcut(enter), true);
  assert.equal(isConfirmShortcut({ ...enter, metaKey: false }), false);
  assert.equal(isConfirmShortcut({ ...enter, repeat: true }), false);
  assert.equal(isConfirmShortcut({ ...enter, shiftKey: true }), false);
  assert.equal(folderDropError(1, true), "Drop a folder.");
  assert.equal(folderDropError(1, false), undefined);
  assert.equal(folderDropError(2, false), "Choose one fixture repository.");
});
