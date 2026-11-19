import { describe, expect, it } from "vite-plus/test";
import { GAP, canZoom, closeRadii, layoutAt, magnification, zoomBy, zoomRange } from "./layout";

const SUN_BETELGEUSE = [1, 694] as const;
const WIDE = 1.8;
const STEPS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];

/** The clear space between the two stars' edges. */
function gapOf(radii: readonly [number, number], aspect: number, t: number) {
  const l = layoutAt(radii, aspect, t);
  return l.centers[1][0] - l.radii[1] - (l.centers[0][0] + l.radii[0]);
}

describe("size comparison layout", () => {
  it("fits both stars in the frame at the widest view, the larger nearly filling its height", () => {
    for (const radii of [SUN_BETELGEUSE, [0.15, 1] as const, [1.7, 1] as const]) {
      for (const aspect of [0.55, 1, WIDE]) {
        const l = layoutAt(radii, aspect, 0);
        for (let i = 0; i < 2; i++) {
          expect(Math.abs(l.centers[i][0]) + l.radii[i]).toBeLessThanOrEqual(aspect / 2);
          expect(l.radii[i]).toBeLessThanOrEqual(0.5);
        }
      }
    }
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 0).radii[1]).toBeCloseTo(0.39, 5);
  });

  it("keeps their sizes in proportion and the gap between them at every zoom", () => {
    for (const t of STEPS) {
      const l = layoutAt(SUN_BETELGEUSE, WIDE, t);
      expect(l.radii[1] / l.radii[0]).toBeCloseTo(694, 6);
      expect(gapOf(SUN_BETELGEUSE, WIDE, t)).toBeCloseTo(GAP, 9);
    }
  });

  it("closes in on the smaller star, whichever side it's on, keeping it in view", () => {
    for (const radii of [SUN_BETELGEUSE, [694, 1] as const]) {
      const l = layoutAt(radii, WIDE, 1);
      const small = l.smaller;
      expect(l.radii[small]).toBe(1 / 4 / 1); // half the frame across
      expect(l.centers[small][0]).toBeCloseTo(0, 12);
      for (const t of STEPS) {
        const at = layoutAt(radii, WIDE, t);
        expect(Math.abs(at.centers[small][0]) + at.radii[small]).toBeLessThanOrEqual(WIDE / 2);
      }
    }
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 1).smaller).toBe(0);
    expect(layoutAt([2, 2], WIDE, 1).smaller).toBe(1);
  });

  it("sizes the closest view on the frame's shorter side, so a narrow frame keeps room beside it", () => {
    const narrow = 0.6;
    const l = layoutAt(SUN_BETELGEUSE, narrow, 1);
    expect(2 * l.radii[0]).toBeCloseTo(0.5 * narrow, 12);
    expect(l.centers[1][0] - l.radii[1]).toBeLessThan(narrow / 2); // the wall is in view
  });

  it("scales the view on a log scale between the widest and closest views", () => {
    const { fit, close } = zoomRange(SUN_BETELGEUSE, WIDE);
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 0).scale).toBeCloseTo(fit, 12);
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 1).scale).toBeCloseTo(close, 12);
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 0.5).scale).toBeCloseTo(Math.sqrt(fit * close), 12);
    expect(magnification(SUN_BETELGEUSE, WIDE, 1)).toBeCloseTo(close / fit, 9);
    expect(magnification(SUN_BETELGEUSE, WIDE, 0)).toBe(1);
  });

  it("zooms by a factor, within 0 and 1", () => {
    const t = zoomBy(SUN_BETELGEUSE, WIDE, 0, 2);
    expect(magnification(SUN_BETELGEUSE, WIDE, t)).toBeCloseTo(2, 9);
    expect(zoomBy(SUN_BETELGEUSE, WIDE, 0, 0.5)).toBe(0);
    expect(zoomBy(SUN_BETELGEUSE, WIDE, 0.99, 1e6)).toBe(1);
    // Nothing to zoom into: stays at the widest view.
    expect(zoomBy([1, 1], WIDE, 0, 2)).toBe(0);
  });

  it("offers a zoom only when the sizes differ enough", () => {
    expect(canZoom(SUN_BETELGEUSE, WIDE)).toBe(true);
    expect(canZoom([1, 1.2], WIDE)).toBe(false);
    expect(zoomRange([1, 1.2], WIDE).close).toBe(zoomRange([1, 1.2], WIDE).fit);
  });

  it("sizes surface detail for the closest view", () => {
    expect(closeRadii(SUN_BETELGEUSE)).toEqual([0.25, 0.25 * 694]);
  });

  it("clamps a zoom outside 0 to 1", () => {
    expect(layoutAt(SUN_BETELGEUSE, WIDE, -1)).toEqual(layoutAt(SUN_BETELGEUSE, WIDE, 0));
    expect(layoutAt(SUN_BETELGEUSE, WIDE, 2)).toEqual(layoutAt(SUN_BETELGEUSE, WIDE, 1));
  });
});
