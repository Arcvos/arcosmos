import { describe, expect, it } from "vite-plus/test";
import type { Vec3 } from "#/components/apps/nearby/space";
import { cubeOf, parseIndex, RECORD_BYTES } from "./octree";
import { populatedField, populatedPlaces } from "./places";

/** A root 16,384 pc on a side, so its level-6 cubes are 256 pc, the places' size. */
const ROOT = { min: [-8_192, -8_192, -8_192] as Vec3, edge: 16_384 };
const LEVEL = 6;

/** The key of the level-6 cube holding `p`. */
function keyAt(p: Vec3) {
  const cell = ROOT.edge / 2 ** LEVEL;
  const i = p.map((v, k) => Math.floor((v - ROOT.min[k]) / cell));
  let key = "r";
  for (let l = LEVEL - 1; l >= 0; l--) {
    key += String(((i[0] >> l) & 1) * 4 + ((i[1] >> l) & 1) * 2 + ((i[2] >> l) & 1));
  }
  return key;
}

interface Cube {
  /** A point in the cube. */
  at: Vec3;
  stars: number;
  /** Where its light is; `at` when left out, none when null. */
  centroid?: Vec3 | null;
}

/** An index whose level-6 cubes hold these stars, with every ancestor. */
function indexOf(cubes: Cube[]) {
  const sub = new Map<string, number>([["r", 0]]);
  const centroids = new Map<string, Vec3 | null>();
  for (const cube of cubes) {
    const key = keyAt(cube.at);
    expect(cube.at.every((v, k) => Math.abs(v - cubeOf(key, ROOT).center[k]) <= 128)).toBe(true);
    for (let n = 1; n <= key.length; n++) {
      sub.set(key.slice(0, n), (sub.get(key.slice(0, n)) ?? 0) + cube.stars);
    }
    centroids.set(key, cube.centroid === undefined ? cube.at : cube.centroid);
  }
  const keys = [...sub.keys()];
  return parseIndex({
    format: "arcosmos-gaia-octree",
    version: 1,
    catalog: "gaia-dr4",
    root: ROOT,
    capacity: 1_000,
    record: { bytes: RECORD_BYTES },
    stars: sub.get("r") ?? 0,
    nodes: {
      key: keys,
      count: keys.map((k) => Math.min(1_000, sub.get(k)!)),
      abs_g_min: keys.map(() => -2),
      abs_g_max: keys.map(() => 12),
      sub_count: keys.map((k) => sub.get(k)!),
      sub_centroid: keys.map((k) => centroids.get(k) ?? null),
    },
  });
}

const A: Cube = { at: [1_000, 10, 0], stars: 100_000, centroid: [1_010, 20, 5] };
/** In A's direction and distance shell, with fewer stars. */
const B: Cube = { at: [1_200, 100, 0], stars: 50_000 };
const C: Cube = { at: [-500, 0, 0], stars: 20_000 };
/** No centroid, as in an early build: placed at its cube's middle. */
const H: Cube = { at: [0, -2_000, 0], stars: 30_000, centroid: null };
/** Too few stars: under 3% of A's. */
const FEW: Cube = { at: [0, 600, 0], stars: 2_000 };
/** Too far from the plane. */
const HIGH: Cube = { at: [300, 0, 600], stars: 80_000 };
/** Too near the Sun. */
const NEAR: Cube = { at: [50, 50, 0], stars: 90_000 };
/** Beyond the farthest shell. */
const FAR: Cube = { at: [6_000, 0, 0], stars: 60_000 };

const INDEX = indexOf([A, B, C, H, FEW, HIGH, NEAR, FAR]);

describe("populatedPlaces", () => {
  it("takes each direction and distance's most populated cube, at its light, nearest first", () => {
    const places = populatedPlaces(INDEX);
    const middle = cubeOf(keyAt(H.at), ROOT).center;
    expect(places.map((p) => p.at)).toEqual([C.at, A.centroid, middle]);
    expect(places.map((p) => p.stars)).toEqual([C.stars, A.stars, H.stars]);
    places.forEach((p) => expect(p.distance).toBeCloseTo(Math.hypot(...p.at), 9));
  });

  it("finds nothing in an index with no stars", () => {
    expect(populatedPlaces(indexOf([]))).toEqual([]);
  });
});

describe("populatedField", () => {
  it("counts the stars in the cube holding a point: none outside the octree or in an empty cube", () => {
    const { starsAround, places } = populatedField(INDEX);
    expect(places).toEqual(populatedPlaces(INDEX));
    expect(starsAround([1_000, 10, 0])).toBe(A.stars);
    expect(starsAround([1_200, 100, 0])).toBe(B.stars);
    expect(starsAround([1_100, 500, 100])).toBe(0);
    expect(starsAround([9_000, 0, 0])).toBe(0);
  });
});
