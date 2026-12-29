// The Kepler instrument as a lab runs it: one star's planets going around it, and a plot of
// each planet's year against its distance from the star, with the Sun's planets beside them.
// Its state (as a step's address holds it), its situation (what an answer is checked against)
// and the sums a question asks for. The engine (components/labs/engine.ts) does the rest. No
// activity is named here: lab content lives apart (lib/labs.ts), and KeplerView runs whichever
// one it's handed.
//
// Every value is the API's, chosen as the system viewer chooses it (`diagramPlanet` in
// components/apps/system/orbits.ts): the NASA Exoplanet Archive's where it gives one, else the
// first listed, which for the Sun's planets is the Solar System compilation's.
import { q, roundToSignificant, roundToUncertainty } from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import { formatPublished, formatUnit, oneSigma } from "#/components/apps/format";
import { diagramPlanet, valueOf } from "#/components/apps/system/orbits";
import type { Planet } from "#/components/apps/system/types";
import type { Activity, Step } from "#/components/labs/engine";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import type { FoundSystem, SystemAnswer } from "#/server/system-answer";

// --- The state ----------------------------------------------------------------------------

/**
 * The keys of the instrument's state in a step's address. The activity's route keeps these,
 * as plain values, and hands them to parseLabSearch.
 */
export const SEARCH_KEYS: readonly string[] = ["orbits", "plot", "after", "marked"];

/** Whose planets go around on the drawing: the star the lab is about's, or the Sun's. */
export const ORBITS = ["host", "sun"] as const;
export type Orbits = (typeof ORBITS)[number];

/**
 * What the plot shows:
 * - `none`: no plot, the orbits alone;
 * - `linear`: the star's planets, each year against its distance, on even steps;
 * - `log`: the same on steps of ten, where P² ∝ a³ is a straight line;
 * - `both`: and the Sun's planets beside them;
 * - `lines`: and Kepler's law drawn through each star's planets, the line's star named.
 */
export const PLOTS = ["none", "linear", "log", "both", "lines"] as const;
export type PlotView = (typeof PLOTS)[number];

/** Whether the plot is on steps of ten. */
export const isLog = (plot: PlotView) => plot === "log" || plot === "both" || plot === "lines";

/** Whether the Sun's planets are on the plot. */
export const withSun = (plot: PlotView) => plot === "both" || plot === "lines";

/** What `marked` holds while no planet is on the plot yet. */
const NONE_MARKED = "none";

/** The lab's state, as a step sets it and its URL holds it. */
export interface KeplerState {
  orbits: Orbits;
  plot: PlotView;
  /** What the plot shows once the step is answered. */
  after?: PlotView;
  /**
   * The star's planets the student has put on the plot, by label ("b,d"), or "none": a step
   * that sets it has the plot fill as planets are clicked. Left out, every planet is on it.
   */
  marked?: string;
}

const oneOf = <T extends string>(ids: readonly T[], raw: unknown) => ids.find((id) => id === raw);

/** The state a URL's search gives: the star's orbits alone, where it names nothing it knows. */
export function parseLabSearch(search: Record<string, unknown>): KeplerState {
  const after = oneOf(PLOTS, search.after);
  const marked = typeof search.marked === "string" ? search.marked.trim() : undefined;
  return {
    orbits: oneOf(ORBITS, search.orbits) ?? "host",
    plot: oneOf(PLOTS, search.plot) ?? "none",
    ...(after && { after }),
    ...(marked !== undefined && marked !== "" && { marked: marked.slice(0, 200) }),
  };
}

/** The labels a state's `marked` names; null when every planet is on the plot. */
export function markedOf(state: Pick<KeplerState, "marked">): string[] | null {
  if (state.marked === undefined) return null;
  if (state.marked === NONE_MARKED) return [];
  return state.marked.split(",").filter((label) => label !== "");
}

/** `marked` with one more planet put on the plot, in the star's order of planets. */
export function markedWith(state: Pick<KeplerState, "marked">, label: string, order: string[]) {
  const now = new Set(markedOf(state) ?? order);
  now.add(label);
  return order.filter((l) => now.has(l)).join(",") || NONE_MARKED;
}

// --- The situation ------------------------------------------------------------------------

/** A value with its one-sigma error, if it has one. */
export interface Known {
  value: number;
  error: number | null;
}

/** A planet as the instrument draws it. */
export interface Orbit {
  id: string;
  /** Its name: "TRAPPIST-1 f", "Mars". */
  name: string;
  /** What labels call it: "f", "Mars". */
  label: string;
  /** Its distance from its star (the orbit's semi-major axis), in au. */
  au: Known;
  /** Its year (orbital period), in days. */
  days: Known;
  /** Its orbit's eccentricity, for drawing; 0 when none is published. */
  e: number;
  /** Its values as published, with their errors: "0.03849 ± 0.00033 AU", "9.20754 days". */
  published: { au: string; year: string };
  /** The paper or page each comes from. */
  sources: { au: string; year: string };
  /** The catalog its distance comes from, by id. */
  catalog: string;
}

/** The star the lab is about. */
export interface Host {
  id: string;
  name: string;
  /** Its published mass, in Suns, and where it comes from; null when none is published. */
  mass: (Known & { published: string; source: string }) | null;
  /** Its published radius, in the Sun's. */
  radius: Known | null;
  /** Its published temperature, in kelvin, for its color. */
  temperature: number | null;
}

/** What the instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  host: Host;
  /** The star's planets that have a distance and a year, nearest first. */
  planets: Orbit[];
  /** The Sun's, nearest first. */
  sun: Orbit[];
  /** The Sun's temperature, in kelvin, for its color. */
  sunTemperature: number | null;
  /** The star's planets on the plot, by label: every one, unless a step has them clicked. */
  marked: string[];
  /** How many days a year has: P is in years in a³ ÷ P². */
  daysPerYear: number;
}

/**
 * Why a situation can't be made (the API's answer, a star without two planets to compare, a
 * planet the activity names that isn't there), or why a step can't be asked of one.
 */
export interface Problem {
  title: string;
  text: string;
}

/**
 * A unit as prose prints it: "days", "years", and "Suns" for a mass in the Sun's, which the
 * lab's words count in.
 */
function unitText(unit: string | null) {
  if (unit === "M_sun") return "Suns";
  return formatUnit(unit)?.text ?? "";
}

/** A measurement's paper or page, as the drawing's notes name it. */
function sourceOf(m: Measurement) {
  return m.reference?.label ?? m.reference?.bibcode ?? m.source.catalog;
}

/** A measurement's value and one-sigma error, in `unit`. */
function knownIn(m: Measurement, unit: string): Known | null {
  if (typeof m.value !== "number" || !m.unit) return null;
  try {
    const factor = q(1, m.unit).to(unit).value;
    const sigma = oneSigma(m);
    return { value: m.value * factor, error: sigma === null ? null : sigma * factor };
  } catch {
    return null;
  }
}

/** A planet as the instrument draws it, or null without a distance and a year. */
function orbitOf(planet: Planet): Orbit | null {
  const drawn = diagramPlanet(planet);
  const aM = valueOf(planet.measurements, "semi_major_axis");
  const pM = valueOf(planet.measurements, "orbital_period");
  if (!drawn || drawn.period === null || !aM || !pM) return null;
  const au = knownIn(aM, "AU");
  const days = knownIn(pM, "d");
  if (!au || !days) return null;
  return {
    id: drawn.id,
    name: drawn.name,
    label: drawn.label,
    au,
    days,
    e: drawn.e,
    published: {
      au: `${formatPublished(aM)} AU`,
      year: `${formatPublished(pM)} ${unitText(pM.unit)}`,
    },
    sources: { au: sourceOf(aM), year: sourceOf(pM) },
    catalog: aM.source.catalog,
  };
}

const temperatureOf = (measurements: Measurement[]) => {
  const t = valueOf(measurements, "effective_temperature");
  return t && t.unit === "K" ? t.value : null;
};

/** The planets of a system's stars, nearest first. */
function orbitsOf(system: FoundSystem) {
  const { stars, system_planets: around } = system.data;
  return [...stars.flatMap((s) => s.planets), ...around]
    .map(orbitOf)
    .filter((o): o is Orbit => o !== null)
    .sort((a, b) => a.au.value - b.au.value);
}

/** The star whose planets the system's are: the one with most of them. */
function hostOf(system: FoundSystem): Host {
  const { stars } = system.data;
  const star = [...stars].sort((a, b) => b.planets.length - a.planets.length)[0];
  const object = star?.object ?? system.data.system?.object ?? system.metadata.target;
  const ms = star?.measurements ?? [];
  const massM = valueOf(ms, "mass");
  const mass = massM && knownIn(massM, "M_sun");
  const radiusM = valueOf(ms, "radius");
  return {
    id: object.id,
    name: object.canonical_name,
    mass:
      mass && massM
        ? {
            ...mass,
            published: `${formatPublished(massM)} ${unitText(massM.unit)}`,
            source: sourceOf(massM),
          }
        : null,
    radius: radiusM ? knownIn(radiusM, "R_sun") : null,
    temperature: temperatureOf(ms),
  };
}

/**
 * The situation, from the two systems as the API answered them and the step's state; or why
 * there is none. `needs` is the planets the activity names: a catalog that drops one, or its
 * distance or year, gives a reason, not a page that fails.
 */
export function situationOf(
  answers: { host: SystemAnswer; sun: SystemAnswer },
  state: Pick<KeplerState, "marked">,
  needs?: Needs,
): Situation | Problem {
  const { host: hostAnswer, sun: sunAnswer } = answers;
  if ("error" in hostAnswer) {
    return { title: "No system to draw", text: hostAnswer.error.message };
  }
  if ("error" in sunAnswer) {
    return { title: "The Sun's planets didn't load", text: sunAnswer.error.message };
  }
  const host = hostOf(hostAnswer);
  const planets = orbitsOf(hostAnswer);
  const sun = orbitsOf(sunAnswer);
  if (planets.length < 2) {
    return {
      title: `Not enough planets around ${host.name}`,
      text: "Comparing orbits takes at least two planets with a published distance and year.",
    };
  }
  const lacks = (orbits: Orbit[], wanted: readonly string[] = []) =>
    wanted.filter((label) => !orbits.some((o) => o.label === label));
  const missing = [
    ...lacks(planets, needs?.host).map((label) => `${host.name} ${label}`),
    ...lacks(sun, needs?.sun),
  ];
  if (missing.length > 0) {
    return {
      title: "Some of this activity's planets are missing",
      text: `The catalogs give no distance and year for ${missing.join(", ")} right now, and the questions need every planet they name. Please tell your instructor.`,
    };
  }
  const labels = planets.map((p) => p.label);
  const marked = markedOf(state);
  return {
    host,
    planets,
    sun,
    sunTemperature: temperatureOf(sunAnswer.data.stars[0]?.measurements ?? []),
    marked: marked === null ? labels : labels.filter((l) => marked.includes(l)),
    daysPerYear: q(1, "yr").to("d").value,
  };
}

export const isProblem = (s: Situation | Problem): s is Problem => "title" in s;

// --- The lab's types ------------------------------------------------------------------------

/** The planets an activity names: the star's by label, the Sun's by name. */
export interface Needs {
  host: readonly string[];
  sun: readonly string[];
}

export type KeplerStep = Step<Situation, KeplerState> & {
  /**
   * Why the step can't be asked of the page's values, or null when it can: for a step whose
   * right answer rests on where the values came from, which a new release may change.
   */
  unasked?: (s: Situation) => Problem | null;
};

export interface KeplerActivity extends Activity<Situation, KeplerState> {
  steps: KeplerStep[];
  needs?: Needs;
}

/** An activity of a lab, run on the instrument: the page hands it over (routes/_lab/labs/). */
export interface KeplerLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: KeplerActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

// --- What a question works out ----------------------------------------------------------

/**
 * A planet of the star by its label ("f"), else of the Sun by its name ("Mars"). Throws for one
 * that isn't there, which is the activity's mistake: it left the planet out of its `needs`.
 */
export function planetOf(s: Situation, label: string): Orbit {
  const found =
    s.planets.find((p) => p.label === label) ?? s.sun.find((p) => p.label === label) ?? null;
  if (!found) throw new Error(`No planet ${label} on the page.`);
  return found;
}

/** Whether the page has a planet by that label or name. */
export const hasPlanet = (s: Situation, label: string) =>
  s.planets.some((p) => p.label === label) || s.sun.some((p) => p.label === label);

/** A planet's year, in years. */
export function years(s: Situation, o: Orbit): Known {
  return {
    value: o.days.value / s.daysPerYear,
    error: o.days.error === null ? null : o.days.error / s.daysPerYear,
  };
}

/**
 * a³ ÷ P², with a in AU and P in years: by Newton's form of Kepler's third law, the mass of
 * the star and the planet together, in Suns (OpenStax Astronomy 2e, section 3.3). Its error
 * follows from the distance's and the year's, to first order; none where either has none.
 */
export function cubeOverSquare(s: Situation, o: Orbit): Known {
  const year = years(s, o);
  const value = o.au.value ** 3 / year.value ** 2;
  const error =
    o.au.error === null || year.error === null
      ? null
      : value * Math.hypot((3 * o.au.error) / o.au.value, (2 * year.error) / year.value);
  return { value, error };
}

/** a³ ÷ P² as the page prints it: rounded to its error, else to four digits. */
export function cubeOverSquareText(s: Situation, o: Orbit) {
  const { value, error } = cubeOverSquare(s, o);
  const rounded = error === null ? null : roundToUncertainty(value, error);
  return rounded ? `${rounded.value} ± ${rounded.error}` : roundToSignificant(value, 4);
}

/** The least and the most a³ ÷ P² any of a star's planets gives. */
export function spread(s: Situation, of: "host" | "sun"): [number, number] {
  const values = (of === "host" ? s.planets : s.sun).map((o) => cubeOverSquare(s, o).value);
  return [Math.min(...values), Math.max(...values)];
}

/** Whether the star's published mass and every one of its planets' distances are one paper's. */
export function valuesFrom(s: Situation, paper: string) {
  return s.host.mass?.source === paper && s.planets.every((o) => o.sources.au === paper);
}

/** How many times as far from its star one planet is as another. */
export function timesAsFar(s: Situation, planet: string, other: string) {
  return planetOf(s, planet).au.value / planetOf(s, other).au.value;
}

/** How many times as long one planet's year is as another's. */
export function timesAsLong(s: Situation, planet: string, other: string) {
  return planetOf(s, planet).days.value / planetOf(s, other).days.value;
}

/**
 * The most any of the star's planets' a³ ÷ P² differs from its published mass, as a share of
 * the mass, in percent. Null without a published mass.
 */
export function largestDifference(s: Situation): number | null {
  const mass = s.host.mass;
  if (!mass) return null;
  const [least, most] = spread(s, "host");
  return (100 * Math.max(Math.abs(least - mass.value), Math.abs(most - mass.value))) / mass.value;
}

/** A value's error as a percentage of it; NaN for one with none. */
export function percentError({ value, error }: Known) {
  return error === null ? NaN : (100 * error) / value;
}

/** How many of the star's radii a planet is from it, from the published distance and radius. */
export function starRadiiOut(s: Situation, label: string) {
  const radius = s.host.radius;
  if (!radius) return NaN;
  return q(planetOf(s, label).au.value, "AU").to("R_sun").value / radius.value;
}

/** How many times as heavy the Sun is as the star, by its published mass. */
export function sunsPerStar(s: Situation) {
  return s.host.mass ? 1 / s.host.mass.value : NaN;
}

/**
 * How long a planet would take to go around the star at a distance, in days, if the star had
 * the mass its planets give: P = √(a³ ÷ M), with M their mean a³ ÷ P².
 */
export function yearAt(s: Situation, au: number, of: "host" | "sun") {
  const mass = meanMass(s, of);
  return Math.sqrt(au ** 3 / mass) * s.daysPerYear;
}

/** The mean a³ ÷ P² of a star's planets, in Suns: the mass they give it. */
export function meanMass(s: Situation, of: "host" | "sun") {
  const orbits = of === "host" ? s.planets : s.sun;
  return orbits.reduce((sum, o) => sum + cubeOverSquare(s, o).value, 0) / orbits.length;
}
