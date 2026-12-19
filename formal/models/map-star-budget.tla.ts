// The Milky Way map's star budget stays on its ladder, and a rung stepped down from isn't
// climbed back to within its 30 s block. The real BudgetGovernor, fed windows of frames.
// @models frontend/src/components/apps/gaia/field/budget.ts BudgetGovernor
// @control BLOCK=60000 breaks noRungIsClimbedBackToWithinItsBlock
import { BudgetGovernor } from "../../frontend/src/components/apps/gaia/field/budget.ts";

const BLOCK = 30000; // ms
const LADDER = [600000, 800000, 1000000];
let governor = new BudgetGovernor(LADDER);
let now = 0;
let drawing = 0; // ms of it spent drawing
/** When each rung was last stepped down from, and whether a climb broke its block. */
let leftAt: { [budget: number]: number } = {};
let climbedTooSoon = false;

/** 95 frames, all at one pace, drawing the whole budget. */
export function frames(gap: 16 | 40): void {
  for (let i = 0; i < 95; i++) {
    now += gap;
    drawing += gap;
    const before = governor.budget;
    const next = governor.observe({ now, gap, drawn: before, uploaded: false, target: 16 });
    if (next === null) continue;
    if (next < before) leftAt = { ...leftAt, [before]: now };
    else if (leftAt[next] !== undefined && now - leftAt[next] < BLOCK) climbedTooSoon = true;
  }
}
/** Nothing is drawn for a while, so a block is nearly or just over. */
export function rest(): void {
  now += 25000;
}
/** @constraint */
export function twelveSecondsOfDrawingAndARest(): boolean {
  return drawing <= 12000 && now - drawing <= 25000;
}

export function theBudgetStaysOnItsLadder(): boolean {
  return LADDER.includes(governor.budget);
}
export function noRungIsClimbedBackToWithinItsBlock(): boolean {
  return !climbedTooSoon;
}
