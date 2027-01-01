import {
  AcceptanceError,
  AgentError,
  ArtifactError,
  JournalError,
  MemoryError,
  PlanError,
  ProjectError,
  SeshError,
  SpecError,
} from "@flock/domain";
import { BuildError, WorktreeError } from "@flock/integrations";
import {
  AttemptError,
  ConductorError,
  PolicyError,
  ProviderError,
  RecoveryError,
  SchedulerError,
  SignalError,
} from "@flock/runtime";
import { openStore, schemaVersion } from "@flock/store";
import { commands, dispatch } from "./commands.ts";
import { boundedMessage, choice, CliError, object } from "./inputs.ts";
import { statePaths } from "./state.ts";

async function main(argv: string[]): Promise<unknown> {
  if (argv.length === 1 && argv[0] === "--help") {
    return {
      usage: "flock <state-directory> <command> [json-object]",
      commands,
    };
  }
  if (argv.length < 2 || argv.length > 3) {
    throw new CliError(
      "invalid_input",
      "Expected state directory, command and optional JSON object",
    );
  }
  const [directory, name, payload] = argv;
  const command = choice(name, commands);
  let decoded: unknown = {};
  try {
    if (payload !== undefined) decoded = JSON.parse(payload);
  } catch {
    throw new CliError("invalid_input", "Invalid JSON request");
  }
  const input = object(decoded);
  const uid = process.getuid?.();
  if (uid === undefined)
    throw new CliError(
      "invalid_state_path",
      "This local CLI requires a POSIX user identity",
    );
  process.umask(0o077);
  const paths = statePaths(directory, uid, command === "init");
  using db = openStore(paths.db);
  return command === "init"
    ? { schemaVersion }
    : await dispatch(
        db,
        paths.objects,
        paths.memoryObjects,
        `local:${uid}`,
        command,
        input,
      );
}

try {
  const result = await main(process.argv.slice(2));
  process.stdout.write(JSON.stringify({ ok: true, result }) + "\n");
} catch (error) {
  const known =
    error instanceof CliError ||
    error instanceof AgentError ||
    error instanceof ProjectError ||
    error instanceof SeshError ||
    error instanceof PlanError ||
    error instanceof ArtifactError ||
    error instanceof AcceptanceError ||
    error instanceof MemoryError ||
    error instanceof SpecError ||
    error instanceof JournalError ||
    error instanceof ConductorError ||
    // B5-09 validates through ProviderError. Without this a refused usage
    // report would surface as an opaque internal_error with exit 1, hiding a
    // caller's own malformed input behind a crash.
    error instanceof ProviderError ||
    error instanceof SchedulerError ||
    error instanceof AttemptError ||
    error instanceof PolicyError ||
    error instanceof SignalError ||
    error instanceof WorktreeError ||
    // BUG-090: candidate capture refuses a checkout through BuildError, and
    // recovery refuses an unsettled workspace through RecoveryError. Without
    // these, a reason the caller can act on ("no commit yet") reached the
    // desktop as "Local CLI operation failed", with exit 1 claiming a crash.
    error instanceof BuildError ||
    error instanceof RecoveryError;
  process.stderr.write(
    JSON.stringify({
      ok: false,
      // Bounded plain text: a client may show it as it is.
      error: known
        ? { code: error.code, message: boundedMessage(error.message) }
        : {
            code: "internal_error",
            message: "Local CLI operation failed",
          },
    }) + "\n",
  );
  process.exitCode = known ? 2 : 1;
}
