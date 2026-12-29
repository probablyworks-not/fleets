/**
 * B5-06/B5-07 — a real Funes adapter behind the `MemoryEvidenceSource` seam.
 *
 * Funes is an external index of past agent sessions. What it returns is
 * **historical evidence, never approved knowledge**: `MemoryEvidence` carries no
 * authority, no lifecycle and no approval, and nothing promotes it into memory
 * except an explicit proposal a human decides on. Retrieved text does not become
 * an instruction by having been retrieved.
 *
 * The adapter is read-only by construction. It invokes exactly one subcommand,
 * `recall`, with `shell: false` and argument vectors only. It can never reach
 * `push` (publishing), `add`/`remove` (agent integration and session hooks),
 * `bind`, `update`, `scrub` or `index`, because those words never appear in the
 * argv it builds.
 *
 * Measured constraints at funes 1.15.0, recorded in `imports/OSS-08/RECORD.md`:
 *
 *  - `recall` has **no JSON output**, so this parses the stable `--oneline`
 *    format. That is a text contract and a real upgrade risk: a format change
 *    is a silent parse failure, so an unparsable line is skipped rather than
 *    guessed at, and a run that parses nothing returns no evidence.
 *  - Recall is local, but first use downloads embedding and reranker models.
 *    A caller that must not touch the network should warm the cache beforehand.
 *  - `FUNES_HOME` relocates the index. The adapter always sets it, so a Flock
 *    deployment never reads or writes the ambient `~/.funes` memory.
 */

import { execFileSync } from "node:child_process";
import type {
  MemoryEvidence,
  MemoryEvidenceSource,
  MemoryScope,
} from "@flock/domain";

export type FunesAdapterOptions = Readonly<{
  /** Absolute path to the funes binary. */
  binary: string;
  /** The directory Funes keeps its memory in; exported as FUNES_HOME. */
  home: string;
  /**
   * The memory to read: a local path or `local`. A remote `hf://` memory is
   * deliberately **not** accepted — Flock does not read published memories.
   */
  memory?: string;
  /** Hard timeout for one recall, in milliseconds. */
  timeoutMs?: number;
  /** Maximum bytes of output accepted from one recall. */
  maxBuffer?: number;
  /**
   * Where the embedding and reranker models are cached (HF_HOME). Funes
   * downloads ~700 MB on first use; sharing one cache across adapters avoids
   * paying that per deployment. Omitted, the ambient cache is used.
   */
  modelCache?: string;
  /**
   * Run with HOME pointed at `home`. Off by default and rarely wanted:
   * `FUNES_HOME` already relocates the memory, so overriding HOME isolates
   * nothing further and forces a fresh ~700 MB model download. Measured, not
   * assumed — see imports/OSS-08/RECORD.md.
   */
  isolateHome?: boolean;
}>;

/** One parsed `--oneline` hit. Exported for the adapter's own tests. */
export type FunesHit = Readonly<{
  observedAt: string | null;
  harness: string;
  blockType: string;
  score: number;
  reference: string;
  excerpt: string;
}>;

/**
 * `[<ts>] <harness> <workdir/session> <type>  score=<n>  → get <session> --from <a> --to <b> · <text>`
 *
 * Anchored on the two parts that carry meaning and are least likely to drift:
 * the leading bracketed timestamp and the `→ get … · ` drill-down separator.
 */
const onelinePattern =
  /^\[(?<ts>[^\]]*)\]\s+(?<harness>\S+)\s+\S+\s+(?<type>\S+)\s+score=(?<score>[0-9.]+)\s+→\s+get\s+(?<ref>.+?)\s+·\s+(?<text>.*)$/u;

export function parseFunesOneline(output: string): readonly FunesHit[] {
  const hits: FunesHit[] = [];
  for (const line of output.split("\n")) {
    const trimmed = line.trimEnd();
    if (!trimmed) continue;
    const match = onelinePattern.exec(trimmed);
    // Funes prints a trailing advice line and may print notices. Anything that
    // is not a hit is skipped rather than guessed at.
    if (!match?.groups) continue;
    const score = Number(match.groups.score);
    if (!Number.isFinite(score)) continue;
    const observedAt = match.groups.ts ?? "";
    hits.push(
      Object.freeze({
        observedAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(observedAt)
          ? observedAt
          : null,
        harness: match.groups.harness ?? "unknown",
        blockType: match.groups.type ?? "unknown",
        score,
        reference: (match.groups.ref ?? "").trim(),
        excerpt: (match.groups.text ?? "").trim(),
      }),
    );
  }
  return Object.freeze(hits);
}

/**
 * A read-only Funes evidence source.
 *
 * The scope is accepted and deliberately **not** forwarded as a filter: Funes'
 * own `--repo` is documented upstream as filtering within one memory, not as an
 * isolation boundary, so relying on it would be relying on the wrong guarantee.
 * Scope isolation stays with Flock — bind one memory per authorized project and
 * give the adapter that path.
 */
export function funesEvidence(
  options: FunesAdapterOptions,
): MemoryEvidenceSource {
  const timeout = options.timeoutMs ?? 15_000;
  const maxBuffer = options.maxBuffer ?? 1024 * 1024;
  const memory = options.memory ?? "local";
  if (memory.startsWith("hf://")) {
    throw new Error("Flock does not read a published Funes memory");
  }
  return {
    name: "funes",
    search(scope: MemoryScope, query: string, limit: number) {
      void scope;
      if (typeof query !== "string" || query.trim() === "") return [];
      const size = Math.max(1, Math.min(limit, 50));
      let output: string;
      try {
        output = execFileSync(
          options.binary,
          [
            "recall",
            query,
            "-k",
            String(size),
            "--oneline",
            "--memory",
            memory,
          ],
          {
            encoding: "utf8",
            timeout,
            maxBuffer,
            shell: false,
            // Only what recall needs. Notably no HF_TOKEN, so the adapter
            // cannot authenticate to the Hub even if the ambient shell could.
            env: {
              PATH: "/usr/bin:/bin",
              HOME: options.isolateHome
                ? options.home
                : (process.env.HOME ?? options.home),
              FUNES_HOME: options.home,
              FUNES_NO_TELEMETRY: "1",
              DO_NOT_TRACK: "1",
              ...(options.modelCache ? { HF_HOME: options.modelCache } : {}),
            },
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
      } catch {
        // An unavailable or failing index yields no evidence. The caller's
        // approved knowledge must not depend on this process succeeding.
        return [];
      }
      const evidence: MemoryEvidence[] = parseFunesOneline(output).map((hit) =>
        Object.freeze({
          source: "funes",
          reference: hit.reference,
          excerpt: hit.excerpt,
          observedAt: hit.observedAt,
        }),
      );
      return Object.freeze(evidence);
    },
  };
}
