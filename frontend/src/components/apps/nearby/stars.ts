// The nearby-stars table's rows (GET /stars, /objects/{id}/nearby, /sky/nearby) as every app
// shows them: what a star is called, the key that identifies its row, and the color it's
// drawn in. The color is only a picture of the photometry: the values themselves are printed
// as the API gives them.
import { blackbodyColor, displayColor } from "#/components/apps/portrait/spectral";
import type { NearbyCenter, NearbyStar } from "./types";

/**
 * Gaia BP - RP against effective temperature for main-sequence stars, after Pecaut &
 * Mamajek (2013, updated table). Only colors the dots: a white dwarf or giant of the same
 * color is a different temperature.
 */
const COLOR_TEMPERATURE: [bpRp: number, kelvin: number][] = [
  [-0.35, 25000],
  [-0.2, 15000],
  [-0.1, 12000],
  [0, 9700],
  [0.15, 8500],
  [0.38, 7200],
  [0.58, 6450],
  [0.75, 5930],
  [0.82, 5770],
  [0.98, 5280],
  [1.15, 4900],
  [1.43, 4440],
  [1.84, 3850],
  [2.2, 3560],
  [2.47, 3410],
  [2.8, 3250],
  [3.24, 3060],
  [3.7, 2850],
  [4.2, 2650],
  [4.7, 2400],
  [5.2, 2200],
  [5.8, 1900],
];

/**
 * Gaia G - RP against effective temperature for main-sequence stars, from the same table
 * (Mamajek's version 2022.04.16, which gives G - RP from B9 V to M9 V), for the stars whose
 * only color is CNS5's G - RP from Hipparcos: the bright ones Gaia has no BP or RP for. B9.5 V,
 * whose G - RP is redder than A0 V's, and K1 V, the same as K0 V's, are left out, so it rises.
 */
const G_RP_TEMPERATURE: [gRp: number, kelvin: number][] = [
  [-0.036, 10700],
  [-0.02, 9700],
  [0.032, 9300],
  [0.05, 8800],
  [0.092, 8600],
  [0.13, 8100],
  [0.173, 7760],
  [0.23, 7220],
  [0.279, 6820],
  [0.329, 6550],
  [0.385, 6180],
  [0.439, 5930],
  [0.459, 5770],
  [0.473, 5660],
  [0.499, 5480],
  [0.56, 5270],
  [0.62, 5100],
  [0.66, 4830],
  [0.74, 4440],
  [0.86, 4100],
  [0.92, 3850],
  [1.0, 3660],
  [1.06, 3560],
  [1.13, 3430],
  [1.24, 3210],
  [1.33, 3060],
  [1.43, 2810],
  [1.52, 2680],
  [1.57, 2570],
  [1.6, 2380],
];

/** The temperature for a color, interpolated in a table of colors and temperatures. */
function interpolate(table: [number, number][], color: number) {
  if (color <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [c1, t1] = table[i];
    if (color <= c1) {
      const [c0, t0] = table[i - 1];
      return t0 + ((t1 - t0) * (color - c0)) / (c1 - c0);
    }
  }
  return table[table.length - 1][1];
}

/** The temperature a main-sequence star of this BP - RP has, interpolated, for its color. */
export function colorTemperature(bpRp: number) {
  return interpolate(COLOR_TEMPERATURE, bpRp);
}

/** The same for a G - RP (G_RP_TEMPERATURE). */
export function colorTemperatureFromGRp(gRp: number) {
  return interpolate(G_RP_TEMPERATURE, gRp);
}

/** COLOR_TEMPERATURE turned around: temperatures rising, each with its BP - RP. */
const TEMPERATURE_COLOR = COLOR_TEMPERATURE.map(([c, t]) => [t, c] as [number, number]).sort(
  (a, b) => a[0] - b[0],
);

/**
 * The BP - RP of a main-sequence star at this temperature: for drawing a star whose only
 * color is G - RP from Hipparcos as one with a BP - RP is drawn. A picture, not a value.
 */
export function bpRpForTemperature(kelvin: number) {
  return interpolate(TEMPERATURE_COLOR, kelvin);
}

export type Rgb = [number, number, number];

/** Drawn when a star has no color: a pale neutral. */
export const UNKNOWN_COLOR: Rgb = [214, 222, 240];

/**
 * A star's color on screen, 0-255 sRGB, as the object portraits color stars: from its Gaia
 * BP - RP, else from CNS5's G - RP from Hipparcos (photometry.g_rp_from_hip).
 */
export function starColor(bpRp: number | null, gRpFromHip: number | null = null): Rgb {
  let kelvin: number;
  if (bpRp !== null) kelvin = colorTemperature(bpRp);
  else if (gRpFromHip !== null) kelvin = colorTemperatureFromGRp(gRpFromHip);
  else return UNKNOWN_COLOR;
  const linear = displayColor(blackbodyColor(kelvin));
  return linear.map((c) => Math.round(255 * c ** (1 / 2.2))) as Rgb;
}

/** A star's catalog designation, for a star without an Arcosmos object: GJ, then HIP, Gaia DR3, CNS5. */
export function designation(d: NearbyStar["designations"]) {
  if (d.gj) return `GJ ${d.gj}${d.component ? ` ${d.component}` : ""}`;
  if (d.hip !== null) return `HIP ${d.hip}`;
  if (d.gaia_dr3) return `Gaia DR3 ${d.gaia_dr3}`;
  if (d.cns5 !== null) return `CNS5 ${d.cns5}`;
  return "Unnamed star";
}

export function starName(star: NearbyStar) {
  return star.object?.canonical_name ?? designation(star.designations);
}

/** A star's key: its catalog and record, which identify a row of the nearby-stars table. */
export function starKey(star: NearbyStar) {
  return `${star.source.catalog}:${star.source.record ?? star.designations.cns5 ?? ""}`;
}

/** The key of the star a center stands for: starKey of that star's own row. */
export function centerKey(center: NearbyCenter) {
  return `${center.source.catalog}:${center.source.record ?? ""}`;
}

/**
 * Whether 1000 / parallax is biased for this star: its parallax error is over 20% of the
 * parallax, as the API's reference warns.
 */
export function parallaxIsPoor(star: NearbyStar) {
  const p = star.parallax;
  if (!p) return false; // the Sun
  if (p.value <= 0) return true;
  return p.uncertainty !== null && p.uncertainty.value / p.value > 0.2;
}
