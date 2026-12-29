// The mass–radius chart in words: a place on it, and where its density lines and model curves
// run there. The numbers a sighted student reads against the axes, never which side of a curve
// a planet the question names is on.
import { roundToSignificant } from "@arcosmos/astronomy";
import { EARTH_DENSITY } from "./data";
import { DENSITY_LINES } from "./draw";
import type { Layer } from "./lab";
import { MODEL_IDS, MODELS, radiusOn } from "./models";

/** A mass or a radius as read off the chart: three digits, but whole from a hundred. */
export const readOff = (value: number) =>
  Number(roundToSignificant(value, 3)).toLocaleString("en-US");

export const placeInWords = (mass: number, radius: number) =>
  `${readOff(mass)} Earth ${mass === 1 ? "mass" : "masses"}, ${readOff(radius)} times Earth's radius`;

/** The radius, in Earth's, of a planet of a mass (Earth's) at a density in g/cm³. */
export const radiusAtDensity = (mass: number, gcm3: number) =>
  Math.cbrt((mass * EARTH_DENSITY) / gcm3);

/** How wide a planet of a mass would be on each line and curve drawn, as rows of a sentence. */
export function linesAt(mass: number, layers: ReadonlySet<Layer>): string {
  const parts: string[] = [];
  if (layers.has("density")) {
    const lines = DENSITY_LINES.map((d) => `${d} g/cm³ at ${readOff(radiusAtDensity(mass, d))}`);
    parts.push(`Lines at this mass: ${lines.join(", ")}.`);
  }
  if (layers.has("models")) {
    const curves = MODEL_IDS.flatMap((id) => {
      const radius = radiusOn(MODELS[id].curve, mass);
      return radius === null ? [] : `${MODELS[id].label} at ${readOff(radius)}`;
    });
    if (curves.length > 0) parts.push(`Curves at this mass: ${curves.join("; ")}.`);
  }
  return parts.join(" ");
}

/** The masses the tables below give the lines and curves at. */
const MASSES = [1, 3, 10, 30, 100, 300, 1000];

/** Each density line's radius at a few masses: a row per mass. */
export const densityRows = () =>
  MASSES.map((m) => [readOff(m), ...DENSITY_LINES.map((d) => readOff(radiusAtDensity(m, d)))]);

/** Each model curve's radius at a few masses, a dash where its table ends. */
export const modelRows = () =>
  MASSES.map((m) => [
    readOff(m),
    ...MODEL_IDS.map((id) => {
      const radius = radiusOn(MODELS[id].curve, m);
      return radius === null ? "–" : readOff(radius);
    }),
  ]);

/** The chart's strips for where the planets are: masses, and the radii counted within each. */
const MASS_EDGES = [0.1, 1, 3, 10, 30, 100, 300, 1000, 10000];
const RADIUS_EDGES = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 11, 16, 25];

/** For each range of masses, how many planets lie in each range of radii. */
export function planetStrips(mass: ArrayLike<number>, radius: ArrayLike<number>) {
  const strips = MASS_EDGES.slice(1).map((to, i) => ({
    mass: `${readOff(MASS_EDGES[i])} to ${readOff(to)}`,
    counts: RADIUS_EDGES.slice(1).map(() => 0),
  }));
  const binOf = (edges: number[], v: number) =>
    edges.findIndex((e, i) => v >= e && v < edges[i + 1]);
  for (let i = 0; i < mass.length; i++) {
    const [m, r] = [binOf(MASS_EDGES, mass[i]), binOf(RADIUS_EDGES, radius[i])];
    if (m >= 0 && r >= 0) strips[m].counts[r]++;
  }
  return { strips, radii: RADIUS_EDGES };
}
