import { describe, expect, it } from "vite-plus/test";
import { PSF_FWHM, PSF_NORM, psf, psfRadius } from "./psf";

describe("a field star's point-spread function", () => {
  it("is half its peak at half its width", () => {
    expect(psf(0)).toBe(1);
    expect(psf(PSF_FWHM / 2)).toBeCloseTo(0.5, 10);
  });

  // Sampled at pixel centers, the sum drifts a little with where the star falls; under 1%,
  // a moving star doesn't twinkle.
  it("holds a light of 1 over every pixel, wherever the star falls on them", () => {
    for (const [ox, oy] of [
      [0, 0],
      [0.5, 0.5],
      [0.25, 0.1],
    ]) {
      let sum = 0;
      for (let y = -400; y <= 400; y++) {
        for (let x = -400; x <= 400; x++) sum += PSF_NORM * psf(Math.hypot(x - ox, y - oy));
      }
      expect(Math.abs(sum - 1)).toBeLessThan(0.01);
    }
  });

  it("finds where the light falls to a level", () => {
    for (const peak of [0.01, 1, 40, 1e6]) {
      const r = psfRadius(peak, 1 / 4096);
      expect(peak * psf(r)).toBeCloseTo(1 / 4096, 8);
    }
    expect(psfRadius(0.5, 1)).toBe(0);
  });
});
