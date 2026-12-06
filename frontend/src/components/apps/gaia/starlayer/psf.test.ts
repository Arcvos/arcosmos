import { describe, expect, it } from "vite-plus/test";
import { FIELD_FAINT_SLOPE, fieldLight, PSF_FWHM, PSF_NORM, psf, psfRadius } from "./psf";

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

  // Dim stars (red dwarfs a few parsecs off) are lifted, but never past a brighter star.
  it("lifts the light of stars fainter than the exposure, keeping their order", () => {
    expect(fieldLight(8, 8)).toBe(1);
    for (const m of [-2, 3, 7.5]) expect(fieldLight(m, 8)).toBeCloseTo(10 ** (-0.4 * (m - 8)), 10);
    let last = Infinity;
    for (let m = 8.5; m <= 17; m += 0.5) {
      const light = fieldLight(m, 8);
      expect(light).toBeGreaterThan(10 ** (-0.4 * (m - 8)));
      expect(light).toBeLessThan(last);
      last = light;
    }
    expect(fieldLight(9, 8) / fieldLight(10, 8)).toBeCloseTo(10 ** (0.4 * FIELD_FAINT_SLOPE), 10);
  });

  it("finds where the light falls to a level", () => {
    for (const peak of [0.01, 1, 40, 1e6]) {
      const r = psfRadius(peak, 1 / 4096);
      expect(peak * psf(r)).toBeCloseTo(1 / 4096, 8);
    }
    expect(psfRadius(0.5, 1)).toBe(0);
  });
});
