/** The Flock-owned local T3 server: where it is and how to talk to it. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import {
  claudeLaunchArgs,
  t3LoopbackWire,
  t3ProviderAdapter,
} from "@flock/runtime";
import type { ProviderAdapter, T3WorkflowCommand } from "@flock/runtime";
import { hostLiveness } from "./host-control.ts";
import { CliError, object, string } from "./inputs.ts";

export type NativeHost = Readonly<{
  environmentId: string;
  /** Digest of the workflow file actually installed in the server. */
  workflowDigest: string;
  /** Whether Claude is started without the person's own settings. */
  isolated: boolean;
  t3: T3WorkflowCommand;
  provider: ProviderAdapter;
}>;
export type NativeHostFactory = (stateDirectory: string) => Promise<NativeHost>;

export const serverDirectory = (state: string) =>
  join(realpathSync(state), "t3");

/** A minimal environment: native logins live under HOME; nothing else passes. */
export function t3Environment(baseDir: string): NodeJS.ProcessEnv {
  return {
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    // The provider finds its native login by user name (BUG-054).
    USER: userInfo().username,
    TMPDIR: tmpdir(),
    T3CODE_HOME: baseDir,
    DO_NOT_TRACK: "1",
    T3CODE_TELEMETRY_ENABLED: "false",
    T3CODE_TELEMETRY_TIER: "off",
    OTEL_SDK_DISABLED: "true",
  };
}

export function t3Command(baseDir: string): T3WorkflowCommand {
  return async (argv) => {
    const result = spawnSync("t3", [...argv, "--base-dir", baseDir], {
      env: t3Environment(baseDir),
      cwd: baseDir,
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    return {
      exitCode: result.status ?? 1,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };
}

/** Read back from the server's own settings file; anything unclear is false. */
export function isolationConfigured(baseDir: string): boolean {
  try {
    const settings = object(
      JSON.parse(
        readFileSync(join(baseDir, "userdata", "settings.json"), "utf8"),
      ),
    );
    const claude = object(object(settings.providerInstances).claudeAgent);
    return object(claude.config).launchArgs === claudeLaunchArgs;
  } catch {
    return false;
  }
}

export const nativeHost: NativeHostFactory = async (stateDirectory) => {
  const baseDir = serverDirectory(stateDirectory);
  const file = join(baseDir, "server.json");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || (stat.mode & 0o077) !== 0)
    throw new CliError(
      "invalid_state",
      "No Flock-owned native server is configured; start it with native-server.ts",
    );
  const liveness = hostLiveness(baseDir, new Date());
  if (liveness.state !== "ready")
    throw new CliError(
      "invalid_state",
      liveness.state === "starting"
        ? "The native host is still starting; try again shortly"
        : "The native host is not running; its old descriptor is ignored. Start it again",
    );
  const server = object(JSON.parse(readFileSync(file, "utf8")));
  const origin = string(server.origin);
  const environmentId = string(server.environmentId);
  const t3 = t3Command(baseDir);
  // A short-lived session for this local server only. Never stored or printed.
  const issued = await t3([
    "auth",
    "session",
    "issue",
    "--scope",
    "orchestration:read",
    "--scope",
    "orchestration:operate",
    "--ttl",
    "5m",
    "--token-only",
  ]);
  if (issued.exitCode !== 0)
    throw new CliError("invalid_state", "Native server session was refused");
  const bearer = issued.stdout.trim();
  return {
    environmentId,
    workflowDigest: createHash("sha256")
      .update(readFileSync(join(baseDir, "workflows", "flock-task.ts")))
      .digest("hex"),
    isolated: isolationConfigured(baseDir),
    t3,
    provider: t3ProviderAdapter(
      t3LoopbackWire(origin, { mcpBearer: bearer, rpcBearer: bearer }),
      environmentId,
    ),
  };
};
