/**
 * The sandbox refuses every permission, including the async clipboard. `host`
 * must be inside any popover that closes when focus leaves it.
 */
export function copyText(
  value: string,
  host: HTMLElement = document.body,
): boolean {
  const focused = document.activeElement;
  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  host.append(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}
