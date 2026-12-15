// The scale instrument's chain: bodies on one row at their true relative size, smallest
// first, and a camera that moves along it on a log scale, scene by scene. Lengths along the
// row are in solar radii; on screen, in frame heights from the middle of the free area, y up,
// as the portrait shaders take them.
//
// A scene frames one body alone, or two side by side as the size comparison's widest view
// draws them (sizes/layout.ts). Between two scenes the camera flies with the body they share
// as its anchor: its size on screen changes on a log scale, and its place glides from one
// scene's to the other's, so the eye can follow it as the next body comes in.
//
// A third kind of scene puts one body in the Sun's place: centered, alone, with the planets'
// orbits drawn around it as rings. Flying into it, the row's other bodies fade out as the
// body slides to the middle, then the orbits draw in one after another, innermost first.

import { FIT_HEIGHT, GAP, zoomRange } from "#/components/apps/sizes/layout";
import type { Box } from "#/components/apps/viewport/insets";

/**
 * What a scene frames: one body alone, two side by side, or one in the Sun's place with the
 * planets' orbits around it, the frame reaching out to the orbit named `reach`. Bodies are
 * numbered along the row.
 */
export type Scene =
  | { kind: "solo"; body: number }
  | { kind: "pair"; bodies: [number, number] }
  | { kind: "orbits"; body: number; reach: string };

/** A planet's orbit, drawn around a body in the Sun's place: its mean distance from the Sun, in solar radii. */
export interface Orbit {
  name: string;
  radius: number;
}

/**
 * How far from the free area's middle, in frame heights, a scene of orbits draws the orbit it
 * reaches to, on a frame at least as wide as tall. Out to Jupiter's, Betelgeuse is then drawn
 * about as large as a body alone (SOLO), and Saturn's orbit shows as arcs at a wide frame's sides.
 */
export const ORBIT_FIT = 0.42;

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

/**
 * The camera that frames `scene`, on a free area `aspect` times as wide as tall. A scene of
 * orbits reaches out to its orbit among `orbits`; without it, it frames its body as alone.
 */
export function sceneCamera(
  scene: Scene,
  radii: readonly number[],
  row: readonly number[],
  aspect: number,
  orbits: readonly Orbit[] = [],
): Camera {
  if (scene.kind === "solo") {
    return { scale: (SOLO * Math.min(1, aspect)) / radii[scene.body], x: row[scene.body] };
  }
  if (scene.kind === "orbits") {
    const reach =
      orbits.find((o) => o.name === scene.reach)?.radius ?? (radii[scene.body] * ORBIT_FIT) / SOLO;
    return { scale: (ORBIT_FIT * Math.min(1, aspect)) / reach, x: row[scene.body] };
  }
  const [i, j] = scene.bodies;
  const { fit } = zoomRange([radii[i], radii[j]], aspect);
  const left = row[i] - radii[i];
  const right = row[j] + radii[j];
  return { scale: fit, x: (left + right) / 2 };
}

/** The bodies a scene frames. */
export function bodiesOf(scene: Scene): number[] {
  return scene.kind === "pair" ? [...scene.bodies] : [scene.body];
}

/**
 * A body held in the Sun's place, and how far the view has turned to it: 0 is the row as it
 * is, 1 the body alone with the planets' orbits drawn around it.
 */
export interface Place {
  body: number;
  shown: number;
}

/** The place a scene holds: its body, fully turned to, for a scene of orbits; else none. */
export function placeOf(scene: Scene): Place | null {
  return scene.kind === "orbits" ? { body: scene.body, shown: 1 } : null;
}

/**
 * The place `t` of the way through a flight (0 to 1, in time) from `from` to `to`, eased as
 * the camera is, so the turn starts and ends at rest with it.
 */
export function placeAt(from: Place | null, to: Place | null, t: number): Place | null {
  const body = to?.body ?? from?.body;
  if (body === undefined) return null;
  const start = from?.body === body ? from.shown : 0;
  const end = to?.body === body ? to.shown : 0;
  const shown = start + (end - start) * ease(t);
  return shown > 0 ? { body, shown } : null;
}

/** How far into the turn the row's other bodies are gone: they fade out as the body slides. */
const ROW_FADE = 0.5;
/** Where in the turn the innermost orbit starts to draw in, how far behind it the outermost starts, and how long each takes. */
const RING_START = 0.3;
const RING_STAGGER = 0.3;
const RING_DRAW = 0.4;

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

/**
 * The shortest flight that turns to or from a body in the Sun's place: long enough for the
 * row to fade, the body to slide to the middle and the orbits to draw in one by one.
 */
export const TURN_SECONDS = 2.8;

/** A flight between two cameras, lasting at least `least` seconds. */
export function flightOf(from: Camera, to: Camera, anchor: number, least = 0): Flight {
  return { from, to, anchor, duration: Math.max(least, durationOf(from, to)) };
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
  /** How much of each body is drawn, 0 to 1: the row's others fade as one takes the Sun's place. */
  alpha: number[];
  /** The body in the Sun's place, the camera's scale (frame heights per solar radius) and how far the view has turned to it. */
  place: { body: number; scale: number; shown: number } | null;
}

/** How far past the frame's edge, in frame heights, a body's glow can still show. */
const GLOW_REACH = 1;

/**
 * The bodies as `camera` sees them, on a free area `aspect` times as wide as tall, with
 * `place`'s body turned to as far as it says.
 */
export function viewOf(
  camera: Camera,
  radii: readonly number[],
  row: readonly number[],
  aspect: number,
  place: Place | null = null,
): ChainView {
  const centers = row.map((x): [number, number] => [(x - camera.x) * camera.scale, 0]);
  const drawn = radii.map((r) => r * camera.scale);
  const alpha = radii.map((_, i) =>
    place && i !== place.body ? 1 - ease(place.shown / ROW_FADE) : 1,
  );
  const shown = centers.map(
    ([x], i) => alpha[i] > 0 && Math.abs(x) - drawn[i] < aspect / 2 + GLOW_REACH,
  );
  return {
    centers,
    radii: drawn,
    shown,
    alpha,
    place: place && { body: place.body, scale: camera.scale, shown: place.shown },
  };
}

/** One orbit as a frame draws it, in CSS pixels. */
export interface RingMark {
  /** Its center (the held body's) and radius. */
  x: number;
  y: number;
  r: number;
  /** How much of it is drawn, 0 to 1: the orbits draw in one after another as the view turns. */
  drawn: number;
  /** Inside the held body's disk: an orbit its surface would reach past. */
  inside: boolean;
}

/**
 * The orbits around the body in the Sun's place, smallest first as `orbits` gives them, on
 * a frame's free area; none while no body holds it. Each draws in over part of the turn,
 * the innermost first.
 */
export function orbitRings(view: ChainView, area: Area, orbits: readonly Orbit[]): RingMark[] {
  const place = view.place;
  if (!place) return [];
  const [cx, cy] = view.centers[place.body];
  const x = area.x + area.width / 2 + cx * area.height;
  const y = area.y + area.height / 2 - cy * area.height;
  const disk = view.radii[place.body] * area.height;
  const last = Math.max(1, orbits.length - 1);
  return orbits.map((orbit, i) => {
    const r = orbit.radius * place.scale * area.height;
    const start = RING_START + (RING_STAGGER * i) / last;
    return { x, y, r, drawn: ease((place.shown - start) / RING_DRAW), inside: r < disk };
  });
}

/** Where an orbit's name goes: centered on its ring, `opacity` as it fades in. */
export interface RingLabel {
  shown: boolean;
  /** Its top left corner, in CSS pixels. */
  x: number;
  y: number;
  opacity: number;
}

/**
 * The angles tried for an orbit's name, in degrees counterclockwise from the right: up and to
 * the left first, away from the step's card and the notes, which go below and beside a body.
 * One that can't go at the first (off the frame, or over another name) tries the rest.
 */
const LABEL_ANGLES = [120, 145, 165, 100, 190, 75];
/** How much of its ring is drawn before an orbit's name starts to show. */
const LABEL_FROM = 0.85;
/** The space kept around a name: from the frame's edges, other names and what it avoids. */
const LABEL_MARGIN = 4;

/**
 * Where each orbit's name goes, on its ring at the first angle that keeps it in the free area
 * and clear of `avoid` (the lab's cards) and the names placed before it, outermost first: the
 * orbits beyond the star's surface matter most. A name with no such place isn't shown, as
 * the innermost are when the rings crowd on a phone.
 */
export function orbitLabels(
  rings: readonly RingMark[],
  area: Area,
  sizes: readonly (NoteSize | undefined)[],
  avoid: readonly Box[] = [],
): RingLabel[] {
  const taken: Box[] = [...avoid];
  const labels: RingLabel[] = rings.map((ring) => ({
    shown: false,
    x: ring.x,
    y: ring.y,
    opacity: 0,
  }));
  const inArea = (b: Box) =>
    b.left >= area.x &&
    b.top >= area.y &&
    b.right <= area.x + area.width &&
    b.bottom <= area.y + area.height;
  for (let i = rings.length - 1; i >= 0; i--) {
    const ring = rings[i];
    const size = sizes[i];
    const opacity = ease((ring.drawn - LABEL_FROM) / (1 - LABEL_FROM));
    if (!size || opacity <= 0) continue;
    for (const degrees of LABEL_ANGLES) {
      const angle = (degrees * Math.PI) / 180;
      const x = ring.x + ring.r * Math.cos(angle) - size.width / 2;
      const y = ring.y - ring.r * Math.sin(angle) - size.height / 2;
      const box: Box = {
        left: x - LABEL_MARGIN,
        top: y - LABEL_MARGIN,
        right: x + size.width + LABEL_MARGIN,
        bottom: y + size.height + LABEL_MARGIN,
      };
      if (!inArea(box) || taken.some((t) => overlaps(box, t))) continue;
      taken.push(box);
      labels[i] = { shown: true, x, y, opacity };
      break;
    }
  }
  return labels;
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
