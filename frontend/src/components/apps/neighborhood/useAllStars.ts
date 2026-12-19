// The "All" option's stars (allStars.ts): every star in the nearby-stars table, loaded once
// and packed for the map around its center, and the full record of any of them picked,
// fetched as it's picked, since the table's stream holds only what drawing needs.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { starsAround } from "#/server/neighborhood";
import { AllStarsError, loadAllStars, packAll, type AllStars, type BulkStars } from "./allStars";
import { sphereQuery } from "./explore";
import { starKey, type Vec3 } from "./stars";
import type { NearbyStar } from "./types";

/** The radius around a star's packed place that holds it, parsecs: well over float32's error. */
const RECORD_RADIUS_PC = 0.001;

/** Progress is shown at most this often, in bytes received. */
const PROGRESS_STEP = 512 * 1024;

export interface AllStarsState {
  all: AllStars | null;
  /** The stars packed for the map, once loaded. */
  bulk: BulkStars | null;
  /** Bytes received while loading. */
  received: number;
  error: string | null;
}

export function useAllStars({
  enabled,
  origin,
  skip,
  planets,
}: {
  /** Whether the map shows every star: nothing loads otherwise. */
  enabled: boolean;
  /** The map's center, from the Sun (galactic, parsecs). */
  origin: Vec3;
  /** The keys of stars the map has already, from its search. */
  skip: ReadonlySet<string>;
  /** Only planet hosts, as the search. */
  planets: boolean;
}): AllStarsState {
  const [all, setAll] = useState<AllStars | null>(null);
  const [received, setReceived] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let shown = 0;
    setError(null);
    loadAllStars((bytes) => {
      if (cancelled || bytes - shown < PROGRESS_STEP) return;
      shown = bytes;
      setReceived(bytes);
    })
      .then((loaded) => {
        if (cancelled) return;
        setAll(loaded);
        setReceived(loaded.bytes);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error(err);
        setError(err instanceof AllStarsError ? err.message : "The app couldn't load every star.");
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const bulk = useMemo(
    () => (enabled && all ? packAll(all, origin, skip, planets) : null),
    [enabled, all, origin, skip, planets],
  );
  return { all: enabled ? all : null, bulk, received, error: enabled ? error : null };
}

/**
 * The full records of the bulk stars picked, by key, fetched as each is picked: GET
 * /sky/nearby for a tiny sphere around the star's place, which holds it (and any star within
 * RECORD_RADIUS_PC of it). Its `distance` is from that place, not the map's center.
 */
export function useBulkRecords({
  bulk,
  sun,
  resetKey,
}: {
  bulk: BulkStars | null;
  /** The Sun on the map. */
  sun: Vec3;
  /** A new value (a new search) forgets them. */
  resetKey: unknown;
}) {
  const [records, setRecords] = useState<ReadonlyMap<string, NearbyStar>>(new Map());
  const [call, setCall] = useState<ApiCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(new Map<string, Promise<NearbyStar | null>>());
  const latest = useRef({ bulk, sun });
  latest.current = { bulk, sun };

  useEffect(() => {
    asked.current = new Map();
    setRecords(new Map());
    setCall(null);
    setError(null);
  }, [resetKey]);

  /**
   * The record of the bulk star with `key`, fetched once; null if it isn't one, or fails, and
   * then it's asked for again next time.
   */
  const fetchRecord = useCallback((key: string): Promise<NearbyStar | null> => {
    const pending = asked.current.get(key);
    if (pending) return pending;
    const { bulk, sun } = latest.current;
    const index = bulk?.find(key) ?? -1;
    if (!bulk || index < 0) return Promise.resolve(null);
    const point = sphereQuery(
      { center: bulk.mapStar(index).position, radius: RECORD_RADIUS_PC },
      sun,
    );
    const promise = (async () => {
      setError(null);
      try {
        const result = await starsAround({ data: { point, planets: false } });
        const params = new URLSearchParams(result.query).toString().replaceAll("+", "%20");
        setCall({ label: "Picked star", path: `/sky/nearby?${params}`, body: result.body });
        if ("error" in result.body) {
          asked.current.delete(key);
          setError(result.body.error.message);
          return null;
        }
        const star = result.body.data.find((s) => starKey(s) === key) ?? null;
        if (star) setRecords((m) => new Map(m).set(key, star));
        else setError("The API found no star at the picked star's place.");
        return star;
      } catch (err) {
        console.error(err);
        setError("The app couldn't reach the Arcosmos API.");
        asked.current.delete(key);
        return null;
      }
    })();
    asked.current.set(key, promise);
    return promise;
  }, []);

  return { records, call, error, fetchRecord };
}
