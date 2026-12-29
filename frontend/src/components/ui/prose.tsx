// What a page's text is made of, beyond its paragraphs: links, lists, code, a remark set off
// from the rest. The same in the docs, on a source's page and in the privacy policy.
import { ArrowUpRightIcon } from "lucide-react";
import { cn } from "cn";
import { LINK } from "./looks";

/** A column of text: its paragraphs, lists and notes. */
export const PROSE = "flex flex-col gap-4 text-base leading-relaxed text-foreground/85";

/** A name, a path or a value in a line of text. */
export function Code({ children }: { children: React.ReactNode }) {
  return <code className="code">{children}</code>;
}

/** Its links are underlined, as a paragraph's are (LINK). */
const LINKS = "[&_a]:underline [&_a]:decoration-nebula-soft/60";

/** A list in a text, numbered when the order is what it says (a ranking, steps). */
export function List({ children, ordered }: { children: React.ReactNode; ordered?: boolean }) {
  return ordered ? (
    <ol className={cn("flex list-decimal flex-col gap-2 pl-5 marker:text-muted-foreground", LINKS)}>
      {children}
    </ol>
  ) : (
    <ul className={cn("flex list-disc flex-col gap-2 pl-5 marker:text-muted-foreground", LINKS)}>
      {children}
    </ul>
  );
}

/** A link to another site, which opens in a new tab and says so with an arrow. */
export function ExternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(LINK, "inline-flex items-center gap-1", className)}
    >
      {children}
      <ArrowUpRightIcon className="size-3.5 shrink-0" />
    </a>
  );
}

/** A remark set off from the text: a caveat, what to do instead, words to quote. */
export function Note({
  as: Element = "aside",
  children,
}: {
  as?: "aside" | "blockquote";
  children: React.ReactNode;
}) {
  return (
    <Element className="rounded-r-lg border-l-2 border-nebula bg-muted px-4 py-3 text-sm leading-relaxed wrap-break-word text-foreground/85">
      {children}
    </Element>
  );
}
