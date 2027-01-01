// CMP-28 Markdown. Agent writing is untrusted: it becomes React text nodes
// only. No HTML is interpreted, no image is loaded and nothing navigates.
import { memo } from "react";
import type { ReactNode } from "react";
import "../markdown.css";

/** Nesting past this depth stays as plain text. */
const deepest = 6;

// One alternative per inline form, tried left to right across the string. The
// lookarounds keep globs (src/**/*.ts) and snake_case names as written.
const inline = new RegExp(
  [
    /\\([\\`*_{}[\]()#+\-.!|>~])/, // 1 escaped character
    /(?<!`)(`+)(?!`)([\s\S]*?[^`])\2(?!`)/, // 2 fence, 3 code
    /!?\[([^\]\n]*)\]\(([^()\s]*(?:\([^()\s]*\))?[^()\s]*)(?:\s+"[^"\n]*")?\)/, // 4 label, 5 target
    /(?<![\w*/])\*\*(?![\s*/])([\s\S]+?)(?<![\s/])\*\*(?![*/])/, // 6 bold
    /~~(?!\s)([^~\n]+?)(?<!\s)~~/, // 7 struck
    /(?<![\w*/\\])\*(?![\s*])([^*\n]+?)(?<![\s/*])\*(?![\w*/])/, // 8 italic
    /(?<!\w)_(?![\s_])([^_\n]+?)(?<![\s_])_(?!\w)/, // 9 italic
  ]
    .map((form) => form.source)
    .join("|"),
  "g",
);

function spans(source: string, depth = 0): ReactNode[] {
  if (depth >= deepest) return [source];
  const out: ReactNode[] = [];
  let from = 0;
  for (const m of source.matchAll(inline)) {
    if (m.index > from) out.push(source.slice(from, m.index));
    from = m.index + m[0].length;
    const key = m.index;
    if (m[1] !== undefined) out.push(m[1]);
    else if (m[3] !== undefined)
      out.push(<code key={key}>{m[3].replace(/^ (.*) $/s, "$1")}</code>);
    else if (m[5] !== undefined) {
      const label = m[4] || m[5];
      out.push(
        /^(https?|mailto):/i.test(m[5]) ? (
          <span key={key} className="md-link" title={m[5]}>
            {spans(label, depth + 1)}
          </span>
        ) : (
          <code key={key} title={m[5]}>
            {label}
          </code>
        ),
      );
    } else if (m[6] !== undefined)
      out.push(<strong key={key}>{spans(m[6], depth + 1)}</strong>);
    else if (m[7] !== undefined)
      out.push(<del key={key}>{spans(m[7], depth + 1)}</del>);
    else out.push(<em key={key}>{spans(m[8] ?? m[9]!, depth + 1)}</em>);
  }
  if (from < source.length) out.push(source.slice(from));
  return out;
}

const fence = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const heading = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const rule = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const quote = /^ {0,3}>\s?/;
const item = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+|$)(.*)$/;
const divider = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const indent = (line: string) => line.length - line.trimStart().length;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));

const tableAt = (lines: string[], i: number) =>
  lines[i]!.includes("|") &&
  (lines[i + 1] ?? "").includes("|") &&
  divider.test(lines[i + 1] ?? "");

/** Whether this line ends the paragraph above it. */
function opens(lines: string[], i: number): boolean {
  const line = lines[i]!;
  if (fence.test(line) || heading.test(line) || rule.test(line)) return true;
  if (quote.test(line) || tableAt(lines, i)) return true;
  // As in CommonMark, only a list starting at 1 may interrupt a sentence.
  const list = item.exec(line);
  return !!list && !!list[3] && /^([-*+]|1[.)])$/.test(list[2]!);
}

function blocks(lines: string[], depth = 0): ReactNode[] {
  if (depth >= deepest) return [<p key="deep">{lines.join("\n")}</p>];
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const key = i;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const code = fence.exec(line);
    if (code) {
      const close = new RegExp(
        `^ {0,3}${code[1]![0]}{${code[1]!.length},}\\s*$`,
      );
      const pad = indent(line);
      const body: string[] = [];
      for (i += 1; i < lines.length && !close.test(lines[i]!); i += 1)
        body.push(lines[i]!.slice(Math.min(pad, indent(lines[i]!))));
      i += 1;
      out.push(
        <pre
          key={key}
          tabIndex={0}
          aria-label={code[2] ? `${code[2]} code` : "Code"}
        >
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const title = heading.exec(line);
    if (title) {
      // The page already owns h1 and h2.
      const Tag = (["h3", "h4", "h5"] as const)[
        Math.min(title[1]!.length, 3) - 1
      ]!;
      out.push(<Tag key={key}>{spans(title[2]!)}</Tag>);
      i += 1;
      continue;
    }
    if (rule.test(line)) {
      out.push(<hr key={key} />);
      i += 1;
      continue;
    }
    if (quote.test(line)) {
      const body: string[] = [];
      for (; i < lines.length && quote.test(lines[i]!); i += 1)
        body.push(lines[i]!.replace(quote, ""));
      out.push(<blockquote key={key}>{blocks(body, depth + 1)}</blockquote>);
      continue;
    }
    if (tableAt(lines, i)) {
      const head = cells(line);
      const body: string[][] = [];
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i += 1)
        body.push(cells(lines[i]!));
      out.push(
        <div className="md-table" key={key} tabIndex={0}>
          <table>
            <thead>
              <tr>
                {head.map((cell, c) => (
                  <th key={c}>{spans(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, r) => (
                <tr key={r}>
                  {head.map((_, c) => (
                    <td key={c}>{spans(row[c] ?? "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const first = item.exec(line);
    if (first) {
      const level = first[1]!.length;
      const ordered = /\d/.test(first[2]!);
      const items: string[][] = [];
      let loose = false;
      while (i < lines.length) {
        const next = item.exec(lines[i]!);
        if (next && next[1]!.length === level) {
          if (/\d/.test(next[2]!) !== ordered) break;
          items.push([next[3]!]);
          i += 1;
          continue;
        }
        if (!lines[i]!.trim()) {
          // A blank line stays in the list only when the list carries on.
          let after = i + 1;
          while (after < lines.length && !lines[after]!.trim()) after += 1;
          const more = lines[after];
          if (more === undefined) break;
          const sibling = item.exec(more);
          if (
            !(indent(more) > level) &&
            !(sibling && sibling[1]!.length === level)
          )
            break;
          if (sibling && sibling[1]!.length === level) loose = true;
          items.at(-1)!.push("");
          i += 1;
          continue;
        }
        if (indent(lines[i]!) <= level && opens(lines, i)) break;
        if (next && next[1]!.length < level) break;
        items.at(-1)!.push(lines[i]!);
        i += 1;
      }
      const rows = items.map(([head, ...rest], n) => {
        const filled = rest.filter((l) => l.trim());
        const pad = filled.length ? Math.min(...filled.map(indent)) : 0;
        const inner = blocks(
          [head!, ...rest.map((l) => l.slice(pad))],
          depth + 1,
        );
        return <li key={n}>{inner}</li>;
      });
      const List = ordered ? "ol" : "ul";
      out.push(
        <List
          key={key}
          className={loose ? "md-loose" : undefined}
          start={ordered ? parseInt(first[2]!, 10) : undefined}
        >
          {rows}
        </List>,
      );
      continue;
    }
    const words = [line];
    for (i += 1; i < lines.length && lines[i]!.trim(); i += 1) {
      if (opens(lines, i)) break;
      words.push(lines[i]!);
    }
    out.push(<p key={key}>{spans(words.map((w) => w.trim()).join("\n"))}</p>);
  }
  return out;
}

/** A whole reply or document: headings, lists, tables, code and quotes. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      {blocks(text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"))}
    </div>
  );
});

/** One line that already has its own element: bold, code and the like. */
export function Inline({ text }: { text: string }) {
  return <span className="md-inline">{spans(text)}</span>;
}
