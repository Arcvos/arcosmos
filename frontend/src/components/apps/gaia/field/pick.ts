// A Gaia field star picked or hovered on the map (starlayer/renderer.ts, pick): its key, its
// record as the octree has it, and how it stands in the map's scene for its ring, its name
// and a flight to it (map.ts). The field draws the star itself; the scene only marks it.
import { starColor, starSize, type MapStar, type Vec3 } from "../stars";
import { FLAG_POE_UNDER_10, FLAG_RUWE, NO_COLOR, RECORD_BYTES } from "./octree";

/** One star's record, as gaia_octree.py writes it. */
export interface FieldRecord {
  /** Parsecs from the Sun, galactic axes (the map's, centered on the Sun). */
  position: Vec3;
  /** From G and 1000 / parallax; NaN without a G. */
  absG: number;
  /** BP − RP, mag; null without one. */
  bpRp: number | null;
  /** RUWE over 1.4: the astrometry may be off (FLAG_RUWE). */
  ruwe: boolean;
  /** Parallax over error under 10: the distance is uncertain by 10 to 20% (FLAG_POE_UNDER_10). */
  poeUnder10: boolean;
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
    poeUnder10: (flags & FLAG_POE_UNDER_10) !== 0,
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
    popular: false,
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

/** A field star clicked on the map: the star, and its Gaia DR3 source_id once its node's ids load. */
export interface FieldPick {
  star: FieldStar;
  sourceId: Promise<bigint>;
}
