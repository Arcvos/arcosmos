// The object lookup's summary: a few plain sentences that answer what people search an
// object for ("how far is Betelgeuse", "how big is TRAPPIST-1 e"), built from the values
// the page shows below them. Each sentence names where its number comes from, and keeps its
// uncertainty: a published value is printed as published, a computed one (a distance from a
// parallax, a ratio of radii) is rounded to its uncertainty.
//
// The page's description for search results is the same sentences (ObjectPage.tsx).

import { distanceFromParallax, fromMeasurement } from "@arcosmos/astronomy";
import type { CatalogInfo, Measurement } from "api/rpc";
import {
  catalogShortName,
  formatUncertainty,
  formatValue,
  objectTypeLabel,
  oneSigma,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import { SUN, isSun, portraitOf, type Portrait } from "#/components/apps/portrait/portrait";
import {
  EARTH_RADIUS_KM,
  planetRadius,
  radiusEvidence,
  ratioAbout,
  starRadius,
  type Radius,
} from "#/components/apps/sizes/radius";
import { inProse } from "#/components/apps/head-text";
import { preferredMeasurement } from "./facts";
import type { Classification, ObjectData } from "./types";

/** A parallax this many times its error or better gives a distance, as derived radii require. */
const PARALLAX_OVER_ERROR_MIN = 5;

/** The Sun's radius as the comparison's unit. */
const SUN_RADIUS: Radius = { kind: "sun", value: 1, relativeError: 0 };

/** Where an object's summary is built from. */
export interface SummaryInput {
  object: ObjectData;
  catalogs: CatalogInfo[];
  /** The portrait drawn for it, whose title says what kind of star it is. */
  portrait: Portrait | null;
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
  const portrait = portraitOf(object, classifications, (id) => catalogShortName(id, catalogs));
  return summaryOf({ object, catalogs, portrait, classifications, sun: isSun(object) });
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

  const radius = sun ? null : starRadius(object, false);
  if (radius) sentences.push(radiusSentence(radius, catalogs));

  const temperature = preferredMeasurement(object, "effective_temperature");
  if (temperature && typeof temperature.value === "number" && !temperature.limit) {
    sentences.push(
      `Its effective (surface) temperature is ${published(temperature)} K, as ${catalogName(temperature, catalogs)} gives it.`,
    );
  } else if (sun) {
    sentences.push(
      `Its effective (surface) temperature is ${SUN.temperature.value} K, the IAU's nominal value.`,
    );
  }
  return sentences;
}

/** How wide a star is beside the Sun, and how that was found. */
function radiusSentence(radius: Radius, catalogs: CatalogInfo[]): string {
  const times = `about ${grouped(ratioAbout(radius, SUN_RADIUS))} times the Sun's`;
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
        `Its equatorial radius is ${published(m)} km${beside}, as ${source} gives it.`,
      );
    } else {
      sentences.push(`Its radius is ${published(m)} times Earth's, as ${source} lists it.`);
    }
  }

  const period = preferredMeasurement(object, "orbital_period");
  if (period && typeof period.value === "number" && !period.limit && period.unit === "d") {
    sentences.push(
      `It goes around its star once every ${published(period)} days, as ${catalogName(period, catalogs)} lists it.`,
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
 * The object's distance from the Sun: the one its derived radius was computed at, so the
 * two agree; else its parallax, SIMBAD's first, then the most precise, at 5 sigma or
 * better; else a published distance. Null when none of those is known.
 */
export function distanceOf(object: ObjectData, catalogs: CatalogInfo[]): Distance | null {
  const radius = object.derived.find((d) => d.quantity === "radius");
  const fromRadius = radius?.inputs.find((m) => isParallax(m) || isDistance(m));
  const parallaxes = object.measurements
    .filter((m) => isParallax(m) && overError(m) >= PARALLAX_OVER_ERROR_MIN)
    .sort(
      (a, b) =>
        Number(b.source.catalog === "simbad") - Number(a.source.catalog === "simbad") ||
        overError(b) - overError(a),
    );
  const distances = object.measurements.filter(isDistance);
  const m = fromRadius ?? parallaxes[0] ?? distances[0];
  if (!m) return null;

  const quantity = fromMeasurement(m).symmetrized("larger");
  const ly = (isParallax(m) ? distanceFromParallax(quantity.as("angle")) : quantity).to("ly");
  const rounded = ly.sigma ? roundToUncertainty(ly.value, ly.sigma) : null;
  const text = rounded
    ? `${grouped(rounded.value)} ± ${grouped(rounded.error)} light-years`
    : `about ${grouped(roundToSignificant(ly.value))} light-years`;
  const what = isParallax(m)
    ? `parallax of ${published(m)} mas`
    : `distance of ${published(m)} ${m.unit}`;
  return { text, source: `${catalogName(m, catalogs)}'s ${what}` };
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

function isDistance(m: Measurement) {
  return (
    m.quantity === "distance" &&
    typeof m.value === "number" &&
    m.value > 0 &&
    !m.limit &&
    ["pc", "kpc", "ly"].includes(m.unit ?? "")
  );
}

/** A value over its one-sigma error; 0 without one. */
function overError(m: Measurement) {
  const sigma = oneSigma(m);
  return sigma ? Number(m.value) / sigma : 0;
}

/** A published value with its error, as published: "3600 ± 100", "12.43 +0.02 / -0.02". */
function published(m: Measurement) {
  const value = formatValue(m.value);
  const u = m.uncertainty;
  return u?.kind === "symmetric" || u?.kind === "asymmetric"
    ? `${value} ${formatUncertainty(u)}`
    : value;
}

/** A measurement's catalog as a sentence names it: "SIMBAD", "the NASA Exoplanet Archive". */
function catalogName(m: Measurement, catalogs: CatalogInfo[]) {
  const name = catalogShortName(m.source.catalog, catalogs);
  return /^(NASA|Arcosmos) /.test(name) ? `the ${name}` : name;
}

/** Thousands grouped, as a sentence prints them: "1,170". */
function grouped(text: string) {
  const [whole, fraction] = text.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? withCommas : `${withCommas}.${fraction}`;
}

/** A portrait's title in a sentence: "A red supergiant" as "a red supergiant". */
function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * A SIMBAD description in a sentence: its capitalized words in lower case, acronyms and
 * class letters as written ("Spiral Galaxy" as "spiral galaxy", "HII Region" as "HII region").
 */
function sentenceWords(text: string) {
  // A capitalized word, or capitalized parts run together ("SuperNova"); not "HII" or "X".
  return text.replace(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)*\b/g, (word) => word.toLowerCase());
}

/** Letters whose name starts with a vowel sound, for an acronym: an HII region, an M dwarf. */
const AN_LETTERS = new Set("AEFHILMNORSX");

function withArticle(text: string) {
  const acronym = /^[A-Z][A-Z0-9-]/.test(text);
  const an = acronym ? AN_LETTERS.has(text[0]) : /^[aeiou]/i.test(text);
  return `${an ? "an" : "a"} ${text}`;
}
