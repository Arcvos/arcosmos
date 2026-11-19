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
   * The temperature class: O to M, L, T, Y; `D` for a white dwarf, `W` Wolf-Rayet, `C` carbon
   * or S star, `LBV` a luminous blue variable.
   */
  letter: string;
  subclass: number | null;
  size: SizeClass | null;
  /** Emission lines (`e`), which in a cool dwarf mark flares. */
  emission: boolean;
  /** For a white dwarf, its temperature index: DA1.9 is about 50,400 / 1.9 K. */
  temperatureIndex: number | null;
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
  if (/^(?:C(?:[-\d,.]|$)|R\d|N\d|S\d|S$|SC|MS\d)/.test(text)) {
    return { letter: "C", subclass: null, size: "giant", emission: false, temperatureIndex: null };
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
  if (c.letter === "C") return 3000;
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
  const X = x / y;
  const Z = (1 - x - y) / y;
  const rgb: [number, number, number] = [
    Math.max(0, 3.2406 * X - 1.5372 - 0.4986 * Z),
    Math.max(0, -0.9689 * X + 1.8758 + 0.0415 * Z),
    Math.max(0, 0.0557 * X - 0.204 + 1.057 * Z),
  ];
  const top = Math.max(...rgb);
  return [rgb[0] / top, rgb[1] / top, rgb[2] / top];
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
