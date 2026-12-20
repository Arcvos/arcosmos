import { describe, expect, it } from "vite-plus/test";
import {
  covered,
  exploreRadius,
  insideSearch,
  intact,
  reachable,
  VOLUME_RADIUS_PC,
} from "./explore";
import type { Vec3 } from "#/components/apps/nearby/space";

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
});
