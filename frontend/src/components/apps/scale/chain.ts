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
import type { Box } from "#/components/apps/viewport/insets";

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

/** A note's size as drawn, in CSS pixels. */
export interface NoteSize {
  width: number;
  height: number;
}

/** Which side of its body a note sits on, its leader running from there back to the body. */
export type NoteSide = "below" | "above" | "right" | "left" | "inside" | "edge-left" | "edge-right";

/** Where a body's note goes on a frame, in CSS pixels. */
export interface NotePlace {
  shown: boolean;
  /** The note's top left corner. */
  x: number;
  y: number;
  side: NoteSide;
  /**
   * Where the leader meets the note: along its top or bottom edge (below, above) or its left
   * or right edge (right, left), in CSS pixels from the note's corner. Null for no leader.
   */
  leader: number | null;
  /** A body too small to see is ringed, at its center, with radius `r`. */
  ring: { x: number; y: number; r: number } | null;
}

/** Below this radius on screen, in CSS pixels, a body is ringed and its note set above it. */
export const TINY = 6;
/** A ring's radius in CSS pixels where there's room, and the smallest drawn where there isn't. */
export const RING = 12;
export const MIN_RING = 7;
/** The clear space kept between a ring and another body's disk or ring. */
const RING_CLEAR = 2;
/** The most bodies noted at once: the two largest on the frame, a scene's pair. */
export const MAX_NOTES = 2;
/** The space between a body's disk (or ring) and its note: its leader's length. */
export const NOTE_GAP = 14;
/** The space kept between a note and the free area's edges, and between it and anything it avoids. */
export const NOTE_MARGIN = 8;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** How far inside a note's ends its body must stay when the note slides along its side. */
const SPAN_INSET = 16;

/** Whether a box reaches into a disk. */
const touches = (a: Box, disk: { x: number; y: number; r: number }) =>
  Math.hypot(
    disk.x - Math.max(a.left, Math.min(a.right, disk.x)),
    disk.y - Math.max(a.top, Math.min(a.bottom, disk.y)),
  ) < disk.r;

/**
 * Where each body's note goes. At most two bodies are noted (`MAX_NOTES`), the largest
 * on the frame that stand apart: one inside a larger noted body's disk is left to it, and so
 * is a speck with no room for its ring beside a noted body, as Earth and Jupiter are beside
 * the Sun once Arcturus or Betelgeuse dwarfs it. More notes only cluttered the drawing. A
 * ring shrinks to the room it has, so it never crosses a noted body.
 *
 * Each note takes the first place that keeps clear of the lab's interface (`avoid`) and of
 * the notes placed before it, larger bodies first: under its body, then beside it on the
 * right or the left, then above it; a speck's above its ring, then under it. Each place is
 * also tried slid along its side past what's in the way, as long as the note still spans
 * its body. A place that hides no small body (one the note could cover whole) comes first,
 * and of those, one over open sky rather than another body's disk. Where none is clear it
 * takes the first that fits in the free area, or failing that sits inside its body's disk,
 * at the area's bottom. A large body whose center is off the frame is noted at that edge,
 * pointing to it.
 */
export function notePlaces(
  view: ChainView,
  area: Area,
  sizes: readonly (NoteSize | undefined)[],
  avoid: readonly Box[] = [],
): NotePlace[] {
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const onScreen = view.centers.map(([x, y], i) => ({
    x: middle.x + x * area.height,
    y: middle.y - y * area.height,
    r: view.radii[i] * area.height,
  }));
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const named: number[] = [];
  /** How far from its center each noted body's mark reaches: its disk, or its ring. */
  const reach: number[] = [];
  const taken: Box[] = [...avoid];
  const places: NotePlace[] = [];
  const bySize = onScreen.map((_, i) => i).sort((a, b) => onScreen[b].r - onScreen[a].r);
  for (const i of bySize) {
    const p = onScreen[i];
    const hidden: NotePlace = {
      shown: false,
      x: p.x,
      y: p.y,
      side: "below",
      leader: null,
      ring: null,
    };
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
    const full = named.length >= MAX_NOTES;
    if (full || !view.shown[i] || inside || !reaches || (tiny && room < MIN_RING)) {
      places[i] = hidden;
      continue;
    }
    named.push(i);
    reach[i] = tiny ? room : p.r;
    const { width: w, height: h } = sizes[i] ?? { width: 0, height: 0 };
    const clampX = (x: number) =>
      Math.max(area.x + NOTE_MARGIN, Math.min(right - NOTE_MARGIN - w, x));
    const clampY = (y: number) =>
      Math.max(area.y + NOTE_MARGIN, Math.min(bottom - NOTE_MARGIN - h, y));
    const fits = (c: { x: number; y: number }) =>
      c.x >= area.x + NOTE_MARGIN - 0.5 &&
      c.x + w <= right - NOTE_MARGIN + 0.5 &&
      c.y >= area.y + NOTE_MARGIN - 0.5 &&
      c.y + h <= bottom - NOTE_MARGIN + 0.5;
    const ring = tiny ? { x: p.x, y: p.y, r: room } : null;

    let candidates: Omit<NotePlace, "shown" | "ring">[];
    if (!inView) {
      const left = p.x < area.x;
      const x = left ? area.x + NOTE_MARGIN : right - NOTE_MARGIN - w;
      candidates = [
        { x, y: clampY(p.y - h / 2), side: left ? "edge-left" : "edge-right", leader: null },
      ];
    } else {
      const mark = tiny ? room : p.r;
      const across = (x: number) => Math.max(0, Math.min(w, p.x - x));
      const down = (y: number) => Math.max(0, Math.min(h, p.y - y));
      const atX = clampX(p.x - w / 2);
      const below = {
        x: atX,
        y: p.y + mark + NOTE_GAP,
        side: "below" as const,
        leader: across(atX),
      };
      const above = {
        x: atX,
        y: p.y - mark - NOTE_GAP - h,
        side: "above" as const,
        leader: across(atX),
      };
      const atY = clampY(p.y - h / 2);
      const beside = [
        { x: p.x + mark + NOTE_GAP, y: atY, side: "right" as const, leader: down(atY) },
        { x: p.x - mark - NOTE_GAP - w, y: atY, side: "left" as const, leader: down(atY) },
      ];
      const sides: Omit<NotePlace, "shown" | "ring">[] = tiny
        ? [above, below, ...beside]
        : [below, ...beside, above];
      sides.push({ x: atX, y: bottom - NOTE_MARGIN - h, side: "inside", leader: null });
      // Each place, then the same place slid along its side just past what's in the way (the
      // step's card, an earlier note), nearest first, while the note still spans its body.
      candidates = sides.flatMap((c) => {
        const alongX = c.side !== "left" && c.side !== "right";
        const size = alongX ? w : h;
        const at = alongX ? p.x : p.y;
        const from = alongX ? c.x : c.y;
        const stops = taken
          .flatMap((t) =>
            alongX
              ? [t.right + NOTE_MARGIN, t.left - NOTE_MARGIN - size]
              : [t.bottom + NOTE_MARGIN, t.top - NOTE_MARGIN - size],
          )
          .filter((v) => v !== from && at >= v + SPAN_INSET && at <= v + size - SPAN_INSET)
          .sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
        return [
          c,
          ...stops.map((v) =>
            alongX
              ? { ...c, x: v, leader: c.leader === null ? null : across(v) }
              : { ...c, y: v, leader: down(v) },
          ),
        ];
      });
    }
    const boxOf = (c: { x: number; y: number }): Box => ({
      left: c.x - NOTE_MARGIN,
      top: c.y - NOTE_MARGIN,
      right: c.x + w + NOTE_MARGIN,
      bottom: c.y + h + NOTE_MARGIN,
    });
    const clear = (c: { x: number; y: number }) => !taken.some((t) => overlaps(boxOf(c), t));
    const others = onScreen.filter((_, j) => j !== i);
    // Never over a body the note could hide whole, a point of light with room for its ring,
    // where there's another place. Nor, for a speck, at the area's bottom, away from it.
    const hideable = others
      .filter((q) => q.r < Math.min(w, h) / 2)
      .map((q) => ({ ...q, r: Math.max(q.r, RING) }));
    const uncovering = (c: { x: number; y: number; side: NoteSide }) =>
      !(tiny && c.side === "inside") && !hideable.some((q) => touches(boxOf(c), q));
    // Over open sky where there's room, not over another body's disk: a red giant's surface
    // under a small star's note reads as part of the note. Not at the area's bottom for it,
    // though, away from its body: that's only for a body filling the frame.
    const disks = others.filter((q) => q.r >= TINY);
    const onSky = (c: { x: number; y: number; side: NoteSide }) =>
      c.side !== "inside" && !disks.some((q) => touches(boxOf(c), q));
    const chosen =
      candidates.find((c) => fits(c) && clear(c) && uncovering(c) && onSky(c)) ??
      candidates.find((c) => fits(c) && clear(c) && uncovering(c)) ??
      candidates.find((c) => fits(c) && clear(c)) ??
      candidates.find(fits) ??
      candidates[candidates.length - 1];
    taken.push(boxOf(chosen));
    places[i] = { shown: true, ...chosen, ring };
  }
  return places;
}
