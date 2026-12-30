// B5-12 (ADR-017) — context is the one door onto memory, enforced.
//
// ADR-017 decided that memory stays the sole authority on what is known and
// that `context.assemble` is the single surface every Flock component reads
// knowledge through. A shared context service is only safe because it is the
// *only* door: one audited path, one omission record, one authority ladder. If
// any component could also read memory directly, the guarantees a pack makes
// about what an agent saw would be unfalsifiable.
//
// This test reads Flock's own source and fails if a component opens a second
// door. It is deliberately an architectural test rather than a convention: the
// rule has to bite on code that does not exist yet, which is the whole point of
// landing it before B5-13 through B5-18 add consumers.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * Symbols that *grant access* to memory. Types that merely describe memory —
 * `MemoryError`, `MemoryScope`, `MemoryKind`, `MemoryEvidence` — are not here:
 * naming a scope in an error is not reading knowledge, and the evidence seam
 * carries no authority by construction (B5-06).
 */
const accessGranting = ["memoryService", "sqliteMemory", "MemoryRepository"];

/**
 * The only files permitted to hold memory access, each for a stated reason.
 * Adding a file here is a deliberate architectural decision, and the reason is
 * part of the record.
 */
const door = new Map([
  ["packages/domain/src/memory.ts", "the memory authority itself"],
  ["packages/domain/src/context.ts", "the context service: the one door"],
  ["packages/domain/src/index.ts", "the domain export barrel"],
  ["packages/store/src/memory.ts", "the memory repository implementation"],
  ["packages/store/src/index.ts", "the store export barrel"],
  [
    "apps/cli/src/memory.ts",
    "the memory lifecycle command surface: propose, decide, revoke, render",
  ],
  ["apps/cli/src/context.ts", "the context command surface"],
]);

function sources(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      // BUG-046: the walker read only `.ts`, so a component could hold memory
      // access in a `.mts`, `.cts` or `.tsx` module and never be scanned. The
      // desktop host is written in `.mts`/`.cts`, so this was not theoretical.
      else if (/\.(m|c)?tsx?$/.test(entry)) found.push(path);
    }
  };
  for (const area of ["packages", "apps"]) walk(join(root, area));
  return found.sort();
}

/**
 * The identifiers a file imports, from its import statements only. Reading
 * imports rather than the whole text means a comment that merely discusses
 * `sqliteMemory` — as this file's own comments do — is not a violation.
 */
/**
 * Whether a module reads an advisor suggestion's fields.
 *
 * BUG-047: this was an inline regex matching only `.suggestion.` and
 * `.suggestion[`, so `const { suggestion } = envelope; suggestion.routing`
 * — the same read in one more step — was invisible. A rule that a rename
 * defeats is not a rule. It is a named function now so the scanner and its
 * own self-test cannot drift apart.
 */
function readsAdvice(text: string): boolean {
  if (/\.suggestion\s*[.[]/.test(text)) return true;
  return /(?:const|let|var)\s*\{[^}]*\bsuggestion\b[^}]*\}\s*=/.test(text);
}

function importedNames(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'][^"']+["']/g,
  )) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) names.push(name);
    }
  }
  // BUG-046: a named-import regex alone was blind to `import * as store from
  // "@flock/store"` followed by `store.sqliteMemory(...)`. That is an ordinary
  // import form, not an exotic one, so the rule it bypassed was never enforced.
  // Each namespace alias is resolved to the access-granting members actually
  // read off it, so a namespace import that touches nothing is still fine.
  for (const match of text.matchAll(
    /import\s+(?:type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s*from\s*["'][^"']+["']/g,
  )) {
    const alias = match[1];
    if (!alias) continue;
    for (const symbol of accessGranting) {
      if (new RegExp(`\\b${alias}\\s*\\.\\s*${symbol}\\b`).test(text)) {
        names.push(symbol);
      }
    }
  }
  // And a bare side-effect-free `require` of the same, for completeness.
  for (const match of text.matchAll(
    /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(["'][^"']+["']\)/g,
  )) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part
        .trim()
        .split(/\s*:\s*/)[0]
        ?.trim();
      if (name) names.push(name);
    }
  }
  return names;
}

test("the memory detector catches a namespace import, not only named ones", () => {
  // BUG-046, reported by independent verification: `import * as store` followed
  // by `store.sqliteMemory(...)` returned no names at all, so the single-door
  // rule was unenforced against an ordinary import form.
  assert.deepEqual(
    importedNames(
      'import * as store from "@flock/store";\nconst m = store.sqliteMemory(db, dir);',
    ),
    ["sqliteMemory"],
  );
  // A namespace import that never touches memory access is not an offence.
  assert.deepEqual(
    importedNames(
      'import * as store from "@flock/store";\nconst p = store.sqlitePlans(db);',
    ),
    [],
  );
  // And a destructured require of the same.
  assert.deepEqual(
    importedNames('const { sqliteMemory } = require("@flock/store");'),
    ["sqliteMemory"],
  );
});

test("only the declared door imports memory access", () => {
  const offenders: string[] = [];
  for (const path of sources()) {
    const name = relative(root, path).split("\\").join("/");
    if (door.has(name)) continue;
    const held = importedNames(readFileSync(path, "utf8")).filter((symbol) =>
      accessGranting.includes(symbol),
    );
    if (held.length > 0) offenders.push(`${name} imports ${held.join(", ")}`);
  }
  assert.deepEqual(
    offenders,
    [],
    "a component outside the context service opened a second door onto memory",
  );
});

test("the declared door is real, and each entry is load-bearing", () => {
  // A stale allowlist is its own hazard: an entry naming a file that no longer
  // holds memory access would quietly widen the rule for a future edit.
  for (const [name, reason] of door) {
    const path = join(root, name);
    assert.ok(statSync(path).isFile(), `${name} (${reason}) does not exist`);
    const held = importedNames(readFileSync(path, "utf8")).filter((symbol) =>
      accessGranting.includes(symbol),
    );
    const defines = name.endsWith("domain/src/memory.ts");
    assert.ok(
      held.length > 0 || defines || name.endsWith("index.ts"),
      `${name} is on the allowlist but holds no memory access; remove it`,
    );
  }
});

test("the runtime, verification and integration layers hold no memory access", () => {
  // The forward-looking half of the rule. B5-13 through B5-18 add Conductor and
  // assignment consumers in exactly these layers; they must reach knowledge
  // through contextService, never through a repository of their own.
  const offenders: string[] = [];
  for (const path of sources()) {
    const name = relative(root, path).split("\\").join("/");
    if (!/^packages\/(runtime|integrations)\//.test(name)) continue;
    const held = importedNames(readFileSync(path, "utf8")).filter((symbol) =>
      accessGranting.includes(symbol),
    );
    if (held.length > 0) offenders.push(`${name} imports ${held.join(", ")}`);
  }
  assert.deepEqual(offenders, []);
});

test("the scan actually sees Flock's source", () => {
  // Guards against the whole test passing because the walk found nothing.
  const found = sources().map((path) =>
    relative(root, path).split("\\").join("/"),
  );
  assert.ok(
    found.length > 40,
    `expected to scan Flock's source, saw ${found.length}`,
  );
  for (const name of door.keys()) {
    assert.ok(found.includes(name), `the scan missed ${name}`);
  }
  assert.ok(found.includes("packages/runtime/src/conductor/intake.ts"));

  // And that it would catch a violation: the detector must fire on the real
  // import shape, not merely on a mention.
  assert.deepEqual(
    importedNames('import { sqliteMemory } from "@flock/store";'),
    ["sqliteMemory"],
  );
  assert.deepEqual(
    importedNames('import type { MemoryRepository } from "@flock/domain";'),
    ["MemoryRepository"],
  );
  assert.deepEqual(
    importedNames("// a comment naming sqliteMemory and memoryService"),
    [],
  );
});

/**
 * B5-15's law is enforced by the reducer, which only binds callers that use it.
 * A caller reading `envelope.suggestion` directly would sidestep the law
 * entirely, so the same architectural approach is applied: advice may be opened
 * only where it is validated and where it is reduced.
 */
const adviceReaders = new Map([
  ["packages/runtime/src/conductor/advisor.ts", "where advice is validated"],
  ["packages/runtime/src/conductor/monotonic.ts", "where advice is reduced"],
]);

test("advice is opened only where it is validated and where it is reduced", () => {
  const offenders: string[] = [];
  for (const path of sources()) {
    const name = relative(root, path).split("\\").join("/");
    if (adviceReaders.has(name)) continue;
    const text = readFileSync(path, "utf8");
    // Reading a suggestion's fields off an envelope is the bypass. Declaring
    // the types is not, so a type-only reference is not a violation.
    if (readsAdvice(text)) {
      offenders.push(`${name} reads advice fields directly`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "a caller opened an advisor suggestion outside the reducer, sidestepping the monotonicity law",
  );
});

test("the advice rule would catch a bypass, including by destructuring", () => {
  // The detector must fire on the real shape, or the rule proves nothing.
  assert.ok(readsAdvice("const risks = envelope.suggestion.risks;"));
  assert.ok(readsAdvice('envelope.suggestion["routing"]'));
  // BUG-047, reported by independent verification: this exact form selected
  // `attach` from a `conflict` floor without ever calling the reducer, and the
  // old predicate returned false for it.
  assert.ok(
    readsAdvice("const { suggestion } = envelope;\nreturn suggestion.routing;"),
    "destructuring the suggestion is the same read in one more step",
  );
  assert.ok(readsAdvice("let { suggestion, provenance } = envelope;"));
  // Declaring the field in a type is not reading it.
  assert.ok(!readsAdvice("  suggestion: AdvisorSuggestion;"));
  assert.ok(!readsAdvice("// a comment mentioning suggestion"));
  for (const [name, reason] of adviceReaders) {
    assert.ok(
      statSync(join(root, name)).isFile(),
      `${name} (${reason}) does not exist`,
    );
  }
});
