import {
  ConductorError,
  type Classification,
  type OpenSesh,
} from "./contract.ts";

/**
 * Classification runs before any model is consulted and uses only the intent
 * text. It is pure and deterministic: the same submission against the same
 * Seshes always yields the same outcome, independent of input order.
 */

const stopWords = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "be",
  "but",
  "by",
  "for",
  "from",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "then",
  "this",
  "to",
  "with",
]);

/** Lowercases, strips punctuation and collapses whitespace. ASCII only. */
export function normalizeIntent(intent: string): string {
  return intent
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokens(intent: string): Set<string> {
  return new Set(
    normalizeIntent(intent)
      .split(" ")
      .filter((word) => word.length > 1 && !stopWords.has(word)),
  );
}

/** Jaccard similarity, rounded to four places so scores compare exactly. */
function similarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : Math.round((shared / union) * 10_000) / 10_000;
}

export const attachThreshold = 0.6;
export const conflictMargin = 0.1;

/**
 * Decide whether a new goal belongs to an existing Sesh, needs a new one, or
 * is genuinely ambiguous. Ambiguity is reported as a conflict for a person to
 * resolve; it is never guessed, because attaching to the wrong Sesh silently
 * mixes unrelated work.
 */
export function classifyGoal(
  intent: string,
  seshes: readonly OpenSesh[],
): Classification {
  if (typeof intent !== "string" || !intent.trim()) {
    throw new ConductorError("invalid_input", "A goal needs an intent");
  }
  const normalizedIntent = normalizeIntent(intent);
  if (!normalizedIntent) {
    // The intent has content but none of it survives ASCII normalization, as
    // with a goal written in another script. It cannot be matched against
    // anything, so it starts its own Sesh. Refusing it outright would lock the
    // user out of the Conductor for writing in their own language.
    return {
      outcome: "create",
      seshId: null,
      candidates: [],
      reason: "intent has no ASCII-classifiable tokens",
      normalizedIntent,
    };
  }
  const subject = tokens(intent);

  const candidates = seshes
    .filter((sesh) => sesh.status === "draft")
    .map((sesh) => ({
      seshId: sesh.seshId,
      score:
        normalizeIntent(sesh.intent) === normalizedIntent
          ? 1
          : similarity(subject, tokens(sesh.intent)),
    }))
    // Sorting by score then by id makes the result independent of input order.
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.seshId < b.seshId ? -1 : a.seshId > b.seshId ? 1 : 0),
    );

  const best = candidates[0];
  if (!best || best.score < attachThreshold) {
    return {
      outcome: "create",
      seshId: null,
      candidates,
      reason: best
        ? `best candidate scored ${best.score} below ${attachThreshold}`
        : "no open Sesh to attach to",
      normalizedIntent,
    };
  }

  const runnerUp = candidates[1];
  if (runnerUp && best.score - runnerUp.score < conflictMargin) {
    return {
      outcome: "conflict",
      seshId: null,
      candidates,
      reason: `candidates ${best.seshId} and ${runnerUp.seshId} are too close to separate`,
      normalizedIntent,
    };
  }

  return {
    outcome: "attach",
    seshId: best.seshId,
    candidates,
    reason: `candidate ${best.seshId} scored ${best.score}`,
    normalizedIntent,
  };
}
