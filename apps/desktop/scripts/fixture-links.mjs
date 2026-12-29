import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const expectedPackages = ["domain", "integrations", "runtime", "store"];
const importers = [
  "",
  "apps/cli",
  ...expectedPackages.map((name) => `packages/${name}`),
];
export const fixtureWorkspace = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
function exists(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}
function ensureDirectory(path) {
  const stat = exists(path);
  if (!stat) mkdirSync(path);
  else if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`Refusing non-directory fixture link location: ${path}`);
  if (realpathSync(path) !== path)
    throw new Error(`Refusing aliased fixture link location: ${path}`);
}
function manifest(path) {
  return JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
}
// Only the four existing workspace:* packages pinned by the root lock. No install, network, backend edit or parent-worktree link.
export function prepareFixtureLinks(workspace = fixtureWorkspace) {
  const root = realpathSync(workspace);
  if (root !== workspace || manifest(root).name !== "flock-workspace")
    throw new Error("Not the canonical fixture workspace");
  const lock = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
  for (const name of expectedPackages) {
    const target = join(root, "packages", name);
    if (
      realpathSync(target) !== target ||
      manifest(target).name !== `@flock/${name}` ||
      !lock.includes(`version: link:packages/${name}`)
    )
      throw new Error(`Unexpected locked workspace package: ${name}`);
  }
  const modules = join(root, "node_modules");
  ensureDirectory(modules);
  const scope = join(modules, "@flock");
  ensureDirectory(scope);
  // Do not rewrite existing links, including links into another worktree.
  for (const name of expectedPackages) {
    const path = join(scope, name),
      target = join(root, "packages", name);
    const stat = exists(path);
    if (stat) {
      if (!stat.isSymbolicLink() || realpathSync(path) !== target)
        throw new Error(`Unexpected existing fixture package link: ${name}`);
    } else symlinkSync(relative(scope, target), path, "dir");
  }
  const entries = [];
  for (const importer of importers) {
    const dir = join(root, importer);
    const pkg = manifest(dir);
    const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
    const require = createRequire(join(dir, "package.json"));
    for (const [name, spec] of Object.entries(dependencies)) {
      if (!name.startsWith("@flock/")) continue;
      const short = name.slice(7);
      if (!expectedPackages.includes(short) || spec !== "workspace:*")
        throw new Error(`Unexpected fixture dependency: ${name}`);
      const target = join(root, "packages", short);
      const entry = realpathSync(require.resolve(name));
      if (!entry.startsWith(target + sep))
        throw new Error(
          `Cross-worktree fixture resolution: ${importer || "root"} ${name}`,
        );
      entries.push({
        importer: importer || "root",
        name,
        entry: relative(root, entry),
      });
    }
  }
  return entries;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log(JSON.stringify(prepareFixtureLinks(), null, 2));
