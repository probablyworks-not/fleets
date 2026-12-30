/**
 * B5-13 (ADR-017) — the Conductor's situational snapshot.
 *
 * A generated, versioned, read-only projection of what the Conductor can see
 * about one project at one instant. It follows the discipline ADR-014 set for
 * context packs rather than inventing a second one:
 *
 *  1. **It is a snapshot, not a store.** There is no edit path. Reassembling
 *     produces a new context; the tables are immutable by trigger.
 *  2. **It records references and counts, never bodies.** Knowledge enters as
 *     a reference to a context pack assembled for a `conductor` consumer, so a
 *     forgotten memory leaves no readable copy behind here either.
 *  3. **Nothing is dropped silently.** Every source that contributed nothing is
 *     recorded as an omission with a reason, so a reader can see exactly what
 *     the Conductor does *not* know — including the sources Flock cannot
 *     project yet.
 *
 * It consults **no model**, and it reads memory through nothing but the
 * injected knowledge function, which is the shared context surface (B5-11). The
 * runtime package holds no memory repository of its own, which B5-12 enforces.
 */

import { createHash } from "node:crypto";
import { ConductorError } from "./contract.ts";
import type {
  ConductorContext,
  ConductorContextOmission,
  ConductorContextSession,
  ConductorContextSpec,
  ConductorContextView,
  KnowledgeReference,
  SituationStore,
} from "./contract.ts";

/** The sources a situational snapshot draws on, in the order it reports them. */
export const situationSources = [
  "sessions",
  "specs",
  "knowledge",
  "verification",
  "blockers",
] as const;

export const maxSituationSessions = 100;
export const maxSituationSpecs = 50;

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
 * The preimage a context's digest is taken over. It covers every session, spec
 * and omission in order, and the knowledge pack's digest rather than its
 * contents, so two snapshots with the same digest saw the same situation.
 */
export function situationPreimage(
  context: Omit<ConductorContext, "digest">,
  sessions: readonly ConductorContextSession[],
  specs: readonly ConductorContextSpec[],
  omissions: readonly ConductorContextOmission[],
): string {
  return canonical([
    context.schemaVersion,
    context.projectId,
    context.at,
    context.knowledgePackDigest,
    context.knowledgeItemCount,
    context.knowledgeOmissionCount,
    sessions.map((session) => [
      session.ordinal,
      session.seshId,
      session.status,
      session.seshVersion,
      session.changedAt,
      session.goalCount,
      session.goalId,
      session.goalRevision,
    ]),
    specs.map((spec) => [spec.ordinal, spec.specId, spec.version, spec.digest]),
    omissions.map((omission) => [
      omission.ordinal,
      omission.source,
      omission.reason,
      omission.detail,
    ]),
  ]);
}

/**
 * Assembles knowledge for the Conductor. It is injected rather than imported so
 * the runtime holds no memory access of its own: the implementation is the
 * shared context surface, and a deployment that supplies none gets a snapshot
 * whose knowledge is recorded as omitted rather than silently absent.
 */
export type KnowledgeAssembler = (
  actor: string,
  projectId: string,
  contextId: string,
) => KnowledgeReference | null;

export function conductorSituation(
  store: SituationStore,
  createId: () => string,
  now: () => Date,
  assembleKnowledge: KnowledgeAssembler = () => null,
) {
  function project(projectId: unknown): string {
    if (
      typeof projectId !== "string" ||
      !projectId.trim() ||
      projectId.length > 200
    ) {
      throw new ConductorError("invalid_input", "Project ID must be text");
    }
    if (!store.hasProject(projectId)) {
      throw new ConductorError("not_found", "Project not found");
    }
    return projectId;
  }

  return {
    /**
     * Assemble and persist a snapshot. The returned view is read back from the
     * stored rows, so what a caller sees is what was recorded.
     */
    assemble(actor: string, projectId: string): ConductorContextView {
      if (typeof actor !== "string" || !actor.trim()) {
        throw new ConductorError("invalid_input", "Actor must be text");
      }
      return store.transaction(() => {
        const id = project(projectId);
        const contextId = createId();
        const at = now().toISOString();
        const omissions: ConductorContextOmission[] = [];
        const omit = (
          source: ConductorContextOmission["source"],
          reason: ConductorContextOmission["reason"],
          detail: string,
        ) => {
          omissions.push(
            Object.freeze({
              ordinal: omissions.length,
              source,
              reason,
              detail,
            }),
          );
        };

        const observed = store.situationSeshes(id, maxSituationSessions + 1);
        const sessions: ConductorContextSession[] = observed
          .slice(0, maxSituationSessions)
          .map((session, ordinal) => Object.freeze({ ...session, ordinal }));
        if (sessions.length === 0) {
          omit("sessions", "source_empty", "No draft Session in this project");
        } else if (observed.length > maxSituationSessions) {
          omit(
            "sessions",
            "limit_reached",
            `More than ${maxSituationSessions} draft Sessions; the rest are not in this snapshot`,
          );
        }

        const seenSpecs = store.specHeads(id, maxSituationSpecs + 1);
        const specs: ConductorContextSpec[] = seenSpecs
          .slice(0, maxSituationSpecs)
          .map((spec, ordinal) => Object.freeze({ ...spec, ordinal }));
        if (specs.length === 0) {
          omit("specs", "source_empty", "No specification defined yet");
        } else if (seenSpecs.length > maxSituationSpecs) {
          omit(
            "specs",
            "limit_reached",
            `More than ${maxSituationSpecs} specifications; the rest are not in this snapshot`,
          );
        }

        const knowledge = assembleKnowledge(actor, id, contextId);
        if (!knowledge) {
          omit(
            "knowledge",
            "source_unsupported",
            "No context surface is wired for this caller, so no approved knowledge is in this snapshot",
          );
        } else if (knowledge.itemCount === 0) {
          omit(
            "knowledge",
            "source_empty",
            `Context pack ${knowledge.packId} holds no in-effect knowledge for this project`,
          );
        }

        // Stated rather than implied: the Conductor cannot see these yet. A
        // reader must be able to tell "nothing is wrong" from "nothing is
        // known", which is why an unprojectable source is an omission and not
        // an absence.
        omit(
          "verification",
          "source_unsupported",
          "Verification outcomes are not projected into the Conductor's situation yet; B5-09 owns them",
        );
        omit(
          "blockers",
          "source_unsupported",
          "Open approvals and blocked runs are not projected yet; B2-07 owns them",
        );

        const header = {
          contextId,
          projectId: id,
          schemaVersion: 1,
          at,
          assembledBy: actor,
          knowledgePackId: knowledge?.packId ?? null,
          knowledgePackDigest: knowledge?.digest ?? null,
          knowledgeItemCount: knowledge?.itemCount ?? 0,
          knowledgeOmissionCount: knowledge?.omissionCount ?? 0,
          sessionCount: sessions.length,
          specCount: specs.length,
          omissionCount: omissions.length,
        } as const;
        const context: ConductorContext = Object.freeze({
          ...header,
          digest: createHash("sha256")
            .update(situationPreimage(header, sessions, specs, omissions))
            .digest("hex"),
        });
        store.insertContext(context, sessions, specs, omissions);
        const stored = store.getContext(id, contextId);
        if (!stored) {
          throw new ConductorError(
            "invalid_input",
            "Conductor context was not stored",
          );
        }
        return Object.freeze({
          context: stored,
          sessions: store.contextSessions(contextId),
          specs: store.contextSpecs(contextId),
          omissions: store.contextOmissions(contextId),
        });
      });
    },

    /** A stored snapshot, scoped to its project. */
    get(projectId: string, contextId: string): ConductorContextView {
      return store.transaction(() => {
        const id = project(projectId);
        if (typeof contextId !== "string" || !contextId.trim()) {
          throw new ConductorError("invalid_input", "Context ID must be text");
        }
        const context = store.getContext(id, contextId);
        // A snapshot of another project is reported absent, never forbidden,
        // so a scope a caller may read is not an existence oracle.
        if (!context) {
          throw new ConductorError(
            "not_found",
            "Conductor context not found in project",
          );
        }
        return Object.freeze({
          context,
          sessions: store.contextSessions(contextId),
          specs: store.contextSpecs(contextId),
          omissions: store.contextOmissions(contextId),
        });
      });
    },

    /** Recomputes a stored snapshot's digest over its own rows. */
    verify(
      projectId: string,
      contextId: string,
    ): Readonly<{ contextId: string; intact: boolean }> {
      const view = this.get(projectId, contextId);
      const { digest: _recorded, ...header } = view.context;
      const recomputed = createHash("sha256")
        .update(
          situationPreimage(header, view.sessions, view.specs, view.omissions),
        )
        .digest("hex");
      return Object.freeze({
        contextId,
        intact: recomputed === view.context.digest,
      });
    },
  };
}
