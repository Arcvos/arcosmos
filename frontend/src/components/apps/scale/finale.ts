// The scale prototype's finale (its last three scenes): the Sun and Proxima Centauri as the
// Gaia viewer draws stars; then everything else, out to the whole Galaxy, measured; and the
// Gaia viewer to explore. It's drawn by the Gaia viewer's own pieces (components/apps/gaia: its camera,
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
import {
  centerKey,
  LY_PER_PC,
  starColor,
  starKey,
  starSize,
  toMapStars,
  type MapStar,
  type Vec3,
} from "#/components/apps/gaia/stars";
import type { BrightBody, NearbyBody, NearbyCenter } from "#/components/apps/gaia/types";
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
    `The Sun is about ${lightYears(R0, 1000)} light-years from its center.`,
  ];
}

/** How far the camera looks down on the galactic plane at first, radians: it runs behind the two. */
const OPENING_PITCH = 0.12;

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
  // Right, level with the plane, points along the line: the camera's yaw is the star's
  // galactic longitude less a quarter turn (camera.ts, frameOf).
  const yaw = Math.atan2(star[1], star[0]) - Math.PI / 2;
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

/** The camera the pull-back ends on: the whole Milky Way, as the Gaia viewer's button shows it. */
export function galaxyEnd(opening: Camera): Camera {
  return galaxyCamera(opening, SUN_AT);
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
 * between them, then the sky behind, and holds there (`hold`).
 *
 * The second (`galaxy`) carries on from there: the first words, and the neighbors as the line
 * goes; then the camera pulls back to the whole Galaxy under the second words. There, before
 * it turns, a line is drawn from the Sun to the center, under the third words, then one across
 * the disk (`toCenter`, `across`). The camera starts its slow turn at `turn`.
 */
export const SEQUENCE = {
  enter: [0, 1],
  backdrop: [1.2, 3.2],
  hold: 3.4,
  line: [4.4, 5.4],
  near: [4.4, 7.4],
  pull: [6, 22],
  toCenter: [22.5, 24.3],
  across: [25.1, 27.3],
  turn: 29.3,
  words: [3.8, 6, 22.5],
} as const;
/** How long a line of words takes to come in, s. */
const WORDS_IN = 0.7;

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
    pull: Math.min(1, Math.max(0, (t - pullFrom) / (pullTo - pullFrom))),
    toCenter: ramp(t, SEQUENCE.toCenter[0], SEQUENCE.toCenter[1]),
    across: ramp(t, SEQUENCE.across[0], SEQUENCE.across[1]),
    measured: 1,
    words: SEQUENCE.words.map((at) => ramp(t, at, at + WORDS_IN)),
  };
}

/** Where the first scene holds: the two stars and the line between them, the sky behind. */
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

/** Light-years, rounded to `step`, written out: "27,000". */
function lightYears(kpc: number, step: number) {
  return (Math.round((kpc * 1000 * LY_PER_PC) / step) * step).toLocaleString("en-US");
}

/**
 * What the two lines over the whole Galaxy say: the Sun's distance from the center the
 * Galaxy is drawn with (R0), to the thousand light-years, and the disk's width, to the ten
 * thousand.
 */
export function measureWords() {
  return {
    toCenter: `${lightYears(R0, 1000)} light-years`,
    across: `About ${lightYears(2 * DISK_RADIUS, 10_000)} light-years across`,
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
export function pullBack(opening: Camera) {
  return flight(opening, galaxyEnd(opening));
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
    popular: false,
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
