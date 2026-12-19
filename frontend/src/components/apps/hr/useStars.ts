// The H-R diagram's stars: every row of the nearby-stars table, from GET /stars/all, which
// this site relays at STARS_URL. Loaded once per page load, read with the neighborhood's
// reader of the same stream, and placed on the diagram (plot.ts). Also the full record of a
// picked star, fetched as it's picked, since the stream holds only what drawing needs.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { keyOfRow, readAllStars } from "#/components/apps/neighborhood/allStars";
import { sphereQuery } from "#/components/apps/neighborhood/explore";
import { starKey } from "#/components/apps/neighborhood/stars";
import type { NearbyStar } from "#/components/apps/neighborhood/types";
import { starRecord } from "#/server/hr";
import { placeStars, type Plotted } from "./plot";

/** Where this site relays GET /stars/all for the diagram (routes/apps/hr/stars[.]arrow.ts). */
export const STARS_URL = "/apps/hr/stars.arrow";

/** Why the stars didn't load, as the API or this site said. */
class StarsError extends Error {}

let loading: Promise<Plotted> | null = null;

/**
 * Who is told the bytes received as the stream arrives: every diagram mounted while it loads,
 * not only the one that started it (React mounts an effect twice in development).
 */
const listeners = new Set<(bytes: number) => void>();

/** Every star, placed, loaded once however often it's asked for. A failed load is forgotten. */
function loadStars(): Promise<Plotted> {
  loading ??= fetchStars((bytes) => {
    for (const listener of listeners) listener(bytes);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function fetchStars(onProgress: (bytes: number) => void) {
  const res = await fetch(STARS_URL);
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new StarsError(body?.error?.message ?? `The site answered ${res.status}.`);
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.length;
    onProgress(bytes);
  }
  const stream = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    stream.set(chunk, at);
    at += chunk.length;
  }
  return placeStars(await readAllStars(stream));
}

/** Progress is shown at most this often, in bytes received. */
const PROGRESS_STEP = 512 * 1024;

export interface StarsState {
  plotted: Plotted | null;
  /** Bytes received while loading. */
  received: number;
  error: string | null;
}

export function useStars(): StarsState {
  const [plotted, setPlotted] = useState<Plotted | null>(null);
  const [received, setReceived] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let shown = 0;
    const onProgress = (bytes: number) => {
      if (bytes - shown < PROGRESS_STEP) return;
      shown = bytes;
      setReceived(bytes);
    };
    listeners.add(onProgress);
    loadStars()
      .then((loaded) => {
        if (cancelled) return;
        setPlotted(loaded);
        setReceived(loaded.all.bytes);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error(err);
        setError(err instanceof StarsError ? err.message : "The app couldn't load the stars.");
      });
    return () => {
      cancelled = true;
      listeners.delete(onProgress);
    };
  }, []);

  return { plotted, received, error };
}

/** The radius around a star's place that holds it, parsecs: well over float32's error. */
const RECORD_RADIUS_PC = 0.001;

/** A picked star's record: asked for, found, or why not. */
export type RecordState =
  | { status: "pending" }
  | { status: "done"; star: NearbyStar }
  | { status: "error"; message: string };

/**
 * The full record of the plotted star at `index` (null for none), from GET /sky/nearby for a
 * tiny sphere at its place, picked out by its key. Each is fetched once and kept; one that
 * failed is asked for again when the star is next picked. Also the latest such call, for the
 * page's list of API calls.
 */
export function useRecord(plotted: Plotted | null, index: number | null) {
  const [records, setRecords] = useState<ReadonlyMap<number, RecordState>>(new Map());
  const [call, setCall] = useState<ApiCall | null>(null);
  const asked = useRef(new Set<number>());

  const fetchRecord = useCallback(async (p: Plotted, i: number) => {
    const set = (state: RecordState) => setRecords((m) => new Map(m).set(i, state));
    set({ status: "pending" });
    const row = p.rows[i];
    const at = p.all.position;
    const point = sphereQuery(
      { center: [at[row * 3], at[row * 3 + 1], at[row * 3 + 2]], radius: RECORD_RADIUS_PC },
      [0, 0, 0],
    );
    try {
      const result = await starRecord({ data: { point } });
      const params = new URLSearchParams(result.query).toString().replaceAll("+", "%20");
      setCall({ label: "Picked star", path: `/sky/nearby?${params}`, body: result.body });
      if ("error" in result.body) {
        asked.current.delete(i);
        set({ status: "error", message: result.body.error.message });
        return;
      }
      const key = keyOfRow(p.all, row);
      const star = result.body.data.find((s) => starKey(s) === key);
      if (star) set({ status: "done", star });
      else set({ status: "error", message: "The API found no star at the picked star's place." });
    } catch (err) {
      console.error(err);
      asked.current.delete(i);
      set({ status: "error", message: "The app couldn't reach the Arcosmos API." });
    }
  }, []);

  useEffect(() => {
    if (!plotted || index === null || asked.current.has(index)) return;
    asked.current.add(index);
    void fetchRecord(plotted, index);
  }, [plotted, index, fetchRecord]);

  return { record: index === null ? null : (records.get(index) ?? null), call };
}
