/**
 * CON-07 — a role is a contract, not a word, and the contracts chain.
 *
 * Before this module the only thing that reached a working agent about its
 * role was the word itself: `taskPrompt` rendered `Task t1 (role: pm)`, so a
 * product manager and a backend engineer received byte-identical instructions
 * apart from five characters. Whatever a role *meant* lived in documents no
 * agent reads.
 *
 * The fix is not a per-role description. It is a **chain**: each handover
 * declares what the next role needs to take from it. The PRD carries user
 * stories *because the designer designs from them*; the design contract
 * enumerates every state *because QA tests them*; the engineers satisfy
 * acceptance checks *because the reviewer and QA judge against those exact
 * checks*. A section exists in a handover only because some downstream role
 * was named as needing it.
 *
 * Four properties are deliberate:
 *
 *  - **Declarations, never prompts.** Each entry is data, like `roleCatalogue`
 *    beside it. Nothing here consults a model, and the renderer is a pure
 *    function, so what an agent was told is reproducible from records alone.
 *  - **The chain is checked, not hoped for.** `feeds` and `requires` are two
 *    views of one relation, and `chainBreaks` reports any place they disagree.
 *    A test fails if a role is told to build on an upstream that never agreed
 *    to supply it, which is how a silently dropped section gets caught.
 *  - **Sections are a contract a reader can check.** They are the same list a
 *    validator uses (the PRD parser in CON-08), so "the PM wrote a PRD" is
 *    decided by code instead of by the PM saying so.
 *  - **It describes the output, not the method.** A handover says what must
 *    exist at the end and who needs it. It does not script how an agent works;
 *    that is the provider's own loop and not ours to drive.
 *
 * A handover grants nothing. Write scope comes from the role's declared scope
 * and the approved plan; naming an artifact here reaches no path a selection
 * did not already authorize.
 */

import { roleCatalogue, prdRoot, roleIds, type RoleId } from "./roles.ts";

/** One downstream role, and what it takes from this handover. */
export type HandoverConsumer = Readonly<{
  role: RoleId;
  /** What that role needs from this artifact, in its own terms. */
  needs: string;
}>;

export type RoleHandover = Readonly<{
  /**
   * What the agent must leave behind, in one noun phrase. Shown to the agent
   * and to the person reading the plan.
   */
  artifact: string;
  /**
   * Where it belongs, when the role owns a fixed location. Null when the plan's
   * own write scope decides, which is every engineering role.
   */
  path: string | null;
  /** Headings the artifact must contain, in order. Empty when it is code. */
  sections: readonly string[];
  /** One line on what the role is accountable for, written to the agent. */
  accountableFor: string;
  /** Roles that read this artifact, and what each one takes from it. */
  feeds: readonly HandoverConsumer[];
  /** Roles whose handover this one builds on. The mirror of `feeds`. */
  requires: readonly RoleId[];
}>;

/**
 * The PRD's required sections, in the order a reader expects them.
 *
 * Exported because CON-08's parser validates against this exact list: one
 * declaration, so the document the PM is asked for and the document the code
 * accepts cannot drift apart.
 */
export const prdSections: readonly string[] = Object.freeze([
  "Problem",
  "Users and stories",
  "Flows",
  "Functional requirements",
  "Acceptance checks",
  "Out of scope",
  "Open questions",
]);

/**
 * The design contract's required sections.
 *
 * "States" is not a courtesy heading. QA's report is organised by state, and a
 * state nobody wrote down is a state nobody tests — so the designer is asked
 * for empty, loading, error, permission and success on every screen, and the
 * chain below records QA as the reason.
 */
export const designSections: readonly string[] = Object.freeze([
  "Screens",
  "States",
  "Interactions",
  "Tokens and spacing",
  "Accessibility",
]);

export const roleHandovers: Readonly<Record<RoleId, RoleHandover>> =
  Object.freeze({
    pm: Object.freeze({
      artifact: "a product requirements document",
      path: prdRoot,
      sections: prdSections,
      accountableFor:
        "Deciding what the work is and how anyone will know it is done. You specify; you do not implement.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "design",
          needs:
            "user stories and flows concrete enough to design screens from, without asking you what a story meant",
        }),
        Object.freeze({
          role: "backend",
          needs: "the backend half of the functional requirements",
        }),
        Object.freeze({
          role: "frontend",
          needs: "the frontend half of the functional requirements",
        }),
        Object.freeze({
          role: "fullstack",
          needs: "the functional requirements, both halves",
        }),
        Object.freeze({
          role: "qa",
          needs:
            "numbered acceptance checks it can test one by one, and the stories they belong to",
        }),
        Object.freeze({
          role: "reviewer",
          needs: "the acceptance checks the work is judged against",
        }),
        Object.freeze({
          role: "tech-lead",
          needs:
            "what the work must do, so the interfaces answer a requirement rather than a guess",
        }),
        Object.freeze({
          role: "docs",
          needs: "what was decided and why, to record against its source",
        }),
      ]),
      requires: Object.freeze<RoleId[]>([]),
    }),
    "tech-lead": Object.freeze({
      artifact: "an interface and decision note",
      path: null,
      sections: Object.freeze([
        "Decision",
        "Interfaces",
        "Risks",
        "Alternatives considered",
      ]),
      accountableFor:
        "Deciding the interfaces and recording why. No large rewrites.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "backend",
          needs: "the interfaces to build against",
        }),
        Object.freeze({
          role: "frontend",
          needs: "the interfaces to build against",
        }),
        Object.freeze({
          role: "fullstack",
          needs: "the interfaces to build against",
        }),
      ]),
      requires: Object.freeze<RoleId[]>(["pm"]),
    }),
    design: Object.freeze({
      artifact: "a design contract",
      path: null,
      sections: designSections,
      accountableFor:
        "Deciding how it looks and behaves, precisely enough for an engineer to build without guessing and for QA to test without asking. Every screen states its empty, loading, error, permission and success states; a state you leave out is a state nobody tests.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "frontend",
          needs: "screens, states, interactions and tokens to build exactly",
        }),
        Object.freeze({
          role: "fullstack",
          needs: "screens, states, interactions and tokens to build exactly",
        }),
        Object.freeze({
          role: "qa",
          needs:
            "every state of every screen, so the test matrix covers what was designed rather than what was remembered",
        }),
      ]),
      requires: Object.freeze<RoleId[]>(["pm"]),
    }),
    backend: Object.freeze({
      artifact: "working server-side code and the tests that cover it",
      path: null,
      sections: Object.freeze([]),
      accountableFor:
        "Implementing within your assigned module, with tests, and changing nothing outside it. State which acceptance checks your work satisfies.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "qa",
          needs: "a candidate to run the protected checks against",
        }),
        Object.freeze({
          role: "reviewer",
          needs: "a diff to read, and which acceptance checks it claims",
        }),
      ]),
      requires: Object.freeze<RoleId[]>(["pm", "tech-lead"]),
    }),
    frontend: Object.freeze({
      artifact: "working interface code and the tests that cover it",
      path: null,
      sections: Object.freeze([]),
      accountableFor:
        "Implementing within your assigned module, with tests, and changing nothing outside it. Build every state the design contract names, not only the successful one.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "qa",
          needs: "a candidate to run the protected checks against",
        }),
        Object.freeze({
          role: "reviewer",
          needs: "a diff to read, and which acceptance checks it claims",
        }),
      ]),
      requires: Object.freeze<RoleId[]>(["pm", "tech-lead", "design"]),
    }),
    fullstack: Object.freeze({
      artifact: "working code across client and server, and its tests",
      path: null,
      sections: Object.freeze([]),
      accountableFor:
        "Implementing within your assigned module, with tests, and changing nothing outside it. State which acceptance checks your work satisfies.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "qa",
          needs: "a candidate to run the protected checks against",
        }),
        Object.freeze({
          role: "reviewer",
          needs: "a diff to read, and which acceptance checks it claims",
        }),
      ]),
      requires: Object.freeze<RoleId[]>(["pm", "tech-lead", "design"]),
    }),
    qa: Object.freeze({
      artifact: "a pass or fail report with the evidence behind it",
      path: null,
      sections: Object.freeze([
        "What was run",
        "Result per acceptance check",
        "Result per designed state",
        "Evidence",
        "What was not covered",
      ]),
      accountableFor:
        "Running the protected checks and reporting what actually happened, check by check and state by state. You do not edit the work you assess, and a check you did not run is not a pass.",
      feeds: Object.freeze<HandoverConsumer[]>([
        Object.freeze({
          role: "reviewer",
          needs: "evidence to weigh, and what it does not cover",
        }),
      ]),
      requires: Object.freeze<RoleId[]>([
        "pm",
        "design",
        "backend",
        "frontend",
        "fullstack",
      ]),
    }),
    reviewer: Object.freeze({
      artifact: "findings, each one blocking or not",
      path: null,
      sections: Object.freeze(["Verdict", "Blocking findings", "Notes"]),
      accountableFor:
        "Reading the diff and the evidence and saying plainly whether it does what was asked. You do not edit the work you review.",
      feeds: Object.freeze<HandoverConsumer[]>([]),
      requires: Object.freeze<RoleId[]>([
        "pm",
        "backend",
        "frontend",
        "fullstack",
        "qa",
      ]),
    }),
    docs: Object.freeze({
      artifact: "updated records, each with its source",
      path: null,
      sections: Object.freeze([]),
      accountableFor:
        "Recording what changed, with sources. A proposal you write never becomes a rule by being written.",
      feeds: Object.freeze<HandoverConsumer[]>([]),
      requires: Object.freeze<RoleId[]>(["pm"]),
    }),
  });

export const handoverFor = (role: RoleId): RoleHandover => roleHandovers[role];

/**
 * Every place `feeds` and `requires` disagree, as readable sentences.
 *
 * The two are one relation written from both ends, so that each role's entry
 * reads completely on its own. Written twice, they can drift — a role told to
 * build on an upstream that never agreed to supply it is a chain with a hole
 * in it, and the hole is exactly what this returns. Empty means the chain is
 * sound; a test asserts that and fails loudly when someone adds a role and
 * wires only one direction.
 */
export function chainBreaks(): readonly string[] {
  const breaks: string[] = [];
  for (const role of roleIds) {
    for (const upstream of roleHandovers[role].requires) {
      if (!roleHandovers[upstream].feeds.some((fed) => fed.role === role)) {
        breaks.push(
          `${role} requires ${upstream}, but ${upstream} does not declare it feeds ${role}`,
        );
      }
    }
    for (const fed of roleHandovers[role].feeds) {
      if (!roleHandovers[fed.role].requires.includes(role)) {
        breaks.push(
          `${role} feeds ${fed.role}, but ${fed.role} does not declare it requires ${role}`,
        );
      }
    }
  }
  return Object.freeze(breaks);
}

/**
 * The role's part of a task prompt: who the agent is, what it answers for,
 * what must exist when it stops, and who is waiting for it.
 *
 * The last part is the point. An agent that knows the designer reads its user
 * stories writes different user stories.
 *
 * Pure and total over `RoleId`. An unknown role cannot reach here — callers
 * hold a `RoleId` the catalogue has already validated — so this never invents
 * a default, which would quietly give an unrecognised role an engineer's
 * contract.
 */
export function roleContractSection(role: RoleId): string {
  const declaration = roleCatalogue[role];
  const handover = roleHandovers[role];
  const lines = [
    `You are the ${declaration.title} on this task.`,
    `Accountable for: ${handover.accountableFor}`,
    `Hand over: ${handover.artifact}${
      handover.path ? `, under ${handover.path}/` : ""
    }.`,
  ];
  if (handover.sections.length) {
    lines.push(
      `It must contain these sections, with these headings, in this order:\n${handover.sections
        .map((section) => `- ${section}`)
        .join("\n")}`,
    );
  }
  if (handover.feeds.length) {
    lines.push(
      `Who reads this next, and what they need from it:\n${handover.feeds
        .map((fed) => `- ${roleCatalogue[fed.role].title}: ${fed.needs}`)
        .join("\n")}`,
    );
  }
  if (!declaration.mayWrite) {
    lines.push(
      "You change no file. Your finding is your output; report it and stop.",
    );
  }
  return lines.join("\n");
}
