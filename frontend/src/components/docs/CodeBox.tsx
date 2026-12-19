// Code on a page: a command, a request, part of an answer. Every box of code is this one, in the
// docs, on a star list and on a key's card.
import { cn } from "cn";
import { CopyButton } from "#/components/apps/CopyButton";
import { WELL } from "#/components/ui/looks";
import { CODE_TEXT, Highlighted, type Lang } from "./highlight";

/** Code in its colors, on lines that scroll sideways, or break anywhere with `wrap`. */
export function CodeText({
  code,
  lang,
  wrap = false,
  className,
  ...props
}: React.ComponentProps<"pre"> & { code: string; lang?: Lang; wrap?: boolean }) {
  return (
    <pre
      className={cn(
        "min-w-0 overflow-x-auto font-mono text-xs leading-6",
        wrap && "break-all whitespace-pre-wrap",
        CODE_TEXT,
        className,
      )}
      {...props}
    >
      <code>{lang ? <Highlighted code={code} lang={lang} /> : code}</code>
    </pre>
  );
}

/** Code in a box of its own, with a button to copy it. */
export function CodeBox({
  code,
  lang,
  label,
  wrap,
  className,
}: {
  code: string;
  lang?: Lang;
  /** What copying it does, for the button: "Copy as curl". */
  label: string;
  wrap?: boolean;
  className?: string;
}) {
  return (
    <div className={cn(WELL, "flex min-w-0 items-start gap-2 py-2 pr-2 pl-4", className)}>
      <CodeText code={code} lang={lang} wrap={wrap} className="flex-1 py-1" />
      <CopyButton text={code} label={label} />
    </div>
  );
}
