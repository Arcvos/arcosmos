// What a picked star's card shows (StarCard.tsx), in one shape for every kind of pick: the
// map's own stars (StarDetails.tsx), the sky's brightest, a searched star it doesn't draw as
// its own, and the Gaia field's (FieldStarDetails.tsx). Its key values are for reading at a
// glance, an error cut to two digits; every published value is in full among all values.
import {
  formatDec,
  formatRa,
  groupThousands,
  roundToSignificant,
  roundToUncertainty,
} from "#/components/apps/format";
import type { Estimate } from "#/components/apps/portrait/estimate";
import { LY_PER_PC, type Rgb } from "./stars";
import type { Quantity } from "./values";

/** A value at a glance, large, with its error beneath it. */
export interface KeyValue {
  label: string;
  value: string;
  error?: string | null;
  /** Where it comes from, on hover. */
  source: React.ReactNode;
  /** Shown beside a star's color: the color the map draws it in. */
  swatch?: boolean;
}

/** A value in full, in the list of all of them. */
export interface FullValue {
  label: string;
  value: React.ReactNode;
  /** Under the value, muted. */
  extra?: React.ReactNode;
  source?: React.ReactNode;
}

/** Something to know of the star's values: a caution, or a plain note. */
export interface StarNote {
  tone: "warn" | "info";
  title: string;
  text: React.ReactNode;
}

export interface StarInfo {
  /** The pick's key on the map. */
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
  status: { text: string; tone: "busy" | "plain" | "error" } | null;
  /** The color the map draws it in. */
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
  notes: StarNote[];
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
export function estimateNote({ kind }: Pick<Estimate, "kind">): StarNote {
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
