import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Download data only: no package manager, install, execution, extraction, or source overwrite.
const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const cache = join(desktop, ".cache");
if (!existsSync(cache)) mkdirSync(cache, { mode: 0o700 });
if (realpathSync(cache) !== cache || !lstatSync(cache).isDirectory())
  throw new Error("Unsafe cache path");
const output = mkdtempSync(join(cache, "ui-sources-"));
const report = {
  source: "unreviewed acquisition only",
  downloads: [],
  failures: [],
};
const fontPackages = [
  ["@fontsource-variable/host-grotesk", "6.0.0", "host-grotesk"],
  ["@fontsource-variable/geist-mono", "6.0.1", "geist-mono"],
];
const registryItems = [
  "button",
  "input",
  "textarea",
  "select",
  "dropdown-menu",
  "dialog",
  "tabs",
  "card",
  "toggle-group",
  "checkbox",
  "switch",
  "tooltip",
  "hover-card",
  "sonner",
  "skeleton",
  "empty",
  "table",
  "scroll-area",
  "resizable",
  "sidebar",
  "collapsible",
];
async function get(url, maxBytes) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("Response exceeds size limit");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally {
    await reader.cancel().catch(() => {});
  }
}
function save(name, bytes, source) {
  writeFileSync(join(output, name), bytes, { flag: "wx", mode: 0o600 });
  report.downloads.push({
    file: name,
    source,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
}
async function attempt(name, callback) {
  try {
    await callback();
    console.log(`Acquired ${name}`);
  } catch (error) {
    report.failures.push({
      item: name,
      error: error instanceof Error ? error.message : "unknown failure",
    });
    console.error(`Failed ${name}: ${report.failures.at(-1).error}`);
  }
}
async function npmMetadata(name, version) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`;
  const bytes = await get(url, 1024 * 1024);
  const data = JSON.parse(bytes.toString("utf8"));
  if (data.name !== name || data.version !== version)
    throw new Error("Metadata identity mismatch");
  return { data, bytes, url };
}
for (const [pkg, version, slug] of fontPackages) {
  await attempt(`${pkg}@${version}`, async () => {
    const { data, bytes, url } = await npmMetadata(pkg, version);
    save(`${slug}-metadata.json`, bytes, url);
    if (data.license !== "OFL-1.1") throw new Error("Unexpected font license");
    const tarball = new URL(data.dist.tarball);
    if (
      tarball.origin !== "https://registry.npmjs.org" ||
      tarball.username ||
      tarball.password ||
      !tarball.pathname.endsWith(".tgz") ||
      !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(data.dist.integrity)
    )
      throw new Error("Unexpected npm tarball origin or integrity");
    const archive = await get(tarball.href, 24 * 1024 * 1024);
    const integrity = `sha512-${createHash("sha512").update(archive).digest("base64")}`;
    if (integrity !== data.dist.integrity)
      throw new Error("Archive integrity mismatch");
    save(`${slug}-${version}.tgz`, archive, tarball.href);
  });
}
await attempt("shadcn version metadata", async () => {
  const { bytes, url } = await npmMetadata("shadcn", "4.24.1");
  save("shadcn-4.24.1-metadata.json", bytes, url);
});
// CLI 4.24.1 uses styles/{style}/{name}.json and defaults to base-nova.
// These are snapshot hashes, not an upstream commit pin or approval to adopt the source.
for (const name of registryItems) {
  await attempt(`base-nova/${name}`, async () => {
    const url = `https://ui.shadcn.com/r/styles/base-nova/${name}.json`;
    const bytes = await get(url, 2 * 1024 * 1024);
    const data = JSON.parse(bytes.toString("utf8"));
    if (data.name !== name || !Array.isArray(data.files))
      throw new Error("Unexpected registry item");
    save(`${name}.json`, bytes, url);
  });
}
writeFileSync(
  join(output, "report.json"),
  JSON.stringify(report, null, 2) + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log(`Acquisition evidence: ${output}`);
console.log(
  `Downloaded ${report.downloads.length}, failed ${report.failures.length}. No sources installed or executed.`,
);
if (report.failures.length) process.exitCode = 1;
