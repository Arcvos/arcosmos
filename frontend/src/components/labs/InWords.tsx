// A lab's drawing in words, folded under the question: what a sighted student reads off it, for
// one who can't see it, or wants it in numbers. Each instrument writes its own (hr/InWords.tsx,
// hz/InWords.tsx); here is what they share. It gives no count and names no group a question may
// ask for: those are the instrument's facts, shown only to a step that sets `facts`.
import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { ROW_BUTTON } from "#/components/ui/looks";

/** The fold. What's in it is worked out only once it's opened. */
export function InWords({ children }: { children: () => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group border-t pt-2"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className={cn(
          ROW_BUTTON,
          "-mx-2 w-auto cursor-pointer list-none text-xs font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden",
        )}
      >
        The drawing in words
        <ChevronDownIcon className="ml-auto size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      {open && (
        <div className="flex flex-col gap-3 pt-2 text-xs leading-relaxed text-foreground/85">
          {children()}
        </div>
      )}
    </details>
  );
}

/** A small table of the drawing's: its first column heads each row. */
export function WordsTable({
  caption,
  heads,
  rows,
}: {
  caption: string;
  heads: string[];
  rows: string[][];
}) {
  return (
    <table className="w-full border-collapse text-left">
      <caption className="pb-1 text-left font-semibold">{caption}</caption>
      <thead>
        <tr>
          {heads.map((head) => (
            <th key={head} scope="col" className="border-b py-1 pr-2 align-bottom font-semibold">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([first, ...rest], row) => (
          <tr key={row}>
            <th scope="row" className="border-b py-1 pr-2 align-top font-normal">
              {first}
            </th>
            {rest.map((cell, i) => (
              <td key={i} className="border-b py-1 pr-2 align-top">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
