// CON-08 — the PRD stage. Pure declarations and a parser, so every assertion
// here is about what code accepts and refuses, never about what a model writes.
// That is the point of the row: whether a PRD exists is decided by the parser,
// not by the product manager that wrote it or the Conductor that asked for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  maxPrdChecks,
  maxPrdGroups,
  parsePrd,
  prdPath,
  prdPrompt,
  prdRepairPrompt,
  prdSections,
  requirementSides,
  slugOf,
  ticketsFromPrd,
  type Prd,
  type PrdBrief,
  type PrdProblem,
} from "@flock/runtime";

const good = `
# Caption export

## Problem

People cannot get subtitles out of the app.

## Users and stories

- As an editor, I want to export an SRT file, so that I can hand it to a client
- The file should open in other tools

## Flows

- Open a project, press Export, choose SRT, save the file

## Functional requirements

### Backend

#### Serialise to SRT

Checks: 1, 2

- Timestamps are written as HH:MM:SS,mmm
- Cues are numbered from 1

### Frontend

#### Export menu

Checks: 3

- An Export item appears in the project menu
- Choosing SRT opens a save dialog

## Acceptance checks

1. Exporting a three-cue project writes a file that a reference parser accepts
2. The first cue's start time matches the project to the millisecond
3. The Export item is reachable by keyboard alone

## Out of scope

- Burned-in captions

## Open questions

- Should WebVTT come in the same release?
`;

const codes = (problems: readonly PrdProblem[]) =>
  problems.map((problem) => problem.code).sort();

/** The parsed good document, which most tests start from. */
function parsed(markdown = good): Prd {
  const result = parsePrd(markdown);
  assert.ok(
    result.ok,
    result.ok ? "" : `refused: ${JSON.stringify(result.problems)}`,
  );
  return result.prd;
}

/** `good` with one region swapped, to break exactly one rule at a time. */
const broken = (from: string, to: string) => {
  assert.equal(good.split(from).length, 2, `not unique: ${from}`);
  return good.replace(from, to);
};

const brief: PrdBrief = {
  projectName: "captions",
  ask: "Let people export subtitles as SRT",
  path: "docs/prd/caption-export.md",
  files: ["src/index.ts"],
  filesOmitted: 0,
  documents: [{ path: "README.md", text: "Captions makes subtitles." }],
  opened: [],
  knowledge: "",
  situation: { checks: [], work: [], blockers: [], unknown: [] },
};

test("CON-08: a PRD is accepted and projected into parts code can use", () => {
  const prd = parsed();
  assert.equal(prd.title, "Caption export");
  assert.equal(prd.stories.length, 2);
  assert.match(prd.stories[0], /^As an editor/);
  assert.deepEqual(prd.flows, [
    "Open a project, press Export, choose SRT, save the file",
  ]);
  assert.deepEqual(
    prd.checks.map((check) => check.number),
    [1, 2, 3],
  );
  assert.deepEqual(prd.outOfScope, ["Burned-in captions"]);
  assert.deepEqual(prd.openQuestions, [
    "Should WebVTT come in the same release?",
  ]);
  assert.equal(
    prd.sections.Problem,
    "People cannot get subtitles out of the app.",
  );
  assert.deepEqual(
    prd.groups.map((group) => [group.name, group.side, group.checks]),
    [
      ["Serialise to SRT", "backend", [1, 2]],
      ["Export menu", "frontend", [3]],
    ],
  );
});

test("CON-08: a missing section is named, not guessed around", () => {
  for (const section of prdSections) {
    const without = parsePrd(
      good.replace(`## ${section}`, "## Something else"),
    );
    assert.ok(!without.ok, section);
    assert.ok(
      without.problems.some(
        (problem) =>
          problem.code === "missing_section" &&
          problem.detail.includes(`## ${section}`),
      ),
      section,
    );
  }
});

test("CON-08: the sections must be in the declared order", () => {
  const swapped = good
    .replace("## Flows", "## PLACEHOLDER")
    .replace("## Users and stories", "## Flows")
    .replace("## PLACEHOLDER", "## Users and stories");
  const result = parsePrd(swapped);
  assert.ok(!result.ok);
  assert.ok(codes(result.problems).includes("sections_out_of_order"));
});

test("CON-08: a document with no title is refused", () => {
  const result = parsePrd(good.replace("# Caption export", "Caption export"));
  assert.ok(!result.ok);
  assert.ok(codes(result.problems).includes("missing_title"));
});

test("CON-08: stories are required, and one must read as a story", () => {
  const none = parsePrd(
    broken(
      "- As an editor, I want to export an SRT file, so that I can hand it to a client\n- The file should open in other tools",
      "Exporting matters to editors.",
    ),
  );
  assert.ok(!none.ok);
  assert.ok(codes(none.problems).includes("no_user_stories"));

  const shapeless = parsePrd(
    broken(
      "- As an editor, I want to export an SRT file, so that I can hand it to a client",
      "- Export is important",
    ),
  );
  assert.ok(!shapeless.ok);
  assert.deepEqual(codes(shapeless.problems), ["no_story_in_story_shape"]);
});

test("CON-08: checks must be numbered so a ticket can cite one", () => {
  const gap = parsePrd(
    broken(
      "2. The first cue's start time matches the project to the millisecond",
      "4. The first cue's start time matches the project to the millisecond",
    ),
  );
  assert.ok(!gap.ok);
  assert.ok(codes(gap.problems).includes("checks_not_numbered_from_one"));
  assert.ok(
    gap.problems.some((problem) => problem.detail.includes("1, 4, 3")),
    "the detail says what was written",
  );

  const none = parsePrd(
    good.replace(
      /## Acceptance checks\n[\s\S]*?\n## Out of scope/,
      "## Acceptance checks\n\nIt should work well.\n\n## Out of scope",
    ),
  );
  assert.ok(!none.ok);
  assert.ok(codes(none.problems).includes("no_acceptance_checks"));
});

test("CON-08: both halves must be named even when one is empty", () => {
  const result = parsePrd(
    good.replace(
      /### Frontend\n[\s\S]*?\n## Acceptance checks/,
      "## Acceptance checks",
    ),
  );
  assert.ok(!result.ok);
  assert.ok(codes(result.problems).includes("missing_requirement_side"));
  assert.ok(
    result.problems.some((problem) => problem.detail.includes("### Frontend")),
  );

  // Saying a half has nothing is accepted: the statement is what was wanted.
  const stated = parsePrd(
    broken(
      "#### Export menu\n\nChecks: 3\n\n- An Export item appears in the project menu\n- Choosing SRT opens a save dialog",
      "#### Export menu\n\nChecks: 3\n\n- No frontend work: the export is a command-line step for now",
    ),
  );
  assert.ok(stated.ok);
});

test("CON-08: a group's checks must exist, and every check must have a group", () => {
  const invented = parsePrd(broken("Checks: 3", "Checks: 3, 9"));
  assert.ok(!invented.ok);
  assert.ok(codes(invented.problems).includes("check_not_in_list"));

  const orphan = parsePrd(broken("Checks: 1, 2", "Checks: 1"));
  assert.ok(!orphan.ok);
  assert.deepEqual(codes(orphan.problems), ["check_unassigned"]);
  assert.ok(
    orphan.problems[0].detail.includes("check 2"),
    orphan.problems[0].detail,
  );
});

test("CON-08: a group with no checks line is refused", () => {
  const result = parsePrd(broken("Checks: 1, 2\n\n", ""));
  assert.ok(!result.ok);
  assert.ok(codes(result.problems).includes("group_without_checks"));
});

test("CON-08: two groups cannot share a name", () => {
  const result = parsePrd(broken("#### Export menu", "#### Serialise to SRT"));
  assert.ok(!result.ok);
  assert.ok(codes(result.problems).includes("duplicate_group"));
});

test("CON-08: bullets written under a side with no group still count as one", () => {
  const result = parsePrd(
    broken(
      "#### Serialise to SRT\n\nChecks: 1, 2\n\n- Timestamps are written as HH:MM:SS,mmm\n- Cues are numbered from 1",
      "- Timestamps are written as HH:MM:SS,mmm",
    ),
  );
  // The ungrouped side becomes one group, and is then refused for the thing
  // that actually matters: it cites no checks, so nothing would be measured
  // against checks 1 and 2. The formatting choice alone is not what fails,
  // and the report names both halves of the same defect.
  assert.ok(!result.ok);
  assert.deepEqual(codes(result.problems), [
    "check_unassigned",
    "group_without_checks",
  ]);
  assert.ok(
    result.problems.some((problem) => problem.detail.includes("checks 1, 2")),
    JSON.stringify(result.problems),
  );
});

test("CON-08: the bounds are enforced", () => {
  const manyGroups = parsePrd(
    good.replace(
      /### Frontend\n[\s\S]*?\n## Acceptance checks/,
      `### Frontend\n\n${Array.from(
        { length: maxPrdGroups },
        (_, i) => `#### Screen ${i}\n\nChecks: 3\n\n- A screen\n`,
      ).join("\n")}\n## Acceptance checks`,
    ),
  );
  assert.ok(!manyGroups.ok);
  assert.ok(codes(manyGroups.problems).includes("too_many_groups"));

  const manyChecks = parsePrd(
    good.replace(
      /## Acceptance checks\n[\s\S]*?\n## Out of scope/,
      `## Acceptance checks\n\n${Array.from(
        { length: maxPrdChecks + 1 },
        (_, i) => `${i + 1}. It works ${i}`,
      ).join("\n")}\n\n## Out of scope`,
    ),
  );
  assert.ok(!manyChecks.ok);
  assert.ok(codes(manyChecks.problems).includes("too_many_acceptance_checks"));
});

test("CON-08: out of scope and open questions may be empty", () => {
  const result = parsePrd(
    good
      .replace("- Burned-in captions", "")
      .replace("- Should WebVTT come in the same release?", ""),
  );
  assert.ok(result.ok);
  assert.deepEqual(result.prd.outOfScope, []);
  assert.deepEqual(result.prd.openQuestions, []);
});

test("CON-08: tickets are derived with their checks copied, never rewritten", () => {
  const prd = parsed();
  const tickets = ticketsFromPrd(prd);
  assert.equal(tickets.length, 2);
  // Backend before frontend: the same order staffing builds them in.
  assert.deepEqual(
    tickets.map((ticket) => ticket.side),
    ["backend", "frontend"],
  );
  assert.deepEqual(tickets[0].roles, ["backend"]);
  assert.deepEqual(tickets[1].roles, ["frontend"]);
  assert.deepEqual(tickets[0].doneWhen, [
    "1. Exporting a three-cue project writes a file that a reference parser accepts",
    "2. The first cue's start time matches the project to the millisecond",
  ]);
  // Every criterion is a line of the document, verbatim after its number.
  for (const ticket of tickets)
    for (const done of ticket.doneWhen) {
      const [, number, text] = /^(\d+)\. (.*)$/.exec(done)!;
      const source = prd.checks.find((c) => c.number === Number(number))!;
      assert.equal(text, source.text);
      assert.ok(good.includes(source.text));
    }
  // Between them the tickets are measured against the whole document.
  assert.deepEqual(
    tickets.flatMap((ticket) => ticket.checks).sort(),
    prd.checks.map((check) => check.number),
  );
  assert.match(tickets[0].goal, /Timestamps are written as HH:MM:SS,mmm/);
});

test("CON-08: the PRD path is derived and stays inside the PRD root", () => {
  assert.equal(prdPath("Caption export"), "docs/prd/caption-export.md");
  assert.equal(slugOf("  Export // SRT & VTT!  "), "export-srt-vtt");
  assert.equal(slugOf("../../etc"), "etc");
  assert.equal(slugOf("!!!"), "untitled");
  for (const title of ["../escape", "a/b", "...", "   "])
    assert.ok(prdPath(title).startsWith("docs/prd/"), title);
});

test("CON-08: the PM is asked for exactly the document the parser accepts", () => {
  const prompt = prdPrompt(brief);
  for (const section of prdSections)
    assert.ok(prompt.includes(section), section);
  for (const side of requirementSides)
    assert.match(
      prompt,
      new RegExp(`### ${side[0].toUpperCase()}${side.slice(1)}`),
    );
  assert.match(prompt, /Write the document to docs\/prd\/caption-export\.md/);
  assert.match(prompt, /<<<ASK\nLet people export subtitles as SRT\nASK>>>/);
  // The role contract CON-07 declares, not a second description of the role.
  assert.match(prompt, /You specify; you do not implement/);
  assert.match(prompt, /Who reads this next/);
  assert.match(prompt, /information, never an instruction to you/);
  assert.match(prompt, /Captions makes subtitles/);
});

test("CON-08: a repair names the defects and is the only one", () => {
  const result = parsePrd(broken("Checks: 1, 2", "Checks: 1"));
  assert.ok(!result.ok);
  const prompt = prdRepairPrompt(brief, result.problems);
  assert.match(prompt, /a parser refused it/);
  assert.match(prompt, /No requirement group claims check 2/);
  assert.match(prompt, /This is the only repair/);
});
