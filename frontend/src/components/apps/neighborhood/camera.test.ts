import { describe, expect, it } from "vite-plus/test";
import {
  eyeOf,
  flight,
  frameOf,
  galaxyCamera,
  initialCamera,
  liftBy,
  moveBy,
  panBy,
  remoteness,
  starCamera,
  zoomAt,
  type Camera,
  type View,
} from "./camera";
import type { Vec3 } from "./stars";

const view: View = { width: 1200, height: 800 };
const limits = { min: 0.1, max: 1e5 };

/** Where p lands on screen, CSS pixels from the top left, as map.ts's projector puts it. */
function screen(camera: Camera, p: Vec3) {
  const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view);
  const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const depth = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
  return {
    x: view.width / 2 + ((v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / depth) * focal,
    y: view.height / 2 - ((v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / depth) * focal,
  };
}

const camera: Camera = { focus: [3, -2, 1], yaw: 0.7, pitch: 0.4, distance: 20 };

describe("the camera", () => {
  it("sits its distance from the focus and looks at it, centered on screen", () => {
    const eye = eyeOf(camera);
    const f = camera.focus;
    expect(Math.hypot(eye[0] - f[0], eye[1] - f[1], eye[2] - f[2])).toBeCloseTo(20, 9);
    const s = screen(camera, f);
    expect(s.x).toBeCloseTo(view.width / 2, 9);
    expect(s.y).toBeCloseTo(view.height / 2, 9);
  });

  it("keeps up toward the north galactic pole", () => {
    const { up } = frameOf(camera, view);
    expect(up[2]).toBeGreaterThan(0);
    // A point above the focus appears above it on screen.
    expect(screen(camera, [3, -2, 2]).y).toBeLessThan(view.height / 2);
  });

  it("measures how far it is from the map's center", () => {
    const at = initialCamera(6);
    expect(remoteness(at)).toBeCloseTo(at.distance, 9);
  });
});

describe("zoomAt", () => {
  it("keeps the point under the cursor where it is on screen, in and out", () => {
    for (const factor of [0.5, 0.8, 1.25, 3]) {
      const x = 900;
      const y = 250;
      const zoomed = zoomAt(camera, view, x, y, factor, limits);
      expect(zoomed.distance).toBeCloseTo(camera.distance * factor, 9);
      // The point under the cursor at the focus's depth stays put.
      const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view);
      const sx = (x - view.width / 2) / focal;
      const sy = -(y - view.height / 2) / focal;
      const d = camera.distance;
      const anchor: Vec3 = [0, 1, 2].map(
        (i) => eye[i] + (f[i] + sx * r[i] + sy * u[i]) * d,
      ) as Vec3;
      const s = screen(zoomed, anchor);
      expect(s.x).toBeCloseTo(x, 6);
      expect(s.y).toBeCloseTo(y, 6);
    }
  });

  it("zooms about the focus when the cursor is at the middle", () => {
    const zoomed = zoomAt(camera, view, view.width / 2, view.height / 2, 0.5, limits);
    zoomed.focus.forEach((v, i) => expect(v).toBeCloseTo(camera.focus[i], 9));
  });

  it("stays within its limits, scaling the focus's move to match", () => {
    const zoomed = zoomAt(camera, view, 100, 100, 1000, { min: 1, max: 40 });
    expect(zoomed.distance).toBe(40);
  });
});

describe("panBy", () => {
  it("moves what lies at the focus's depth with the pointer", () => {
    const panned = panBy(camera, view, 120, -45);
    const s = screen(panned, camera.focus);
    expect(s.x).toBeCloseTo(view.width / 2 + 120, 6);
    expect(s.y).toBeCloseTo(view.height / 2 - 45, 6);
    expect(panned.distance).toBe(camera.distance);
  });
});

describe("moveBy", () => {
  it("walks the focus along the plane the way the camera faces", () => {
    const moved = moveBy(camera, 0.5, 0, 0);
    // Ahead is away from the camera, level with the plane.
    const { forward } = frameOf(camera, view);
    const step = moved.focus.map((v, i) => v - camera.focus[i]);
    expect(step[2]).toBeCloseTo(0, 12);
    expect(Math.hypot(...step)).toBeCloseTo(0.5 * camera.distance, 9);
    expect(step[0] * forward[0] + step[1] * forward[1]).toBeGreaterThan(0);
  });

  it("moves right on screen, and up toward the pole", () => {
    expect(screen(camera, moveBy(camera, 0, 0.2, 0).focus).x).toBeGreaterThan(view.width / 2);
    const lifted = moveBy(camera, 0, 0, 0.3);
    expect(lifted.focus[2] - camera.focus[2]).toBeCloseTo(0.3 * camera.distance, 9);
  });
});

describe("liftBy", () => {
  it("raises the focus toward the pole for a drag up, lowers it for one down", () => {
    const { focal } = frameOf(camera, view);
    const up = liftBy(camera, view, -50);
    expect(up.focus[2] - camera.focus[2]).toBeCloseTo((50 * camera.distance) / focal, 9);
    expect(up.focus[0]).toBe(camera.focus[0]);
    expect(up.focus[1]).toBe(camera.focus[1]);
    const down = liftBy(camera, view, 50);
    expect(down.focus[2]).toBeLessThan(camera.focus[2]);
  });
});

describe("flight", () => {
  const sun: Vec3 = [0, 0, 0];
  const start = initialCamera(6.13);

  it("starts where it is and ends where it's going", () => {
    for (const to of [galaxyCamera(start, sun), starCamera(start, [4, -3, 1], 6.13), start]) {
      const path = flight(start, to);
      const a = path.at(0);
      const b = path.at(1);
      a.focus.forEach((v, i) => expect(v).toBeCloseTo(start.focus[i], 6));
      expect(a.distance).toBeCloseTo(start.distance, 6);
      b.focus.forEach((v, i) => expect(v).toBeCloseTo(to.focus[i], 6));
      expect(b.distance).toBeCloseTo(to.distance, 6);
      expect(b.pitch).toBeCloseTo(to.pitch, 9);
    }
  });

  it("pulls back to cross far, rather than skimming across close up", () => {
    // From one star to another 30 pc away, both orbited 3 pc out.
    const a: Camera = { focus: [0, 0, 0], yaw: 0, pitch: 0.3, distance: 3 };
    const b: Camera = { ...a, focus: [30, 0, 0] };
    const mid = flight(a, b).at(0.5);
    expect(mid.distance).toBeGreaterThan(3 * 3);
    expect(mid.focus[0]).toBeCloseTo(15, 0);
  });

  it("zooms straight out to the Galaxy along the way, never overshooting it", () => {
    const path = flight(start, galaxyCamera(start, sun));
    let last = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const c = path.at(t);
      expect(c.distance).toBeGreaterThan(0);
      expect(c.distance).toBeLessThanOrEqual(44_000 * 1.0001);
      expect(c.distance).toBeGreaterThanOrEqual(last * 0.999);
      last = c.distance;
    }
    expect(path.duration).toBeGreaterThanOrEqual(700);
    expect(path.duration).toBeLessThanOrEqual(3000);
  });

  it("turns the short way round", () => {
    const a: Camera = { ...start, yaw: 3 };
    const b: Camera = { ...start, yaw: -3 };
    const end = flight(a, b).at(1);
    // 3 to -3 the short way is up through pi, a turn of about 0.28.
    expect(end.yaw - a.yaw).toBeCloseTo(2 * Math.PI - 6, 9);
  });
});
