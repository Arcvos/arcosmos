import { describe, expect, it } from "vite-plus/test";
import { eyeOf, type Camera } from "./camera";
import type { PopulatedField, PopulatedPlace } from "./field/places";
import {
  driftAt,
  HIGHEST,
  LOWEST,
  movie,
  movieSetOf,
  populated,
  seeded,
  type MovieSet,
} from "./movie";
import type { MapStar } from "./stars";
import type { Vec3 } from "#/components/apps/nearby/space";

const DEG = Math.PI / 180;

/** A star `d` pc from the Sun at galactic longitude `l` and latitude `b`, degrees. */
function landmark(label: string, l: number, b: number, d: number): MapStar {
  const position: Vec3 = [
    d * Math.cos(b * DEG) * Math.cos(l * DEG),
    d * Math.cos(b * DEG) * Math.sin(l * DEG),
    d * Math.sin(b * DEG),
  ];
  return {
    key: label,
    position,
    color: [1, 1, 1],
    size: 3,
    hollow: false,
    host: false,
    uncertain: false,
    label,
    named: true,
  };
}

/** Some of the map's landmarks (landmarks.ts), near the Sun and far. */
const LANDMARKS = [
  landmark("Sun", 0, 0, 0),
  landmark("Sirius", 227.2, -8.9, 2.64),
  landmark("Vega", 67.4, 19.2, 7.68),
  landmark("Betelgeuse", 199.8, -9, 168),
  landmark("Rigel", 209.2, -25.2, 264),
  landmark("Antares", 351.9, 15.1, 170),
  landmark("Deneb", 84.3, 2, 433),
  landmark("Rho Cassiopeiae", 115.6, -4.4, 2_280),
];

/**
 * A field's places as field/places.ts finds them on the DR4 octree: one in each of 12
 * directions per distance shell out to 3 kpc, and a couple beyond, within 100 pc of the plane.
 */
function field(): PopulatedField {
  const random = seeded(11);
  const places: PopulatedPlace[] = [];
  const shells = [
    [200, 400],
    [400, 900],
    [900, 1_800],
    [1_800, 3_000],
    [3_000, 3_300],
  ];
  for (const [low, high] of shells) {
    for (let sector = 0; sector < 12; sector++) {
      if (low >= 3_000 && sector % 6) continue;
      const r = low + (high - low) * random();
      const l = ((sector + random()) / 12) * 2 * Math.PI;
      const at: Vec3 = [r * Math.cos(l), r * Math.sin(l), (random() - 0.5) * 200];
      places.push({ at, distance: Math.hypot(...at), stars: Math.round(2e5 * (0.2 + random())) });
    }
  }
  places.sort((a, b) => a.distance - b.distance);
  return { places, starsAround: (at) => (Math.hypot(...at) < 500 ? 1.5e5 : 5e4) };
}

const SET: MovieSet = movieSetOf({ sun: [0, 0, 0], landmarks: LANDMARKS }, field());
const FARTHEST_PLACE = Math.max(...SET.places.map((p) => Math.hypot(...p.at)));

/** The Gaia map's opening camera, close by the Sun. */
const AT_SUN: Camera = { focus: [0, 0, 0], yaw: Math.PI - 0.87, pitch: 0.32, distance: 20.8 };
/** The whole Milky Way in view (the map's Milky Way button). */
const MILKY_WAY: Camera = { focus: [8_150, 0, -20.8], yaw: 2.4, pitch: 0.9, distance: 44_000 };

/** The movie sampled at 60 frames a second for `seconds`. */
function frames(seconds: number, seed = 1, start = AT_SUN, set = SET) {
  const m = movie(() => set, start, seed);
  const cameras: Camera[] = [];
  for (let i = 0; i <= seconds * 60; i++) cameras.push(m.at(i / 60));
  return { cameras, kinds: m.kinds, visited: m.visited };
}

function expectCameraClose(actual: Camera, expected: Camera) {
  actual.focus.forEach((v, k) => expect(v).toBeCloseTo(expected.focus[k], 6));
  expect(actual.yaw).toBeCloseTo(expected.yaw, 9);
  expect(actual.pitch).toBeCloseTo(expected.pitch, 9);
  expect(actual.distance).toBeCloseTo(expected.distance, 6);
}

/** Galactic longitude of a point seen from the Sun, as one of eight directions. */
function octant(p: Vec3) {
  const l = (Math.atan2(p[1], p[0]) + 2 * Math.PI) % (2 * Math.PI);
  return Math.floor(l / (Math.PI / 4));
}

describe("movieSetOf", () => {
  it("lists the Sun, then the landmarks, then the field's places, in the map's frame", () => {
    const sun: Vec3 = [10, -20, 5];
    const moved = LANDMARKS.map((s) => ({
      ...s,
      position: s.position.map((v, k) => v + sun[k]) as Vec3,
    }));
    const f = field();
    const set = movieSetOf({ sun, landmarks: moved }, f);
    expect(set.home).toEqual(sun);
    expect(set.places[0].at).toEqual(sun);
    // The Sun is listed once, though it's a landmark too.
    expect(set.places.filter((p) => p.star)).toHaveLength(LANDMARKS.length);
    const regions = set.places.filter((p) => !p.star);
    expect(regions).toHaveLength(f.places.length);
    regions.forEach((p, i) =>
      p.at.forEach((v, k) => expect(v).toBeCloseTo(f.places[i].at[k] + sun[k], 9)),
    );
  });

  it("views a place from farther the farther it is from the Sun", () => {
    // The Sun's own landmark is left out as the Sun, so each landmark's place has its index.
    const star = (label: string) => SET.places[LANDMARKS.findIndex((s) => s.label === label)];
    expect(star("Sirius").view).toEqual([12, 36]);
    const rho = star("Rho Cassiopeiae");
    expect(rho.view[0]).toBeCloseTo(114, 6);
    expect(rho.view[1]).toBeCloseTo(342, 6);
    for (const region of SET.places.filter((p) => !p.star)) {
      const fromSun = Math.hypot(...region.at);
      expect(region.view[0]).toBeCloseTo(Math.max(150, 0.1 * fromSun), 6);
      expect(region.view[1]).toBeCloseTo(region.view[0] * 3, 6);
    }
  });

  it("weighs each place by its stars against the regions' median, within bounds", () => {
    for (const p of SET.places) {
      expect(p.richness).toBeGreaterThanOrEqual(0.3);
      expect(p.richness).toBeLessThanOrEqual(1.6);
    }
    // A landmark weighs the stars around it: more near the Sun, where the field is richer.
    const [sun] = SET.places;
    const rho = SET.places[LANDMARKS.length - 1];
    expect(sun.richness).toBeGreaterThan(rho.richness);
  });

  it("without a field, tours only the stars, weighed alike", () => {
    const set = movieSetOf({ sun: [0, 0, 0], landmarks: LANDMARKS }, null);
    expect(set.places).toHaveLength(LANDMARKS.length);
    expect(set.places.every((p) => p.star && p.richness === 1)).toBe(true);
  });
});

describe("populated", () => {
  it("holds the places and what's near them, not the empty disk beyond, nor high above it", () => {
    for (const p of SET.places) expect(populated(SET, p.at)).toBe(true);
    expect(populated(SET, [0, 0, 700])).toBe(false);
    expect(populated(SET, [9_000, 0, 0])).toBe(false);
  });
});

describe("movie", () => {
  it("starts where the camera was", () => {
    expectCameraClose(frames(0).cameras[0], AT_SUN);
    expectCameraClose(frames(0, 1, MILKY_WAY).cameras[0], MILKY_WAY);
  });

  it("dives in to the Sun from outside the field, else looks around", () => {
    for (const start of [MILKY_WAY, { ...AT_SUN, focus: [9_000, 0, 0] as Vec3, distance: 300 }]) {
      const outside = frames(40, 1, start);
      expect(outside.kinds[0]).toBe("visit");
      const landed = outside.cameras.find((c) => Math.hypot(...c.focus) < 1e-6);
      expect(landed).toBeDefined();
      expect(landed!.distance).toBeGreaterThanOrEqual(12 * 0.999);
      expect(landed!.distance).toBeLessThanOrEqual(36 * 1.001);
    }
    expect(frames(1).kinds[0]).toBe("orbit");
  });

  it("moves smoothly for ten minutes, never fast enough for the field to draw less", () => {
    for (const seed of [1, 2, 3]) {
      const { cameras } = frames(600, seed);
      for (let i = 1; i < cameras.length; i++) {
        const a = cameras[i - 1];
        const b = cameras[i];
        // The eye moves under 0.6 of its distance from the focus a second (field/loader.ts,
        // SPEED_EASY), so a hundredth of it a frame.
        const e0 = eyeOf(a);
        const e1 = eyeOf(b);
        const eye = Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]);
        expect(eye / a.distance, `seed ${seed}, frame ${i}`).toBeLessThan(0.01);
        expect(Math.abs(b.yaw - a.yaw), `seed ${seed}, frame ${i}`).toBeLessThan(0.01);
        expect(Math.abs(b.pitch - a.pitch), `seed ${seed}, frame ${i}`).toBeLessThan(0.01);
        expect(
          Math.abs(Math.log(b.distance / a.distance)),
          `seed ${seed}, frame ${i}`,
        ).toBeLessThan(0.01);
      }
    }
  });

  it("moves smoothly diving in from the whole Milky Way", () => {
    const { cameras } = frames(60, 1, MILKY_WAY);
    for (let i = 1; i < cameras.length; i++) {
      const a = cameras[i - 1];
      const b = cameras[i];
      const moved = Math.hypot(...b.focus.map((v, k) => v - a.focus[k]));
      expect(moved / a.distance, `frame ${i}`).toBeLessThan(0.02);
      expect(Math.abs(Math.log(b.distance / a.distance)), `frame ${i}`).toBeLessThan(0.02);
    }
  });

  it("stays low over the disk, among its stars, once in", () => {
    for (const start of [AT_SUN, MILKY_WAY]) {
      const { cameras } = frames(600, 2, start);
      // The dive in lasts at most 36 s.
      for (const c of cameras.slice(60 * 36)) {
        expect(c.distance).toBeGreaterThanOrEqual(LOWEST * 0.999);
        expect(c.distance).toBeLessThanOrEqual(HIGHEST * 1.001);
        expect(c.pitch).toBeGreaterThanOrEqual(-0.25 - 1e-9);
        expect(c.pitch).toBeLessThanOrEqual(0.6 + 1e-9);
        expect(Math.abs(c.focus[2])).toBeLessThanOrEqual(400 + 1e-6);
        expect(Math.hypot(...c.focus)).toBeLessThan(FARTHEST_PLACE * 1.35);
      }
    }
  });

  it("ranges kiloparsecs from the Sun, in many directions, and calls on landmarks", () => {
    let landmarks = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { cameras, visited } = frames(600, seed);
      const farthest = Math.max(...cameras.map((c) => Math.hypot(...c.focus)));
      expect(farthest, `seed ${seed}`).toBeGreaterThan(1_800);
      const directions = new Set(
        cameras.filter((c) => Math.hypot(...c.focus) > 300).map((c) => octant(c.focus)),
      );
      expect(directions.size, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      // It spreads: few visits land within 200 pc of the last.
      for (let i = 1; i < visited.length; i++) {
        const hop = Math.hypot(...visited[i].map((v, k) => v - visited[i - 1][k]));
        expect(hop, `seed ${seed}, visit ${i}`).toBeGreaterThan(50);
      }
      landmarks += visited.filter((p) =>
        LANDMARKS.some((s) => s.position.every((v, k) => v === p[k])),
      ).length;
    }
    expect(landmarks).toBeGreaterThanOrEqual(3);
  });

  it("visits places, glides, pulls back for vistas and orbits, a flight followed by an orbit", () => {
    const { kinds } = frames(900);
    for (const kind of ["visit", "glide", "vista", "orbit"]) expect(kinds).toContain(kind);
    kinds.forEach((kind, i) => {
      if ((kind === "visit" || kind === "vista") && i + 1 < kinds.length) {
        expect(kinds[i + 1]).toBe("orbit");
      }
    });
    // A vista at least every five shots after the last, give or take the orbit after a visit.
    let since = 0;
    for (const kind of kinds) {
      since = kind === "vista" ? 0 : since + 1;
      expect(since).toBeLessThanOrEqual(7);
    }
  });

  it("tours the stars alone without a field", () => {
    const set = movieSetOf({ sun: [0, 0, 0], landmarks: LANDMARKS }, null);
    const { cameras, visited } = frames(300, 1, AT_SUN, set);
    expect(visited.length).toBeGreaterThan(0);
    for (const c of cameras) expect(Number.isFinite(c.distance)).toBe(true);
  });

  it("asks again what it tours for each shot, so places that arrive later are visited", () => {
    let set = movieSetOf({ sun: [0, 0, 0], landmarks: LANDMARKS.slice(0, 3) }, null);
    const m = movie(() => set, AT_SUN, 5);
    m.at(30);
    set = SET;
    for (let t = 30; t <= 600; t += 1 / 60) m.at(t);
    const regions = SET.places.filter((p) => !p.star).map((p) => p.at);
    expect(m.visited.some((v) => regions.some((r) => r.every((x, k) => x === v[k])))).toBe(true);
  });

  it("plays the same movie for the same seed, and another for another", () => {
    const a = frames(120, 3).cameras;
    const b = frames(120, 3).cameras;
    const c = frames(120, 4).cameras;
    expect(b).toEqual(a);
    expect(c.at(-1)).not.toEqual(a.at(-1));
  });

  it("turns slowly over every shot, starting gently", () => {
    expect(driftAt(0)).toBe(0);
    expect(driftAt(1)).toBeLessThan(0.035 / 2);
    // Its speed is continuous where the ramp ends, then constant.
    expect((driftAt(4.001) - driftAt(3.999)) / 0.002).toBeCloseTo(0.035, 5);
    expect(driftAt(100) - driftAt(99)).toBeCloseTo(0.035, 9);
  });
});
