// Every star in the nearby-stars table, read from GET /stars/all: an Apache Arrow stream of
// about 332,000 rows, kept as typed arrays, one per column, without a JavaScript object per
// star.
import type { CatalogInfo } from "api/rpc";
import { galactic } from "./space";

/** The table's columns, read from the stream. Nulls are NaN in the float columns. */
export interface AllStars {
  count: number;
  /** Each row's catalog, an index into `catalogNames`. */
  catalog: Uint8Array;
  catalogNames: string[];
  /** Each row's record in its catalog: the CNS5 id, or the Gaia DR3 source_id. */
  record: BigInt64Array;
  /** Places relative to the Sun, parsecs on galactic axes (space.ts), three per row. */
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
  /** The catalogs the rows come from, with their licenses and citations. */
  catalogs: CatalogInfo[];
  /** The stream's size, bytes. */
  bytes: number;
}

/** A stream that isn't what GET /stars/all sends. */
export class AllStarsError extends Error {}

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

  // ICRS x, y, z, turned to galactic axes.
  const x = column("x").toArray() as Float32Array;
  const y = column("y").toArray() as Float32Array;
  const z = column("z").toArray() as Float32Array;
  const position = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) position.set(galactic(x[i], y[i], z[i]), i * 3);
  // (A small array per row, but once per load: a few tens of milliseconds.)

  /** The name column, kept as Arrow holds it: 270,000 strings made only as labels need them. */
  const names = table.getChild("name");

  let catalogs: CatalogInfo[] = [];
  try {
    catalogs = JSON.parse(table.schema.metadata.get("catalogs") ?? "[]") as CatalogInfo[];
  } catch {
    // Left out: the stars still draw, without the citations.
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
    planets: Uint8Array.from(column("planet_count").toArray() as Uint8Array),
    gj: sparse<string>("gj"),
    component: sparse<string>("component"),
    hip: sparse<number>("hip"),
    name: { get: (row) => (names?.get(row) as string | null | undefined) ?? null },
    catalogs,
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
