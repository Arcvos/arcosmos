// Where the Gaia field's stars are: places spread around the Sun, each where many of the
// octree's stars lie, for the movie to fly through (movie.ts). Read from the index alone, so no
// star is fetched to find them.
//
// The octree's cubes of about PLACE_CELL_PC a side are binned by direction (galactic longitude,
// SECTORS of them) and distance from the Sun (SHELLS). Each bin gives its most populated cube,
// if it holds enough stars, at the centroid of its stars' light (the index's sub_centroid): where
// a cube's luminous stars are, its clusters and associations, rather than its middle. So the
// places reach every direction and out to several kiloparsecs, where a weighted choice of cubes
// would crowd toward the galactic center 1 to 2 kpc away, where most of Gaia's stars are.
import type { Vec3 } from "#/components/apps/nearby/space";
import type { FieldIndex } from "./octree";

/** About how big a place is: the edge of the octree's cubes it's chosen from, pc. */
export const PLACE_CELL_PC = 256;
/** Distance shells from the Sun, pc: a place in each between its bounds. */
const SHELLS = [150, 400, 900, 1_800, 3_000, 4_500];
/** Directions around the Sun, in galactic longitude. */
const SECTORS = 12;
/** A place's cube holds at least this share of the most populated cube's stars. */
const MIN_SHARE = 0.03;
/**
 * The farthest from the galactic plane a place lies, pc. Gaia's stars are in the disk; above
 * it, the octree's cubes hold few, mostly placed by model distances.
 */
const MAX_HEIGHT_PC = 400;

export interface PopulatedPlace {
  /** Heliocentric, as the octree's frame: pc, galactic axes. */
  at: Vec3;
  /** How far from the Sun, pc. */
  distance: number;
  /** The stars in its cube. */
  stars: number;
}

/** Where the octree's stars are: its populated places, and how many stars lie around a point. */
export interface PopulatedField {
  /** Nearest the Sun first. */
  places: PopulatedPlace[];
  /** The stars in the octree's place-sized cube holding `at` (heliocentric, pc): 0 outside it. */
  starsAround: (at: Vec3) => number;
}

/** The level of an index's place-sized cubes (PLACE_CELL_PC). */
function placeLevel(index: FieldIndex) {
  const edge = index.nodes[index.root].half * 2;
  return Math.max(1, Math.round(Math.log2(edge / PLACE_CELL_PC)));
}

/** What an octree's index says of where its stars are. */
export function populatedField(index: FieldIndex): PopulatedField {
  const level = placeLevel(index);
  const root = index.nodes[index.root];
  const edge = root.half * 2;
  const min: Vec3 = [
    root.center[0] - root.half,
    root.center[1] - root.half,
    root.center[2] - root.half,
  ];
  return {
    places: populatedPlaces(index),
    starsAround: (at) => {
      // The cube's key: an octant digit per level (octree.ts, cubeOf), x as 4, y 2, z 1.
      let key = "r";
      const cell = edge / 2 ** level;
      const i = at.map((v, k) => Math.floor((v - min[k]) / cell));
      if (i.some((v) => v < 0 || v >= 2 ** level)) return 0;
      for (let l = level - 1; l >= 0; l--) {
        key += String(((i[0] >> l) & 1) * 4 + ((i[1] >> l) & 1) * 2 + ((i[2] >> l) & 1));
      }
      const id = index.byKey.get(key);
      return id === undefined ? 0 : index.nodes[id].subCount;
    },
  };
}

/** The places of an octree's index, nearest the Sun first. */
export function populatedPlaces(index: FieldIndex): PopulatedPlace[] {
  const level = placeLevel(index);
  const cubes = index.nodes.filter((n) => n.level === level && n.subCount > 0);
  const most = Math.max(0, ...cubes.map((n) => n.subCount));
  const best = new Map<number, PopulatedPlace>();
  for (const node of cubes) {
    if (node.subCount < most * MIN_SHARE) continue;
    const at = node.centroid ?? node.center;
    if (Math.abs(at[2]) > MAX_HEIGHT_PC) continue;
    const distance = Math.hypot(...at);
    const shell = SHELLS.findIndex((s, i) => i > 0 && distance < s) - 1;
    if (shell < 0 || distance < SHELLS[0]) continue;
    const longitude = (Math.atan2(at[1], at[0]) + 2 * Math.PI) % (2 * Math.PI);
    const sector = Math.min(SECTORS - 1, Math.floor((longitude / (2 * Math.PI)) * SECTORS));
    const bin = shell * SECTORS + sector;
    const held = best.get(bin);
    if (!held || node.subCount > held.stars) {
      best.set(bin, { at: [...at], distance, stars: node.subCount });
    }
  }
  return [...best.values()].sort((a, b) => a.distance - b.distance);
}
