// The object lookup's summary: a few plain sentences that answer what people search an
// object for ("how far is Betelgeuse", "how big is TRAPPIST-1 e"), built from the values
// the page shows below them. Each sentence names where its number comes from, and keeps its
// uncertainty: a published value is printed as published, a computed one (a distance from a
// parallax, a ratio of radii) is rounded to its uncertainty.
//
// The page's description for search results is the same sentences (ObjectPage.tsx).

import type { CatalogInfo, DerivedValue, Measurement } from "api/rpc";
import {
  catalogInProse,
  catalogShortName,
  formatPublished,
  groupThousands,
  lightYearsText,
  objectTypeLabel,
  roundToSignificant,
} from "#/components/apps/format";
import { portraitWithEstimate, type Estimate } from "#/components/apps/portrait/estimate";
import { SUN, isSun, isWhiteDwarf, type Portrait } from "#/components/apps/portrait/portrait";
import {
  EARTH_RADIUS_KM,
  otherDistancePc,
  planetRadius,
  radiusEvidence,
  ratioAbout,
  starRadius,
  type Radius,
} from "#/components/apps/sizes/radius";
import { inProse } from "#/components/apps/head-text";
import { LY_PER_PC } from "#/components/apps/nearby/space";
import { preferredMeasurement } from "./facts";
import type { Classification, ObjectData } from "./types";

/** The Sun's radius as the comparison's unit. */
const SUN_RADIUS: Radius = { kind: "sun", value: 1, relativeError: 0 };

/** Where an object's summary is built from. */
export interface SummaryInput {
  object: ObjectData;
  catalogs: CatalogInfo[];
  /** The portrait drawn for it, whose title says what kind of star it is. */
  portrait: Portrait | null;
  /** What the portrait takes it to be, where that's an estimate (portrait/estimate.ts). */
  estimate?: Estimate | null;
  /** SIMBAD's types for it, for an object that isn't a star or a planet. */
  classifications: Classification[];
  /** Whether the object is the Sun, whose reference values stand in for catalogs'. */
  sun: boolean;
}

/** The summary's sentences, in order; none when there's nothing to say beyond the name. */
export function summaryOf(input: SummaryInput): string[] {
  const { object } = input;
  if (object.object_type === "planet") return planetSummary(input);
  if (input.portrait?.kind === "stars") return starSummary(input);
  return otherSummary(input);
}

/**
 * An object's summary, for its page's head, where the portrait isn't drawn: the same
 * sentences the page shows.
 */
export function summaryOfObject(
  object: ObjectData,
  catalogs: CatalogInfo[],
  classifications: Classification[],
): string[] {
  const drawn = portraitWithEstimate(object, classifications, (id) =>
    catalogShortName(id, catalogs),
  );
  return summaryOf({ object, catalogs, ...drawn, classifications, sun: isSun(object) });
}

/** A summary as a page's description: whole sentences, up to about what a result shows. */
export function summaryDescription(sentences: string[], max = 300): string | null {
  let text = "";
  for (const sentence of sentences) {
    const next = text ? `${text} ${sentence}` : sentence;
    if (text && next.length > max) break;
    text = next;
  }
  return text || null;
}

function starSummary(input: SummaryInput): string[] {
  const { object, catalogs, sun } = input;
  const name = object.canonical_name;
  const portrait = input.portrait as Extract<Portrait, { kind: "stars" }>;
  const kind = lower(portrait.title).replace(/^a pair: (.*)$/, "a pair of stars ($1)");
  const distance = sun ? null : distanceOf(object, catalogs);
  const sentences = [
    `${sun ? "The Sun" : name} is ${kind}${distance ? ` ${distance.text} from the Sun` : ""}${
      distance ? `, by ${distance.source}` : ""
    }.`,
  ];
  if (input.estimate) {
    sentences.push("The type is Arcosmos's estimate, from its color and brightness.");
  }

  const radius = sun
    ? null
    : starRadius(object, { sun: false, whiteDwarf: isWhiteDwarf(portrait) });
  if (radius) sentences.push(radiusSentence(radius, catalogs));
  // Published at another distance than the one above: said, or the two would read as a pair.
  const other = radius?.kind === "published" ? otherDistancePc(object, radius.measurement) : null;
  if (other !== null) sentences.push(otherDistanceSentence(other));

  const temperature = preferredMeasurement(object, "effective_temperature");
  if (temperature && typeof temperature.value === "number" && !temperature.limit) {
    sentences.push(
      `Its effective (surface) temperature is ${formatPublished(temperature)} K, as ${catalogName(temperature, catalogs)} gives it.`,
    );
  } else if (sun) {
    sentences.push(
      `Its effective (surface) temperature is ${SUN.temperature.value} K, the IAU's nominal value.`,
    );
  }
  return sentences;
}

/** That a published radius was worked out at another distance than the star's shown one. */
export function otherDistanceSentence(pc: number, which: "That" | "The" = "That"): string {
  const ly = groupThousands(roundToSignificant(pc * LY_PER_PC));
  return (
    `${which} radius assumes a distance of about ${groupThousands(roundToSignificant(pc))} pc (${ly} ` +
    "light-years), not the one this page gives, so the two don't belong together."
  );
}

/** How wide a star is beside the Sun, and how that was found. */
function radiusSentence(radius: Radius, catalogs: CatalogInfo[]): string {
  const times = `about ${groupThousands(ratioAbout(radius, SUN_RADIUS))} times the Sun's`;
  switch (radius.kind) {
    case "derived":
      switch (radiusEvidence(radius.derived)) {
        case "measured":
          return `Its radius, worked out from its measured angular diameter and its distance, is ${times}.`;
        case "estimated":
          return `Its radius, estimated from its brightness and colors and its distance, is ${times}.`;
        case "inferred":
          return `Its radius, inferred from its luminosity and temperature, is ${times}.`;
      }
      break;
    case "published":
      return `Its radius is ${times}, as ${catalogName(radius.measurement, catalogs)} publishes it.`;
    case "model":
      return `Gaia DR4's model puts its radius at ${times}: an estimate, not a measurement.`;
  }
  return `Its radius is ${times}.`;
}

function planetSummary(input: SummaryInput): string[] {
  const { object, catalogs } = input;
  const host = object.relations.find((r) => r.relation === "orbits")?.object;
  const distance = distanceOf(object, catalogs);
  const sentences = [
    `${object.canonical_name} is a planet${host ? ` orbiting ${inProse(host.canonical_name)}` : ""}${
      distance ? `, ${distance.text} from the Sun, by ${distance.source}` : ""
    }.`,
  ];

  const radius = planetRadius(object);
  if (radius?.kind === "published") {
    const m = radius.measurement;
    const source = catalogName(m, catalogs);
    if (m.unit === "km") {
      const ratio = Number(m.value) / EARTH_RADIUS_KM;
      const beside =
        Math.abs(ratio - 1) < 0.005 ? "" : `, about ${roundToSignificant(ratio)} times Earth's`;
      sentences.push(
        `Its equatorial radius is ${formatPublished(m)} km${beside}, as ${source} gives it.`,
      );
    } else {
      sentences.push(`Its radius is ${formatPublished(m)} times Earth's, as ${source} lists it.`);
    }
  }

  const period = preferredMeasurement(object, "orbital_period");
  if (period && typeof period.value === "number" && !period.limit && period.unit === "d") {
    sentences.push(
      `It goes around its star once every ${formatPublished(period)} days, as ${catalogName(period, catalogs)} lists it.`,
    );
  }
  return sentences;
}

/**
 * An object that is neither a star nor a planet: its canonical type and distance, then
 * SIMBAD's main type where that says more.
 */
function otherSummary({ object, catalogs, classifications }: SummaryInput): string[] {
  const name = object.canonical_name;
  const sentences: string[] = [];
  const type = object.object_type === null ? null : objectTypeLabel(object.object_type);
  if (type) {
    const distance = distanceOf(object, catalogs);
    sentences.push(
      `${name} is ${withArticle(type)}${distance ? ` ${distance.text} from the Sun, by ${distance.source}` : ""}.`,
    );
  }
  const main = classifications.find((c) => c.main && c.definition && !c.definition.candidate);
  const description = main?.definition ? sentenceWords(main.definition.description) : null;
  if (description && description.toLowerCase() !== type) {
    sentences.push(
      `SIMBAD classifies ${type ? "it" : name} as ${withArticle(description)} (${main?.otype}).`,
    );
  }
  return sentences;
}

/** A distance in light-years, rounded to its uncertainty, and the value it came from. */
interface Distance {
  text: string;
  source: string;
}

/**
 * The object's distance from the Sun, as the API derives it (`derived`'s `distance`): the
 * one its derived radius was computed at, so the two agree; else the literature
 * compilation's, else its parallax, SIMBAD's first, then the most precise, at 5 sigma or
 * better; else a published distance. Null when none of those is known.
 */
export function distanceOf(object: ObjectData, catalogs: CatalogInfo[]): Distance | null {
  const m = distanceMeasurementOf(object);
  if (!m) return null;
  const text = `${lightYearsText(m).replace(/^≈ /, "about ")} light-years`;
  return { text, source: distanceSource(m, catalogs) };
}

/**
 * The measurement an object's distance comes from: the one the API derived its distance from
 * the Sun from, a parallax (in mas) or a distance. The API chooses it, so every app that
 * places the object (its page, the size comparison, the Gaia viewer's brightest stars) agrees.
 * Null when none qualifies.
 */
export function distanceMeasurementOf(object: Pick<ObjectData, "derived">): Measurement | null {
  return object.derived.find((d) => d.quantity === "distance")?.inputs[0] ?? null;
}

/**
 * How the API found a distance it derived, as a sentence: "Derived by the API from SIMBAD's
 * parallax of 6.55 ± 0.83 mas: 1000 / parallax." Null for none.
 */
export function derivedDistanceNote(
  d: Pick<DerivedValue, "method" | "inputs"> | null | undefined,
  catalogs: CatalogInfo[],
): string | null {
  const input = d?.inputs[0];
  if (!d || !input) return null;
  const from = distanceSource(input, catalogs);
  return d.method === "parallax"
    ? `Derived by the API from ${from}: 1000 / parallax.`
    : `The API's, from ${from}.`;
}

/** Where a distance comes from, in words: "SIMBAD's parallax of 768.0665 ± 0.0499 mas". */
export function distanceSource(m: Measurement, catalogs: CatalogInfo[]) {
  const what = isParallax(m)
    ? `parallax of ${formatPublished(m)} mas`
    : `distance of ${formatPublished(m)} ${m.unit}`;
  return `${catalogName(m, catalogs)}'s ${what}`;
}

function isParallax(m: Measurement) {
  return (
    m.quantity === "parallax" &&
    m.unit === "mas" &&
    typeof m.value === "number" &&
    m.value > 0 &&
    !m.limit
  );
}

/** A measurement's catalog as a sentence names it: "SIMBAD", "the NASA Exoplanet Archive". */
function catalogName(m: Measurement, catalogs: CatalogInfo[]) {
  return catalogInProse(m.source.catalog, catalogs);
}

/** A portrait's title in a sentence: "A red supergiant" as "a red supergiant". */
function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * A SIMBAD description in a sentence: its capitalized words in lower case, acronyms and
 * class letters as written ("Spiral Galaxy" as "spiral galaxy", "HII Region" as "HII region"),
 * and names too ("Seyfert 2 Galaxy" as "Seyfert 2 galaxy", "BL Lac").
 */
function sentenceWords(text: string) {
  // A capitalized word, or capitalized parts run together ("SuperNova"); not "HII" or "X".
  return text.replace(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)*\b/g, (word) =>
    PROPER_NAMES.has(word) ? word : word.toLowerCase(),
  );
}

/** People and constellations SIMBAD names a type after. */
const PROPER_NAMES = new Set(
  "Seyfert Herbig Haro Wolf Rayet Orion Lac Cep Sct Dor Dra Phe Lyrae Tauri".split(" "),
);

/** Letters whose name starts with a vowel sound, for an acronym: an HII region, an M dwarf. */
const AN_LETTERS = new Set("AEFHILMNORSX");

function withArticle(text: string) {
  const acronym = /^[A-Z][A-Z0-9-]/.test(text);
  // LINER is read as a word, not letter by letter.
  const an =
    acronym && !text.startsWith("LINER") ? AN_LETTERS.has(text[0]) : /^[aeiou]/i.test(text);
  return `${an ? "an" : "a"} ${text}`;
}
