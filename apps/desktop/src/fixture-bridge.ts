import { execFile } from "node:child_process";
import { realpathSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/** Provisional UI-0 read-only seam. Not a public IPC or production API. */
export type FixtureRequest =
  | { operation: "project.list" }
  | { operation: "project.get"; projectId: string }
  | {
      operation: "sesh.list";
      projectId: string;
      afterId?: string;
      limit?: number;
    }
  | {
      operation: "event.list";
      projectId: string;
      afterSequence?: number;
      limit?: number;
    };

export type FixtureResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: string; message: string } };

const execute = promisify(execFile);
const cliEntry = fileURLToPath(
  new URL("../../cli/src/main.ts", import.meta.url),
);
const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function object(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return;
  return value as Record<string, unknown>;
}

function fail(code: string, message: string): FixtureResponse {
  return { ok: false, error: { code, message } };
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && idPattern.test(value);
}

function integer(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

/** Decode only known fields, rejecting unknown keys and unsupported operations. */
export function decodeFixtureRequest(
  input: unknown,
): FixtureRequest | undefined {
  const value = object(input);
  if (!value) return;
  const keys = Object.keys(value);
  const only = (...allowed: string[]) =>
    keys.every((key) => allowed.includes(key));
  const operation = value.operation;
  if (operation === "project.list" && only("operation")) return { operation };
  if (!identifier(value.projectId)) return;
  const projectId = value.projectId;
  if (operation === "project.get" && only("operation", "projectId"))
    return { operation, projectId };
  if (value.limit !== undefined && !integer(value.limit, 1, 100)) return;
  if (
    operation === "sesh.list" &&
    only("operation", "projectId", "afterId", "limit")
  ) {
    if (value.afterId !== undefined && !identifier(value.afterId)) return;
    return { operation, projectId, afterId: value.afterId, limit: value.limit };
  }
  if (
    operation === "event.list" &&
    only("operation", "projectId", "afterSequence", "limit")
  ) {
    if (
      value.afterSequence !== undefined &&
      !integer(value.afterSequence, 0, Number.MAX_SAFE_INTEGER)
    )
      return;
    return {
      operation,
      projectId,
      afterSequence: value.afterSequence,
      limit: value.limit,
    };
  }
}

/** Only callable by trusted Node host code. The renderer must never choose this directory.
 * The temporary directory must be a direct child with the UI-0 fixture prefix.
 * The future Electron main/preload boundary requires a separate audit. */
export function createFixtureBridge(stateDirectory: string) {
  const temporaryRoot = realpathSync(tmpdir());
  const state = realpathSync(stateDirectory);
  const info = lstatSync(stateDirectory);
  if (
    !isAbsolute(stateDirectory) ||
    state !== stateDirectory ||
    dirname(state) !== temporaryRoot ||
    !/^pods-ui-fixture-[a-zA-Z0-9]+$/.test(
      state.slice(temporaryRoot.length + 1),
    ) ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0
  )
    throw new Error(
      "UI-0 requires an owned private disposable fixture state directory",
    );

  const node = realpathSync(process.execPath);
  let busy = false;
  return Object.freeze({
    async request(input: unknown): Promise<FixtureResponse> {
      const decoded = decodeFixtureRequest(input);
      if (!decoded)
        return fail("invalid_input", "Unsupported fixture read request");
      if (busy) return fail("busy", "A fixture read is already running");
      const { operation, ...payload } = decoded;
      busy = true;
      try {
        // Explicit argv, no shell, no inherited credentials or provider env.
        const { stdout, stderr } = await execute(
          node,
          [
            "--disable-warning=ExperimentalWarning",
            cliEntry,
            state,
            operation,
            JSON.stringify(payload),
          ],
          {
            cwd: workspace,
            env: { TZ: "UTC" },
            encoding: "utf8",
            timeout: 10000,
            maxBuffer: 1024 * 1024,
          },
        );
        const value = object(JSON.parse(stdout));
        if (
          stderr ||
          !value ||
          value.ok !== true ||
          !Object.hasOwn(value, "result")
        )
          return fail(
            "invalid_response",
            "The backend returned an unexpected response",
          );
        return { ok: true, result: value.result };
      } catch (error) {
        // Only surface a bounded typed CLI error from the declared exit-2 path.
        const e = error as {
          code?: unknown;
          stderr?: unknown;
          stdout?: unknown;
        };
        if (e.code === 2 && e.stdout === "" && typeof e.stderr === "string") {
          try {
            const result = object(JSON.parse(e.stderr));
            const detail = object(result?.error);
            if (
              result?.ok === false &&
              detail &&
              typeof detail.code === "string" &&
              /^[a-z_]{1,64}$/.test(detail.code) &&
              typeof detail.message === "string" &&
              detail.message.length <= 512
            )
              return fail(detail.code, detail.message);
          } catch {
            /* Unexpected process response fails closed. */
          }
        }
        return fail(
          "backend_unavailable",
          "The fixture backend read did not complete",
        );
      } finally {
        busy = false;
      }
    },
  });
}
