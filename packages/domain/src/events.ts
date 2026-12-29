export type CommandMetadata = Readonly<{
  projectId: string;
  idempotencyKey: string;
  actor: string;
  correlationId: string;
}>;

export type SeshCommand = CommandMetadata &
  (
    | Readonly<{ type: "sesh.register"; title: string }>
    | Readonly<{
        type: "sesh.cancel" | "sesh.reopen";
        seshId: string;
        expectedVersion: number;
      }>
  );

export type SeshEvent = Readonly<{
  id: string;
  sequence: number;
  schemaVersion: 1;
  type: "sesh.registered" | "sesh.canceled" | "sesh.reopened";
  projectId: string;
  seshId: string;
  seshVersion: number;
  status: "draft" | "canceled";
  actor: string;
  correlationId: string;
  causationKey: string;
  createdAt: string;
}>;

export type SeshProjection = Readonly<
  Pick<
    SeshEvent,
    "projectId" | "seshId" | "seshVersion" | "status" | "sequence" | "createdAt"
  >
>;

export class JournalError extends Error {
  readonly code: "invalid_input" | "idempotency_conflict" | "not_found";

  constructor(code: JournalError["code"], message: string) {
    super(message);
    this.name = "JournalError";
    this.code = code;
  }
}

function metadata(value: string): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 256 ||
    /\p{Cc}/u.test(value)
  ) {
    throw new JournalError(
      "invalid_input",
      "Expected nonblank command metadata of at most 256 characters",
    );
  }
  return value;
}

export function normalizeSeshCommand(command: SeshCommand): SeshCommand {
  if (!command || typeof command !== "object")
    throw new JournalError("invalid_input", "Expected a command");
  const common = {
    projectId: metadata(command.projectId),
    idempotencyKey: metadata(command.idempotencyKey),
    actor: metadata(command.actor),
    correlationId: metadata(command.correlationId),
  };
  switch (command.type) {
    case "sesh.register":
      if (
        typeof command.title !== "string" ||
        !command.title.trim() ||
        command.title.length > 4096
      ) {
        throw new JournalError(
          "invalid_input",
          "Expected a nonblank title of at most 4096 characters",
        );
      }
      return { ...common, type: command.type, title: command.title };
    case "sesh.cancel":
    case "sesh.reopen":
      if (
        !Number.isSafeInteger(command.expectedVersion) ||
        command.expectedVersion < 1
      ) {
        throw new JournalError(
          "invalid_input",
          "Expected a positive safe Sesh version",
        );
      }
      return {
        ...common,
        type: command.type,
        seshId: metadata(command.seshId),
        expectedVersion: command.expectedVersion,
      };
    default:
      throw new JournalError("invalid_input", "Unknown Sesh command");
  }
}

export function eventPage(afterSequence: number, limit: number): void {
  if (
    !Number.isSafeInteger(afterSequence) ||
    afterSequence < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new JournalError(
      "invalid_input",
      "Invalid event cursor or page size",
    );
  }
}
