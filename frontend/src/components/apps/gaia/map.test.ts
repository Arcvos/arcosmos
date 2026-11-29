import { describe, expect, it } from "vite-plus/test";
import type { BulkStars } from "./allStars";
import { initialCamera, type Camera } from "./camera";
import { CROWD_DIM_PC, CROWD_GONE_PC, scales } from "./map";
import type { MapStar, Vec3 } from "./stars";

/** A camera `distance` pc from the map's center, level with the plane. */
function at(distance: number): Camera {
  return { focus: [0, 0, 0], yaw: 0, pitch: 0, distance };
}

/** A scene of `own` stars of its own and `bulk` more, searched to `radiusPc`. */
function scene(radiusPc: number, own: number, bulk = 0, sun: Vec3 = [0, 0, 0]) {
  return {
    radiusPc,
    sun,
    stars: Array.from({ length: own }) as MapStar[],
    bulk: bulk ? ({ data: { count: bulk } } as unknown as BulkStars) : null,
  };
}

/** Every star in the nearby-stars table, around the Sun, as "All" draws it. */
const everything = scene(100, 1_000, 332_004);

/** Distances from 1 pc to 75 kpc, a few per factor of ten. */
const distances = Array.from({ length: 50 }, (_, i) => 10 ** (i / 10));

describe("scales", () => {
  it("fades a small sphere's stars once it shrinks to a speck", () => {
    const small = scene(3, 12);
    expect(scales(at(100), small).stars).toBe(1);
    expect(scales(at(300), small).stars).toBeGreaterThan(0);
    expect(scales(at(500), small).stars).toBe(0);
  });

  it("shows every star in the table in full from All's opening view", () => {
    expect(scales(initialCamera(100), everything).stars).toBeCloseTo(1, 2);
    // A center 100 pc from the Sun, the camera on the far side: nearly all of it.
    const offset = scene(100, 1_000, 332_004, [-100, 0, 0]);
    expect(scales(initialCamera(100), offset).stars).toBeGreaterThan(0.9);
  });

  it("hides every star in the table well before the Galaxy fills the view", () => {
    expect(scales(at(CROWD_GONE_PC), everything).stars).toBe(0);
    expect(scales(at(8_000), everything).stars).toBe(0);
    expect(scales(at(44_000), everything).stars).toBe(0);
  });

  it("never brightens the crowd's disc as the camera pulls back", () => {
    // The disc's area falls with the square of the distance, its light with `stars`.
    let last = Infinity;
    for (const d of distances.filter((d) => d >= CROWD_DIM_PC)) {
      const brightness = scales(at(d), everything).stars * d * d;
      expect(brightness).toBeLessThanOrEqual(last * (1 + 1e-9));
      last = brightness;
    }
  });

  it("measures a crowd from the Sun, so a long exploration keeps its stars", () => {
    // 30,000 stars explored around a 10 ly search, the camera 60 pc out: as without them.
    const explored = scene(3, 30_000);
    const plain = scene(3, 12);
    expect(scales(at(60), explored).stars).toBe(scales(at(60), plain).stars);
  });

  it("never shows the grid or the names without the stars", () => {
    for (const s of [scene(3, 12), scene(30, 10_000), everything]) {
      for (const d of distances) {
        const show = scales(at(d), s);
        expect(show.grid).toBeLessThanOrEqual(show.stars);
      }
    }
  });
});
