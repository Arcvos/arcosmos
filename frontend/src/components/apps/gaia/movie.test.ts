import { describe, expect, it } from "vite-plus/test";
import type { Camera } from "./camera";
import { driftAt, farthest, movie, seeded, type MovieSet } from "./movie";
import type { Vec3 } from "./stars";

/**
 * Every star within 100 pc of a Sun 8 pc from the map's center, as movieSetOf gives it: the
 * map's center first among the sights, then others scattered through the set.
 */
function set(): MovieSet {
  const random = seeded(7);
  const middle: Vec3 = [8, -3, 1];
  const sights: Vec3[] = Array.from({ length: 40 }, () => {
    const r = 100 * Math.cbrt(random());
    const z = 2 * random() - 1;
    const a = 2 * Math.PI * random();
    const s = Math.sqrt(1 - z * z);
    return [middle[0] + r * s * Math.cos(a), middle[1] + r * s * Math.sin(a), middle[2] + r * z];
  });
  return { middle, reach: 100, sights: [[0, 0, 0], ...sights], near: 10.7 };
}

/** The map's opening camera on every star: outside them, 340 pc from the center. */
const OUTSIDE: Camera = { focus: [0, 0, 0], yaw: Math.PI - 0.87, pitch: 0.32, distance: 340 };
const AMONG: Camera = { focus: [20, 10, 0], yaw: 1, pitch: 0.2, distance: 25 };

/** The movie sampled at 60 frames a second for `seconds`. */
function frames(seconds: number, seed = 1, start = OUTSIDE) {
  const m = movie(set(), start, seed);
  const out: Camera[] = [];
  for (let i = 0; i <= seconds * 60; i++) out.push(m.at(i / 60));
  return { cameras: out, kinds: m.kinds };
}

function expectCameraClose(actual: Camera, expected: Camera) {
  actual.focus.forEach((v, k) => expect(v).toBeCloseTo(expected.focus[k], 6));
  expect(actual.yaw).toBeCloseTo(expected.yaw, 9);
  expect(actual.pitch).toBeCloseTo(expected.pitch, 9);
  expect(actual.distance).toBeCloseTo(expected.distance, 6);
}

describe("movie", () => {
  it("starts where the camera was", () => {
    expectCameraClose(frames(0).cameras[0], OUTSIDE);
    expectCameraClose(frames(0, 1, AMONG).cameras[0], AMONG);
  });

  it("dives in to the map's center when it starts outside the stars, else looks around", () => {
    const outside = frames(30);
    expect(outside.kinds[0]).toBe("visit");
    const landed = outside.cameras.find((c) => c.distance <= set().near * 2.001);
    expect(landed).toBeDefined();
    landed!.focus.forEach((v) => expect(Math.abs(v)).toBeLessThan(1e-6));
    expect(frames(1, 1, AMONG).kinds[0]).toBe("orbit");
  });

  it("moves smoothly from frame to frame for ten minutes: no jumps between shots", () => {
    const { cameras } = frames(600);
    for (let i = 1; i < cameras.length; i++) {
      const a = cameras[i - 1];
      const b = cameras[i];
      const moved = Math.hypot(...b.focus.map((v, k) => v - a.focus[k]));
      // A sixtieth of a second: the focus moves at most about 1% of the view (well under a
      // view a second), the angles and zoom little.
      expect(moved / a.distance, `frame ${i}`).toBeLessThan(0.0105);
      expect(Math.abs(b.yaw - a.yaw), `frame ${i}`).toBeLessThan(0.01);
      expect(Math.abs(b.pitch - a.pitch), `frame ${i}`).toBeLessThan(0.02);
      expect(Math.abs(Math.log(b.distance / a.distance)), `frame ${i}`).toBeLessThan(0.03);
    }
  });

  it("stays among the stars once in, no nearer its focus than the map allows", () => {
    const s = set();
    const { cameras } = frames(600);
    // The dive in lasts at most 24 s.
    for (const c of cameras.slice(60 * 24)) {
      const fromMiddle = Math.hypot(...c.focus.map((v, k) => v - s.middle[k]));
      expect(fromMiddle).toBeLessThan(s.reach * 1.3);
      expect(c.distance).toBeGreaterThanOrEqual(s.near * 0.999);
      expect(c.distance).toBeLessThanOrEqual(farthest(s) * 1.001);
      expect(c.pitch).toBeGreaterThanOrEqual(-0.31);
      expect(c.pitch).toBeLessThanOrEqual(0.91);
    }
  });

  it("visits sights, glides, pulls back for vistas and orbits, a flight followed by an orbit", () => {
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
