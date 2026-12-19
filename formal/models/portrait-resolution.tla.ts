// A portrait's resolution stays within what its screen allows, and a level it left for being
// too slow isn't tried again for 30 s. The real ResolutionGovernor and pixelRange, on screens
// that may change size, with a GPU that takes 0.3 to 5 ms per million pixels.
// @models frontend/src/components/apps/portrait/resolution.ts ResolutionGovernor pixelRange
// @control BLOCK=60000 breaks noStepReturnsToALevelJustLeft
import { ResolutionGovernor, pixelRange } from "../../frontend/src/components/apps/portrait/resolution.ts";

const BLOCK = 30000; // ms
const SCREENS = { laptop: pixelRange(1200000, 1), large: pixelRange(3340000, 1), phone: pixelRange(300000, 3) };
type Screen = "laptop" | "large" | "phone";
const COST = { cheap: 0.3, middling: 1.5, dear: 5 }; // ms per million pixels

let screen: Screen = "laptop";
let governor = new ResolutionGovernor(8.3, SCREENS.laptop.start);
let now = 0;
let drawing = 0; // ms of it spent drawing
let leftLevel = Infinity;
let leftAt = -Infinity;
let broke = false;

/** Nine frames at one cost, which decide a step. */
export function frames(cost: "cheap" | "middling" | "dear"): void {
  for (let i = 0; i < 9; i++) {
    now += 125;
    drawing += 125;
    const before = governor.pixels;
    const next = governor.sample((COST[cost] * before) / 1e6, before, now, SCREENS[screen]);
    if (next === null) continue;
    if (next < before) {
      leftLevel = before;
      leftAt = now;
    }
    if (next > before && next >= leftLevel && now - leftAt < BLOCK) broke = true;
    if (next === before) broke = true; // a step that isn't one
  }
}
export function resize(to: Screen): void {
  screen = to;
  governor.fit(SCREENS[to]);
}
/** Nothing is drawn for a while, so a block is nearly or just over. */
export function rest(): void {
  now += 28000;
}
/** @constraint */
export function fourWindowsAndARest(): boolean {
  return drawing <= 3375 && now - drawing <= 28000;
}

export function pixelsStayInRange(): boolean {
  const r = SCREENS[screen];
  return governor.pixels >= r.base && (governor.pixels <= r.native || governor.pixels === r.top);
}
export function noStepReturnsToALevelJustLeft(): boolean {
  return !broke;
}
