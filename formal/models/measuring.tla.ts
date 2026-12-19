// On the neighborhood and the Milky Way map, the distance shown is the picked star's own,
// however late its answer comes: pick(), measure() and toggleMeasuring().
// @models frontend/src/components/apps/neighborhood/NeighborhoodView.tsx pick measure toggleMeasuring measureRun
// @models frontend/src/components/apps/gaia/GaiaView.tsx pick measure toggleMeasuring measureRun
// @control A_PICK_ENDS_THE_RUN=false breaks theDistanceShownIsFromThePickedStar
//
// A click that ended a measurement left its request current, so its answer was drawn from
// whichever star was picked next.
const A_PICK_ENDS_THE_RUN = true; // pick() ends a measurement with toggleMeasuring(false)

type Star = "A" | "B" | "C";
interface Measurement {
  to: Star;
  status: "pending" | "done";
  from: Star | null;
}

let selected: Star | null = null;
let measuring = false;
let measurement: Measurement | null = null;
let measureRun = 0;
/** Distance requests in flight: the run that asked, and the stars asked about. */
let asked: { run: number; from: Star; to: Star }[] = [];

/** pick(): a click on one of the map's own stars. */
export function click(key: Star): void {
  if (measuring && selected !== null && key !== selected) {
    if (asked.length >= 2) return; // bound: two requests in flight
    measureRun = measureRun + 1; // measure(): const run = ++measureRun.current
    measurement = { to: key, status: "pending", from: null };
    asked = [...asked, { run: measureRun, from: selected, to: key }];
    return;
  }
  selected = key;
  if (A_PICK_ENDS_THE_RUN) measureRun = measureRun + 1;
  measuring = false;
  measurement = null;
}
/** The Measure, Another star, Done and Cancel buttons. */
export function toggleMeasuring(on: boolean): void {
  if (selected === null) return;
  measureRun = measureRun + 1;
  measuring = on;
  measurement = null;
}
/** clear(): the card's close button, or Escape. */
export function clear(): void {
  measureRun = measureRun + 1;
  measuring = false;
  measurement = null;
  selected = null;
}
/** measure(), after its await: the API's answer, in any order. */
export function answer(i: 0 | 1): void {
  if (i >= asked.length) return;
  const { run, from, to } = asked[i];
  asked = asked.filter((_, j) => j !== i);
  if (run === measureRun) measurement = { to, status: "done", from };
}
/** @constraint */
export function fewRuns(): boolean {
  return measureRun <= 5;
}

export function theDistanceShownIsFromThePickedStar(): boolean {
  if (selected === null || measurement === null || measurement.status !== "done") return true;
  return measurement.from === selected;
}
