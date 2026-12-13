// The main sequence, for the system viewer's "what if the star were…": each dwarf's
// temperature and luminosity, as Mamajek's "A Modern Mean Dwarf Stellar Color and Effective
// Temperature Sequence" (version 2022.04.16) gives them. Much of that table is Table 5 of
// Pecaut & Mamajek 2013, which it asks to be cited. Copied as the table writes them, F0 V to
// M9.5 V; only the rows inside the habitable-zone model's range are offered.
import { KOPPARAPU_2014 } from "@arcosmos/astronomy";

/** One spectral type's row: its temperature (K) and log luminosity (log10 L_sun). */
export interface MainSequenceStar {
  /** As the table writes it, "K5V". */
  type: string;
  temperature: number;
  logLuminosity: number;
}

export const MAIN_SEQUENCE_SOURCE = {
  label: "Pecaut & Mamajek 2013, Table 5, as updated by Mamajek (version 2022.04.16)",
  bibcode: "2013ApJS..208....9P",
  url: "https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt",
};

/** [type, Teff (K), log L (L_sun)], hottest first, as the table lists them. */
const ROWS: [string, number, number][] = [
  ["F0V", 7220, 0.86],
  ["F1V", 7020, 0.79],
  ["F2V", 6820, 0.71],
  ["F3V", 6750, 0.67],
  ["F4V", 6670, 0.62],
  ["F5V", 6550, 0.56],
  ["F6V", 6350, 0.43],
  ["F7V", 6280, 0.39],
  ["F8V", 6180, 0.29],
  ["F9V", 6050, 0.22],
  ["F9.5V", 5990, 0.18],
  ["G0V", 5930, 0.13],
  ["G1V", 5860, 0.08],
  ["G2V", 5770, 0.01],
  ["G3V", 5720, -0.01],
  ["G4V", 5680, -0.04],
  ["G5V", 5660, -0.05],
  ["G6V", 5600, -0.1],
  ["G7V", 5550, -0.13],
  ["G8V", 5480, -0.17],
  ["G9V", 5380, -0.26],
  ["K0V", 5270, -0.34],
  ["K1V", 5170, -0.39],
  ["K2V", 5100, -0.43],
  ["K3V", 4830, -0.55],
  ["K4V", 4600, -0.69],
  ["K5V", 4440, -0.76],
  ["K6V", 4300, -0.86],
  ["K7V", 4100, -1.0],
  ["K8V", 3990, -1.06],
  ["K9V", 3930, -1.1],
  ["M0V", 3850, -1.16],
  ["M0.5V", 3770, -1.27],
  ["M1V", 3660, -1.39],
  ["M1.5V", 3620, -1.44],
  ["M2V", 3560, -1.54],
  ["M2.5V", 3470, -1.64],
  ["M3V", 3430, -1.79],
  ["M3.5V", 3270, -2.03],
  ["M4V", 3210, -2.14],
  ["M4.5V", 3110, -2.4],
  ["M5V", 3060, -2.52],
  ["M5.5V", 2930, -2.79],
  ["M6V", 2810, -2.98],
  ["M6.5V", 2740, -3.1],
  ["M7V", 2680, -3.19],
  ["M7.5V", 2630, -3.24],
  ["M8V", 2570, -3.28],
  ["M8.5V", 2420, -3.47],
  ["M9V", 2380, -3.52],
  ["M9.5V", 2350, -3.57],
];

const [LOWEST, HIGHEST] = KOPPARAPU_2014.temperatureRange;

/**
 * The main-sequence stars a reader can put in a host's place, hottest first: the rows whose
 * temperature the habitable-zone model covers (F1 V to M7.5 V), so none is clamped.
 */
export const MAIN_SEQUENCE: readonly MainSequenceStar[] = ROWS.filter(
  ([, t]) => t >= LOWEST && t <= HIGHEST,
).map(([type, temperature, logLuminosity]) => ({ type, temperature, logLuminosity }));

/** Every row of the table, F0 V to M9.5 V, hottest first: the habitable zone chart's spectral classes. */
export const MAIN_SEQUENCE_TABLE: readonly MainSequenceStar[] = ROWS.map(
  ([type, temperature, logLuminosity]) => ({ type, temperature, logLuminosity }),
);

/** The row a URL's `star` names ("K5V", any case, spaces aside), or null. */
export function mainSequenceStar(type: string | undefined): MainSequenceStar | null {
  if (!type) return null;
  const key = type.replace(/\s+/g, "").toUpperCase();
  return MAIN_SEQUENCE.find((s) => s.type.toUpperCase() === key) ?? null;
}

/** A type as it reads in prose, "K5 V". */
export function spectralTypeLabel(type: string) {
  return type.replace(/V$/, " V");
}
