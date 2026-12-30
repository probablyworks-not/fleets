import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { prepareFixtureLinks } from "./fixture-links.mjs";

// Export only committed backend bytes. Never execute the source checkout or
// merge its working tree. The private profile pins one backend for its lifetime.
export function prepareTestWorkspace(desktop, backend, commit) {
  const cache = join(desktop, ".cache");
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  if (realpathSync(cache) !== cache) throw Error("Aliased desktop cache");
  if (backend && !/^[a-f0-9]{40}$/.test(commit ?? ""))
    throw Error("A full committed backend SHA is required");
  const pointer = join(
    cache,
    backend ? "test-workspace-" + commit + ".json" : "test-workspace.json",
  );
  let config;
  if (existsSync(pointer)) {
    if (lstatSync(pointer).isSymbolicLink())
      throw Error("Aliased test profile");
    config = JSON.parse(readFileSync(pointer, "utf8"));
    const stat = lstatSync(config.state);
    if (
      realpathSync(config.state) !== config.state ||
      dirname(config.state) !== realpathSync(tmpdir()) ||
      !/\/pods-ui-fixture-[a-zA-Z0-9]+$/.test(config.state) ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o077) !== 0
    )
      throw Error("Invalid saved test profile");
    if (backend && commit !== config.commit)
      throw Error(
        "Profile already pins another backend. Use a separate desktop profile; do not migrate running state silently.",
      );
  } else {
    const state = realpathSync(
      mkdtempSync(join(realpathSync(tmpdir()), "pods-ui-fixture-")),
    );
    config = { version: 1, state, commit: null, backend: null };
    if (backend) {
      if (!/^[a-f0-9]{40}$/.test(commit ?? ""))
        throw Error("A full committed backend SHA is required");
      const source = realpathSync(backend);
      const git = (args, options = {}) =>
        execFileSync("/usr/bin/git", ["-C", source, ...args], {
          maxBuffer: 64 * 1024 * 1024,
          ...options,
        });
      if (
        git(["rev-parse", commit + "^{commit}"], {
          encoding: "utf8",
        }).trim() !== commit
      )
        throw Error("Backend commit not found");
      const target = join(state, "backend");
      mkdirSync(target, { mode: 0o700 });
      const archive = git([
        "archive",
        commit,
        "package.json",
        "pnpm-lock.yaml",
        "packages",
        "apps/cli",
      ]);
      execFileSync("/usr/bin/tar", ["-x", "-f", "-", "-C", target], {
        input: archive,
      });
      prepareFixtureLinks(target);
      const files = [];
      function visit(relative) {
        const path = join(target, relative),
          stat = lstatSync(path);
        if (stat.isSymbolicLink()) throw Error("Aliased backend source");
        if (stat.isDirectory()) {
          for (const entry of readdirSync(path).sort())
            if (entry !== "node_modules") visit(relative + "/" + entry);
        } else if (stat.isFile())
          files.push({
            path: relative,
            sha256: createHash("sha256")
              .update(readFileSync(path))
              .digest("hex"),
          });
      }
      for (const name of [
        "package.json",
        "pnpm-lock.yaml",
        "packages",
        "apps/cli",
      ])
        visit(name);
      const manifest = JSON.stringify(files);
      writeFileSync(join(target, "desktop-snapshot.json"), manifest, {
        mode: 0o600,
      });
      config = {
        ...config,
        backend: target,
        commit,
        snapshot: createHash("sha256").update(manifest).digest("hex"),
      };
    }
    writeFileSync(pointer, JSON.stringify(config), { mode: 0o600, flag: "wx" });
  }
  if (config.backend) {
    if (
      config.version !== 1 ||
      !/^[a-f0-9]{40}$/.test(config.commit ?? "") ||
      config.backend !== join(config.state, "backend") ||
      realpathSync(config.backend) !== config.backend ||
      !/^[a-f0-9]{64}$/.test(config.snapshot ?? "")
    )
      throw Error("Invalid pinned backend profile");
    const manifest = readFileSync(
      join(config.backend, "desktop-snapshot.json"),
      "utf8",
    );
    if (createHash("sha256").update(manifest).digest("hex") !== config.snapshot)
      throw Error("Pinned backend manifest changed");
    for (const entry of JSON.parse(manifest)) {
      const path = join(config.backend, entry.path);
      if (
        realpathSync(path) !== path ||
        createHash("sha256").update(readFileSync(path)).digest("hex") !==
          entry.sha256
      )
        throw Error("Pinned backend source changed");
    }
  }
  return config;
}

// In a unified checkout the committed backend is already in this repository.
// Select only that commit; archive export still excludes every dirty file.
export function defaultBackendCandidate(workspace) {
  const root = realpathSync(workspace);
  const options = { encoding: "utf8", timeout: 5000, maxBuffer: 8192 };
  try {
    const commit = execFileSync(
      "/usr/bin/git",
      ["-C", root, "rev-parse", "HEAD"],
      options,
    ).trim();
    if (!/^[a-f0-9]{40}$/.test(commit)) return null;
    execFileSync(
      "/usr/bin/git",
      ["-C", root, "cat-file", "-e", `${commit}:apps/cli/src/native-run.ts`],
      { ...options, stdio: ["ignore", "ignore", "ignore"] },
    );
    return { root, commit };
  } catch {
    return null;
  }
}
