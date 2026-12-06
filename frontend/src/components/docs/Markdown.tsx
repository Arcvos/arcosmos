// The markdown the API's OpenAPI descriptions are written in, as React elements: paragraphs,
// flat bullet lists, inline code, bold, italics and links. That is all the descriptions use
// (checked 2026-12-05); anything else prints as written. No HTML is passed through, so
// nothing in a description can inject markup.
import { Fragment, type ReactNode } from "react";

/** A description's markdown as blocks: paragraphs and bullet lists. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className ? `markdown ${className}` : "markdown"}>
      {blocksOf(text).map((block, i) =>
        block.kind === "list" ? (
          <ul key={i} className="flex list-disc flex-col gap-2 pl-5 marker:text-nebula-soft">
            {block.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(block.text)}</p>
        ),
      )}
    </div>
  );
}

type Block = { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };

const BULLET = /^\s*[-*] +/;

/**
 * The blocks of a text: runs of lines between blank lines, a run of bullets a list. A list
 * may follow a paragraph's lines directly, as CommonMark allows; a line under a bullet that
 * isn't one continues it.
 */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  for (const run of text.trim().split(/\n\s*\n/)) {
    let paragraph: string[] = [];
    let items: string[] | null = null;
    const flush = () => {
      if (paragraph.length > 0) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
      if (items) blocks.push({ kind: "list", items });
      paragraph = [];
      items = null;
    };
    for (const line of run.split("\n")) {
      if (BULLET.test(line)) {
        if (paragraph.length > 0) flush();
        (items ??= []).push(line.replace(BULLET, ""));
      } else if (items) {
        items[items.length - 1] += ` ${line.trim()}`;
      } else {
        paragraph.push(line.trim());
      }
    }
    flush();
  }
  return blocks;
}

/**
 * A line's inline markdown: code spans first, since they may hold `*`, then links, bold
 * and italics in what's left.
 */
export function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index;
    if (at > last) parts.push(text.slice(last, at));
    const [, code, label, href, bold, italic] = match;
    const key = parts.length;
    if (code !== undefined) {
      // Styled by the `markdown` utility (styles.css), once for every span.
      parts.push(<code key={key}>{code}</code>);
    } else if (label !== undefined && href !== undefined) {
      parts.push(
        <a
          key={key}
          href={safeHref(href)}
          className="text-nebula-soft underline decoration-nebula-soft/40 underline-offset-3 transition-colors hover:text-foreground hover:decoration-foreground/60"
        >
          {inline(label)}
        </a>,
      );
    } else if (bold !== undefined) {
      parts.push(
        <strong key={key} className="font-medium text-foreground">
          {inline(bold)}
        </strong>,
      );
    } else if (italic !== undefined) {
      parts.push(<em key={key}>{inline(italic)}</em>);
    }
    last = at + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}

/** A link's target, only over http(s) or within the site: never a `javascript:` URL. */
function safeHref(href: string) {
  return /^(https?:\/\/|\/|#)/.test(href) ? href : "#";
}
