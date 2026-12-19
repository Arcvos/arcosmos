import { useState } from "react";
import { cn } from "cn";
import { WELL } from "#/components/ui/looks";
import { formatCount, formatDay, formatDayLong } from "./format";

interface Day {
  /** A UTC date, `YYYY-MM-DD`. */
  date: string;
  requests: number;
}

/** The smallest 1, 2 or 5 times a power of ten at or above `value`: the axis's top. */
function niceMax(value: number) {
  if (value <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((m) => m * power).find((m) => m >= value)!;
}

/** Where a column's center sits across the plot, as a CSS percentage. */
const center = (index: number, count: number) => `${((index + 0.5) / count) * 100}%`;

/** Keeps a label at the plot's edge inside it, instead of centered past the edge. */
function edgeShift(index: number, count: number) {
  if (index < 3) return "translate-x-0";
  if (index > count - 4) return "-translate-x-full";
  return "-translate-x-1/2";
}

/**
 * Requests per day, as bars on one baseline. A single series, so no legend: the heading
 * names it. Hovering a day, or stepping through days with the arrow keys, shows its count;
 * every count is also in the table below the chart.
 */
export function DailyRequestsChart({ days }: { days: Day[] }) {
  const [active, setActive] = useState<number | null>(null);
  const top = niceMax(Math.max(0, ...days.map((d) => d.requests)));
  const ticks = top % 2 === 0 ? [top, top / 2, 0] : [top, 0];
  const labelled = [0, Math.floor((days.length - 1) / 2), days.length - 1];
  const shown = active === null ? null : days[active];

  function onKeyDown(event: React.KeyboardEvent) {
    const last = days.length - 1;
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    let next: number | null = null;
    if (event.key in step) next = Math.min(last, Math.max(0, (active ?? last) + step[event.key]));
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        {/* The axis: recessive labels at the gridlines. */}
        <div className="relative h-44 w-10" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2 text-2xs text-muted-foreground tabular-nums"
              style={{ top: `${(1 - tick / top) * 100}%` }}
            >
              {formatCount(tick)}
            </span>
          ))}
        </div>

        <div
          role="group"
          tabIndex={0}
          aria-label={`Requests per day, ${formatDay(days[0].date)} to ${formatDay(days.at(-1)!.date)}. Use the arrow keys to read each day.`}
          onKeyDown={onKeyDown}
          onFocus={() => setActive((a) => a ?? days.length - 1)}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
          className="relative h-44 rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {ticks.map((tick) => (
            <div
              key={tick}
              aria-hidden="true"
              className={cn("absolute inset-x-0 h-px", tick === 0 ? "bg-border" : "bg-border/50")}
              style={{ top: `${(1 - tick / top) * 100}%` }}
            />
          ))}

          <div className="absolute inset-0 flex items-end gap-[2px]">
            {days.map((day, i) => (
              <div
                key={day.date}
                onPointerEnter={() => setActive(i)}
                className="flex h-full flex-1 items-end justify-center"
              >
                {day.requests > 0 && (
                  <div
                    className={cn(
                      "w-full max-w-6 rounded-t-sm transition-colors",
                      i === active ? "bg-nebula-soft" : "bg-nebula",
                    )}
                    // At least 2px, so a day with a few requests among many still shows.
                    style={{ height: `max(2px, ${(day.requests / top) * 100}%)` }}
                  />
                )}
              </div>
            ))}
          </div>

          {shown && active !== null && (
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg",
                edgeShift(active, days.length),
              )}
              style={{ left: center(active, days.length) }}
            >
              <span className="font-semibold text-foreground tabular-nums">
                {formatCount(shown.requests)}
              </span>{" "}
              <span className="text-muted-foreground">
                {shown.requests === 1 ? "request" : "requests"} · {formatDayLong(shown.date)}
              </span>
            </div>
          )}
          <p className="sr-only" aria-live="polite">
            {shown ? `${formatDayLong(shown.date)}: ${formatCount(shown.requests)} requests` : ""}
          </p>
        </div>

        <div />
        <div className="relative h-5" aria-hidden="true">
          {labelled.map((i) => (
            <span
              key={i}
              className={cn(
                "absolute top-1.5 text-2xs whitespace-nowrap text-muted-foreground",
                edgeShift(i, days.length),
              )}
              style={{ left: center(i, days.length) }}
            >
              {formatDay(days[i].date)}
            </span>
          ))}
        </div>
      </div>

      <details className="group text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          Show as a table
        </summary>
        <div className={cn(WELL, "mt-2 max-h-64 overflow-y-auto")}>
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card">
              <tr className="text-left text-muted-foreground">
                <th className="px-4 py-2 font-semibold">Day (UTC)</th>
                <th className="px-4 py-2 text-right font-semibold">Requests</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((day) => (
                <tr key={day.date} className="border-t">
                  <td className="px-4 py-1.5">{formatDayLong(day.date)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">
                    {formatCount(day.requests)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
