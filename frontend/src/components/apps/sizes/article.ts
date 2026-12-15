// The words a comparison's page gives under the drawing, for the searches it answers ("how
// big is Antares compared to the Sun", "how many Earths fit in the Sun", "what if Betelgeuse
// replaced the Sun"): all worked out from the two radii the page draws and the objects they
// come from, so every pair gets its own, and none can disagree with the drawing.
//
// - The answer: how many times as wide, each body's diameter, how many of the smaller would
//   fit inside the larger.
// - A table of the same numbers with their uncertainties.
// - For a star wider than a tenth of an au, where its surface would reach in the Sun's place.
// - What each body is, in the object lookup's own sentences (lookup/summary.ts).
// - How each radius was found, how uncertain each input is, the other radii the catalogs
//   publish for it, and why published sizes of the largest stars differ.
//
// Numbers follow the site's rules: published values as published, computed ones rounded to
// their uncertainty, and without one to a few significant digits after "about".

import { ASTRONOMICAL_UNIT, NOMINAL_SOLAR_RADIUS } from "@arcosmos/astronomy";
import type { CatalogInfo, DerivedValue, Measurement, Reference } from "api/rpc";
import {
  catalogInProse,
  catalogShortName,
  formatPublished,
  formatUnit,
  groupThousands,
  oneSigma,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import { inProse, listInProse } from "#/components/apps/head-text";
import { distanceOf, summaryOf } from "#/components/apps/lookup/summary";
import type { Classification, ObjectData } from "#/components/apps/lookup/types";
import { isSun, portraitOf } from "#/components/apps/portrait/portrait";
import {
  SOLAR_RADIUS_KM,
  modelPipeline,
  radiusEvidence,
  radiusText,
  ratioAbout,
  ratioText,
  type Radius,
} from "./radius";

/** One side of a comparison both of whose sides can be drawn. */
export interface ArticleSide {
  object: ObjectData;
  catalogs: CatalogInfo[];
  radius: Radius;
  /** SIMBAD's types for it, which its portrait, and so its summary, is drawn from. */
  classifications: Classification[];
  /** Drawn as a star or as a planet. */
  body: "star" | "planet";
}

/** A row of the table: what it gives, then each side's value, in the order drawn. */
export interface ArticleRow {
  label: string;
  values: [string, string];
}

/** The article, in the order the page shows it. */
export interface ComparisonArticle {
  /** The search it answers: "How big is Antares compared to the Sun?" */
  question: string;
  /** The answer's sentences. */
  answer: string[];
  /** Its sentence on how many of the smaller fit in the larger, for the page's description. */
  volume: string | null;
  table: ArticleRow[];
  /** Where the larger's surface would reach in the Sun's place, for a star that large. */
  inPlace: { question: string; sentences: string[] } | null;
  /** What each body is, in the order drawn: the lookup's summary of it. */
  about: { side: 0 | 1; sentences: string[] }[];
  /** How each radius was found, a paragraph each, then why published sizes differ. */
  sources: string[];
}

/** The international mile, exactly, in km. */
const KM_PER_MILE = 1.609344;

/** Solar radii in an au, both the IAU's. */
export const SOLAR_RADII_PER_AU = ASTRONOMICAL_UNIT / NOMINAL_SOLAR_RADIUS;

/**
 * The planets' orbits: each one's mean distance from the Sun (its semi-major axis), in au,
 * at J2000. From JPL's Keplerian elements for approximate positions of the major planets
 * (Standish, Table 1).
 */
export const PLANET_ORBITS: PlanetOrbit[] = [
  { name: "Mercury", au: 0.38709927 },
  { name: "Venus", au: 0.72333566 },
  { name: "Earth", au: 1.00000261 },
  { name: "Mars", au: 1.52371034 },
  { name: "Jupiter", au: 5.202887 },
  { name: "Saturn", au: 9.53667594 },
  { name: "Uranus", au: 19.18916464 },
  { name: "Neptune", au: 30.06992276 },
];

/** A star this many au wide or more is placed in the Sun's place. */
const IN_PLACE_MIN_AU = 0.1;

/** A star this many solar radii wide or more is among the largest: its edge isn't sharp. */
const LARGEST_STARS_R_SUN = 100;

/** Digits a computed number in a sentence keeps at most, after "about". */
const PROSE_DIGITS = 4;

/**
 * The article for a comparison, `sides` in the order drawn. Null for an object beside
 * itself, which says nothing.
 */
export function comparisonArticle(sides: [ArticleSide, ArticleSide]): ComparisonArticle | null {
  if (sides[0].object.id === sides[1].object.id) return null;
  const [larger, smaller] =
    sides[0].radius.value >= sides[1].radius.value ? [sides[0], sides[1]] : [sides[1], sides[0]];
  const big = larger.object.canonical_name;
  const small = smaller.object.canonical_name;
  return {
    question: `How big is ${inProse(big)} compared to ${inProse(small)}?`,
    answer: answerOf(larger, smaller),
    volume: larger.radius.value === smaller.radius.value ? null : volumeProse(larger, smaller),
    table: tableOf(sides, smaller),
    inPlace: inPlaceOf(larger),
    about: sides.map((side, i) => ({ side: i as 0 | 1, sentences: aboutOf(side) })),
    sources: sourcesOf(sides),
  };
}

// --- The answer -------------------------------------------------------------------------

function answerOf(larger: ArticleSide, smaller: ArticleSide): string[] {
  const big = larger.object.canonical_name;
  const small = smaller.object.canonical_name;
  if (larger.radius.value === smaller.radius.value) {
    return [`${inProse(big, true)} and ${inProse(small)} are the same size.`];
  }
  const about = ratioAbout(larger.radius, smaller.radius);
  const ratio = ratioText(larger.radius, smaller.radius);
  // The error only where the sentence prints the ratio as the table rounds it.
  const error =
    ratio.uncertainty && ratio.value === about ? `, give or take ${ratio.uncertainty}` : "";
  const sentences = [
    `${inProse(big, true)} is about ${groupThousands(about)} times as wide as ${inProse(small)}${error}.`,
    `${inProse(big, true)} is ${diameterProse(larger)} across, and ${inProse(small)} ${diameterProse(smaller)}.`,
  ];
  const volume = volumeProse(larger, smaller);
  if (volume) sentences.push(volume);
  return sentences;
}

/** A body's diameter in a sentence: "about 1.01 billion km (628 million miles)". */
function diameterProse(side: ArticleSide) {
  const km = diameterKm(side);
  const words = (value: number) => diameterWords(side, value);
  return `${side.radius.kind === "sun" ? "" : "about "}${words(km)} km (${words(km / KM_PER_MILE)} miles)`;
}

/** A body's diameter in km, as a lab's note on it prints it: "about 35.3 million km". */
export function diameterText(side: ArticleSide) {
  const sun = side.radius.kind === "sun";
  return `${sun ? "" : "about "}${diameterWords(side, diameterKm(side))} km`;
}

/** A length from a body's diameter, rounded as its radius allows: "1.01 billion". */
function diameterWords(side: ArticleSide, value: number) {
  const sun = side.radius.kind === "sun";
  const error = sun ? null : relativeErrorOf(side);
  const digits = sun ? SUN_DIGITS : error === null ? 3 : PROSE_DIGITS;
  return amount(value, error, digits).text;
}

/**
 * How many of the smaller would fit in the larger, by volume: "About 1.3 million Earths
 * would fit inside the Sun." Under ten, the two volumes beside each other instead.
 */
function volumeProse(larger: ArticleSide, smaller: ArticleSide): string | null {
  const { value, error } = volumeRatio(larger, smaller);
  const big = inProse(larger.object.canonical_name);
  const small = inProse(smaller.object.canonical_name);
  if (value < 10) {
    const times = roundToSignificant(value, 2);
    return `By volume, ${big} is about ${times} times as large as ${small}.`;
  }
  const shown = amount(value, error, 3);
  // An uncertain radius makes a far more uncertain volume (three times the relative error).
  const range =
    error !== null && error >= 0.1 && shown.error ? `, give or take ${shown.error},` : "";
  return `By volume, about ${shown.text} ${unitsOf(smaller)}${range} would fit inside ${big}.`;
}

/** The smaller body as a unit of volume: "Suns", "Earths", "stars the size of Proxima Centauri". */
function unitsOf(side: ArticleSide) {
  const name = side.object.canonical_name;
  if (PLURAL[name]) return PLURAL[name];
  return `${side.body === "star" ? "stars" : "planets"} the size of ${name}`;
}

const PLURAL: Record<string, string> = {
  Sun: "Suns",
  Mercury: "Mercurys",
  Venus: "Venuses",
  Earth: "Earths",
  Mars: "Marses",
  Jupiter: "Jupiters",
  Saturn: "Saturns",
  Uranus: "Uranuses",
  Neptune: "Neptunes",
};

// --- The table --------------------------------------------------------------------------

function tableOf(sides: [ArticleSide, ArticleSide], smaller: ArticleSide): ArticleRow[] {
  const each = (f: (side: ArticleSide) => string): [string, string] => [f(sides[0]), f(sides[1])];
  const rows: ArticleRow[] = [
    { label: "Radius", values: each(radiusCell) },
    {
      label: "Diameter",
      values: each((side) => `${cell(diameterKm(side), side)} km`),
    },
    {
      label: "Diameter in miles",
      values: each((side) => `${cell(diameterKm(side) / KM_PER_MILE, side)} miles`),
    },
    {
      label: `Volume, in ${unitsOf(smaller)}`,
      values: each((side) => {
        if (side === smaller) return "1";
        const { value, error } = volumeRatio(side, smaller);
        // Beside the Sun, no more digits than its radius has.
        const sun = side.radius.kind === "sun" || smaller.radius.kind === "sun";
        const digits = sun ? SUN_DIGITS : TABLE_DIGITS;
        return error === null ? `≈ ${amount(value, null).text}` : amount(value, error, digits).full;
      }),
    },
  ];
  const distances = sides.map((side) =>
    isSun(side.object) ? null : distanceOf(side.object, side.catalogs),
  );
  if (distances.some(Boolean)) {
    rows.push({
      label: "Distance from the Sun",
      values: [distances[0]?.text ?? "—", distances[1]?.text ?? "—"],
    });
  }
  return rows;
}

/**
 * A length computed from a side's radius, for the table: rounded to its uncertainty with
 * the error after it; the Sun's to its radius's four digits; without an error, to three
 * after "≈".
 */
function cell(value: number, side: ArticleSide) {
  if (side.radius.kind === "sun") return amount(value, null, SUN_DIGITS).text;
  const error = relativeErrorOf(side);
  return error === null ? `≈ ${amount(value, null).text}` : amount(value, error, TABLE_DIGITS).full;
}

/**
 * The most significant digits a cell prints. The IAU gives Earth's equatorial radius to
 * 0.1 m, which would print its diameter to ten digits; past this, a value is rounded to it
 * and its error, far smaller, is left out.
 */
const TABLE_DIGITS = 7;

/**
 * The significant digits the Sun's radius has: the IAU's nominal 695,700 km is a unit,
 * rounded from measurements.
 */
const SUN_DIGITS = 4;

/** A radius as the drawing's labels print it: "730 ± 120 R☉", "1 R☉". */
function radiusCell(side: ArticleSide) {
  const { value, uncertainty } = radiusText(side.radius);
  return uncertainty ? `${value} ${uncertainty}` : value;
}

// --- In the Sun's place -----------------------------------------------------------------

/** A planet's orbit: its mean distance from the Sun, in au. */
export interface PlanetOrbit {
  name: string;
  au: number;
}

/** Where a star's surface would reach in the Sun's place, against the planets' orbits. */
export interface SunsPlace {
  /** Its radius in au, and that radius's one sigma, null without one. */
  au: number;
  sigma: number | null;
  /** The reach as printed: rounded to its uncertainty, else to three significant digits. */
  where: string;
  /** Its uncertainty as printed beside it, null without one. */
  error: string | null;
  /** The reach's range within its uncertainty, as printed; null without one. */
  range: [string, string] | null;
  /** The orbits inside even its smallest reach, those within its range, and the next beyond. */
  passed: PlanetOrbit[];
  maybe: PlanetOrbit[];
  next: PlanetOrbit | undefined;
}

/**
 * Where a star of `radius` would reach in the Sun's place: its radius in au against
 * `orbits`, smallest first. The size comparison's article and the scale of the universe
 * both say it from this, so the two never disagree.
 */
export function sunsPlace(
  radius: Radius,
  orbits: readonly PlanetOrbit[] = PLANET_ORBITS,
): SunsPlace {
  const au = radius.value / SOLAR_RADII_PER_AU;
  const sigma = radius.relativeError ? au * radius.relativeError : null;
  const rounded = sigma ? roundToUncertainty(au, sigma) : null;
  const low = sigma ? au - sigma : au;
  const high = sigma ? au + sigma : au;
  return {
    au,
    sigma,
    where: rounded ? rounded.value : roundToSignificant(au, 3),
    error: rounded ? rounded.error : null,
    range:
      rounded && sigma
        ? [
            roundToUncertainty(low, sigma)?.value ?? String(low),
            roundToUncertainty(high, sigma)?.value ?? String(high),
          ]
        : null,
    passed: orbits.filter((p) => p.au < low),
    maybe: orbits.filter((p) => p.au >= low && p.au <= high),
    next: orbits.find((p) => p.au > high),
  };
}

function inPlaceOf(larger: ArticleSide): ComparisonArticle["inPlace"] {
  const r = larger.radius;
  if (larger.body !== "star" || r.kind === "sun") return null;
  const { au, where, range: span, passed, maybe, next } = sunsPlace(r);
  if (au < IN_PLACE_MIN_AU) return null;
  const name = larger.object.canonical_name;
  const range = span ? ` (${span[0]} to ${span[1]} au, within its uncertainty)` : "";
  const orbit = (p: PlanetOrbit) => `the orbit of ${p.name} (${p.au.toPrecision(3)} au)`;

  const reach: string[] = [];
  if (passed.length > 0)
    reach.push(`beyond the orbits of ${listInProse(passed.map((p) => p.name))}`);
  if (maybe.length > 0) {
    reach.push(`perhaps as far as ${listInProse(maybe.map(orbit))}`);
  } else if (next) {
    reach.push(`about ${Math.round((au / next.au) * 100)}% of the way to ${orbit(next)}`);
  } else {
    reach.push("beyond every planet's orbit");
  }
  const auKm = groupThousands(roundToSignificant(ASTRONOMICAL_UNIT / 1e9, 4));
  return {
    question: `What if ${name} took the Sun's place?`,
    sentences: [
      `Put where the Sun is, ${name}'s surface would be about ${where} au from its center${range}: ${reach.join(", ")}.`,
      `An au is Earth's average distance from the Sun, ${auKm} million km.`,
    ],
  };
}

// --- What each is -----------------------------------------------------------------------

function aboutOf(side: ArticleSide): string[] {
  const { object, catalogs, classifications } = side;
  const portrait = portraitOf(object, classifications, (id) => catalogShortName(id, catalogs));
  return summaryOf({ object, catalogs, portrait, classifications, sun: isSun(object) });
}

// --- How each was measured --------------------------------------------------------------

function sourcesOf(sides: [ArticleSide, ArticleSide]): string[] {
  const paragraphs = sides.map(sourceOf);
  const largest = sides
    .filter((s) => s.body === "star" && s.radius.value >= LARGEST_STARS_R_SUN)
    .map((s) => s.object.canonical_name);
  if (largest.length > 0) {
    paragraphs.push(
      "The largest stars have no sharp edge: their outer layers are thin and extended, so " +
        "where the surface is measured depends on the wavelength observed. Their distances " +
        `are often uncertain too. That is why published sizes for stars like ${listInProse(largest)} ` +
        "differ, often by more than their stated errors.",
    );
  }
  return paragraphs;
}

/** How one side's radius was found, in a paragraph. */
function sourceOf(side: ArticleSide): string {
  const { object, catalogs, radius } = side;
  const name = inProse(object.canonical_name, true);
  switch (radius.kind) {
    case "sun":
      return `${name}'s radius is the unit stars' radii are given in: the IAU's nominal solar radius, ${groupThousands(String(SOLAR_RADIUS_KM))} km.`;
    case "derived":
      return [derivedSource(name, radius.derived, catalogs), othersOf(name, object, catalogs)]
        .filter(Boolean)
        .join(" ");
    case "published": {
      const m = radius.measurement;
      const what = m.quantity === "equatorial_radius" ? "radius at its equator" : "radius";
      return [
        `${name}'s ${what}, ${valueOf(m)}, is as ${catalogInProse(m.source.catalog, catalogs)} publishes it${citing(m.reference)}.`,
        side.body === "star" ? othersOf(name, object, catalogs, m) : null,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "model": {
      const m = radius.measurement;
      const u = m.uncertainty;
      const range =
        u?.kind === "percentiles"
          ? ` (16th to 84th percentile, ${u.p16 ?? "?"} to ${u.p84 ?? "?"})`
          : "";
      return (
        `No one has measured or estimated ${name}'s angular diameter, so its size here is ` +
        `Gaia DR4's model estimate from ${modelPipeline(m)}, ${valueOf({ ...m, uncertainty: null })}${range}: ` +
        "what stellar models fit to Gaia's measurements, not a measurement. The models assume " +
        "a single, ordinary star."
      );
    }
  }
}

/** A derived radius's inputs in words, and how uncertain each makes it. */
function derivedSource(name: string, d: DerivedValue, catalogs: CatalogInfo[]): string {
  const diameter = d.inputs.find((m) => m.quantity.startsWith("angular_diameter"));
  const distance = d.inputs.find((m) => m.quantity === "parallax" || m.quantity === "distance");
  const evidence = radiusEvidence(d);
  if (evidence === "inferred" || !diameter || !distance) {
    const luminosity = d.inputs.find(
      (m) => m.quantity === "luminosity" || m.quantity === "log_luminosity",
    );
    const temperature = d.inputs.find((m) => m.quantity === "effective_temperature");
    const from =
      luminosity && temperature
        ? ` from the luminosity, ${luminosityOf(luminosity)}, and temperature, ${valueOf(temperature)}, that ${catalogInProse(luminosity.source.catalog, catalogs)} gives${citing(luminosity.reference)}`
        : " from a luminosity and a temperature one publication gives";
    return (
      `No one has measured ${name}'s angular diameter, so Arcosmos infers its radius by the ` +
      `Stefan–Boltzmann law${from}. The luminosity rests on the distance and the dust that paper ` +
      "assumed, and the temperature on a model atmosphere, so published radii for stars like it " +
      "differ widely."
    );
  }
  const where = (m: Measurement) =>
    `${catalogInProse(m.source.catalog, catalogs)}${citing(m.reference, ", citing ")}`;
  const basis = diameter.basis ? ` (${diameter.basis})` : "";
  const distanceWord = distance.quantity === "parallax" ? "parallax" : "distance";
  const lead =
    evidence === "estimated"
      ? `No one has measured ${name}'s angular diameter. JSDC estimates it, ${valueOf(diameter)}, ` +
        "from the star's brightness in several colors and its spectral type, by relations " +
        "calibrated on stars that have been measured, and Arcosmos works out the radius at its " +
        `${distanceWord}, ${valueOf(distance)}, from ${where(distance)}.`
      : `Arcosmos works out ${name}'s radius from two published measurements: its angular ` +
        `diameter, ${valueOf(diameter)}${basis}, from ${where(diameter)}, and its ` +
        `${distanceWord}, ${valueOf(distance)}, from ${where(distance)}.`;
  const shares = [
    { what: "angular diameter", error: relative(diameter) },
    { what: distanceWord, error: relative(distance) },
  ];
  if (shares.some((s) => s.error === null)) return lead;
  const [a, b] = shares as { what: string; error: number }[];
  const larger = a.error >= b.error ? a : b;
  const dominant =
    larger.error >= 2 * Math.min(a.error, b.error)
      ? ` Most of the radius's uncertainty comes from the ${larger.what}.`
      : "";
  return (
    `${lead} A radius is the angle the star spans times its distance, so it is only as certain ` +
    `as both: the ${a.what} is uncertain by ${percent(a.error)}, the ${b.what} by ${percent(b.error)}.${dominant}`
  );
}

/**
 * The other radii the catalogs publish for a star, beside the one drawn, as a sentence; null
 * when there are none.
 */
function othersOf(
  name: string,
  object: ObjectData,
  catalogs: CatalogInfo[],
  shown?: Measurement,
): string | null {
  const others = object.measurements.filter(
    (m) =>
      m !== shown &&
      m.quantity === "radius" &&
      m.unit === "R_sun" &&
      typeof m.value === "number" &&
      !m.limit,
  );
  if (others.length === 0) return null;
  const listed = others.slice(0, 3).map((m) => {
    const cite = m.reference ? citationOf(m.reference) : null;
    const from = catalogShortName(m.source.catalog, catalogs);
    return `${valueOf(m)} (${cite ? `${from}, citing ${cite}` : from})`;
  });
  const more = others.length > 3 ? `, and ${others.length - 3} more` : "";
  return `Catalogs also publish ${others.length === 1 ? "another radius" : "other radii"} for ${name}: ${listInProse(listed)}${more}.`;
}

// --- Numbers ----------------------------------------------------------------------------

/** A side's radius in km: a star's in solar radii, a planet's in its published unit. */
function radiusKm(side: ArticleSide) {
  return side.radius.value * SOLAR_RADIUS_KM;
}

function diameterKm(side: ArticleSide) {
  return 2 * radiusKm(side);
}

/**
 * The radius a body's volume is from: one of the Sun's planets has an equatorial and a polar
 * radius, and is as large as a sphere of their (a²c)^⅓; anything else is a sphere of its
 * radius.
 */
function volumeRadiusKm(side: ArticleSide) {
  const km = (quantity: string) =>
    side.object.measurements.find(
      (m): m is Measurement & { value: number } =>
        m.quantity === quantity && m.unit === "km" && typeof m.value === "number" && m.value > 0,
    )?.value;
  const equatorial = km("equatorial_radius");
  const polar = km("polar_radius");
  if (side.body === "planet" && equatorial && polar) return Math.cbrt(equatorial ** 2 * polar);
  return radiusKm(side);
}

/** How many of the smaller fit in the larger, and its relative error (three times the radii's). */
function volumeRatio(larger: ArticleSide, smaller: ArticleSide) {
  const value = (volumeRadiusKm(larger) / volumeRadiusKm(smaller)) ** 3;
  const errors = [relativeErrorOf(larger), relativeErrorOf(smaller)];
  const error = errors.every((e) => e !== null) ? 3 * Math.hypot(...(errors as number[])) : null;
  return { value, error };
}

/** A radius's relative error, the Sun's none at all; null when it has none. */
function relativeErrorOf(side: ArticleSide): number | null {
  return side.radius.relativeError;
}

/** A published value's one-sigma error over its value, or null. */
function relative(m: Measurement): number | null {
  const sigma = oneSigma(m);
  return sigma === null || typeof m.value !== "number" || m.value === 0
    ? null
    : sigma / Math.abs(m.value);
}

/** A fraction as a percentage in words: "17%", "1.0%", "0.3%". */
function percent(fraction: number) {
  const value = fraction * 100;
  return `${value >= 10 ? Math.round(value) : roundToSignificant(value, 2)}%`;
}

const SCALES: [number, string][] = [
  [1e9, " billion"],
  [1e6, " million"],
];

/**
 * A computed number in words, with its relative error: rounded to its uncertainty, and to
 * no more than `digits` significant digits; without one, to `digits` (three when unlimited).
 * Billions and millions are written as words: "1.01 billion", "864,600". `full` adds the
 * error: "1.01 ± 0.17 billion"; `error` is the error alone, in the same words.
 */
export function amount(value: number, relativeError: number | null, digits = Infinity) {
  const [scale, word] = SCALES.find(([s]) => value >= s) ?? [1, ""];
  const v = value / scale;
  const sigma = relativeError ? v * relativeError : null;
  const rounded = sigma ? roundToUncertainty(v, sigma) : null;
  const text =
    rounded && significantDigits(rounded.value) <= digits
      ? rounded.value
      : roundToSignificant(v, Number.isFinite(digits) ? digits : 3);
  const shown = groupThousands(text);
  if (!rounded) return { text: `${shown}${word}`, full: `${shown}${word}`, error: null };
  const error = `${groupThousands(rounded.error)}${word}`;
  return {
    text: `${shown}${word}`,
    full: text === rounded.value ? `${shown} ± ${error}` : `${shown}${word}`,
    error,
  };
}

/** Significant digits in a number as printed: "109.0757" has 7, "0.0120" 3, "694" 3. */
function significantDigits(printed: string) {
  return printed.replace(/^[-+]?[0.]*/, "").replace(".", "").length;
}

/**
 * A luminosity in words: as published, and a log luminosity with what it means as well,
 * "5.64 in log₁₀ L☉, about 440,000 times the Sun's".
 */
function luminosityOf(m: Measurement) {
  if (m.unit !== "log10(L_sun)" || typeof m.value !== "number") return valueOf(m);
  const times = groupThousands(roundToSignificant(10 ** m.value, 2));
  return `${formatPublished(m)} in log₁₀ L☉, about ${times} times the Sun's`;
}

/** A published value with its error and unit: "39.759 ± 0.399 mas". */
function valueOf(m: Pick<Measurement, "value" | "unit" | "uncertainty">) {
  const unit = formatUnit(m.unit);
  return unit ? `${formatPublished(m)} ${unit.text}` : formatPublished(m);
}

// --- Citations --------------------------------------------------------------------------

/** A reference after a source: " (A&A 474, 653 (2007))", or with another lead. */
function citing(reference: Reference | null | undefined, lead = " ("): string {
  const cite = reference ? citationOf(reference) : null;
  if (!cite) return "";
  return lead === " (" ? ` (${cite})` : `${lead}${cite}`;
}

/** A reference as a sentence cites it: its label, else its bibcode read as a citation. */
export function citationOf(reference: Reference): string | null {
  if (reference.label) return reference.label;
  return reference.bibcode ? bibcodeCitation(reference.bibcode) : null;
}

/**
 * An ADS bibcode as a citation: "2003AJ....126.2502M" as "AJ 126, 2502 (2003)",
 * "2014A&A...572A..17M" as "A&A 572, A17 (2014)". One that doesn't read as a journal, a
 * volume and a page is given as it is.
 */
export function bibcodeCitation(bibcode: string): string {
  const parts = /^(\d{4})(.{5})(.{4})(.)(.{4})(.)$/.exec(bibcode);
  if (!parts) return bibcode;
  const [, year, journalPart, volumePart, qualifier, pagePart] = parts;
  const journal = journalPart.replace(/\.+$/, "");
  if (journal === "arXiv") return `arXiv preprint (${year})`;
  const volume = volumePart.replace(/^\.+/, "");
  // A VizieR catalog: its volume is the catalog's class and number, 1350 for I/350.
  const vizier = /^([1-9])(\d{3})$/.exec(volume);
  if (journal === "yCat" && vizier) {
    return `VizieR catalog ${ROMAN[Number(vizier[1])]}/${Number(vizier[2])} (${year})`;
  }
  const page = `${/[A-Z]/.test(qualifier) ? qualifier : ""}${pagePart.replace(/^\.+/, "")}`;
  if (!journal || !/^\d+$/.test(volume) || !/^[A-Z]?\d+$/.test(page)) return bibcode;
  return `${journal} ${volume}, ${page} (${year})`;
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
