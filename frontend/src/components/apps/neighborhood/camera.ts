// The stellar neighborhood map's camera. It orbits a focus point, which the reader moves
// anywhere: panning it, walking it with the keys, zooming toward the cursor, flying it to a
// star or out to the galactic center. Up stays the north galactic pole, so the view can turn
// and move without losing its bearings. Every canvas draws from it (frameOf): the Milky Way,
// the stars and the labels.
//
// Lengths are parsecs, in the map's frame (stars.ts): from the map's center, galactic axes.
import { modelToMap } from "./galaxy/model";
import type { Vec3 } from "./stars";

export interface Camera {
  /** The point the camera orbits and looks at. */
  focus: Vec3;
  /** Around the galactic pole, radians; 0 looks from the galactic center's side. */
  yaw: number;
  /** Above the plane, radians. */
  pitch: number;
  /** From the focus. */
  distance: number;
}

/**
 * The canvas, in CSS pixels. The scene is centered on the whole canvas: the viewport's
 * panels float over the map rather than move it.
 */
export interface View {
  width: number;
  height: number;
}

const FOV = (40 * Math.PI) / 180;
export const MAX_PITCH = (88 * Math.PI) / 180;

/** The farthest the camera goes from its focus: the whole Galaxy in view, with room around it. */
const MAX_DISTANCE = 75_000;
/** Where "the Milky Way" takes the camera: far enough to fit the disk, looking down on it. */
const GALAXY_DISTANCE = 44_000;
const GALAXY_PITCH = 0.95;
/** Past this far from the map's center, the camera shows the Galaxy more than the neighborhood. */
const GALAXY_VIEW = 5_000;

/**
 * The camera a map starts with: orbiting the center, a little above the plane, the whole
 * sphere in view, the Milky Way along the top. It looks 50° short of the galactic center
 * (toward l = 310°), so the map's slow turn brings the bulge in from the left.
 */
export function initialCamera(radiusPc: number): Camera {
  return { focus: [0, 0, 0], yaw: Math.PI - 0.87, pitch: 0.32, distance: radiusPc * 3.4 };
}

/** The camera that shows the whole Milky Way, orbiting its center, turned as `camera` is. */
export function galaxyCamera(camera: Camera, sun: Vec3): Camera {
  return {
    focus: modelToMap([0, 0, 0], sun),
    yaw: camera.yaw,
    pitch: GALAXY_PITCH,
    distance: GALAXY_DISTANCE,
  };
}

/**
 * The scale a close view is sized for: the searched radius, but no more than 100 ly. A wider
 * sphere, such as every star in the table, still lets the camera close in on one star.
 */
const CLOSE_SCALE_PC = 30.66;

function closeScale(radiusPc: number) {
  return Math.min(radiusPc, CLOSE_SCALE_PC);
}

/** The farthest starCamera orbits a star from: close enough to see it among its neighbors. */
export function starDistance(radiusPc: number) {
  return Math.max(1, closeScale(radiusPc) * 0.6);
}

/** The camera that orbits a star at `position`: no farther than starDistance, nor than now. */
export function starCamera(camera: Camera, position: Vec3, radiusPc: number): Camera {
  return {
    ...camera,
    focus: [...position],
    distance: Math.min(camera.distance, starDistance(radiusPc)),
  };
}

/** The nearest and farthest the camera may be from its focus. */
export function zoomLimits(radiusPc: number) {
  return { min: closeScale(radiusPc) * 0.35, max: MAX_DISTANCE };
}

/** Where the camera is. */
export function eyeOf(camera: Camera): Vec3 {
  const cp = Math.cos(camera.pitch);
  const { focus: f, distance: d } = camera;
  return [
    f[0] + d * cp * Math.cos(camera.yaw),
    f[1] + d * cp * Math.sin(camera.yaw),
    f[2] + d * Math.sin(camera.pitch),
  ];
}

/** How far the camera is from the map's center: what the map's layers fade by (map.ts, scales). */
export function remoteness(camera: Camera) {
  const [x, y, z] = eyeOf(camera);
  return Math.hypot(x, y, z);
}

/** Whether the camera is far enough out that the Galaxy, not the neighborhood, is the view. */
export function showsGalaxy(camera: Camera) {
  return remoteness(camera) >= GALAXY_VIEW;
}

/** Where the camera is, the way it looks (forward, right, up), and its focal length in CSS pixels. */
export function frameOf(camera: Camera, view: View) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  // Forward, toward the focus; right, level with the plane; up, the third axis.
  const forward: Vec3 = [-cp * cy, -cp * sy, -sp];
  const right: Vec3 = [-sy, cy, 0];
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  // The field of view spans the canvas's shorter side, so the sphere fits a portrait phone
  // too.
  const focal = Math.min(view.width, view.height) / 2 / Math.tan(FOV / 2);
  return { eye: eyeOf(camera), forward, right, up, focal };
}

/** The point under (x, y), CSS pixels from the canvas's top left, at the focus's depth. */
function anchorAt(camera: Camera, view: View, x: number, y: number): Vec3 {
  const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view);
  const sx = (x - view.width / 2) / focal;
  const sy = -(y - view.height / 2) / focal;
  const d = camera.distance;
  return [
    eye[0] + (f[0] + sx * r[0] + sy * u[0]) * d,
    eye[1] + (f[1] + sx * r[1] + sy * u[1]) * d,
    eye[2] + (f[2] + sx * r[2] + sy * u[2]) * d,
  ];
}

/**
 * Zooms by `factor` (above 1 out, below 1 in) toward the point under (x, y), which stays
 * where it is on screen: the whole view scales about it. The distance stays within `limits`.
 */
export function zoomAt(
  camera: Camera,
  view: View,
  x: number,
  y: number,
  factor: number,
  limits: { min: number; max: number },
): Camera {
  const distance = Math.min(limits.max, Math.max(limits.min, camera.distance * factor));
  const k = distance / camera.distance;
  const a = anchorAt(camera, view, x, y);
  const f = camera.focus;
  return {
    ...camera,
    distance,
    focus: [a[0] + (f[0] - a[0]) * k, a[1] + (f[1] - a[1]) * k, a[2] + (f[2] - a[2]) * k],
  };
}

/** Pans by (dx, dy) CSS pixels: what lies at the focus's depth follows the pointer. */
export function panBy(camera: Camera, view: View, dx: number, dy: number): Camera {
  const { right: r, up: u, focal } = frameOf(camera, view);
  const k = camera.distance / focal;
  const f = camera.focus;
  return {
    ...camera,
    focus: [
      f[0] - (r[0] * dx - u[0] * dy) * k,
      f[1] - (r[1] * dx - u[1] * dy) * k,
      f[2] - (r[2] * dx - u[2] * dy) * k,
    ],
  };
}

/**
 * Raises (dy < 0, dragging up) or lowers the focus along the galactic pole by a drag of dy
 * CSS pixels, at the rate a pan moves what lies at the focus's depth.
 */
export function liftBy(camera: Camera, view: View, dy: number): Camera {
  return moveBy(camera, 0, 0, -dy / frameOf(camera, view).focal);
}

/**
 * Moves the focus along the galactic plane, the way the camera faces (`ahead`) and to its
 * right (`right`), and toward the north galactic pole (`up`), each in units of the camera's
 * distance, so the same keys move far when zoomed out and little when close.
 */
export function moveBy(camera: Camera, ahead: number, right: number, up: number): Camera {
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const d = camera.distance;
  const f = camera.focus;
  return {
    ...camera,
    focus: [
      f[0] + d * (-cy * ahead - sy * right),
      f[1] + d * (-sy * ahead + cy * right),
      f[2] + d * up,
    ],
  };
}

/** How long a flight takes per unit of its path (van Wijk's S), and its bounds, in ms. */
const MS_PER_UNIT = 450;
const MIN_FLIGHT_MS = 700;
const MAX_FLIGHT_MS = 3000;
/** How much a flight pulls back to move sideways: √2, as d3's interpolateZoom. */
const RHO = Math.SQRT2;

export interface Flight {
  /** How long the map takes over it, ms. */
  duration: number;
  /** Its path's length, van Wijk and Nuij's S: what a flight's time should scale with. */
  length: number;
  /** The camera a fraction `t` (0 to 1) of the way, eased at both ends. */
  at: (t: number) => Camera;
}

/**
 * A flight from one camera to another, on van Wijk and Nuij's smooth zoom-and-pan path
 * (2003): to move far, it pulls back, crosses high, and comes down, so the view never skims
 * across a crowd of stars close up. Distance plays the part of their view width. Its yaw
 * turns the short way round. A lower `rho` pulls back less and crosses lower, faster: the
 * movie's flights (movie.ts) keep among the stars that way.
 */
export function flight(from: Camera, to: Camera, rho = RHO): Flight {
  const delta: Vec3 = [
    to.focus[0] - from.focus[0],
    to.focus[1] - from.focus[1],
    to.focus[2] - from.focus[2],
  ];
  const d1 = Math.hypot(...delta);
  const w0 = from.distance;
  const w1 = to.distance;
  let S: number;
  let path: (s: number) => { u: number; w: number };
  if (d1 < 1e-9 * Math.max(w0, w1)) {
    // Straight in or out.
    const k = Math.log(w1 / w0);
    S = Math.abs(k) / rho;
    path = (s) => ({ u: 0, w: w0 * Math.exp(S > 0 ? (k * s) / S : 0) });
  } else {
    const rho2 = rho * rho;
    const rho4 = rho2 * rho2;
    const b0 = (w1 * w1 - w0 * w0 + rho4 * d1 * d1) / (2 * w0 * rho2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - rho4 * d1 * d1) / (2 * w1 * rho2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho;
    const c = Math.cosh(r0);
    path = (s) => ({
      u: (w0 / (rho2 * d1)) * (c * Math.tanh(rho * s + r0) - Math.sinh(r0)),
      w: (w0 * c) / Math.cosh(rho * s + r0),
    });
  }
  const turn = 2 * Math.PI;
  const yaw = ((((to.yaw - from.yaw) % turn) + turn * 1.5) % turn) - turn / 2;
  return {
    duration: Math.min(MAX_FLIGHT_MS, Math.max(MIN_FLIGHT_MS, S * MS_PER_UNIT)),
    length: S,
    at: (t) => {
      if (t >= 1) return { ...to, focus: [...to.focus], yaw: from.yaw + yaw };
      const e = t * t * t * (t * (6 * t - 15) + 10);
      const { u, w } = path(e * S);
      return {
        focus: [
          from.focus[0] + delta[0] * u,
          from.focus[1] + delta[1] * u,
          from.focus[2] + delta[2] * u,
        ],
        yaw: from.yaw + yaw * e,
        pitch: from.pitch + (to.pitch - from.pitch) * e,
        distance: w,
      };
    },
  };
}
