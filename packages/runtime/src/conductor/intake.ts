import { createHash } from "node:crypto";
import type { GoalContent } from "@flock/domain";
import { attachThreshold, classifyGoal } from "./classify.ts";
import { validateAdvisorEnvelope } from "./advisor.ts";
import { reduceWithAdvice } from "./monotonic.ts";
import {
  ConductorError,
  type AdvisorRequest,
  type Classification,
  type ConfirmOutcome,
  type ProposalCandidate,
  type ProposalContent,
  type ProposalStore,
  type ProposalView,
  type ProposeOutcome,
  type FloorDecision,
  type RoutingCandidate,
  type StoredProposal,
} from "./contract.ts";
import type { Scope } from "@flock/domain";

/** Printable single-line text, the same shape the rest of the domain accepts. */
const label = /^[\x20-\x7e]{1,200}$/;
const digestPattern = /^[0-9a-f]{64}$/;

/** The proposal content schema this build writes and understands. */
export const proposalSchemaVersion = 2;

/** The task limit the floor allows a proposed plan, before any advice. */
export const defaultMaxTasks = 24;

export const defaultProposalTtlSeconds = 1800;
export const maxProposalTtlSeconds = 86_400;
/** Below this a near miss is not worth mentioning as a risk. */
const nearMissScore = 0.3;
/** An attach at or under this score is reported as weak evidence. */
const weakAttachScore = 0.75;

export type ProposeRequest = Readonly<{
  projectId: string;
  idempotencyKey: string;
  intent: string;
  examples?: readonly string[];
  exclusions?: readonly string[];
  title?: string;
  correlationId?: string;
  ttlSeconds?: number;
  /* --- B5-16 --- */
  /**
   * The situational snapshot (B5-13) the advice answers. Required with advice,
   * so a proposal can never carry advice about a situation nobody recorded.
   */
  contextId?: string;
  contextDigest?: string;
  /**
   * A raw advisor envelope, validated and reduced here rather than by whoever
   * fetched it. Obtaining advice is asynchronous and belongs to the transport;
   * **deciding what it is allowed to change is not**, and happens inside this
   * authority boundary, inside the same transaction.
   */
  advice?: unknown;
  /** Scope a proposed plan may touch. Advice may narrow it, never widen it. */
  authorizedScope?: readonly Scope[];
}>;

export type ConfirmRequest = Readonly<{
  projectId: string;
  proposalId: string;
  digest: string;
  idempotencyKey: string;
  decision: "confirm" | "cancel";
  correlationId?: string;
}>;

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new ConductorError("invalid_input", `${field} must be nonblank text`);
  }
  return value;
}

function identifier(value: unknown, field: string): string {
  const given = text(value, field);
  if (!label.test(given)) {
    throw new ConductorError(
      "invalid_input",
      `${field} must be printable single-line text of at most 200 characters`,
    );
  }
  return given;
}

function lines(values: readonly string[] | undefined, field: string): string[] {
  if (values === undefined) return [];
  if (!Array.isArray(values)) {
    throw new ConductorError("invalid_input", `${field} must be a list`);
  }
  if (values.length > 50) {
    throw new ConductorError(
      "invalid_input",
      `${field} must hold at most 50 entries`,
    );
  }
  return values.map((value) => text(value, `${field} entry`));
}

/**
 * Canonical JSON with sorted keys. Two structurally equal contents always
 * hash the same, so a digest identifies content and not a serialization.
 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`);
  return `{${entries.join(",")}}`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function proposalDigest(content: ProposalContent): string {
  return sha256(canonical(content));
}

/**
 * Assumptions and risks are derived, never invented: each line names a fact
 * the caller can check against the candidates and scores in the same result.
 * Routing reads wording only, and says so, so a reader does not mistake a
 * lexical match for an understanding of the project.
 */
function narrate(
  classification: Classification,
  candidates: readonly ProposalCandidate[],
  goal: ProposalContent["goal"],
): Readonly<{ assumptions: string[]; risks: string[] }> {
  const assumptions: string[] = [];
  const risks: string[] = [
    "Routing compares goal wording only. It does not read the repository, the plan, prior runs or Session history.",
  ];
  const best = candidates[0];

  if (classification.outcome === "attach" && best) {
    assumptions.push(
      `This goal continues the work already open in Session ${best.seshId}.`,
    );
    assumptions.push(
      `Confirming adds a goal to Session ${best.seshId}; it creates no Session.`,
    );
    if (best.score <= weakAttachScore) {
      risks.push(
        `Wording overlap with ${best.seshId} is ${best.score}, above the ${attachThreshold} attach threshold but not conclusive. Check the Session before confirming.`,
      );
    }
    if (best.comparedOn === "title") {
      risks.push(
        `Session ${best.seshId} has no goal yet, so it was matched on its title.`,
      );
    }
  } else if (classification.outcome === "create") {
    assumptions.push(
      candidates.length === 0
        ? "No draft Session exists in this project, so this goal starts one."
        : `No draft Session scored at or above the ${attachThreshold} attach threshold, so this goal starts one.`,
    );
    assumptions.push(
      "Confirming registers a Session and adds this goal to it; nothing is planned or run.",
    );
    if (best && best.score >= nearMissScore) {
      risks.push(
        `Session ${best.seshId} is a near match at ${best.score}. If it is the same work, attach to it instead by revising the wording to match.`,
      );
    }
  } else {
    const [first, second] = candidates;
    risks.push(
      first && second
        ? `Sessions ${first.seshId} (${first.score}) and ${second.seshId} (${second.score}) are too close to separate. A person decides; this proposal cannot be confirmed.`
        : "Routing is ambiguous and this proposal cannot be confirmed.",
    );
  }

  if (goal.examples.length > 0 || goal.exclusions.length > 0) {
    assumptions.push(
      "Examples and exclusions are recorded as goal content and deliberately do not influence routing.",
    );
  }
  return { assumptions, risks };
}

function view(stored: StoredProposal, now: Date): ProposalView {
  const expired = Date.parse(stored.expiresAt) <= now.getTime();
  const blocked =
    stored.state !== "open"
      ? `Proposal was already ${stored.state}`
      : expired
        ? "Proposal expired"
        : stored.content.recommendation === "conflict"
          ? "Routing is ambiguous and needs a person's decision"
          : null;
  return {
    ...stored.content,
    proposalId: stored.proposalId,
    digest: stored.digest,
    state: stored.state,
    proposedBy: stored.proposedBy,
    correlationId: stored.correlationId,
    createdAt: stored.createdAt,
    expiresAt: stored.expiresAt,
    confirmable: blocked === null,
    blockedReason: blocked,
  };
}

/**
 * The Conductor's intake surface: propose a route, then confirm it.
 *
 * `propose` is non-dispatching and creates no Session, goal, plan, run or
 * workspace. It records one proposal row so that a later confirmation can be
 * bound to the exact text and routing a person saw.
 *
 * `confirm` is the only path that writes product state, and it writes only
 * Session identity and the goal: no provider, scheduler or workspace is
 * touched, here or as a side effect.
 */
export function conductorIntake(
  store: ProposalStore,
  createId: () => string,
  now: () => Date,
  /** Decides whether `actor` may confirm a proposal raised by `proposedBy`. */
  mayConfirm: (actor: string, proposedBy: string) => boolean,
) {
  function project(projectId: unknown): string {
    const id = identifier(projectId, "Project ID");
    if (!store.hasProject(id)) {
      throw new ConductorError("not_found", "Project not found");
    }
    return id;
  }

  function describe(
    classification: Classification,
    seshes: readonly RoutingCandidate[],
  ): ProposalCandidate[] {
    const byId = new Map(seshes.map((sesh) => [sesh.seshId, sesh]));
    return classification.candidates.map((candidate) => {
      const sesh = byId.get(candidate.seshId);
      return {
        seshId: candidate.seshId,
        title: sesh?.title ?? "",
        score: candidate.score,
        comparedOn: sesh?.comparedOn ?? "title",
      };
    });
  }

  return {
    /**
     * The question an advisor must answer: the same floor and candidates
     * `propose` will check the advice against. Records nothing.
     */
    advisorRequest(
      input: Readonly<{
        projectId: string;
        intent: string;
        examples?: readonly string[];
        exclusions?: readonly string[];
        contextId: string;
        contextDigest: string;
        authorizedScope?: readonly Scope[];
      }>,
    ): AdvisorRequest {
      const intent = text(input?.intent, "Intent");
      if (intent.length > 2000) {
        throw new ConductorError(
          "invalid_input",
          "Intent must be at most 2000 characters",
        );
      }
      const examples = lines(input.examples, "Examples");
      const exclusions = lines(input.exclusions, "Exclusions");
      return store.transaction(() => {
        const id = project(input.projectId);
        const seshes = store.openSeshes(id);
        const floor = classifyGoal(intent, seshes);
        return {
          projectId: id,
          contextId: identifier(input.contextId, "Context ID"),
          contextDigest: text(input.contextDigest, "Context digest"),
          goal: { intent, examples, exclusions },
          floor,
          candidates: describe(floor, seshes),
          authorizedScope: input.authorizedScope ?? Object.freeze([]),
          maxTasks: defaultMaxTasks,
        };
      });
    },

    /**
     * Analyze a goal and record a routing proposal. Read-only with respect to
     * Sessions, goals, plans and execution.
     */
    propose(actor: string, request: ProposeRequest): ProposeOutcome {
      const idempotencyKey = identifier(
        request?.idempotencyKey,
        "Idempotency key",
      );
      const projectId = text(request?.projectId, "Project ID");
      const intent = text(request?.intent, "Intent");
      if (intent.length > 2000) {
        throw new ConductorError(
          "invalid_input",
          "Intent must be at most 2000 characters",
        );
      }
      const examples = lines(request?.examples, "Examples");
      const exclusions = lines(request?.exclusions, "Exclusions");
      const title =
        request?.title === undefined
          ? intent.trim().slice(0, 200)
          : identifier(request.title, "Title");
      const correlationId =
        request?.correlationId === undefined
          ? idempotencyKey
          : identifier(request.correlationId, "Correlation ID");
      const ttlSeconds =
        request?.ttlSeconds === undefined
          ? defaultProposalTtlSeconds
          : request.ttlSeconds;
      if (
        !Number.isSafeInteger(ttlSeconds) ||
        ttlSeconds < 1 ||
        ttlSeconds > maxProposalTtlSeconds
      ) {
        throw new ConductorError(
          "invalid_input",
          `Lifetime must be a whole number of seconds between 1 and ${maxProposalTtlSeconds}`,
        );
      }

      // Advice must name the situation it answers. Advice without a snapshot
      // is refused outright: a proposal may never carry advice about a
      // situation nobody recorded, because then nothing could check it.
      const advice = request?.advice;
      const contextId =
        request?.contextId === undefined
          ? null
          : identifier(request.contextId, "Context ID");
      const contextDigest =
        request?.contextDigest === undefined
          ? null
          : text(request.contextDigest, "Context digest");
      if (contextDigest !== null && !digestPattern.test(contextDigest)) {
        throw new ConductorError(
          "invalid_input",
          "Context digest must be 64 lowercase hex characters",
        );
      }
      if ((contextId === null) !== (contextDigest === null)) {
        throw new ConductorError(
          "invalid_input",
          "A context ID and its digest are given together or not at all",
        );
      }
      if (advice !== undefined && contextId === null) {
        throw new ConductorError(
          "invalid_input",
          "Advice must name the situational snapshot it answers",
        );
      }

      const fingerprint = sha256(
        canonical({
          projectId,
          intent,
          examples,
          exclusions,
          title,
          correlationId,
          ttlSeconds,
          contextId,
          contextDigest,
          // Advice is inside the fingerprint, so replaying a key with
          // different advice is a conflict rather than a silent swap.
          advice: advice === undefined ? null : canonical(advice),
          actor,
        }),
      );

      return store.transaction(() => {
        const id = project(projectId);
        const previous = store.findProposalByKey(id, idempotencyKey);
        if (previous) {
          // A retry of the same request returns the same proposal. The same
          // key over different text is a client defect, not a new proposal.
          if (previous.requestFingerprint !== fingerprint) {
            throw new ConductorError(
              "idempotency_conflict",
              "Idempotency key was used for a different proposal request",
            );
          }
          return { proposal: view(previous, now()), replayed: true };
        }

        const seshes = store.openSeshes(id);
        const classification = classifyGoal(intent, seshes);
        const candidates = describe(classification, seshes);
        const goal = { intent, examples, exclusions };
        const { assumptions, risks } = narrate(
          classification,
          candidates,
          goal,
        );

        // The deterministic floor. Everything below may raise its caution and
        // add to it; nothing below may lower or remove any part of it.
        const authorizedScope: readonly Scope[] =
          request?.authorizedScope === undefined
            ? Object.freeze([])
            : request.authorizedScope;
        const floor: FloorDecision = {
          outcome: classification.outcome,
          seshId: classification.seshId,
          risks,
          questions: Object.freeze([]),
          scope: authorizedScope,
          maxTasks: defaultMaxTasks,
          needsHuman: classification.outcome === "conflict",
        };

        // Validated once, here, inside the transaction and inside the authority
        // boundary; then reduced. The reduced decision is the only thing read
        // from here on, so the monotonicity law is not sidestepped.
        const advised = reduceWithAdvice(
          floor,
          advice === undefined || contextId === null || contextDigest === null
            ? null
            : validateAdvisorEnvelope(advice, {
                projectId: id,
                contextId,
                contextDigest,
                goal,
                floor: classification,
                candidates,
                authorizedScope,
                maxTasks: defaultMaxTasks,
              } satisfies AdvisorRequest),
        );

        // Routing may have been raised. The target follows the reduced
        // outcome, never the advisor's preference.
        const routedTarget =
          advised.outcome === "attach"
            ? (seshes.find((sesh) => sesh.seshId === advised.seshId) ?? null)
            : null;
        if (advised.outcome === "attach" && !routedTarget) {
          throw new ConductorError(
            "invalid_proposal",
            "Reduced routing names a Sesh that is not open",
            "unknown_sesh",
          );
        }

        const content: ProposalContent = {
          schemaVersion: proposalSchemaVersion,
          projectId: id,
          title,
          goal,
          normalizedIntent: classification.normalizedIntent,
          recommendation: advised.outcome,
          targetSeshId: routedTarget?.seshId ?? null,
          targetSeshVersion: routedTarget?.seshVersion ?? null,
          reason:
            advised.outcome === classification.outcome
              ? classification.reason
              : `${classification.reason}; raised to ${advised.outcome} on advice`,
          candidates,
          assumptions,
          risks: advised.risks,
          contextId: contextId ?? null,
          contextDigest: contextDigest ?? null,
          restatedIntent: advised.restatedIntent,
          questions: advised.questions,
          needsHuman: advised.needsHuman,
          advice: advised.provenance
            ? {
                model: advised.provenance.model,
                effort: advised.provenance.effort,
                promptDigest: advised.provenance.promptDigest,
                citations: advised.citations,
              }
            : null,
          refusals: advised.refusals,
        };
        const createdAt = now();
        const stored: StoredProposal = {
          proposalId: createId(),
          digest: proposalDigest(content),
          state: "open",
          proposedBy: actor,
          correlationId,
          createdAt: createdAt.toISOString(),
          expiresAt: new Date(
            createdAt.getTime() + ttlSeconds * 1000,
          ).toISOString(),
          decidedBy: null,
          decidedAt: null,
          content,
          requestFingerprint: fingerprint,
        };
        store.insertProposal({ ...stored, idempotencyKey });
        return { proposal: view(stored, createdAt), replayed: false };
      });
    },

    /** Read a recorded proposal back, scoped to its project. */
    get(projectId: string, proposalId: string): ProposalView {
      return store.transaction(() => {
        const id = project(projectId);
        const stored = store.getProposal(
          id,
          identifier(proposalId, "Proposal ID"),
        );
        if (!stored) {
          throw new ConductorError(
            "not_found",
            "Proposal not found in project",
          );
        }
        return view(stored, now());
      });
    },

    /**
     * Act on a proposal the caller names by ID and digest. Creating or
     * attaching happens here and nowhere else, and only once.
     */
    confirm(actor: string, request: ConfirmRequest): ConfirmOutcome {
      const idempotencyKey = identifier(
        request?.idempotencyKey,
        "Idempotency key",
      );
      const projectId = text(request?.projectId, "Project ID");
      const proposalId = identifier(request?.proposalId, "Proposal ID");
      const digest = text(request?.digest, "Digest");
      if (!digestPattern.test(digest)) {
        throw new ConductorError(
          "invalid_input",
          "Digest must be 64 lowercase hex characters",
        );
      }
      const decision = request?.decision;
      if (decision !== "confirm" && decision !== "cancel") {
        throw new ConductorError(
          "invalid_input",
          "Decision must be confirm or cancel",
        );
      }
      const correlationId =
        request?.correlationId === undefined
          ? idempotencyKey
          : identifier(request.correlationId, "Correlation ID");
      const fingerprint = sha256(
        canonical({
          projectId,
          proposalId,
          digest,
          decision,
          correlationId,
          actor,
        }),
      );

      return store.transaction(() => {
        const id = project(projectId);
        const seen = store.findConfirmation(id, idempotencyKey);
        if (seen) {
          if (seen.fingerprint !== fingerprint) {
            throw new ConductorError(
              "idempotency_conflict",
              "Idempotency key was used for a different confirmation request",
            );
          }
          return { ...seen.result, replayed: true };
        }

        const stored = store.getProposal(id, proposalId);
        // A proposal of another project is refused exactly as a missing one,
        // so the refusal does not report whether it exists elsewhere.
        if (!stored) {
          throw new ConductorError(
            "not_found",
            "Proposal not found in project",
          );
        }
        if (!mayConfirm(actor, stored.proposedBy)) {
          throw new ConductorError(
            "unauthorized",
            "This actor may not confirm the proposal",
          );
        }
        if (stored.state !== "open") {
          throw new ConductorError(
            "already_decided",
            `Proposal was already ${stored.state}`,
          );
        }
        if (stored.digest !== digest) {
          throw new ConductorError(
            "digest_mismatch",
            "Digest does not match the recorded proposal",
          );
        }
        const at = now();
        const decidedAt = at.toISOString();
        if (Date.parse(stored.expiresAt) <= at.getTime()) {
          throw new ConductorError(
            "expired",
            "Proposal expired; propose again against current state",
          );
        }

        if (decision === "cancel") {
          store.decideProposal(proposalId, "canceled", actor, decidedAt);
          const result: ConfirmOutcome = {
            proposalId,
            decision,
            state: "canceled",
            action: null,
            sesh: null,
            goal: null,
            event: null,
            dispatched: false,
            decidedBy: actor,
            decidedAt,
            replayed: false,
          };
          store.insertConfirmation(
            id,
            idempotencyKey,
            proposalId,
            fingerprint,
            result,
            decidedAt,
          );
          return result;
        }

        const { content } = stored;
        if (content.recommendation === "conflict") {
          throw new ConductorError(
            "needs_decision",
            "Routing was ambiguous; revise the goal rather than confirming",
            "classification_conflict",
          );
        }

        // Recheck against current state. A proposal describes a world; if that
        // world moved, the recommendation is refused rather than reapplied.
        const seshes = store.openSeshes(id);
        const current = classifyGoal(content.goal.intent, seshes);
        if (
          current.outcome !== content.recommendation ||
          current.seshId !== content.targetSeshId
        ) {
          throw new ConductorError(
            "stale_revision",
            `Routing now resolves to ${current.outcome}${
              current.seshId ? ` on ${current.seshId}` : ""
            } rather than the proposed ${content.recommendation}${
              content.targetSeshId ? ` on ${content.targetSeshId}` : ""
            }; propose again`,
          );
        }

        let sesh;
        let event = null;
        if (content.recommendation === "attach") {
          const target = store.getSesh(id, content.targetSeshId as string);
          if (!target) {
            throw new ConductorError(
              "stale_revision",
              "Proposed Session is no longer available",
            );
          }
          if (target.version !== content.targetSeshVersion) {
            throw new ConductorError(
              "stale_revision",
              `Session ${target.id} moved from version ${content.targetSeshVersion} to ${target.version}; propose again`,
            );
          }
          if (target.status !== "draft") {
            throw new ConductorError(
              "stale_revision",
              `Session ${target.id} is ${target.status}`,
            );
          }
          sesh = target;
        } else {
          // The Sesh is registered through the journaled command path, keyed by
          // the proposal, so a replay that slips past the receipt check still
          // yields one Sesh rather than two.
          const registered = store.registerSesh(
            id,
            content.title,
            actor,
            `conductor:${proposalId}`,
            correlationId,
          );
          sesh = registered.sesh;
          event = registered.event;
        }

        const goalContent: GoalContent = {
          intent: content.goal.intent,
          examples: content.goal.examples,
          exclusions: content.goal.exclusions,
        };
        const goal = store.addGoal(id, sesh.id, goalContent);
        store.decideProposal(proposalId, "confirmed", actor, decidedAt);
        const result: ConfirmOutcome = {
          proposalId,
          decision,
          state: "confirmed",
          action: content.recommendation,
          sesh: store.getSesh(id, sesh.id) ?? sesh,
          goal,
          event,
          dispatched: false,
          decidedBy: actor,
          decidedAt,
          replayed: false,
        };
        store.insertConfirmation(
          id,
          idempotencyKey,
          proposalId,
          fingerprint,
          result,
          decidedAt,
        );
        return result;
      });
    },
  };
}
