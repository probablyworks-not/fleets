import type { Result } from "./projects-fixture.mts";
import type { ArtifactView } from "./contract-fixture.mts";
export type FreezeCheckRequest = {
  projectId: string;
  sessionId: string;
  planRevision: number;
  taskId: string;
  artifactId: string;
  entry: string;
  paths: string[];
  expectedTests: string[];
  timeoutMs: number;
  consent: true;
};
export function decodeFreezeCheck(v: unknown): FreezeCheckRequest | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const r = v as Record<string, unknown>;
  if (
    Object.keys(r).sort().join(",") !==
    "artifactId,consent,entry,expectedTests,paths,planRevision,projectId,sessionId,taskId,timeoutMs"
  )
    return;
  const token = (v: unknown) =>
    typeof v === "string" &&
    v.trim().length > 0 &&
    v.length <= 200 &&
    !Array.from(v).some((c) => c.charCodeAt(0) < 32);
  const path = (v: unknown) =>
    token(v) &&
    !(v as string).startsWith("/") &&
    !(v as string).split(/[\\/]/).some((p) => ["..", "", ".git"].includes(p));
  const uuid = (v: unknown) =>
    typeof v === "string" &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  if (
    !uuid(r.projectId) ||
    !uuid(r.sessionId) ||
    !Number.isSafeInteger(r.planRevision) ||
    Number(r.planRevision) < 1 ||
    !token(r.taskId) ||
    !token(r.artifactId) ||
    !path(r.entry) ||
    !Array.isArray(r.paths) ||
    !r.paths.length ||
    r.paths.length > 128 ||
    !r.paths.every(path) ||
    !r.paths.includes(r.entry) ||
    !Array.isArray(r.expectedTests) ||
    !r.expectedTests.length ||
    r.expectedTests.length > 100 ||
    !r.expectedTests.every(token) ||
    !Number.isInteger(r.timeoutMs) ||
    Number(r.timeoutMs) < 1 ||
    Number(r.timeoutMs) > 60000 ||
    r.consent !== true
  )
    return;
  return r as FreezeCheckRequest;
}
export async function freezeProtectedCheck(
  value: unknown,
  root: string | undefined,
  command: (op: "check.freeze", input: object) => Promise<Result<unknown>>,
): Promise<Result<ArtifactView>> {
  const r = decodeFreezeCheck(value);
  if (!r || !root)
    return {
      ok: false,
      error: {
        code: "invalid_input",
        message:
          "Choose a protected verifier folder and valid relative check paths.",
      },
    };
  const { sessionId, consent: _, ...fields } = r;
  const response = await command("check.freeze", {
    ...fields,
    seshId: sessionId,
    expectedRevision: 0,
    trustedFixture: true,
    verifierRoot: root,
  });
  if (!response.ok) return response;
  const a = response.result as Record<string, unknown>;
  if (
    !a ||
    a.artifactId !== r.artifactId ||
    a.projectId !== r.projectId ||
    a.seshId !== sessionId ||
    !Number.isInteger(a.revision) ||
    typeof a.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(a.digest) ||
    typeof a.byteLength !== "number" ||
    a.kind !== "verification.check"
  )
    return {
      ok: false,
      error: {
        code: "unsupported_schema",
        message: "Protected check result could not be verified.",
      },
    };
  return {
    ok: true,
    result: {
      artifactId: a.artifactId as string,
      revision: a.revision as number,
      digest: a.digest,
      byteLength: a.byteLength,
      kind: a.kind,
    },
  };
}
