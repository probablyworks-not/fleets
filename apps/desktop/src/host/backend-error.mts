import type { Result } from "./projects-fixture.mts";
export function backendRefusal(value: unknown): Result<never> | undefined {
  if (!value || typeof value !== "object") return;
  const envelope = value as Record<string, unknown>;
  if (
    envelope.ok !== false ||
    !envelope.error ||
    typeof envelope.error !== "object"
  )
    return;
  const error = envelope.error as Record<string, unknown>;
  if (
    typeof error.code !== "string" ||
    !/^[a-z][a-z0-9_]{0,63}$/.test(error.code) ||
    typeof error.message !== "string" ||
    !error.message.trim() ||
    error.message.length > 500 ||
    Array.from(error.message).some((c) => {
      const n = c.charCodeAt(0);
      return n < 32 || (n >= 127 && n <= 159);
    })
  )
    return;
  return { ok: false, error: { code: error.code, message: error.message } };
}
