import { describe, expect, it } from "vite-plus/test";
import {
  covered,
  exploreRadius,
  insideSearch,
  intact,
  reachable,
  sphereQuery,
  VOLUME_RADIUS_PC,
} from "./explore";
import { heliocentric, icrsOf, type Vec3 } from "./stars";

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

describe("exploration", () => {
  it("counts a sphere as loaded only while all its stars are kept", () => {
    const sphere = (x: number, stars: string[]) => ({
      center: [x, 0, 0] as Vec3,
      radius: 5,
      stars,
    });
    // Two small spheres' stars went to make room for the third's.
    const spheres = [sphere(0, ["a"]), sphere(50, ["b", "c"]), sphere(90, ["c", "d"])];
    expect(intact(spheres, new Set(["c", "d"]))).toEqual([spheres[2]]);
    // One with no stars has none to lose.
    expect(intact([sphere(0, [])], new Set())).toHaveLength(1);
  });

  it("loads about the camera's distance, within 4 and 25 pc", () => {
    expect(exploreRadius(10)).toBeCloseTo(9, 9);
    expect(exploreRadius(1)).toBe(4);
    expect(exploreRadius(500)).toBe(25);
  });

  it("skips a sphere whose middle a loaded one already holds", () => {
    const loaded = [{ center: [0, 0, 0] as Vec3, radius: 20 }];
    expect(covered([5, 0, 0], 10, loaded)).toBe(true);
    expect(covered([18, 0, 0], 10, loaded)).toBe(false);
    expect(covered([5, 0, 0], 40, loaded)).toBe(false);
    expect(covered([5, 0, 0], 10, [])).toBe(false);
  });

  it("loads nothing while the focus is inside the search's sphere", () => {
    // The opening view of a 20 ly search: the focus at the center, the camera 3.4 radii out.
    expect(insideSearch([0, 0, 0], 6.13)).toBe(true);
    expect(insideSearch([3, -4, 0], 6.13)).toBe(true);
    expect(insideSearch([3, -4, 4], 6.13)).toBe(false);
  });

  it("knows where the nearby-stars table ends", () => {
    const sun: Vec3 = [10, 0, 0]; // the map's center 10 pc from the Sun
    expect(reachable([10, 50, 0], 10, sun)).toBe(true);
    expect(reachable([10, VOLUME_RADIUS_PC + 9, 0], 10, sun)).toBe(true);
    expect(reachable([10, VOLUME_RADIUS_PC + 11, 0], 10, sun)).toBe(false);
  });

  it("asks GET /sky/nearby for the sphere where the map has it", () => {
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
