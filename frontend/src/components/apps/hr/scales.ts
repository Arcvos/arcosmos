// What the H-R diagram's axes and guides mean: the Sun's place, the main-sequence spectral
// classes and temperatures along the color axis, luminosity along the magnitude axis, the
// lines of constant radius, and the rough regions the census counts. All of it is a reading
// aid worked out here, not published data: the stars' own values come from the API.
import { NOMINAL_SOLAR_TEMPERATURE } from "@arcosmos/astronomy";
import { colorTemperature } from "#/components/apps/neighborhood/stars";

/**
 * The Sun's place on the diagram. It is in no catalog with a G, so it is marked by Casagrande
 * & VandenBerg (2018, MNRAS 479, L102): absolute G 4.67, BP - RP 0.82.
 */
export const SUN = { absoluteG: 4.67, bpRp: 0.82 };

/** The IAU's nominal solar effective temperature (2015 Resolution B3), kelvin. */
const SUN_KELVIN = NOMINAL_SOLAR_TEMPERATURE;

/** The colors the main-sequence table (neighborhood/stars.ts) spans. */
const BLUEST = -0.35;
const REDDEST = 5.8;

/**
 * The BP - RP of a main-sequence star at a temperature: colorTemperature's inverse, by
 * bisection, since the table falls steadily with color. Clamped to the table's ends.
 */
export function bpRpForTemperature(kelvin: number) {
  if (kelvin >= colorTemperature(BLUEST)) return BLUEST;
  if (kelvin <= colorTemperature(REDDEST)) return REDDEST;
  let blue = BLUEST;
  let red = REDDEST;
  for (let i = 0; i < 40; i++) {
    const mid = (blue + red) / 2;
    if (colorTemperature(mid) > kelvin) blue = mid;
    else red = mid;
  }
  return (blue + red) / 2;
}

/** A spectral class along the color axis: the BP - RP its main-sequence stars span. */
export interface SpectralBand {
  letter: string;
  /** Its blue edge; -Infinity for the first. */
  from: number;
  /** Its red edge; Infinity for the last. */
  to: number;
}

/** The temperatures where one main-sequence class gives way to the next, kelvin, hottest first. */
const CLASS_EDGES: [letter: string, coolest: number][] = [
  ["B", 10000],
  ["A", 7300],
  ["F", 6000],
  ["G", 5300],
  ["K", 3900],
  ["M", 2300],
];

/**
 * The spectral classes of main-sequence stars along the color axis, B to L. O stars are bluer
 * than the table reaches, and none lies in the nearby-stars catalogs.
 */
export const SPECTRAL_BANDS: SpectralBand[] = [
  ...CLASS_EDGES.map(([letter, coolest], i) => ({
    letter,
    from: i === 0 ? -Infinity : bpRpForTemperature(CLASS_EDGES[i - 1][1]),
    to: bpRpForTemperature(coolest),
  })),
  { letter: "L", from: bpRpForTemperature(2300), to: Infinity },
];

/** Temperatures marked along the top axis, kelvin. */
export const TEMPERATURE_TICKS = [10000, 7500, 6000, 5000, 4000, 3500, 3000, 2500];

/**
 * The absolute G of a star `times` as luminous in the G band as the Sun: 2.5 magnitudes per
 * factor of ten. Not its total (bolometric) luminosity, which a cool or hot star gives mostly
 * outside the band.
 */
export function absoluteGOfLuminosity(times: number) {
  return SUN.absoluteG - 2.5 * Math.log10(times);
}

/** hc / (lambda k) at 622 nm, about the G band's pivot wavelength, kelvin. */
const PLANCK_KELVIN = 23131.5;

/** A blackbody's brightness per unit area at 622 nm, up to a constant. */
function surfaceBrightness(kelvin: number) {
  return 1 / Math.expm1(PLANCK_KELVIN / kelvin);
}

/**
 * The absolute G of a star of `radius` solar radii with the color `bpRp`, approximately: a
 * blackbody at the temperature a main-sequence star of that color has, compared with the Sun
 * at 622 nm. Good to a few tenths of a magnitude between about 3,000 and 12,000 K, which is
 * enough to tell a star a hundredth of the Sun's size from one a hundred times it.
 */
export function absoluteGOfRadius(bpRp: number, radius: number) {
  const ratio = surfaceBrightness(colorTemperature(bpRp)) / surfaceBrightness(SUN_KELVIN);
  return SUN.absoluteG - 5 * Math.log10(radius) - 2.5 * Math.log10(ratio);
}

/** The radii the lines of constant radius are drawn for, solar radii. */
export const RADIUS_LINES: { radius: number; label: string }[] = [
  { radius: 0.01, label: "0.01 R☉ (about Earth's size)" },
  { radius: 0.1, label: "0.1 R☉" },
  { radius: 1, label: "1 R☉ (the Sun's size)" },
  { radius: 10, label: "10 R☉" },
  { radius: 100, label: "100 R☉" },
];

/**
 * Whether a place on the diagram counts as a white dwarf in the census: bluer than BP - RP 2
 * and below the line M_G = 10 + 2.6 (BP - RP), well under the main sequence. Redder than
 * that, what lies below the line is mostly faint stars with poorly measured colors.
 */
export function isWhiteDwarf(bpRp: number, absoluteG: number) {
  return bpRp < 2 && absoluteG > 10 + 2.6 * bpRp;
}

/**
 * Whether a place counts as a giant: redder than BP - RP 0.9 and above the line
 * M_G = 1.6 + 2.2 (BP - RP), over a magnitude brighter than the main sequence there.
 */
export function isGiant(bpRp: number, absoluteG: number) {
  return bpRp >= 0.9 && absoluteG < 1.6 + 2.2 * bpRp;
}

/** Where the regions' names are written, clear of the stars they name. */
export const REGION_LABELS: { label: string; bpRp: number; absoluteG: number }[] = [
  { label: "Main sequence", bpRp: 2.05, absoluteG: 6.4 },
  { label: "Giants", bpRp: 1.25, absoluteG: -1.9 },
  { label: "White dwarfs", bpRp: -0.05, absoluteG: 16.6 },
];

/** A star more luminous than this absolute G counts as a supergiant for the label. A rough line. */
export const SUPERGIANT_ABSOLUTE_G = -4.5;
/**
 * The supergiants' name, written only while some are marked: over the top of the diagram,
 * above the band they lie along, from Rigel and Deneb at the blue end to Betelgeuse and
 * Antares at the red.
 */
export const SUPERGIANTS_LABEL = { label: "Supergiants", bpRp: 1.6, absoluteG: -8.2 };
