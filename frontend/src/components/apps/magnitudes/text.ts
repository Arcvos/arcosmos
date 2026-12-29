// How the magnitudes instrument prints a value: a published one as published, unless it's
// longer than a glance takes in and its error says how far to round it; a derived one rounded
// to its uncertainty. The rules of the other apps' picked-star cards (pick/starInfo.tsx).
import { roundToSignificant, roundToUncertainty } from "@arcosmos/astronomy";
import type { Known } from "./model";

/** The most characters a value is shown with before it's rounded to its error. */
const GLANCE = 10;

/** A minus sign, not a hyphen. */
export const minus = (text: string) => text.replace(/^-/, "−");

/** A magnitude, with a minus sign. */
export const signed = (m: number) => minus(String(m));

/** A published value: in full, or rounded to its error where that's too long to read. */
export function publishedText({ value, error }: Known) {
  const full = String(value);
  const rounded = error ? roundToUncertainty(value, error) : null;
  const shown = rounded && full.length > GLANCE ? rounded.value : full;
  return `${minus(shown)}${rounded ? ` ± ${rounded.error}` : ""}`;
}

/** A value the API derives: rounded to its uncertainty, or to three digits after ≈ without one. */
export function derivedText({ value, error }: Known) {
  const rounded = error ? roundToUncertainty(value, error) : null;
  return rounded
    ? `${minus(rounded.value)} ± ${rounded.error}`
    : `≈ ${minus(roundToSignificant(value, 3))}`;
}

/** A value as given in full, for a title on hover. */
export const fullText = ({ value, error }: Known) =>
  `${minus(String(value))}${error ? ` ± ${error}` : ""}`;
