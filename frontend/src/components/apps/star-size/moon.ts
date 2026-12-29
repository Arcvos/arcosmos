// The Moon's edge as a ruler: as the Moon moves across the sky, its edge passes over a star, and
// the star's light takes a moment to fade. That moment, times how fast the Moon moves, is how
// wide the star looks. OpenStax Astronomy 2e, section 18.3, "Stars blocked by the Moon".
//
// Here too are a star's widths as measured, sorted by method, and how far a star is from the
// ecliptic, the Sun's path across the sky, which the Moon keeps near.
import { q, skyCoord } from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import { oneSigma } from "#/components/apps/format";
import { SIDEREAL_MONTH_DAYS } from "./rows";

/**
 * When the Moon's edge first touches the star, in milliseconds from the light curve's start:
 * a round number, so the fade's start and end read off the curve's marks.
 */
export const FADE_STARTS_MS = 20;

/** How fast the Moon moves against the stars, on average, in milliarcseconds a second. */
export function moonRate() {
  return q(360, "deg").to("mas").value / q(SIDEREAL_MONTH_DAYS, "d").to("s").value;
}

/** How long a star `mas` wide takes to vanish behind the Moon's edge, in milliseconds. */
export function fadeMs(mas: number, rate = moonRate()) {
  return q(mas / rate, "s").to("ms").value;
}

/**
 * How much of a star's light still reaches us as the Moon's straight edge crosses it, from 1
 * before the edge touches it to 0 once it's covered: `t` is how far through the fade, 0 to 1.
 * The star is taken as evenly bright to its edge, which changes the curve's shape a little but
 * not how long it takes. A real light curve also ripples, from diffraction at the Moon's edge,
 * and observers fit the star's width to those ripples.
 */
export function lightAt(t: number) {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  // The edge's place across the disk, from -1 to 1 in its radii, and the share it covers.
  const p = 2 * t - 1;
  const covered = (Math.PI - Math.acos(p) + p * Math.sqrt(1 - p * p)) / Math.PI;
  return 1 - covered;
}

/** How far north (positive) or south of the ecliptic of J2000 a place on the sky is, in degrees. */
export function eclipticLatitude(ra: number, dec: number) {
  return skyCoord({ ra: q(ra, "deg"), dec: q(dec, "deg") }).barycentricmeanecliptic.lat.value;
}

/** One measurement of a star's width, as published, with its year and how it was made. */
export interface Measured {
  /** Limb-darkened, in milliarcseconds, and its one-sigma error. */
  mas: number;
  error: number;
  /** The year of its paper, from its bibcode. */
  year: number;
  /** As its catalog gives it: "lunar occultation, 550nm". */
  basis: string;
  bibcode: string;
}

/** How a width was measured: by the Moon's edge, or by combining telescopes. */
export type Method = "moon" | "telescopes";

const METHOD: Record<Method, RegExp> = {
  moon: /^lunar occultation/i,
  telescopes: /interferometry|VLTI/i,
};

/**
 * The API's rules for a measured diameter (derived.ts): a limb-darkened width between 1 and 1.2
 * times its own row's uniform disk, since some catalog rows hold the ratio of the two instead,
 * and none its catalog notes as revised later.
 */
const MAX_LIMB_DARKENING_RATIO = 1.2;
const SUPERSEDED_NOTE = /updated in|different values/i;

/**
 * A star's limb-darkened widths as measured, by method, oldest first: those published, with an
 * error, that the API's rules keep. A row's uniform disk is the one with its paper and method.
 * A width that combines both methods counts for neither: Richichi & Roccatagliata 2005's for
 * Aldebaran, from occultations and interferometry together.
 */
export function widthsByMethod(measurements: Measurement[]): Record<Method, Measured[]> {
  const sameRow = (a: Measurement, b: Measurement) =>
    a.reference?.bibcode === b.reference?.bibcode && a.basis === b.basis;
  const kept: Record<Method, Measured[]> = { moon: [], telescopes: [] };
  for (const m of measurements) {
    if (m.quantity !== "angular_diameter_limb_darkened" || typeof m.value !== "number") continue;
    const bibcode = m.reference?.bibcode;
    const error = oneSigma(m);
    const year = bibcode ? Number(bibcode.slice(0, 4)) : NaN;
    if (!bibcode || error === null || !Number.isInteger(year) || !m.basis) continue;
    if (m.note && SUPERSEDED_NOTE.test(m.note)) continue;
    const disk = measurements.find(
      (u) => u.quantity === "angular_diameter_uniform_disk" && sameRow(u, m),
    );
    if (disk && typeof disk.value === "number" && disk.value > 0 && disk.unit === m.unit) {
      const ratio = m.value / disk.value;
      if (ratio < 1 || ratio > MAX_LIMB_DARKENING_RATIO) continue;
    }
    const methods = (Object.keys(METHOD) as Method[]).filter((k) => METHOD[k].test(m.basis ?? ""));
    if (methods.length !== 1) continue;
    const [method] = methods;
    const mas = (value: number) => q(value, m.unit ?? "mas").to("mas").value;
    kept[method].push({ mas: mas(m.value), error: mas(error), year, basis: m.basis, bibcode });
  }
  for (const list of Object.values(kept)) list.sort((a, b) => a.year - b.year || a.mas - b.mas);
  return kept;
}

/** The most precise of some measurements, the newest where two are as precise. */
export function mostPrecise(list: Measured[]): Measured | null {
  return list.reduce<Measured | null>(
    (best, m) =>
      !best || m.error < best.error || (m.error === best.error && m.year > best.year) ? m : best,
    null,
  );
}
