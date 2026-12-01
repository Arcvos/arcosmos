// Reading MK spectral types, and the color a star of a given temperature shows. Everything
// here feeds an illustration: a temperature estimated from a spectral type sets a color on
// screen and is never printed as a measurement.

/** How big a star is drawn, from its luminosity class or SIMBAD type. Not to scale. */
export type SizeClass =
  | "white_dwarf"
  | "brown_dwarf"
  | "subdwarf"
  | "dwarf"
  | "subgiant"
  | "giant"
  | "bright_giant"
  | "supergiant"
  | "hypergiant"
  | "wolf_rayet";

/** One star read from a spectral type: `G2V`, `M5.5Ve`, `DA1.9`. */
export interface SpectralComponent {
  /**
   * The temperature class: O to M, L, T, Y; `D` for a white dwarf, `W` Wolf-Rayet, `C` a carbon
   * star, `S` an S star, `LBV` a luminous blue variable.
   */
  letter: string;
  subclass: number | null;
  size: SizeClass | null;
  /** Emission lines (`e`), which in a cool dwarf mark flares. */
  emission: boolean;
  /** For a white dwarf, its temperature index: DA1.9 is about 50,400 / 1.9 K. */
  temperatureIndex: number | null;
  /**
   * For a carbon star, cool (C-N, the old N, C4 to C9) or warm (C-R, the old R, C0 to C3,
   * and C-J, C-H or a bare C): the warm ones are no redder than orange giants.
   */
  carbon?: "cool" | "warm";
}

const LETTERS = "OBAFGKMLTY";
const NUMBER = String.raw`\d+(?:\.\d+)?`;

const LUMINOSITY: [RegExp, SizeClass][] = [
  [/^(?:0|Ia\+)/, "hypergiant"],
  [/^(?:Iab|Ia|Ib|I(?![IV]))/, "supergiant"],
  [/^III/, "giant"],
  [/^II/, "bright_giant"],
  [/^IV/, "subgiant"],
  [/^VI/, "subdwarf"],
  [/^V/, "dwarf"],
];

/** The first luminosity class in what follows the temperature class, if any. */
function luminosity(rest: string): SizeClass | null {
  for (let i = 0; i < rest.length; i++) {
    if (!"0IV".includes(rest[i])) continue;
    for (const [pattern, size] of LUMINOSITY) if (pattern.test(rest.slice(i))) return size;
  }
  return null;
}

/** One component of a spectral type, or null when it isn't a stellar type (`SNIa`, `?`). */
function parseComponent(raw: string): SpectralComponent | null {
  let text = raw.replace(/\s+/g, "");
  // Transients' types aren't a star's: supernovae (SNIa, SLSN-I), tidal disruption events,
  // luminous red novae.
  if (!text || /^(?:SN|SLSN|TDE|LRN)/.test(text)) return null;

  // Labels SIMBAD uses in place of an MK type. LBV must come before the L class: it is a
  // luminous blue variable, not an L dwarf. O-rich is an oxygen-rich cool giant, not an O star.
  if (text.includes("LBV")) {
    return {
      letter: "LBV",
      subclass: null,
      size: "hypergiant",
      emission: true,
      temperatureIndex: null,
    };
  }
  if (text.startsWith("O-rich")) {
    return { letter: "M", subclass: null, size: "giant", emission: false, temperatureIndex: null };
  }

  // White dwarfs: D, then the spectral features (A, B, O, Q, Z, C, X), then the index.
  const dwarf = new RegExp(`^D[ABOQZCX]*(${NUMBER})?`).exec(text);
  if (dwarf) {
    const index = dwarf[1] ? Number(dwarf[1]) : null;
    return {
      letter: "D",
      subclass: null,
      size: "white_dwarf",
      emission: false,
      temperatureIndex: index,
    };
  }
  if (/^W[NCOR]?\d*/.test(text) && !/^W[A-Z]?[a-z]/.test(text)) {
    return {
      letter: "W",
      subclass: null,
      size: "wolf_rayet",
      emission: true,
      temperatureIndex: null,
    };
  }
  // Carbon stars (C7,6e, C-N5, and the old classes R and N), then S stars and their
  // intermediates (S4,7e, MS3, SC): cool giants with molecular bands of their own.
  if (/^(?:C(?:[-\d,.]|$)|R\d|N\d)/.test(text)) {
    return {
      letter: "C",
      subclass: null,
      size: "giant",
      emission: false,
      temperatureIndex: null,
      carbon: /^(?:C-N|N\d|C[4-9])/.test(text) ? "cool" : "warm",
    };
  }
  if (/^(?:S\d|S$|SC|MS\d)/.test(text)) {
    return { letter: "S", subclass: null, size: "giant", emission: false, temperatureIndex: null };
  }

  // Prefixes: sd (subdwarf), d (dwarf), g (giant), c (supergiant), as in sdB or dM4.
  let prefix: SizeClass | null = null;
  const lead = /^(esd|usd|sd|d|g|c)(?=[OBAFGKMLTY])/.exec(text);
  if (lead) {
    prefix = {
      esd: "subdwarf",
      usd: "subdwarf",
      sd: "subdwarf",
      d: "dwarf",
      g: "giant",
      c: "supergiant",
    }[lead[1]] as SizeClass;
    text = text.slice(lead[1].length);
  }
  // Am stars, kA6hA5mF0: the hydrogen-line type (h) is the temperature class.
  const am = new RegExp(`h([OBAFGKM])(${NUMBER})?`).exec(text);
  const main = am ? am : new RegExp(`^([${LETTERS}])(${NUMBER})?`).exec(text);
  if (!main) return null;

  const letter = main[1];
  const subclass = main[2] ? Number(main[2]) : null;
  const brownDwarf = letter === "L" || letter === "T" || letter === "Y";
  // A brown dwarf's class stands alone or with a number, as in L, L7.5, T: or L/T. Followed by
  // other letters it is some other label, so nothing is read from it.
  if (brownDwarf && subclass === null && !/^[LTY](?:$|[:?/+(]|pec)/.test(text)) return null;
  const rest = text
    .slice(am ? text.indexOf(am[0]) + am[0].length : main[0].length)
    // Ranges and alternatives (G8/K0V, M1-M2Ia), Am notation and metal indices.
    .replace(new RegExp(`[-/][${LETTERS}]?${NUMBER}`, "g"), "")
    .replace(new RegExp(`[khm][OBAFGKM]${NUMBER}`, "g"), "")
    .replace(new RegExp(`Fe[-+]?${NUMBER}`, "g"), "");
  const size = brownDwarf ? "brown_dwarf" : (luminosity(rest) ?? prefix);
  const flags = rest.replace(/var/g, "").replace(/[^a-z]/g, "");
  return { letter, subclass, size, emission: flags.includes("e"), temperatureIndex: null };
}

/**
 * The stars a spectral type describes: one, or two for a composite type such as
 * `G2V+K1V` (a third or later component is left out). A trailing `+`, as in `M3+`, means
 * "or later" and doesn't start a component.
 */
export function parseSpectralType(text: string): SpectralComponent[] {
  return text
    .split(/\+(?=\s*(?:esd|usd|sd|d|g|c)?[OBAFGKMLTYDWC])/)
    .flatMap((part) => parseComponent(part) ?? [])
    .slice(0, 2);
}

/** Typical main-sequence temperatures (K) at points along the class sequence, 10 per class. */
const ANCHORS: [number, number][] = [
  [3, 44900],
  [5, 41400],
  [7, 36500],
  [9, 31900],
  [10, 31400],
  [12, 20600],
  [15, 15700],
  [18, 12500],
  [20, 9700],
  [25, 8180],
  [30, 7220],
  [35, 6510],
  [40, 5920],
  [42, 5770],
  [45, 5660],
  [50, 5280],
  [55, 4440],
  [60, 3850],
  [62, 3560],
  [65, 3060],
  [67, 2650],
  [69, 2400],
  [70, 2250],
  [75, 1700],
  [80, 1300],
  [85, 1050],
  [88, 700],
  [90, 450],
  [95, 350],
];

/**
 * A typical temperature for a spectral component, for its color on screen. Classes O to Y
 * use main-sequence values (giants of the same class run a little cooler), white dwarfs
 * their temperature index, and Wolf-Rayet and carbon stars a representative value.
 */
export function typicalTemperature(c: SpectralComponent): number {
  if (c.letter === "D") return c.temperatureIndex ? 50400 / c.temperatureIndex : 12000;
  if (c.letter === "W") return 70000;
  // LBVs swing between about 30,000 K at rest and 8,000 K in outburst.
  if (c.letter === "LBV") return 15000;
  if (c.letter === "C" || c.letter === "S") return 3000;
  const position = LETTERS.indexOf(c.letter) * 10 + (c.subclass ?? 5);
  if (position <= ANCHORS[0][0]) return ANCHORS[0][1];
  for (let i = 1; i < ANCHORS.length; i++) {
    const [x1, t1] = ANCHORS[i];
    if (position <= x1) {
      const [x0, t0] = ANCHORS[i - 1];
      return t0 + ((position - x0) / (x1 - x0)) * (t1 - t0);
    }
  }
  return ANCHORS[ANCHORS.length - 1][1];
}

/**
 * The color of a blackbody at `kelvin`, as linear sRGB scaled so its brightest channel is
 * 1. It follows the Planckian locus (Kang et al. 2002, valid 1,667 to 25,000 K) to CIE xy,
 * then converts to sRGB. Brown dwarfs, cooler than the fit, are colored by their
 * molecular absorption instead: deep red for L, magenta for T.
 */
export function blackbodyColor(kelvin: number): [number, number, number] {
  if (kelvin < 1667) {
    const t = Math.min(Math.max((kelvin - 400) / 1267, 0), 1);
    return mix([0.42, 0.16, 0.5], [1, 0.32, 0.14], t);
  }
  const T = Math.min(kelvin, 25000);
  const x =
    T <= 4000
      ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991
      : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
  const y =
    T <= 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
      : T <= 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  return xyzColor(x / y, 1, (1 - x - y) / y);
}

/** CIE XYZ as linear sRGB, negative channels clipped and the brightest scaled to 1. */
function xyzColor(X: number, Y: number, Z: number): [number, number, number] {
  const rgb: [number, number, number] = [
    Math.max(0, 3.2406 * X - 1.5372 * Y - 0.4986 * Z),
    Math.max(0, -0.9689 * X + 1.8758 * Y + 0.0415 * Z),
    Math.max(0, 0.0557 * X - 0.204 * Y + 1.057 * Z),
  ];
  const top = Math.max(...rgb);
  return [rgb[0] / top, rgb[1] / top, rgb[2] / top];
}

// --- Stars that aren't blackbodies ----------------------------------------------------
//
// Carbon stars, S stars and the coolest M stars (M7 and later) are colored by molecules in
// their atmospheres: C2 and CN in a carbon star, ZrO and TiO in an S star, TiO and VO in a
// late M star absorb much of their blue and green light. They look far redder than any
// blackbody: on screen a blackbody stays orange down to 2,000 K, while R Lep, "Hind's
// Crimson Star", has B-V 2.7 against Betelgeuse's 1.5. Such a star is colored from its
// own measured colors (photometricColor), or without them from its class's.

/** Johnson B and V and Cousins I: effective wavelength (nm), and the flux f_lambda of a star of
 * magnitude zero (1e-11 erg s^-1 cm^-2 A^-1). Bessell, Castelli & Plez 1998, A&A 333, 231. */
const BANDS = {
  B: { nm: 438, zero: 632 },
  V: { nm: 545, zero: 363.1 },
  I: { nm: 798, zero: 112.6 },
};

/** A Gaussian with a different width on each side of its peak. */
function lobe(nm: number, peak: number, below: number, above: number) {
  const t = (nm - peak) / (nm < peak ? below : above);
  return Math.exp(-0.5 * t * t);
}

/** The CIE 1931 2-degree color matching functions, as Wyman, Sloan & Shirley's (2013, JCGT
 * 2(2), 1) multi-lobe fit. */
function matching(nm: number): [number, number, number] {
  return [
    1.056 * lobe(nm, 599.8, 37.9, 31.0) +
      0.362 * lobe(nm, 442.0, 16.0, 26.7) -
      0.065 * lobe(nm, 501.1, 20.4, 26.2),
    0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1),
    1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8),
  ];
}

/**
 * The color a star shows, from its measured B-V and V-I, as linear sRGB with its brightest
 * channel 1. The two colors give its flux at the three bands' wavelengths (Johnson B and V,
 * Cousins I, as Hipparcos publishes them); its visible spectrum is taken to run smoothly
 * between them (linear in log flux, and on past B with B to V's slope), and is seen through
 * the CIE color matching functions. Molecular bands are inside the colors, not resolved.
 * For a blackbody's own colors it gives the blackbody's color, each linear channel within 0.07
 * from 2,500 to 10,000 K (the error is largest at the cool end).
 */
export function photometricColor(bv: number, vi: number): [number, number, number] {
  const lnB = Math.log((BANDS.B.zero / BANDS.V.zero) * 10 ** (-0.4 * bv));
  const lnI = Math.log((BANDS.I.zero / BANDS.V.zero) * 10 ** (0.4 * vi));
  const flux = (nm: number) =>
    Math.exp(
      nm <= BANDS.V.nm
        ? (lnB * (BANDS.V.nm - nm)) / (BANDS.V.nm - BANDS.B.nm)
        : (lnI * (nm - BANDS.V.nm)) / (BANDS.I.nm - BANDS.V.nm),
    );
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let nm = 380; nm <= 780; nm += 5) {
    const f = flux(nm);
    const [x, y, z] = matching(nm);
    X += f * x;
    Y += f * y;
    Z += f * z;
  }
  return xyzColor(X / Y, 1, Z / Y);
}

/** The classes colored by their molecular bands rather than their temperature. */
export type MolecularClass = "carbon" | "warm_carbon" | "S" | "late_M";

/** A star's molecular class, if its spectrum is dominated by molecular bands. */
export function molecularClass(c: SpectralComponent | null): MolecularClass | null {
  if (c?.letter === "C") return c.carbon === "cool" ? "carbon" : "warm_carbon";
  if (c?.letter === "S") return "S";
  if (c?.letter === "M" && c.subclass !== null && c.subclass >= 7) return "late_M";
  return null;
}

/**
 * A class's color, for a star of it with no measured colors: the median B-V and V-I of the
 * Hipparcos stars of the class within 1 kpc (parallax over 1 mas, so little dust), by
 * SIMBAD's spectral type, measured on 2026-12-01: 91 cool carbon stars (C-N, N, C4 to C9),
 * 89 warm ones (36 C-R and 53 C-J, C-H or bare C, whose medians agree), 33 S stars and 94
 * of M7 and later.
 * - Carbon stars are split because their median together (2.10, 2.09) is barely redder
 *   than a 3,000 K blackbody: the warm ones are about as red as a K giant.
 * - A late M star's B-V is bluer than an early M star's (1.29 against 1.63) because TiO dims
 *   V more than B; its V-I, 4.26, carries the red.
 */
export const CLASS_COLORS: Record<MolecularClass, { bv: number; vi: number; label: string }> = {
  carbon: { bv: 2.5, vi: 2.57, label: "cool carbon stars" },
  warm_carbon: { bv: 1.32, vi: 1.29, label: "warm carbon stars" },
  S: { bv: 1.74, vi: 2.63, label: "S stars" },
  late_M: { bv: 1.29, vi: 4.26, label: "M7 and later stars" },
};

/** A darker shade of a color, for the lanes between convection cells. */
export function deeperShade(color: [number, number, number]): [number, number, number] {
  return color.map((c) => c ** 3) as [number, number, number];
}

/**
 * The color of the dark lanes between a star's convection cells, where cooler gas sinks,
 * as linear sRGB with the brightest channel 1. A cool star's are a blackbody's at two
 * thirds of its temperature, so redder. Above about 9,000 K a blackbody's color barely
 * changes, and two thirds of the temperature would be paler, not deeper, so a hot star's
 * lanes are a deeper shade of its own color instead.
 */
export function laneColor(kelvin: number): [number, number, number] {
  const cooler = blackbodyColor(kelvin * (2 / 3));
  const deeper = blackbodyColor(kelvin).map((c) => c ** 3) as [number, number, number];
  const t = Math.min(Math.max((kelvin - 6000) / 3000, 0), 1);
  return mix(cooler, deeper, t * t * (3 - 2 * t));
}

/**
 * A color as the portrait draws it: the blackbody color deepened a little, since a pale
 * orange on a screen doesn't read as the red dwarf it is. The hue order is unchanged.
 */
export function displayColor(color: [number, number, number]): [number, number, number] {
  return [color[0] ** 1.35, color[1] ** 1.35, color[2] ** 1.35];
}

function mix(a: [number, number, number], b: [number, number, number], t: number) {
  return a.map((v, i) => v + (b[i] - v) * t) as [number, number, number];
}
