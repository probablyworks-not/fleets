import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coreBackendCommit, coreBackendRoot } from "./core-candidate.mjs";
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--smoke"))
  throw Error("Only --smoke is supported");
const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const child = spawn(
  process.execPath,
  [
    join(desktop, "scripts/launch.mjs"),
    args[0] === "--smoke" ? "--core-smoke" : "--test-workspace",
    "--backend",
    coreBackendRoot(desktop),
    coreBackendCommit,
  ],
  { cwd: desktop, env: process.env, stdio: "inherit" },
);
child.once("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => child.kill(signal));
