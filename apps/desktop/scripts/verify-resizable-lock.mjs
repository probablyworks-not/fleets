import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const before =
  "a8a8bac2a5eb96c1a60fbce3fd40a22907b3c050466e8c186032ac3d4ee9ccb0";
const integrity =
  "sha512-Pb8LJPjQnlGwk5BOQvZkFewcme5II+uonn8toIoaAF298b7I2eUts26qvqszhqF0FuFNqUu/e6pSLyHyu+UVaA==";
const hash = (text) => createHash("sha256").update(text).digest("hex");
// This intentionally rejects lock reformatting, changed peers, new transitive packages,
// and every other difference. Only the new exact importer, resolution and snapshot are allowed.
export function verifyResizableLock(lock) {
  const importer =
    /^      react-resizable-panels:\n        specifier: 4\.28\.2\n        version: 4\.28\.2(?:\([^\n]+\))?\n/m;
  const packageBlock =
    /^  react-resizable-panels@4\.28\.2:\n(?:    [^\n]*\n)+\n/m;
  const snapshotBlock =
    /^  react-resizable-panels@4\.28\.2(?:\([^\n]+\))?:\n(?:    [^\n]*\n)+\n?/m;
  const parts = lock.split("\nsnapshots:\n");
  if (parts.length !== 2) throw new Error("Unexpected lockfile structure");
  const imported = parts[0].match(importer)?.[0];
  const pkg = parts[0].match(packageBlock)?.[0];
  const snapshot = parts[1].match(snapshotBlock)?.[0];
  if (
    !imported ||
    !pkg ||
    !snapshot ||
    !pkg.includes(`integrity: ${integrity}`)
  )
    throw new Error("Missing exact reviewed importer, integrity or snapshot");
  if (
    !imported.includes("react-dom@19.3.1(react@19.3.1)") ||
    !imported.includes("react@19.3.1") ||
    !imported.includes("@types/react@19.3.4")
  )
    throw new Error("Unexpected resolved peer versions");
  const version = imported.match(/version: ([^\n]+)/)?.[1];
  if (snapshot.split("\n")[0] !== `  react-resizable-panels@${version}:`)
    throw new Error("Snapshot does not match the importer peer resolution");
  const allowedRefs = new Map([
    ["'@types/react'", "19.3.4"],
    ["react", "19.3.1"],
    ["react-dom", "19.3.1(react@19.3.1)"],
  ]);
  for (const line of snapshot.split("\n").slice(1).filter(Boolean)) {
    if (line === "    dependencies:" || line === "    optionalDependencies:")
      continue;
    const pair = line.match(/^      (.+): (.+)$/);
    if (!pair || allowedRefs.get(pair[1]) !== pair[2])
      throw new Error("Unexpected dependency in resize snapshot");
  }
  const reduced =
    parts[0].replace(importer, "").replace(packageBlock, "") +
    "\nsnapshots:\n" +
    parts[1].replace(snapshotBlock, "");
  if (hash(reduced) !== before)
    throw new Error(
      "Unexpected change to the existing desktop lock; stop for review",
    );
  return {
    previousSha256: before,
    candidateSha256: hash(lock),
    dependency: "react-resizable-panels@4.28.2",
    integrity,
    onlyExpectedAddition: true,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(
      JSON.stringify(
        verifyResizableLock(
          readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8"),
        ),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
