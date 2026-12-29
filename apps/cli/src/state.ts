import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { CliError } from "./inputs.ts";

function directory(path: string, uid: number) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (
    !stat?.isDirectory() ||
    stat.uid !== uid ||
    (stat.mode & 0o077) !== 0 ||
    realpathSync(path) !== path
  ) {
    throw new CliError(
      "invalid_state_path",
      "Use a private, owned directory without symlinks",
    );
  }
}

export function statePaths(path: string, uid: number, initialize: boolean) {
  if (!isAbsolute(path) || resolve(path) !== path || path.includes("\0")) {
    throw new CliError(
      "invalid_state_path",
      "Use an absolute canonical state path",
    );
  }
  directory(path, uid);
  const db = join(path, "store.sqlite");
  const objects = join(path, "objects");
  if (initialize && !lstatSync(objects, { throwIfNoEntry: false })) {
    mkdirSync(objects, { mode: 0o700 });
  }
  directory(objects, uid);
  // Memory bodies keep their own content-addressed directory so that a recorded
  // memory deletion never removes an object an artifact revision still uses.
  // It is derived storage, so a state directory written before B5-05 — or one
  // restored from a backup — gains it on open instead of failing.
  const memoryObjects = join(path, "memory-objects");
  if (!lstatSync(memoryObjects, { throwIfNoEntry: false })) {
    mkdirSync(memoryObjects, { mode: 0o700 });
  }
  directory(memoryObjects, uid);

  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const entry = lstatSync(db + suffix, { throwIfNoEntry: false });
    if (
      entry &&
      (!entry.isFile() ||
        entry.nlink !== 1 ||
        entry.uid !== uid ||
        (entry.mode & 0o077) !== 0)
    ) {
      throw new CliError(
        "invalid_state_path",
        "SQLite state files must be private regular files without aliases",
      );
    }
    if (
      initialize &&
      suffix &&
      entry &&
      !lstatSync(db, { throwIfNoEntry: false })
    ) {
      throw new CliError(
        "invalid_state_path",
        "SQLite sidecar exists without its database",
      );
    }
  }
  if (initialize && !lstatSync(db, { throwIfNoEntry: false })) {
    closeSync(openSync(db, "wx", 0o600));
  }
  if (!lstatSync(db, { throwIfNoEntry: false })) {
    throw new CliError(
      "invalid_state_path",
      "Initialize the state directory first",
    );
  }
  return { db, objects, memoryObjects };
}
