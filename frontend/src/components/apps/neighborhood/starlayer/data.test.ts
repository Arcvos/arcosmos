import { describe, expect, it } from "vite-plus/test";
import type { MapStar } from "../stars";
import { HOLLOW, HOST, packStars, STAR_BYTES, UNCERTAIN } from "./data";

function star(fields: Partial<MapStar> = {}): MapStar {
  return {
    key: "cns5:1",
    position: [1.5, -2.25, 0.125],
    color: [255, 200, 150],
    size: 3.6,
    hollow: false,
    host: false,
    uncertain: false,
    label: "A star",
    named: false,
    popular: false,
    ...fields,
  };
}

describe("packStars", () => {
  it("writes one record of STAR_BYTES per star, in order", () => {
    const stars = [star(), star({ position: [-4, 5, -6], size: 1.1 }), star()];
    const { count, bytes } = packStars(stars);
    expect(count).toBe(3);
    expect(bytes.byteLength).toBe(3 * STAR_BYTES);
    const view = new DataView(bytes);
    const at = STAR_BYTES; // the second star
    expect(view.getFloat32(at, true)).toBe(-4);
    expect(view.getFloat32(at + 4, true)).toBe(5);
    expect(view.getFloat32(at + 8, true)).toBe(-6);
    expect(view.getFloat32(at + 16, true)).toBeCloseTo(1.1, 6);
  });

  it("keeps position to float32 precision and color exactly", () => {
    const { bytes } = packStars([star()]);
    const view = new DataView(bytes);
    expect(view.getFloat32(0, true)).toBe(1.5);
    expect(view.getFloat32(4, true)).toBe(-2.25);
    expect(view.getFloat32(8, true)).toBe(0.125);
    expect([view.getUint8(12), view.getUint8(13), view.getUint8(14)]).toEqual([255, 200, 150]);
  });

  it("sets each flag on its own bit", () => {
    const flags = (fields: Partial<MapStar>) =>
      new DataView(packStars([star(fields)]).bytes).getUint8(15);
    expect(flags({})).toBe(0);
    expect(flags({ hollow: true })).toBe(HOLLOW);
    expect(flags({ host: true })).toBe(HOST);
    expect(flags({ uncertain: true })).toBe(UNCERTAIN);
    expect(flags({ hollow: true, host: true, uncertain: true })).toBe(HOLLOW | HOST | UNCERTAIN);
  });

  it("packs nothing for no stars", () => {
    const { count, bytes } = packStars([]);
    expect(count).toBe(0);
    expect(bytes.byteLength).toBe(0);
  });
});
