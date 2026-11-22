import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { segment, SEGMENTS, toggle } from "#/components/apps/viewport/overlay";
import { ALL_RADIUS } from "#/server/neighborhood";
import type { MapSearch } from "./StarDetails";

/** The radii offered, the last every star in the table, and the one used when the URL names none. */
export const RADII = ["10 ly", "20 ly", "50 ly", "100 ly", ALL_RADIUS];
export const DEFAULT_RADIUS = "20 ly";

/** The radius and planet filter, as links: each choice is a new search. */
export function Filters({ q, search }: { q: string | undefined; search: MapSearch }) {
  const radius = search.radius ?? DEFAULT_RADIUS;
  const radii = RADII.includes(radius) ? RADII : [...RADII, radius];
  return (
    // One row that scrolls sideways if it must, rather than wrapping.
    <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5">
      <div className={SEGMENTS} role="group" aria-label="Radius">
        {radii.map((r) => (
          <Link
            key={r}
            to="/apps/neighborhood"
            search={{ q, radius: r === DEFAULT_RADIUS ? undefined : r, planets: search.planets }}
            aria-current={r === radius ? "true" : undefined}
            className={segment(r === radius)}
            title={
              r === ALL_RADIUS
                ? "Every star in the nearby-stars catalogs, out to about 408 light-years from the Sun"
                : undefined
            }
          >
            {r === ALL_RADIUS ? "All" : r}
          </Link>
        ))}
      </div>
      <Link
        to="/apps/neighborhood"
        search={{ q, radius: search.radius, planets: search.planets ? undefined : true }}
        aria-pressed={Boolean(search.planets)}
        aria-label="Only stars with planets"
        className={toggle(Boolean(search.planets))}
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
