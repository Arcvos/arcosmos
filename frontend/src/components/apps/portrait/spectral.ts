// Reading MK spectral types, and the color a star of a given temperature shows. Everything
// here feeds an illustration: a temperature estimated from a spectral type sets a color on
// screen and is never printed as a measurement.
import { MODEL_COLORS } from "./model-colors";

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
    // Metal indices (Fe-0.5) first: the ranges' pattern would take the -0.5 and leave the Fe.
    .replace(new RegExp(`Fe[-+]?${NUMBER}`, "g"), "")
    // Ranges and alternatives (G8/K0V, M1-M2Ia), and Am notation.
    .replace(new RegExp(`[-/][${LETTERS}]?${NUMBER}`, "g"), "")
    .replace(new RegExp(`[khm][OBAFGKM]${NUMBER}`, "g"), "");
  const size = brownDwarf ? "brown_dwarf" : (luminosity(rest) ?? prefix);
  // Lower-case letters are flags (e for emission), but the e of pec, He (He-wk) or a bare Fe
  // isn't one: K1.5IIIFe-0.5 and A0Vpec have no emission lines.
  const flags = rest.replace(/var|pec|He|Fe/g, "").replace(/[^a-z]/g, "");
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
 * Giants' temperatures (K) by type, from van Belle et al. 2021 (ApJ 922, 163), measured for
 * 191 giants with the Palomar Testbed Interferometer. Table 8 fits a straight line to each
 * range of types; these are the points where the lines join, at the values Table 7 gives
 * those types, so its other rows fall between them (K1.5 III, 4487 K). Two lines meet at K1
 * 52 K apart, and Table 7 gives K1 III the first one's 4639 K. The paper counts types with
 * M0 straight after K5 (K0 = 60, M0 = 66), so its line from K4 to M5.5 bends here at K5 and
 * M0. The last fit is flat from M6 to M8 III.
 */
const GIANT_ANCHORS: [number, number][] = [
  [41, 5166], // G1 III
  [51, 4639], // K1 III
  [51.25, 4537], // K1.25 III
  [54, 3988], // K4 III
  [55, 3902], // K5 III
  [60, 3816], // M0 III
  [65.5, 3343], // M5.5 III
  [66, 3134], // M6 III
  [68, 3134], // M8 III
];

/**
 * Red supergiants' temperatures (K) by type, from Levesque et al. 2005 (ApJ 628, 973),
 * Table 5: the mean of each type's MARCS model fits, for 74 Galactic K and M supergiants. A
 * row that spans types (K2-3) holds across them; K5-M0 is put at K5. The paper gives the M
 * types to about 50 K and the early and mid K types to about 100 K. Before K1 the giants'
 * values stand in, G1 III to K0 III from van Belle et al.'s Table 7: no scale here measures
 * G supergiants, and the main sequence's would be hotter still.
 */
const SUPERGIANT_ANCHORS: [number, number][] = [
  [41, 5166], // G1 III
  [50, 4692], // K0 III
  [51, 4100], // K1-1.5 I
  [51.5, 4100],
  [52, 4015], // K2-3 I
  [53, 4015],
  [55, 3840], // K5-M0 I
  [60, 3790], // M0 I
  [61, 3745], // M1 I
  [61.5, 3710], // M1.5 I
  [62, 3660], // M2 I
  [62.5, 3615], // M2.5 I
  [63, 3605], // M3 I
  [63.5, 3550], // M3.5 I
  [64, 3535], // M4-4.5 I
  [64.5, 3535],
  [65, 3450], // M5 I
];

/** The temperature at `position` along `anchors`, linear between them and held at their ends. */
function along(anchors: [number, number][], position: number): number {
  if (position <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [x1, t1] = anchors[i];
    if (position <= x1) {
      const [x0, t0] = anchors[i - 1];
      return t0 + ((position - x0) / (x1 - x0)) * (t1 - t0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/**
 * A typical temperature for a spectral component, for its color on screen, by its class
 * and the size it's drawn at (`size`, its own luminosity class unless the portrait read one
 * from its SIMBAD types). A giant runs cooler than a dwarf of its type: K1.5 III is about
 * 4,500 K, K1.5 V about 5,000 K.
 *
 * - Dwarfs, subgiants and stars with no luminosity class take main-sequence values.
 * - Giants and bright giants take van Belle et al. 2021's, G1 to M8 III.
 * - Supergiants and hypergiants take Levesque et al. 2005's, K1 to M5 I.
 * - Before an evolved star's scale begins they take main-sequence values too (a B
 *   supergiant, a G0 giant), and past its cool end the end's value.
 * - White dwarfs use their temperature index, and Wolf-Rayet and carbon stars a
 *   representative value.
 */
export function typicalTemperature(c: SpectralComponent, size: SizeClass | null = c.size): number {
  if (c.letter === "D") return c.temperatureIndex ? 50400 / c.temperatureIndex : 12000;
  if (c.letter === "W") return 70000;
  // LBVs swing between about 30,000 K at rest and 8,000 K in outburst.
  if (c.letter === "LBV") return 15000;
  if (c.letter === "C" || c.letter === "S") return 3000;
  const position = LETTERS.indexOf(c.letter) * 10 + (c.subclass ?? 5);
  const evolved =
    size === "giant" || size === "bright_giant"
      ? GIANT_ANCHORS
      : size === "supergiant" || size === "hypergiant"
        ? SUPERGIANT_ANCHORS
        : null;
  return evolved && position >= evolved[0][0] ? along(evolved, position) : along(ANCHORS, position);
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

// --- Stars' own spectra ----------------------------------------------------------------
//
// A star isn't a blackbody: metal lines and molecular bands dim a cool star's blue and green,
// so a K or M star looks a deeper orange than a blackbody at its temperature, and deeper the
// lower its surface gravity, since the bands strengthen in a thinner atmosphere. So a star is
// colored from model spectra (model-colors.ts, built by frontend/scripts/build-star-colors.py
// from PHOENIX-ACES), for a dwarf, a giant or a supergiant. At 3,690 K, Betelgeuse's
// temperature, a supergiant's model has B-V 1.70, as Betelgeuse dereddened has 1.71; a
// blackbody's is 1.28.

/** Which of the model spectra's kinds a size is drawn from, by its surface gravity. */
function modelKind(size: SizeClass | null): "dwarf" | "giant" | "supergiant" {
  if (size === "giant" || size === "bright_giant") return "giant";
  if (size === "supergiant" || size === "hypergiant") return "supergiant";
  return "dwarf";
}

/**
 * Real M giants' colors, green and blue against red, from their Gaia DR3 XP spectra through
 * the CIE 1931 functions (as model-colors.ts takes the models'): the median of each type's
 * Hipparcos giants within 250 pc (parallax over 4 mas at 5 sigma), by SIMBAD's spectral
 * type, measured on 2026-12-14 by frontend/scripts/measure-xp-colors.py. Each sits at its
 * type's temperature on the giants' scale. At the same B-V, a K or early M giant's spectrum
 * and its model differ by at most 0.03 in green, so the two join.
 *
 * Their color barely changes from M0 to M5 (the medians agree within 0.04), then deepens at
 * M6: TiO's bands, which strengthen as a giant cools, take its red light as well as its
 * green. The models instead turn back toward yellow below about 3,600 K (a giant's model at
 * 3,300 K is as pale as one at 4,300 K), so the coolest giants and supergiants are colored
 * from these (starColor).
 */
const M_GIANTS: { subclass: number; green: number; blue: number; stars: number }[] = [
  { subclass: 0, green: 0.577, blue: 0.256, stars: 52 },
  { subclass: 1, green: 0.577, blue: 0.244, stars: 43 },
  { subclass: 2, green: 0.583, blue: 0.242, stars: 52 },
  { subclass: 3, green: 0.592, blue: 0.242, stars: 33 },
  { subclass: 4, green: 0.609, blue: 0.249, stars: 32 },
  { subclass: 5, green: 0.58, blue: 0.243, stars: 13 },
  { subclass: 6, green: 0.466, blue: 0.184, stars: 9 },
];

/** The M giants' colors as [temperature, green, blue], coolest first. */
const M_GIANT_COLORS = M_GIANTS.map(
  ({ subclass, green, blue }) => [along(GIANT_ANCHORS, 60 + subclass), green, blue] as const,
).reverse();

/**
 * The least value `anchors` reach between `from` and `to`, linear between them and held
 * past either end: so a color read from it never pales on the way, where its measured
 * medians wobble within their scatter.
 */
function leastBetween(anchors: [number, number][], from: number, to: number): number {
  const [lo, hi] = from < to ? [from, to] : [to, from];
  const inside = anchors.filter(([x]) => x > lo && x < hi).map(([, v]) => v);
  return Math.min(along(anchors, from), along(anchors, to), ...inside);
}

/**
 * How much deeper real M giants are at `kelvin` than at the warmer `from`, channel by
 * channel (red 1): the palest color they reach between the two over their color at `from`,
 * so a cooler giant is never drawn paler than a warmer one. From M0 to M5 the medians
 * differ only within their scatter.
 */
function mGiantDeepening(kelvin: number, from: number): [number, number, number] {
  const [green, blue] = [1, 2].map((k) => {
    const anchors = M_GIANT_COLORS.map((row) => [row[0], row[k]] as [number, number]);
    return leastBetween(anchors, kelvin, from) / along(anchors, from);
  });
  return [1, green, blue];
}

/**
 * The color of a star at `kelvin` of the given size, as linear sRGB with the brightest
 * channel 1: its model spectrum's, linear between the table's temperatures.
 * - Hotter than the table (12,000 K), the blackbody's color, shifted as the table's hottest
 *   model is shifted from the blackbody at its temperature, so the two meet.
 * - A giant or supergiant cooler than its kind's reddest model (about 3,600 K, the turn of
 *   its B-V curve) keeps that model's color, deepened as real M giants deepen from that
 *   temperature to this one (M_GIANTS, mGiantDeepening), channel by channel: so it goes on
 *   reddening as it cools, where the models turn back toward yellow. Supergiants take the
 *   giants' deepening: no catalog measures enough cool supergiants for their own.
 * - Cooler than the table (2,300 K), a mix of its coolest color and the blackbody, all
 *   blackbody by 1,667 K, where blackbodyColor turns to brown dwarfs' colors.
 * A size the table has no kind for (a subgiant, a white dwarf) takes the dwarfs': a dwarf's
 * color hardly changes with its gravity.
 */
export function starColor(kelvin: number, size: SizeClass | null): [number, number, number] {
  const { temperatures } = MODEL_COLORS;
  const kind = modelKind(size);
  const rows = MODEL_COLORS[kind];
  const coolest = temperatures[0];
  const hottest = temperatures[temperatures.length - 1];
  if (kelvin >= hottest) {
    const top = rows[rows.length - 1];
    const blackbody = blackbodyColor(hottest);
    return normalized(blackbodyColor(kelvin).map((c, i) => (c * top[i]) / blackbody[i]));
  }
  const turn = kind === "dwarf" ? null : (BV_BRANCHES[kind].temperatures.at(-1) ?? null);
  const model = (k: number) => {
    const i = temperatures.findIndex((t) => t > k) - 1;
    const t = (k - temperatures[i]) / (temperatures[i + 1] - temperatures[i]);
    return normalized(mix([...rows[i]], [...rows[i + 1]], t));
  };
  const at = (k: number): [number, number, number] => {
    if (turn === null || k >= turn) return model(k);
    const deeper = mGiantDeepening(k, turn);
    return normalized(model(turn).map((c, i) => c * deeper[i]));
  };
  if (kelvin < coolest) {
    const t = Math.min(Math.max((kelvin - 1667) / (coolest - 1667), 0), 1);
    return mix(blackbodyColor(kelvin), at(coolest), t);
  }
  return at(kelvin);
}

/**
 * Each kind's B-V on the hot side of its curve, hottest first, as B-V rises while the models
 * cool, down to where it stops rising: below about 3,700 K molecular bands flatten B-V and
 * turn it back, so a B-V there belongs to more than one temperature.
 */
const BV_BRANCHES = Object.fromEntries(
  (["dwarf", "giant", "supergiant"] as const).map((kind) => {
    const bv = MODEL_COLORS.bv[kind];
    let i = bv.length - 1;
    while (i > 0 && bv[i - 1] > bv[i]) i--;
    return [
      kind,
      { temperatures: MODEL_COLORS.temperatures.slice(i).reverse(), bv: bv.slice(i).reverse() },
    ];
  }),
) as Record<ReturnType<typeof modelKind>, { temperatures: number[]; bv: number[] }>;

/**
 * The temperature at which a star of the given size's model spectrum has the B-V `bv`,
 * linear between the table's temperatures, so a star drawn at it shows its measured B-V.
 * Null where the models can't say: a B-V bluer than the hottest model's, or redder than the
 * hot side of the curve reaches. A star whose type puts it cooler than that side's coolest
 * (`typical`) belongs on the other side, and gets null too.
 */
export function colorTemperature(
  bv: number,
  size: SizeClass | null,
  typical: number | null = null,
): number | null {
  const branch = BV_BRANCHES[modelKind(size)];
  const last = branch.bv.length - 1;
  if (typical !== null && typical < branch.temperatures[last]) return null;
  if (bv < branch.bv[0] || bv > branch.bv[last]) return null;
  const j = branch.bv.findIndex((v) => v >= bv);
  if (j === 0) return branch.temperatures[0];
  const t = (bv - branch.bv[j - 1]) / (branch.bv[j] - branch.bv[j - 1]);
  return branch.temperatures[j - 1] + t * (branch.temperatures[j] - branch.temperatures[j - 1]);
}

/** A color scaled so its brightest channel is 1. */
function normalized(color: number[]): [number, number, number] {
  const top = Math.max(...color);
  return [color[0] / top, color[1] / top, color[2] / top];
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
// Crimson Star", has a B-V of about 4 against Betelgeuse's 1.5.
// - A carbon star is colored by its Gaia BP - RP (carbonColor), as real carbon stars'
//   spectra of that BP - RP look, or without one by its class's spectra.
// - An S or late M star is colored from its own measured B-V and V-I (photometricColor), or
//   without them from its class's.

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
 * Carbon stars' colors by their Gaia BP - RP, as [BP - RP, green, blue] with red 1: the
 * median of each 0.25 mag bin (of at least 5 stars) of the 263 Hipparcos carbon stars with a
 * Gaia DR3 XP spectrum, through the CIE 1931 functions (as model-colors.ts takes the
 * models'), measured on 2026-12-14 by frontend/scripts/measure-xp-colors.py. BP - RP is each
 * spectrum's own through Gaia DR3's passbands, within 0.01 of the archive's (the median of
 * 68 stars). Two thirds of a bin's stars lie within about 0.03 of its green; its reddest
 * bin holds 5.
 *
 * Hipparcos's colors can't give a carbon star its color. Its B-V for many of them is a
 * placeholder (error 0.51, equal to the V-I), and from three bands photometricColor can't
 * see that a carbon star's light rises steeply past 600 nm: it drew R Lep's (2.7, 2.7) with a
 * green of 0.43, where R Lep's spectrum gives 0.10.
 */
const CARBON_BY_BP_RP: [number, number, number][] = [
  [1.125, 0.768, 0.516],
  [1.375, 0.713, 0.397],
  [1.625, 0.598, 0.227],
  [1.875, 0.565, 0.251],
  [2.125, 0.492, 0.145],
  [2.375, 0.397, 0.06],
  [2.625, 0.346, 0.022],
  [2.875, 0.296, 0],
  [3.125, 0.249, 0],
  [3.375, 0.188, 0],
  [3.875, 0.113, 0],
];

/**
 * A carbon star's color from its Gaia BP - RP, as linear sRGB with red 1: as real carbon
 * stars' spectra of that BP - RP look (CARBON_BY_BP_RP), linear between them, held past
 * either end, and never paler than a bluer BP - RP's. R Lep's 3.31 gives a green of 0.20, a
 * deep red-orange; its own spectrum, redder than most of its BP - RP, gives 0.10.
 */
export function carbonColor(bpRp: number): [number, number, number] {
  const [green, blue] = [1, 2].map((k) =>
    leastBetween(
      CARBON_BY_BP_RP.map((row) => [row[0], row[k]] as [number, number]),
      CARBON_BY_BP_RP[0][0],
      bpRp,
    ),
  );
  return [1, green, blue];
}

/**
 * A class's color, for a star of it with no measured colors (linear sRGB, red 1), and what
 * it was measured from.
 * - Carbon stars: the median color of the class's Hipparcos stars' Gaia DR3 XP spectra
 *   (CARBON_BY_BP_RP), 139 cool (C-N, N, C4 to C9) and 124 warm (C-R, C-J, C-H, C0 to C3),
 *   measured on 2026-12-14. They're split because the warm ones are about as red as an M
 *   giant, the cool ones far redder.
 * - S and late M stars: photometricColor of the median B-V and V-I of the Hipparcos stars of
 *   the class within 1 kpc (parallax over 1 mas, so little dust), by SIMBAD's spectral type,
 *   measured on 2026-12-01: 33 S stars and 94 of M7 and later. A late M star's B-V is bluer
 *   than an early M star's (1.29 against 1.63) because TiO dims V more than B; its V-I, 4.26,
 *   carries the red.
 */
export const CLASS_COLORS: Record<
  MolecularClass,
  { color: [number, number, number]; label: string; source: string }
> = {
  carbon: { color: [1, 0.299, 0], label: "cool carbon stars", source: "Gaia DR3 spectra" },
  warm_carbon: {
    color: [1, 0.59, 0.269],
    label: "warm carbon stars",
    source: "Gaia DR3 spectra",
  },
  S: { color: photometricColor(1.74, 2.63), label: "S stars", source: "Hipparcos medians" },
  late_M: {
    color: photometricColor(1.29, 4.26),
    label: "M7 and later stars",
    source: "Hipparcos medians",
  },
};

/** Whether a molecular class is a carbon star's, colored by its Gaia BP - RP. */
export function isCarbon(c: MolecularClass | null): boolean {
  return c === "carbon" || c === "warm_carbon";
}

/** A darker shade of a color, for the lanes between convection cells. */
export function deeperShade(color: [number, number, number]): [number, number, number] {
  return color.map((c) => c ** 3) as [number, number, number];
}

/**
 * The color of the dark lanes between a star's convection cells, where cooler gas sinks,
 * as linear sRGB with the brightest channel 1. A cool star's are its own kind's color at two
 * thirds of its temperature, so redder. Above about 9,000 K a star's color barely changes,
 * and two thirds of the temperature would be paler, not deeper, so a hot star's lanes are a
 * deeper shade of its own color instead (deeperShade). The coolest stars' lanes are too: below
 * the reddest point of its kind's model colors (about 3,600 K) the colors turn back toward
 * blue, so two thirds of a red supergiant's temperature would be paler than the star. Past
 * that point the lanes become its own color squared.
 */
export function laneColor(kelvin: number, size: SizeClass | null): [number, number, number] {
  const own = starColor(kelvin, size);
  const deeper = deeperShade(own);
  const reddest = BV_BRANCHES[modelKind(size)].temperatures.at(-1) ?? 0;
  const cool = kelvin * (2 / 3);
  const past = Math.min(Math.max((reddest - cool) / (0.25 * reddest), 0), 1);
  const cooler = mix(
    starColor(Math.max(cool, reddest), size),
    own.map((c) => c * c) as [number, number, number],
    past * past * (3 - 2 * past),
  );
  const t = Math.min(Math.max((kelvin - 6000) / 3000, 0), 1);
  return mix(cooler, deeper, t * t * (3 - 2 * t));
}

/**
 * A color as the portrait draws it: the star's color deepened a little, since a pale orange
 * on a screen doesn't read as the red dwarf it is. The hue order is unchanged.
 */
export function displayColor(color: [number, number, number]): [number, number, number] {
  return [color[0] ** 1.35, color[1] ** 1.35, color[2] ** 1.35];
}

function mix(a: [number, number, number], b: [number, number, number], t: number) {
  return a.map((v, i) => v + (b[i] - v) * t) as [number, number, number];
}
