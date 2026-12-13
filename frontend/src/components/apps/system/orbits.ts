// Geometry for the system viewer. Everything here is for drawing: no value computed here
// is ever printed as a measurement. The diagram's planets sit at made-up points on their
// orbits (the API publishes neither a time of periastron nor its direction), and only the
// shapes, sizes and relative speeds come from published values.
import { q } from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import { isCalculated } from "#/components/apps/format";
import type { Planet } from "./types";

const ARCHIVE = "nasa-exoplanet-archive";

/** A body's numeric value for a quantity, preferring the NASA Exoplanet Archive's. */
export function valueOf(measurements: Measurement[], quantity: string) {
  const numeric = measurements.filter(
    (m): m is Measurement & { value: number } =>
      m.quantity === quantity && typeof m.value === "number",
  );
  return numeric.find((m) => m.source.catalog === ARCHIVE) ?? numeric[0];
}

/**
 * A planet's short label in its system: the letter after its host's name ("TRAPPIST-1 e"
 * is "e"), else the whole name.
 */
export function shortName(name: string) {
  return /\s([a-z]{1,2})$/.exec(name)?.[1] ?? name;
}

/** What the diagram needs to draw one planet, all from published values. */
export interface DiagramPlanet {
  id: string;
  name: string;
  /** Its letter, or its name when it has none. */
  label: string;
  /** Semi-major axis, AU. */
  a: number;
  /** Eccentricity; 0 when none is published. */
  e: number;
  /** Orbital period, days; null when none is published, and the planet doesn't move. */
  period: number | null;
  /** Radius, Earth radii; null when none is published. */
  radius: number | null;
  /** True when the archive calculated the radius from the mass. */
  radiusCalculated: boolean;
}

/** A measurement's value in another unit, as drawn; null without a unit it converts from. */
function valueIn(m: Measurement & { value: number }, unit: string) {
  if (!m.unit) return null;
  try {
    const value = q(m.value, m.unit).to(unit).value;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * A planet as the diagram draws it, or null without a semi-major axis. Its values are the
 * archive's where it gives them, else the first listed (the Solar System compilation's for
 * the Sun's planets), each converted to the unit the diagram draws in: the Sun's planets
 * give periods in years and radii in km.
 */
export function diagramPlanet(planet: Planet): DiagramPlanet | null {
  const aM = valueOf(planet.measurements, "semi_major_axis");
  const a = aM && valueIn(aM, "AU");
  if (!a || a <= 0) return null;
  const e = valueOf(planet.measurements, "eccentricity");
  const periodM = valueOf(planet.measurements, "orbital_period");
  const period = periodM && valueIn(periodM, "d");
  const radiusM = valueOf(planet.measurements, "radius");
  const radius = radiusM && valueIn(radiusM, "R_earth");
  return {
    id: planet.id,
    name: planet.canonical_name,
    label: shortName(planet.canonical_name),
    a,
    // An eccentricity that is a limit, or out of range, is drawn as a circle.
    e: e && !e.limit && e.value >= 0 && e.value < 1 ? e.value : 0,
    period: period && period > 0 ? period : null,
    radius: radius && radius > 0 ? radius : null,
    radiusCalculated: radiusM ? isCalculated(radiusM) : false,
  };
}

export type OrbitScale = "linear" | "log";

/** Linear when the orbits span less than this ratio of sizes; log otherwise. */
const LINEAR_SPAN = 20;

/**
 * How far from the star a drawing must reach, au: every planet's farthest point, and any
 * other distance it must hold (the habitable zone's edges).
 */
export function drawingReach(planets: DiagramPlanet[], radii: number[] = []) {
  return Math.max(...planets.map((p) => p.a * (1 + p.e)), ...radii);
}

export function defaultScale(axes: number[]): OrbitScale {
  if (axes.length < 2) return "linear";
  return Math.max(...axes) / Math.min(...axes) > LINEAR_SPAN ? "log" : "linear";
}

/** Eccentric anomaly E from mean anomaly M, solving Kepler's equation M = E − e sin E. */
export function eccentricAnomaly(meanAnomaly: number, e: number) {
  let E = e < 0.8 ? meanAnomaly : Math.PI;
  for (let i = 0; i < 30; i++) {
    const step = (E - e * Math.sin(E) - meanAnomaly) / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  return E;
}

/** True anomaly from eccentric anomaly. */
export function trueAnomaly(E: number, e: number) {
  return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
}

/**
 * Where each planet starts: spread by the golden angle, so no two start together, and none
 * at closest approach, where a very eccentric orbit would put it on top of its star.
 */
export function startingAnomaly(index: number) {
  return ((index + 1) * 2.399963229728653) % (2 * Math.PI);
}

/**
 * Axis ticks at round numbers (1, 2 or 5 times a power of ten) covering [min, max]. Tick
 * labels are axis furniture, so they're rounded; the values plotted never are.
 */
export function niceTicks(min: number, max: number, count = 5) {
  if (!(max > min)) return { ticks: [min], step: 0, decimals: 0 };
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) {
    ticks.push(t);
  }
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return { ticks, step, decimals };
}

/** A round length for a scale bar about `target` long: 1, 2 or 5 times a power of ten. */
export function niceLength(target: number) {
  const power = 10 ** Math.floor(Math.log10(target));
  return [5, 2, 1].map((m) => m * power).find((s) => s <= target) ?? power;
}

/** A number for an axis or scale bar, without float noise: 0.30000000000000004 reads 0.3. */
export function roundLabel(value: number, decimals: number) {
  return String(Number(value.toFixed(Math.min(decimals, 12))));
}
