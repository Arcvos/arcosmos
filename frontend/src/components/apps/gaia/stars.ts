// What the Gaia map draws for each star, from the API's values. Positions
// are the API's: each star's published position, at its distance from the Sun (1000 /
// parallax, which the API derives), turned to face the galactic plane and moved so the
// center is at the origin. Colors and sizes are only a picture of the photometry: the
// values themselves are printed elsewhere, as the API gives them.
import { frameRotation, unit } from "@arcosmos/astronomy";
import { blackbodyColor, displayColor } from "#/components/apps/portrait/spectral";
import { isPopular } from "./names";
import type { NearbyCenter, NearbyStar } from "./types";

export type Vec3 = [number, number, number];

/** Light years in a parsec, as @arcosmos/astronomy defines both (IAU 2015 B2, and c times a Julian year). */
export const LY_PER_PC = unit("pc").to(unit("ly"));

/**
 * ICRS to galactic coordinates: Astropy's rotation, as @arcosmos/astronomy turns a SkyCoord.
 * x points to the galactic center, y along the Sun's orbit, z to the north galactic pole.
 * The octree's stars are placed by the same rotation (gaia_octree.py, from Astropy).
 */
const ICRS_TO_GALACTIC = frameRotation("icrs", "galactic");

/** A star's place relative to the Sun, in parsecs, galactic axes. The Sun has no position: it's the origin. */
export function heliocentric(
  position: { ra: number; dec: number } | null,
  distancePc: number,
): Vec3 {
  if (!position) return [0, 0, 0];
  const ra = (position.ra * Math.PI) / 180;
  const dec = (position.dec * Math.PI) / 180;
  return galactic(
    distancePc * Math.cos(dec) * Math.cos(ra),
    distancePc * Math.cos(dec) * Math.sin(ra),
    distancePc * Math.sin(dec),
  );
}

/** A heliocentric ICRS cartesian place (x toward RA 0, z toward the pole), on galactic axes. */
export function galactic(x: number, y: number, z: number): Vec3 {
  const [a, b, c] = ICRS_TO_GALACTIC;
  return [
    a[0] * x + a[1] * y + a[2] * z,
    b[0] * x + b[1] * y + b[2] * z,
    c[0] * x + c[1] * y + c[2] * z,
  ];
}

/**
 * A place relative to the Sun, in parsecs on galactic axes, as a position on the sky (ICRS,
 * degrees, right ascension from 0 up to 360) and a distance from the Sun: heliocentric's
 * inverse. The rotation's inverse is its transpose.
 */
export function icrsOf(p: Vec3): { ra: number; dec: number; distancePc: number } {
  const [a, b, c] = ICRS_TO_GALACTIC;
  const x = a[0] * p[0] + b[0] * p[1] + c[0] * p[2];
  const y = a[1] * p[0] + b[1] * p[1] + c[1] * p[2];
  const z = a[2] * p[0] + b[2] * p[1] + c[2] * p[2];
  const distancePc = Math.hypot(x, y, z);
  if (distancePc === 0) return { ra: 0, dec: 0, distancePc };
  const ra = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dec = (Math.asin(Math.min(1, Math.max(-1, z / distancePc))) * 180) / Math.PI;
  return { ra, dec, distancePc };
}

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

/** Radius in CSS pixels drawn for a star without G, between a dwarf's and a bright star's. */
export const UNKNOWN_SIZE = 4.2;

/** The radii a star is drawn at, CSS pixels, at the map's starting distance (map.ts, radiusOf). */
export const MIN_SIZE = 1.6;
export const MAX_SIZE = 6.8;

/**
 * Every star's radius on screen is its size times this (starlayer/crowd.ts, radiusAt), so the
 * map can be drawn larger or smaller without changing which stars are larger than which, or
 * what a size means to the crowd's fading and the flares.
 */
export const STAR_SCALE = 1.5;

/** A star's radius in CSS pixels from its absolute G: luminous stars larger, on a log scale like magnitudes. */
export function starSize(absoluteG: number | null) {
  if (absoluteG === null) return UNKNOWN_SIZE;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, MIN_SIZE + 0.32 * (15.5 - absoluteG)));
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

/** A star as the map draws it. */
export interface MapStar {
  key: string;
  /** Parsecs from the center, galactic axes. */
  position: Vec3;
  color: Rgb;
  /** Radius in CSS pixels at the camera's own distance. */
  size: number;
  /** No G, Gaia's or CNS5's from Hipparcos, so its brightness is unknown: drawn as an open circle. */
  hollow: boolean;
  /** Has planets in the NASA Exoplanet Archive. */
  host: boolean;
  /** Parallax error over 20%: drawn faint, with a dashed outline. */
  uncertain: boolean;
  label: string;
  /** Has an Arcosmos object, whose name `label` is; else `label` is a designation. */
  named: boolean;
  /** A popular star, whose name the map always shows where there's room (names.ts). */
  popular: boolean;
  /**
   * Drawn as a point of light, as the Gaia field draws its stars (starlayer/psf.ts): by its
   * absolute G, and its BP − RP (or one with the same temperature, for a star whose only color
   * is G − RP from Hipparcos). None for a star with no G, which isn't drawn.
   */
  point?: { absG: number; bpRp: number | null };
  /** A Gaia field star (field/pick.ts), which the field draws: the map only rings and names it. */
  field?: boolean;
}

/** The center's place relative to the Sun. */
export function centerPosition(center: NearbyCenter): Vec3 {
  return heliocentric(center.position, center.distance_from_sun.value);
}

export function toMapStars(stars: NearbyStar[], center: NearbyCenter): MapStar[] {
  const origin = centerPosition(center);
  return stars.map((star) => {
    const p = heliocentric(star.position, star.distance_from_sun.value);
    const key = starKey(star);
    const ph = star.photometry;
    // Gaia's absolute G, else, for the bright stars Gaia lacks, CNS5's from Hipparcos.
    const absG = ph.absolute_g_mag?.value ?? ph.absolute_g_mag_from_hip?.value ?? null;
    return {
      key,
      position: [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]],
      // Gaia's color and brightness, else, for the bright stars Gaia lacks, CNS5's from Hipparcos.
      color: starColor(ph.bp_rp?.value ?? null, ph.g_rp_from_hip?.value ?? null),
      size: starSize(absG),
      ...(absG !== null && {
        point: {
          absG,
          bpRp:
            ph.bp_rp?.value ??
            (ph.g_rp_from_hip
              ? bpRpForTemperature(colorTemperatureFromGRp(ph.g_rp_from_hip.value))
              : null),
        },
      }),
      hollow: ph.g_mag === null && ph.g_mag_from_hip === null,
      host: star.planet_count > 0,
      uncertain: parallaxIsPoor(star),
      label: starName(star),
      named: star.object !== null,
      popular:
        star.object !== null &&
        isPopular(
          star.object.canonical_name,
          star.photometry.g_mag?.value ?? null,
          star.distance_from_sun.value,
        ),
    };
  });
}

/** The spacing of the map's distance rings, in light-years: two to five rings inside the radius. */
export function ringStep(radiusPc: number) {
  const radiusLy = radiusPc * LY_PER_PC;
  const steps = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];
  return steps.find((s) => radiusLy / s <= 5) ?? 200;
}
