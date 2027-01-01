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
import { scopesConflict, type Scope } from "@flock/domain";
import { ConductorError } from "./contract.ts";
import type {
  ConductorContext,
  ConductorContextBlocker,
  ConductorContextCheck,
  ConductorContextOmission,
  ConductorContextSession,
  ConductorContextSpec,
  ConductorContextView,
  ConductorContextWork,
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
  "work",
] as const;

export const maxSituationSessions = 100;
export const maxSituationSpecs = 50;
export const maxSituationChecks = 50;
export const maxSituationWork = 50;
export const maxSituationBlockers = 50;

/**
 * Check outcomes that mean the work is not known to be good.
 *
 * Named rather than derived as "not PASS", because the distinction is the
 * whole point of projecting checks at all: SKIPPED and STALE are not failures
 * and must not be reported as any, while a reader who only learns "not
 * passing" cannot tell a broken candidate from an unrun one.
 */
export const failingCheckStatuses: readonly string[] = Object.freeze([
  "FAIL",
  "BASELINE_FAIL",
  "SETUP_ERROR",
  "TIMEOUT",
  "TAMPERED",
]);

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
  checks: readonly ConductorContextCheck[] = [],
  work: readonly ConductorContextWork[] = [],
  blockers: readonly ConductorContextBlocker[] = [],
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
    // CON-12 appends the three new sections rather than interleaving them,
    // and each defaults to empty. A snapshot stored before CON-12 therefore
    // hashes exactly the bytes it hashed then and still verifies, which is
    // what keeps `verify` honest across the migration instead of quietly
    // reporting every older snapshot as tampered with.
    ...(checks.length || work.length || blockers.length
      ? [
          checks.map((check) => [
            check.ordinal,
            check.eventKey,
            check.status,
            check.observedAt,
            check.digest,
          ]),
          work.map((item) => [
            item.ordinal,
            item.leaseId,
            item.seshId,
            item.taskId,
            item.owner,
            item.writePaths,
            item.readPaths,
            item.branch,
            item.expiresAt,
          ]),
          blockers.map((blocker) => [
            blocker.ordinal,
            blocker.kind,
            blocker.reference,
            blocker.seshId,
            blocker.taskId,
            blocker.summary,
            blocker.since,
          ]),
        ]
      : []),
  ]);
}

/** Work already in flight that a proposed scope cannot be held beside. */
export type Collision = Readonly<{
  leaseId: string;
  seshId: string;
  taskId: string;
  owner: string;
  /** The paths that overlap, as the held lease names them. */
  heldPaths: readonly string[];
  expiresAt: string;
}>;

/**
 * CON-12 — which work in flight a proposed scope would collide with.
 *
 * The lease layer already refuses two writers on one path, so nothing here
 * adds safety. What it adds is *foresight*: knowing before staffing lets the
 * Conductor order the work behind the lease or pick a different ticket, and
 * that is the whole difference between a conductor and a thing that discovers
 * a conflict by causing one.
 *
 * Judged by `scopesConflict`, the same rule the plan and worktree ownership
 * use, so a collision predicted here is exactly a collision refused there —
 * a second opinion written locally would eventually disagree with the first.
 *
 * Pure: it reads a snapshot's `work` and a proposed scope, and consults
 * nothing. A caller that wants current work assembles a current snapshot.
 */
export function collisionsWith(
  work: readonly ConductorContextWork[],
  proposed: readonly Scope[],
  excludeSeshId?: string,
): readonly Collision[] {
  return Object.freeze(
    work
      .filter((item) => item.seshId !== excludeSeshId)
      .map((item) => {
        const held: Scope[] = [
          ...item.writePaths.map((path) => ({
            path,
            access: "write" as const,
          })),
          ...item.readPaths.map((path) => ({ path, access: "read" as const })),
        ];
        if (!scopesConflict(held, proposed)) return null;
        // Only the paths actually in the way are reported, so a person
        // reading the reason is not left to find them in a lease's full scope.
        const heldPaths = held
          .filter((entry) => scopesConflict([entry], proposed))
          .map((entry) => entry.path);
        return Object.freeze({
          leaseId: item.leaseId,
          seshId: item.seshId,
          taskId: item.taskId,
          owner: item.owner,
          heldPaths: Object.freeze(heldPaths),
          expiresAt: item.expiresAt,
        });
      })
      .filter((entry): entry is Collision => entry !== null),
  );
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

        // CON-12: the three sources B5-13 could only record as unsupported.
        // A Conductor blind to a failed check cannot conduct, and one blind
        // to who holds a path can only discover a collision by causing it.
        const seenChecks = store.latestChecks(id, maxSituationChecks + 1);
        const checks: ConductorContextCheck[] = seenChecks
          .slice(0, maxSituationChecks)
          .map((check, ordinal) => Object.freeze({ ...check, ordinal }));
        if (checks.length === 0) {
          omit(
            "verification",
            "source_empty",
            "No check has recorded a receipt in this project",
          );
        } else if (seenChecks.length > maxSituationChecks) {
          omit(
            "verification",
            "limit_reached",
            `More than ${maxSituationChecks} checks have receipts; the rest are not in this snapshot`,
          );
        }

        const seenWork = store.heldLeases(id, maxSituationWork + 1, at);
        const work: ConductorContextWork[] = seenWork
          .slice(0, maxSituationWork)
          .map((item, ordinal) => Object.freeze({ ...item, ordinal }));
        if (work.length === 0) {
          omit(
            "work",
            "source_empty",
            "No workspace lease is held right now, so nothing is being written",
          );
        } else if (seenWork.length > maxSituationWork) {
          omit(
            "work",
            "limit_reached",
            `More than ${maxSituationWork} leases are held; the rest are not in this snapshot`,
          );
        }

        const seenBlockers = store.openBlockers(id, maxSituationBlockers + 1);
        const blockers: ConductorContextBlocker[] = seenBlockers
          .slice(0, maxSituationBlockers)
          .map((blocker, ordinal) => Object.freeze({ ...blocker, ordinal }));
        if (blockers.length === 0) {
          omit(
            "blockers",
            "source_empty",
            "Nothing is waiting on a decision and no run has stopped",
          );
        } else if (seenBlockers.length > maxSituationBlockers) {
          omit(
            "blockers",
            "limit_reached",
            `More than ${maxSituationBlockers} blockers are open; the rest are not in this snapshot`,
          );
        }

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
          checkCount: checks.length,
          workCount: work.length,
          blockerCount: blockers.length,
          omissionCount: omissions.length,
        } as const;
        const context: ConductorContext = Object.freeze({
          ...header,
          digest: createHash("sha256")
            .update(
              situationPreimage(
                header,
                sessions,
                specs,
                omissions,
                checks,
                work,
                blockers,
              ),
            )
            .digest("hex"),
        });
        store.insertContext(
          context,
          sessions,
          specs,
          checks,
          work,
          blockers,
          omissions,
        );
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
          checks: store.contextChecks(contextId),
          work: store.contextWork(contextId),
          blockers: store.contextBlockers(contextId),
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
          checks: store.contextChecks(contextId),
          work: store.contextWork(contextId),
          blockers: store.contextBlockers(contextId),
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
          situationPreimage(
            header,
            view.sessions,
            view.specs,
            view.omissions,
            view.checks,
            view.work,
            view.blockers,
          ),
        )
        .digest("hex");
      return Object.freeze({
        contextId,
        intact: recomputed === view.context.digest,
      });
    },
  };
}
