// The radius the size comparison draws a star or a planet at, and how it prints. A star's
// order is the object lookup's, best evidence first: a radius the API derives from a
// measured angular diameter, then one a catalog publishes, then one the API derives from an
// estimated diameter (JSDC's, from photometry) or infers from a luminosity and a
// temperature, and last Gaia DR4's model radius (FLAME's, else GSP-Phot's), but never for a
// white dwarf. The Sun is the unit itself. A planet's is the one a paper published, as the
// NASA Exoplanet Archive lists it.
import {
  NOMINAL_EARTH_RADIUS,
  NOMINAL_SOLAR_RADIUS,
  parallaxDistancePc,
} from "@arcosmos/astronomy";
import type { DerivedValue, Measurement } from "api/rpc";
import {
  formatMeasurement,
  formatUncertainty,
  isCalculated,
  oneSigma,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import type { ObjectData } from "#/components/apps/lookup/types";

/** The IAU's nominal solar radius (2015 Resolution B3), in km: the unit radii are given in. */
export const SOLAR_RADIUS_KM = NOMINAL_SOLAR_RADIUS / 1000;

/**
 * The IAU's nominal equatorial Earth radius (2015 Resolution B3), in km: the R⊕ the NASA
 * Exoplanet Archive gives radii in. Its Jupiter radius is 11.209 of them, 71,492 km over
 * 6,378.1, the IAU's equatorial values.
 */
export const EARTH_RADIUS_KM = NOMINAL_EARTH_RADIUS / 1000;

/** Earth's radius in solar radii, by the IAU's nominal values: as the comparison draws it. */
export const EARTH_IN_SOLAR_RADII = EARTH_RADIUS_KM / SOLAR_RADIUS_KM;

/**
 * A radius to draw. `value` is in solar radii, the one scale both sides share, whatever the
 * radius is published in: a planet's published R⊕ is converted for the drawing and the ratio,
 * and printed as published.
 */
export type Radius =
  | { kind: "sun"; value: 1; relativeError: 0 }
  | { kind: "derived"; value: number; relativeError: number | null; derived: DerivedValue }
  | { kind: "published"; value: number; relativeError: number | null; measurement: Measurement }
  | { kind: "model"; value: number; relativeError: number | null; measurement: Measurement };

/**
 * A published value's one-sigma error over the value, `value` in its own unit: oneSigma, the
 * larger side of an asymmetric error, or for percentiles the larger distance from the median
 * to its 16th or 84th, which is one sigma for a normal distribution. Null when it has none.
 */
function relativeError(m: Measurement, value: number): number | null {
  const sigma = oneSigma(m);
  return sigma === null ? null : sigma / value;
}

/**
 * How directly a radius was obtained: derived from a measured angular diameter, from an
 * estimated one (JSDC's, from photometry), or inferred from a luminosity and a temperature;
 * or a model's, Gaia DR4's estimate from fitting stellar models (never derived, so
 * radiusEvidence never returns it).
 */
export type RadiusEvidence = "measured" | "estimated" | "inferred" | "model";

/** Gaia DR4's model radii, from its pipelines in the order trusted: FLAME, then GSP-Phot. */
const MODEL_PIPELINES = ["FLAME", "GSP-Phot"];

/**
 * Why a white dwarf's model radii aren't used. Of 332 with a published type, sampled out to
 * 91 pc on 2026-12-18, 261 have one, each fitted with the spectra of ordinary cool stars
 * (MARCS): 242 are over 0.05 solar radii, where a white dwarf is about 0.01. The other 19 are
 * near it by accident, with every star's temperature put at about 6,600 K whatever its color.
 */
export const WHITE_DWARF_MODELS =
  "its models have no white dwarfs among them, and make most of them about ten times too large";

/**
 * What a star is, as far as finding its radius goes. Required wherever a model radius could be
 * taken, so that none is for a white dwarf (isWhiteDwarf in portrait/portrait.ts).
 */
export interface StarKind {
  sun: boolean;
  whiteDwarf: boolean;
}

/**
 * Every model radius Gaia DR4 publishes, in solar radii, FLAME's first, then GSP-Phot's. Not
 * all can be used: see usableModelRadii.
 */
export function modelRadii(measurements: Measurement[]): Measurement[] {
  const rank = (m: Measurement) => {
    const i = MODEL_PIPELINES.findIndex((p) => m.basis?.startsWith(p));
    return i === -1 ? MODEL_PIPELINES.length : i;
  };
  return measurements
    .filter(
      (m) =>
        m.quantity === "radius_estimated" &&
        m.unit === "R_sun" &&
        typeof m.value === "number" &&
        m.value > 0,
    )
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * The model radii that say something of the star: none for a white dwarf (WHITE_DWARF_MODELS).
 * FLAME's comes first, which fits stellar evolution models to GSP-Phot's parameters and the
 * star's luminosity.
 */
export function usableModelRadii(
  measurements: Measurement[],
  { whiteDwarf }: Pick<StarKind, "whiteDwarf">,
): Measurement[] {
  return whiteDwarf ? [] : modelRadii(measurements);
}

/** The pipeline a model radius came from, as its `basis` names it: "FLAME", "GSP-Phot". */
export function modelPipeline(m: Measurement) {
  return MODEL_PIPELINES.find((p) => m.basis?.startsWith(p)) ?? m.basis ?? "a model";
}

export function radiusEvidence(d: Pick<DerivedValue, "method">): Exclude<RadiusEvidence, "model"> {
  if (d.method === "luminosity_and_temperature") return "inferred";
  return d.method.startsWith("estimated_") ? "estimated" : "measured";
}

/** How a derived radius was computed, for a label: "from angular diameter and parallax". */
export function radiusMethodLabel(d: Pick<DerivedValue, "method">): string {
  switch (d.method) {
    case "angular_diameter_and_parallax":
      return "from angular diameter and parallax";
    case "angular_diameter_and_distance":
      return "from angular diameter and distance";
    case "estimated_angular_diameter_and_parallax":
      return "estimated, from photometry and parallax";
    case "estimated_angular_diameter_and_distance":
      return "estimated, from photometry and distance";
    case "luminosity_and_temperature":
      return "inferred, from luminosity and temperature";
    default:
      return d.method.replaceAll("_", " ");
  }
}

/** The radius to draw `object` at, in solar radii, or null when none is known. */
export function starRadius(
  object: Pick<ObjectData, "derived" | "measurements">,
  kind: StarKind,
): Radius | null {
  if (kind.sun) return { kind: "sun", value: 1, relativeError: 0 };
  const derived = object.derived.find(
    (d) => d.quantity === "radius" && d.unit === "R_sun" && d.value > 0,
  );
  const fromDerived = (d: DerivedValue): Radius => {
    const error = d.uncertainty ? d.uncertainty.value / d.value : null;
    return { kind: "derived", value: d.value, relativeError: error, derived: d };
  };
  if (derived && radiusEvidence(derived) === "measured") return fromDerived(derived);
  const published = object.measurements.find(
    (m) =>
      m.quantity === "radius" &&
      m.unit === "R_sun" &&
      !m.limit &&
      typeof m.value === "number" &&
      m.value > 0,
  );
  if (published) {
    const value = Number(published.value);
    return {
      kind: "published",
      value,
      relativeError: relativeError(published, value),
      measurement: published,
    };
  }
  if (derived) return fromDerived(derived);
  const model = usableModelRadii(object.measurements, kind)[0];
  if (!model) return null;
  const value = Number(model.value);
  return { kind: "model", value, relativeError: relativeError(model, value), measurement: model };
}

/**
 * The distance in parsecs a value's note says it was worked out at, or null: the literature
 * compilation's notes say "Assumes d = 641 +148/-144 pc" or "Assumes a parallax of 34.7 ± 0.6
 * mas" (literature.toml's rules ask for it). The first length or parallax of that sentence.
 */
export function assumedDistancePc(m: Pick<Measurement, "note">): number | null {
  const found = m.note?.match(
    /\bAssumes (?:[^.;]|\.\d|al\.)*?(\d[\d,]*(?:\.\d+)?)(?:\s*±\s*[\d.,]+|\s*\+[\d.]+\/[-−][\d.]+)?\s*(kpc|pc|mas)\b/,
  );
  if (!found) return null;
  const value = Number(found[1].replaceAll(",", ""));
  if (!(value > 0)) return null;
  return found[2] === "mas" ? parallaxDistancePc(value) : found[2] === "kpc" ? value * 1000 : value;
}

/** How far a published radius's assumed distance may be from the star's before it's said. */
const SAME_DISTANCE = 0.1;

/**
 * The distance in parsecs a published radius assumes, where that isn't the distance the star is
 * shown at: the API's derived one, over 10% away. A radius from an angle or a brightness grows
 * with the distance it's worked out at, so the two don't belong together. Null where they agree,
 * or the note names no distance.
 */
export function otherDistancePc(
  object: Pick<ObjectData, "derived">,
  radius: Measurement,
): number | null {
  const assumed = assumedDistancePc(radius);
  const shown = object.derived.find((d) => d.quantity === "distance" && d.unit === "pc")?.value;
  if (assumed === null || !shown) return null;
  return Math.abs(shown / assumed - 1) > SAME_DISTANCE ? assumed : null;
}

/** A planet's radius in Earth radii, as published, whether or not it can be drawn. */
function planetRadii(object: Pick<ObjectData, "measurements">) {
  return object.measurements.filter(
    (m): m is Measurement & { value: number } =>
      m.quantity === "radius" && m.unit === "R_earth" && typeof m.value === "number" && m.value > 0,
  );
}

/**
 * The radius to draw a planet at. One of the Sun's has an equatorial radius in km (the Solar
 * System compilation's, from the IAU): the drawing is as wide as it, and as tall as its
 * polar radius (flatteningOf in planet.ts). Any other has the radius a paper published, as
 * the NASA Exoplanet Archive lists it, in Earth radii. Null when there's none, when only a
 * limit is known, or when the archive calculated it from the planet's mass, which estimates
 * what a planet of that mass might be rather than measures this one
 * (missingPlanetRadiusReason says which).
 */
export function planetRadius(object: Pick<ObjectData, "measurements">): Radius | null {
  const equatorial = object.measurements.find(
    (m): m is Measurement & { value: number } =>
      m.quantity === "equatorial_radius" &&
      m.unit === "km" &&
      !m.limit &&
      typeof m.value === "number" &&
      m.value > 0,
  );
  if (equatorial) {
    return {
      kind: "published",
      value: equatorial.value / SOLAR_RADIUS_KM,
      relativeError: relativeError(equatorial, equatorial.value),
      measurement: equatorial,
    };
  }
  const published = planetRadii(object).find((m) => !m.limit && !isCalculated(m));
  if (!published) return null;
  return {
    kind: "published",
    value: (published.value * EARTH_RADIUS_KM) / SOLAR_RADIUS_KM,
    relativeError: relativeError(published, published.value),
    measurement: published,
  };
}

/** Why a planet has no radius to draw, in a sentence or two. */
export function missingPlanetRadiusReason(object: Pick<ObjectData, "measurements">): string {
  const radii = planetRadii(object);
  const calculated = radii.find(isCalculated);
  if (calculated) {
    const minimum = object.measurements.some((m) => m.quantity === "minimum_mass");
    return (
      `No paper gives its radius. The NASA Exoplanet Archive lists ${formatMeasurement(calculated)}, ` +
      "which it calculated from the planet's mass with a mass–radius relation: what a planet " +
      "of that mass might be, not a measurement of this one, so it isn't drawn." +
      (minimum ? " Its mass is itself only a minimum (M sin i), from the star's wobble." : "") +
      " A planet's size is measured when it passes in front of its star."
    );
  }
  const limit = radii.find((m) => m.limit);
  if (limit) {
    return `Only a limit on its radius is published (${formatMeasurement(limit)}), not a value to draw.`;
  }
  return "No catalog Arcosmos hosts gives its radius. Planets' radii come from the NASA Exoplanet Archive, which lists the planets it counts as confirmed, and the Sun's planets' from the IAU.";
}

const DIAMETERS = ["angular_diameter_limb_darkened", "angular_diameter_limb_darkened_estimated"];

/**
 * Why a star has no radius, in a sentence: no angular diameter at all, or one with no
 * parallax precise enough (5 sigma, as the API requires) to place it. A white dwarf's model
 * radius isn't used, which it says.
 */
export function missingRadiusReason(
  object: Pick<ObjectData, "measurements">,
  { whiteDwarf }: Pick<StarKind, "whiteDwarf">,
): string {
  const diameter = object.measurements.some((m) => DIAMETERS.includes(m.quantity));
  if (!diameter && whiteDwarf && modelRadii(object.measurements).length > 0) {
    return `No catalog Arcosmos hosts has measured or estimated its angular diameter, and none publishes its radius. Gaia DR4 gives a model radius, which isn't used: ${WHITE_DWARF_MODELS}. A white dwarf is about the size of Earth.`;
  }
  if (!diameter) {
    return "No catalog Arcosmos hosts has measured or estimated its angular diameter, none publishes its radius, and Gaia DR4 gives no model radius for it. Measured diameters come from JMDC, estimates from photometry from JSDC (most Hipparcos and Tycho stars), published radii from the NASA Exoplanet Archive, and model radii from Gaia DR4's FLAME and GSP-Phot.";
  }
  const parallaxes = object.measurements.flatMap((m) => {
    if (m.quantity !== "parallax" || m.unit !== "mas" || typeof m.value !== "number") return [];
    const error = oneSigma(m);
    return error === null ? [] : [{ value: m.value, error }];
  });
  const best = parallaxes.sort((a, b) => b.value / b.error - a.value / a.error)[0];
  if (!best || best.value < 5 * best.error) {
    const plx = best ? ` The best is ${best.value} ± ${best.error} mas.` : "";
    return `Its angular diameter is known, but no parallax measures its distance precisely enough (5 sigma) to turn it into a radius.${plx}`;
  }
  return "Its angular diameter is known, but none passes the checks a radius needs: see its measurements in the object lookup.";
}

/**
 * A radius as the page prints it: a derived one rounded to its uncertainty, or without one
 * to three significant digits and marked as approximate; a published one as published, a
 * model's too, with its percentiles; the Sun's as the unit.
 */
export function radiusText(r: Radius): { value: string; uncertainty: string | null } {
  switch (r.kind) {
    case "sun":
      return { value: "1 R☉", uncertainty: null };
    case "derived": {
      const u = r.derived.uncertainty;
      const rounded = u ? roundToUncertainty(r.value, u.value) : null;
      if (rounded) return { value: `${rounded.value} R☉`, uncertainty: `± ${rounded.error}` };
      return u
        ? { value: formatMeasurement(r.derived), uncertainty: formatUncertainty(u) }
        : { value: `≈ ${roundToSignificant(r.value)} R☉`, uncertainty: null };
    }
    case "published":
      return {
        value: formatMeasurement(r.measurement),
        uncertainty: formatUncertainty(r.measurement.uncertainty),
      };
    case "model": {
      const u = r.measurement.uncertainty;
      return {
        value: formatMeasurement(r.measurement),
        uncertainty:
          u?.kind === "percentiles"
            ? `16th–84th: ${u.p16 ?? "?"} to ${u.p84 ?? "?"}`
            : formatUncertainty(u),
      };
    }
  }
}

/**
 * The significant digits the Sun's radius has: the IAU's nominal 695,700 km is a unit,
 * rounded from measurements (695.66 Mm, Haberreiter et al. 2008), not a value known to the
 * metre.
 */
const SUN_DIGITS = 4;

/** Significant digits in a number as printed: "109.0757" has 7, "0.0120" 3, "694" 3. */
function significantDigits(printed: string) {
  return printed.replace(/^[-+]?[0.]*/, "").replace(".", "").length;
}

/** How a ratio was rounded, for the sentence saying so. */
export type RatioRounding = "uncertainty" | "digits" | "sun";

/**
 * How many times the larger radius is the smaller, rounded to its uncertainty (the two
 * radii's relative errors combined) when both have one, else to three significant digits.
 * Beside the Sun, to no more than its radius's four significant digits: the IAU gives a
 * planet's equatorial radius to a few kilometres, or Earth's to 0.1 m, so its ratio to the
 * nominal solar radius would otherwise print seven decimals no one has measured.
 */
export function ratioText(
  larger: Radius,
  smaller: Radius,
): { value: string; uncertainty: string | null; rounding: RatioRounding } {
  const ratio = larger.value / smaller.value;
  const errors = [larger.relativeError, smaller.relativeError];
  const relative = errors.every((e) => e !== null) ? Math.hypot(...(errors as number[])) : null;
  const rounded = relative ? roundToUncertainty(ratio, ratio * relative) : null;
  const sun = larger.kind === "sun" || smaller.kind === "sun";
  if (sun && rounded && significantDigits(rounded.value) > SUN_DIGITS) {
    return { value: roundToSignificant(ratio, SUN_DIGITS), uncertainty: null, rounding: "sun" };
  }
  return rounded
    ? { value: rounded.value, uncertainty: rounded.error, rounding: "uncertainty" }
    : { value: roundToSignificant(ratio), uncertainty: null, rounding: "digits" };
}

/**
 * The ratio as a sentence gives it, after "about": rounded as the panel rounds it, but to no
 * more than three significant digits. Radii published with tiny errors (the IAU's, for
 * the planets) round to "11.20892", which reads as no one would say it.
 */
export function ratioAbout(larger: Radius, smaller: Radius) {
  const { value } = ratioText(larger, smaller);
  return significantDigits(value) > 3 ? roundToSignificant(larger.value / smaller.value) : value;
}
