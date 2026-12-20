// A Gaia field star picked or hovered on the map (starlayer/renderer.ts, pick): its key, its
// record as the octree has it, and how it stands in the map's scene for its ring, its name
// and a flight to it (map.ts). The field draws the star itself; the scene only marks it.
import { starColor } from "#/components/apps/nearby/stars";
import { starSize, type MapStar } from "../stars";
import type { Vec3 } from "#/components/apps/nearby/space";
import {
  FLAG_MODEL_DISTANCE,
  FLAG_POE_UNDER_10,
  FLAG_RUWE,
  FLAG_UNRELIABLE_ASTROMETRY,
  FLAG_UNRELIABLE_G,
  NO_COLOR,
  RECORD_BYTES,
  type GaiaRelease,
} from "./octree";

/** One star's record, as gaia_octree.py writes it. */
export interface FieldRecord {
  /** Parsecs from the Sun, galactic axes (the map's, centered on the Sun). */
  position: Vec3;
  /** From G and the distance the star is placed at; NaN without a G. */
  absG: number;
  /** BP − RP, mag; null without one. */
  bpRp: number | null;
  /** RUWE over 1.4: the astrometry may be off (FLAG_RUWE). */
  ruwe: boolean;
  /**
   * The distance is uncertain by over 10% (FLAG_POE_UNDER_10): a parallax under 10 times its
   * error, or a model distance whose percentiles reach more than 10% either side.
   */
  distanceUncertain: boolean;
  /** Placed by GSP-Phot's model distance, not a parallax (FLAG_MODEL_DISTANCE, DR4). */
  modelDistance: boolean;
  /** ESA flags its astrometry as unreliable (FLAG_UNRELIABLE_ASTROMETRY, DR4). */
  unreliableAstrometry: boolean;
  /** ESA flags its G-band photometry as unreliable (FLAG_UNRELIABLE_G, DR4). */
  unreliableG: boolean;
}

/** A field star, as the map's scene holds it once hovered or picked. */
export interface FieldStar {
  key: string;
  /** Its node's id in the index, and its place in the node: its line in the node's files. */
  node: number;
  index: number;
  record: FieldRecord;
}

const PREFIX = "gaia:";

/** A field star's key: its node's key (index.json) and its place in the node, stable across loads. */
export function fieldKey(nodeKey: string, index: number) {
  return `${PREFIX}${nodeKey}/${index}`;
}

export function isFieldKey(key: string | null | undefined): key is string {
  return key?.startsWith(PREFIX) ?? false;
}

/** Reads a record from its 20 bytes. */
export function readRecord(bytes: Uint8Array): FieldRecord {
  if (bytes.byteLength < RECORD_BYTES) throw new Error("A field record is 20 bytes.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, RECORD_BYTES);
  const bpRp = view.getInt16(16, true);
  const flags = view.getUint8(18);
  return {
    position: [view.getFloat32(0, true), view.getFloat32(4, true), view.getFloat32(8, true)],
    absG: view.getFloat32(12, true),
    bpRp: bpRp === NO_COLOR ? null : bpRp / 1000,
    ruwe: (flags & FLAG_RUWE) !== 0,
    distanceUncertain: (flags & FLAG_POE_UNDER_10) !== 0,
    modelDistance: (flags & FLAG_MODEL_DISTANCE) !== 0,
    unreliableAstrometry: (flags & FLAG_UNRELIABLE_ASTROMETRY) !== 0,
    unreliableG: (flags & FLAG_UNRELIABLE_G) !== 0,
  };
}

/** The star as the map marks it: its ring sized as the field draws it (map.ts, radiusOf). */
export function fieldMapStar(star: FieldStar, label: string): MapStar {
  const { record } = star;
  const absG = Number.isNaN(record.absG) ? null : record.absG;
  return {
    key: star.key,
    position: record.position,
    color: starColor(record.bpRp),
    size: starSize(absG),
    hollow: absG === null,
    host: false,
    uncertain: false,
    label,
    named: false,
    ...(absG !== null && { point: { absG, bpRp: record.bpRp } }),
    field: true,
  };
}

/**
 * The map's own stars as field records (gaia_octree.py's layout), so the field's shaders
 * draw and pick them as they do the field's: each drawn as a point of light, like every other
 * star. Only those with a `point`; `index` gives each record's star in `stars`.
 */
export function ownRecords(stars: readonly MapStar[]) {
  const drawn = stars.flatMap((s, i) => (s.point ? [i] : []));
  const bytes = new ArrayBuffer(drawn.length * RECORD_BYTES);
  const view = new DataView(bytes);
  drawn.forEach((i, r) => {
    const { position, point } = stars[i];
    const o = r * RECORD_BYTES;
    view.setFloat32(o, position[0], true);
    view.setFloat32(o + 4, position[1], true);
    view.setFloat32(o + 8, position[2], true);
    view.setFloat32(o + 12, point!.absG, true);
    const bpRp = point!.bpRp;
    view.setInt16(
      o + 16,
      bpRp === null ? NO_COLOR : Math.max(-32767, Math.min(32767, Math.round(bpRp * 1000))),
      true,
    );
    view.setUint8(o + 18, 0);
  });
  return { bytes, count: drawn.length, index: drawn };
}

/** A field star clicked on the map: the star, and its source_id once its node's ids load. */
export interface FieldPick {
  star: FieldStar;
  /** The release its source_id is from: the octree's. */
  release: GaiaRelease;
  sourceId: Promise<bigint>;
}
