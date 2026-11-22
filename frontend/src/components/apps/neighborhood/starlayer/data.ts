// The stars the GPU draws (renderer.ts), packed for it: one record of STAR_BYTES per star,
// interleaved in one ArrayBuffer, so a set of millions is one allocation and one upload, and
// nothing per star lives in JavaScript. The map's own stars are packed from MapStar here;
// larger sets (allStars.ts, and later Gaia tiles) are written in this layout directly.
import type { MapStar } from "../stars";

/**
 * Bytes per star:
 * - 0: position, 3 × float32, parsecs from the map's center, galactic axes (stars.ts);
 * - 12: color, 3 × uint8 sRGB, and flags, 1 × uint8;
 * - 16: size, float32, the radius in CSS pixels at the camera's own distance (stars.ts).
 */
export const STAR_BYTES = 20;

/** Flags, in byte 15: drawn as an open circle (no Gaia G); has planets; parallax uncertain. */
export const HOLLOW = 1;
export const HOST = 2;
export const UNCERTAIN = 4;

export interface StarData {
  count: number;
  /** count × STAR_BYTES bytes. */
  bytes: ArrayBuffer;
}

/** Packs the map's stars, in order: a star's index in `stars` is its index on the GPU. */
export function packStars(stars: readonly MapStar[]): StarData {
  const bytes = new ArrayBuffer(stars.length * STAR_BYTES);
  const floats = new Float32Array(bytes);
  const u8 = new Uint8Array(bytes);
  stars.forEach((star, i) => {
    const f = (i * STAR_BYTES) / 4;
    floats[f] = star.position[0];
    floats[f + 1] = star.position[1];
    floats[f + 2] = star.position[2];
    const b = i * STAR_BYTES + 12;
    u8[b] = star.color[0];
    u8[b + 1] = star.color[1];
    u8[b + 2] = star.color[2];
    u8[b + 3] =
      (star.hollow ? HOLLOW : 0) | (star.host ? HOST : 0) | (star.uncertain ? UNCERTAIN : 0);
    floats[f + 4] = star.size;
  });
  return { count: stars.length, bytes };
}

/** Two packed sets as one, `a`'s stars first: a star of `b` at index i is at a.count + i. */
export function joinStars(a: StarData, b: StarData | undefined): StarData {
  if (!b || b.count === 0) return a;
  if (a.count === 0) return b;
  const bytes = new Uint8Array((a.count + b.count) * STAR_BYTES);
  bytes.set(new Uint8Array(a.bytes), 0);
  bytes.set(new Uint8Array(b.bytes), a.count * STAR_BYTES);
  return { count: a.count + b.count, bytes: bytes.buffer };
}
