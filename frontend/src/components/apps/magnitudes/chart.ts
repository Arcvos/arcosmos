// Where the magnitudes instrument puts its stars: across, by their order in the sky or their
// distance, and down, by their magnitude, brighter higher. Pure geometry, apart from the
// drawing (MagnitudesChart.tsx), so it can be tested.
import { inSet, type Show, type StarSet } from "./lab";
import type { MagStar } from "./model";

/** A star's place for a layout: `u` across the plot from 0 to 1, its magnitude, and whether it shows. */
export interface Place {
  u: number;
  /** The magnitude it's drawn at, or null for a star with none, drawn in the strip under the plot. */
  mag: number | null;
  alpha: number;
}

/** The magnitudes at the plot's top and bottom. */
export interface Range {
  bright: number;
  faint: number;
}

/** What the plot spans across, for a layout by distance: log10 of light-years at each edge. */
export interface Span {
  lo: number;
  hi: number;
}

/** The magnitude a star is drawn at in a layout: as it looks, or from 10 parsecs. */
export function magnitudeIn(star: MagStar, show: Show) {
  return (show === "ten" ? star.absG : star.g)?.value ?? null;
}

/** Room left and right of the stars across the plot, as a share of its width. */
const SIDE = 0.04;

/** The distances across, as log10 of light-years, for every star, with room either side. */
export function spanOf(stars: readonly MagStar[], standardLy: number): Span {
  const logs = [...stars.map((s) => Math.log10(s.ly.value)), Math.log10(standardLy)];
  const lo = Math.min(...logs);
  const hi = Math.max(...logs);
  const pad = (hi - lo) * 0.06;
  return { lo: lo - pad, hi: hi + pad };
}

/** Where a distance in light-years lies across the plot, from 0 to 1. */
export const uOfLy = (ly: number, span: Span) => (Math.log10(ly) - span.lo) / (span.hi - span.lo);

/**
 * Each star's place in a layout. In the sky's, the stars shown stand in a row from the
 * brightest-looking to the faintest, those with no G last; by distance, each is across at its
 * own distance. Stars not shown keep a place, unseen, where they'd stand with every star shown,
 * so they come in there.
 */
export function placesOf(
  stars: readonly MagStar[],
  show: Show,
  set: StarSet,
  span: Span,
): Map<string, Place> {
  const places = new Map<string, Place>();
  const inRow = (some: readonly MagStar[]) => {
    const order = [...some].sort(
      (a, b) => (a.g?.value ?? Infinity) - (b.g?.value ?? Infinity) || a.ly.value - b.ly.value,
    );
    return new Map(
      order.map((star, i) => [star.key, SIDE + ((1 - 2 * SIDE) * (i + 0.5)) / order.length]),
    );
  };
  const row = inRow(stars.filter((s) => inSet(s, set)));
  const everyStar = inRow(stars);
  for (const star of stars) {
    const shown = inSet(star, set);
    const u =
      show === "sky" ? (row.get(star.key) ?? everyStar.get(star.key)!) : uOfLy(star.ly.value, span);
    places.set(star.key, { u, mag: magnitudeIn(star, show), alpha: shown ? 1 : 0 });
  }
  return places;
}

/**
 * How large a star is drawn, from 1 for the brightest a layout holds down to a floor: a picture
 * of how bright it looks, not a measure of it. Each magnitude fainter is a tenth of a power of
 * ten smaller, so a star 10 magnitudes fainter is a tenth the size, and still a dot.
 */
export function glowOf(magnitude: number, brightest: number) {
  return Math.max(0.16, Math.min(1, 10 ** (-0.1 * (magnitude - brightest))));
}

/**
 * The magnitudes the plot spans for a layout: its stars' with some room, and in the sky's and
 * by distance the eye's limit too; from 10 parsecs, the Sun's.
 */
export function rangeOf(
  stars: readonly MagStar[],
  show: Show,
  set: StarSet,
  { eye, sun }: { eye: number; sun: number },
): Range {
  const mags = stars
    .filter((s) => inSet(s, set))
    .map((s) => magnitudeIn(s, show))
    .filter((m): m is number => m !== null);
  mags.push(show === "ten" ? sun : eye);
  const bright = Math.floor((Math.min(...mags) - 0.6) * 2) / 2;
  const faint = Math.ceil((Math.max(...mags) + 0.6) * 2) / 2;
  return { bright, faint };
}

/** The ticks of the magnitude axis: whole magnitudes, every 1, 2 or 5, at least `gap` px apart. */
export function magnitudeTicks(range: Range, height: number, gap: number) {
  const span = range.faint - range.bright;
  const step = [1, 2, 5].find((s) => (height * s) / span >= gap) ?? 10;
  const ticks: number[] = [];
  for (let m = Math.ceil(range.bright / step) * step; m <= range.faint; m += step) ticks.push(m);
  return ticks;
}

/** The ticks of the distance axis, in light-years: 1, 3, 10, 30 and so on, inside the span. */
export function distanceTicks(span: Span) {
  const ticks: number[] = [];
  for (let decade = Math.floor(span.lo); decade <= Math.ceil(span.hi); decade++) {
    for (const k of [1, 3]) {
      const ly = k * 10 ** decade;
      const log = Math.log10(ly);
      if (log >= span.lo && log <= span.hi) ticks.push(ly);
    }
  }
  return ticks;
}

/** A box on the drawing, in CSS pixels. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** A name to place beside its star: where the star is, and how large the name is. */
export interface Labeled {
  key: string;
  x: number;
  y: number;
  /** How far from the star's center the name keeps. */
  clear: number;
  width: number;
  height: number;
}

/** A star as drawn, ring included, which other stars' names keep off. */
export interface Disc {
  key: string;
  x: number;
  y: number;
  r: number;
}

const touches = (rect: Rect, disc: Disc) => {
  const x = Math.min(Math.max(disc.x, rect.left), rect.right);
  const y = Math.min(Math.max(disc.y, rect.top), rect.bottom);
  return (x - disc.x) ** 2 + (y - disc.y) ** 2 < disc.r ** 2;
};

/**
 * Places names beside their stars, in the order given (the most wanted first), each on the
 * first of the right, left, above, below and the four corners (then, if `farther`, the same a
 * little farther out) that's inside `bounds` and clear of the names placed before it, of
 * `keepOut` and of the other stars' `discs`, so no name sits nearer another star than its
 * own. A name with no such place isn't shown, unless it's `forced`: those take the place
 * inside that covers the fewest names, then the fewest stars.
 */
export function placeLabels(
  wanted: readonly Labeled[],
  bounds: Rect,
  keepOut: readonly Rect[],
  forced: ReadonlySet<string> = new Set(),
  discs: readonly Disc[] = [],
  farther = true,
): Map<string, Rect> {
  const placed = new Map<string, Rect>();
  const taken: Rect[] = [...keepOut];
  for (const l of wanted) {
    const { x, y, width: w, height: h } = l;
    const around = (clear: number): Rect[] => {
      const c = clear * 0.75;
      return [
        { left: x + clear, top: y - h / 2, right: x + clear + w, bottom: y + h / 2 },
        { left: x - clear - w, top: y - h / 2, right: x - clear, bottom: y + h / 2 },
        { left: x - w / 2, top: y - clear - h, right: x + w / 2, bottom: y - clear },
        { left: x - w / 2, top: y + clear, right: x + w / 2, bottom: y + clear + h },
        { left: x + c, top: y - c - h, right: x + c + w, bottom: y - c },
        { left: x + c, top: y + c, right: x + c + w, bottom: y + c + h },
        { left: x - c - w, top: y - c - h, right: x - c, bottom: y - c },
        { left: x - c - w, top: y + c, right: x - c, bottom: y + c + h },
      ];
    };
    // Close to the star first, then a little farther out.
    const options = farther ? [...around(l.clear), ...around(l.clear + h * 0.6)] : around(l.clear);
    const inside = (r: Rect) =>
      r.left >= bounds.left &&
      r.right <= bounds.right &&
      r.top >= bounds.top &&
      r.bottom <= bounds.bottom;
    const others = discs.filter((d) => d.key !== l.key);
    const cost = (r: Rect) =>
      taken.filter((t) => overlaps(r, t)).length * 100 + others.filter((d) => touches(r, d)).length;
    let at = options.find((r) => inside(r) && cost(r) === 0);
    if (!at && forced.has(l.key)) {
      const within = options.filter(inside);
      at = within.length
        ? within.reduce((best, r) => (cost(r) < cost(best) ? r : best))
        : options[0];
    }
    if (!at) continue;
    placed.set(l.key, at);
    taken.push(at);
  }
  return placed;
}
