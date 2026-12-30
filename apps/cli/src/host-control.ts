/**
 * Who owns the local native host, and whether it is alive.
 *
 * A descriptor left on disk proves nothing, and a PID in it may by now belong to
 * an unrelated process, so nothing here ever signals a PID. The running host
 * proves it is alive by refreshing a heartbeat, and stops only when asked by its
 * own instance ID through a request file that it reads itself.
 */
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const hostHeartbeatMs = 1000;
/** A host silent for this long is not running. */
export const hostStaleMs = 10_000;

export type HostHeartbeat = Readonly<{
  instanceId: string;
  phase: "starting" | "ready";
  startedAt: string;
  at: string;
}>;

export type HostLiveness =
  | Readonly<{ state: "not_configured" }>
  /** A descriptor or heartbeat remains, and nothing is refreshing it. */
  | Readonly<{ state: "stale"; instanceId: string | null; at: string | null }>
  | Readonly<{
      state: "starting" | "ready";
      instanceId: string;
      startedAt: string;
      at: string;
    }>;

const heartbeatFile = (base: string) => join(base, "heartbeat.json");
const requestFile = (base: string) => join(base, "shutdown.request");

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    if (!lstatSync(path).isFile()) return undefined;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Replace the file whole, so a reader never sees half a heartbeat. */
function replace(path: string, value: object): void {
  const temporary = `${path}.${randomUUID()}`;
  writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  renameSync(temporary, path);
}

export function writeHeartbeat(base: string, beat: HostHeartbeat): void {
  replace(heartbeatFile(base), beat);
}

export function hostLiveness(base: string, now: Date): HostLiveness {
  const beat = readJson(heartbeatFile(base));
  const described = lstatSync(join(base, "server.json"), {
    throwIfNoEntry: false,
  });
  if (!beat)
    return described
      ? { state: "stale", instanceId: null, at: null }
      : { state: "not_configured" };
  const { instanceId, phase, startedAt, at } = beat;
  if (
    typeof instanceId !== "string" ||
    typeof startedAt !== "string" ||
    typeof at !== "string" ||
    (phase !== "starting" && phase !== "ready")
  )
    return { state: "stale", instanceId: null, at: null };
  const age = now.getTime() - Date.parse(at);
  if (!(age < hostStaleMs)) return { state: "stale", instanceId, at };
  return { state: phase, instanceId, startedAt, at };
}

export function requestShutdown(base: string, instanceId: string): void {
  replace(requestFile(base), { instanceId });
}

/** True only when the pending request names this very instance. */
export function shutdownRequested(base: string, instanceId: string): boolean {
  return readJson(requestFile(base))?.instanceId === instanceId;
}

export function clearHostFiles(base: string): void {
  for (const path of [
    join(base, "server.json"),
    heartbeatFile(base),
    requestFile(base),
  ])
    rmSync(path, { force: true });
}
