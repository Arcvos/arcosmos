import { describe, expect, it } from "vite-plus/test";
import { starSize } from "../stars";
import { flareOf, spikeLength } from "./flare";

describe("flareOf", () => {
  it("leaves red dwarfs plain and gives Sun-like stars and brighter all of it", () => {
    expect(flareOf(starSize(13))).toBe(0); // M5 V
    expect(flareOf(starSize(9.5))).toBe(0); // M2 V
    expect(flareOf(starSize(7))).toBeGreaterThan(0.2); // K5 V
    expect(flareOf(starSize(7))).toBeLessThan(0.6);
    expect(flareOf(starSize(4.67))).toBe(1); // the Sun
    expect(flareOf(starSize(-1))).toBe(1);
  });

  it("grows with luminosity", () => {
    let last = 0;
    for (let g = 12; g >= 3; g -= 0.25) {
      const flare = flareOf(starSize(g));
      expect(flare).toBeGreaterThanOrEqual(last);
      last = flare;
    }
  });
});

describe("spikeLength", () => {
  it("is none without a flare", () => {
    expect(spikeLength(5, 0)).toBe(0);
  });

  it("reaches a few radii, farther for a stronger flare, and no more than 56 px", () => {
    expect(spikeLength(5, 1)).toBe(25);
    expect(spikeLength(5, 0.3)).toBeLessThan(spikeLength(5, 1));
    expect(spikeLength(5, 0.01)).toBeGreaterThan(5);
    expect(spikeLength(20, 1)).toBe(56);
  });
});
