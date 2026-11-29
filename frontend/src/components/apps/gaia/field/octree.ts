// The Gaia field's octree (ingest/src/arcosmos_ingest/gaia_octree.py): its index, and each
// node's place. The octree is heliocentric, on the map's galactic axes, in parsecs. Each node
// holds the most luminous stars of its cube that no ancestor holds, brightest first, so a
// node's stars are never brighter than its parent's: detail adds as the camera nears.
import type { Vec3 } from "../stars";

/** index.json, as gaia_octree.py writes it (only what the app reads). */
export interface OctreeIndexJson {
  format: "arcosmos-gaia-octree";
  version: 1;
  root: { min: Vec3; edge: number };
  capacity: number;
  record: { bytes: number };
  stars: number;
  /** What the build read, and its cut. */
  source?: { cut?: { max_distance_pc?: number; min_parallax_over_error?: number } };
  nodes: {
    key: string[];
    count: number[];
    abs_g_min: (number | null)[];
    abs_g_max: (number | null)[];
    sub_count: number[];
  };
}

/** Bytes per star in a node's file: position (3 × float32), absolute G, BP − RP, flags. */
export const RECORD_BYTES = 20;
/** BP − RP in a record (int16, millimag) when the star has none. */
export const NO_COLOR = -32768;
/**
 * Flags in a record's byte 18. The octree sets RUWE and POE_UNDER_10; the app sets NO_G (its
 * absolute G is NaN, which shaders can't be trusted to test) and HIDDEN (drawn elsewhere).
 */
export const FLAG_RUWE = 1;
export const FLAG_POE_UNDER_10 = 2;
export const FLAG_NO_G = 64;
export const FLAG_HIDDEN = 128;

/** A node's brightest absolute G when it has no star with a G: never wanted. */
const UNLIT = 99;

export interface FieldNode {
  id: number;
  key: string;
  level: number;
  center: Vec3;
  /** Half the cube's edge, pc. */
  half: number;
  count: number;
  /** Its brightest star's absolute G, mag. */
  brightest: number;
  /** Its children's ids. */
  children: number[];
  /** Its parent's id; -1 for the root. */
  parent: number;
}

export interface FieldIndex {
  nodes: FieldNode[];
  byKey: Map<string, number>;
  root: number;
  stars: number;
  capacity: number;
  /** Which stars the octree holds, as its build cut them; null if the index doesn't say. */
  sample: FieldSample | null;
}

/** The stars an octree holds: within a distance of the Sun, with a parallax precise enough. */
export interface FieldSample {
  maxDistancePc: number;
  minParallaxOverError: number;
}

/** The cube of a node: its center and half its edge, from its key ("r" and one octant digit per level). */
export function cubeOf(
  key: string,
  root: { min: Vec3; edge: number },
): { center: Vec3; half: number } {
  const lo: Vec3 = [...root.min];
  let edge = root.edge;
  for (let i = 1; i < key.length; i++) {
    edge /= 2;
    const d = key.charCodeAt(i) - 48;
    if (d & 4) lo[0] += edge;
    if (d & 2) lo[1] += edge;
    if (d & 1) lo[2] += edge;
  }
  const half = edge / 2;
  return { center: [lo[0] + half, lo[1] + half, lo[2] + half], half };
}

export function parseIndex(json: OctreeIndexJson): FieldIndex {
  if (json.format !== "arcosmos-gaia-octree" || json.version !== 1) {
    throw new Error(`Not a Gaia octree this app reads: ${json.format} ${json.version}`);
  }
  if (json.record.bytes !== RECORD_BYTES) {
    throw new Error(`Records of ${json.record.bytes} bytes, not ${RECORD_BYTES}`);
  }
  const { key, count, abs_g_min: brightest } = json.nodes;
  const byKey = new Map<string, number>();
  const nodes: FieldNode[] = key.map((k, id) => {
    byKey.set(k, id);
    return {
      id,
      key: k,
      level: k.length - 1,
      ...cubeOf(k, json.root),
      count: count[id],
      brightest: brightest[id] ?? UNLIT,
      children: [],
      parent: -1,
    };
  });
  for (const node of nodes) {
    if (node.level === 0) continue;
    const parent = byKey.get(node.key.slice(0, -1));
    if (parent === undefined) throw new Error(`Node ${node.key} has no parent in the index`);
    node.parent = parent;
    nodes[parent].children.push(node.id);
  }
  const root = byKey.get("r");
  if (root === undefined) throw new Error("The index has no root node");
  const cut = json.source?.cut;
  const sample =
    cut &&
    typeof cut.max_distance_pc === "number" &&
    typeof cut.min_parallax_over_error === "number"
      ? { maxDistancePc: cut.max_distance_pc, minParallaxOverError: cut.min_parallax_over_error }
      : null;
  return { nodes, byKey, root, stars: json.stars, capacity: json.capacity, sample };
}
