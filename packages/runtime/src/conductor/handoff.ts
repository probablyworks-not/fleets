/**
 * B5-02 — direct bounded ask and handoff between staffed roles.
 *
 * A **handoff** is one question a brief puts to one role, with a deadline, a
 * context pack held by reference, and exactly one reply. It is the narrow
 * channel that lets a backend engineer ask the PM what a goal actually means,
 * or a reviewer ask QA whether a check really ran, without either of them
 * inventing the answer.
 *
 * What it deliberately is not: **asking is not dispatching.** A handoff
 * records that a question exists and who owes an answer. Nothing here starts a
 * run, contacts a provider or creates an assignment — the same boundary a
 * brief holds, for the same reason.
 *
 * Four rules in here exist so an exchange cannot run away, and each is
 * enforced in code *and* in the schema rather than described:
 *
 *  - **Bounded depth.** A question raised while answering another carries
 *    depth + 1, and `maxHandoffDepth` is the end of it. Unbounded delegation
 *    is how a conversation between agents becomes a bill.
 *  - **No repeat inside one exchange.** The same kind of question to the same
 *    role may be asked once per chain. PM asks QA asks PM asks QA is the
 *    actual shape of an agent loop, and a unique index refuses its second step.
 *  - **One reply.** A settled handoff cannot be answered again, so a late or
 *    duplicated reply is discarded rather than dispatching a second time.
 *  - **A deadline is a deadline.** An expired handoff is recorded expired and
 *    cannot be answered. An answer that arrives after the asker stopped waiting
 *    is not an answer, and pretending otherwise is how stale work gets used.
 *
 * Message kinds are declared, not free text, which is what "structured" means
 * here: each kind names the one role that may be asked it, so a question to
 * the wrong role is refused instead of sitting in an inbox nobody owns.
 */

import { createHash } from "node:crypto";
import { ConductorError } from "./contract.ts";
import { roleCatalogue, type RoleId } from "./roles.ts";

export const handoffSchemaVersion = 1;

/**
 * How deep one exchange may go. Three is a chain of four participants, which
 * covers "ask the PM, who asks the tech lead, who asks design" and stops well
 * before anything that would read as a conversation.
 */
export const maxHandoffDepth = 3;

/** The longest a handoff may stay open. Beyond this nobody is still waiting. */
export const maxHandoffTtlSeconds = 86_400;
export const defaultHandoffTtlSeconds = 3_600;

export const maxQuestionLength = 2_000;
export const maxAnswerLength = 8_000;

/**
 * The declared message kinds. Each names the single role accountable for that
 * kind of answer, so routing is a lookup rather than a judgement.
 */
export type HandoffKind =
  | "clarify-goal"
  | "design-decision"
  | "verify-claim"
  | "review-finding"
  | "interface-decision";

export type HandoffKindDeclaration = Readonly<{
  id: HandoffKind;
  /** The one role that may be asked this. Data for a reader, not a prompt. */
  toRole: RoleId;
  summary: string;
}>;

export const handoffKinds: Readonly<
  Record<HandoffKind, HandoffKindDeclaration>
> = Object.freeze({
  "clarify-goal": Object.freeze({
    id: "clarify-goal",
    toRole: "pm",
    summary: "What the goal means where the brief found it ambiguous.",
  }),
  "design-decision": Object.freeze({
    id: "design-decision",
    toRole: "design",
    summary: "A visual or interaction choice the implementation needs settled.",
  }),
  "verify-claim": Object.freeze({
    id: "verify-claim",
    toRole: "qa",
    summary: "Whether a named check actually ran, and with what result.",
  }),
  "review-finding": Object.freeze({
    id: "review-finding",
    toRole: "reviewer",
    summary: "Whether a finding blocks, and what would resolve it.",
  }),
  "interface-decision": Object.freeze({
    id: "interface-decision",
    toRole: "tech-lead",
    summary: "An interface or contract question between two modules.",
  }),
});

export const handoffKindIds: readonly HandoffKind[] = Object.freeze(
  Object.keys(handoffKinds) as HandoffKind[],
);

export type HandoffState = "open" | "answered" | "expired" | "canceled";

/** A handoff as it is stored and read back. */
export type TaskHandoff = Readonly<{
  projectId: string;
  handoffId: string;
  seshId: string;
  /** Groups one exchange. The first ask starts a chain; replies extend it. */
  chainId: string;
  depth: number;
  parentHandoffId: string | null;
  fromBriefId: string;
  fromRole: string;
  toRole: string;
  kind: HandoffKind;
  question: string;
  /** The context pack the question was asked against. An id, never contents. */
  contextId: string;
  contextDigest: string;
  /** Correlates a reply with its question. A reply must quote it. */
  correlationId: string;
  state: HandoffState;
  askedAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredBy: string | null;
  answer: string | null;
  requestFingerprint: string;
}>;

export type AskRequest = Readonly<{
  projectId: string;
  seshId: string;
  /** The brief raising the question. Its role is read from the brief. */
  fromBriefId: string;
  kind: HandoffKind;
  question: string;
  /** The handoff this one was raised while answering, when it was. */
  parentHandoffId?: string | null;
  /** Clamped to `maxHandoffTtlSeconds`. */
  ttlSeconds?: number;
  idempotencyKey: string;
}>;

export type AskOutcome = Readonly<{
  handoff: TaskHandoff;
  /** True when an identical ask under the same key was already recorded. */
  replayed: boolean;
}>;

export type AnswerRequest = Readonly<{
  projectId: string;
  handoffId: string;
  /** Must match the handoff's own correlation id. */
  correlationId: string;
  /** The brief answering. Its role must be the role that was asked. */
  fromBriefId: string;
  answer: string;
}>;

/** What a brief needs to be known by, to ask or to answer. */
export type HandoffBrief = Readonly<{
  briefId: string;
  seshId: string;
  role: string;
  contextId: string;
  contextDigest: string;
}>;

export interface HandoffStore {
  transaction<T>(work: () => T): T;
  getBrief(projectId: string, briefId: string): HandoffBrief | undefined;
  findByKey(projectId: string, idempotencyKey: string): TaskHandoff | undefined;
  getHandoff(projectId: string, handoffId: string): TaskHandoff | undefined;
  /** Every handoff of one exchange, oldest first. */
  chain(projectId: string, chainId: string): readonly TaskHandoff[];
  /** The key is carried alongside the record, as proposals do, not inside it. */
  insertHandoff(
    handoff: TaskHandoff & Readonly<{ idempotencyKey: string }>,
  ): void;
  /** Settles an open handoff. False when it was no longer open. */
  settle(
    projectId: string,
    handoffId: string,
    state: Exclude<HandoffState, "open">,
    answeredAt: string | null,
    answeredBy: string | null,
    answer: string | null,
  ): boolean;
  /** Open handoffs owed by one role, oldest first. */
  inbox(projectId: string, toRole: string): readonly TaskHandoff[];
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(",")}}`;
}

/**
 * The preimage an ask's fingerprint is taken over. A replay under the same key
 * must be the same question from the same brief against the same context; a
 * different one is a conflict rather than a second handoff.
 */
export function askFingerprint(
  request: Readonly<{
    projectId: string;
    seshId: string;
    fromBriefId: string;
    kind: string;
    question: string;
    parentHandoffId: string | null;
    contextDigest: string;
  }>,
): string {
  return createHash("sha256")
    .update(
      canonical({
        schemaVersion: handoffSchemaVersion,
        projectId: request.projectId,
        seshId: request.seshId,
        fromBriefId: request.fromBriefId,
        kind: request.kind,
        question: request.question,
        parentHandoffId: request.parentHandoffId,
        contextDigest: request.contextDigest,
      }),
    )
    .digest("hex");
}

function requireText(value: unknown, max: number, field: string): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > max
  ) {
    throw new ConductorError(
      "invalid_input",
      `Expected ${field} as 1 to ${max} characters of text`,
      `invalid_${field}`,
    );
  }
  return value;
}

export function conductorHandoffs(
  store: HandoffStore,
  createId: () => string,
  clock: () => Date,
) {
  function requireBrief(projectId: string, briefId: string): HandoffBrief {
    const brief = store.getBrief(projectId, briefId);
    if (!brief) {
      // A brief in another project is refused exactly as one that does not
      // exist, so a refusal is never an existence oracle.
      throw new ConductorError(
        "not_found",
        "Task brief not found in project",
        "unknown_brief",
      );
    }
    return brief;
  }

  function requireHandoff(projectId: string, handoffId: string): TaskHandoff {
    const handoff = store.getHandoff(projectId, handoffId);
    if (!handoff) {
      throw new ConductorError(
        "not_found",
        "Handoff not found in project",
        "unknown_handoff",
      );
    }
    return handoff;
  }

  /**
   * Reads a handoff's current state against the clock. An open handoff whose
   * deadline has passed reads as expired here before anything acts on it, so
   * no caller sees "open" for something nobody is waiting on any more.
   */
  function effectiveState(handoff: TaskHandoff, at: Date): HandoffState {
    if (handoff.state !== "open") return handoff.state;
    return Date.parse(handoff.expiresAt) <= at.getTime() ? "expired" : "open";
  }

  return {
    /**
     * Put one bounded question to one role. Records that an answer is owed;
     * dispatches nothing.
     */
    ask(request: AskRequest): AskOutcome {
      if (!request || typeof request !== "object") {
        throw new ConductorError(
          "invalid_input",
          "Expected an ask request",
          "not_a_request",
        );
      }
      const idempotencyKey = requireText(
        request.idempotencyKey,
        200,
        "idempotencyKey",
      );
      const question = requireText(
        request.question,
        maxQuestionLength,
        "question",
      );
      const declaration = (
        handoffKinds as Record<string, HandoffKindDeclaration | undefined>
      )[request.kind];
      if (!declaration) {
        throw new ConductorError(
          "invalid_input",
          `Unknown handoff kind ${JSON.stringify(request.kind)}; declared kinds are ${handoffKindIds.join(", ")}`,
          "unknown_kind",
        );
      }
      const ttlSeconds = Math.min(
        Math.max(
          Number.isSafeInteger(request.ttlSeconds)
            ? (request.ttlSeconds as number)
            : defaultHandoffTtlSeconds,
          1,
        ),
        maxHandoffTtlSeconds,
      );

      return store.transaction(() => {
        const brief = requireBrief(request.projectId, request.fromBriefId);
        if (brief.seshId !== request.seshId) {
          throw new ConductorError(
            "invalid_input",
            "Brief belongs to another Session",
            "brief_session_mismatch",
          );
        }
        // A role does not ask itself: that is not a handoff, it is a note.
        if (brief.role === declaration.toRole) {
          throw new ConductorError(
            "invalid_input",
            `Role ${brief.role} cannot ask itself a ${declaration.id} question`,
            "self_handoff",
          );
        }

        const print = askFingerprint({
          projectId: request.projectId,
          seshId: request.seshId,
          fromBriefId: request.fromBriefId,
          kind: declaration.id,
          question,
          parentHandoffId: request.parentHandoffId ?? null,
          contextDigest: brief.contextDigest,
        });
        const previous = store.findByKey(request.projectId, idempotencyKey);
        if (previous) {
          if (previous.requestFingerprint !== print) {
            throw new ConductorError(
              "idempotency_conflict",
              "Idempotency key was already used for a different question",
              "idempotency_conflict",
            );
          }
          return Object.freeze({ handoff: previous, replayed: true });
        }

        // Depth and chain. A question raised while answering another belongs to
        // that exchange and sits one step deeper.
        let chainId = createId();
        let depth = 0;
        let parentHandoffId: string | null = null;
        if (
          request.parentHandoffId !== undefined &&
          request.parentHandoffId !== null
        ) {
          const parent = requireHandoff(
            request.projectId,
            request.parentHandoffId,
          );
          if (parent.seshId !== request.seshId) {
            throw new ConductorError(
              "invalid_input",
              "Parent handoff belongs to another Session",
              "parent_session_mismatch",
            );
          }
          // Only the role that was asked may raise a question while answering.
          if (parent.toRole !== brief.role) {
            throw new ConductorError(
              "unauthorized",
              `Role ${brief.role} was not asked handoff ${parent.handoffId}`,
              "not_the_answerer",
            );
          }
          parentHandoffId = parent.handoffId;
          chainId = parent.chainId;
          depth = parent.depth + 1;
          if (depth > maxHandoffDepth) {
            // The bound, stated as a refusal rather than a warning. An
            // exchange that needs a fifth participant needs a person.
            throw new ConductorError(
              "invalid_input",
              `Handoff chain ${chainId} is already ${maxHandoffDepth} deep; a person decides from here`,
              "depth_exceeded",
            );
          }
        }

        // The loop itself: the same question of the same kind to the same role,
        // a second time in one exchange. The schema refuses it too; this
        // refusal exists so the caller gets a reason rather than a constraint
        // violation.
        for (const earlier of store.chain(request.projectId, chainId)) {
          if (
            earlier.toRole === declaration.toRole &&
            earlier.kind === declaration.id
          ) {
            throw new ConductorError(
              "invalid_input",
              `Chain ${chainId} already asked ${declaration.toRole} a ${declaration.id} question`,
              "repeat_in_chain",
            );
          }
        }

        const at = clock();
        const handoff: TaskHandoff = Object.freeze({
          projectId: request.projectId,
          handoffId: createId(),
          seshId: request.seshId,
          chainId,
          depth,
          parentHandoffId,
          fromBriefId: brief.briefId,
          fromRole: brief.role,
          toRole: declaration.toRole,
          kind: declaration.id,
          question,
          // Carried by reference from the asking brief, so the answerer reads
          // the same situation the question was raised against.
          contextId: brief.contextId,
          contextDigest: brief.contextDigest,
          correlationId: createId(),
          state: "open",
          askedAt: at.toISOString(),
          expiresAt: new Date(at.getTime() + ttlSeconds * 1000).toISOString(),
          answeredAt: null,
          answeredBy: null,
          answer: null,
          requestFingerprint: print,
        });
        store.insertHandoff({ ...handoff, idempotencyKey });
        return Object.freeze({ handoff, replayed: false });
      });
    },

    /**
     * Answer a handoff exactly once. The reply must quote the correlation id
     * and come from a brief holding the role that was asked.
     */
    answer(request: AnswerRequest): TaskHandoff {
      const answer = requireText(request.answer, maxAnswerLength, "answer");
      // Identity and correlation are checked before the deadline, and outside
      // any transaction, so a caller holding the wrong id learns nothing about
      // who the handoff was for and nothing is written on the way to a refusal.
      const handoff = requireHandoff(request.projectId, request.handoffId);
      const brief = requireBrief(request.projectId, request.fromBriefId);
      if (handoff.correlationId !== request.correlationId) {
        throw new ConductorError(
          "invalid_input",
          "Reply does not quote this handoff's correlation id",
          "correlation_mismatch",
        );
      }
      if (brief.role !== handoff.toRole) {
        throw new ConductorError(
          "unauthorized",
          `Handoff ${handoff.handoffId} was put to ${handoff.toRole}, not ${brief.role}`,
          "not_the_answerer",
        );
      }

      const at = clock();
      const state = effectiveState(handoff, at);
      if (state === "expired") {
        // The expiry is committed in its own transaction and only then
        // reported. Recording it inside the transaction this call goes on to
        // abort would roll the record back with the refusal, leaving the
        // expiry to be rediscovered by whoever looked next.
        store.transaction(() =>
          store.settle(
            request.projectId,
            handoff.handoffId,
            "expired",
            null,
            null,
            null,
          ),
        );
        throw new ConductorError(
          "expired",
          `Handoff ${handoff.handoffId} expired at ${handoff.expiresAt}`,
          "handoff_expired",
        );
      }
      if (state !== "open") {
        throw new ConductorError(
          "already_decided",
          `Handoff ${handoff.handoffId} is already ${state}`,
          "already_settled",
        );
      }

      return store.transaction(() => {
        if (
          !store.settle(
            request.projectId,
            handoff.handoffId,
            "answered",
            at.toISOString(),
            brief.briefId,
            answer,
          )
        ) {
          // Someone settled it between the read and the write. One reply means
          // one reply, so this caller's answer is refused rather than applied.
          throw new ConductorError(
            "already_decided",
            `Handoff ${handoff.handoffId} was settled concurrently`,
            "already_settled",
          );
        }
        return Object.freeze({
          ...handoff,
          state: "answered" as const,
          answeredAt: at.toISOString(),
          answeredBy: brief.briefId,
          answer,
        });
      });
    },

    /** Withdraw an open question. The asker stops waiting; nobody owes a reply. */
    cancel(projectId: string, handoffId: string): TaskHandoff {
      return store.transaction(() => {
        const handoff = requireHandoff(projectId, handoffId);
        const state = effectiveState(handoff, clock());
        if (state !== "open") {
          throw new ConductorError(
            "already_decided",
            `Handoff ${handoffId} is already ${state}`,
            "already_settled",
          );
        }
        store.settle(projectId, handoffId, "canceled", null, null, null);
        return Object.freeze({ ...handoff, state: "canceled" as const });
      });
    },

    /** Read one handoff, with its deadline applied. */
    get(projectId: string, handoffId: string): TaskHandoff {
      const handoff = requireHandoff(projectId, handoffId);
      return Object.freeze({
        ...handoff,
        state: effectiveState(handoff, clock()),
      });
    },

    /**
     * The open questions a role owes an answer to. Expired ones are not
     * listed: an inbox is what somebody is still waiting for.
     */
    inbox(projectId: string, toRole: string): readonly TaskHandoff[] {
      if (!(toRole in roleCatalogue)) {
        throw new ConductorError(
          "invalid_input",
          `Unknown role ${JSON.stringify(toRole)}`,
          "unknown_role",
        );
      }
      const at = clock();
      return Object.freeze(
        store
          .inbox(projectId, toRole)
          .filter((handoff) => effectiveState(handoff, at) === "open"),
      );
    },

    /** One exchange, oldest first, with each deadline applied. */
    chain(projectId: string, chainId: string): readonly TaskHandoff[] {
      const at = clock();
      return Object.freeze(
        store
          .chain(projectId, chainId)
          .map((handoff) =>
            Object.freeze({ ...handoff, state: effectiveState(handoff, at) }),
          ),
      );
    },

    /**
     * Record expiry for every open handoff past its deadline. Expiry is a fact
     * about the clock, so reading already reports it; this persists it so the
     * record does not depend on somebody having looked.
     */
    sweep(projectId: string, toRole: string): number {
      const at = clock();
      return store.transaction(() => {
        let swept = 0;
        for (const handoff of store.inbox(projectId, toRole)) {
          if (effectiveState(handoff, at) !== "expired") continue;
          if (
            store.settle(
              projectId,
              handoff.handoffId,
              "expired",
              null,
              null,
              null,
            )
          ) {
            swept += 1;
          }
        }
        return swept;
      });
    },
  };
}
