import {
  Dictionary,
  Float32,
  Int32,
  Int64,
  Int8,
  Table,
  tableToIPC,
  Uint8,
  Utf8,
  vectorFromArray,
} from "apache-arrow";
import { describe, expect, it } from "vite-plus/test";
import { designationOfRow, keyOfRow, packAll, readAllStars } from "./allStars";
import { HOLLOW, HOST, STAR_BYTES, UNCERTAIN } from "./starlayer/data";
import { galactic, heliocentric, starColor, starSize, UNKNOWN_COLOR, type Vec3 } from "./stars";

/** A small GET /stars/all stream: the Sun, a CNS5 star with planets, and two GCNS stars. */
function stream() {
  // Sirius's direction at 2.64 pc, as heliocentric ICRS x, y, z.
  const ra = (101.29 * Math.PI) / 180;
  const dec = (-16.72 * Math.PI) / 180;
  const sirius = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)].map(
    (v) => v * 2.64,
  );
  const table = new Table({
    catalog: vectorFromArray(
      ["cns5", "cns5", "gcns", "gcns"],
      new Dictionary(new Utf8(), new Int8()),
    ),
    record: vectorFromArray([1n, 245n, 3342921519205065344n, 42n], new Int64()),
    x: vectorFromArray([0, sirius[0], 50, 0], new Float32()),
    y: vectorFromArray([0, sirius[1], 0, 80], new Float32()),
    z: vectorFromArray([0, sirius[2], 0, 0], new Float32()),
    bp_rp: vectorFromArray([null, 0.0, 2.7414, 1.2], new Float32()),
    absolute_g_mag: vectorFromArray([null, 1.4, 11.36, 9], new Float32()),
    parallax_over_error: vectorFromArray([null, 300, 435, 3], new Float32()),
    planet_count: vectorFromArray([8, 2, 0, 0], new Uint8()),
    gj: vectorFromArray([null, "244", null, null], new Utf8()),
    component: vectorFromArray([null, "A", null, null], new Utf8()),
    hip: vectorFromArray([null, 32349, null, null], new Int32()),
    name: vectorFromArray(["Sun", "Sirius", "LSPM J0553+1139", null], new Utf8()),
  });
  return tableToIPC(table, "stream");
}

/** A stream with the Hipparcos columns: Sirius A, which has only those, and a brown dwarf with none. */
function hipStream() {
  const table = new Table({
    catalog: vectorFromArray(["cns5", "cns5"], new Dictionary(new Utf8(), new Int8())),
    record: vectorFromArray([1676n, 2194n], new Int64()),
    x: vectorFromArray([-0.5, -1.5], new Float32()),
    y: vectorFromArray([2.5, 1.8], new Float32()),
    z: vectorFromArray([-0.8, -0.3], new Float32()),
    bp_rp: vectorFromArray([null, null], new Float32()),
    absolute_g_mag: vectorFromArray([null, null], new Float32()),
    parallax_over_error: vectorFromArray([240, 30], new Float32()),
    planet_count: vectorFromArray([0, 0], new Uint8()),
    gj: vectorFromArray(["244", null], new Utf8()),
    component: vectorFromArray(["A", null], new Utf8()),
    hip: vectorFromArray([32349, null], new Int32()),
    name: vectorFromArray(["Sirius", null], new Utf8()),
    g_rp_from_hip: vectorFromArray([0.0066, null], new Float32()),
    absolute_g_mag_from_hip: vectorFromArray([1.83, null], new Float32()),
  });
  return tableToIPC(table, "stream");
}

describe("every star", () => {
  it("reads the stream's columns, nulls as NaN, positions on galactic axes", async () => {
    const all = await readAllStars(stream());
    expect(all.count).toBe(4);
    expect(all.catalogNames).toEqual(["cns5", "gcns"]);
    expect([0, 1, 2, 3].map((i) => keyOfRow(all, i))).toEqual([
      "cns5:1",
      "cns5:245",
      "gcns:3342921519205065344",
      "gcns:42",
    ]);
    expect(Number.isNaN(all.bpRp[0])).toBe(true);
    expect(all.absoluteG[1]).toBeCloseTo(1.4, 5);
    expect([all.hosts, all.planetTotal]).toEqual([2, 10]);
    const sirius = heliocentric({ ra: 101.29, dec: -16.72 }, 2.64);
    for (let k = 0; k < 3; k++) expect(all.position[3 + k]).toBeCloseTo(sirius[k], 5);
    expect([0, 1, 2, 3].map((i) => designationOfRow(all, i))).toEqual([
      "CNS5 1",
      "GJ 244 A",
      "Gaia DR3 3342921519205065344",
      "Gaia DR3 42",
    ]);
  });

  it("packs every star but those skipped, around the map's center, with their flags", async () => {
    const all = await readAllStars(stream());
    const origin: Vec3 = galactic(50, 0, 0); // a map centered on the third star
    const bulk = packAll(all, origin, new Set(["cns5:245"]), false);
    expect(bulk.data.count).toBe(3);
    expect(Array.from(bulk.rows)).toEqual([0, 2, 3]);
    const floats = new Float32Array(bulk.data.bytes);
    const u8 = new Uint8Array(bulk.data.bytes);
    const flags = (i: number) => u8[i * STAR_BYTES + 15];
    // The Sun: no G (hollow), planets; the third star at the center; the fourth uncertain.
    expect(flags(0)).toBe(HOLLOW | HOST);
    expect(flags(1)).toBe(0);
    expect(flags(2)).toBe(UNCERTAIN);
    const at = (i: number) => [0, 1, 2].map((k) => floats[(i * STAR_BYTES) / 4 + k]);
    at(1).forEach((v) => expect(v).toBeCloseTo(0, 4));
    at(0).forEach((v, k) => expect(v).toBeCloseTo(-origin[k], 4));
    expect(bulk.keyAt(1)).toBe("gcns:3342921519205065344");
    expect(bulk.find("gcns:42")).toBe(2);
    expect(bulk.find("cns5:245")).toBe(-1); // skipped: the map has it already
    expect(bulk.find("gcns:999")).toBe(-1);
    expect(bulk.mapStar(2)).toMatchObject({ key: "gcns:42", uncertain: true, host: false });
    // Names where the stream has them, else designations; the Sun popular, LSPM not.
    expect(Array.from(bulk.named)).toEqual([1, 1, 0]);
    expect([bulk.mapStar(1).label, bulk.mapStar(2).label]).toEqual([
      "LSPM J0553+1139",
      "Gaia DR3 42",
    ]);
    expect(bulk.popular.map((s) => s.label)).toEqual(["Sun"]);
  });

  it("reads a stream without the Hipparcos columns, from an older API, as all null", async () => {
    const all = await readAllStars(stream());
    expect(Array.from(all.gRpFromHip).every(Number.isNaN)).toBe(true);
    expect(Array.from(all.absoluteGFromHip).every(Number.isNaN)).toBe(true);
  });

  it("draws a star Gaia has no G for by CNS5's G and G - RP from Hipparcos", async () => {
    const all = await readAllStars(hipStream());
    const bulk = packAll(all, [0, 0, 0], new Set(), false);
    const u8 = new Uint8Array(bulk.data.bytes);
    const flags = (i: number) => u8[i * STAR_BYTES + 15];
    // Sirius A by Hipparcos; a brown dwarf with neither, still an open circle.
    expect([flags(0), flags(1)]).toEqual([0, HOLLOW]);
    const sirius = bulk.mapStar(0);
    expect(sirius.size).toBe(starSize(Math.fround(1.83)));
    expect(sirius.color).toEqual(starColor(null, Math.fround(0.0066)));
    expect(bulk.mapStar(1)).toMatchObject({ hollow: true, color: UNKNOWN_COLOR });
  });

  it("packs only planet hosts when asked", async () => {
    const all = await readAllStars(stream());
    const bulk = packAll(all, [0, 0, 0], new Set(), true);
    expect(Array.from(bulk.rows)).toEqual([0, 1]);
    // Sirius, at G = 1.4 + 5 log10(2.64) - 5, popular too.
    expect(bulk.popular.map((s) => s.label)).toEqual(["Sun", "Sirius"]);
  });
});
