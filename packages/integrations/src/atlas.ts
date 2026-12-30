/**
 * A derived index of a TypeScript checkout: files, their top-level
 * declarations and the static imports between them. It claims nothing about
 * calls, data flow or runtime reachability; what it cannot see stays unknown.
 * Everything here can be thrown away and rebuilt.
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { atlasAnchors, atlasEntryOf, atlasPlace } from "@flock/domain";
import type { AtlasAnchor } from "@flock/domain";
import { listFiles } from "./worktree.ts";

export const atlasExtractor = "static-scan/2";
const sourcePattern = /\.(?:ts|tsx|mts|cts)$/;
const excluded = /(^|\/)(node_modules|dist|build|coverage|\.[^/]+)(\/|$)/;
const maxFiles = 3000;
const maxFileBytes = 512 * 1024;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export type AtlasSymbol = Readonly<{
  name: string;
  exported: boolean;
  line: number;
  endLine: number;
  digest: string;
}>;
export type AtlasModule = Readonly<{
  path: string;
  digest: string;
  symbols: readonly AtlasSymbol[];
}>;
export type AtlasEdge = Readonly<{
  from: string;
  to: string;
  predicate: "imports" | "re_exports";
  method: "static_specifier";
}>;
export type AtlasIndex = Readonly<{
  extractor: string;
  manifestDigest: string;
  modules: readonly AtlasModule[];
  edges: readonly AtlasEdge[];
  skipped: Readonly<{
    tooLarge: number;
    notRegular: number;
    overLimit: number;
  }>;
  /** Relative or workspace specifiers that matched no indexed file. */
  unresolved: number;
}>;

/**
 * Blanks comments and the insides of strings, keeping every offset, so brace
 * matching and declaration search cannot be fooled by text.
 */
function mask(source: string) {
  const out = source.split("");
  const literals = new Map<number, string>();
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i += 1)
      if (out[i] !== "\n") out[i] = " ";
  };
  let previous = "";
  for (let i = 0; i < source.length; i += 1) {
    const two = source.slice(i, i + 2);
    const char = source[i]!;
    if (two === "//") {
      const end = source.indexOf("\n", i);
      blank(i, end < 0 ? source.length : end);
      i = end < 0 ? source.length : end;
      continue;
    }
    if (two === "/*") {
      const end = source.indexOf("*/", i + 2);
      blank(i, end < 0 ? source.length : end + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    const regex = char === "/" && /^$|[(,=:[!&|?{};+*<>~^-]/.test(previous);
    if (char === '"' || char === "'" || char === "`" || regex) {
      let end = i + 1;
      let inClass = false;
      for (; end < source.length; end += 1) {
        const next = source[end]!;
        if (next === "\\") end += 1;
        else if (regex && next === "[") inClass = true;
        else if (regex && next === "]") inClass = false;
        else if (next === (regex ? "/" : char) && !inClass) break;
        else if (next === "\n" && char !== "`") break;
      }
      if (!regex) literals.set(i, source.slice(i + 1, end));
      blank(i + 1, end);
      i = end;
      previous = char === "/" ? ")" : char;
      continue;
    }
    if (!/\s/.test(char)) previous = char;
  }
  return { code: out.join(""), literals };
}

/** Where the declaration that starts at `from` ends. */
function blockEnd(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i += 1) {
    const char = code[i]!;
    if (char === "{" || char === "(" || char === "[") depth += 1;
    else if (char === "}" || char === ")" || char === "]") {
      depth -= 1;
      if (depth === 0 && char === "}") {
        const next = /\S/.exec(code.slice(i + 1))?.[0];
        // A return type or union written as an object is not the body.
        if (next === "{" || next === "=" || next === "|" || next === "&")
          continue;
        return next === ";" ? code.indexOf(";", i) : i;
      }
    } else if (char === ";" && depth === 0) return i;
  }
  return code.length - 1;
}

export function scanModule(path: string, source: string) {
  const { code, literals } = mask(source);
  const lineAt = (index: number) => code.slice(0, index).split("\n").length;
  const symbols: AtlasSymbol[] = [];
  const declaration =
    /^(export[ \t]+)?(?:default[ \t]+)?(?:declare[ \t]+)?(?:async[ \t]+)?(?:abstract[ \t]+)?(?:function\*?|class|interface|type|enum|namespace|const|let|var)[ \t]+([A-Za-z_$][\w$]*)/gm;
  for (const match of code.matchAll(declaration)) {
    const end = blockEnd(code, match.index);
    symbols.push({
      name: match[2]!,
      exported: match[1] !== undefined,
      line: lineAt(match.index),
      endLine: lineAt(end),
      digest: sha(source.slice(match.index, end + 1)),
    });
  }
  const specifiers: { value: string; reExport: boolean }[] = [];
  const found = (pattern: RegExp) => {
    for (const match of code.matchAll(pattern)) {
      const value = literals.get(match.index + match[0].length - 1);
      if (value !== undefined)
        specifiers.push({ value, reExport: match[0].startsWith("export") });
    }
  };
  found(/\b(?:import|export)\b[^;'"`]*?\bfrom[ \t\n]*["']/g);
  found(/^[ \t]*import[ \t]*["']/gm);
  found(/\b(?:import|require)[ \t]*\([ \t\n]*["']/g);
  return { path, digest: sha(source), symbols, specifiers };
}

/** A tracked or unignored regular file inside the root, else null. */
export function readSource(root: string, path: string): string | null {
  const full = join(root, path);
  if (posix.normalize(path) !== path || path.startsWith("..")) return null;
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > maxFileBytes) return null;
  // A symlinked parent directory could lead outside the root.
  if (realpathSync(dirname(full)) !== join(root, posix.dirname(path)))
    return null;
  return readFileSync(full, "utf8");
}

export function scanRepository(
  root: string,
  roots: readonly string[],
): AtlasIndex {
  const inRoots = (path: string) =>
    roots.some((r) => r === "." || path === r || path.startsWith(`${r}/`));
  const all = listFiles(root).filter(
    (path) => !excluded.test(path) && inRoots(path),
  );
  const skipped = { tooLarge: 0, notRegular: 0, overLimit: 0 };
  const scanned: ReturnType<typeof scanModule>[] = [];
  const packages = new Map<string, string>();
  for (const path of all) {
    if (posix.basename(path) === "package.json") {
      try {
        const manifest = JSON.parse(readSource(root, path) ?? "{}") as {
          name?: string;
          exports?: unknown;
          main?: string;
        };
        const entry =
          typeof manifest.exports === "string"
            ? manifest.exports
            : ((manifest.exports as { "."?: string })?.["."] ??
              manifest.main ??
              "src/index.ts");
        if (manifest.name && typeof entry === "string")
          packages.set(manifest.name, posix.join(posix.dirname(path), entry));
      } catch {
        // An unreadable manifest only leaves its imports unresolved.
      }
    }
    if (!sourcePattern.test(path)) continue;
    if (scanned.length >= maxFiles) {
      skipped.overLimit += 1;
      continue;
    }
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (stat?.isFile() && stat.size > maxFileBytes) {
      skipped.tooLarge += 1;
      continue;
    }
    const source = readSource(root, path);
    if (source === null) skipped.notRegular += 1;
    else scanned.push(scanModule(path, source));
  }

  const known = new Set(scanned.map((module) => module.path));
  const edges = new Map<string, AtlasEdge>();
  let unresolved = 0;
  for (const module of scanned) {
    for (const { value, reExport } of module.specifiers) {
      let target = packages.get(value);
      if (value.startsWith(".")) {
        const base = posix.join(posix.dirname(module.path), value);
        target = [
          base,
          `${base}.ts`,
          `${base}.tsx`,
          // TypeScript sources are imported by the name they are built to.
          base.replace(/\.js$/, ".ts"),
          base.replace(/\.jsx?$/, ".tsx"),
          base.replace(/\.mjs$/, ".mts"),
          base.replace(/\.cjs$/, ".cts"),
          `${base}/index.ts`,
        ].find((candidate) => known.has(candidate));
        if (!target) unresolved += 1;
      }
      // A bare specifier that is not a workspace package is external.
      if (!target || !known.has(target) || target === module.path) continue;
      const predicate = reExport ? "re_exports" : "imports";
      edges.set(`${module.path}\0${target}\0${predicate}`, {
        from: module.path,
        to: target,
        predicate,
        method: "static_specifier",
      });
    }
  }
  const modules = scanned
    .map(({ path, digest, symbols }) => ({ path, digest, symbols }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  return {
    extractor: atlasExtractor,
    manifestDigest: sha(
      JSON.stringify([roots, modules.map((m) => [m.path, m.digest])]),
    ),
    modules,
    edges: [...edges.values()],
    skipped,
    unresolved,
  };
}

export type Freshness = Readonly<{
  status: "current" | "needs_rechecking" | "unavailable";
  reason: string | null;
}>;

/** Null when the file or the named declaration is not there. */
export function anchorAt(
  root: string,
  path: string,
  symbol: string | null,
): AtlasAnchor | null {
  const source = readSource(root, path);
  if (source === null) return null;
  if (symbol === null) return { path, symbol, line: null, digest: sha(source) };
  const found = scanModule(path, source).symbols.find((s) => s.name === symbol);
  return found
    ? { path, symbol, line: found.line, digest: found.digest }
    : null;
}

/** A symbol anchor ignores edits elsewhere in its file. */
export function assessAnchor(root: string, anchor: AtlasAnchor): Freshness {
  const now = anchorAt(root, anchor.path, anchor.symbol);
  const name = atlasPlace(anchor);
  if (now)
    return now.digest === anchor.digest
      ? { status: "current", reason: null }
      : { status: "needs_rechecking", reason: `${name} changed` };
  return readSource(root, anchor.path) === null
    ? { status: "unavailable", reason: `${anchor.path} is not readable` }
    : {
        status: "needs_rechecking",
        reason: `${name} was not found; it may have been renamed or moved`,
      };
}

/** The worst of an entry's places. Null for a record that is not an entry. */
export function assessEntry(
  root: string,
  details: Readonly<Record<string, unknown>>,
) {
  const entry = atlasEntryOf(details);
  if (!entry) return null;
  const anchors = atlasAnchors(entry).map((anchor) => ({
    ...anchor,
    ...assessAnchor(root, anchor),
  }));
  const order = ["current", "needs_rechecking", "unavailable"] as const;
  const status =
    order[Math.max(0, ...anchors.map((a) => order.indexOf(a.status)))]!;
  return {
    status,
    reasons: anchors.flatMap((a) => (a.reason ? [a.reason] : [])),
    anchors,
  };
}

/**
 * Places that might be where a missing anchor went. Identical content is
 * stronger than a shared name; neither is proof, and nothing is re-pinned.
 */
export function successors(index: AtlasIndex, anchor: AtlasAnchor) {
  const found: {
    path: string;
    symbol: string | null;
    basis: "identical_content" | "same_name";
  }[] = [];
  for (const module of index.modules) {
    if (anchor.symbol === null) {
      if (module.path !== anchor.path && module.digest === anchor.digest)
        found.push({
          path: module.path,
          symbol: null,
          basis: "identical_content",
        });
      continue;
    }
    for (const symbol of module.symbols) {
      if (module.path === anchor.path && symbol.name === anchor.symbol)
        continue;
      const same = symbol.digest === anchor.digest;
      if (same || symbol.name === anchor.symbol)
        found.push({
          path: module.path,
          symbol: symbol.name,
          basis: same ? "identical_content" : "same_name",
        });
    }
  }
  return found.slice(0, 5);
}
