import type { Result } from "./projects-fixture.mts";
export type Health = {
  protocol: 1;
  state: "not_configured" | "starting" | "ready" | "stale";
  instanceId: string | null;
  unsettled: {
    runs: { runKey: string; model: string }[];
    advice: { adviceKey: string }[];
  };
};
export function readHealth(value: unknown): Health | undefined {
  if (!value || typeof value !== "object") return;
  const r = value as Partial<Health>;
  if (
    r.protocol !== 1 ||
    !["not_configured", "starting", "ready", "stale"].includes(r.state ?? "")
  )
    return;
  if (
    r.state === "ready" &&
    (!r.instanceId ||
      typeof r.instanceId !== "string" ||
      r.instanceId.length > 200 ||
      !Array.isArray(r.unsettled?.runs) ||
      !Array.isArray(r.unsettled?.advice) ||
      r.unsettled.runs.length > 200 ||
      r.unsettled.advice.length > 200 ||
      r.unsettled.runs.some(
        (x) =>
          !x || typeof x.runKey !== "string" || typeof x.model !== "string",
      ) ||
      r.unsettled.advice.some((x) => !x || typeof x.adviceKey !== "string"))
  )
    return;
  return r as Health;
}
/**
 * MAC-07: closing the window keeps runs going, so on a Mac it only hides the
 * window. Quit is the one way out, and it checks the host first.
 */
export const closeHidesWindow = (
  persistent: boolean,
  quitAllowed: boolean,
  platform: string,
) => persistent && !quitAllowed && platform === "darwin";
export async function safelyQuitHost(deps: {
  status: () => Promise<Result<unknown>>;
  shutdown: (id: string, interrupt: boolean) => Promise<Result<unknown>>;
  confirm: (lines: string[]) => Promise<boolean>;
  wait: () => Promise<void>;
}): Promise<boolean> {
  const response = await deps.status();
  if (!response.ok) throw Error(response.error.message);
  const health = readHealth(response.result);
  if (!health) throw Error("Unknown host health response. Quit was cancelled.");
  if (health.state === "starting")
    throw Error(
      "The local host is still starting. Wait and try quitting again.",
    );
  if (health.state !== "ready") return true;
  const active = [
    ...health.unsettled.runs.map((r) => r.runKey + " · " + r.model),
    ...health.unsettled.advice.map((a) => "Conductor: " + a.adviceKey),
  ];
  if (active.length && !(await deps.confirm(active))) return false;
  const stopped = await deps.shutdown(health.instanceId!, active.length > 0);
  if (!stopped.ok) throw Error(stopped.error.message);
  for (let i = 0; i < 6; i++) {
    const current = await deps.status();
    if (!current.ok) throw Error(current.error.message);
    const next = readHealth(current.result);
    if (!next) throw Error("Unknown host state after shutdown.");
    if (next.state === "not_configured") return true;
    if (next.instanceId && next.instanceId !== health.instanceId)
      throw Error("Another host instance is running. It was not stopped.");
    await deps.wait();
  }
  throw Error(
    "Host shutdown is not yet confirmed. Wait and try quitting again.",
  );
}
