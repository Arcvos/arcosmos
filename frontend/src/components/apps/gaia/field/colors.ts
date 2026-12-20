// The Gaia field's colors: a table of BP − RP to sRGB, as the map colors its own stars
// (stars.ts, starColor), read by the field's shader (starlayer/shaders.ts, FIELD_VERTEX)
// from a 256 × 1 texture. A record's BP − RP picks its entry; the last is a star with none.
import { starColor, UNKNOWN_COLOR } from "#/components/apps/nearby/stars";

/** BP − RP of the first entry, and the step between entries, mag: -0.5 to 5.8 in 255 steps. */
export const COLOR_FROM = -0.5;
export const COLOR_STEP = 6.3 / 254;
export const COLOR_ENTRIES = 256;

/** The table, RGBA, 0-255: entry i is BP − RP = COLOR_FROM + i × COLOR_STEP, the last unknown. */
export function colorTable(): Uint8Array {
  const table = new Uint8Array(COLOR_ENTRIES * 4);
  for (let i = 0; i < COLOR_ENTRIES; i++) {
    const rgb = i === COLOR_ENTRIES - 1 ? UNKNOWN_COLOR : starColor(COLOR_FROM + i * COLOR_STEP);
    table.set([...rgb, 255], i * 4);
  }
  return table;
}
