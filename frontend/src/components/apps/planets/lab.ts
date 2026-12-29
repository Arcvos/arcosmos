// The planets instrument as a lab runs it: exoplanets by their masses and sizes. Its state (as a
// step's address holds it), its situation (what an answer is checked against), its tasks, and
// the sums a question asks for. The engine (components/labs/engine.ts) does the rest. No
// activity is named here: lab content lives apart (lib/labs.ts), and PlanetsView runs
// whichever one it's handed.
import {
  rounded,
  type Activity,
  type Checked,
  type Problem,
  type Question,
  type Step,
} from "#/components/labs/engine";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import { listInProse } from "#/components/apps/head-text";
import {
  densityOf,
  factsOf,
  JUPITER,
  LEFT_OUT,
  type Density,
  type LeftOut,
  type PlanetFacts,
  type Selected,
} from "./data";
import {
  COMPOSITION_LABELS,
  COMPOSITION_PLACES,
  compositionMeans,
  compositionOf,
  COMPOSITIONS,
  MODELS,
  radiiAt,
  radiusOn,
  type Composition,
  type ModelId,
} from "./models";

// --- State ----------------------------------------------------------------------------

/** What a step can draw over Earth and Jupiter, which are always drawn. */
export type Layer = "planets" | "density" | "models" | "classes";
export const LAYERS: readonly Layer[] = ["planets", "density", "models", "classes"];

/**
 * The views a step can open on: every planet, Earth and Jupiter, the small planets (to about
 * 30 Earth masses), or the ringed planets and Earth.
 */
export type Fit = "all" | "yardsticks" | "small" | "ringed";
export const FITS: readonly Fit[] = ["all", "yardsticks", "small", "ringed"];

/**
 * The keys of the instrument's state in a step's address. The activity's route keeps these,
 * as plain values, and hands them to parseLabSearch.
 */
export const SEARCH_KEYS: readonly string[] = ["show", "after", "ring", "fit", "at", "mark"];

/** The lab's state, as a step sets it and its URL holds it. */
export interface PlanetsState {
  /** What's drawn besides Earth and Jupiter, layers between commas: "planets,density". */
  show?: string;
  /** What's drawn too once the step is answered, the same way. */
  after?: string;
  /** Planets ringed and named, by the archive's names, with "|" between them. */
  ring?: string;
  /** The view the step opens on; every planet where it names none. */
  fit?: Fit;
  /** A planet of this mass and radius, in Earth's, to mark: "6,2". */
  at?: string;
  /** Each click on a planet marks or unmarks it, for a task that asks for some. */
  mark?: boolean;
}

/** A search value as a string: the router parses search values as JSON, so ?at=6 is a number. */
function text(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

/** The layers a value names, as written, unknown ones left out; empty for none. */
function layersText(raw: unknown) {
  return text(raw)
    .split(/[,\s]+/)
    .filter((layer): layer is Layer => (LAYERS as readonly string[]).includes(layer))
    .join(",");
}

/** The state a URL's search gives. */
export function parseLabSearch(search: Record<string, unknown>): PlanetsState {
  const state: PlanetsState = {};
  const show = layersText(search.show);
  if (show) state.show = show;
  const after = layersText(search.after);
  if (after) state.after = after;
  const ring = text(search.ring);
  if (ring) state.ring = ring;
  const fit = FITS.find((f) => f === text(search.fit));
  if (fit) state.fit = fit;
  if (pointOf(text(search.at))) state.at = text(search.at);
  if (search.mark === true || search.mark === "true") state.mark = true;
  return state;
}

/** What a step draws: its own layers, and its `after` ones once it's answered. */
export function layersOf(state: PlanetsState, answered: boolean): ReadonlySet<Layer> {
  const named = [state.show, answered ? state.after : undefined].join(",");
  return new Set(layersText(named).split(",").filter(Boolean) as Layer[]);
}

/** The planets a step rings, by the archive's names. */
export function ringedNames(state: PlanetsState): string[] {
  return (state.ring ?? "")
    .split("|")
    .map((name) => name.trim())
    .filter(Boolean);
}

/** The mass and radius `at` names, in Earth's, or null. */
export function pointOf(at: string | undefined): { mass: number; radius: number } | null {
  const match = /^\s*([\d.]+)\s*,\s*([\d.]+)\s*$/.exec(at ?? "");
  if (!match) return null;
  const [mass, radius] = [Number(match[1]), Number(match[2])];
  return mass > 0 && radius > 0 ? { mass, radius } : null;
}

// --- The situation ----------------------------------------------------------------------

/** Earth or Jupiter, the chart's yardsticks, as a planet's facts with exact values. */
function yardstick(name: "Earth" | "Jupiter", mass: number, radius: number): PlanetFacts {
  const m = { value: mass, plus: null, minus: null };
  const r = { value: radius, plus: null, minus: null };
  return {
    index: -1,
    name,
    id: null,
    host: "Sun",
    mass: m,
    radius: r,
    density: densityOf(m, r),
    composition: compositionOf(mass, radius),
    method: null,
    year: null,
  };
}

/** Earth: 1 and 1, the chart's units. */
export const EARTH_FACTS = yardstick("Earth", 1, 1);
/** Jupiter, at the IAU's nominal mass and its mean radius (JUPITER in data.ts). */
export const JUPITER_FACTS = yardstick("Jupiter", JUPITER.mass, JUPITER.radius);

/** Whether a planet's facts are Earth's or Jupiter's. */
export const isYardstick = (p: PlanetFacts) => p.index < 0;

/** A planet of a mass and radius the step makes up, with what the models give at its mass. */
export interface MadeUp {
  mass: number;
  radius: number;
  density: Density;
  composition: Composition | null;
  /** The radius of a planet of each material at its mass, Earth's. */
  radii: Record<ModelId, number | null>;
}

export function madeUpOf(point: { mass: number; radius: number }): MadeUp {
  const plain = (value: number) => ({ value, plus: null, minus: null });
  return {
    ...point,
    density: densityOf(plain(point.mass), plain(point.radius)),
    composition: compositionOf(point.mass, point.radius),
    radii: radiiAt(point.mass),
  };
}

/** What the instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  /** The archive's planets. */
  total: number;
  /** The planets on the chart: a measured mass and a measured radius each. */
  planets: PlanetFacts[];
  /** How many of the rest are left out, for each reason. */
  left: Record<LeftOut, number>;
  /** The planets on the chart by how they were found, in GET /exoplanets's words. */
  byMethod: Record<string, number>;
  earth: PlanetFacts;
  jupiter: PlanetFacts;
  /** The planets the step rings, in its order: a name not on the chart is left out. */
  ringed: PlanetFacts[];
  /** What's picked: a planet, Earth or Jupiter. */
  picked: PlanetFacts | null;
  /** The planets marked, in the order marked. */
  marked: PlanetFacts[];
  /** The made-up planet the step marks. */
  madeUp: MadeUp | null;
}

/** The situation before anything is picked or marked: every planet, and none ringed. */
export function baseSituation(selected: Selected): Situation {
  const planets = Array.from({ length: selected.placed.count }, (_, i) =>
    factsOf(selected.placed, i),
  );
  const byMethod: Record<string, number> = {};
  for (const p of planets) {
    const method = p.method ?? "unknown";
    byMethod[method] = (byMethod[method] ?? 0) + 1;
  }
  return {
    total: selected.total,
    planets,
    left: selected.left,
    byMethod,
    earth: EARTH_FACTS,
    jupiter: JUPITER_FACTS,
    ringed: [],
    picked: null,
    marked: [],
    madeUp: null,
  };
}

/** The placed planet a name names, as the archive writes it, or null. */
export function planetNamed(s: Situation, name: string) {
  return s.planets.find((p) => p.name === name) ?? null;
}

/** The situation as a step sets it: its ringed planets and its made-up one. */
export function withStep(s: Situation, state: PlanetsState): Situation {
  const point = pointOf(state.at);
  return {
    ...s,
    ringed: ringedNames(state).flatMap((name) => planetNamed(s, name) ?? []),
    madeUp: point && madeUpOf(point),
  };
}

// --- Sums -----------------------------------------------------------------------------

/** How many Earths would fill Jupiter's volume: its radius, in Earth's, cubed. */
export function earthsInJupiter(s: Situation) {
  return s.jupiter.radius.value ** 3;
}

/** How many times as dense as planet `b` planet `a` is, by name; null where either is missing. */
export function densityRatio(s: Situation, a: string, b: string) {
  const pa = a === "Jupiter" ? s.jupiter : a === "Earth" ? s.earth : planetNamed(s, a);
  const pb = b === "Jupiter" ? s.jupiter : b === "Earth" ? s.earth : planetNamed(s, b);
  return pa && pb ? pa.density.earths.value / pb.density.earths.value : null;
}

/** The planets on the chart less dense than this, g/cm³. */
export function lessDenseThan(s: Situation, gcm3: number) {
  return s.planets.filter((p) => p.density.gcm3.value < gcm3);
}

/** How many planets on the chart the models put in each composition. */
export function compositionCounts(s: Situation): Record<Composition, number> {
  const counts: Record<Composition, number> = { dense: 0, rock: 0, between: 0, gas: 0 };
  for (const p of s.planets) if (p.composition) counts[p.composition]++;
  return counts;
}

/** Counts by composition, with every planet counted, those past the models' reach too. */
export type Tally = Record<Composition, number> & { total: number };

/**
 * Whether a planet's errors reach across a curve, so it could be sorted otherwise: sorted at
 * the densest its errors allow (the most mass, the least radius) and at the least dense, it
 * isn't sorted the same both times. Missing errors count as none.
 */
export function crossesACurve(p: PlanetFacts) {
  const { mass, radius } = p;
  const densest = compositionOf(mass.value + (mass.plus ?? 0), radius.value + (radius.minus ?? 0));
  const lightest = compositionOf(mass.value + (mass.minus ?? 0), radius.value + (radius.plus ?? 0));
  return densest !== p.composition || lightest !== p.composition;
}

/** How many planets on the chart as massive as `mass` (Earth's) or less have errors that reach across a curve. */
export function crossingBelow(s: Situation, mass: number) {
  return s.planets.filter((p) => p.mass.value <= mass && p.composition && crossesACurve(p)).length;
}

/**
 * The planets on the chart more massive than `mass` (Earth's), and those as massive or less,
 * each counted by what the models put it as.
 */
export function compositionsBy(s: Situation, mass: number) {
  const tally = (): Tally => ({ dense: 0, rock: 0, between: 0, gas: 0, total: 0 });
  const above = tally();
  const below = tally();
  for (const p of s.planets) {
    const side = p.mass.value > mass ? above : below;
    side.total++;
    if (p.composition) side[p.composition]++;
  }
  return { above, below };
}

/**
 * The planets on the chart from `lo` to `hi` times Earth's radius, each counted by what the
 * models put it as.
 */
export function compositionsBetween(s: Situation, lo: number, hi: number): Tally {
  const tally: Tally = { dense: 0, rock: 0, between: 0, gas: 0, total: 0 };
  for (const p of s.planets) {
    if (p.radius.value < lo || p.radius.value > hi) continue;
    tally.total++;
    if (p.composition) tally[p.composition]++;
  }
  return tally;
}

/** The planets on the chart wider than a model gives a planet of their mass, where its table reaches. */
export function aboveModel(s: Situation, model: ModelId) {
  return s.planets.filter((p) => {
    const radius = radiusOn(MODELS[model].curve, p.mass.value);
    return radius !== null && p.radius.value > radius;
  });
}

/**
 * The least and most massive of the planets on the chart this wide (radius from `lo` to `hi`,
 * Earth's), counting those whose mass is known to `precision` (a share of it) or better.
 */
export function massSpread(s: Situation, lo: number, hi: number, precision: number) {
  const known = s.planets.filter((p) => {
    const { value, plus, minus } = p.mass;
    const error = plus !== null && minus !== null ? Math.max(plus, -minus) : null;
    return (
      p.radius.value >= lo &&
      p.radius.value <= hi &&
      error !== null &&
      error > 0 &&
      error <= precision * value
    );
  });
  const masses = known.map((p) => p.mass.value);
  return masses.length > 0
    ? { count: known.length, least: Math.min(...masses), most: Math.max(...masses) }
    : null;
}

/** A share as a sentence gives it: "about one in four". */
export function aboutOneIn(part: number, whole: number) {
  const n = Math.round(whole / part);
  return part > 0 && n >= 2 ? `about one in ${NUMBER_WORDS[n] ?? n}` : null;
}

const NUMBER_WORDS: Record<number, string> = {
  2: "two",
  3: "three",
  4: "four",
  5: "five",
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
  10: "ten",
};

/** The reasons planets are left out, most first, as a sentence lists them. */
export function leftOutInProse(s: Situation, words: Record<LeftOut, { text: string }>) {
  return listInProse(
    [...LEFT_OUT]
      .sort((a, b) => s.left[b] - s.left[a])
      .filter((reason) => s.left[reason] > 0)
      .map((reason) => `${count(s.left[reason])} have ${words[reason].text}`),
  );
}

/** A count as a sentence prints it: 1,604. */
export const count = (n: number) => n.toLocaleString("en-US");

/**
 * A planet's mass and radius as a sentence gives them: an exoplanet's as published, "7.99 Earth
 * masses and 1.875 times Earth's width", Jupiter's as data.ts converts them (JUPITER), rounded.
 */
export function massAndSize(p: PlanetFacts) {
  const [mass, radius] = isYardstick(p)
    ? [rounded(p.mass.value), rounded(p.radius.value)]
    : [p.mass.value, p.radius.value];
  return `${mass} Earth masses and ${radius} times Earth's width`;
}

/** A density in Earth's, as feedback prints it. */
export const densityText = (p: PlanetFacts) => rounded(p.density.earths.value);

// --- Tasks ----------------------------------------------------------------------------

/** The chart's tool a pick offers: the keys' cursor (viewport/useChartKeys.tsx). */
export const PICK_TOOL = "cursor";

function pickFirst(): Problem {
  return { problem: "Pick a planet first: click one, or use Pick with the keyboard." };
}

/**
 * One planet, picked: right when it is less dense than `gcm3` (its density as worked out from
 * its published mass and radius). `what` names the density in words: "water".
 */
export function pickLessDense(gcm3: number, what: string, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my pick",
    tool: PICK_TOOL,
    check: (s): Checked | Problem => {
      const p = s.picked;
      if (!p) return pickFirst();
      const d = p.density.gcm3.value;
      const right = d < gcm3;
      const said = `${p.name}: ${massAndSize(p)}, so ${rounded(d)} g/cm³`;
      return {
        answer: p.name,
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? `${said}, less dense than ${what} (${rounded(gcm3)} g/cm³).`
          : `${said}, denser than ${what} (${rounded(gcm3)} g/cm³). Pick another: look above the line marked ${rounded(gcm3)} g/cm³.`,
        data: {
          group: right
            ? `Picked one less dense than ${what}`
            : isYardstick(p)
              ? `Picked ${p.name}`
              : `Picked one denser than ${what}`,
        },
      };
    },
  };
}

/**
 * Every ringed planet the models put in a composition, and no other, each marked by a click.
 * Right when the marked planets are exactly those.
 */
export function markComposition(composition: Composition, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my planets",
    check: (s): Checked | Problem => {
      if (s.ringed.length === 0) return { problem: "The ringed planets are still loading." };
      if (s.marked.length === 0) {
        return { problem: "Mark the planets first: click each on the chart, or press its button." };
      }
      const wanted = s.ringed.filter((p) => p.composition === composition).map((p) => p.name);
      const marked = s.marked.map((p) => p.name);
      const missing = wanted.filter((n) => !marked.includes(n));
      const ringed = s.ringed.map((p) => p.name);
      const extra = s.marked.filter((p) => ringed.includes(p.name) && !wanted.includes(p.name));
      const unringed = s.marked.filter((p) => !ringed.includes(p.name)).map((p) => p.name);
      const right = missing.length === 0 && extra.length === 0 && unringed.length === 0;
      const place = COMPOSITION_PLACES[composition];
      const wrong = [
        unringed.length > 0
          ? `${listInProse(unringed)} ${unringed.length === 1 ? "isn't one of" : "aren't among"} the ringed planets.`
          : "",
        extra.length > 0
          ? `${listInProse(extra.map((p, i) => `${p.name} ${i === 0 ? "lies " : ""}${p.composition ? COMPOSITION_PLACES[p.composition] : "beyond the models' reach"}`))}.`
          : "",
        missing.length > 0
          ? `${missing.length === 1 ? "A ringed planet" : `${missing.length} ringed planets`} ${place} ${missing.length === 1 ? "isn't" : "aren't"} marked.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      const plural = wanted.length !== 1;
      return {
        answer: listInProse(marked),
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? `${listInProse(wanted)} ${plural ? "all lie" : "lies"} ${place}: ${compositionMeans(composition, plural)}.`
          : `${wrong} Choose a planet again to unmark it.`,
        // Marked in any order, the same planets are the same answer.
        data: { group: `Marked ${listInProse([...marked].sort((a, b) => a.localeCompare(b)))}` },
      };
    },
  };
}

/** The compositions, in the order a legend lists them. */
export { COMPOSITIONS, COMPOSITION_LABELS, COMPOSITION_PLACES, compositionMeans };

// --- The activity ---------------------------------------------------------------------

export type PlanetsActivity = Activity<Situation, PlanetsState>;
export type PlanetsStep = Step<Situation, PlanetsState>;

/** An activity of a lab, run on the instrument: the page hands it over (routes/_lab/labs/). */
export interface PlanetsLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: PlanetsActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index. */
  link: (index: number) => PageLink;
  source: ReportSource;
}
