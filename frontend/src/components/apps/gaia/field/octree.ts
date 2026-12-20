// The Gaia field's octree (ingest/src/arcosmos_ingest/gaia_octree.py): its index, and each
// node's place. The octree is heliocentric, on the map's galactic axes, in parsecs. Each node
// holds the most luminous stars of its cube that no ancestor holds, brightest first, so a
// node's stars are never brighter than its parent's: detail adds as the camera nears.
import type { Vec3 } from "#/components/apps/nearby/space";

/** The cut an octree's stars were chosen by (gaia_slice.py, gaia_octree.py). */
interface OctreeCut {
  max_distance_pc?: number | null;
  min_parallax_over_error?: number;
  /** DR4: the column that places a star whose parallax falls short. */
  model_distance?: string;
}

/** index.json, as gaia_octree.py writes it (only what the app reads). */
export interface OctreeIndexJson {
  format: "arcosmos-gaia-octree";
  version: 1;
  /** Which Gaia release the stars and their ids are; Gaia DR3 when left out. */
  catalog?: "gaia-dr3" | "gaia-dr4";
  root: { min: Vec3; edge: number };
  capacity: number;
  /** `dr3_ids`: each node has dr3/<key>.bin, its stars' Gaia DR3 ids (DR4 octrees). */
  record: { bytes: number; dr3_ids?: string };
  stars: number;
  /** The cut the octree holds: the slice's, with the octree's own distance limit. */
  cut?: OctreeCut;
  /** What the build read, and its cut. */
  source?: { cut?: OctreeCut };
  nodes: {
    key: string[];
    count: number[];
    abs_g_min: (number | null)[];
    abs_g_max: (number | null)[];
    /** The stars in the node's cube, its descendants' included. */
    sub_count: number[];
    /**
     * Where the light of those stars is: their positions weighted by luminosity (absolute
     * G), null where none has a G. Left out by early builds.
     */
    sub_centroid?: (Vec3 | null)[];
  };
}

/** Bytes per star in a node's file: position (3 × float32), absolute G, BP − RP, flags. */
export const RECORD_BYTES = 20;
/** BP − RP in a record (int16, millimag) when the star has none. */
export const NO_COLOR = -32768;
/**
 * Flags in a record's byte 18. The octree sets the low bits; the app sets NO_G (its absolute G
 * is NaN, which shaders can't be trusted to test) and HIDDEN (drawn elsewhere).
 */
export const FLAG_RUWE = 1;
/**
 * The distance is uncertain by over 10%: a parallax under 10 times its error, or (DR4) GSP-Phot's
 * 16th to 84th percentiles more than 10% of its distance either side.
 */
export const FLAG_POE_UNDER_10 = 2;
/** DR4: placed by GSP-Phot's model distance, not its parallax. */
export const FLAG_MODEL_DISTANCE = 4;
/** DR4: ESA flags the astrometry as unreliable. */
export const FLAG_UNRELIABLE_ASTROMETRY = 8;
/** DR4: ESA flags the G-band mean flux as unreliable. */
export const FLAG_UNRELIABLE_G = 16;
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
  /** Its faintest star's absolute G, mag (UNLIT when none has a G). */
  faintest: number;
  /** The stars in its cube, its descendants' included. */
  subCount: number;
  /** Where their light is (the index's sub_centroid), else null. */
  centroid: Vec3 | null;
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
  /** Which stars the octree holds, as its build cut them. */
  sample: FieldSample;
  /** Whether each node has dr3/<key>.bin, its stars' Gaia DR3 ids, to hide the map's own by. */
  dr3Ids: boolean;
}

/** The release an octree's stars come from, as designations name it. */
export type GaiaRelease = "Gaia DR3" | "Gaia DR4";

/**
 * The stars an octree holds: from one Gaia release, within a distance of the Sun, placed by a
 * parallax precise enough or (DR4) else by GSP-Phot's model distance.
 */
export interface FieldSample {
  release: GaiaRelease;
  /** Null when there's no limit, or the index doesn't say. */
  maxDistancePc: number | null;
  /** Null when the index doesn't say. */
  minParallaxOverError: number | null;
  /** Stars whose parallax falls short are placed by GSP-Phot's model distance (DR4). */
  modelDistances: boolean;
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
  const {
    key,
    count,
    abs_g_min: brightest,
    abs_g_max: faintest,
    sub_count: subCount,
    sub_centroid: centroid,
  } = json.nodes;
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
      faintest: faintest[id] ?? UNLIT,
      subCount: subCount?.[id] ?? count[id],
      centroid: centroid?.[id] ?? null,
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
  const cut = json.cut ?? json.source?.cut;
  const sample: FieldSample = {
    release: json.catalog === "gaia-dr4" ? "Gaia DR4" : "Gaia DR3",
    maxDistancePc: typeof cut?.max_distance_pc === "number" ? cut.max_distance_pc : null,
    minParallaxOverError:
      typeof cut?.min_parallax_over_error === "number" ? cut.min_parallax_over_error : null,
    modelDistances: typeof cut?.model_distance === "string",
  };
  return {
    nodes,
    byKey,
    root,
    stars: json.stars,
    capacity: json.capacity,
    sample,
    dr3Ids: typeof json.record.dr3_ids === "string",
  };
}
