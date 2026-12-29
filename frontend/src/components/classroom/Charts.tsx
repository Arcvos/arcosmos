// The charts of a question's answers: a bar for each answer, and a class's guesses as a
// histogram. Every count is written beside its bar, so each reads without its color. Purple is
// right, orange is wrong, and a right answer is ticked too.
import { useState } from "react";
import { CheckIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "#/components/ui/button";
import { FINE_PRINT, Sourced } from "#/components/ui/facts";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { count, percent } from "./format";
import { edgeText, placeIn, type AnswerRow, type Histogram } from "./tally";

/** A long list, its first few until the rest are asked for. */
export function useShortened<T>(items: T[], first: number) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, first);
  const more =
    items.length > first ? (
      <Button size="sm" className="self-start" onClick={() => setAll(!all)}>
        {all ? `Show the first ${first}` : `Show all ${items.length}`}
      </Button>
    ) : null;
  return { shown, more };
}

/** An answer's examples, as given: "Pollux (5), Arcturus (3)". */
function Examples({ of }: { of: AnswerRow["examples"] }) {
  const most = of.slice(0, 4);
  if (most.length === 0) return null;
  const rest = of.length - most.length;
  return (
    <span className={cn(FINE_PRINT, "block wrap-break-word")}>
      {most.map((e) => (e.count > 1 ? `${e.answer} (${e.count})` : e.answer)).join(", ")}
      {rest > 0 && `, and ${rest} more`}
    </span>
  );
}

/** A bar for each answer, as long as its share of those who answered. */
export function AnswerBars({ rows, total }: { rows: AnswerRow[]; total: number }) {
  const { shown, more } = useShortened(rows, 8);
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {shown.map((row) => (
          <li key={`${row.right} ${row.label}`} className="flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-4 text-md">
              <span className="min-w-0">
                <span className={cn("wrap-break-word", row.right && "font-semibold")}>
                  {row.right && (
                    <CheckIcon
                      aria-label="Right:"
                      className="mr-2 inline size-4 align-[-0.15em] text-nebula-soft"
                    />
                  )}
                  {row.label}
                </span>
                <Examples of={row.examples} />
              </span>
              <span className="font-semibold tabular-nums">
                <Sourced source={`${percent(row.count, total)} of the ${total} who answered`}>
                  {row.count}
                </Sourced>
              </span>
            </div>
            <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-muted">
              {row.count > 0 && (
                <div
                  className={cn("h-full rounded-full", row.right ? "bg-nebula-soft" : "bg-warm")}
                  style={{ width: `${(100 * row.count) / Math.max(1, total)}%` }}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      {more}
    </div>
  );
}

/** The plot's height, and the part of it the tallest bar takes: the rest is for the data's label. */
const BARS = "h-44";

/**
 * A class's guesses: how many fell in each range, and where the data's own number is among
 * them, as a line with its name.
 */
export function Guesses({
  of,
  unit,
  actual,
}: {
  of: Histogram;
  unit: string;
  /** The data's number, and as text with its unit. */
  actual: { value: number; text: string } | null;
}) {
  const { edges, counts } = of;
  const tallest = Math.max(...counts);
  const at = actual ? placeIn(of, actual.value) : 0;
  const between = (i: number) => `${edgeText(edges[i])} to ${edgeText(edges[i + 1])}`;
  return (
    <div className="px-2">
      {actual && (
        <div className="relative h-12">
          <p
            className={cn(
              "absolute bottom-2 flex flex-col text-sm leading-snug whitespace-nowrap",
              // On the line's roomier side, so it stays in the card.
              at > 0.5 ? "items-end pr-2.5" : "pl-2.5",
            )}
            style={at > 0.5 ? { right: `${100 * (1 - at)}%` } : { left: `${100 * at}%` }}
          >
            <span className="font-semibold">{actual.text}</span>
            <span className="text-xs text-muted-foreground">from the data</span>
          </p>
          <Line at={at} />
        </div>
      )}
      <div className={cn("relative flex items-stretch gap-0.5 border-b border-input", BARS)}>
        {counts.map((n, i) => (
          <Tooltip key={edges[i]}>
            <TooltipTrigger asChild>
              <div
                tabIndex={0}
                role="img"
                aria-label={`${count(n, "guess", "guesses")} from ${between(i)}`}
                className="group relative flex min-w-0 flex-1 flex-col items-center justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {/* Over the data's line, which would cross it. */}
                {n > 0 && (
                  <span className="relative z-10 mb-0.5 bg-card px-1 text-xs tabular-nums">
                    {n}
                  </span>
                )}
                <span
                  className="w-full rounded-t-sm bg-nebula transition-colors group-hover:bg-nebula-soft group-focus-visible:bg-nebula-soft"
                  style={{ height: `${(84 * n) / Math.max(1, tallest)}%` }}
                />
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <span>
                <span className="font-semibold">{count(n, "guess", "guesses")}</span>, {between(i)}
                {unit === "%" ? "%" : ` ${unit}`}
              </span>
            </TooltipContent>
          </Tooltip>
        ))}
        {actual && <Line at={at} />}
      </div>
      <div aria-hidden="true" className="relative h-7 text-2xs text-muted-foreground tabular-nums">
        {edges.map((edge, i) => (
          <span
            key={edge}
            className="absolute top-2 -translate-x-1/2"
            style={{ left: `${(100 * i) / (edges.length - 1)}%` }}
          >
            {edgeText(edge)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The data's line, down the plot. */
function Line({ at }: { at: number }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white"
      style={{ left: `${100 * at}%` }}
    />
  );
}
