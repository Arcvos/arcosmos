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
// A third kind of scene puts one body in the Sun's place: alone where the Sun is on the row,
// with the planets' orbits drawn around it as rings. Flying into it, the row's other bodies
// fade out as the body slides there, then the orbits draw in one after another, innermost
// first. The Sun itself can be put there too, with one orbit marked among the others and a
// ruler out to it.
//
// The fourth crosses the gulf to another star: the Sun and the star alone, at their true
// distance apart, with the ruler grown from the marked orbit to the star. Everything else
// fades, the sky behind too, so nothing else is in between. The star is a body off the row
// (Far), placed at its distance from the Sun.

import { FIT_HEIGHT, GAP, zoomRange } from "#/components/apps/sizes/layout";
import type { Box } from "#/components/apps/viewport/insets";

/**
 * What a scene frames: one body alone; two side by side; one in the place of the Sun (the
 * body `sun`) with the planets' orbits around it, the frame reaching out to the orbit named
 * `reach`, and the orbit `mark`, if any, marked and measured; or the Sun and a star across the
 * gulf between them. Bodies are numbered as the chain lists them.
 */
export type Scene =
  | { kind: "solo"; body: number }
  | { kind: "pair"; bodies: [number, number] }
  | { kind: "orbits"; body: number; sun: number; reach: string; mark?: string }
  | { kind: "gulf"; sun: number; star: number };

/** A body off the row: a star drawn `distance` solar radii past the body `from`, the Sun. */
export interface Far {
  body: number;
  from: number;
  distance: number;
}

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
 * dwarfs them. A body off the row (`far`) takes no place in it: it's drawn at its distance
 * from its own body.
 */
export function rowOf(radii: readonly number[], far: readonly Far[] = []): number[] {
  const off = new Set(far.map((f) => f.body));
  const row = radii.map(() => 0);
  let last = -1;
  for (let i = 0; i < radii.length; i++) {
    if (off.has(i)) continue;
    if (last >= 0) {
      const [a, b] = [radii[last], radii[i]];
      const gap = (ROW_GAP * 2 * Math.max(a, b)) / FIT_HEIGHT;
      row[i] = row[last] + a + gap + b;
    }
    last = i;
  }
  for (const f of far) row[f.body] = row[f.from] + f.distance;
  return row;
}

/**
 * How much of the free area's width the gulf between the Sun and a star spans, in the scene
 * that crosses it: the two either side of the middle, room left for their names.
 */
export const GULF_SPAN = 0.6;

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
    return { scale: (ORBIT_FIT * Math.min(1, aspect)) / reach, x: row[scene.sun] };
  }
  if (scene.kind === "gulf") {
    const apart = Math.abs(row[scene.star] - row[scene.sun]);
    return { scale: (GULF_SPAN * aspect) / apart, x: (row[scene.sun] + row[scene.star]) / 2 };
  }
  const [i, j] = scene.bodies;
  const { fit } = zoomRange([radii[i], radii[j]], aspect);
  const left = row[i] - radii[i];
  const right = row[j] + radii[j];
  return { scale: fit, x: (left + right) / 2 };
}

/** The bodies a scene frames, its subject last. */
export function bodiesOf(scene: Scene): number[] {
  switch (scene.kind) {
    case "pair":
      return [...scene.bodies];
    case "gulf":
      return [scene.sun, scene.star];
    default:
      return [scene.body];
  }
}

/**
 * How far the view has turned from the row as it is to the Sun's place: which bodies show,
 * which have slid there, how far the orbits have drawn in, and what's measured. Each part
 * runs from 0 (the row as it is) to 1.
 */
export interface Place {
  /** The body whose place on the row is the Sun's: bodies slide there. */
  sun: number;
  /** How much of each body is drawn. */
  alpha: number[];
  /** How far each body has slid from its own place on the row to the Sun's. */
  slide: number[];
  /** The body in the Sun's place, whose surface the orbits are measured against. */
  holder: number;
  /** How far the orbits have drawn in: each takes its part of it, the innermost first. */
  rings: number;
  /** The orbit marked, and how strongly. */
  mark: string | null;
  marked: number;
  /** How strongly the orbits beside the marked one are drawn: all of them in the Sun's place, none across the gulf. */
  others: number;
  /** The ruler out from the Sun's place: how much of it is drawn, and its length in solar radii. */
  ruler: number;
  reach: number | null;
  /** How far the view has turned to the gulf between the Sun and a star: the sky fades out. */
  gulf: number;
  /** The star across the gulf. */
  star: number | null;
}

/**
 * The place a scene holds, over a row (`row`, which numbers its bodies), with the planets'
 * `orbits`: a body in the Sun's place, or the gulf to a star. None for the row as it is.
 */
export function placeOf(
  scene: Scene,
  row: readonly number[],
  orbits: readonly Orbit[] = [],
): Place | null {
  const only = (...bodies: number[]) => row.map((_, i) => (bodies.includes(i) ? 1 : 0));
  if (scene.kind === "orbits") {
    const marked = scene.mark ? orbits.find((o) => o.name === scene.mark) : undefined;
    return {
      sun: scene.sun,
      alpha: only(scene.body),
      slide: only(scene.body),
      holder: scene.body,
      rings: 1,
      mark: marked?.name ?? null,
      marked: marked ? 1 : 0,
      others: 1,
      ruler: marked ? 1 : 0,
      reach: marked?.radius ?? null,
      gulf: 0,
      star: null,
    };
  }
  if (scene.kind === "gulf") {
    return {
      sun: scene.sun,
      alpha: only(scene.sun, scene.star),
      slide: only(),
      holder: scene.sun,
      rings: 1,
      mark: null,
      marked: 0,
      others: 0,
      ruler: 1,
      reach: Math.abs(row[scene.star] - row[scene.sun]),
      gulf: 1,
      star: scene.star,
    };
  }
  return null;
}

/** The row as it is, for a flight between it and `place`: every body shown in its own place. */
function openRow(place: Place): Place {
  return {
    ...place,
    alpha: place.alpha.map(() => 1),
    slide: place.slide.map(() => 0),
    holder: place.holder,
    rings: 0,
    marked: 0,
    ruler: 0,
    gulf: 0,
    star: null,
  };
}

/** Whether two places are the same: a flight between them turns nothing. */
export function samePlace(a: Place | null, b: Place | null): boolean {
  if (!a || !b) return a === b;
  const same = (x: readonly number[], y: readonly number[]) => x.every((v, i) => v === y[i]);
  return (
    a.sun === b.sun &&
    a.holder === b.holder &&
    a.mark === b.mark &&
    a.star === b.star &&
    a.rings === b.rings &&
    a.marked === b.marked &&
    a.others === b.others &&
    a.ruler === b.ruler &&
    a.reach === b.reach &&
    a.gulf === b.gulf &&
    same(a.alpha, b.alpha) &&
    same(a.slide, b.slide)
  );
}

/** When, in a flight's time, a body leaving is gone, and when one arriving starts and ends fading in. */
const FADE_OUT_END = 0.5;
const FADE_IN_START = 0.35;
const FADE_IN_END = 0.85;

/**
 * The place `t` of the way through a flight (0 to 1, in time) from `from` to `to`, eased as
 * the camera is, so the turn starts and ends at rest with it. A body leaving fades out over
 * the flight's first half, one arriving over most of its second, so two in the Sun's place
 * cross-fade; so do the orbits beside a marked one. A body slides only while it shows. The ruler grows on a log scale, as the
 * camera zooms, so its length on screen changes smoothly however far it reaches.
 */
export function placeAt(from: Place | null, to: Place | null, t: number): Place | null {
  if (!from && !to) return null;
  if (t >= 1) return to;
  if (t <= 0) return from;
  const a = from ?? openRow(to!);
  const b = to ?? openRow(from!);
  const e = ease(t);
  const mix = (x: number, y: number) => x + (y - x) * e;
  const fade = (x: number, y: number) => {
    if (y < x) return x + (y - x) * ease(t / FADE_OUT_END);
    if (y > x) return x + (y - x) * ease((t - FADE_IN_START) / (FADE_IN_END - FADE_IN_START));
    return x;
  };
  const alpha = a.alpha.map((x, i) => fade(x, b.alpha[i]));
  const slide = a.slide.map((x, i) => {
    if (b.alpha[i] === 0) return x;
    if (a.alpha[i] === 0) return b.slide[i];
    return mix(x, b.slide[i]);
  });
  const reach =
    a.reach === null ? b.reach : b.reach === null ? a.reach : a.reach * (b.reach / a.reach) ** e;
  return {
    sun: b.sun,
    alpha,
    slide,
    holder: alpha[b.holder] >= alpha[a.holder] ? b.holder : a.holder,
    rings: mix(a.rings, b.rings),
    mark: b.mark ?? a.mark,
    marked: mix(a.marked, b.marked),
    others: fade(a.others, b.others),
    ruler: mix(a.ruler, b.ruler),
    reach,
    gulf: mix(a.gulf, b.gulf),
    star: b.star ?? a.star,
  };
}
/** Where in the turn the innermost orbit starts to draw in, how far behind it the outermost starts, and how long each takes. */
const RING_START = 0.3;
const RING_STAGGER = 0.3;
const RING_DRAW = 0.4;

/**
 * The body a flight into `to` follows: the Sun into its place or across the gulf; else one
 * both scenes frame; else the smaller of those `to` frames.
 */
export function anchorOf(from: Scene | null, to: Scene, radii: readonly number[]): number {
  if (to.kind === "orbits" || to.kind === "gulf") return to.sun;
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

/**
 * The shortest flight across the gulf to a star, or back: long enough to watch the ruler
 * count out from the Earth's orbit to the star.
 */
export const GULF_SECONDS = 7;

/** The shortest flight between two places: none, a turn to or from the Sun's place, or the gulf. */
export function leastSeconds(from: Place | null, to: Place | null) {
  if ((from?.star ?? null) !== (to?.star ?? null)) return GULF_SECONDS;
  return samePlace(from, to) ? 0 : TURN_SECONDS;
}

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
  /** How much of the sky behind is drawn, 0 to 1: across the gulf to a star, none. */
  sky: number;
  /** The Sun's place as drawn, and what's turned to there: what orbitRings and rulerOf draw from. */
  place: PlaceView | null;
}

/** The Sun's place on a frame, and what the view has turned to there (Place). */
export interface PlaceView {
  /** The Sun's place, in frame heights from the free area's middle. */
  center: [number, number];
  /** The camera's scale: frame heights per solar radius. */
  scale: number;
  /** The radius of the body in the Sun's place, in frame heights. */
  disk: number;
  rings: number;
  mark: string | null;
  marked: number;
  others: number;
  ruler: number;
  reach: number | null;
  gulf: number;
  star: number | null;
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
  const onScreen = (x: number) => (x - camera.x) * camera.scale;
  const centers = row.map((x, i): [number, number] => [
    onScreen(place ? x + place.slide[i] * (row[place.sun] - x) : x),
    0,
  ]);
  const drawn = radii.map((r) => r * camera.scale);
  const alpha = radii.map((_, i) => place?.alpha[i] ?? 1);
  const shown = centers.map(
    ([x], i) => alpha[i] > 0 && Math.abs(x) - drawn[i] < aspect / 2 + GLOW_REACH,
  );
  return {
    centers,
    radii: drawn,
    shown,
    alpha,
    sky: 1 - (place?.gulf ?? 0),
    place: place && {
      center: [onScreen(row[place.sun]), 0],
      scale: camera.scale,
      disk: drawn[place.holder],
      rings: place.rings,
      mark: place.mark,
      marked: place.marked,
      others: place.others,
      ruler: place.ruler,
      reach: place.reach,
      gulf: place.gulf,
      star: place.star,
    },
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
  /**
   * How strongly it's drawn, 0 to 1: an orbit too small on screen to see fades away, and so
   * does one beside the marked orbit as the view crosses the gulf (`kept`).
   */
  opacity: number;
  /** How much it's kept beside the marked orbit, 0 to 1: its name fades with it. */
  kept: number;
  /** How strongly it's marked, 0 to 1: the orbit the ruler measures. */
  marked: number;
}

/** Below this radius on screen, in CSS pixels, an orbit isn't drawn; above the second, fully. */
const RING_GONE = 2;
const RING_FULL = 10;

/**
 * The orbits around the body in the Sun's place, smallest first as `orbits` gives them, on
 * a frame's free area; none while no body holds it. Each draws in over part of the turn,
 * the innermost first.
 */
export function orbitRings(view: ChainView, area: Area, orbits: readonly Orbit[]): RingMark[] {
  const place = view.place;
  if (!place || place.rings <= 0) return [];
  const { x, y } = sunsPlaceOn(place, area);
  const disk = place.disk * area.height;
  const last = Math.max(1, orbits.length - 1);
  return orbits.map((orbit, i) => {
    const r = orbit.radius * place.scale * area.height;
    const start = RING_START + (RING_STAGGER * i) / last;
    const kept = orbit.name === place.mark ? 1 : place.others;
    return {
      x,
      y,
      r,
      drawn: ease((place.rings - start) / RING_DRAW),
      inside: r < disk,
      opacity: ease((r - RING_GONE) / (RING_FULL - RING_GONE)) * kept,
      kept,
      marked: orbit.name === place.mark ? place.marked : 0,
    };
  });
}

/** The Sun's place on a frame's free area, in CSS pixels. */
function sunsPlaceOn(place: PlaceView, area: Area) {
  const [cx, cy] = place.center;
  return {
    x: area.x + area.width / 2 + cx * area.height,
    y: area.y + area.height / 2 - cy * area.height,
  };
}

/** The ruler out from the Sun's place, as a frame draws it, in CSS pixels. */
export interface Ruler {
  /** From the Sun's place, to the right, along the row. */
  x0: number;
  x1: number;
  y: number;
  /** How much of it is drawn, 0 to 1. */
  opacity: number;
  /** Its length in solar radii. */
  length: number;
}

/** The ruler out from the Sun's place, to the marked orbit or across the gulf; none without one. */
export function rulerOf(view: ChainView, area: Area): Ruler | null {
  const place = view.place;
  if (!place || place.reach === null || place.ruler <= 0) return null;
  const { x, y } = sunsPlaceOn(place, area);
  return {
    x0: x,
    x1: x + place.reach * place.scale * area.height,
    y,
    opacity: place.ruler,
    length: place.reach,
  };
}

/** The space between a scene's words and the ruler above them, or the ring they sit beside. */
export const WORDS_GAP = 24;

/**
 * Where a scene of orbits puts its words on the drawing, a box `size` big, by the ring of the
 * orbit it reaches to (`ring`), in CSS pixels: in the room to the ring's right, at the ruler's
 * height, then its left, then below it, then above it, the first place inside the free area
 * and clear of `avoid` (the lab's cards). Outside the ring, so they never sit across the
 * orbits inside it. Measuring that orbit (`measured`), where none of those is clear, under the
 * ruler's middle, inside the ring: slid toward the Sun as far as they must to stay inside it,
 * never onto the Sun's own spikes. With none, to the ring's right, kept to the area.
 */
export function wordsPlace(
  ring: { x: number; y: number; r: number },
  measured: boolean,
  area: Area,
  size: NoteSize,
  avoid: readonly Box[] = [],
): Box {
  const { width: w, height: h } = size;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const at = (x: number, top: number): Box => ({
    left: x - w / 2,
    top,
    right: x + w / 2,
    bottom: top + h,
  });
  const clear = (b: Box) =>
    b.left >= area.x + NOTE_MARGIN &&
    b.right <= right - NOTE_MARGIN &&
    b.top >= area.y + NOTE_MARGIN &&
    b.bottom <= bottom - NOTE_MARGIN &&
    !avoid.some((a) => overlaps(b, a));
  const toRight = Math.max(ring.x + ring.r + WORDS_GAP + w / 2, (ring.x + ring.r + right) / 2);
  const toLeft = Math.min(ring.x - ring.r - WORDS_GAP - w / 2, (area.x + ring.x - ring.r) / 2);
  const tries: Box[] = [
    at(toRight, ring.y - h / 2),
    at(toLeft, ring.y - h / 2),
    at(ring.x, ring.y + ring.r + WORDS_GAP),
    at(ring.x, ring.y - ring.r - WORDS_GAP - h),
  ];
  if (measured) {
    // The corner farthest from the Sun, at the bottom on its far side, keeps inside the ring.
    const inner = ring.r - NOTE_GAP;
    const down = WORDS_GAP + h;
    if (inner > down) {
      const x = Math.min(ring.x + ring.r / 2, ring.x + Math.sqrt(inner ** 2 - down ** 2) - w / 2);
      if (x - w / 2 >= ring.x + NOTE_MARGIN) tries.push(at(x, ring.y + WORDS_GAP));
    }
  }
  const found = tries.find(clear);
  if (found) return found;
  const x = Math.max(area.x + NOTE_MARGIN + w / 2, Math.min(right - NOTE_MARGIN - w / 2, toRight));
  const top = Math.max(area.y + NOTE_MARGIN, Math.min(bottom - NOTE_MARGIN - h, ring.y - h / 2));
  return at(x, top);
}

/**
 * A box lifted straight up over each of `over` in its way, until none is: where the gulf's
 * title goes when a note takes its place over the ruler. Null where that would take it out
 * of the free area.
 */
export function liftedClear(box: Box, over: readonly Box[], area: Area): Box | null {
  let at = box;
  for (;;) {
    const hit = over.find((o) => overlaps(at, o));
    if (!hit) break;
    at = { ...at, top: hit.top - (at.bottom - at.top), bottom: hit.top };
  }
  return at.top >= area.y + NOTE_MARGIN ? at : null;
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
/**
 * Below this radius on screen, in CSS pixels, an orbit isn't named; above the second, fully:
 * names go well before their rings, which crowd together as they shrink.
 */
const LABEL_GONE = 6;
const LABEL_FULL = 12;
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
    const opacity =
      ease((ring.drawn - LABEL_FROM) / (1 - LABEL_FROM)) *
      ease((ring.r - LABEL_GONE) / (LABEL_FULL - LABEL_GONE)) *
      ring.kept;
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
 * Where each body's note goes. Only a body with a note to show is noted (one with a size in
 * `sizes`): a scene that measures an orbit notes none. At most two are (`MAX_NOTES`), the
 * largest on the frame that stand apart: one inside a larger noted body's disk is left to it, and so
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
    const size = sizes[i];
    if (!size || full || !view.shown[i] || inside || !reaches || (tiny && room < MIN_RING)) {
      places[i] = hidden;
      continue;
    }
    named.push(i);
    reach[i] = tiny ? room : p.r;
    const { width: w, height: h } = size;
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
    // Only bodies drawn: one faded out as another takes the Sun's place hides nothing.
    const others = onScreen.filter((_, j) => j !== i && view.shown[j]);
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
