import { describe, expect, it } from "vite-plus/test";
import { heliocentric, icrsOf, sphereQuery, type Vec3 } from "./space";

const length = (v: number[]) => Math.hypot(...v);

// Proxima Centauri as CNS5 places it.
const PROXIMA = { ra: 217.39232147200883, dec: -62.67607511676666, fromSun: 1.3019705311704333 };

describe("heliocentric", () => {
  it("keeps a star's distance from the Sun", () => {
    expect(length(heliocentric(PROXIMA, PROXIMA.fromSun))).toBeCloseTo(PROXIMA.fromSun, 12);
  });

  it("points x at the galactic center and z at the north galactic pole", () => {
    const center = heliocentric({ ra: 266.40499, dec: -28.93617 }, 1);
    expect(center[0]).toBeCloseTo(1, 6);
    expect(Math.abs(center[1])).toBeLessThan(1e-5);
    expect(Math.abs(center[2])).toBeLessThan(1e-5);
    const pole = heliocentric({ ra: 192.85948, dec: 27.12825 }, 1);
    expect(pole[2]).toBeCloseTo(1, 6);
  });

  it("puts the Sun, which has no position, at the origin", () => {
    expect(heliocentric(null, 0)).toEqual([0, 0, 0]);
  });
});

describe("icrsOf", () => {
  it("inverts heliocentric, for points all over the sky", () => {
    for (const [ra, dec, d] of [
      [0, 0, 10],
      [217.39, -62.68, 1.3],
      [101.29, -16.72, 2.64],
      [359.9, 89.5, 50],
      [180, -89.9, 3],
    ]) {
      const back = icrsOf(heliocentric({ ra, dec }, d));
      expect(back.ra).toBeCloseTo(ra, 9);
      expect(back.dec).toBeCloseTo(dec, 9);
      expect(back.distancePc).toBeCloseTo(d, 9);
    }
  });

  it("puts the galactic center at its ICRS place", () => {
    // l = 0, b = 0 is at RA 266.405, Dec -28.936 (ICRS, in Astropy's galactic frame).
    const { ra, dec } = icrsOf([8000, 0, 0]);
    expect(ra).toBeCloseTo(266.405, 2);
    expect(dec).toBeCloseTo(-28.936, 2);
  });
});

describe("sphereQuery", () => {
  it("asks GET /sky/nearby for a sphere, wherever the map centers", () => {
    // A star 2.64 pc away toward Sirius, on a map centered 1.3 pc away toward Alpha Centauri.
    const center = heliocentric({ ra: 217.39, dec: -62.68 }, 1.3);
    const sun: Vec3 = [-center[0], -center[1], -center[2]];
    const sirius = heliocentric({ ra: 101.29, dec: -16.72 }, 2.64);
    const onMap: Vec3 = [sirius[0] + sun[0], sirius[1] + sun[1], sirius[2] + sun[2]];
    const q = sphereQuery({ center: onMap, radius: 7.5 }, sun);
    expect(Number(q.ra)).toBeCloseTo(101.29, 5);
    expect(Number(q.dec)).toBeCloseTo(-16.72, 5);
    expect(q.distance).toBe("2.6400 pc");
    expect(q.radius).toBe("7.500 pc");
  });
});
