import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import type { MapSearch } from "./StarDetails";

/** The radii offered, and the one used when the URL names none. */
export const RADII = ["10 ly", "20 ly", "50 ly", "100 ly"];
export const DEFAULT_RADIUS = "20 ly";

/** The radius and planet filter, as links: each choice is a new search. */
export function Filters({ q, search }: { q: string | undefined; search: MapSearch }) {
  const radius = search.radius ?? DEFAULT_RADIUS;
  const radii = RADII.includes(radius) ? RADII : [...RADII, radius];
  const pill =
    "inline-flex h-7 shrink-0 items-center rounded-full border px-2.5 text-xs transition-colors sm:px-3 sm:text-[13px]";
  const on = "border-nebula/70 bg-nebula/25 text-foreground";
  const off =
    "border-border bg-background/40 text-foreground/75 hover:border-nebula/60 hover:text-foreground";
  return (
    // One row that scrolls sideways if it must, rather than wrapping.
    <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
      <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Radius">
        {radii.map((r) => (
          <Link
            key={r}
            to="/apps/neighborhood"
            search={{ q, radius: r === DEFAULT_RADIUS ? undefined : r, planets: search.planets }}
            aria-current={r === radius ? "true" : undefined}
            className={cn(pill, r === radius ? on : off)}
          >
            {r}
          </Link>
        ))}
      </div>
      <span className="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
      <Link
        to="/apps/neighborhood"
        search={{ q, radius: search.radius, planets: search.planets ? undefined : true }}
        aria-pressed={Boolean(search.planets)}
        aria-label="Only stars with planets"
        className={cn(pill, "gap-1.5", search.planets ? on : off)}
      >
        <span
          className={cn(
            "size-2 rounded-full border",
            search.planets ? "border-nebula-soft bg-nebula-soft" : "border-muted-foreground",
          )}
        />
        {/* Short on a phone, so the row fits without scrolling. */}
        <span className="sm:hidden">Planets</span>
        <span className="hidden sm:inline">With planets</span>
      </Link>
    </div>
  );
}
