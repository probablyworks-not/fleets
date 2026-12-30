/**
 * Memory V2 commands. The code index is derived and rebuildable; reviewed
 * knowledge about it lives in the memory records. Every result says how old
 * the index is and whether each place still reads as it did.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  atlasAnchors,
  atlasEntryOf,
  atlasEntryTypes,
  atlasPlace,
  projectService,
  renderAtlasEntry,
} from "@flock/domain";
import type {
  AtlasAnchor,
  AtlasEntry,
  AtlasEntryType,
  MemoryProposal,
  MemoryRecord,
} from "@flock/domain";
import {
  anchorAt,
  assessEntry,
  currentCommit,
  inspectRepository,
  scanRepository,
  successors,
} from "@flock/integrations";
import type { AtlasIndex } from "@flock/integrations";
import { sqliteAtlas, sqliteProjects } from "@flock/store";
import { array, choice, CliError, integer, object, string } from "./inputs.ts";
import { projectMemory } from "./memory.ts";

export const atlasCommands = [
  "atlas.build",
  "atlas.snapshot",
  "atlas.neighbourhood",
  "atlas.search",
  "atlas.entry",
  "atlas.freshness",
  "atlas.propose",
  "atlas.revise",
] as const;

const coverage = {
  method: "static_scan",
  observed: ["files", "top-level declarations", "static imports"],
  unsupported: [
    "calls",
    "reads and writes of data",
    "runtime reachability",
    "what an agent read",
    "languages other than TypeScript",
  ],
} as const;
const lenses = [
  "places",
  "routes",
  "journeys",
  "traps",
  "findings",
  "decisions",
  "history",
] as const;

const invalid = (message: string) => new CliError("invalid_input", message);

function texts(value: unknown, what: string): string[] {
  if (value === undefined) return [];
  const list = array(value, string);
  if (list.length > 20 || list.some((t) => !t.trim() || t.length > 500))
    throw invalid(`${what}: at most 20 entries of 500 characters`);
  return list;
}

/** Pin a named place to what it says now; a missing one is refused. */
export function pin(root: string, value: unknown): AtlasAnchor {
  const wanted = object(value);
  const path = string(wanted.path);
  const symbol =
    wanted.symbol === undefined || wanted.symbol === null
      ? null
      : string(wanted.symbol);
  if (path.startsWith("/") || path.split("/").includes(".."))
    throw invalid("Use a path relative to the project root");
  const anchor = anchorAt(root, path, symbol);
  if (!anchor)
    throw new CliError(
      "not_found",
      `No such place in the project: ${atlasPlace({ path, symbol })}`,
    );
  return anchor;
}

function entryOf(root: string, value: Record<string, unknown>): AtlasEntry {
  const type = choice(value.type, atlasEntryTypes);
  const anchors = array(value.anchors ?? [], (item) => pin(root, item));
  const steps = array(value.steps ?? [], (item) => {
    const step = object(item);
    const id = string(step.id);
    if (!/^[\w.-]{1,32}$/.test(id)) throw invalid("Invalid step id");
    const text = string(step.text);
    if (!text.trim() || text.length > 500) throw invalid("Invalid step text");
    return {
      id,
      text,
      anchor:
        step.anchor === undefined || step.anchor === null
          ? null
          : pin(root, step.anchor),
      next: texts(step.next, "next"),
      terminal: step.terminal === true,
    };
  });
  const ids = new Set(steps.map((step) => step.id));
  if (ids.size !== steps.length) throw invalid("Step ids must be unique");
  if (steps.some((step) => step.next.some((next) => !ids.has(next))))
    throw invalid("A step leads to a step that is not listed");
  if (anchors.length > 12 || steps.length > 20)
    throw invalid("At most 12 places and 20 steps");
  if (type === "journey" && !steps.length)
    throw invalid("A journey needs steps");
  const trigger =
    value.trigger === undefined || value.trigger === null
      ? null
      : string(value.trigger);
  const entry: AtlasEntry = {
    version: 1,
    type,
    trigger,
    anchors,
    steps,
    invariants: texts(value.invariants, "invariants"),
    checks: texts(value.checks, "checks"),
    failedLeads: texts(value.failedLeads, "failedLeads"),
    openQuestions: texts(value.openQuestions, "openQuestions"),
  };
  if (!atlasAnchors(entry).length)
    throw invalid("Name at least one place in the source");
  return entry;
}

function proposalFor(
  entry: AtlasEntry,
  value: Record<string, unknown>,
  author: string,
  actor: string,
): MemoryProposal {
  const title = string(value.title);
  const summary = string(value.summary);
  return {
    content: {
      title,
      summary,
      body: renderAtlasEntry(entry, title, summary),
      details: { atlas: entry },
    },
    subject:
      value.subject === undefined
        ? `atlas:${entry.type}:${atlasPlace(atlasAnchors(entry)[0]!)}`
        : string(value.subject),
    author,
    proposedBy: actor,
    effectiveFrom: null,
    expiresAt: null,
    applicability: [],
    tags: value.tags === undefined ? [] : array(value.tags, string),
    confidence: "unverified",
    sources:
      value.sources === undefined
        ? []
        : array(value.sources, (item) => {
            const source = object(item);
            return {
              kind: choice(source.kind, [
                "task",
                "bug",
                "check_receipt",
                "approval",
                "event",
                "artifact",
                "document",
                "user_statement",
              ] as const),
              reference: string(source.reference),
              revision:
                source.revision === undefined || source.revision === null
                  ? null
                  : integer(source.revision),
              digest:
                source.digest === undefined || source.digest === null
                  ? null
                  : string(source.digest),
            };
          }),
  };
}

const inEffect = (record: MemoryRecord, at: number) =>
  record.state.status === "approved" &&
  Date.parse(record.revision.effectiveFrom) <= at &&
  (record.revision.expiresAt === null ||
    Date.parse(record.revision.expiresAt) > at);

export function atlasDispatch(
  db: DatabaseSync,
  memoryObjects: string,
  actor: string,
  command: (typeof atlasCommands)[number],
  input: Record<string, unknown>,
  clock: () => Date = () => new Date(),
): unknown {
  const projectId = string(input.projectId);
  const projects = projectService(
    sqliteProjects(db),
    inspectRepository,
    randomUUID,
  );
  const registered = projects.get(projectId);
  if (!registered) throw new CliError("not_found", "Project not registered");
  // The same checkout that was registered, or nothing: a different one would
  // make every place and freshness claim about the wrong code.
  const root = registered.canonicalRoot;
  projects.inspect(projectId, root);
  const seshId =
    input.seshId === undefined || input.seshId === null
      ? null
      : string(input.seshId);
  const store = sqliteAtlas<AtlasIndex>(db);
  const memory = () =>
    projectMemory(db, memoryObjects, actor, projectId, seshId);
  const scans = new Map<string, AtlasIndex>();
  const scan = (roots: readonly string[]) => {
    const key = JSON.stringify(roots);
    const found = scans.get(key) ?? scanRepository(root, roots);
    scans.set(key, found);
    return found;
  };

  const snapshotView = () => {
    const snapshot = store.latest(projectId);
    if (!snapshot) return null;
    const { body, ...rest } = snapshot;
    return {
      ...rest,
      root,
      moduleCount: body.modules.length,
      edgeCount: body.edges.length,
      skipped: body.skipped,
      unresolved: body.unresolved,
      current: scan(snapshot.roots).manifestDigest === snapshot.manifestDigest,
      ageSeconds: Math.max(
        0,
        Math.round((clock().getTime() - Date.parse(snapshot.createdAt)) / 1000),
      ),
    };
  };

  /** An entry as a view: freshness is worked out now, never stored. */
  const viewOf = (record: MemoryRecord) => {
    const entry = atlasEntryOf(record.revision.details)!;
    const freshness = assessEntry(root, record.revision.details)!;
    return {
      memoryId: record.entry.memoryId,
      scope: record.entry.scope,
      kind: record.entry.kind,
      type: entry.type,
      revision: record.revision.revision,
      digest: record.revision.digest,
      status: record.state.status,
      title: record.revision.title,
      summary: record.revision.summary,
      author: record.revision.author,
      createdAt: record.revision.createdAt,
      freshness: {
        ...freshness,
        anchors: freshness.anchors.map((anchor) =>
          anchor.status === "current"
            ? anchor
            : {
                ...anchor,
                possibleSuccessors: successors(scan(["."]), anchor),
              },
        ),
      },
    };
  };
  const entries = (status: "approved" | "candidate") =>
    memory()
      .records()
      .filter(
        (record) =>
          (status === "approved"
            ? inEffect(record, clock().getTime())
            : record.state.status === "candidate") &&
          atlasEntryOf(record.revision.details),
      );

  switch (command) {
    case "atlas.build": {
      const roots =
        input.roots === undefined ? ["."] : texts(input.roots, "roots");
      if (
        !roots.length ||
        roots.some((r) => r.startsWith("/") || r.split("/").includes(".."))
      )
        throw invalid("Roots are directories relative to the project root");
      const head = currentCommit(root);
      const index = scan(roots);
      const previous = store.latest(projectId);
      const unchanged =
        previous?.manifestDigest === index.manifestDigest &&
        previous.head === head;
      // One insert: an interrupted build leaves the last complete snapshot.
      if (!unchanged)
        store.insert({
          projectId,
          snapshotId: randomUUID(),
          head,
          manifestDigest: index.manifestDigest,
          roots,
          body: index,
          createdAt: clock().toISOString(),
        });
      return { snapshot: snapshotView(), unchanged, coverage };
    }
    case "atlas.snapshot":
      return { snapshot: snapshotView(), coverage };
    case "atlas.neighbourhood": {
      const snapshot = store.latest(projectId);
      if (!snapshot)
        throw new CliError("invalid_state", "Build the index first");
      const path = string(input.path);
      const depth = input.depth === undefined ? 1 : integer(input.depth);
      const limit = input.limit === undefined ? 20 : integer(input.limit);
      if (depth < 1 || depth > 3 || limit < 1 || limit > 40)
        throw invalid("Depth is 1 to 3 and limit 1 to 40");
      const modules = new Map(snapshot.body.modules.map((m) => [m.path, m]));
      if (!modules.has(path))
        throw new CliError("not_found", "Not a file in the index");
      const distance = new Map([[path, 0]]);
      let truncated = false;
      let frontier = [path];
      for (let step = 1; step <= depth; step += 1) {
        const next: string[] = [];
        for (const edge of snapshot.body.edges) {
          const other = frontier.includes(edge.from)
            ? edge.to
            : frontier.includes(edge.to)
              ? edge.from
              : null;
          if (other === null || distance.has(other)) continue;
          if (distance.size >= limit) truncated = true;
          else {
            distance.set(other, step);
            next.push(other);
          }
        }
        frontier = next;
      }
      const edges = snapshot.body.edges.filter(
        (e) => distance.has(e.from) && distance.has(e.to),
      );
      const landmarks = entries("approved").flatMap((record) => {
        const places = atlasAnchors(
          atlasEntryOf(record.revision.details)!,
        ).filter((a) => distance.has(a.path));
        return places.length
          ? [{ ...viewOf(record), places: places.map(atlasPlace) }]
          : [];
      });
      return {
        center: path,
        nodes: [...distance].map(([at, hops]) => ({
          path: at,
          distance: hops,
          symbols: modules
            .get(at)!
            .symbols.slice(0, 20)
            .map(({ name, exported, line }) => ({ name, exported, line })),
          symbolCount: modules.get(at)!.symbols.length,
        })),
        edges: edges.slice(0, 80),
        truncated: truncated || edges.length > 80,
        landmarks: landmarks.slice(0, 20),
        snapshot: snapshotView(),
        coverage,
      };
    }
    case "atlas.search": {
      const lens = choice(input.lens, lenses);
      const words = (input.query === undefined ? "" : string(input.query))
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const limit = input.limit === undefined ? 20 : integer(input.limit);
      if (limit < 1 || limit > 50) throw invalid("Limit is 1 to 50");
      const matches = (text: string) =>
        words.every((word) => text.toLowerCase().includes(word));
      const bounded = <T>(results: T[]) => ({
        lens,
        results: results.slice(0, limit),
        truncated: results.length > limit,
      });
      if (lens === "places") {
        const snapshot = store.latest(projectId);
        const results = (snapshot?.body.modules ?? []).flatMap((module) => [
          ...(matches(module.path)
            ? [{ path: module.path, symbol: null, line: null }]
            : []),
          ...module.symbols
            .filter((s) => matches(`${module.path}#${s.name}`))
            .map((s) => ({ path: module.path, symbol: s.name, line: s.line })),
        ]);
        return { ...bounded(results), snapshot: snapshotView() };
      }
      if (lens === "decisions" || lens === "history") {
        const results = memory()
          .records()
          .filter((record) =>
            lens === "decisions"
              ? inEffect(record, clock().getTime()) &&
                ["user_decision", "rule"].includes(record.entry.kind)
              : ["superseded", "revoked", "expired", "rejected"].includes(
                  record.state.status,
                ),
          )
          .filter((record) =>
            matches(`${record.revision.title} ${record.revision.summary}`),
          )
          .map((record) => ({
            memoryId: record.entry.memoryId,
            kind: record.entry.kind,
            status: record.state.status,
            title: record.revision.title,
            // A withdrawn record is listed, not quoted.
            summary: lens === "decisions" ? record.revision.summary : null,
            changedAt: record.state.changedAt,
          }));
        return bounded(results);
      }
      const type = lens.slice(0, -1) as AtlasEntryType;
      const status =
        input.status === undefined
          ? "approved"
          : choice(input.status, ["approved", "candidate"] as const);
      return bounded(
        entries(status)
          .filter(
            (record) =>
              atlasEntryOf(record.revision.details)!.type === type &&
              matches(memory().body(record.revision.bodyDigest)),
          )
          .map(viewOf),
      );
    }
    case "atlas.entry": {
      const record = memory().get(string(input.memoryId));
      const entry = atlasEntryOf(record.revision.details);
      if (!entry) throw new CliError("not_found", "Not an atlas entry");
      return {
        ...viewOf(record),
        entry,
        body: memory().body(record.revision.bodyDigest),
        sources: record.sources,
        decision: record.decision,
      };
    }
    case "atlas.freshness": {
      const assessed = entries("approved").map(viewOf);
      return {
        checked: assessed.length,
        stale: assessed.filter((view) => view.freshness.status !== "current"),
      };
    }
    case "atlas.propose": {
      const wanted = object(input.entry);
      const entry = entryOf(root, wanted);
      // A retried proposal returns the first one rather than adding another.
      const reference = `atlas.propose:${string(input.idempotencyKey)}`;
      const proposal = proposalFor(entry, wanted, actor, actor);
      const earlier = memory()
        .records()
        .find((record) =>
          record.sources.some((source) => source.reference === reference),
        );
      if (earlier) {
        if (
          memory().body(earlier.revision.bodyDigest) !== proposal.content.body
        )
          throw new CliError(
            "idempotency_conflict",
            "This key already proposed something else",
          );
        return viewOf(earlier);
      }
      const record = memory().propose(
        entry.type === "finding" ? "agent_observation" : "learning",
        {
          ...proposal,
          sources: [
            ...proposal.sources,
            { kind: "event", reference, revision: null, digest: null },
          ],
        },
      );
      return viewOf(record);
    }
    case "atlas.revise": {
      const wanted = object(input.entry);
      const record = memory().revise(
        string(input.memoryId),
        integer(input.expectedRevision),
        proposalFor(entryOf(root, wanted), wanted, actor, actor),
      );
      return viewOf(record);
    }
  }
}

/**
 * The places an agent said were worth remembering, as candidates a person
 * reviews. Each is pinned to the worktree the agent worked in. Its claim only:
 * two files named together create no link between them in the index.
 */
export function captureFindings(
  db: DatabaseSync,
  memoryObjects: string,
  actor: string,
  run: {
    projectId: string;
    runKey: string;
    agentId: string;
    worktree: string;
  },
  reply: string,
): { recorded: string[]; refused: string[] } {
  const lines = [
    ...reply.matchAll(
      /^FINDING ([^\s#:]{1,512})(?:#([A-Za-z_$][\w$]*))?:[ \t]*(.{1,500})$/gm,
    ),
  ].slice(0, 5);
  const recorded: string[] = [];
  const refused: string[] = [];
  if (!lines.length) return { recorded, refused };
  const memory = projectMemory(db, memoryObjects, actor, run.projectId, null);
  const known = new Set(
    memory
      .records()
      .flatMap((record) => record.sources.map((source) => source.reference)),
  );
  for (const [index, match] of lines.entries()) {
    const [, path, symbol = null, text] = match;
    const reference = `${run.runKey}:finding:${index}`;
    if (known.has(reference)) continue;
    try {
      const anchor = pin(run.worktree, { path, symbol });
      const value = {
        title: `Finding in ${atlasPlace(anchor)}`,
        summary: text!,
        sources: [{ kind: "event", reference }],
      };
      const entry: AtlasEntry = {
        version: 1,
        type: "finding",
        trigger: null,
        anchors: [anchor],
        steps: [],
        invariants: [],
        checks: [],
        failedLeads: [],
        openQuestions: [],
      };
      recorded.push(
        memory.propose(
          "agent_observation",
          proposalFor(entry, value, run.agentId, actor),
        ).entry.memoryId,
      );
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      refused.push(error.message);
    }
  }
  return { recorded, refused };
}
