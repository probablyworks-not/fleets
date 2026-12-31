import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Only known desktop build outputs and launch/config files. Never traverse
// the repo, node_modules, fixture database, user profile or arbitrary paths.
// The build folder this module is running from; sources count as dist.
const running = basename(
  resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);
export function fingerprintDesktopBuild(
  desktop: string,
  out = running.startsWith("dist") ? running : "dist",
) {
  const root = realpathSync(desktop);
  const files: { path: string; sha256: string }[] = [];
  function visit(relative: string) {
    const path = join(root, relative);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || realpathSync(path) !== path)
      throw new Error("Aliased desktop evidence input");
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path).sort())
        visit(`${relative}/${entry}`);
    } else if (stat.isFile()) {
      files.push({
        path: relative,
        sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
      });
    } else {
      throw new Error("Unsupported desktop evidence input");
    }
  }
  for (const relative of [
    "package.json",
    "pnpm-lock.yaml",
    "scripts/launch.mjs",
    "scripts/fixture-links.mjs",
    "scripts/test-workspace.mjs",
    "scripts/core-candidate.mjs",
    "scripts/core-launch.mjs",
    "scripts/fixture-read.ts",
    `${out}/host`,
    `${out}/renderer`,
  ])
    visit(relative);
  return {
    sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"),
    fileCount: files.length,
  };
}
