// Every planet of the NASA Exoplanet Archive's composite table, from GET /exoplanets/all, an
// Apache Arrow stream of about 6,500 rows that this site relays at PLANETS_URL. Read once per
// page load and kept as columns, one array per quantity, with no object per planet. Values
// are the archive's doubles as published: never rounded, NaN where the archive gives none.
// The host's distance is the API's own, derived.
import { useEffect, useState } from "react";
import type { CatalogInfo } from "api/rpc";

/** Where this site relays GET /exoplanets/all (routes/apps/habitable-zone/planets[.]arrow.ts). */
export const PLANETS_URL = "/apps/habitable-zone/planets.arrow";

/** How a value is bounded: 0 for a measurement, else the kind of limit it is. */
export const NO_LIMIT = 0;
export const UPPER_LIMIT = 1;
export const LOWER_LIMIT = 2;

/** One quantity of every planet, as the stream's five columns give it. */
export interface Column {
  value: Float64Array;
  /** The upper error (>= 0) and the lower (<= 0), as published; NaN where none is given. */
  plus: Float64Array;
  minus: Float64Array;
  /** NO_LIMIT, UPPER_LIMIT or LOWER_LIMIT. */
  limit: Uint8Array;
  /** 1 where the archive calculated the value itself rather than taking it from a paper. */
  calculated: Uint8Array;
}

/** The stream's quantities, by the names its columns take. */
export const QUANTITIES = [
  "insolation_flux",
  "host_effective_temperature",
  "host_log_luminosity",
  "semi_major_axis",
  "eccentricity",
  "orbital_period",
  "radius",
  "mass",
  "equilibrium_temperature",
  "distance",
] as const;
export type QuantityName = (typeof QUANTITIES)[number];

/** Each quantity's unit, as the API writes it. */
export const UNITS: Record<QuantityName, string | null> = {
  insolation_flux: "S_earth",
  host_effective_temperature: "K",
  host_log_luminosity: "log10(L_sun)",
  semi_major_axis: "AU",
  eccentricity: null,
  orbital_period: "d",
  radius: "R_earth",
  mass: "M_earth",
  equilibrium_temperature: "K",
  distance: "pc",
};

/**
 * Each planet's host's distance from the Sun as the API derives it (`host_distance` in GET
 * /exoplanets), parsecs: SIMBAD's parallax for most hosts. The archive's own `distance` is far
 * off for some (Lalande 21185: 5.68 pc, against 2.55). NaN where nothing gives one.
 */
export interface HostDistance {
  value: Float64Array;
  /** One sigma; NaN where none is known. */
  uncertainty: Float64Array;
  /** How it was derived: `parallax` or `published_distance`, null where there's none. */
  method: (string | null)[];
  /** The id of the catalog it came from, null where there's none. */
  catalog: (string | null)[];
}

export interface Planets {
  count: number;
  /** The planet's Arcosmos object id, null where none is linked. */
  id: (string | null)[];
  /** The archive's name for it. */
  name: string[];
  hostId: (string | null)[];
  hostName: (string | null)[];
  values: Record<QuantityName, Column>;
  hostDistance: HostDistance;
  /** What `mass` is (`mass`, `msini`, `mass_radius_relation`), null where there's none. */
  massBasis: (string | null)[];
  /** How it was found, in GET /exoplanets's words (`transit`), null where none is given. */
  method: (string | null)[];
  year: (number | null)[];
  /** The archive's release, license and citation. */
  catalogs: CatalogInfo[];
  /** The stream's size, bytes. */
  bytes: number;
}

/** Why the planets didn't load, as the API or this site said. */
export class PlanetsError extends Error {}

/** The columns of a GET /exoplanets/all stream. Arrow's reader is loaded only now, for this. */
export async function readPlanets(stream: Uint8Array): Promise<Planets> {
  const { tableFromIPC } = await import("apache-arrow");
  const table = tableFromIPC(stream);
  const count = table.numRows;
  const column = (name: string) => {
    const vector = table.getChild(name);
    if (!vector) throw new PlanetsError(`The stream has no ${name} column.`);
    return vector;
  };
  const each = <T>(name: string, read: (value: unknown) => T): T[] => {
    const vector = column(name);
    return Array.from({ length: count }, (_, i) => read(vector.get(i)));
  };
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const floats = (name: string) => {
    const vector = column(name);
    const out = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const value = vector.get(i) as number | null;
      out[i] = typeof value === "number" ? value : NaN;
    }
    return out;
  };
  const values = Object.fromEntries(
    QUANTITIES.map((q) => {
      const limit = new Uint8Array(count);
      const calculated = new Uint8Array(count);
      const limits = column(`${q}_limit`);
      const calc = column(`${q}_calculated`);
      for (let i = 0; i < count; i++) {
        const l = limits.get(i) as string | null;
        limit[i] = l === "upper" ? UPPER_LIMIT : l === "lower" ? LOWER_LIMIT : NO_LIMIT;
        calculated[i] = calc.get(i) === true ? 1 : 0;
      }
      return [
        q,
        {
          value: floats(q),
          plus: floats(`${q}_error_plus`),
          minus: floats(`${q}_error_minus`),
          limit,
          calculated,
        },
      ];
    }),
  ) as Record<QuantityName, Column>;

  let catalogs: CatalogInfo[] = [];
  try {
    catalogs = JSON.parse(table.schema.metadata.get("catalogs") ?? "[]") as CatalogInfo[];
  } catch {
    // Left out: the chart still draws, without the citation.
  }

  return {
    count,
    id: each("id", text),
    name: each("name", (v) => text(v) ?? ""),
    hostId: each("host_id", text),
    hostName: each("host_name", text),
    values,
    hostDistance: {
      value: floats("host_distance"),
      uncertainty: floats("host_distance_uncertainty"),
      method: each("host_distance_method", text),
      catalog: each("host_distance_catalog", text),
    },
    massBasis: each("mass_basis", text),
    method: each("discovery_method", text),
    year: each("discovery_year", (v) => (typeof v === "number" ? v : null)),
    catalogs,
    bytes: stream.length,
  };
}

let loading: Promise<Planets> | null = null;

/** Every planet, loaded once however often it's asked for. A failed load is forgotten. */
function loadPlanets(): Promise<Planets> {
  loading ??= fetchPlanets().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function fetchPlanets() {
  const res = await fetch(PLANETS_URL);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new PlanetsError(body?.error?.message ?? `The site answered ${res.status}.`);
  }
  return readPlanets(new Uint8Array(await res.arrayBuffer()));
}

export interface PlanetsState {
  planets: Planets | null;
  error: string | null;
}

/** Every planet in the archive, as the chart reads them: loading, loaded, or why not. */
export function usePlanets(): PlanetsState {
  const [state, setState] = useState<PlanetsState>({ planets: null, error: null });
  useEffect(() => {
    let cancelled = false;
    loadPlanets()
      .then((planets) => !cancelled && setState({ planets, error: null }))
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error(err);
        setState({
          planets: null,
          error: err instanceof PlanetsError ? err.message : "The app couldn't load the planets.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
