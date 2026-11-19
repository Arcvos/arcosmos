// The radius the size comparison draws a star at, and how it prints. The order is the
// object lookup's: a radius the API derives from a measured angular diameter, else one a
// catalog publishes. The Sun is the unit itself.
import type { DerivedValue, Measurement } from "api/rpc";
import { formatMeasurement, formatUncertainty, roundToUncertainty } from "#/components/apps/format";
import type { ObjectData } from "#/components/apps/lookup/types";

/** The IAU's nominal solar radius (2015 Resolution B3), in km: the unit radii are given in. */
export const SOLAR_RADIUS_KM = 695_700;

export type StarRadius =
  | { kind: "sun"; value: 1; relativeError: 0 }
  | { kind: "derived"; value: number; relativeError: number | null; derived: DerivedValue }
  | { kind: "published"; value: number; relativeError: number | null; measurement: Measurement };

/** A published value's one-sigma error over the value; the larger side of an asymmetric one. */
function relativeError(m: Measurement, value: number): number | null {
  const u = m.uncertainty;
  if (u?.kind === "symmetric") return u.value / value;
  if (u?.kind === "asymmetric") {
    const sides = [u.plus, u.minus].filter((s): s is number => s !== null).map(Math.abs);
    return sides.length > 0 ? Math.max(...sides) / value : null;
  }
  return null;
}

/** The radius to draw `object` at, in solar radii, or null when none is known. */
export function starRadius(
  object: Pick<ObjectData, "derived" | "measurements">,
  sun: boolean,
): StarRadius | null {
  if (sun) return { kind: "sun", value: 1, relativeError: 0 };
  const derived = object.derived.find(
    (d) => d.quantity === "radius" && d.unit === "R_sun" && d.value > 0,
  );
  if (derived) {
    const error = derived.uncertainty ? derived.uncertainty.value / derived.value : null;
    return { kind: "derived", value: derived.value, relativeError: error, derived };
  }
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
  return null;
}

/**
 * A radius as the page prints it: a derived one rounded to its uncertainty, a published one
 * as published, the Sun's as the unit.
 */
export function radiusText(r: StarRadius): { value: string; uncertainty: string | null } {
  switch (r.kind) {
    case "sun":
      return { value: "1 R☉", uncertainty: null };
    case "derived": {
      const u = r.derived.uncertainty;
      const rounded = u ? roundToUncertainty(r.value, u.value) : null;
      return rounded
        ? { value: `${rounded.value} R☉`, uncertainty: `± ${rounded.error}` }
        : { value: formatMeasurement(r.derived), uncertainty: formatUncertainty(u) };
    }
    case "published":
      return {
        value: formatMeasurement(r.measurement),
        uncertainty: formatUncertainty(r.measurement.uncertainty),
      };
  }
}

/**
 * How many times the larger radius is the smaller, rounded to its uncertainty (the two
 * radii's relative errors combined) when both have one, else to three significant digits.
 */
export function ratioText(larger: StarRadius, smaller: StarRadius) {
  const ratio = larger.value / smaller.value;
  const errors = [larger.relativeError, smaller.relativeError];
  const relative = errors.every((e) => e !== null) ? Math.hypot(...(errors as number[])) : null;
  const rounded = relative ? roundToUncertainty(ratio, ratio * relative) : null;
  return rounded
    ? { value: rounded.value, uncertainty: rounded.error as string | null }
    : { value: String(Number(ratio.toPrecision(3))), uncertainty: null };
}
