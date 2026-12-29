// The H-R diagram as a lab's instrument: what it shows when a question is answered (its
// situation), and the tasks only it can check, a box drawn around a group and a star picked
// from one. The engine (components/labs/engine.ts) does the rest. No activity is named here:
// lab content lives apart (lib/labs.ts), and the diagram runs whichever one it is handed.
import type { Activity, Checked, Problem, Question, Step } from "#/components/labs/engine";
import { rounded } from "#/components/labs/engine";
import type { PageLink } from "#/components/labs/LabStep";
import type { ReportSource } from "#/components/labs/report";
import type { Box, Census, Plotted } from "./plot";
import { isGiant, isWhiteDwarf } from "./scales";
import type { HrSearch } from "./search";

/** The diagram's three groups, by the census's rough lines (scales.ts). */
export type Region = "whiteDwarfs" | "giants" | "mainSequence";

/** Each group as a sentence names it: "the white dwarfs", "among the giants". */
export const REGION_NAMES: Record<Region, { many: string; where: string }> = {
  whiteDwarfs: { many: "white dwarfs", where: "among the white dwarfs" },
  giants: { many: "giants", where: "among the giants" },
  mainSequence: { many: "main-sequence stars", where: "on the main sequence" },
};

export function regionOf(bpRp: number, absoluteG: number): Region {
  if (isWhiteDwarf(bpRp, absoluteG)) return "whiteDwarfs";
  return isGiant(bpRp, absoluteG) ? "giants" : "mainSequence";
}

/** A count of stars, in all and by group. */
export interface Tally {
  total: number;
  whiteDwarfs: number;
  giants: number;
  mainSequence: number;
}

/** The shown stars inside a box, by group. */
export function tally(p: Plotted, mask: Uint8Array, box: Box): Tally {
  const result: Tally = { total: 0, whiteDwarfs: 0, giants: 0, mainSequence: 0 };
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const x = p.bpRp[i];
    const y = p.absoluteG[i];
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
    result.total++;
    result[regionOf(x, y)]++;
  }
  return result;
}

/** How many plotted stars lie within `pc` of the Sun, whatever the filters show. */
export function countWithin(p: Plotted, pc: number) {
  let n = 0;
  for (let i = 0; i < p.count; i++) if (p.distance[i] <= pc) n++;
  return n;
}

/** The picked star, where the diagram has it. */
export interface Place {
  label: string;
  bpRp: number;
  absoluteG: number;
  /** Parsecs from the Sun; null for the Sun itself. */
  distancePc: number | null;
}

/** What the diagram shows when a question is answered: all an answer is checked against. */
export interface Situation {
  census: Census;
  /** The shown stars inside the selection, or null without one. */
  selected: Tally | null;
  /** The selection itself. */
  box: Box | null;
  pick: Place | null;
  /** How many plotted stars lie within this many parsecs of the Sun, whatever the filters. */
  within: (pc: number) => number;
}

/** An activity on the diagram: each step sets the diagram's state, as its URL holds it. */
export type HrActivity = Activity<Situation, HrSearch>;
export type HrStep = Step<Situation, HrSearch>;

/** An activity of a lab, run on the diagram: the page hands it over (routes/_lab/labs/). */
export interface HrLab {
  /** The lab's id, which with the activity's names the saved answers. */
  id: string;
  activity: HrActivity;
  /** The step shown, from 0; one past the last is the report. */
  index: number;
  /** The page of the step at an index, with that step's whole diagram. */
  link: (index: number) => PageLink;
  source: ReportSource;
}

/** The shown stars of a group. */
export function shownOf(census: Census, region: Region) {
  return region === "mainSequence"
    ? census.shown - census.whiteDwarfs - census.giants
    : census[region];
}

const count = (n: number) => n.toLocaleString("en-US");
const percent = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((100 * part) / whole)}%` : "0%";

/** A box whose middle is redder than this, around the main sequence, is around its red dwarfs. */
const RED_DWARFS_FROM = 1.8;

/** What a box was drawn around, for a class's results: the same words for every box like it. */
function boxGroup(region: Region, right: boolean, all: number, tally: Tally, box: Box | null) {
  const { many } = REGION_NAMES[region];
  if (right) return `Boxed the ${many}`;
  const { total } = tally;
  if (total === 0) return "Boxed an empty part of the diagram";
  const held = tally[region];
  if (held >= SELECT_HELD * all) return `Boxed the ${many} and too much else`;
  // Mostly some other group's stars, and not many of the group asked for.
  if (held < 0.5 * total && held < 0.5 * all) {
    const other = (Object.keys(REGION_NAMES) as Region[])
      .filter((r) => r !== region)
      .reduce((a, b) => (tally[b] > tally[a] ? b : a));
    const red = box !== null && (box.x0 + box.x1) / 2 > RED_DWARFS_FROM;
    return `Boxed the ${other === "mainSequence" && red ? "red dwarfs" : REGION_NAMES[other].many} instead`;
  }
  return `Boxed only some of the ${many}`;
}

/** A box must hold this share of its group, as a rectangle around a slanted group can. */
export const SELECT_HELD = 0.7;
/** And this share of what it holds must be the group. */
export const SELECT_PURE = 0.6;

/** The tool a select task offers: the diagram's box selection (HrView's `tools`). */
export const BRUSH_TOOL = "brush";

/**
 * The tool a pick task offers beside a click: a cursor the arrow keys move (HrView's `tools`),
 * so a star can be picked with the keyboard alone.
 */
export const PICK_TOOL = "cursor";

/** A box drawn around a group: it must hold most of the group, and little else. */
export function selectRegion(region: Region, ask: string): Question<Situation> {
  const { many } = REGION_NAMES[region];
  return {
    kind: "task",
    ask,
    submit: "Check my box",
    tool: BRUSH_TOOL,
    check: (s): Checked | Problem => {
      if (!s.selected) {
        return {
          problem:
            "Draw a box on the diagram first: press “Draw a box”, or hold Shift and drag across it.",
        };
      }
      const all = shownOf(s.census, region);
      if (all === 0) return { problem: `The diagram shows no ${many} with these filters.` };
      const { total } = s.selected;
      const held = s.selected[region];
      const others = total - held;
      const right = total > 0 && held >= SELECT_HELD * all && held >= SELECT_PURE * total;
      const summary = `Your box holds ${count(total)} ${total === 1 ? "star" : "stars"}: ${count(held)} of the ${count(all)} ${many} shown (${percent(held, all)}), and ${count(others)} other ${others === 1 ? "star" : "stars"}.`;
      return {
        answer: `A box holding ${count(total)} stars, ${count(held)} of them ${many}`,
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? summary
          : `${summary} ${
              held < SELECT_HELD * all
                ? `It misses too many of the ${many}: draw it again, wider.`
                : "It takes in too many other stars: draw it again, tighter."
            }`,
        data: {
          group: boxGroup(region, right, all, s.selected, s.box),
          ...(s.box && { box: s.box }),
        },
      };
    },
  };
}

/** A star of a group, picked. */
export function pickRegion(region: Region, ask: string): Question<Situation> {
  return {
    kind: "task",
    ask,
    submit: "Check my pick",
    tool: PICK_TOOL,
    check: (s): Checked | Problem => {
      if (!s.pick)
        return {
          problem:
            "Pick a star on the diagram first: click one, or press “Pick with the keyboard”.",
        };
      const at = regionOf(s.pick.bpRp, s.pick.absoluteG);
      const right = at === region;
      const place = `${s.pick.label} is at BP − RP ${rounded(s.pick.bpRp)} and absolute G ${rounded(s.pick.absoluteG)}`;
      return {
        answer: s.pick.label,
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? `${place}, ${REGION_NAMES[at].where}.`
          : `${place}, which is ${REGION_NAMES[at].where}. Pick another.`,
        data: { group: `Picked a star ${REGION_NAMES[at].where}` },
      };
    },
  };
}
