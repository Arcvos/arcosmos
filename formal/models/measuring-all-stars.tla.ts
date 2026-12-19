// With every star of the neighborhood shown ("All"), measuring to one whose record isn't here
// yet fetches it first. The distance shown is still the picked star's own.
// @models frontend/src/components/apps/neighborhood/NeighborhoodView.tsx pick measure fetchRecord measureRun
// @control RUN_TAKEN_AT_THE_CLICK=false breaks theDistanceShownIsFromThePickedStar
//
// The record's arrival started the measurement from the star picked at the click, even when
// another had been picked since.
const RUN_TAKEN_AT_THE_CLICK = true; // pick(): const run = ++measureRun.current, then compared

type Star = "A" | "B" | "X";
interface Measurement {
  to: Star;
  status: "pending" | "done";
  from: Star | null;
}

let selected: Star | null = null;
let measuring = false;
let measurement: Measurement | null = null;
let measureRun = 0;
/** X's record on its way: the star that was picked at the click, and the click's run. */
let fetching: { from: Star; run: number } | null = null;
let asked: { run: number; from: Star; to: Star } | null = null;

function measure(from: Star, to: Star): void {
  measureRun = measureRun + 1;
  measurement = { to, status: "pending", from: null };
  asked = { run: measureRun, from, to };
}

/** pick() of A or B, whose records are here. */
export function click(key: "A" | "B"): void {
  if (measuring && selected !== null && key !== selected) {
    if (asked !== null) return; // bound: one distance request at a time
    measure(selected, key);
    return;
  }
  selected = key;
  measureRun = measureRun + 1; // toggleMeasuring(false)
  measuring = false;
  measurement = null;
}
/** pick() of X while measuring. */
export function clickTheOneNotHere(): void {
  if (!measuring || selected === null || fetching !== null) return;
  if (RUN_TAKEN_AT_THE_CLICK) {
    measureRun = measureRun + 1;
    measurement = null;
  }
  fetching = { from: selected, run: measureRun };
}
/** fetchRecord() answers. */
export function recordArrives(): void {
  if (fetching === null || asked !== null) return;
  const { from, run } = fetching;
  fetching = null;
  if (run === measureRun || !RUN_TAKEN_AT_THE_CLICK) measure(from, "X");
}
export function toggleMeasuring(on: boolean): void {
  if (selected === null) return;
  measureRun = measureRun + 1;
  measuring = on;
  measurement = null;
}
export function answer(): void {
  if (asked === null) return;
  const { run, from, to } = asked;
  asked = null;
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
