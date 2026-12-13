// The scale instrument's chain: bodies on one row at their true relative size, smallest
// first, and a camera that moves along it on a log scale, scene by scene. Lengths along the
// row are in solar radii; on screen, in frame heights from the middle of the free area, y up,
// as the portrait shaders take them.
//
// A scene frames one body alone, or two side by side as the size comparison's widest view
// draws them (sizes/layout.ts). Between two scenes the camera flies with the body they share
// as its anchor: its size on screen changes on a log scale, and its place glides from one
// scene's to the other's, so the eye can follow it as the next body comes in.

import { FIT_HEIGHT, GAP, zoomRange } from "#/components/apps/sizes/layout";

/** What a scene frames: one body alone, or two side by side. Bodies are numbered along the row. */
export type Scene = { kind: "solo"; body: number } | { kind: "pair"; bodies: [number, number] };

/** Where the camera looks: frame heights per solar radius, and the row's x at the free area's middle. */
export interface Camera {
  scale: number;
  x: number;
}

/** A body alone is drawn this many frame heights in radius, on a frame at least as wide as tall. */
export const SOLO = 0.3;

/**
 * The clear space between two bodies' edges, in frame heights, in the scene that frames them:
 * twice the size comparison's (GAP). The scene before draws it about ten times as wide, and it
 * must keep the next body, and its glow, out of the frame until that scene is left.
 */
export const ROW_GAP = 2 * GAP;

/**
 * Each body's center along the row, in solar radii, the first at 0. Each pair's gap is
 * ROW_GAP at the scale that fits the pair's larger body to the frame's height. A smaller
 * body's gap is far smaller than the next's, so the bodies passed cluster beside the one that
 * dwarfs them.
 */
export function rowOf(radii: readonly number[]): number[] {
  const row = [0];
  for (let i = 1; i < radii.length; i++) {
    const [a, b] = [radii[i - 1], radii[i]];
    const gap = (ROW_GAP * 2 * Math.max(a, b)) / FIT_HEIGHT;
    row.push(row[i - 1] + a + gap + b);
  }
  return row;
}

/** The camera that frames `scene`, on a free area `aspect` times as wide as tall. */
export function sceneCamera(
  scene: Scene,
  radii: readonly number[],
  row: readonly number[],
  aspect: number,
): Camera {
  if (scene.kind === "solo") {
    return { scale: (SOLO * Math.min(1, aspect)) / radii[scene.body], x: row[scene.body] };
  }
  const [i, j] = scene.bodies;
  const { fit } = zoomRange([radii[i], radii[j]], aspect);
  const left = row[i] - radii[i];
  const right = row[j] + radii[j];
  return { scale: fit, x: (left + right) / 2 };
}

/** The bodies a scene frames. */
export function bodiesOf(scene: Scene): number[] {
  return scene.kind === "solo" ? [scene.body] : [...scene.bodies];
}

/**
 * The body a flight into `to` follows: one both scenes frame, else the smaller of those
 * `to` frames.
 */
export function anchorOf(from: Scene | null, to: Scene, radii: readonly number[]): number {
  const target = bodiesOf(to);
  const shared = from ? bodiesOf(from).find((b) => target.includes(b)) : undefined;
  if (shared !== undefined) return shared;
  return target.reduce((a, b) => (radii[b] < radii[a] ? b : a));
}

/** A flight between two cameras, following the row's point `anchor`, over `duration` seconds. */
export interface Flight {
  from: Camera;
  to: Camera;
  anchor: number;
  duration: number;
}

/** Seconds per power of ten the scale changes by, and the shortest and longest flights. */
const SECONDS_PER_DECADE = 1.1;
const SHORTEST = 0.9;
const LONGEST = 4.5;

/** How long a flight between two cameras takes: longer the more the scale changes. */
export function durationOf(from: Camera, to: Camera) {
  const decades = Math.abs(Math.log10(to.scale / from.scale));
  return Math.min(LONGEST, Math.max(SHORTEST, 1.2 + SECONDS_PER_DECADE * decades));
}

export function flightOf(from: Camera, to: Camera, anchor: number): Flight {
  return { from, to, anchor, duration: durationOf(from, to) };
}

/** Starts and ends at rest, with no jolt: smootherstep. */
export function ease(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/**
 * The camera `t` of the way through a flight (0 to 1, in time): its scale eased between the
 * two on a log scale, the anchor's place on screen eased between its two places.
 */
export function cameraAt(flight: Flight, t: number): Camera {
  const { from, to, anchor } = flight;
  const e = ease(t);
  const scale = from.scale * (to.scale / from.scale) ** e;
  const start = (anchor - from.x) * from.scale;
  const end = (anchor - to.x) * to.scale;
  const place = start + (end - start) * e;
  return { scale, x: anchor - place / scale };
}

/** The camera after zooming by `factor` (above 1 closer) about `at`, frame heights from the middle. */
export function zoomAbout(camera: Camera, factor: number, at: number): Camera {
  const point = camera.x + at / camera.scale;
  const scale = camera.scale * factor;
  return { scale, x: point - at / scale };
}

/** The camera after the view is dragged `by` frame heights (right is positive). */
export function panBy(camera: Camera, by: number): Camera {
  return { ...camera, x: camera.x - by / camera.scale };
}

/**
 * The camera kept where the scenes go: from half the widest scene's scale to twice the
 * closest's, its middle on the row.
 */
export function clampCamera(
  camera: Camera,
  scenes: readonly Camera[],
  radii: readonly number[],
  row: readonly number[],
): Camera {
  const scales = scenes.map((c) => c.scale);
  const scale = Math.min(
    2 * Math.max(...scales),
    Math.max(0.5 * Math.min(...scales), camera.scale),
  );
  const left = row[0] - radii[0];
  const right = row[row.length - 1] + radii[radii.length - 1];
  return { scale, x: Math.min(right, Math.max(left, camera.x)) };
}

/** What the renderer draws on a frame: each body's center and radius, in frame heights. */
export interface ChainView {
  centers: [number, number][];
  radii: number[];
  /** Whether a body or its glow can reach the frame; one that can't isn't drawn. */
  shown: boolean[];
}

/** How far past the frame's edge, in frame heights, a body's glow can still show. */
const GLOW_REACH = 1;

/** The bodies as `camera` sees them, on a free area `aspect` times as wide as tall. */
export function viewOf(
  camera: Camera,
  radii: readonly number[],
  row: readonly number[],
  aspect: number,
): ChainView {
  const centers = row.map((x): [number, number] => [(x - camera.x) * camera.scale, 0]);
  const drawn = radii.map((r) => r * camera.scale);
  const shown = centers.map(([x], i) => Math.abs(x) - drawn[i] < aspect / 2 + GLOW_REACH);
  return { centers, radii: drawn, shown };
}

/** The part of the frame the bodies are centered in, in CSS pixels from its top left. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a body's name goes on a frame, in CSS pixels. */
export interface LabelPlace {
  shown: boolean;
  /** The label's middle, and its top. */
  x: number;
  y: number;
  /** A body too small to see is ringed, at its center, with radius `r`, and named above it. */
  ring: { x: number; y: number; r: number } | null;
  /** A body whose center is off the frame but whose disk is on it: named at the top, pointing. */
  edge: "left" | "right" | null;
}

/** Below this radius on screen, in CSS pixels, a body is ringed and named above it. */
export const TINY = 6;
/** A ring's radius in CSS pixels where there's room, and the smallest drawn where there isn't. */
export const RING = 12;
export const MIN_RING = 7;
/** The clear space kept between a ring and another body's disk or ring. */
const RING_CLEAR = 2;
/** A label's height, so it isn't put past the frame's bottom. */
const LABEL_HEIGHT = 40;

/**
 * Where each body's name goes: under it, or above a body too small to see. A body is named
 * only while it's on the frame and stands apart: one inside a larger named body's disk is
 * left to it, and so is a speck with no room for its ring beside a named body, as Earth and
 * Jupiter are beside the Sun once Arcturus or Betelgeuse dwarfs it. A ring shrinks to the room
 * it has, so it never crosses a named body. A large body whose center is off the frame is
 * named at the top, pointing to it.
 */
export function labelPlaces(view: ChainView, area: Area): LabelPlace[] {
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const onScreen = view.centers.map(([x, y], i) => ({
    x: middle.x + x * area.height,
    y: middle.y - y * area.height,
    r: view.radii[i] * area.height,
  }));
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const named: number[] = [];
  /** How far from its center each named body's mark reaches: its disk, or its ring. */
  const reach: number[] = [];
  const places: LabelPlace[] = [];
  const bySize = onScreen.map((_, i) => i).sort((a, b) => onScreen[b].r - onScreen[a].r);
  for (const i of bySize) {
    const p = onScreen[i];
    const hidden: LabelPlace = { shown: false, x: p.x, y: p.y, ring: null, edge: null };
    const inView = p.x >= area.x && p.x <= right;
    const reaches = p.x - p.r < right && p.x + p.r > area.x;
    const tiny = p.r < TINY;
    let inside = false;
    let room = RING;
    for (const j of named) {
      const q = onScreen[j];
      const apart = Math.hypot(p.x - q.x, p.y - q.y);
      if (apart < q.r + 4) inside = true;
      room = Math.min(room, apart - reach[j] - RING_CLEAR);
    }
    if (!view.shown[i] || inside || !reaches || (tiny && room < MIN_RING)) {
      places[i] = hidden;
      continue;
    }
    named.push(i);
    reach[i] = tiny ? room : p.r;
    if (!inView) {
      const left = p.x < area.x;
      places[i] = {
        shown: true,
        x: left ? area.x + 12 : right - 12,
        y: area.y + 12,
        ring: null,
        edge: left ? "left" : "right",
      };
      continue;
    }
    if (tiny) {
      places[i] = {
        shown: true,
        x: p.x,
        y: p.y - room - 6 - LABEL_HEIGHT,
        ring: { x: p.x, y: p.y, r: room },
        edge: null,
      };
      continue;
    }
    const below = p.y + p.r + 10;
    const y =
      below + LABEL_HEIGHT <= bottom ? below : Math.max(area.y + 4, p.y - p.r - 10 - LABEL_HEIGHT);
    places[i] = {
      shown: true,
      x: p.x,
      y: Math.min(y, bottom - LABEL_HEIGHT),
      ring: null,
      edge: null,
    };
  }
  return places;
}
