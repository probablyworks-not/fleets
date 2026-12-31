import { resolve } from "node:path";
export const coreBackendCommit = "5e8630e1ea8edacf03ba3178c0aa9638a8fbf2dc";
export function coreBackendRoot(desktop) {
  return (
    process.env.FLOCK_CORE_BACKEND || resolve(desktop, "../../../backend-core")
  );
}
