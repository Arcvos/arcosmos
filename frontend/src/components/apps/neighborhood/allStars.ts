// Every star in the nearby-stars table, for the map's "All" option: GET /stars/all, an
// Apache Arrow stream of about 332,000 rows, relayed by this site at ALL_STARS_URL. It is
// read once per page load and kept as typed arrays, one per column, then packed for the GPU
// (starlayer/data.ts) without a JavaScript object per star. Objects are made only for the
// few stars the map labels or rings (mapStar).
import { distanceModulusPc } from "@arcosmos/astronomy";
import type { CatalogInfo } from "api/rpc";
import { isPopular, POPULAR_G, POPULAR_NEAR_PC } from "./names";
import { HOLLOW, HOST, STAR_BYTES, UNCERTAIN, type StarData } from "./starlayer/data";
import {
  galactic,
  starColor,
  starSize,
  UNKNOWN_COLOR,
  type MapStar,
  type Rgb,
  type Vec3,
} from "./stars";

/** Where this site relays GET /stars/all (routes/apps/neighborhood/stars[.]arrow.ts). */
export const ALL_STARS_URL = "/apps/neighborhood/stars.arrow";

/** The table's columns, read from the stream. Nulls are NaN in the float columns. */
export interface AllStars {
  count: number;
  /** Each row's catalog, an index into `catalogNames`. */
  catalog: Uint8Array;
  catalogNames: string[];
  /** Each row's record in its catalog: the CNS5 id, or the Gaia DR3 source_id. */
  record: BigInt64Array;
  /** Places relative to the Sun, parsecs on galactic axes (stars.ts), three per row. */
  position: Float32Array;
  bpRp: Float32Array;
  absoluteG: Float32Array;
  /**
   * CNS5's G - RP from Hipparcos, and the absolute G derived from its G from Hipparcos: the
   * bright stars' that Gaia has no G for, NaN for every other row.
   */
  gRpFromHip: Float32Array;
  absoluteGFromHip: Float32Array;
  parallaxOverError: Float32Array;
  planets: Uint8Array;
  /** Designations, held by only a few thousand rows (CNS5's), by row. */
  gj: Map<number, string>;
  component: Map<number, string>;
  hip: Map<number, number>;
  /** Each row's name, read from the stream's column when asked (most rows have one). */
  name: { get(row: number): string | null };
  /** 1 for each row with a name. */
  hasName: Uint8Array;
  /** The catalogs the rows come from, with their licenses and citations. */
  catalogs: CatalogInfo[];
  /** Rows with planets, and their planets. */
  hosts: number;
  planetTotal: number;
  /** The stream's size, bytes. */
  bytes: number;
}

/** Bytes read so far, as the stream arrives. */
export type Progress = (bytes: number) => void;

let loading: Promise<AllStars> | null = null;

/**
 * Every star, loaded once per page load however many maps ask: the table changes only with
 * a catalog release. A failed load is forgotten, so the next ask tries again.
 */
export function loadAllStars(onProgress?: Progress): Promise<AllStars> {
  loading ??= fetchAllStars(onProgress).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Why loading every star failed, as the API or this site said. */
export class AllStarsError extends Error {}

async function fetchAllStars(onProgress?: Progress): Promise<AllStars> {
  const res = await fetch(ALL_STARS_URL);
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new AllStarsError(body?.error?.message ?? `The site answered ${res.status}.`);
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.length;
    onProgress?.(bytes);
  }
  const stream = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    stream.set(chunk, at);
    at += chunk.length;
  }
  return readAllStars(stream);
}

/** The columns of a GET /stars/all stream. Arrow's reader is loaded only now, for this. */
export async function readAllStars(stream: Uint8Array): Promise<AllStars> {
  const { tableFromIPC } = await import("apache-arrow");
  const table = tableFromIPC(stream);
  const count = table.numRows;
  const column = (name: string) => {
    const vector = table.getChild(name);
    if (!vector) throw new AllStarsError(`The stream has no ${name} column.`);
    return vector;
  };
  /** Calls `each` with every row a column holds a value for, read from its validity bitmaps. */
  const eachValid = (name: string, each: (row: number) => void) => {
    let start = 0;
    for (const data of column(name).data) {
      const bitmap = data.nullBitmap;
      for (let i = 0; i < data.length; i++) {
        const bit = data.offset + i;
        if (data.nullCount === 0 || !bitmap || (bitmap[bit >> 3] & (1 << (bit & 7))) !== 0)
          each(start + i);
      }
      start += data.length;
    }
  };
  /**
   * A float column as a Float32Array, NaN where null. An `optional` column a stream lacks
   * (one from an API that predates it) is all NaN.
   */
  const floats = (name: string, optional = false) => {
    if (optional && !table.getChild(name)) return new Float32Array(count).fill(NaN);
    const vector = column(name);
    const values = Float32Array.from(vector.toArray() as Float32Array);
    if (vector.nullCount > 0) {
      const valid = new Uint8Array(count);
      eachValid(name, (row) => (valid[row] = 1));
      for (let i = 0; i < count; i++) if (!valid[i]) values[i] = NaN;
    }
    return values;
  };
  /** The values of a sparse column, by row. */
  const sparse = <T>(name: string) => {
    const vector = column(name);
    const values = new Map<number, T>();
    eachValid(name, (row) => values.set(row, vector.get(row) as T));
    return values;
  };

  // The catalog column is dictionary-encoded: its indices, and the names they stand for.
  const catalogVector = column("catalog");
  const catalog = new Uint8Array(count);
  let row = 0;
  const catalogNames: string[] = [];
  for (const data of catalogVector.data) {
    const names = data.dictionary?.toArray() as string[] | undefined;
    if (catalogNames.length === 0 && names) catalogNames.push(...names);
    catalog.set((data.values as Int8Array).subarray(data.offset, data.offset + data.length), row);
    row += data.length;
  }

  // ICRS x, y, z, turned to the map's galactic axes.
  const x = column("x").toArray() as Float32Array;
  const y = column("y").toArray() as Float32Array;
  const z = column("z").toArray() as Float32Array;
  const position = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) position.set(galactic(x[i], y[i], z[i]), i * 3);
  // (A small array per row, but once per load: a few tens of milliseconds.)

  const planets = Uint8Array.from(column("planet_count").toArray() as Uint8Array);
  let hosts = 0;
  let planetTotal = 0;
  for (let i = 0; i < count; i++) {
    if (planets[i] > 0) hosts++;
    planetTotal += planets[i];
  }

  /** The name column, kept as Arrow holds it: 270,000 strings made only as labels need them. */
  const names = () => {
    const hasName = new Uint8Array(count);
    const vector = table.getChild("name");
    if (!vector) return { name: { get: () => null }, hasName };
    eachValid("name", (row) => (hasName[row] = 1));
    return {
      name: { get: (row: number) => (hasName[row] ? (vector.get(row) as string) : null) },
      hasName,
    };
  };

  let catalogs: CatalogInfo[] = [];
  try {
    catalogs = JSON.parse(table.schema.metadata.get("catalogs") ?? "[]") as CatalogInfo[];
  } catch {
    // Left out: the map still draws, without the citations.
  }

  return {
    count,
    catalog,
    catalogNames,
    record: BigInt64Array.from(column("record").toArray() as BigInt64Array),
    position,
    bpRp: floats("bp_rp"),
    absoluteG: floats("absolute_g_mag"),
    gRpFromHip: floats("g_rp_from_hip", true),
    absoluteGFromHip: floats("absolute_g_mag_from_hip", true),
    parallaxOverError: floats("parallax_over_error"),
    planets,
    gj: sparse<string>("gj"),
    component: sparse<string>("component"),
    hip: sparse<number>("hip"),
    ...names(),
    catalogs,
    hosts,
    planetTotal,
    bytes: stream.length,
  };
}

/** A row's key, as starKey gives it for the same star from any other route. */
export function keyOfRow(all: AllStars, row: number) {
  return `${all.catalogNames[all.catalog[row]]}:${all.record[row]}`;
}

/** A row's designation, as stars.ts's designation() gives it: GJ, then HIP, Gaia DR3, CNS5. */
export function designationOfRow(all: AllStars, row: number) {
  const gj = all.gj.get(row);
  if (gj) {
    const component = all.component.get(row);
    return `GJ ${gj}${component ? ` ${component}` : ""}`;
  }
  const hip = all.hip.get(row);
  if (hip !== undefined) return `HIP ${hip}`;
  const catalog = all.catalogNames[all.catalog[row]];
  return catalog === "gcns" ? `Gaia DR3 ${all.record[row]}` : `CNS5 ${all.record[row]}`;
}

/** A row's label: its name, else its designation. */
export function labelOfRow(all: AllStars, row: number) {
  return all.name.get(row) ?? designationOfRow(all, row);
}

/** A row's distance from the Sun, parsecs. */
function distanceOfRow(all: AllStars, row: number) {
  return Math.hypot(all.position[row * 3], all.position[row * 3 + 1], all.position[row * 3 + 2]);
}

/**
 * Whether a row is a popular star (names.ts). Its apparent G is worked out from its absolute
 * G and distance, which is what the stream holds; null where it has none. Only a named row
 * that's bright, without G or near has its name read.
 */
function popularRow(all: AllStars, row: number) {
  if (!all.hasName[row]) return false;
  const distance = distanceOfRow(all, row);
  const absoluteG = all.absoluteG[row];
  const g = Number.isNaN(absoluteG) ? null : absoluteG + distanceModulusPc(distance);
  if (g !== null && g > POPULAR_G && distance > POPULAR_NEAR_PC) return false;
  return isPopular(all.name.get(row)!, g, distance);
}

/** Colors by BP - RP to 0.005 mag, so a set's few thousand distinct colors are each worked out once. */
const colors = new Map<number, Rgb>();
function colorOf(bpRp: number): Rgb {
  if (Number.isNaN(bpRp)) return UNKNOWN_COLOR;
  const step = Math.round(bpRp * 200);
  let color = colors.get(step);
  if (!color) {
    color = starColor(step / 200);
    colors.set(step, color);
  }
  return color;
}

/**
 * A row's color: by its BP - RP, else, for the bright stars Gaia lacks, by CNS5's G - RP from
 * Hipparcos (a hundred or so rows, so worked out each time).
 */
function colorOfRow(all: AllStars, row: number): Rgb {
  const bpRp = all.bpRp[row];
  const gRp = all.gRpFromHip[row];
  if (!Number.isNaN(bpRp) || Number.isNaN(gRp)) return colorOf(bpRp);
  return starColor(null, gRp);
}

/** A row's absolute G as drawn: Gaia's, else CNS5's from Hipparcos; null without either. */
function absoluteGOfRow(all: AllStars, row: number) {
  const gaia = all.absoluteG[row];
  if (!Number.isNaN(gaia)) return gaia;
  const hip = all.absoluteGFromHip[row];
  return Number.isNaN(hip) ? null : hip;
}

/** The stars of `all` the map draws, packed for the GPU after its own, and how to find each. */
export interface BulkStars {
  all: AllStars;
  /** The packed stars, in the layout of starlayer/data.ts. */
  data: StarData;
  /** Each packed star's row in `all`. */
  rows: Uint32Array;
  /** The key of the packed star at `index`. */
  keyAt(index: number): string;
  /** The packed index of the star with `key`, or -1 if it isn't packed. */
  find(key: string): number;
  /** The packed star at `index` as the map draws it, for its labels and rings. */
  mapStar(index: number): MapStar;
  /** 1 for each packed star with a name. */
  named: Uint8Array;
  /** The popular stars packed (names.ts), as the map draws them, made once. */
  popular: MapStar[];
}

/**
 * Packs the stars of `all` for a map centered `origin` from the Sun (galactic, parsecs):
 * every star but those whose keys `skip` holds, which the map has already, and with
 * `planetsOnly`, only planet hosts.
 */
export function packAll(
  all: AllStars,
  origin: Vec3,
  skip: ReadonlySet<string>,
  planetsOnly: boolean,
): BulkStars {
  // The keys to skip, as records per catalog, so no key string is made per row.
  const skipped = all.catalogNames.map(() => new Set<bigint>());
  for (const key of skip) {
    const colon = key.indexOf(":");
    const catalog = all.catalogNames.indexOf(key.slice(0, colon));
    if (catalog < 0) continue;
    try {
      skipped[catalog].add(BigInt(key.slice(colon + 1)));
    } catch {
      // Not a record this table holds.
    }
  }

  const rows = new Uint32Array(all.count);
  let n = 0;
  for (let row = 0; row < all.count; row++) {
    if (planetsOnly && all.planets[row] === 0) continue;
    if (skipped[all.catalog[row]].has(all.record[row])) continue;
    rows[n++] = row;
  }

  const bytes = new ArrayBuffer(n * STAR_BYTES);
  const floats = new Float32Array(bytes);
  const u8 = new Uint8Array(bytes);
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    const f = (i * STAR_BYTES) / 4;
    floats[f] = all.position[row * 3] - origin[0];
    floats[f + 1] = all.position[row * 3 + 1] - origin[1];
    floats[f + 2] = all.position[row * 3 + 2] - origin[2];
    const color = colorOfRow(all, row);
    const b = i * STAR_BYTES + 12;
    u8[b] = color[0];
    u8[b + 1] = color[1];
    u8[b + 2] = color[2];
    u8[b + 3] = flagsOf(all, row);
    floats[f + 4] = starSize(absoluteGOfRow(all, row));
  }

  const packed = rows.subarray(0, n);
  const named = new Uint8Array(n);
  const popularIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    named[i] = all.hasName[packed[i]];
    if (popularRow(all, packed[i])) popularIndices.push(i);
  }
  // Keys looked up or handed out, by packed index: a pick hands one out, and the map then
  // asks for it back every frame it rings it.
  const known = new Map<string, number>();
  const keyAt = (index: number) => {
    const key = keyOfRow(all, packed[index]);
    known.set(key, index);
    return key;
  };
  const mapStar = (index: number): MapStar => {
    const row = packed[index];
    const f = (index * STAR_BYTES) / 4;
    const flags = u8[index * STAR_BYTES + 15];
    return {
      key: keyAt(index),
      position: [floats[f], floats[f + 1], floats[f + 2]],
      color: colorOfRow(all, row),
      size: starSize(absoluteGOfRow(all, row)),
      hollow: (flags & HOLLOW) !== 0,
      host: (flags & HOST) !== 0,
      uncertain: (flags & UNCERTAIN) !== 0,
      label: labelOfRow(all, row),
      named: named[index] === 1,
      popular: popularRow(all, row),
    };
  };
  return {
    all,
    data: { count: n, bytes },
    rows: packed,
    named,
    popular: popularIndices.map(mapStar),
    keyAt,
    find(key) {
      const hit = known.get(key);
      if (hit !== undefined) return hit;
      const colon = key.indexOf(":");
      const catalog = all.catalogNames.indexOf(key.slice(0, colon));
      let record: bigint;
      try {
        record = BigInt(key.slice(colon + 1));
      } catch {
        return -1;
      }
      for (let i = 0; i < n; i++) {
        const row = packed[i];
        if (all.record[row] === record && all.catalog[row] === catalog) {
          known.set(key, i);
          return i;
        }
      }
      return -1;
    },
    mapStar,
  };
}

/**
 * A row's flags, as toMapStars sets them from a star's full record: no G, Gaia's or CNS5's
 * from Hipparcos, so no absolute magnitude (hollow); planets; a parallax under 5 times its
 * error (uncertain).
 */
function flagsOf(all: AllStars, row: number) {
  const poe = all.parallaxOverError[row];
  return (
    (absoluteGOfRow(all, row) === null ? HOLLOW : 0) |
    (all.planets[row] > 0 ? HOST : 0) |
    (poe < 5 ? UNCERTAIN : 0)
  );
}
