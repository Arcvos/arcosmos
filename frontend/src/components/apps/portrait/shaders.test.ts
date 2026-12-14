import { describe, expect, it } from "vite-plus/test";
import {
  PULSAR_FRAGMENT,
  SKY_LAYERS,
  STAR_FRAGMENT,
  chainFragment,
  skyReach,
  skySpikeLength,
} from "./shaders";

describe("the portrait shaders", () => {
  it("read every texture at an explicit level", () => {
    // texture() takes derivatives, so ANGLE (Chrome and Edge on Windows) runs any branch
    // that calls it at every pixel. Reading the noise with textureLod halved the star's cost
    // (2026-12-14, 0.9 to 0.45 ms a frame at 1280 x 900 on an RTX 3070).
    for (const source of [STAR_FRAGMENT, chainFragment(4), PULSAR_FRAGMENT]) {
      expect(source).not.toMatch(/\btexture\s*\(/);
    }
  });
});

describe("the sky behind portraits", () => {
  it("keeps every star's light inside the cells each pixel looks in", () => {
    // skyLayer finds only the stars within 0.65 of a cell of a pixel, less the half pixel a
    // star moves to sit on a pixel's center: one reaching farther would be cut off square
    // where the pixels stop finding it.
    for (const layer of SKY_LAYERS) {
      expect(skyReach(layer.hi)).toBeLessThan(0.65 * layer.cell - 0.5);
    }
  });

  it("gives spikes only to the brightest layer's stars, none longer than 9 pixels", () => {
    // A star's spikes start where its middle saturates; the faint and middle layers never do.
    const [faint, middle, bright] = SKY_LAYERS;
    expect(skySpikeLength(faint.hi)).toBe(0);
    expect(skySpikeLength(middle.hi)).toBe(0);
    expect(skySpikeLength(bright.lo)).toBe(0);
    expect(skySpikeLength(bright.hi)).toBeGreaterThan(5);
    expect(skySpikeLength(bright.hi)).toBeLessThanOrEqual(9);
  });
});
