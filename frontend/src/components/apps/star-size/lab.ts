// The star size instrument as a lab runs it: what its stars are when a question is answered
// (its situation), from the values they're drawn from, and the sums a question asks for. The
// engine (components/labs/engine.ts) does the rest. No activity is named here: lab content
// lives apart (lib/labs.ts), and StarSizeView runs whichever one it's handed.
import { q } from "@arcosmos/astronomy";
import type { Drawn } from "#/components/apps/sizes/outcome";
import { SOLAR_RADIUS_KM } from "#/components/apps/sizes/radius";
import type { Activity, Step } from "#/components/labs/engine";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import { looksLikeFrom, type StarMeasures } from "./model";
import {
  eclipticLatitude,
  fadeMs,
  moonRate,
  mostPrecise,
  widthsByMethod,
  type Measured,
  type Method,
} from "./moon";
import {
  OCCULTED,
  ROWS,
  SAME_DISTANCE,
  SHOWS,
  STARS,
  type RowId,
  type Show,
  type StarName,
} from "./rows";

/** The lab's state, as a step sets it and its URL holds it. */
export interface StarSizeState {
  row: RowId;
  show: Show;
  /** What the row shows once the step is answered: the stars move, or their sizes are given. */
  after?: Show;
}

const oneOf = <T extends string>(ids: readonly T[], raw: unknown) => ids.find((id) => id === raw);

/** The state a URL's search gives: the first row as from Earth, where it names none. */
export function parseLabSearch(search: Record<string, unknown>): StarSizeState {
  const after = oneOf(SHOWS, search.after);
  return {
    row: oneOf(Object.keys(ROWS) as RowId[], search.row) ?? "four",
    show: oneOf(SHOWS, search.show) ?? "widths",
    ...(after && { after }),
  };
}

/** A value with its one-sigma error, if it has one. */
export interface Known {
  value: number;
  error: number | null;
}

/** A star as it's drawn. */
export interface StarFacts {
  name: string;
  /** How wide it looks from Earth, in milliarcseconds. */
  mas: Known;
  /** Its distance from the Sun, in light-years. */
  ly: Known;
  /** How many times as wide as the Sun it is. */
  suns: Known;
}

/** The Moon's edge passing over a star: what the occultation is drawn from (moon.ts). */
export interface MoonFacts {
  star: StarName;
  /** How fast the Moon moves against the stars, on average, in milliarcseconds a second. */
  rate: number;
  /** The measurement the drawing plays: the most precise made with the Moon's edge. */
  measured: Measured;
  /** How long the star's light takes to fade as the edge crosses it, in milliseconds. */
  fade: number;
  /** The star's widths as measured, by method, oldest first. */
  widths: Record<Method, Measured[]>;
}

/** What the instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  stars: Record<StarName, StarFacts>;
  /** The distance the stars are moved to, in light-years. */
  same: number;
  /** How far each star is from the ecliptic, in degrees: north positive, south negative. */
  ecliptic: Record<StarName, number>;
  moon: MoonFacts;
}

/**
 * The situation, from the stars as they're drawn, each by the name it was asked for by. Null
 * without every star the instrument has, each with its place on the sky, or without a width of
 * the occulted star measured by the Moon's edge.
 */
export function situationOf(
  stars: readonly { query: string; drawn: Drawn; measures: StarMeasures }[],
): Situation | null {
  const facts: Partial<Situation["stars"]> = {};
  const ecliptic: Partial<Situation["ecliptic"]> = {};
  let moon: MoonFacts | null = null;
  for (const name of STARS) {
    const star = stars.find((s) => s.query === name);
    if (!star) return null;
    const { drawn, measures } = star;
    const { position, measurements } = drawn.object;
    if (!position) return null;
    ecliptic[name] = eclipticLatitude(position.ra, position.dec);
    if (name === OCCULTED) {
      const widths = widthsByMethod(measurements);
      const measured = mostPrecise(widths.moon);
      if (!measured) return null;
      const rate = moonRate();
      moon = { star: name, rate, measured, fade: fadeMs(measured.mas, rate), widths };
    }
    const { value, relativeError } = drawn.radius;
    facts[name] = {
      name: drawn.object.canonical_name,
      mas: { value: measures.mas, error: measures.masError },
      ly: { value: measures.ly, error: measures.lyError },
      suns: { value, error: relativeError ? relativeError * value : null },
    };
  }
  if (!moon) return null;
  return {
    stars: facts as Situation["stars"],
    same: SAME_DISTANCE,
    ecliptic: ecliptic as Situation["ecliptic"],
    moon,
  };
}

/** An activity on the instrument: each step sets its row, as its URL names it. */
export type StarSizeActivity = Activity<Situation, StarSizeState>;
export type StarSizeStep = Step<Situation, StarSizeState>;

/** An activity of a lab, run on the instrument: the page hands it over (routes/_lab/labs/). */
export interface StarSizeLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: StarSizeActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index, with its row. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

// --- What a question works out ----------------------------------------------------------

/** How many times as wide one star really is as another. */
export function timesAsWide(s: Situation, star: StarName, other: StarName) {
  return s.stars[star].suns.value / s.stars[other].suns.value;
}

/** How many times as far away one star is as another. */
export function timesAsFar(s: Situation, star: StarName, other: StarName) {
  return s.stars[star].ly.value / s.stars[other].ly.value;
}

/** How many times as wide one star looks as another, from Earth. */
export function looksTimesAsWide(s: Situation, star: StarName, other: StarName) {
  return s.stars[star].mas.value / s.stars[other].mas.value;
}

/** How wide a star looks from the distance they're all moved to, in milliarcseconds. */
export function masFromThere(s: Situation, star: StarName) {
  const { mas, ly } = s.stars[star];
  return (mas.value * ly.value) / s.same;
}

/** How wide the Sun would look from there, in milliarcseconds. */
export function sunMasFromThere(s: Situation) {
  return q((2 * q(SOLAR_RADIUS_KM, "km").to("ly").value) / s.same, "rad").to("mas").value;
}

/** A value's error as a percentage of it; NaN for one with none. */
export function percentError({ value, error }: Known) {
  return error === null ? NaN : (100 * error) / value;
}

/** The narrowest and the widest a star is, at one sigma, in Suns. */
export function rangeOf({ suns: { value, error } }: StarFacts): [number, number] {
  return [value - (error ?? NaN), value + (error ?? NaN)];
}

/** How wide a star really is, in kilometers. */
export function kmWide(s: Situation, star: StarName) {
  return 2 * SOLAR_RADIUS_KM * s.stars[star].suns.value;
}

/** How wide something that looks `mas` wide from `ly` light-years away is, in kilometers. */
export function kmAcross(mas: number, ly: number) {
  return q(q(mas, "mas").to("rad").value * ly, "ly").to("km").value;
}

/** A US quarter's width, in meters (the US Mint's 24.26 mm). */
const QUARTER = 0.02426;

/** From how many kilometers away a quarter looks as wide as a star does from Earth. */
export function quarterKm(s: Situation, star: StarName) {
  return looksLikeFrom(s.stars[star].mas.value, QUARTER);
}

// --- The Moon's edge ---------------------------------------------------------------------

/** How far a star is from the ecliptic, whichever side, in degrees. */
export function offEcliptic(s: Situation, star: StarName) {
  return Math.abs(s.ecliptic[star]);
}

/** How wide the star looks, from how long its light took to fade, in milliarcseconds. */
export function masFromFade(s: Situation, ms: number) {
  return s.moon.rate * q(ms, "ms").to("s").value;
}

/** The most precise width each method gave. */
export function bestBy(s: Situation, method: Method) {
  return mostPrecise(s.moon.widths[method]);
}

/** How far apart the two methods' most precise widths are, as a percentage of the larger. */
export function methodsDiffer(s: Situation) {
  const moon = bestBy(s, "moon");
  const telescopes = bestBy(s, "telescopes");
  if (!moon || !telescopes) return NaN;
  return (100 * Math.abs(moon.mas - telescopes.mas)) / Math.max(moon.mas, telescopes.mas);
}

/** The narrowest and widest of all a star's measured widths, in milliarcseconds. */
export function widthSpan(s: Situation): [number, number] {
  const all = [...s.moon.widths.moon, ...s.moon.widths.telescopes].map((m) => m.mas);
  return [Math.min(...all), Math.max(...all)];
}
