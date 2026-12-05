// A constellation's stars as the API resolved them, and the browser's copy of each: the
// carousel draws a figure's neighbors as well as the one shown, so it asks for several.
import { viewConstellation } from "#/server/constellations";
import type { SkyPoint } from "./chart";
import type { Figure } from "./figures";
import { starLabel } from "./names";

export type ConstellationData = Awaited<ReturnType<typeof viewConstellation>>;
type ResolveBody = Extract<ConstellationData["body"], { data: unknown }>;
export type ResolvedEntry = Extract<ResolveBody["data"][number], { status: "resolved" }>;

/** A star of a figure as the API resolved it: where it is, and the name drawn beside it. */
export interface ChartStar {
  position: SkyPoint;
  label: string;
}

/** Each constellation's stars, asked for once per page load. Only the browser keeps them. */
const loaded = new Map<string, Promise<ConstellationData>>();

/** How long the router keeps a constellation's stars, so paging back and forth doesn't ask again. */
export const KEPT_MS = 10 * 60_000;

/**
 * A constellation's stars (`viewConstellation`), from the browser's copy when it has one.
 * The route's loader and the carousel's neighbors both come here, so paging to a neighbor
 * already drawn asks for nothing. An answer that is an error isn't kept.
 */
export function loadConstellation(key: string): Promise<ConstellationData> {
  if (typeof window === "undefined") return viewConstellation({ data: key });
  const kept = loaded.get(key);
  if (kept) return kept;
  const asked = viewConstellation({ data: key });
  loaded.set(key, asked);
  asked.then(
    (data) => {
      if ("error" in data.body && loaded.get(key) === asked) loaded.delete(key);
    },
    () => {
      if (loaded.get(key) === asked) loaded.delete(key);
    },
  );
  return asked;
}

/** Keeps what the server rendered the page with, so the browser doesn't ask for it again. */
export function keepConstellation(data: ConstellationData) {
  if (typeof window === "undefined" || "error" in data.body || loaded.has(data.key)) return;
  loaded.set(data.key, Promise.resolve(data));
}

/**
 * A figure's stars from its resolve call, one per star in the figure's order: the resolved
 * entry (null when it didn't resolve), and what the chart draws (null without a position).
 */
export function figureStars(figure: Figure, data: ConstellationData) {
  const entries = "data" in data.body ? data.body.data : [];
  const resolved = figure.stars.map((_, i): ResolvedEntry | null => {
    const entry = entries[i];
    return entry?.status === "resolved" ? entry : null;
  });
  const stars = resolved.map((entry, i): ChartStar | null =>
    entry?.position
      ? {
          position: { ra: entry.position.ra, dec: entry.position.dec },
          label: starLabel(entry.object.canonical_name, figure.stars[i].id),
        }
      : null,
  );
  return { resolved, stars };
}
