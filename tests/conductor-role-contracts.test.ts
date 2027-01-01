// CON-07 — a role is a contract, not a word, and the contracts chain.
// Declarations only: no model is consulted anywhere here.
import assert from "node:assert/strict";
import test from "node:test";
import {
  chainBreaks,
  designSections,
  handoverFor,
  prdSections,
  prdRoot,
  roleCatalogue,
  roleContractSection,
  roleHandovers,
  roleIds,
  taskPrompt,
} from "@flock/runtime";
import type { RoleId } from "@flock/runtime";

test("every declared role declares what it hands over", () => {
  assert.deepEqual(Object.keys(roleHandovers).sort(), [...roleIds].sort());
  for (const id of roleIds) {
    const handover = roleHandovers[id];
    assert.ok(handover.artifact.length > 0, `${id} names its artifact`);
    assert.ok(
      handover.accountableFor.length > 0,
      `${id} says what it answers for`,
    );
    assert.ok(
      handover.sections.every((section) => section.trim().length > 0),
      `${id} has no blank section heading`,
    );
    assert.equal(
      new Set(handover.sections).size,
      handover.sections.length,
      `${id} repeats a section heading`,
    );
  }
});

test("the only role with a fixed path is the pm, and it is the PRD root", () => {
  for (const id of roleIds) {
    const { path } = roleHandovers[id];
    if (id === "pm") assert.equal(path, prdRoot);
    else assert.equal(path, null, `${id} must not pin a path`);
  }
});

test("the handover chain has no holes", () => {
  // `feeds` and `requires` are one relation written from both ends so each
  // entry reads on its own. Written twice, they can drift; this is what
  // catches a role wired in only one direction.
  assert.deepEqual([...chainBreaks()], []);
});

test("the chain carries what each downstream role actually needs", () => {
  // The user's requirement, as a property rather than a hope: the PRD must
  // reach design with stories, and the design contract must reach QA with
  // states.
  const pm = handoverFor("pm");
  assert.ok(
    pm.sections.includes("Users and stories"),
    "a PRD carries user stories",
  );
  assert.ok(
    pm.feeds.some((fed) => fed.role === "design"),
    "the designer reads the PRD",
  );
  assert.ok(
    pm.feeds.some((fed) => fed.role === "qa"),
    "QA reads the PRD's acceptance checks",
  );
  assert.ok(handoverFor("design").requires.includes("pm"));

  const design = handoverFor("design");
  assert.ok(design.sections.includes("States"), "a design states every state");
  assert.ok(
    design.feeds.some((fed) => fed.role === "qa"),
    "QA reads the design contract",
  );
  assert.ok(handoverFor("qa").requires.includes("design"));

  // And QA reports against both of them, not just against the code.
  const qa = handoverFor("qa");
  assert.ok(qa.sections.includes("Result per acceptance check"));
  assert.ok(qa.sections.includes("Result per designed state"));
});

test("a role that never writes is told so, and names no sections it cannot produce", () => {
  for (const id of roleIds) {
    const section = roleContractSection(id);
    if (roleCatalogue[id].mayWrite) {
      assert.ok(
        !section.includes("You change no file"),
        `${id} writes, so it is not told otherwise`,
      );
    } else {
      assert.match(section, /You change no file/, `${id} is told it reads`);
    }
  }
});

test("a contract section names the role, its artifact and its readers", () => {
  const pm = roleContractSection("pm");
  assert.match(pm, /You are the Product manager/);
  assert.match(pm, /product requirements document/);
  assert.match(pm, new RegExp(`under ${prdRoot}/`));
  for (const heading of prdSections) assert.ok(pm.includes(heading));
  // It says who is waiting for the work, which is the point of the chain.
  assert.match(pm, /Who reads this next/);
  assert.match(pm, /Designer:/);

  const design = roleContractSection("design");
  for (const heading of designSections) assert.ok(design.includes(heading));
  assert.match(design, /QA verifier:/);

  // A terminal role has nobody downstream and says nothing about readers.
  assert.ok(!roleContractSection("reviewer").includes("Who reads this next"));
});

test("the task prompt carries the role's contract, not the bare word", () => {
  const prompt = (role: string) =>
    taskPrompt({
      goal: "Add history mining",
      exclusions: [],
      taskId: "t1",
      role,
      expectedResult: "A PRD for history mining",
      criteria: [{ id: "c1", expected: "it exists" }],
      readScope: ["src"],
      writeScope: [`${prdRoot}/history.md`],
    });

  const pm = prompt("pm");
  assert.match(pm, /You are the Product manager on this task/);
  assert.match(pm, /Users and stories/);
  assert.ok(
    !pm.includes("(role: pm)"),
    "the bare word is replaced, not appended",
  );

  // Two roles must now read differently. Before CON-07 these differed by
  // five characters, which is the defect this row exists to fix.
  const backend = prompt("backend");
  assert.notEqual(
    pm.replace(/Product manager/g, ""),
    backend.replace(/Backend engineer/g, ""),
  );
  assert.match(backend, /You are the Backend engineer on this task/);

  // An unrecognised role still names itself rather than silently inheriting
  // an engineer's contract.
  const unknown = prompt("astrologer");
  assert.match(unknown, /\(role: astrologer\)/);
  assert.ok(!unknown.includes("Accountable for:"));
});

test("handovers are frozen, so a caller cannot rewrite a contract", () => {
  const handover = handoverFor("pm") as unknown as {
    artifact: string;
    sections: string[];
  };
  assert.throws(() => {
    handover.artifact = "whatever I feel like";
  });
  assert.throws(() => {
    handover.sections.push("Extra");
  });
  // The nested consumer entries too, not just the object that holds them.
  const fed = handoverFor("pm").feeds[0] as unknown as { role: RoleId };
  assert.throws(() => {
    fed.role = "reviewer";
  });
});
