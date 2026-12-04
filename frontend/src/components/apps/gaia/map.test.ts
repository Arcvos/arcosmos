import { describe, expect, it } from "vite-plus/test";
import type { BulkStars } from "./allStars";
import { initialCamera, type Camera } from "./camera";
import { modelToMap } from "./galaxy/model";
import { CROWD_DIM_PC, CROWD_GONE_PC, fieldShown, galaxyView, scales, type Scene } from "./map";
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

describe("fieldShown", () => {
  const sun = scene(6, 12);
  const center = modelToMap([0, 0, 0], sun.sun);
  /** The camera orbiting `focus` from `distance` pc. */
  const around = (focus: Vec3, distance: number): Camera => ({ ...at(distance), focus });

  it("shows the field in full up close, around the Sun or the galactic center alike", () => {
    expect(fieldShown(at(20), sun, 20_000)).toBe(1);
    expect(fieldShown(around(center, 20), sun, 20_000)).toBe(1);
    expect(fieldShown(around(center, 1_000), sun, 20_000)).toBe(1);
  });

  it("gives way to the model as the camera pulls back to see the Galaxy whole", () => {
    let last = 1;
    for (const d of distances) {
      const shown = fieldShown(around(center, d), sun, 20_000);
      expect(shown).toBeLessThanOrEqual(last);
      last = shown;
    }
    expect(fieldShown(around(center, 8_000), sun, 20_000)).toBe(0);
    expect(fieldShown(around(center, 44_000), sun, 20_000)).toBe(0);
  });

  it("gives way where the focus leaves the octree's reach", () => {
    const far: Vec3 = [0, 30_000, 0];
    expect(fieldShown(around(far, 100), sun, 20_000)).toBe(0);
    expect(fieldShown(around(far, 100), sun, 40_000)).toBe(1);
    // Until the index says how far it reaches, only the zoom counts.
    expect(fieldShown(around(far, 100), sun, null)).toBe(1);
  });

  it("keeps the Milky Way behind as quiet as the field shows, giving the field its light", () => {
    const view = { width: 1440, height: 900 };
    const s = { ...sun, hovered: null, bare: false } as unknown as Scene;
    const close = galaxyView(
      around(center, 1_000),
      view,
      s,
      fieldShown(around(center, 1_000), s, 20_000),
    );
    expect(close.quiet).toBe(1);
    expect(close.field).toBe(1);
    const whole = galaxyView(
      around(center, 44_000),
      view,
      s,
      fieldShown(around(center, 44_000), s, 20_000),
    );
    expect(whole.quiet).toBe(0);
    expect(whole.field).toBe(0);
    // Without a field, the model's light is the map's backdrop, as in the neighborhood.
    expect(galaxyView(around(center, 1_000), view, s).field).toBe(0);
  });
});
