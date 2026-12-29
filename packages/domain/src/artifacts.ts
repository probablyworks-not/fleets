export type ArtifactScope = Readonly<{ projectId: string; seshId: string }>;

export type ArtifactWrite = Readonly<{
  artifactId: string;
  expectedRevision: number;
  kind: string;
  author: string;
}>;

export type ArtifactRevision = ArtifactScope &
  Readonly<{
    artifactId: string;
    revision: number;
    kind: string;
    author: string;
    digest: string;
    parentDigest: string | null;
    byteLength: number;
    createdAt: string;
  }>;

export class ArtifactError extends Error {
  readonly code:
    | "invalid_input"
    | "invalid_path"
    | "not_found"
    | "stale_revision"
    | "too_large"
    | "integrity_error";

  constructor(code: ArtifactError["code"], message: string) {
    super(message);
    this.name = "ArtifactError";
    this.code = code;
  }
}
