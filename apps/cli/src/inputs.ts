export class CliError extends Error {
  readonly code:
    | "invalid_input"
    | "idempotency_conflict"
    | "invalid_state_path"
    | "not_found"
    | "stale_revision"
    | "needs_approval"
    | "invalid_state";

  constructor(code: CliError["code"], message: string) {
    super(message);
    this.name = "CliError";
    this.code = code;
  }
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CliError("invalid_input", "Expected a JSON object");
  }
  return Object.fromEntries(Object.entries(value));
}

export function string(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    throw new CliError("invalid_input", "Expected nonblank text");
  }
  return value;
}

export function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new CliError("invalid_input", "Expected a nonnegative safe integer");
  }
  return value;
}

export function boolean(value: unknown): boolean {
  if (typeof value !== "boolean")
    throw new CliError("invalid_input", "Expected a boolean");
  return value;
}

export function array<T>(value: unknown, item: (value: unknown) => T): T[] {
  if (!Array.isArray(value))
    throw new CliError("invalid_input", "Expected an array");
  return value.map(item);
}

export function choice<T extends string>(
  value: unknown,
  choices: readonly T[],
): T {
  const found = choices.find((candidate) => candidate === value);
  if (found === undefined)
    throw new CliError(
      "invalid_input",
      `Expected one of: ${choices.join(", ")}`,
    );
  return found;
}

/** At most 500 characters of plain text, with no control characters. */
export function boundedMessage(value: string): string {
  return value.replace(/\p{Cc}+/gu, " ").slice(0, 500);
}
