// Text a person is typing, kept for as long as the window is open. A form that
// is closed by a tab change or a side pane gets its text back when reopened.
// Consent boxes are deliberately not kept: consent is given again each time.
import { useState } from "react";

const kept = new Map<string, string>();

export function useKept(key: string, initial = "") {
  const [state, setState] = useState(() => ({
    key,
    value: kept.get(key) ?? initial,
  }));
  // The form stays mounted when its subject changes, such as another task.
  const value = state.key === key ? state.value : (kept.get(key) ?? initial);
  if (state.key !== key) setState({ key, value });
  return [
    value,
    (next: string) => {
      if (next === initial) kept.delete(key);
      else kept.set(key, next);
      setState({ key, value: next });
    },
  ] as const;
}
