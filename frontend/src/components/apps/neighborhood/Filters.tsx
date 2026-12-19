import { Link } from "@tanstack/react-router";
import { segment, SEGMENTS, toggle, ToggleDot } from "#/components/ui/controls";
import { GroupLabel } from "#/components/ui/facts";
import { ALL_RADIUS } from "#/server/neighborhood";

/** The search the map came from, so links can center it elsewhere and keep the rest. */
export interface MapSearch {
  radius: string | undefined;
  planets: boolean | undefined;
}

/** The radii offered, the last every star in the table, and the one used when the URL names none. */
export const RADII = ["10 ly", "20 ly", "50 ly", "100 ly", ALL_RADIUS];
export const DEFAULT_RADIUS = "20 ly";

/** The radius and planet filter, as links: each choice is a new search. */
export function Filters({ q, search }: { q: string | undefined; search: MapSearch }) {
  const radius = search.radius ?? DEFAULT_RADIUS;
  const radii = RADII.includes(radius) ? RADII : [...RADII, radius];
  return (
    <div className="flex min-w-0 flex-col gap-3 sm:max-w-md">
      <div className="flex min-w-0 flex-col gap-2">
        <GroupLabel>How far around it</GroupLabel>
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
      </div>
      <Link
        to="/apps/neighborhood"
        search={{ q, radius: search.radius, planets: search.planets ? undefined : true }}
        aria-pressed={Boolean(search.planets)}
        className={`${toggle(Boolean(search.planets))} self-start`}
      >
        <ToggleDot on={Boolean(search.planets)} />
        Only stars with planets
      </Link>
    </div>
  );
}
