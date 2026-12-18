// What the card says of a picked star (StarPick.tsx), in one shape for every kind of pick in
// every app: a nearby-stars row (nearbyStar.tsx), one of the sky's brightest (brightStar.tsx),
// and the Gaia viewer's own kinds (gaia/StarDetails.tsx, gaia/FieldStarDetails.tsx). Its key
// values are for reading at a glance, an error cut to two digits; every published value is in
// full among all values.
import {
  formatDec,
  formatRa,
  groupThousands,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import type { Estimate } from "#/components/apps/portrait/estimate";
import { LY_PER_PC, type Rgb } from "#/components/apps/neighborhood/stars";
import type { Quantity } from "#/components/apps/neighborhood/values";
import type { CardNote, CardStatus, Figure, FullValue } from "#/components/apps/viewport/card";
import type { Fact } from "#/components/apps/viewport/overlay";

/** A value at a glance, large, with its error beneath it. */
export interface KeyValue {
  label: string;
  value: string;
  error?: string | null;
  /** Where it comes from, on hover. */
  source: React.ReactNode;
  /** Shown with a dot of the color the star is drawn in: its own color. */
  swatch?: boolean;
}

export interface StarInfo {
  /** The pick's key on the visual. */
  key: string;
  title: string;
  /** What it is in a word, until its portrait says more ("Red dwarf with flares"). */
  kind: string;
  /** Another name for it, where its title isn't one. */
  designation: string | null;
  /** A designation among its values already, so its aliases leave it out. */
  listed: string | null;
  /** From the Sun, in light-years. */
  distance: { value: string; error: string | null; source: React.ReactNode } | null;
  /** How naming it is going: a field star's, whose id and name load after the pick. */
  status: CardStatus | null;
  /** The color it's drawn in. */
  color: Rgb;
  /** Its Arcosmos object, which its portrait, its page and measuring need. */
  objectId: string | null;
  /** The map can measure from it: one of its own stars, with an object. */
  measurable: boolean;
  /** How many planets the NASA Exoplanet Archive lists for it. */
  planets: number;
  /** Offer its size beside the Sun's: the brightest stars, nearly all with a known radius. */
  besideSun: boolean;
  keyValues: KeyValue[];
  values: FullValue[];
  notes: CardNote[];
}

/** A pick known by its name alone, until its record loads, or where it didn't. */
export function bareStarInfo(pick: Pick<StarInfo, "key" | "title"> & Partial<StarInfo>): StarInfo {
  return {
    kind: "Star",
    designation: null,
    listed: null,
    distance: null,
    status: null,
    color: [255, 255, 255],
    objectId: null,
    measurable: false,
    planets: 0,
    besideSun: false,
    keyValues: [],
    values: [],
    notes: [],
    ...pick,
  };
}

/** Its key values as the card lists them. */
export function keyFacts({ keyValues, color }: Pick<StarInfo, "keyValues" | "color">): Fact[] {
  return keyValues.map((v) => ({
    label: v.label,
    value: v.value,
    extra: v.error ? `± ${v.error}` : undefined,
    source: v.source,
    swatch: v.swatch ? `rgb(${color.join(" ")})` : undefined,
  }));
}

/** Its distance from the Sun as the card's one number. */
export function distanceFigure({ distance }: Pick<StarInfo, "distance">): Figure | null {
  return (
    distance && {
      value: distance.value,
      unit: "light-years away",
      error: distance.error && `± ${distance.error} ly`,
      source: distance.source,
    }
  );
}

/** A share as a whole percentage. */
export const percent = (share: number) => `${Math.round(share * 100)}%`;

/** A number as the card prints it, with a true minus sign. */
export const minus = (text: string) => text.replace(/^-/, "−");

/** A distance in light-years, rounded to its uncertainty, or to three digits without one. */
export function inLightYears(d: Quantity): { value: string; error: string | null } {
  const ly = d.value * LY_PER_PC;
  const rounded = d.uncertainty ? roundToUncertainty(ly, d.uncertainty.value * LY_PER_PC) : null;
  return rounded
    ? { value: groupThousands(rounded.value), error: groupThousands(rounded.error) }
    : { value: `≈ ${groupThousands(roundToSignificant(ly))}`, error: null };
}

/** A star's distance from the Sun for the card, with where it comes from. */
export function distanceFromSun(
  d: Quantity | null | undefined,
  source: string,
): StarInfo["distance"] {
  if (!d) return null;
  const error = d.uncertainty ? ` ± ${d.uncertainty.value}` : "";
  return {
    ...inLightYears(d),
    source: `${source} As computed: ${d.value}${error} ${d.unit}.`,
  };
}

/** A published value longer than this doesn't fit the card's columns at a glance. */
const GLANCE = 10;

/**
 * A catalog's value at a glance: the value as published, its error to two significant digits.
 * A value with far more digits than its error supports (CNS5's estimates from Hipparcos have
 * 17) is rounded to that error too. Both are in full among all values, and on hover.
 */
export function published(
  label: string,
  q: Quantity | null | undefined,
  source: string,
): KeyValue[] {
  if (!q) return [];
  const rounded = q.uncertainty ? roundToUncertainty(q.value, q.uncertainty.value) : null;
  const full = String(q.value);
  const value = rounded && full.length > GLANCE ? rounded.value : full;
  return [
    {
      label,
      value: minus(value),
      error: rounded?.error,
      source:
        rounded && q.uncertainty
          ? `${source} As published: ${full} ± ${q.uncertainty.value}.`
          : source,
    },
  ];
}

/**
 * A value the API derives, at a glance: rounded to its uncertainty, or to a hundredth where
 * the API carries none.
 */
export function derived(label: string, q: Quantity | null | undefined, source: string): KeyValue[] {
  if (!q) return [];
  const rounded = q.uncertainty ? roundToUncertainty(q.value, q.uncertainty.value) : null;
  const error = q.uncertainty ? ` ± ${q.uncertainty.value}` : "";
  return [
    {
      label,
      value: minus(rounded?.value ?? q.value.toFixed(2)),
      error: rounded?.error,
      source: `${source} As computed: ${q.value}${error}.`,
    },
  ];
}

/** A position on the sky as the API gives it: sexagesimal with its epoch, then in degrees. */
export function positionValues(
  position: { ra: number; dec: number; epoch: number | null } | null,
  source: string,
): FullValue[] {
  if (!position) return [];
  return [
    {
      label: "Position",
      value: (
        <>
          {formatRa(position.ra)}{" "}
          <span className="whitespace-nowrap">{formatDec(position.dec)}</span>
        </>
      ),
      extra: `ICRS${position.epoch !== null ? `, J${position.epoch}` : ""}`,
      source,
    },
    { label: "In degrees", value: `${position.ra}°`, extra: `${position.dec}°`, source },
  ];
}

/** The card's note on an estimated type. */
export function estimateNote({ kind }: Pick<Estimate, "kind">): CardNote {
  return {
    tone: "info",
    title: "Its type is an estimate",
    text: `Neither SIMBAD nor the NASA Exoplanet Archive lists a spectral type for it. “${kind.charAt(0).toUpperCase()}${kind.slice(1)}” is Arcosmos's own reading of its color and brightness, the way stars are sorted on an H–R diagram. Neighboring kinds run into each other there, so it may be the next one over. Its portrait is drawn by it too.`,
  };
}

/** The same among all its values. */
export function estimateValue({ kind, source }: Pick<Estimate, "kind" | "source">): FullValue {
  return { label: "Type (estimate)", value: `Likely ${kind}`, source };
}
