// The habitable zone chart's state in the URL, so a link opens it exactly as it was left:
// a worksheet can say "open this link" and every student sees the same chart.
import { boxOf, SIZE_CLASSES, type Box, type Filters, type SizeClass } from "./chart";

export interface HzSearch {
  /** A planet to pick, or a star whose planets to ring. */
  q?: string;
  /** The sizes shown, comma-separated (`rocky,between`); all when left out. */
  sizes?: string;
  /** Radii the archive calculated count by their value. */
  calcr?: boolean;
  /** `hide` leaves out planets whose starlight the archive calculated. */
  calc?: "hide";
  /** Only planets found by this method, in GET /exoplanets's words. */
  method?: string;
  /** Only planets within this many light-years of the Sun. */
  ly?: number;
  /** The selected box: `s0,s1,t0,t1`, starlight (S⊕) and temperature (K), in either order. */
  sel?: string;
  /** Draws the inner edge for a 0.1 and a 5 Earth-mass planet too. */
  masses?: boolean;
}

/** The discovery methods offered, in GET /exoplanets's words, most planets first. */
export const METHODS: readonly [string, string][] = [
  ["transit", "Transit"],
  ["radial_velocity", "Radial velocity"],
  ["microlensing", "Microlensing"],
  ["imaging", "Imaging"],
  ["transit_timing_variations", "Transit timing variations"],
  ["eclipse_timing_variations", "Eclipse timing variations"],
  ["orbital_brightness_modulation", "Orbital brightness modulation"],
  ["astrometry", "Astrometry"],
  ["pulsar_timing", "Pulsar timing"],
  ["pulsation_timing_variations", "Pulsation timing variations"],
  ["disk_kinematics", "Disk kinematics"],
];

/** The distances the control offers, light-years, and null for every planet. */
export const DISTANCES: readonly (number | null)[] = [20, 50, 100, 500, 1000, null];

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function text(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

function positive(raw: unknown) {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

const truthy = (raw: unknown) => raw === true || raw === "true";

/** The sizes a `sizes` value names, known ones only, in the chart's order; null for all. */
export function sizesOf(raw: string | undefined): SizeClass[] | null {
  if (!raw) return null;
  const named = new Set(raw.split(","));
  const sizes = SIZE_CLASSES.filter((s) => named.has(s));
  return sizes.length === 0 || sizes.length === SIZE_CLASSES.length ? null : sizes;
}

/** The search as the route keeps it: only what differs from the chart's opening state. */
export function parseSearch(search: Record<string, unknown>): HzSearch {
  const q = text(search.q);
  const sizes = sizesOf(text(search.sizes));
  const method = text(search.method);
  const ly = positive(search.ly);
  const sel = selectionOf(text(search.sel));
  return {
    ...(q && { q }),
    ...(sizes && { sizes: sizes.join(",") }),
    ...(truthy(search.calcr) && { calcr: true }),
    ...(search.calc === "hide" && { calc: "hide" as const }),
    ...(METHODS.some(([m]) => m === method) && { method }),
    ...(ly !== undefined && { ly }),
    ...(sel && { sel: selectionParam(sel) }),
    ...(truthy(search.masses) && { masses: true }),
  };
}

export function filtersOf(search: HzSearch): Filters {
  return {
    sizes: sizesOf(search.sizes),
    calculatedRadii: Boolean(search.calcr),
    hideCalculatedStarlight: search.calc === "hide",
    method: search.method ?? null,
    maxDistanceLy: search.ly ?? null,
  };
}

/** The box a `sel` value names, or null unless it's four positive numbers making a box. */
export function selectionOf(sel: string | undefined): Box | null {
  if (!sel) return null;
  const parts = sel.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !(Number.isFinite(n) && n > 0))) return null;
  const box = boxOf(Math.log10(parts[0]), parts[2], Math.log10(parts[1]), parts[3]);
  return box.xHi > box.xLo && box.yHi > box.yLo ? box : null;
}

/** A box as a `sel` value: starlight to three significant digits, temperature to the kelvin. */
export function selectionParam(box: Box) {
  const s = (x: number) => Number((10 ** x).toPrecision(3));
  return [s(box.xHi), s(box.xLo), Math.round(box.yLo), Math.round(box.yHi)].join(",");
}
