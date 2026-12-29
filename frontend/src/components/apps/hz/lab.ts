// The habitable zone as a lab's instrument, in two views: the chart of every planet's
// starlight against its star's temperature (HzView), and one system's orbits with its zone
// (the system viewer's SystemView). Here is what either shows when a question is answered
// (its situation), and the tasks only they can check: planets picked against the zone, a box
// drawn around a group, a planet picked by stated rules. The engine
// (components/labs/engine.ts) does the rest. No activity is named here: lab content lives
// apart (lib/labs.ts), and the views run whichever one they're handed.
import {
  habitableZone,
  habitableZoneFlux,
  NOMINAL_SOLAR_TEMPERATURE,
  type HabitableZoneLimit,
  type HabitableZonePlace,
} from "@arcosmos/astronomy";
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
import { zoneViewOf, type ZoneView } from "#/components/apps/system/search";
import {
  isConservative,
  isOptimistic,
  MODEL_COOLEST,
  MODEL_HOTTEST,
  PLACES,
  ROCKY_MAX,
  type Census,
  type Counts,
  type Plotted,
  type SizeClass,
} from "./chart";
import type { Pick } from "./HzChart";
import { NO_LIMIT } from "./planets";
import { parseSearch, type HzSearch } from "./search";
import type { SolarPlanet } from "./solar";

/** The lab's state, as a step sets it and its URL holds it. */
export interface HzLabState extends HzSearch, ZoneView {
  /**
   * `system`: the system viewer, on the system `q` names (the Sun's without one), with its
   * zone (`zone`, `sun`, `star`). The chart when left out, with `q` a planet or star on it.
   */
  view?: "system";
  /** In the system view, the planet whose card is shown, by its canonical name. */
  compare?: string;
}

/** A search value as a string: the router parses search values as JSON, so ?q=31 is a number. */
function text(raw: unknown) {
  return typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
}

/** The lab's state a URL's search gives: the chart's search, and the system view's. */
export function parseLabSearch(search: Record<string, unknown>): HzLabState {
  const compare = text(search.compare);
  return {
    ...parseSearch(search),
    ...zoneViewOf(search),
    ...(search.view === "system" && { view: "system" as const }),
    ...(compare && { compare }),
  };
}

/** The two zones a question can ask about. */
export type ZoneModel = "conservative" | "optimistic";

/** Each zone as a sentence names it, and the edges that bound it. */
export const ZONE_MODELS: Record<
  ZoneModel,
  { name: string; inner: HabitableZoneLimit; outer: HabitableZoneLimit }
> = {
  conservative: {
    name: "the conservative zone",
    inner: "runawayGreenhouse",
    outer: "maximumGreenhouse",
  },
  optimistic: { name: "the optimistic zone", inner: "recentVenus", outer: "earlyMars" },
};

/** Whether a place lies in a zone. The optimistic zone holds the conservative one. */
export function inZone(place: HabitableZonePlace, model: ZoneModel) {
  return model === "conservative" ? isConservative(place) : isOptimistic(place);
}

/** A planet picked, as the view it was picked in places it. */
export interface PickedPlanet {
  name: string;
  /**
   * The starlight it receives, S⊕: on the chart the archive's, as published; in the system
   * view, and for the Sun's planets, its star's luminosity over its orbit's size squared.
   */
  starlight: number;
  /** Its star's temperature, K. */
  temperature: number;
  place: HabitableZonePlace;
  /** Its star lies outside the model's range, and is placed by the nearest end's edges. */
  clamped: boolean;
  /** Earth radii; null where none is published. */
  radius: number | null;
  /** True when the archive calculated the radius from the mass. */
  radiusCalculated: boolean;
  /** One of the Sun's planets. */
  solar: boolean;
}

/** A pick on the chart as a lab checks it: a plotted planet's values as published, or one of the Sun's. */
export function chartPick(
  pick: Pick,
  plotted: Plotted | null,
  solar: readonly SolarPlanet[],
): PickedPlanet | null {
  if (pick.kind === "solar") {
    const s = solar.find((p) => p.id === pick.id);
    return s
      ? {
          name: s.label,
          starlight: s.starlight,
          temperature: s.temperature,
          place: s.place,
          clamped: false,
          radius: s.radius,
          radiusCalculated: false,
          solar: true,
        }
      : null;
  }
  if (!plotted || pick.index < 0 || pick.index >= plotted.count) return null;
  const i = pick.index;
  const row = plotted.rows[i];
  const { insolation_flux: flux, radius } = plotted.planets.values;
  const r = radius.limit[row] === NO_LIMIT ? radius.value[row] : NaN;
  return {
    name: plotted.planets.name[row],
    starlight: flux.value[row],
    temperature: plotted.y[i],
    place: PLACES[plotted.place[i]],
    clamped: plotted.clamped[i] === 1,
    radius: r > 0 ? r : null,
    radiusCalculated: plotted.radiusCalculated[i] === 1,
    solar: false,
  };
}

/** The system view's system: the star the zone is drawn for, and where each planet lies. */
export interface SystemSituation {
  host: string;
  /** L☉. */
  luminosity: number;
  /** K. */
  temperature: number;
  /** The star lies outside the model's range, and has the nearest end's zone. */
  clamped: boolean;
  /** The zone's edges, AU. */
  edges: Record<HabitableZoneLimit, number>;
  /** The planets drawn, nearest first. */
  planets: { name: string; a: number; starlight: number; place: HabitableZonePlace }[];
}

/** What the lab's instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  view: "chart" | "system";
  /** The chart's counts of the planets shown, the box's among them; null in the system view. */
  census: Census | null;
  /** The box drawn on the chart: log10 of the starlight across, and the star's temperature. */
  box: { x0: number; x1: number; y0: number; y1: number } | null;
  /** The planets picked, in order: the chart keeps one, the system view every one marked. */
  picks: PickedPlanet[];
  /** The system shown; null on the chart, or where no zone can be drawn. */
  system: SystemSituation | null;
}

/** An activity on the instrument: each step sets its state, as its URL holds it. */
export type HzActivity = Activity<Situation, HzLabState>;
export type HzStep = Step<Situation, HzLabState>;

/**
 * An activity of a lab, run on the chart or the system view: the page hands it over
 * (routes/_lab/labs/).
 */
export interface HzLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: HzActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index, with that step's whole state. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

/** The Sun's habitable zone, from its nominal temperature and luminosity (IAU 2015 B3). */
export const SUN_ZONE = habitableZone(NOMINAL_SOLAR_TEMPERATURE, 1);

/** Where one edge lies, in starlight (S⊕), for a star of this temperature. */
export function edgeStarlight(limit: HabitableZoneLimit, temperature: number) {
  return habitableZoneFlux(temperature).flux[limit];
}

const count = (n: number) => n.toLocaleString("en-US");
const percent = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((100 * part) / whole)}%` : "0%";
/** Names in a sentence: "e, f and g". */
function listed(names: string[]) {
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A system's star as a sentence names it: "the Sun", "TRAPPIST-1". */
export const hostName = (host: string) => (host === "Sun" ? "the Sun" : host);

/** A picked planet's place, in a sentence. */
export function describePick(p: PickedPlanet) {
  return `${p.name} gets ${rounded(p.starlight)} times Earth's starlight from a ${count(Math.round(p.temperature))} K star`;
}

/** Where a place lies, as feedback says it. */
const PLACE_WORDS: Record<HabitableZonePlace, string> = {
  interior: "inside the zone's inner edge, with too much starlight",
  optimisticInner: "in the optimistic zone, nearer the star than the conservative one",
  conservative: "in the conservative zone",
  optimisticOuter: "in the optimistic zone, beyond the conservative one",
  exterior: "beyond the zone's outer edge, with too little starlight",
};

/** Where a place lies, as a class's results name it. */
const PLACE_GROUPS: Record<HabitableZonePlace, string> = {
  interior: "too close to its star",
  optimisticInner: "in the optimistic zone only, on the hot side",
  conservative: "in the conservative zone",
  optimisticOuter: "in the optimistic zone only, on the cold side",
  exterior: "too far from its star",
};

const pickFirst = (s: Situation): Problem => ({
  problem:
    s.view === "chart"
      ? "Pick a planet on the chart first: click one, or press “Pick with the keyboard”."
      : "Click a planet on the diagram first.",
});

/** The tool a select task offers: the chart's box selection (HzView's `tools`). */
export const BRUSH_TOOL = "brush";

/**
 * The tool a pick task offers beside a click: a cursor the arrow keys move (HzView's `tools`),
 * so a planet can be picked with the keyboard alone.
 */
export const PICK_TOOL = "cursor";

/** A box must hold this share of its group, as the H–R lab's boxes must. */
export const SELECT_HELD = 0.7;
/** And this share of what it holds must be the group. */
export const SELECT_PURE = 0.6;

/** One planet, picked: right when it lies in the zone. */
export function pickInZone(model: ZoneModel, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my pick",
    tool: PICK_TOOL,
    check: (s): Checked | Problem => {
      const p = s.picks.at(-1);
      if (!p) return pickFirst(s);
      const right = inZone(p.place, model);
      const where = `${describePick(p)}, so it lies ${PLACE_WORDS[p.place]}`;
      return {
        answer: p.name,
        verdict: right ? "correct" : "incorrect",
        feedback: right ? `${where}.` : `${where}. Pick another.`,
        data: { group: `Picked a planet ${PLACE_GROUPS[p.place]}` },
      };
    },
  };
}

/**
 * Every planet of the system shown that lies in the zone, and no other, each marked by a
 * click on the diagram. Right when the marked planets are exactly those.
 */
export function pickAllInZone(model: ZoneModel, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my planets",
    check: (s): Checked | Problem => {
      if (!s.system) return { problem: "The system and its zone are still loading." };
      if (s.picks.length === 0) {
        return {
          problem: "Mark the planets first: press their names above, or click them on the diagram.",
        };
      }
      const { name } = ZONE_MODELS[model];
      const wanted = s.system.planets.filter((p) => inZone(p.place, model)).map((p) => p.name);
      const marked = s.picks.map((p) => p.name);
      const missing = wanted.filter((n) => !marked.includes(n));
      const extra = marked.filter((n) => !wanted.includes(n));
      const right = missing.length === 0 && extra.length === 0;
      const { inner, outer } = ZONE_MODELS[model];
      const edges = `${rounded(s.system.edges[inner])} to ${rounded(s.system.edges[outer])} AU from ${hostName(s.system.host)}`;
      const wrong = [
        extra.length > 0
          ? `${listed(extra)} ${extra.length === 1 ? "lies" : "lie"} outside ${name}.`
          : "",
        missing.length > 0
          ? `${missing.length === 1 ? "A planet" : `${missing.length} planets`} in it ${missing.length === 1 ? "isn't" : "aren't"} marked.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      return {
        answer: listed(marked),
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? `${listed(wanted)}: ${wanted.length === 1 ? "it lies" : "each lies"} in ${name}, ${edges}.`
          : `${wrong} ${name.charAt(0).toUpperCase()}${name.slice(1)} runs ${edges}. Click or press a planet again to unmark it.`,
        // Marked in any order, the same planets are the same answer.
        data: { group: `Marked ${listed([...marked].sort((a, b) => a.localeCompare(b)))}` },
      };
    },
  };
}

/** The shown planets of these sizes in the zone, among some counts. */
function groupOf(counts: Counts, model: ZoneModel, sizes: readonly SizeClass[]) {
  return sizes.reduce((n, size) => n + counts.bySize[size][model], 0);
}

/**
 * A box drawn on the chart around the planets of these sizes in the zone: it must hold most
 * of them, and little else.
 */
export function selectZone(
  {
    model,
    sizes,
    group,
  }: {
    model: ZoneModel;
    sizes: readonly SizeClass[];
    /** The group, as a sentence names it: "rocky planets in the optimistic zone". */
    group: string;
  },
  ask: string,
): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my box",
    tool: BRUSH_TOOL,
    check: (s): Checked | Problem => {
      if (!s.census) return { problem: "The planets are still loading." };
      const { selected } = s.census;
      if (!selected) {
        return {
          problem:
            "Draw a box on the chart first: press “Draw a box”, or hold Shift and drag across it.",
        };
      }
      const all = groupOf(s.census, model, sizes);
      if (all === 0) return { problem: `The chart shows no ${group} with these filters.` };
      const held = groupOf(selected, model, sizes);
      const { total } = selected;
      const others = total - held;
      const right = total > 0 && held >= SELECT_HELD * all && held >= SELECT_PURE * total;
      const summary = `Your box holds ${count(total)} ${total === 1 ? "planet" : "planets"}: ${count(held)} of the ${count(all)} ${group} shown (${percent(held, all)}), and ${count(others)} other ${others === 1 ? "planet" : "planets"}.`;
      return {
        answer: `A box holding ${count(total)} planets, ${count(held)} of them ${group}`,
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? summary
          : `${summary} ${
              held < SELECT_HELD * all
                ? `It misses too many of the ${group}: draw it again, wider.`
                : "It takes in too many other planets: draw it again, tighter."
            }`,
        data: {
          group: right
            ? `Boxed the ${group}`
            : total === 0
              ? "Boxed an empty part of the chart"
              : held >= SELECT_HELD * all
                ? `Boxed the ${group} and too much else`
                : held < 0.1 * all
                  ? `Boxed somewhere else: hardly any ${group}`
                  : `Boxed only some of the ${group}`,
          ...(s.box && { box: s.box }),
        },
      };
    },
  };
}

/** A rule a picked planet is checked against, as a sentence names it. */
export interface Rule {
  label: string;
  test: (p: PickedPlanet) => boolean;
}

/** Rules a lab can check a pick against. */
export const RULES = {
  inZone: (model: ZoneModel): Rule => ({
    label: `in ${ZONE_MODELS[model].name}`,
    test: (p) => inZone(p.place, model),
  }),
  /** A radius a paper measured, of at most this many Earth radii. */
  measuredRadiusAtMost: (radius = ROCKY_MAX): Rule => ({
    label: `a measured radius of ${radius} Earth radii or less`,
    test: (p) => p.radius !== null && !p.radiusCalculated && p.radius <= radius,
  }),
  /** A star the model covers, so its place isn't an extrapolation. */
  starInModel: {
    label: `a star the model covers (${count(MODEL_COOLEST)} to ${count(MODEL_HOTTEST)} K)`,
    test: (p) => !p.clamped,
  } satisfies Rule,
  /** Not one of the Sun's own planets. */
  exoplanet: {
    label: "a planet of another star",
    test: (p) => !p.solar,
  } satisfies Rule,
  /**
   * Within this factor of Earth's starlight, either way: 1.25 is 0.8 to 1.25 times. A factor,
   * not a share, so as much less counts as as much more, and the label gives the two ends: "within
   * 25%" reads as 0.75 to 1.25.
   */
  starlightLikeEarth: (factor: number): Rule => ({
    label: `starlight from ${rounded(1 / factor)} to ${rounded(factor)} times Earth's`,
    test: (p) => p.starlight >= 1 / factor && p.starlight <= factor,
  }),
  /** A star cooler than the Sun by at least this many kelvin. */
  starCoolerBy: (kelvin: number): Rule => ({
    label: `a star at least ${count(kelvin)} K cooler than the Sun`,
    test: (p) => p.temperature <= NOMINAL_SOLAR_TEMPERATURE - kelvin,
  }),
};

/** One planet, picked and checked against stated rules: right when it meets every one. */
export function pickByRules(rules: Rule[], ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my pick",
    tool: PICK_TOOL,
    check: (s): Checked | Problem => {
      const p = s.picks.at(-1);
      if (!p) return pickFirst(s);
      const results = rules.map((rule) => ({ rule, met: rule.test(p) }));
      const right = results.every((r) => r.met);
      const met = results.filter((r) => r.met).map((r) => r.rule.label);
      const unmet = results.filter((r) => !r.met).map((r) => r.rule.label);
      return {
        answer: p.name,
        verdict: right ? "correct" : "incorrect",
        feedback: `${describePick(p)}, ${PLACE_WORDS[p.place]}. ${
          right
            ? `It has all of these: ${listed(met)}.`
            : `It lacks ${listed(unmet)}${met.length > 0 ? `, though it has ${listed(met)}` : ""}. Pick another.`
        }`,
        data: {
          group: right ? "Picked one that fits every rule" : `Picked one without ${listed(unmet)}`,
        },
      };
    },
  };
}
