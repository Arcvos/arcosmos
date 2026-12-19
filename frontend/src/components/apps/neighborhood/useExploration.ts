// Loads stars around wherever the map's camera settles (StarMap's onSettle), so flying away
// from the search's sphere finds the stars there: a sphere about as wide as the camera's
// distance (explore.ts), from GET /sky/nearby a page at a time. Stars already loaded, by the
// search or before, aren't loaded again; past MAX_EXPLORED, the oldest go first. A sphere
// counts as loaded only once every page of it came, and while its stars are kept.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { starsAround } from "#/server/neighborhood";
import {
  covered,
  exploreRadius,
  insideSearch,
  intact,
  reachable,
  sphereQuery,
  type LoadedSphere,
  type Sphere,
} from "./explore";
import { starKey, type Vec3 } from "./stars";
import type { NearbyStar } from "./types";

/** Pages loaded at most for one sphere (1,000 stars each), and stars kept from exploring. */
const MAX_PAGES_PER_SPHERE = 8;
const MAX_EXPLORED = 50_000;
/** The latest calls kept to show: each holds its whole body. */
const MAX_CALLS = 24;

export type ExploreStatus =
  /** Nothing loading. */
  | "idle"
  | "loading"
  /** The camera settled where the nearby-stars table holds no stars. */
  | "beyond";

export function useExploration({
  resetKey,
  sun,
  radiusPc,
  planets,
  searchedKeys,
}: {
  /** A new value (a new search) starts over. */
  resetKey: unknown;
  /** The Sun on the map. */
  sun: Vec3;
  /** The search's sphere, around the map's center, which counts as loaded. */
  radiusPc: number;
  /** Only stars with planets, as the search. */
  planets: boolean;
  /** The search's own stars, not loaded again. */
  searchedKeys: ReadonlySet<string>;
}) {
  const [explored, setExplored] = useState<NearbyStar[]>([]);
  const [calls, setCalls] = useState<ApiCall[]>([]);
  const [status, setStatus] = useState<ExploreStatus>("idle");

  const loaded = useRef<LoadedSphere[]>([]);
  const loading = useRef<Sphere | null>(null);
  /** Each run's number: a newer one stops an older one between pages. */
  const run = useRef(0);
  /** Explored stars by key, oldest first. */
  const stars = useRef(new Map<string, NearbyStar>());
  const pages = useRef(0);
  const latest = useRef({ sun, radiusPc, planets, searchedKeys });
  latest.current = { sun, radiusPc, planets, searchedKeys };

  // A new search starts over.
  useEffect(() => {
    run.current++;
    loaded.current = [];
    loading.current = null;
    stars.current = new Map();
    pages.current = 0;
    setExplored([]);
    setCalls([]);
    setStatus("idle");
  }, [resetKey]);

  /** The camera settled orbiting `focus` from `cameraDistance` away: load around it if needed. */
  const explore = useCallback((focus: Vec3, cameraDistance: number) => {
    const { sun, radiusPc, planets, searchedKeys } = latest.current;
    const sphere: Sphere = { center: [...focus], radius: exploreRadius(cameraDistance) };
    if (!reachable(sphere.center, sphere.radius, sun)) {
      run.current++;
      loading.current = null;
      setStatus("beyond");
      return;
    }
    const search: Sphere = { center: [0, 0, 0], radius: radiusPc };
    const spheres = [search, ...loaded.current, ...(loading.current ? [loading.current] : [])];
    if (insideSearch(sphere.center, radiusPc) || covered(sphere.center, sphere.radius, spheres)) {
      setStatus((s) => (s === "beyond" ? "idle" : s));
      return;
    }

    const id = ++run.current;
    loading.current = sphere;
    setStatus("loading");
    const point = sphereQuery(sphere, sun);
    void (async () => {
      let cursor: string | undefined;
      let failed = false;
      const keys: string[] = [];
      for (let page = 0; page < MAX_PAGES_PER_SPHERE; page++) {
        let result: Awaited<ReturnType<typeof starsAround>>;
        try {
          result = await starsAround({ data: { point, planets, cursor } });
        } catch (error) {
          console.error(error);
          failed = true;
          break;
        }
        if (run.current !== id) return;
        const params = new URLSearchParams(result.query).toString().replaceAll("+", "%20");
        const n = ++pages.current;
        setCalls((list) =>
          [
            ...list,
            { label: `Around the view ${n}`, path: `/sky/nearby?${params}`, body: result.body },
          ].slice(-MAX_CALLS),
        );
        if ("error" in result.body) {
          failed = true;
          break;
        }
        for (const star of result.body.data) {
          const key = starKey(star);
          if (searchedKeys.has(key)) continue;
          stars.current.delete(key);
          stars.current.set(key, star);
          keys.push(key);
        }
        if (stars.current.size > MAX_EXPLORED) {
          while (stars.current.size > MAX_EXPLORED) {
            stars.current.delete(stars.current.keys().next().value as string);
          }
          loaded.current = intact(loaded.current, stars.current);
        }
        setExplored([...stars.current.values()]);
        cursor = result.body.metadata.page.next_cursor ?? undefined;
        if (!cursor) break;
      }
      if (run.current !== id) return;
      // One that failed isn't loaded: the next time the camera settles there asks again.
      if (!failed) loaded.current.push({ ...sphere, stars: keys });
      loading.current = null;
      setStatus("idle");
    })();
  }, []);

  return { explored, calls, status, explore };
}
