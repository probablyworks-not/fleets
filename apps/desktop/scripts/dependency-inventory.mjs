import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Inspect package metadata only; never require or execute installed packages.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const lock = readFileSync(join(root, "pnpm-lock.yaml"));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const store = join(root, "node_modules", ".pnpm");
const packages = new Map();
const lifecycleNames = ["preinstall", "install", "postinstall", "prepare"];

function inspect(path) {
  if (!existsSync(join(path, "package.json"))) return;
  const data = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
  if (typeof data.name !== "string" || typeof data.version !== "string") return;
  const lifecycle = Object.fromEntries(
    lifecycleNames
      .filter((name) => typeof data.scripts?.[name] === "string")
      .map((name) => [name, data.scripts[name]]),
  );
  packages.set(`${data.name}@${data.version}`, {
    name: data.name,
    version: data.version,
    license: data.license ?? data.licenses ?? null,
    peerDependencies: data.peerDependencies ?? {},
    lifecycle,
    hasBindingGyp: existsSync(join(path, "binding.gyp")),
  });
}

for (const entry of readdirSync(store, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const modules = join(store, entry.name, "node_modules");
  if (!existsSync(modules)) continue;
  for (const pkg of readdirSync(modules, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    const path = join(modules, pkg.name);
    if (pkg.name.startsWith("@")) {
      for (const child of readdirSync(path, { withFileTypes: true })) {
        if (child.isDirectory()) inspect(join(path, child.name));
      }
    } else inspect(path);
  }
}
const inventory = [...packages.values()].sort((a, b) =>
  `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`),
);
const direct = Object.entries({
  ...manifest.dependencies,
  ...manifest.devDependencies,
}).map(([name, version]) => {
  const path = join(root, "node_modules", name, "package.json");
  const installed = existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8")).version
    : null;
  return { name, expected: version, installed };
});
const report = {
  lockSha256: createHash("sha256").update(lock).digest("hex"),
  direct,
  packages: inventory,
  missingLicenses: inventory.filter((pkg) => !pkg.license),
  lifecycleCandidates: inventory.filter(
    (pkg) => Object.keys(pkg.lifecycle).length || pkg.hasBindingGyp,
  ),
  forbiddenIconPackages: inventory.filter((pkg) => /lucide/i.test(pkg.name)),
  forbiddenLockReferences: /lucide/i.test(lock.toString("utf8")),
};
mkdirSync(join(root, ".cache"), { recursive: true });
writeFileSync(
  join(root, ".cache", "dependency-inventory.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify(
    {
      lockSha256: report.lockSha256,
      direct: direct.filter((pkg) => pkg.installed !== pkg.expected),
      packageCount: inventory.length,
      missingLicenses: report.missingLicenses.map(
        (pkg) => `${pkg.name}@${pkg.version}`,
      ),
      lifecycleCandidates: report.lifecycleCandidates.map((pkg) => ({
        name: pkg.name,
        version: pkg.version,
        lifecycle: pkg.lifecycle,
        hasBindingGyp: pkg.hasBindingGyp,
      })),
      forbiddenIconPackages: report.forbiddenIconPackages.map(
        (pkg) => pkg.name,
      ),
      forbiddenLockReferences: report.forbiddenLockReferences,
      report: ".cache/dependency-inventory.json",
    },
    null,
    2,
  ),
);
if (
  direct.some((pkg) => pkg.installed !== pkg.expected) ||
  !inventory.length ||
  report.missingLicenses.length ||
  report.forbiddenLockReferences
)
  process.exitCode = 1;
