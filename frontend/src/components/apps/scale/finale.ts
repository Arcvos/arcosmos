// The scale prototype's finale (its last three scenes): the Sun and Proxima Centauri as the
// Gaia viewer draws stars, the camera turning around them to show they're in space, with rings
// around the Sun a light-year apart; then everything else, out to the whole Galaxy, measured;
// and the Gaia viewer to explore. It's drawn by the Gaia viewer's own pieces (components/apps/gaia: its camera,
// field loader, star layer and Milky Way), used as they are: nothing there is changed. What
// differs is here: the camera follows a set sequence instead of input, and the stars come in
// in stages.
//
// The stars are in three sets:
// - the focus, the Sun and Proxima Centauri, drawn from the first moment;
// - the backdrop, every star farther than NEAR_PC from the Sun, which comes in behind them;
// - the neighbors, every star within NEAR_PC but those two, which come in last. Alpha
//   Centauri A and B, 0.06 pc from Proxima, would outshine it from the start.
// The Gaia field's nodes hold stars at every distance, so each node is split as it's
// uploaded (splitNear): its neighbors go to a node of their own, drawn at the neighbors' alpha.
import {
  flight,
  frameOf,
  galaxyCamera,
  initialCamera,
  type Camera,
  type View,
} from "#/components/apps/gaia/camera";
import { brightMapStars, brightSightlines, placeBright } from "#/components/apps/gaia/bright";
import type { FieldHidden } from "#/components/apps/gaia/field/loader";
import { FLAG_HIDDEN, FLAG_NO_G, RECORD_BYTES } from "#/components/apps/gaia/field/octree";
import { modelToMap, R0 } from "#/components/apps/gaia/galaxy/model";
import { ownLandmarks } from "#/components/apps/gaia/landmarks";
import { projector } from "#/components/apps/gaia/map";
import { centerKey, starColor, starKey } from "#/components/apps/nearby/stars";
import { LY_PER_PC, type Vec3 } from "#/components/apps/nearby/space";
import { starSize, toMapStars, type MapStar } from "#/components/apps/gaia/stars";
import type { BrightBody } from "#/components/apps/gaia/types";
import type { NearbyBody, NearbyCenter } from "#/components/apps/nearby/types";
import { SUN } from "#/components/apps/hr/scales";
import { GULF_SPAN, type Area } from "./chain";

/**
 * The finale's scenes: the Sun and the star across the gulf among the stars (`near`), out to
 * the whole Galaxy, measured (`galaxy`), and the Gaia viewer to explore (`explore`).
 */
export type FinaleStage = "near" | "galaxy" | "explore";

/** Within this far of the Sun, pc, a star is a neighbor, which comes in last. */
export const NEAR_PC = 10;

/** The Sun's place on the map: the origin, as the Gaia viewer has it (map.ts, Scene.sun). */
export const SUN_AT: Vec3 = [0, 0, 0];

/**
 * What the sequence says, a line at a time (SEQUENCE.words): as the stars around come in, as
 * the camera pulls back, and once the whole Galaxy is in view. The Sun's distance from the
 * center is the one the Galaxy is drawn with (galaxy/model.ts, R0: Reid et al. 2019's 8.15
 * kpc), to the thousand light-years.
 */
export function finaleWords(): string[] {
  return [
    "And this is only the closest one.",
    "Our galaxy holds hundreds of billions of stars.",
    `The Sun is about ${GALAXY_LY.toCenter.toLocaleString("en-US")} light-years from its center.`,
  ];
}

/** What the first scene says as its camera starts to turn (SEQUENCE.space). */
export const SPACE_WORDS = "Here is the same distance in 3D space.";

/** How far the camera looks down on the galactic plane at first, radians: it runs behind the two. */
const OPENING_PITCH = 0.12;

/**
 * The rings the first scene draws around the Sun once its camera turns, in light-years: level
 * with the galactic plane, a light-year apart, so the star across the gulf lies just beyond
 * the last.
 */
export const RINGS_LY = [1, 2, 3, 4];

/**
 * How far the first scene's camera turns around the Sun from where it opens, radians: the way
 * that sends the star across the gulf away from the viewer, so the line between them runs back
 * into the picture.
 */
const SPACE_TURN = -0.75;
/**
 * How the turned camera looks at the rings, by the free area's shape: how far it looks down on
 * the plane, radians, and how much of the area's width and height the outermost ring may span.
 * In a wide area it looks down enough for the rings to open into ellipses. In a tall one (a
 * phone) it looks down more and the rings take more of the width, which is what limits them,
 * so their labels have room.
 */
export function spaceLook(area: Area) {
  return area.width >= area.height
    ? { pitch: 0.45, width: 0.6, height: 0.6 }
    : { pitch: 0.75, width: 0.86, height: 0.6 };
}
/**
 * The share of the free area's height kept clear at its foot for the words (GaiaFinale), so
 * the rings sit above them.
 */
const WORDS_BAND = 0.2;
/**
 * Once there, the camera sways on round the Sun the way it swung, and back, so the stars behind
 * keep sliding past while the rings and labels stay readable: up to twice SWAY further, radians,
 * over SWAY_PERIOD seconds.
 */
const SWAY = 0.2;
const SWAY_PERIOD = 50;

/** Records the field's shaders skip (starlayer/shaders.ts). */
const SKIP = FLAG_HIDDEN | FLAG_NO_G;

/** A node's records split by distance from the Sun (splitNear). */
export interface Split {
  /** Every record, its neighbors marked hidden: `bytes` itself when it has none. */
  far: ArrayBuffer;
  /** Its neighbors alone, null when it has none. */
  near: ArrayBuffer | null;
  nearCount: number;
}

/**
 * Splits a node of the Gaia field (field/octree.ts's records, positions from the Sun) into
 * the stars farther than `nearPc` and those within it. Records the shaders skip anyway are
 * left where they are.
 */
export function splitNear(bytes: ArrayBuffer, nearPc = NEAR_PC): Split {
  const count = bytes.byteLength / RECORD_BYTES;
  const floats = new Float32Array(bytes);
  const flags = new Uint8Array(bytes);
  const stride = RECORD_BYTES / 4;
  const within = nearPc * nearPc;
  const near: number[] = [];
  for (let i = 0; i < count; i++) {
    if (flags[i * RECORD_BYTES + 18] & SKIP) continue;
    const x = floats[i * stride];
    const y = floats[i * stride + 1];
    const z = floats[i * stride + 2];
    if (x * x + y * y + z * z < within) near.push(i);
  }
  if (near.length === 0) return { far: bytes, near: null, nearCount: 0 };
  const far = bytes.slice(0);
  const farFlags = new Uint8Array(far);
  const nearBytes = new Uint8Array(near.length * RECORD_BYTES);
  near.forEach((i, k) => {
    farFlags[i * RECORD_BYTES + 18] |= FLAG_HIDDEN;
    nearBytes.set(flags.subarray(i * RECORD_BYTES, (i + 1) * RECORD_BYTES), k * RECORD_BYTES);
  });
  return { far, near: nearBytes.buffer, nearCount: near.length };
}

/**
 * The camera the finale opens on, as the gulf scene left the two (chain.ts, GULF_SPAN):
 * looking square across the line from the Sun to `star`, the Sun on the left, the two
 * spanning GULF_SPAN of the free area's width about its middle. It looks a little down on the
 * galactic plane, so the Milky Way runs behind them, above the middle.
 */
export function openingCamera(star: Vec3, view: View, area: Area): Camera {
  const yaw = lineYaw(star);
  const middle: Vec3 = [star[0] / 2, star[1] / 2, star[2] / 2];
  const probe: Camera = { focus: middle, yaw, pitch: OPENING_PITCH, distance: 1 };
  const { right, up, focal } = frameOf(probe, view);
  const across = star[0] * right[0] + star[1] * right[1] + star[2] * right[2];
  const distance = (Math.abs(across) * focal) / (GULF_SPAN * Math.max(1, area.width));
  // The focus is drawn at the view's middle: move it so the two's middle lands on the area's.
  const dx = ((area.x + area.width / 2 - view.width / 2) * distance) / focal;
  const dy = ((area.y + area.height / 2 - view.height / 2) * distance) / focal;
  return {
    focus: [
      middle[0] - dx * right[0] + dy * up[0],
      middle[1] - dx * right[1] + dy * up[1],
      middle[2] - dx * right[2] + dy * up[2],
    ],
    yaw,
    pitch: OPENING_PITCH,
    distance,
  };
}

/**
 * The yaw that looks square across the line from the Sun to `star`: right, level with the
 * plane, points along it, so the camera's yaw is the star's galactic longitude less a quarter
 * turn (camera.ts, frameOf).
 */
function lineYaw(star: Vec3) {
  return Math.atan2(star[1], star[0]) - Math.PI / 2;
}

/** The points of a ring around the Sun, `ly` light-years out, level with the galactic plane. */
export function ringPoints(ly: number, count = 120): Vec3[] {
  const r = ly / LY_PER_PC;
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    return [SUN_AT[0] + r * Math.cos(a), SUN_AT[1] + r * Math.sin(a), SUN_AT[2]];
  });
}

/**
 * Where a ring's label goes, `ly` light-years out: on the side of the Sun away from `star`,
 * clear of the line between them.
 */
export function ringLabelAt(ly: number, star: Vec3): Vec3 {
  const away = Math.hypot(star[0], star[1]) || 1;
  const r = ly / LY_PER_PC;
  return [SUN_AT[0] - (r * star[0]) / away, SUN_AT[1] - (r * star[1]) / away, SUN_AT[2]];
}

/**
 * How far the space camera is from the Sun, and how far its focus moves across the view to put
 * the Sun in the middle of the free area, in pc (dx right, dy down): or as near it as keeps
 * the outermost ring above the words. The ring is round about the pole and the camera orbits
 * the Sun, so none of it depends on the yaw: one fit serves the whole turn. The last fit is
 * kept.
 */
let fitKept: { key: string; fit: { distance: number; dx: number; dy: number } } | null = null;
function spaceFit(view: View, area: Area) {
  const key = [view.width, view.height, area.x, area.y, area.width, area.height].join(" ");
  if (fitKept?.key === key) return fitKept.fit;
  const ring = ringPoints(RINGS_LY.at(-1)!);
  const look = spaceLook(area);
  const height = area.height * (1 - WORDS_BAND);
  const words = area.y + height;
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  // The ring's box on the screen, from a camera `distance` from the Sun with the Sun drawn at
  // `y` (and the area's middle across). The Sun lies in the plane through the focus square to
  // the view, so moving the focus across the view moves it on the screen exactly in step.
  const placed = (distance: number, y: number) => {
    const probe = { focus: SUN_AT, yaw: 0, pitch: look.pitch, distance };
    const { right, up, focal } = frameOf(probe, view);
    const dx = ((middle.x - view.width / 2) * distance) / focal;
    const dy = ((y - view.height / 2) * distance) / focal;
    const focus: Vec3 = [
      SUN_AT[0] - dx * right[0] + dy * up[0],
      SUN_AT[1] - dx * right[1] + dy * up[1],
      SUN_AT[2] - dx * right[2] + dy * up[2],
    ];
    const project = projector({ ...probe, focus }, view);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of ring) {
      const q = project(p);
      if (!q) return null;
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y);
      y1 = Math.max(y1, q.y);
    }
    return { box: { x0, x1, y0, y1 }, dx, dy };
  };
  // The nearest distance at which it fits: a farther camera only draws it smaller.
  const radius = RINGS_LY.at(-1)! / LY_PER_PC;
  let near = radius;
  let far = radius * 1_000;
  for (let i = 0; i < 40; i++) {
    const mid = Math.sqrt(near * far);
    const at = placed(mid, middle.y);
    const fits =
      at !== null &&
      at.box.x1 - at.box.x0 <= look.width * area.width &&
      at.box.y1 - at.box.y0 <= look.height * height;
    if (fits) far = mid;
    else near = mid;
  }
  // The Sun in the middle, raised as far as keeps the ring's near side above the words. The
  // ring's nearer half is drawn larger, so it reaches farther below the Sun than above.
  let y = middle.y;
  let at = placed(far, y)!;
  for (let i = 0; i < 4 && at.box.y1 > words; i++) {
    y -= at.box.y1 - words;
    at = placed(far, y)!;
  }
  const fit = { distance: far, dx: at.dx, dy: at.dy };
  fitKept = { key, fit };
  return fit;
}

/**
 * The camera the first scene turns to: around the Sun from where it opened by SPACE_TURN, and
 * `drift` further, looking down on the plane as spaceLook says, far enough back that the
 * outermost ring spans its share of the free area, the Sun in the area's middle (spaceFit). The Sun
 * stays put on the screen whatever the turn: the camera orbits it.
 */
export function spaceCamera(star: Vec3, view: View, area: Area, drift = 0): Camera {
  const yaw = lineYaw(star) + SPACE_TURN + drift;
  const { distance, dx, dy } = spaceFit(view, area);
  const { pitch } = spaceLook(area);
  const { right, up } = frameOf({ focus: SUN_AT, yaw, pitch, distance }, view);
  return {
    focus: [
      SUN_AT[0] - dx * right[0] + dy * up[0],
      SUN_AT[1] - dx * right[1] + dy * up[1],
      SUN_AT[2] - dx * right[2] + dy * up[2],
    ],
    yaw,
    pitch,
    distance,
  };
}

/**
 * How far the space camera has swayed `s` seconds after it starts, radians: on the way it
 * swung, from standing still, up to twice SWAY, and back.
 */
export function spaceDrift(s: number) {
  if (s <= 0) return 0;
  return Math.sign(SPACE_TURN) * SWAY * (1 - Math.cos((2 * Math.PI * s) / SWAY_PERIOD));
}

/** How fast the space camera is swaying `s` seconds after it starts, rad/s. */
export function spaceDriftRate(s: number) {
  if (s <= 0) return 0;
  const w = (2 * Math.PI) / SWAY_PERIOD;
  return Math.sign(SPACE_TURN) * SWAY * w * Math.sin(w * s);
}

/** Seconds over which the sway dies away once the camera pulls back (driftCoast). */
const COAST = 1.5;

/**
 * How much further the sway turns the camera `s` seconds into the pull-back, radians, from
 * `rate` (rad/s, spaceDriftRate as it began): it slows to a stop instead of stopping at once,
 * as the pull-back starts from standing still.
 */
export function driftCoast(s: number, rate: number) {
  if (s <= 0) return 0;
  return rate * COAST * (1 - Math.exp(-s / COAST));
}

/**
 * The camera `k` (0 to 1, already eased) of the way from `from` to `to`: its focus, yaw and
 * pitch along straight lines, its distance on a log scale, so the camera swings round smoothly.
 */
export function turnTo(from: Camera, to: Camera, k: number): Camera {
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    focus: [
      mix(from.focus[0], to.focus[0]),
      mix(from.focus[1], to.focus[1]),
      mix(from.focus[2], to.focus[2]),
    ],
    yaw: mix(from.yaw, to.yaw),
    pitch: mix(from.pitch, to.pitch),
    distance: from.distance * (to.distance / from.distance) ** k,
  };
}

/**
 * The camera the pull-back ends on: the whole Milky Way, as the Gaia viewer's button shows it
 * (galaxyCamera), but with the disk, not its center, in the middle of the free area. Looking
 * down on it at a slant, its near side is drawn larger, so centered on its center the disk ran
 * off the bottom of the screen and left a wide gap above. Its focus is lowered under the center
 * (galaxyFit), so the slow turn about it keeps the center still on the screen; and it's drawn
 * smaller where the disk wouldn't fit the area.
 */
export function galaxyEnd(opening: Camera, view: View, area: Area): Camera {
  const camera = galaxyCamera(opening, SUN_AT);
  const { distance, lift } = galaxyFit(view, area);
  return {
    ...camera,
    focus: [camera.focus[0], camera.focus[1], camera.focus[2] + lift],
    distance,
  };
}

/**
 * How much of the free area's height and width the disk may span at most, to its edge
 * (DISK_RADIUS), where the line across it ends.
 */
const GALAXY_FIT = { height: 0.92, width: 0.96 };

/**
 * How far the camera that shows the whole Galaxy is from its focus, and how far that focus is
 * lifted from the center (pc, up the galactic pole; down when negative), so the disk's box is
 * in the middle of the free area. The disk is round, so none of it depends on the yaw. The last
 * fit is kept.
 */
let galaxyKept: { key: string; fit: { distance: number; lift: number } } | null = null;
function galaxyFit(view: View, area: Area) {
  const key = [view.width, view.height, area.x, area.y, area.width, area.height].join(" ");
  if (galaxyKept?.key === key) return galaxyKept.fit;
  const own = galaxyCamera({ focus: SUN_AT, yaw: 0, pitch: 0, distance: 1 }, SUN_AT);
  const radius = DISK_RADIUS * 1000;
  const disk: Vec3[] = Array.from({ length: 96 }, (_, i) => {
    const a = (2 * Math.PI * i) / 96;
    return [CENTER_AT[0] + radius * Math.cos(a), CENTER_AT[1] + radius * Math.sin(a), CENTER_AT[2]];
  });
  const middle = area.y + area.height / 2;
  const boxAt = (distance: number, lift: number) => {
    const focus: Vec3 = [CENTER_AT[0], CENTER_AT[1], CENTER_AT[2] + lift];
    const project = projector({ ...own, focus, distance }, view);
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const p of disk) {
      const q = project(p);
      if (!q) return null;
      box.x0 = Math.min(box.x0, q.x);
      box.x1 = Math.max(box.x1, q.x);
      box.y0 = Math.min(box.y0, q.y);
      box.y1 = Math.max(box.y1, q.y);
    }
    return box;
  };
  // Lifting the focus lifts the eye with it, which moves the disk down the screen by about
  // the lift's share of the view square to it; a few steps take up what that misses.
  const centered = (distance: number) => {
    const { focal } = frameOf({ ...own, distance }, view);
    const step = distance / (focal * Math.cos(own.pitch));
    let lift = 0;
    let box = boxAt(distance, lift);
    for (let i = 0; i < 6 && box; i++) {
      lift += (middle - (box.y0 + box.y1) / 2) * step;
      box = boxAt(distance, lift);
    }
    return box ? { box, lift } : null;
  };
  const fits = (distance: number) => {
    const box = centered(distance)?.box;
    return (
      box !== undefined &&
      box.y1 - box.y0 <= GALAXY_FIT.height * area.height &&
      box.x1 - box.x0 <= GALAXY_FIT.width * area.width
    );
  };
  // The viewer's own distance where the disk fits; else the nearest at which it does.
  let distance = own.distance;
  if (!fits(distance)) {
    let near = own.distance;
    let far = own.distance * 8;
    for (let i = 0; i < 30; i++) {
      const mid = Math.sqrt(near * far);
      if (fits(mid)) far = mid;
      else near = mid;
    }
    distance = far;
  }
  const fit = { distance, lift: centered(distance)?.lift ?? 0 };
  galaxyKept = { key, fit };
  return fit;
}

/** The Gaia viewer's opening camera (camera.ts), where the explore scene hands over to it. */
export function homeCamera(radiusPc: number): Camera {
  return initialCamera(radiusPc);
}

/**
 * The sequence, in seconds from when it starts: each stage's start and end, over the
 * finale's first two scenes.
 *
 * The first (`near`) comes in over the gulf scene's view with only the two stars and the line
 * between them, then the sky behind. Its words come in (`space`), and the camera swings round
 * the Sun (`swing`), rising over the plane, as the rings around the Sun come in (`rings`). It
 * holds there (`hold`), the camera swaying slowly (spaceDrift).
 *
 * The second (`galaxy`) carries on from there: its first words in the first scene's place, and
 * the neighbors as the line and the rings go; then the camera pulls back to the whole Galaxy
 * under the second words. There, before it turns, a line is drawn from the Sun to the center,
 * under the third words, then one across the disk (`toCenter`, `across`). The camera starts
 * its slow turn at `turn`.
 */
export const SEQUENCE = {
  enter: [0, 1],
  backdrop: [1.2, 3.2],
  space: 2.4,
  swing: [2.8, 7.8],
  rings: [4, 6.4],
  hold: 7.9,
  line: [8.9, 9.9],
  near: [8.9, 11.9],
  pull: [10.5, 26.5],
  toCenter: [27, 28.8],
  across: [29.6, 31.8],
  turn: 33.8,
  words: [8.3, 10.5, 27],
} as const;
/** How long a line of words takes to come in, s, and the first scene's to go as the second begins. */
const WORDS_IN = 0.7;
const SPACE_OUT = 0.5;

/** 0 before `from`, 1 after `to`, smooth between. */
export function ramp(t: number, from: number, to: number) {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

/** What shows at a moment of the sequence, each 0 to 1. */
export interface Stage {
  enter: number;
  backdrop: number;
  near: number;
  /** The line between the two, its length and their names. */
  line: number;
  /** The rings around the Sun, and their labels. */
  rings: number;
  /** The first scene's words (SPACE_WORDS). */
  space: number;
  /** How far the camera has pulled back, 0 to 1 (its flight's time). */
  pull: number;
  /** How much of the line from the Sun to the Galaxy's center is drawn, and of the line across its disk. */
  toCenter: number;
  across: number;
  /** How much the two show, drawn as far as they are (a flight fades them). */
  measured: number;
  words: number[];
}

/** What shows `t` seconds into the sequence; at Infinity, its end. */
export function stageAt(t: number): Stage {
  const [pullFrom, pullTo] = SEQUENCE.pull;
  return {
    enter: ramp(t, SEQUENCE.enter[0], SEQUENCE.enter[1]),
    backdrop: ramp(t, SEQUENCE.backdrop[0], SEQUENCE.backdrop[1]),
    near: ramp(t, SEQUENCE.near[0], SEQUENCE.near[1]),
    line: 1 - ramp(t, SEQUENCE.line[0], SEQUENCE.line[1]),
    rings:
      ramp(t, SEQUENCE.rings[0], SEQUENCE.rings[1]) *
      (1 - ramp(t, SEQUENCE.line[0], SEQUENCE.line[1])),
    space:
      ramp(t, SEQUENCE.space, SEQUENCE.space + WORDS_IN) *
      (1 - ramp(t, SEQUENCE.hold, SEQUENCE.hold + SPACE_OUT)),
    pull: Math.min(1, Math.max(0, (t - pullFrom) / (pullTo - pullFrom))),
    toCenter: ramp(t, SEQUENCE.toCenter[0], SEQUENCE.toCenter[1]),
    across: ramp(t, SEQUENCE.across[0], SEQUENCE.across[1]),
    measured: 1,
    words: SEQUENCE.words.map((at) => ramp(t, at, at + WORDS_IN)),
  };
}

/** How far the first scene's camera has swung round, 0 to 1, `t` seconds into the sequence. */
export function swingAt(t: number) {
  return ramp(t, SEQUENCE.swing[0], SEQUENCE.swing[1]);
}

/**
 * Where the first scene holds: the two stars and the line between them, the sky behind, the
 * rings around the Sun and its words.
 */
export const HELD: Stage = stageAt(SEQUENCE.hold);

/** The end of the sequence: everything in, the camera on the whole Galaxy, both lines drawn. */
export const END: Stage = stageAt(Infinity);

/** The galactic center on the map, pc from the Sun (galaxy/model.ts). */
export const CENTER_AT: Vec3 = modelToMap([0, 0, 0], SUN_AT);

/**
 * The radius of the disk the line across it spans, kpc: where the model's disk fades out
 * (galaxy/shaders.ts, from 13 to 17 kpc, half at 15), so the line ends where the drawing does.
 */
export const DISK_RADIUS = 15;

/**
 * The line across the disk, through its center, for a camera turned `yaw` about the pole: in
 * the plane, square to the camera's view (camera.ts, frameOf: right), so it shows level on the
 * screen, left end first. The model's disk is round, so this is a diameter whatever the turn:
 * drawn for the camera as it turns, it stays level while the Galaxy turns under it, and never
 * shortens as one fixed to the disk would, turned toward the viewer.
 */
export function acrossEnds(yaw: number): [Vec3, Vec3] {
  const r = DISK_RADIUS * 1000;
  const right: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
  const end = (s: number): Vec3 => [
    CENTER_AT[0] + s * r * right[0],
    CENTER_AT[1] + s * r * right[1],
    CENTER_AT[2] + s * r * right[2],
  ];
  return [end(-1), end(1)];
}

/** Kiloparsecs in light-years, rounded to `step`. */
function lightYears(kpc: number, step: number) {
  return Math.round((kpc * 1000 * LY_PER_PC) / step) * step;
}

/**
 * The Galaxy's measures, in light-years: the Sun's distance from the center the Galaxy is
 * drawn with (R0), to the thousand, and the disk's width, to the ten thousand.
 */
export const GALAXY_LY = {
  toCenter: lightYears(R0, 1000),
  across: lightYears(2 * DISK_RADIUS, 10_000),
};

/** What the two lines over the whole Galaxy say: its measures, written out. */
export function measureWords() {
  return {
    toCenter: `${GALAXY_LY.toCenter.toLocaleString("en-US")} light-years`,
    across: `About ${GALAXY_LY.across.toLocaleString("en-US")} light-years across`,
  };
}

/** How fast the camera turns at rest, rad/s: the Gaia viewer's own slow turn (StarMap.tsx). */
export const TURN = 0.05;
/** Seconds over which the turn comes up to speed after a flight, so it doesn't jolt. */
const TURN_EASE = 2;

/** How far the camera has turned `s` seconds after coming to rest, rad, from standing still. */
export function turnAfter(s: number, eased = true) {
  if (s <= 0) return 0;
  if (!eased) return TURN * s;
  return TURN * (s - TURN_EASE * (1 - Math.exp(-s / TURN_EASE)));
}

/** The flight from the opening to the whole Galaxy: the Gaia viewer's own path (camera.ts). */
export function pullBack(opening: Camera, view: View, area: Area) {
  return flight(opening, galaxyEnd(opening, view, area));
}

/**
 * How long a flight between the finale's scenes takes, s, when it isn't the sequence's own:
 * home to where the Gaia viewer opens, or near the Sun; and out to the whole Galaxy, or back
 * in from it. Slow enough for the field to keep up.
 */
export const HOME_S = 5;
export const OUT_S = 8;

/**
 * How much the Sun's marker shows for the camera's distance, pc: once the Sun has shrunk to a
 * point among the field's stars, until the whole Galaxy is in view.
 */
export function sunMarkAt(distance: number) {
  return ramp(Math.log10(Math.max(distance, 1)), Math.log10(300), Math.log10(3_000));
}

/** The stars the finale draws, from the API, in the sets the sequence brings in. */
export interface FinaleStars {
  /** The Sun, at the origin, as the Gaia viewer draws it, and the star across the gulf. */
  sun: MapStar;
  star: MapStar;
  /** Every other star the Gaia viewer draws as its own, within NEAR_PC and beyond. */
  near: MapStar[];
  far: MapStar[];
  /** All of them, for the Gaia viewer itself. */
  all: MapStar[];
  /** What the Gaia field leaves out, as the Gaia viewer has it (GaiaView.tsx, fieldHidden). */
  hidden: FieldHidden;
  /** How far around the Sun its own stars reach, pc: the Gaia viewer's opening frames it. */
  radiusPc: number;
  /** The stars the Gaia viewer names wherever there's room (landmarks.ts). */
  landmarks: MapStar[];
}

/**
 * The Sun as the Gaia viewer draws it (GaiaView.tsx, sunStar): at the origin, by Casagrande
 * & VandenBerg (2018)'s absolute G and BP − RP, which the H–R diagram marks it by.
 */
function sunStar(center: NearbyCenter): MapStar {
  return {
    key: centerKey(center),
    position: [...SUN_AT],
    color: starColor(SUN.bpRp),
    size: starSize(SUN.absoluteG),
    hollow: false,
    host: false,
    uncertain: false,
    label: center.object.canonical_name,
    named: true,
    point: { absG: SUN.absoluteG, bpRp: SUN.bpRp },
  };
}

/** A Gaia DR3 source_id as the API gives it (a string of digits), or null. */
function gaiaId(value: string | null | undefined): bigint | null {
  return value && /^\d+$/.test(value) ? BigInt(value) : null;
}

/**
 * The finale's stars, as the Gaia viewer gathers its own (GaiaView.tsx): the nearby-stars
 * catalogs' around the Sun (`first`, GET /objects/Sun/nearby), the sky's brightest from
 * Hipparcos (`bright`), and the Sun. `starId` is the object across the gulf; null when the
 * catalogs' stars don't include it.
 */
export function finaleStars(
  first: NearbyBody,
  bright: BrightBody | null,
  starId: string,
): FinaleStars | null {
  const { center, query } = first.metadata;
  const row = first.data.find((s) => s.object?.id === starId);
  if (!row) return null;
  const sunKey = centerKey(center);
  const rows = first.data.filter((s) => starKey(s) !== sunKey);
  const own = toMapStars(rows, center);
  const luminaries = (bright?.data ?? []).map(placeBright);
  const drawn = new Set([...rows.map(starKey), sunKey]);
  const brightest = brightMapStars(luminaries, drawn, SUN_AT);
  const sun = sunStar(center);
  const star = own.find((s) => s.key === starKey(row))!;
  const others = [...own, ...brightest].filter((s) => s !== star);
  const fromSun = (s: MapStar) => Math.hypot(...s.position);
  const ids = new Set<bigint>();
  for (const s of first.data) {
    const id = gaiaId(s.designations.gaia_dr3);
    if (id !== null) ids.add(id);
  }
  const all = [...own, ...brightest, sun];
  return {
    sun,
    star,
    near: others.filter((s) => fromSun(s) < NEAR_PC),
    far: others.filter((s) => fromSun(s) >= NEAR_PC),
    all,
    hidden: {
      spheres: [{ center: [...SUN_AT], radius: query.radius.pc }],
      ids,
      sightlines: brightSightlines(luminaries),
    },
    radiusPc: query.radius.pc,
    landmarks: ownLandmarks(all).found,
  };
}
