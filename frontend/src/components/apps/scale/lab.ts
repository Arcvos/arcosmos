// The scale of the universe as a lab's instrument: what its scenes show when a question is
// answered (its situation), worked out from the values they're drawn from, the sums a
// question asks for, and the task only it can check, a star picked by when its light left it.
// The engine (components/labs/engine.ts) does the rest. No activity is named here: lab
// content lives apart (lib/labs.ts), and ScaleView runs whichever one it's handed, or none,
// as /dev/scale does.
import { LIGHT_YEAR } from "@arcosmos/astronomy";
import {
  amount,
  diameterText,
  volumeRadiusKm,
  type ArticleSide,
  type PlanetOrbit,
} from "#/components/apps/sizes/article";
import { flatteningOf } from "#/components/apps/sizes/planet";
import { SOLAR_RADIUS_KM } from "#/components/apps/sizes/radius";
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
import { GALAXY_LY } from "./finale";
import type { FinalePick } from "./GaiaFinale";
import { auInKm, type Gulf } from "./gulf";
import { PROTOTYPE_BODIES, SCENE_IDS, type BodyName, type SceneId } from "./prototype";

/** The lab's state, as a step sets it and its URL holds it: the scene shown. */
export interface ScaleLabState {
  scene: SceneId;
}

/** The state a URL's search gives: the first scene, where it names none of them. */
export function parseLabSearch(search: Record<string, unknown>): ScaleLabState {
  return { scene: SCENE_IDS.find((id) => id === search.scene) ?? SCENE_IDS[0] };
}

/** How far a star is, in light-years, with its one-sigma error, if it has one. */
export interface LightYears {
  value: number;
  error: number | null;
}

/** A body of the chain, as it's drawn. */
export interface ScaleBody {
  name: string;
  /** Its radius, R☉: across its equator, as it's drawn, for one of the Sun's planets. */
  radius: number;
  /**
   * The radius of a sphere of its volume, R☉: one of the Sun's planets is flattened by its spin,
   * so its volume is from its equatorial and polar radii, (a²c)^⅓. Anything else's is its radius.
   */
  volumeRadius: number;
  /** How much shorter it is from pole to pole than across, as a share: 0 but for a planet. */
  flattening: number;
  /** Its radius's one-sigma error over the radius; null without one. */
  error: number | null;
  /** How wide it is, as its note says: "about 12,760 km". */
  across: string;
  /** Its distance from the Sun, for a star the API can place. */
  distance: LightYears | null;
}

/** What the instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  bodies: Record<BodyName, ScaleBody>;
  /** The planets' average distances from the Sun, km, nearest first; empty if they didn't load. */
  orbits: { name: string; km: number }[];
  /** The Galaxy's measures, light-years (finale.ts). */
  galaxy: { toCenter: number; across: number };
  /** The star picked on the map of the last scene. */
  picked: FinalePick | null;
  /** The year now, which a light's age is counted back from. */
  year: number;
}

/**
 * The situation, from the bodies as they're drawn, each by the name it was asked for by and
 * with its distance (gulf.ts). Null without every body the instrument's scenes have.
 */
export function situationOf({
  sides,
  orbits,
  picked,
  year,
}: {
  sides: readonly { query: string; side: ArticleSide; gulf: Gulf | null }[];
  orbits: readonly PlanetOrbit[];
  picked: FinalePick | null;
  year: number;
}): Situation | null {
  const bodies: Partial<Situation["bodies"]> = {};
  for (const name of PROTOTYPE_BODIES) {
    const found = sides.find((s) => s.query === name);
    if (!found) return null;
    const { side, gulf } = found;
    bodies[name] = {
      name: side.object.canonical_name,
      radius: side.radius.value,
      volumeRadius: volumeRadiusKm(side) / SOLAR_RADIUS_KM,
      flattening: flatteningOf(side.object),
      error: side.radius.relativeError || null,
      across: diameterText(side),
      distance: gulf && { value: gulf.years, error: gulf.yearsError },
    };
  }
  return {
    bodies: bodies as Situation["bodies"],
    orbits: orbits.map((o) => ({ name: o.name, km: auInKm(o.au) })),
    galaxy: GALAXY_LY,
    picked,
    year,
  };
}

/** An activity on the instrument: each step sets its scene, as its URL names it. */
export type ScaleActivity = Activity<Situation, ScaleLabState>;
export type ScaleStep = Step<Situation, ScaleLabState>;

/** An activity of a lab, run on the instrument: the page hands it over (routes/_lab/labs/). */
export interface ScaleLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: ScaleActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index, with its scene. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

// --- What a question works out ----------------------------------------------------------

/** How many times as wide one body is as another. */
export function widthRatio(s: Situation, larger: BodyName, smaller: BodyName) {
  return s.bodies[larger].radius / s.bodies[smaller].radius;
}

/**
 * How many of one body would fill another's volume: a flattened planet holds less than its width
 * cubed (Jupiter about 1,320 Earths, not 11.2³, about 1,400).
 */
export function volumeRatio(s: Situation, larger: BodyName, smaller: BodyName) {
  return (s.bodies[larger].volumeRadius / s.bodies[smaller].volumeRadius) ** 3;
}

/** The share of a star's light a body passing in front of it blocks, in percent: its disk's. */
export function blockedPercent(s: Situation, front: BodyName, star: BodyName) {
  return 100 * widthRatio(s, front, star) ** 2;
}

/** How many times less dense than the Sun a star of so many solar masses is, at its size. */
export function timesLessDense(s: Situation, star: BodyName, solarMasses: number) {
  return widthRatio(s, star, "Sun") ** 3 / solarMasses;
}

/** A body's radius, km. */
export function radiusKm(s: Situation, body: BodyName) {
  return s.bodies[body].radius * SOLAR_RADIUS_KM;
}

/** A star's distance from the Sun, km; null for one with none. */
export function distanceKm(s: Situation, star: BodyName) {
  const ly = s.bodies[star].distance?.value;
  return ly === undefined ? null : (ly * LIGHT_YEAR) / 1000;
}

/** How far the Sun is from a star, in widths of the Sun; null for a star with no distance. */
export function sunsApart(s: Situation, star: BodyName) {
  const km = distanceKm(s, star);
  return km === null ? null : km / (2 * radiusKm(s, "Sun"));
}

/** A planet's average distance from the Sun, km; null if the orbits didn't load. */
export function orbitKm(s: Situation, planet: string) {
  return s.orbits.find((o) => o.name === planet)?.km ?? null;
}

/** The planets whose orbits a body would reach past in the Sun's place, nearest first. */
export function swallowedBy(s: Situation, body: BodyName) {
  return s.orbits.filter((o) => o.km < radiusKm(s, body));
}

/** A length in a sentence, to three digits: "1.39 million km", "40.2 trillion km". */
export function kmInWords(km: number) {
  return `${rounded(km)} km`;
}

/** A distance in light-years in a sentence, to three digits: "562", "4.25". */
export function lightYearsInWords(ly: number) {
  return amount(ly, null, 3).text;
}

/** When light left a star so far away, in a sentence: "around the year 1464", "about 27,000 years ago". */
export function lightLeft(s: Situation, lightYears: number) {
  const year = Math.round(s.year - lightYears);
  return year > 0
    ? `around the year ${year}`
    : `about ${amount(lightYears, null, 2).text} years ago`;
}

/** A star picked on the map whose light set out before a year: one far enough away. */
export function pickSeenBefore(year: number, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my star",
    check: (s): Checked | Problem => {
      if (!s.picked)
        return { problem: "Pick a star first: click one on the map, or choose one by name." };
      const { name, lightYears } = s.picked;
      if (lightYears === null) {
        return { problem: `The map gives no distance for ${name}. Pick another star.` };
      }
      const right = s.year - lightYears < year;
      const told = `${name} is about ${lightYearsInWords(lightYears)} light-years away, so the light you see left it ${lightLeft(s, lightYears)}`;
      return {
        answer: `${name}, about ${lightYearsInWords(lightYears)} light-years away`,
        verdict: right ? "correct" : "incorrect",
        feedback: right ? `${told}.` : `${told}, after ${year}. Pick one farther away.`,
        data: { group: right ? "Picked a star far enough away" : "Picked a star too close" },
      };
    },
  };
}
