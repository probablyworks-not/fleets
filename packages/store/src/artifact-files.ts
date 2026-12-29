import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { ArtifactError } from "@flock/domain";

export const maxArtifactBytes = 16 * 1024 * 1024;

function identity(path: string) {
  return lstatSync(path, { bigint: true });
}

function sameFile(
  left: { dev: bigint; ino: bigint },
  right: { dev: bigint; ino: bigint },
): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function checkedDirectory(path: string) {
  const stat = identity(path);
  if (!stat.isDirectory() || realpathSync(path) !== path) {
    throw new ArtifactError(
      "invalid_path",
      "Expected a canonical directory without symlinks",
    );
  }
  return stat;
}

function readRegular(
  path: string,
  source: boolean,
  checkRoot: () => void,
): Buffer {
  checkRoot();
  const first = identity(path);
  if (
    !first.isFile() ||
    realpathSync(path) !== path ||
    (source && first.nlink !== 1n)
  ) {
    throw new ArtifactError(
      "invalid_path",
      "Expected a regular canonical file without aliases",
    );
  }
  const descriptor = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const opened = fstatSync(descriptor, { bigint: true });
    if (
      !sameFile(first, opened) ||
      !opened.isFile() ||
      (source && opened.nlink !== 1n)
    ) {
      throw new ArtifactError(
        "invalid_path",
        "File identity changed while opening",
      );
    }
    checkRoot();
    if (realpathSync(path) !== path || !sameFile(opened, identity(path))) {
      throw new ArtifactError(
        "invalid_path",
        "File path changed while opening",
      );
    }
    if (opened.size > BigInt(maxArtifactBytes)) {
      throw new ArtifactError("too_large", "Artifact exceeds the 16 MiB limit");
    }
    const buffer = Buffer.alloc(Number(opened.size));
    let offset = 0;
    while (offset < buffer.length) {
      const length = readSync(
        descriptor,
        buffer,
        offset,
        buffer.length - offset,
        null,
      );
      if (length === 0) break;
      offset += length;
    }
    const final = fstatSync(descriptor, { bigint: true });
    if (
      offset !== buffer.length ||
      opened.size !== final.size ||
      opened.mtimeNs !== final.mtimeNs ||
      opened.ctimeNs !== final.ctimeNs
    ) {
      throw new ArtifactError(
        "integrity_error",
        "Artifact file changed while reading",
      );
    }
    return buffer;
  } finally {
    closeSync(descriptor);
  }
}

export function readImport(root: string, relativePath: string): Buffer {
  if (
    typeof relativePath !== "string" ||
    /[\\:\p{Cc}]/u.test(relativePath) ||
    relativePath
      .split("/")
      .some((part) => !part || [".", "..", ".git"].includes(part.toLowerCase()))
  )
    throw new ArtifactError(
      "invalid_path",
      "Expected a guarded repository-relative file path",
    );

  try {
    const initial = checkedDirectory(root);
    return readRegular(join(root, relativePath), true, () => {
      if (!sameFile(initial, checkedDirectory(root))) {
        throw new ArtifactError(
          "invalid_path",
          "Source root changed while importing",
        );
      }
    });
  } catch (error) {
    if (error instanceof ArtifactError) throw error;
    if (isMissing(error))
      throw new ArtifactError("not_found", "Artifact source file is missing");
    throw error;
  }
}

function hash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function artifactFiles(root: string) {
  if (!isAbsolute(root) || resolve(root) !== root) {
    throw new ArtifactError(
      "invalid_path",
      "Use an absolute canonical artifact directory",
    );
  }
  const initial = checkedDirectory(root);
  if (
    (initial.mode & 0o077n) !== 0n ||
    initial.uid !== BigInt(process.getuid?.() ?? -1)
  ) {
    throw new ArtifactError(
      "invalid_path",
      "Artifact directory must be private and owned by the caller",
    );
  }
  function checkRoot() {
    const current = checkedDirectory(root);
    if (
      !sameFile(initial, current) ||
      current.uid !== initial.uid ||
      (current.mode & 0o077n) !== 0n
    ) {
      throw new ArtifactError(
        "invalid_path",
        "Artifact directory identity or privacy changed",
      );
    }
  }
  function syncRoot() {
    const descriptor = openSync(
      root,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    try {
      if (!sameFile(initial, fstatSync(descriptor, { bigint: true }))) {
        throw new ArtifactError(
          "invalid_path",
          "Artifact directory changed before sync",
        );
      }
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
  }
  function read(digest: string): Buffer {
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new ArtifactError(
        "integrity_error",
        "Invalid stored artifact digest",
      );
    }
    let bytes;
    try {
      bytes = readRegular(join(root, digest), false, checkRoot);
    } catch (error) {
      if (isMissing(error))
        throw new ArtifactError(
          "integrity_error",
          "Artifact object is missing",
        );
      throw error;
    }
    if (hash(bytes) !== digest) {
      throw new ArtifactError(
        "integrity_error",
        "Artifact object failed its digest check",
      );
    }
    return bytes;
  }

  function publish(bytes: Uint8Array): string {
    if (!(bytes instanceof Uint8Array))
      throw new ArtifactError("invalid_input", "Expected artifact bytes");
    if (bytes.byteLength > maxArtifactBytes)
      throw new ArtifactError("too_large", "Artifact exceeds the 16 MiB limit");
    const content = Buffer.from(bytes);
    const digest = hash(content);
    checkRoot();
    const destination = join(root, digest);
    if (lstatSync(destination, { throwIfNoEntry: false })) {
      read(digest);
      syncRoot();
      return digest;
    }
    const stage = mkdtempSync(join(root, ".pending-"));
    try {
      const file = join(stage, "object");
      const descriptor = openSync(file, "wx", 0o400);
      try {
        writeFileSync(descriptor, content);
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      checkRoot();
      try {
        linkSync(file, destination);
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            "code" in error &&
            error.code === "EEXIST"
          )
        )
          throw error;
        read(digest);
      }
      syncRoot();
      return digest;
    } finally {
      checkRoot();
      rmSync(stage, { recursive: true, force: true });
    }
  }

  return { read, publish };
}
