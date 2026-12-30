// Keep the trusted host's one-in-flight guard. Renderer navigation serializes
// requests; superseded queued reads never start and stale results never apply.
export function createSerialQueue() {
  let tail: Promise<void> = Promise.resolve();
  function run<T>(action: () => Promise<T>): Promise<T> {
    const result = tail.then(action);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  return {
    run,
    latest<T>(
      current: () => boolean,
      action: () => Promise<T>,
    ): Promise<T | undefined> {
      return run(async () => {
        if (!current()) return undefined;
        const result = await action();
        return current() ? result : undefined;
      });
    },
  };
}
export function isConfirmShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat"
  >,
): boolean {
  return (
    event.key === "Enter" &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    !event.repeat
  );
}
// Chromium's drag entry metadata identifies ordinary files without reading a
// path or file contents. Unknown types still go through guarded host validation.
export function folderDropError(
  count: number,
  isFile: boolean,
): string | undefined {
  if (count !== 1) return "Choose one fixture repository.";
  if (isFile) return "Drop a folder.";
}
