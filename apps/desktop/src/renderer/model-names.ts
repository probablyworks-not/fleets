// Providers report model slugs. These turn a slug into a name and an order.

const claude = /^claude-([a-z]+)-(\d{1,2}(?:-\d{1,2})*)(?:-\d{8})?$/;
const families = ["opus", "sonnet", "haiku"];
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "claude-opus-5-6" reads "Opus 5.6". An unfamiliar slug is shown as it is. */
export function modelName(slug: string): string {
  const found = claude.exec(slug);
  if (found) return `${title(found[1]!)} ${found[2]!.replaceAll("-", ".")}`;
  const gpt = /^gpt-([\d.]+)((?:-[a-z]+)*)$/.exec(slug);
  if (gpt)
    return [`GPT-${gpt[1]}`, ...gpt[2]!.split("-").slice(1).map(title)].join(
      " ",
    );
  return slug;
}

/** Newest version first; Opus, Sonnet, Haiku within one version. */
export function newestFirst(a: string, b: string): number {
  const version = (slug: string) =>
    (claude.exec(slug)?.[2] ?? /\d[\d.]*/.exec(slug)?.[0] ?? "0")
      .split(/[-.]/)
      .map(Number);
  const [x, y] = [version(a), version(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (y[i] ?? 0) - (x[i] ?? 0);
    if (difference) return difference;
  }
  const rank = (slug: string) => {
    const at = families.indexOf(claude.exec(slug)?.[1] ?? "");
    return at < 0 ? families.length : at;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}
