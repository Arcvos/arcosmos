// The H-R diagram's stars and its view: where each row of GET /stars/all goes on the
// diagram, which rows the filters show, what a selection holds, and how the view pans and
// zooms. Kept as typed arrays, one value per plotted star, with no object per star.
import { distanceModulusPc } from "@arcosmos/astronomy";
import type { AllStars } from "#/components/apps/neighborhood/allStars";
import { colorTemperatureFromGRp, starColor } from "#/components/apps/neighborhood/stars";
import { bpRpForTemperature, isGiant, isWhiteDwarf, SUN } from "./scales";

/** The stars the diagram can place: those with an absolute G and a color. */
export interface Plotted {
  all: AllStars;
  count: number;
  /** Each plotted star's row in `all`. */
  rows: Uint32Array;
  /** BP - RP as plotted: Gaia's, or for a converted star the one its G - RP stands for. */
  bpRp: Float32Array;
  /** Absolute G as plotted: Gaia's, or CNS5's from Hipparcos. */
  absoluteG: Float32Array;
  /** Distance from the Sun, parsecs. */
  distance: Float32Array;
  /** Apparent G, worked out from the absolute G and the distance. */
  apparentG: Float32Array;
  /** Parallax over its error; NaN where the stream has none. */
  parallaxOverError: Float32Array;
  /** Each star's color on screen, three bytes. */
  rgb: Uint8Array;
  /**
   * 1 for a star Gaia has no G for, placed by CNS5's G and G - RP from Hipparcos: its color is
   * the BP - RP of a main-sequence star at the temperature its G - RP gives.
   */
  converted: Uint8Array;
  convertedCount: number;
  /** Rows the diagram can't place: no G, or no color. */
  unplotted: number;
  /** The farthest plotted star, parsecs. */
  reach: number;
}

/** Colors by BP - RP to 0.005 mag, so a set's few thousand distinct colors are each worked out once. */
function colorCache() {
  const colors = new Map<number, [number, number, number]>();
  return (bpRp: number) => {
    const step = Math.round(bpRp * 200);
    let color = colors.get(step);
    if (!color) {
      color = starColor(step / 200);
      colors.set(step, color);
    }
    return color;
  };
}

/** Places every row of the table that has an absolute G and a color. */
export function placeStars(all: AllStars): Plotted {
  const n = all.count;
  const rows = new Uint32Array(n);
  const bpRp = new Float32Array(n);
  const absoluteG = new Float32Array(n);
  const distance = new Float32Array(n);
  const apparentG = new Float32Array(n);
  const parallaxOverError = new Float32Array(n);
  const rgb = new Uint8Array(n * 3);
  const converted = new Uint8Array(n);
  const colorOf = colorCache();
  let count = 0;
  let convertedCount = 0;
  let reach = 0;
  for (let row = 0; row < n; row++) {
    let color = all.bpRp[row];
    let magnitude = all.absoluteG[row];
    let fromHip = false;
    if (Number.isNaN(magnitude) || Number.isNaN(color)) {
      // The bright stars Gaia lacks: CNS5 gives them a G and a G - RP from Hipparcos instead.
      const gRp = all.gRpFromHip[row];
      magnitude = all.absoluteGFromHip[row];
      if (Number.isNaN(magnitude) || Number.isNaN(gRp)) continue;
      color = bpRpForTemperature(colorTemperatureFromGRp(gRp));
      fromHip = true;
    }
    const d = Math.hypot(
      all.position[row * 3],
      all.position[row * 3 + 1],
      all.position[row * 3 + 2],
    );
    if (!(d > 0)) continue;
    rows[count] = row;
    bpRp[count] = color;
    absoluteG[count] = magnitude;
    distance[count] = d;
    apparentG[count] = magnitude + distanceModulusPc(d);
    parallaxOverError[count] = all.parallaxOverError[row];
    rgb.set(fromHip ? starColor(null, all.gRpFromHip[row]) : colorOf(color), count * 3);
    if (fromHip) {
      converted[count] = 1;
      convertedCount++;
    }
    if (d > reach) reach = d;
    count++;
  }
  return {
    all,
    count,
    rows: rows.subarray(0, count),
    bpRp: bpRp.subarray(0, count),
    absoluteG: absoluteG.subarray(0, count),
    distance: distance.subarray(0, count),
    apparentG: apparentG.subarray(0, count),
    parallaxOverError: parallaxOverError.subarray(0, count),
    rgb: rgb.subarray(0, count * 3),
    converted: converted.subarray(0, count),
    convertedCount,
    // The Sun's own row, at no distance, isn't a row the diagram could place.
    unplotted: n - count,
    reach,
  };
}

/** The plotted star for a row of the table, or -1 if the diagram doesn't place that row. */
export function indexOfRow(p: Plotted, row: number) {
  // Rows are plotted in order, so a binary search finds one.
  let low = 0;
  let high = p.count - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (p.rows[mid] === row) return mid;
    if (p.rows[mid] < row) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}

/** The row of the table with a key (`catalog:record`, as starKey gives it), or -1. */
export function rowOfKey(all: AllStars, key: string) {
  const colon = key.indexOf(":");
  const catalog = all.catalogNames.indexOf(key.slice(0, colon));
  if (catalog < 0) return -1;
  let record: bigint;
  try {
    record = BigInt(key.slice(colon + 1));
  } catch {
    return -1;
  }
  for (let row = 0; row < all.count; row++) {
    if (all.record[row] === record && all.catalog[row] === catalog) return row;
  }
  return -1;
}

/** Apparent G of the faintest stars seen without a telescope under a dark sky, about. */
export const NAKED_EYE_G = 6;

/** Which of the plotted stars the diagram shows. */
export interface Filters {
  /** Only stars this near the Sun, parsecs; null for every star. */
  maxDistancePc: number | null;
  /** Only stars whose parallax is at least this many times its error; 0 for every star. */
  minParallaxOverError: number;
  /** Only stars bright enough in our sky to see without a telescope. */
  nakedEye: boolean;
}

/** 1 for each plotted star the filters show. */
export function visibility(p: Plotted, f: Filters) {
  const mask = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    if (f.maxDistancePc !== null && p.distance[i] > f.maxDistancePc) continue;
    // A star without a parallax error can't show it meets one.
    if (f.minParallaxOverError > 0 && !(p.parallaxOverError[i] >= f.minParallaxOverError)) continue;
    if (f.nakedEye && p.apparentG[i] > NAKED_EYE_G) continue;
    mask[i] = 1;
  }
  return mask;
}

/** A box on the diagram, in its own units: BP - RP across, absolute G down. */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A box with its corners in order, whichever way it was dragged. */
export function orderedBox(box: Box): Box {
  return {
    x0: Math.min(box.x0, box.x1),
    x1: Math.max(box.x0, box.x1),
    y0: Math.min(box.y0, box.y1),
    y1: Math.max(box.y0, box.y1),
  };
}

/** What the shown stars come to. The region counts follow scales.ts's rough lines. */
export interface Census {
  shown: number;
  /** Shown stars less luminous in G than the Sun. */
  fainterThanSun: number;
  whiteDwarfs: number;
  giants: number;
  /** Shown stars inside the selection, when there is one. */
  selected: number;
}

export function census(p: Plotted, mask: Uint8Array, selection: Box | null): Census {
  const result = { shown: 0, fainterThanSun: 0, whiteDwarfs: 0, giants: 0, selected: 0 };
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const x = p.bpRp[i];
    const y = p.absoluteG[i];
    result.shown++;
    if (y > SUN.absoluteG) result.fainterThanSun++;
    if (isWhiteDwarf(x, y)) result.whiteDwarfs++;
    else if (isGiant(x, y)) result.giants++;
    if (
      selection &&
      x >= selection.x0 &&
      x <= selection.x1 &&
      y >= selection.y0 &&
      y <= selection.y1
    )
      result.selected++;
  }
  return result;
}

/**
 * The part of the diagram in view: BP - RP from x0 (left) to x1, absolute G from y0 (top, the
 * brightest) to y1.
 */
export type View = Box;

/** The whole diagram, as it opens: every star the catalogs hold fits. */
export const HOME: View = { x0: -0.9, x1: 5.5, y0: -9, y1: 20.5 };

/** The view never leaves these bounds, nor closes in past these spans. */
const LIMITS: Box = { x0: -2.5, x1: 7.5, y0: -12, y1: 27 };
const MIN_SPAN = { x: 0.04, y: 0.15 };

/** A view kept inside the limits, no wider than them and no narrower than the least span. */
export function clampView(view: View): View {
  const fit = (from: number, to: number, low: number, high: number, least: number) => {
    let span = Math.min(Math.max(to - from, least), high - low);
    const middle = (from + to) / 2;
    let start = middle - span / 2;
    if (start < low) start = low;
    if (start + span > high) start = high - span;
    span = Math.min(span, high - start);
    return [start, start + span] as const;
  };
  const [x0, x1] = fit(view.x0, view.x1, LIMITS.x0, LIMITS.x1, MIN_SPAN.x);
  const [y0, y1] = fit(view.y0, view.y1, LIMITS.y0, LIMITS.y1, MIN_SPAN.y);
  return { x0, x1, y0, y1 };
}

/**
 * The view scaled by `factor` (above 1 closer) about a point of it, given as fractions of its
 * width and height from the top left: that point stays where it is on screen.
 */
export function zoomAbout(view: View, fx: number, fy: number, factor: number): View {
  const spanX = view.x1 - view.x0;
  const spanY = view.y1 - view.y0;
  // Both spans stop together at a limit, so the diagram keeps its proportions.
  const closest = Math.min(spanX / MIN_SPAN.x, spanY / MIN_SPAN.y);
  const widest = Math.max(spanX / (LIMITS.x1 - LIMITS.x0), spanY / (LIMITS.y1 - LIMITS.y0));
  const by = Math.min(closest, Math.max(widest, factor));
  const x = view.x0 + fx * spanX;
  const y = view.y0 + fy * spanY;
  const width = spanX / by;
  const height = spanY / by;
  return clampView({
    x0: x - fx * width,
    x1: x + (1 - fx) * width,
    y0: y - fy * height,
    y1: y + (1 - fy) * height,
  });
}

/** The view moved by fractions of its width and height: a drag to the right is a positive dx. */
export function panBy(view: View, dx: number, dy: number): View {
  const x = dx * (view.x1 - view.x0);
  const y = dy * (view.y1 - view.y0);
  return clampView({ x0: view.x0 - x, x1: view.x1 - x, y0: view.y0 - y, y1: view.y1 - y });
}

/** How far the view has closed in from the opening one: 1 at home, 2 at half its width. */
export function zoomOf(view: View) {
  return (HOME.x1 - HOME.x0) / (view.x1 - view.x0);
}

/** Whether a place on the diagram is in view. */
export function inView(view: View, x: number, y: number) {
  return x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1;
}

/** Where the diagram is drawn, in the pixels of whatever draws it. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A place on the diagram, in a rect's pixels. */
export function toScreen(view: View, rect: Rect, x: number, y: number): [number, number] {
  return [
    rect.left + ((x - view.x0) / (view.x1 - view.x0)) * rect.width,
    rect.top + ((y - view.y0) / (view.y1 - view.y0)) * rect.height,
  ];
}

/** The place on the diagram under a point of a rect. */
export function toData(view: View, rect: Rect, sx: number, sy: number): [number, number] {
  return [
    view.x0 + ((sx - rect.left) / rect.width) * (view.x1 - view.x0),
    view.y0 + ((sy - rect.top) / rect.height) * (view.y1 - view.y0),
  ];
}

/**
 * The shown star nearest a point of the rect, within `reach` pixels of it, or -1. Every star
 * is tried: a few hundred thousand subtractions, well under a frame.
 */
export function nearestStar(
  p: Plotted,
  mask: Uint8Array,
  view: View,
  rect: Rect,
  sx: number,
  sy: number,
  reach: number,
) {
  const kx = rect.width / (view.x1 - view.x0);
  const ky = rect.height / (view.y1 - view.y0);
  const [x, y] = toData(view, rect, sx, sy);
  let best = -1;
  let bestSquared = reach * reach;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const dx = (p.bpRp[i] - x) * kx;
    const dy = (p.absoluteG[i] - y) * ky;
    const squared = dx * dx + dy * dy;
    if (squared <= bestSquared) {
      bestSquared = squared;
      best = i;
    }
  }
  return best;
}

/** Round values to mark along an axis from `from` to `to`: about `wanted` of them. */
export function ticks(from: number, to: number, wanted: number) {
  const span = to - from;
  if (!(span > 0) || wanted < 1) return [];
  const rough = span / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const values: number[] = [];
  for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i++) {
    // Rounded to the step's own digits, so 0.30000000000000004 prints as 0.3.
    values.push(Number((i * step).toFixed(Math.max(0, -Math.floor(Math.log10(step))))));
  }
  return values;
}
