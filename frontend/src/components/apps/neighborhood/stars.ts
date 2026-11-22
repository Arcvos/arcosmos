// What the stellar neighborhood map draws for each star, from the API's values. Positions
// are the API's: each star's published position, at its distance from the Sun (1000 /
// parallax, which the API derives), turned to face the galactic plane and moved so the
// center is at the origin. Colors and sizes are only a picture of the photometry: the
// values themselves are printed elsewhere, as the API gives them.
import { blackbodyColor, displayColor } from "#/components/apps/portrait/spectral";
import type { NearbyCenter, NearbyStar } from "./types";

export type Vec3 = [number, number, number];

export const LY_PER_PC = 3.261563777;

/**
 * ICRS to galactic coordinates: the rotation the Hipparcos catalogue defines (ESA 1997,
 * vol. 1, sec. 1.5.3). x points to the galactic center, y along the Sun's orbit, z to the
 * north galactic pole.
 */
const ICRS_TO_GALACTIC = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.746982244497219],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
] as const;

/** A star's place relative to the Sun, in parsecs, galactic axes. The Sun has no position: it's the origin. */
export function heliocentric(
  position: { ra: number; dec: number } | null,
  distancePc: number,
): Vec3 {
  if (!position) return [0, 0, 0];
  const ra = (position.ra * Math.PI) / 180;
  const dec = (position.dec * Math.PI) / 180;
  const icrs = [
    distancePc * Math.cos(dec) * Math.cos(ra),
    distancePc * Math.cos(dec) * Math.sin(ra),
    distancePc * Math.sin(dec),
  ];
  const [a, b, c] = ICRS_TO_GALACTIC;
  return [
    a[0] * icrs[0] + a[1] * icrs[1] + a[2] * icrs[2],
    b[0] * icrs[0] + b[1] * icrs[1] + b[2] * icrs[2],
    c[0] * icrs[0] + c[1] * icrs[1] + c[2] * icrs[2],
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

/** The temperature a main-sequence star of this BP - RP has, interpolated, for its color. */
export function colorTemperature(bpRp: number) {
  const table = COLOR_TEMPERATURE;
  if (bpRp <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [c1, t1] = table[i];
    if (bpRp <= c1) {
      const [c0, t0] = table[i - 1];
      return t0 + ((t1 - t0) * (bpRp - c0)) / (c1 - c0);
    }
  }
  return table[table.length - 1][1];
}

export type Rgb = [number, number, number];

/** Drawn when a star has no BP - RP: a pale neutral. */
export const UNKNOWN_COLOR: Rgb = [214, 222, 240];

/** A star's color on screen, 0-255 sRGB, from its BP - RP, as the object portraits color stars. */
export function starColor(bpRp: number | null): Rgb {
  if (bpRp === null) return UNKNOWN_COLOR;
  const linear = displayColor(blackbodyColor(colorTemperature(bpRp)));
  return linear.map((c) => Math.round(255 * c ** (1 / 2.2))) as Rgb;
}

/** Radius in CSS pixels drawn for a star without Gaia G, between a dwarf's and a bright star's. */
export const UNKNOWN_SIZE = 4.2;

/** The radii a star is drawn at, CSS pixels, at the map's starting distance (map.ts, radiusOf). */
export const MIN_SIZE = 1.6;
export const MAX_SIZE = 6.8;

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
  /** No Gaia G, so its brightness is unknown: drawn as an open circle. */
  hollow: boolean;
  /** Has planets in the NASA Exoplanet Archive. */
  host: boolean;
  /** Parallax error over 20%: drawn faint, with a dashed outline. */
  uncertain: boolean;
  label: string;
  /** Labeled without being hovered or picked. */
  labeled: boolean;
}

/** How many stars are labeled on their own, at most. */
const AUTO_LABELS = 14;

/**
 * Which stars get a label without being picked: the Sun, the nearest named stars, the most
 * luminous and the nearest planet hosts, up to AUTO_LABELS.
 */
export function autoLabels(stars: NearbyStar[]): Set<string> {
  const named = stars.filter((s) => s.object);
  // `stars` comes nearest first, as the API orders it.
  const luminous = named
    .filter((s) => s.photometry.absolute_g_mag !== null)
    .sort((a, b) => a.photometry.absolute_g_mag!.value - b.photometry.absolute_g_mag!.value);
  const picks = [
    ...named.filter((s) => s.distance_from_sun.value === 0),
    ...named.slice(0, 8),
    ...luminous.slice(0, 4),
    ...named.filter((s) => s.planet_count > 0).slice(0, 4),
  ];
  const keys = new Set<string>();
  for (const s of picks) {
    if (keys.size >= AUTO_LABELS) break;
    keys.add(starKey(s));
  }
  return keys;
}

/** The center's place relative to the Sun. */
export function centerPosition(center: NearbyCenter): Vec3 {
  return heliocentric(center.position, center.distance_from_sun.value);
}

export function toMapStars(stars: NearbyStar[], center: NearbyCenter): MapStar[] {
  const origin = centerPosition(center);
  const labels = autoLabels(stars);
  return stars.map((star) => {
    const p = heliocentric(star.position, star.distance_from_sun.value);
    const key = starKey(star);
    return {
      key,
      position: [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]],
      color: starColor(star.photometry.bp_rp?.value ?? null),
      size: starSize(star.photometry.absolute_g_mag?.value ?? null),
      hollow: star.photometry.g_mag === null,
      host: star.planet_count > 0,
      uncertain: parallaxIsPoor(star),
      label: starName(star),
      labeled: labels.has(key),
    };
  });
}

/** The spacing of the map's distance rings, in light-years: two to five rings inside the radius. */
export function ringStep(radiusPc: number) {
  const radiusLy = radiusPc * LY_PER_PC;
  const steps = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];
  return steps.find((s) => radiusLy / s <= 5) ?? 200;
}
