// The magnitudes instrument as a lab runs it: stars by how bright they look and how far away
// they are. Its state (as a step's address holds it), its situation (what an answer is checked
// against) and the sums a question asks for. The engine (components/labs/engine.ts) does the
// rest. No activity is named here: lab content lives apart (lib/labs.ts), and MagnitudesView
// runs whichever one it's handed.
import { distanceModulusPc, q } from "@arcosmos/astronomy";
import { NAKED_EYE_G } from "#/components/apps/hr/plot";
import { SUN } from "#/components/apps/hr/scales";
import type { Activity, Checked, Problem, Step } from "#/components/labs/engine";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import { timesBrighter, type Folded, type Group, type MagStar, type Stars } from "./model";

/**
 * The keys of the instrument's state in a step's address. The activity's route keeps these,
 * as plain values, and hands them to parseLabSearch.
 */
export const SEARCH_KEYS: readonly string[] = ["show", "set", "after", "adds", "mark", "pick"];

/**
 * How the stars are laid out:
 * - `sky`: in a row from the brightest-looking to the faintest, each as high as its magnitude;
 * - `distance`: across by how far away each is, still as bright as it looks;
 * - `ten`: each as bright as it would look from 10 parsecs, its absolute magnitude.
 */
export const SHOWS = ["sky", "distance", "ten"] as const;
export type Show = (typeof SHOWS)[number];

/** Which stars are drawn: the brightest in the sky, the nearest to the Sun, or both lists. */
export const SETS = ["brightest", "nearest", "both"] as const;
export type StarSet = (typeof SETS)[number];

/** The lab's state, as a step sets it and its URL holds it. */
export interface MagnitudesState {
  show: Show;
  set: StarSet;
  /** How the stars are laid out once the step is answered. */
  after?: Show;
  /** Which stars are drawn once the step is answered. */
  adds?: StarSet;
  /** Stars to point out, by name, "|" between them: named first, and ringed. */
  mark?: string;
  /** The star the student has picked, by its key (MagStar.key). */
  pick?: string;
}

const oneOf = <T extends string>(ids: readonly T[], raw: unknown) => ids.find((id) => id === raw);

/** The state a URL's search gives: the brightest stars as they look, where it names nothing. */
export function parseLabSearch(search: Record<string, unknown>): MagnitudesState {
  const after = oneOf(SHOWS, search.after);
  const adds = oneOf(SETS, search.adds);
  const text = (raw: unknown) => (typeof raw === "string" && raw.trim() ? raw.trim() : undefined);
  const mark = text(search.mark);
  const pick = text(search.pick);
  return {
    show: oneOf(SHOWS, search.show) ?? "sky",
    set: oneOf(SETS, search.set) ?? "brightest",
    ...(after && { after }),
    ...(adds && { adds }),
    ...(mark && { mark }),
    ...(pick && { pick }),
  };
}

/** The names a state points out. */
export const marksOf = (state: Pick<MagnitudesState, "mark">) =>
  state.mark ? state.mark.split("|").filter(Boolean) : [];

/** Whether a star is drawn in a set. */
export function inSet(star: MagStar, set: StarSet) {
  if (set === "both") return true;
  return set === "brightest" ? star.brightRank !== null : star.nearRank !== null;
}

/**
 * The distance absolute magnitude is defined at, in parsecs: how bright a star would look
 * from 10 parsecs.
 */
export const STANDARD_PC = 10;

/** What the instrument shows when a question is answered: all an answer is checked against. */
export interface Situation {
  /** Every star of both lists, each once. */
  stars: MagStar[];
  /** Keys, brightest first. */
  brightest: string[];
  /** Keys, nearest first. */
  nearest: string[];
  /** The brightest stars the API places at no distance, by name, which aren't drawn. */
  unplaced: string[];
  /** The stars counted with a brighter one the eye can't split them from (Toliman, Sirius B). */
  folded: Folded[];
  /** The brown dwarfs as near as the nearest stars, by name, which aren't counted as stars. */
  brownDwarfs: string[];
  /** The faintest magnitude seen without a telescope, about: 6. */
  eye: number;
  /** The Sun's absolute G (Casagrande & VandenBerg 2018). */
  sun: number;
  /** 10 parsecs in light-years. */
  standardLy: number;
  /** The star picked on the drawing, if any. */
  picked: MagStar | null;
}

/** The situation, from the stars as drawn and the star picked. */
export function situationOf(stars: Stars, pick: string | undefined): Situation {
  return {
    ...stars,
    eye: NAKED_EYE_G,
    sun: SUN.absoluteG,
    standardLy: q(STANDARD_PC, "pc").to("ly").value,
    picked: stars.stars.find((s) => s.key === pick) ?? null,
  };
}

export type MagnitudesActivity = Activity<Situation, MagnitudesState>;
export type MagnitudesStep = Step<Situation, MagnitudesState>;

/** An activity of a lab, run on the instrument: the page hands it over (routes/_lab/labs/). */
export interface MagnitudesLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: MagnitudesActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

// --- What a question works out ----------------------------------------------------------

/** A star by its name, as the API gives it. Throws for one that isn't drawn: a lab's mistake. */
export function starNamed(s: Situation, name: string): MagStar {
  const star = s.stars.find((x) => x.name === name);
  if (!star) throw new Error(`No star named ${name} is drawn.`);
  return star;
}

/** The stars of a list, in its order. */
export function listOf(s: Situation, group: Group): MagStar[] {
  const keys = group === "brightest" ? s.brightest : s.nearest;
  return keys.map((key) => s.stars.find((star) => star.key === key)!);
}

/** The stars of a list that look brighter than the eye's limit. */
export function seenByEye(s: Situation, group: Group) {
  return listOf(s, group).filter((star) => star.g !== null && star.g.value < s.eye);
}

/** The stars of a list with no G in its catalog. */
export function withoutG(s: Situation, group: Group) {
  return listOf(s, group).filter((star) => star.g === null);
}

/** How many times as bright one star looks as another. */
export function looksTimesBrighter(s: Situation, star: string, than: string) {
  return timesBrighter(starNamed(s, star).g!.value, starNamed(s, than).g!.value);
}

/** The farthest of the nearest stars, in light-years: how far the nearest list reaches. */
export function nearestReachLy(s: Situation) {
  return Math.max(...listOf(s, "nearest").map((star) => star.ly.value));
}

/** The brightest stars that lie no farther away than the farthest of the nearest. */
export function brightestThatNear(s: Situation) {
  const reach = nearestReachLy(s);
  return listOf(s, "brightest").filter((star) => star.ly.value <= reach);
}

/** The brightest stars that lie farther, nearest first. */
export function brightestFarther(s: Situation) {
  const reach = nearestReachLy(s);
  return listOf(s, "brightest")
    .filter((star) => star.ly.value > reach)
    .sort((a, b) => a.ly.value - b.ly.value);
}

/** How many times fainter a star would look from 10 parsecs than it does: below 1 if it's farther. */
export function timesFainterFromTen(s: Situation, name: string) {
  // How bright it looks against how bright it would look from there: m against m − μ.
  const { pc } = starNamed(s, name);
  return timesBrighter(distanceModulusPc(pc.value), 0);
}

/** How many times a star's light in G the Sun's is. */
export function timesTheSun(s: Situation, star: MagStar) {
  return timesBrighter(star.absG!.value, s.sun);
}

/** The stars of a list that give off more light in G than the Sun. */
export function outshineSun(s: Situation, group: Group) {
  return listOf(s, group).filter((star) => star.absG !== null && star.absG.value < s.sun);
}

/** The drawn star that gives off the most light, by its absolute G. */
export function mostLight(s: Situation): MagStar {
  return s.stars
    .filter((star) => star.absG !== null)
    .reduce((best, star) => (star.absG!.value < best.absG!.value ? star : best));
}

/**
 * The stars that could be the one giving off the most light: whose absolute G lies within twice
 * the combined uncertainty of the most luminous's, most luminous first. Their distances aren't
 * known well enough to put them in order.
 */
export function mostLightTied(s: Situation): MagStar[] {
  const best = mostLight(s);
  const sigma = (star: MagStar) => star.absG!.error ?? 0;
  return s.stars
    .filter(
      (star) =>
        star.absG !== null &&
        star.absG.value - best.absG!.value <= 2 * Math.hypot(sigma(star), sigma(best)),
    )
    .sort((a, b) => a.absG!.value - b.absG!.value);
}

/**
 * A task: pick the star that gives off the most light. Right for any star the uncertainties
 * can't tell from the most luminous. `wrong` says, of a wrong pick, how much less it gives off.
 */
export function pickMostLight(ask: string, wrong: (s: Situation, star: MagStar) => string) {
  return {
    kind: "task" as const,
    ask,
    submit: "Check my star",
    check: (s: Situation): Checked | Problem => {
      const star = s.picked;
      if (!star) return { problem: "Pick a star first: click or tap it, or choose it below." };
      if (!star.absG) {
        return { problem: `${star.name} has no absolute magnitude to compare. Pick another.` };
      }
      const right = mostLightTied(s).includes(star);
      const looksBright = star.brightRank !== null && star.brightRank <= 5;
      return {
        answer: star.name,
        verdict: right ? "correct" : "incorrect",
        feedback: right ? "That's right." : wrong(s, star),
        data: {
          value: star.absG.value,
          actual: mostLight(s).absG!.value,
          group: right
            ? "Picked one of the most luminous"
            : looksBright
              ? "Picked a star that looks bright"
              : star.nearRank !== null
                ? "Picked one of the nearest"
                : "Picked another star",
        },
      };
    },
  };
}
