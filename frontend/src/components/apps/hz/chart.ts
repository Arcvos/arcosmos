// The habitable zone chart: where each planet goes (the starlight it receives across, its
// star's temperature up), which zone that puts it in, what the filters show, what a box
// holds, and how the view pans and zooms. Kept as typed arrays, one value per plotted
// planet. The zone is @arcosmos/astronomy's (Kopparapu et al. 2014), so a planet counted
// here and one the system viewer rings agree.
import {
  KOPPARAPU_2014,
  habitableZoneFlux,
  habitableZonePlace,
  type HabitableZonePlace,
  type RunawayGreenhouseMass,
  unit,
} from "@arcosmos/astronomy";
import { NO_LIMIT, type Planets } from "./planets";

// --- Sizes ----------------------------------------------------------------------------

/**
 * A planet's size, by its radius: rocky to 1.6 R⊕, where most planets measured so far are
 * dense enough to be rock; a giant above 6 R⊕; between them the sub-Neptunes and Neptunes.
 * `unmeasured` has no radius a paper measured.
 */
export type SizeClass = "rocky" | "between" | "giant" | "unmeasured";
export const SIZE_CLASSES: readonly SizeClass[] = ["rocky", "between", "giant", "unmeasured"];
export const ROCKY_MAX = 1.6;
export const GIANT_MIN = 6;

export const SIZE_LABELS: Record<SizeClass, string> = {
  rocky: `Rocky (≤ ${ROCKY_MAX} R⊕)`,
  between: `Between (${ROCKY_MAX} to ${GIANT_MIN} R⊕)`,
  giant: `Giant (> ${GIANT_MIN} R⊕)`,
  unmeasured: "No measured radius",
};

/** The class a radius (R⊕) falls in by its value alone; NaN is `unmeasured`. */
export function sizeOfRadius(radius: number): SizeClass {
  if (!(radius > 0)) return "unmeasured";
  return radius <= ROCKY_MAX ? "rocky" : radius <= GIANT_MIN ? "between" : "giant";
}

// --- Places ---------------------------------------------------------------------------

/** The zone places, inner to outer, as stored per planet. */
export const PLACES: readonly HabitableZonePlace[] = [
  "interior",
  "optimisticInner",
  "conservative",
  "optimisticOuter",
  "exterior",
];

/** In the conservative zone. */
export function isConservative(place: HabitableZonePlace) {
  return place === "conservative";
}

/** In the optimistic zone, which holds the conservative one. */
export function isOptimistic(place: HabitableZonePlace) {
  return place !== "interior" && place !== "exterior";
}

/** The temperatures the model covers, K. */
export const [MODEL_COOLEST, MODEL_HOTTEST] = KOPPARAPU_2014.temperatureRange;

/** The planets the chart places: those with a starlight and a host temperature. */
export interface Plotted {
  planets: Planets;
  count: number;
  /** Each plotted planet's row in `planets`. */
  rows: Uint32Array;
  /** log10 of its starlight, S⊕. */
  x: Float64Array;
  /** Its star's temperature, K. */
  y: Float64Array;
  /** Its size by its radius's value, an index into SIZE_CLASSES. */
  size: Uint8Array;
  /** 1 where its radius is the archive's calculation from its mass, not a measurement. */
  radiusCalculated: Uint8Array;
  /** 1 where the archive calculated its starlight. */
  starlightCalculated: Uint8Array;
  /** Its place against its star's zone, an index into PLACES. */
  place: Uint8Array;
  /** 1 where its star lies outside the model's range, and is placed at the nearest end. */
  clamped: Uint8Array;
  /** Its star's distance from the Sun as the API derives it, light-years; NaN where none is known. */
  distanceLy: Float64Array;
  /** Rows with no starlight, or no host temperature, or only a limit: not plotted. */
  unplotted: number;
}

/** Light-years in a parsec, from the package, as every app takes it. */
const LY_PER_PC = unit("pc").to(unit("ly"));

/** Places every planet with a starlight and a host temperature, each a measurement. */
export function placePlanets(planets: Planets): Plotted {
  const n = planets.count;
  const { insolation_flux: s, host_effective_temperature: t, radius } = planets.values;
  const rows = new Uint32Array(n);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const size = new Uint8Array(n);
  const radiusCalculated = new Uint8Array(n);
  const starlightCalculated = new Uint8Array(n);
  const place = new Uint8Array(n);
  const clamped = new Uint8Array(n);
  const distanceLy = new Float64Array(n);
  let count = 0;
  for (let row = 0; row < n; row++) {
    const flux = s.value[row];
    const temperature = t.value[row];
    if (!(flux > 0) || !(temperature > 0)) continue;
    if (s.limit[row] !== NO_LIMIT || t.limit[row] !== NO_LIMIT) continue;
    rows[count] = row;
    x[count] = Math.log10(flux);
    y[count] = temperature;
    const r = radius.limit[row] === NO_LIMIT ? radius.value[row] : NaN;
    size[count] = SIZE_CLASSES.indexOf(sizeOfRadius(r));
    radiusCalculated[count] = r > 0 && radius.calculated[row] ? 1 : 0;
    starlightCalculated[count] = s.calculated[row];
    place[count] = PLACES.indexOf(habitableZonePlace(flux, temperature));
    clamped[count] = temperature < MODEL_COOLEST || temperature > MODEL_HOTTEST ? 1 : 0;
    distanceLy[count] = planets.hostDistance.value[row] * LY_PER_PC;
    count++;
  }
  return {
    planets,
    count,
    rows: rows.subarray(0, count),
    x: x.subarray(0, count),
    y: y.subarray(0, count),
    size: size.subarray(0, count),
    radiusCalculated: radiusCalculated.subarray(0, count),
    starlightCalculated: starlightCalculated.subarray(0, count),
    place: place.subarray(0, count),
    clamped: clamped.subarray(0, count),
    distanceLy: distanceLy.subarray(0, count),
    unplotted: n - count,
  };
}

/** How far the archive's distance may be from the derived one before both are shown. */
export const DISTANCE_TOLERANCE = 0.05;

/** Whether two distances differ enough to show both; false where either is missing. */
export function distancesDiffer(archive: number, derived: number) {
  return Math.abs(archive - derived) > DISTANCE_TOLERANCE * derived;
}

/** The plotted planet for a row of the stream, or -1. */
export function indexOfRow(p: Plotted, row: number) {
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

/** The plotted planet whose object id is `id`, or -1. */
export function indexOfId(p: Plotted, id: string) {
  const row = p.planets.id.indexOf(id);
  return row < 0 ? -1 : indexOfRow(p, row);
}

// --- Filters --------------------------------------------------------------------------

export interface Filters {
  /** The sizes shown; all when null. */
  sizes: readonly SizeClass[] | null;
  /** A radius the archive calculated counts by its value; otherwise it's `unmeasured`. */
  calculatedRadii: boolean;
  /** Leave out planets whose starlight the archive calculated rather than took from a paper. */
  hideCalculatedStarlight: boolean;
  /** Only planets found by this method (GET /exoplanets's words), or all when null. */
  method: string | null;
  /** Only planets this near the Sun, light-years, or all when null. */
  maxDistanceLy: number | null;
}

export const NO_FILTERS: Filters = {
  sizes: null,
  calculatedRadii: false,
  hideCalculatedStarlight: false,
  method: null,
  maxDistanceLy: null,
};

/** A plotted planet's size as the filters count it. */
export function sizeOf(p: Plotted, i: number, filters: Filters): SizeClass {
  const size = SIZE_CLASSES[p.size[i]];
  return p.radiusCalculated[i] && !filters.calculatedRadii ? "unmeasured" : size;
}

/** 1 for each plotted planet the filters show. */
export function visibility(p: Plotted, filters: Filters): Uint8Array {
  const mask = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    if (filters.sizes && !filters.sizes.includes(sizeOf(p, i, filters))) continue;
    if (filters.hideCalculatedStarlight && p.starlightCalculated[i]) continue;
    if (filters.method && p.planets.method[p.rows[i]] !== filters.method) continue;
    if (filters.maxDistanceLy !== null && !(p.distanceLy[i] <= filters.maxDistanceLy)) continue;
    mask[i] = 1;
  }
  return mask;
}

// --- Counts ---------------------------------------------------------------------------

/** How many planets lie in each zone, of each size. */
export interface Counts {
  total: number;
  conservative: number;
  /** In the optimistic zone, the conservative one included. */
  optimistic: number;
  bySize: Record<SizeClass, { total: number; conservative: number; optimistic: number }>;
}

function emptyCounts(): Counts {
  const bySize = Object.fromEntries(
    SIZE_CLASSES.map((s) => [s, { total: 0, conservative: 0, optimistic: 0 }]),
  ) as Counts["bySize"];
  return { total: 0, conservative: 0, optimistic: 0, bySize };
}

function add(counts: Counts, place: HabitableZonePlace, size: SizeClass) {
  counts.total++;
  counts.bySize[size].total++;
  if (isConservative(place)) {
    counts.conservative++;
    counts.bySize[size].conservative++;
  }
  if (isOptimistic(place)) {
    counts.optimistic++;
    counts.bySize[size].optimistic++;
  }
}

/** A box on the chart: starlight as log10 S⊕ (`xLo` to `xHi`) and temperature (K). */
export interface Box {
  xLo: number;
  xHi: number;
  yLo: number;
  yHi: number;
}

export function inBox(box: Box, x: number, y: number) {
  return x >= box.xLo && x <= box.xHi && y >= box.yLo && y <= box.yHi;
}

export interface Census extends Counts {
  /** Shown planets whose star lies outside the model's range. */
  clamped: number;
  /** The same counts for the shown planets inside the selection, or null for none. */
  selected: Counts | null;
}

/** The shown planets, counted by zone and size, and the selection's. */
export function census(p: Plotted, mask: Uint8Array, filters: Filters, box: Box | null): Census {
  const all = emptyCounts();
  const selected = box ? emptyCounts() : null;
  let clamped = 0;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const place = PLACES[p.place[i]];
    const size = sizeOf(p, i, filters);
    add(all, place, size);
    if (p.clamped[i]) clamped++;
    if (selected && box && inBox(box, p.x[i], p.y[i])) add(selected, place, size);
  }
  return { ...all, clamped, selected };
}

// --- The band -------------------------------------------------------------------------

/** One edge's starlight (S⊕) at each of BAND_TEMPERATURES. */
export interface BandEdges {
  recentVenus: number[];
  runawayGreenhouse: number[];
  maximumGreenhouse: number[];
  earlyMars: number[];
}

/** The temperatures the band is drawn at, every 50 K across the model's range. */
export const BAND_TEMPERATURES: readonly number[] = Array.from(
  { length: Math.round((MODEL_HOTTEST - MODEL_COOLEST) / 50) + 1 },
  (_, i) => MODEL_COOLEST + i * 50,
);

/** The zone's four edges across the model's range, for a planet of this mass (M⊕). */
export function bandEdges(planetMass: RunawayGreenhouseMass = 1): BandEdges {
  const edges: BandEdges = {
    recentVenus: [],
    runawayGreenhouse: [],
    maximumGreenhouse: [],
    earlyMars: [],
  };
  for (const t of BAND_TEMPERATURES) {
    const { flux } = habitableZoneFlux(t, { planetMass });
    edges.recentVenus.push(flux.recentVenus);
    edges.runawayGreenhouse.push(flux.runawayGreenhouse);
    edges.maximumGreenhouse.push(flux.maximumGreenhouse);
    edges.earlyMars.push(flux.earlyMars);
  }
  return edges;
}

// --- The view -------------------------------------------------------------------------

/**
 * What the chart shows: starlight from `x0` at the left edge to `x1` at the right (log10
 * S⊕, more at the left, as a star's planets lie left of its outer ones), and temperature
 * from `y0` at the bottom to `y1` at the top (K).
 */
export interface View {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The view the chart opens on: the zone's window, about 5 to 0.07 S⊕, M dwarfs to F stars. */
export const HOME: View = { x0: Math.log10(5), x1: Math.log10(0.07), y0: 2300, y1: 7500 };

/** Every planet but the far outliers: 30,000 to 0.0003 S⊕, 2,000 to 10,500 K. */
export const WHOLE: View = { x0: Math.log10(3e4), x1: Math.log10(3e-4), y0: 2000, y1: 10500 };

/** How far the view may zoom: decades of starlight, and kelvin. */
const SPAN_X = [0.15, 14] as const;
const SPAN_Y = [150, 60000] as const;

/** The part of the canvas the chart fills, CSS pixels. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function toScreen(view: View, r: Rect, x: number, y: number): [number, number] {
  return [
    r.left + ((view.x0 - x) / (view.x0 - view.x1)) * r.width,
    r.top + ((view.y1 - y) / (view.y1 - view.y0)) * r.height,
  ];
}

export function toData(view: View, r: Rect, sx: number, sy: number): [number, number] {
  return [
    view.x0 - ((sx - r.left) / r.width) * (view.x0 - view.x1),
    view.y1 - ((sy - r.top) / r.height) * (view.y1 - view.y0),
  ];
}

export function inView(view: View, x: number, y: number) {
  return x <= view.x0 && x >= view.x1 && y >= view.y0 && y <= view.y1;
}

/** The view moved by a share of its width and height: positive moves the chart right and down. */
export function panBy(view: View, fx: number, fy: number): View {
  const dx = fx * (view.x0 - view.x1);
  const dy = fy * (view.y1 - view.y0);
  return { x0: view.x0 + dx, x1: view.x1 + dx, y0: view.y0 + dy, y1: view.y1 + dy };
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/**
 * The view zoomed by `factor` (above 1 closer) about the point at a share `fx` across and
 * `fy` down, which stays where it is. Each axis keeps within its limits.
 */
export function zoomAbout(view: View, fx: number, fy: number, factor: number): View {
  const spanX = view.x0 - view.x1;
  const spanY = view.y1 - view.y0;
  const nextX = clamp(spanX / factor, SPAN_X);
  const nextY = clamp(spanY / factor, SPAN_Y);
  const px = view.x0 - fx * spanX;
  const py = view.y1 - fy * spanY;
  const x0 = px + fx * nextX;
  const y1 = py + fy * nextY;
  return { x0, x1: x0 - nextX, y0: y1 - nextY, y1 };
}

/** A box from two corners, in either order. */
export function boxOf(ax: number, ay: number, bx: number, by: number): Box {
  return {
    xLo: Math.min(ax, bx),
    xHi: Math.max(ax, bx),
    yLo: Math.min(ay, by),
    yHi: Math.max(ay, by),
  };
}

/** The shown planet nearest a point on screen within `reach` pixels, or -1. */
export function nearestPlanet(
  p: Plotted,
  mask: Uint8Array,
  view: View,
  r: Rect,
  sx: number,
  sy: number,
  reach: number,
) {
  let best = -1;
  let bestAway = reach;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const [px, py] = toScreen(view, r, p.x[i], p.y[i]);
    const away = Math.hypot(px - sx, py - sy);
    if (away <= bestAway) {
      best = i;
      bestAway = away;
    }
  }
  return best;
}

/** The starlight L / a² gives, S⊕, from a log luminosity (log10 L☉) and an orbit (AU); NaN without both. */
export function starlightFromOrbit(logLuminosity: number, semiMajorAxis: number) {
  return semiMajorAxis > 0 && Number.isFinite(logLuminosity)
    ? 10 ** logLuminosity / semiMajorAxis ** 2
    : NaN;
}

/** Published and worked-out starlight that differ by more than this share are both shown. */
export const STARLIGHT_TOLERANCE = 0.2;

export function starlightDiffers(published: number, fromOrbit: number) {
  return (
    published > 0 &&
    fromOrbit > 0 &&
    Math.abs(fromOrbit - published) / published > STARLIGHT_TOLERANCE
  );
}
