// The H-R diagram's state in the URL, so a link opens it exactly as it was left: a worksheet
// can say "open this link" and every student sees the same diagram.
import { orderedBox, type Box, type Filters } from "./plot";

export interface HrSearch {
  /** A star to find and pick. */
  q?: string;
  /** Only stars within this many parsecs of the Sun. Left out for every star. */
  d?: number;
  /** Only stars whose parallax is at least this many times its error. */
  poe?: number;
  /** Only stars visible to the naked eye. */
  eye?: boolean;
  /** `false` hides the regions' names, which show otherwise. */
  regions?: boolean;
  /** Draws the lines of constant radius. */
  radii?: boolean;
  /** `false` hides the brightest stars' marks and names, which show otherwise. */
  bright?: boolean;
  /** The selected box: `x0,x1,y0,y1` in BP - RP and absolute G. */
  sel?: string;
}

/** The Gaia source id an identifier names ("Gaia DR3 5853…", "Gaia EDR3 5853…"), or null. */
export function gaiaIdOf(identifier: string) {
  return /^gaia\s+e?dr3\s+(\d{10,19})$/i.exec(identifier.trim())?.[1] ?? null;
}

/** The distances the slider offers, parsecs, and null for every star. */
export const DISTANCES: (number | null)[] = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, null];

/** The least parallax over error the slider offers; 0 for any. */
export const QUALITIES = [0, 5, 10, 20, 50, 100, 200];

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function text(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

function positive(raw: unknown) {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** The search as the route keeps it: only what differs from the diagram's opening state. */
export function parseSearch(search: Record<string, unknown>): HrSearch {
  const q = text(search.q);
  const d = positive(search.d);
  const poe = positive(search.poe);
  const sel = selectionOf(text(search.sel));
  return {
    ...(q && { q }),
    ...(d !== undefined && { d }),
    ...(poe !== undefined && { poe }),
    ...((search.eye === true || search.eye === "true") && { eye: true }),
    ...((search.regions === false || search.regions === "false") && { regions: false }),
    ...((search.radii === true || search.radii === "true") && { radii: true }),
    ...((search.bright === false || search.bright === "false") && { bright: false }),
    ...(sel && { sel: selectionParam(sel) }),
  };
}

export function filtersOf(search: HrSearch): Filters {
  return {
    maxDistancePc: search.d ?? null,
    minParallaxOverError: search.poe ?? 0,
    nakedEye: Boolean(search.eye),
  };
}

/** The box a `sel` value names, or null if it isn't four numbers. */
export function selectionOf(sel: string | undefined): Box | null {
  if (!sel) return null;
  const parts = sel.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const box = orderedBox({ x0: parts[0], x1: parts[1], y0: parts[2], y1: parts[3] });
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : null;
}

/** A box as a `sel` value, to a thousandth of a magnitude. */
export function selectionParam(box: Box) {
  return [box.x0, box.x1, box.y0, box.y1].map((n) => Number(n.toFixed(3))).join(",");
}
