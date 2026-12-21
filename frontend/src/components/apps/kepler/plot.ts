// The Kepler instrument's geometry: where a planet goes around its star at a moment, how fast
// the drawing runs, and the plot's axes. Everything here is for drawing: nothing computed here
// is printed as a measurement, and an axis's numbers are its furniture, not data.
import {
  eccentricAnomaly,
  niceTicks,
  roundLabel,
  startingAnomaly,
  trueAnomaly,
} from "#/components/apps/system/orbits";
import type { Box } from "#/components/apps/viewport/insets";
import type { Orbit } from "./lab";

// --- The orbits -----------------------------------------------------------------------------

/** How long the drawing takes to send the innermost planet once around, in seconds. */
export const INNERMOST_SECONDS = 3;

/** How many seconds of the drawing a day of the planets' takes. */
export function secondsPerDay(orbits: Orbit[]) {
  const fastest = Math.min(...orbits.map((o) => o.days.value));
  return INNERMOST_SECONDS / fastest;
}

/**
 * Where a planet is, `days` after the drawing starts, in au from its star: on its ellipse,
 * the star at a focus, moving as Kepler's second law has it. Where each starts, and which way
 * its orbit points, are made up (the API publishes neither), spread so no two start together.
 */
export function positionAt(o: Orbit, index: number, days: number) {
  const mean = startingAnomaly(index) + (2 * Math.PI * days) / o.days.value;
  const E = eccentricAnomaly(mean % (2 * Math.PI), o.e);
  const nu = trueAnomaly(E, o.e);
  const r = (o.au.value * (1 - o.e ** 2)) / (1 + o.e * Math.cos(nu));
  // Each orbit's long axis turned by its own made-up angle.
  const turn = startingAnomaly(index + 7);
  return { x: r * Math.cos(nu + turn), y: r * Math.sin(nu + turn) };
}

/** An orbit's ellipse, in au: its center (the star at a focus), half its axes, and its turn. */
export function ellipseOf(o: Orbit, index: number) {
  const a = o.au.value;
  const turn = startingAnomaly(index + 7);
  const c = a * o.e;
  return {
    cx: -c * Math.cos(turn),
    cy: -c * Math.sin(turn),
    rx: a,
    ry: a * Math.sqrt(1 - o.e ** 2),
    degrees: (turn * 180) / Math.PI,
  };
}

/** How far out the drawing must reach, in au: every planet's farthest point. */
export function reachOf(orbits: Orbit[]) {
  return Math.max(...orbits.map((o) => o.au.value * (1 + o.e)));
}

// --- The plot -------------------------------------------------------------------------------

/** One of the plot's axes, in its own unit: au across, days or years up. */
export interface Axis {
  log: boolean;
  min: number;
  max: number;
}

/** An axis from 0 to a round number above every value, or from one power of ten to another. */
export function axisOver(values: number[], log: boolean): Axis {
  const least = Math.min(...values);
  const most = Math.max(...values);
  if (log) {
    return {
      log,
      min: 10 ** Math.floor(Math.log10(least / 1.3)),
      max: 10 ** Math.ceil(Math.log10(most * 1.3)),
    };
  }
  const { ticks, step } = niceTicks(0, most * 1.08);
  const top = ticks[ticks.length - 1];
  return { log, min: 0, max: top >= most * 1.04 ? top : top + step };
}

/** Where a value falls along an axis, from 0 at its start to 1 at its end. */
export function along(axis: Axis, value: number) {
  if (!axis.log) return (value - axis.min) / (axis.max - axis.min);
  return Math.log10(value / axis.min) / Math.log10(axis.max / axis.min);
}

/** An axis's ticks, each with its label; a log axis's minor ticks have none. */
export function ticksOf(axis: Axis): { value: number; label: string | null }[] {
  if (axis.log) {
    const ticks: { value: number; label: string | null }[] = [];
    const first = Math.round(Math.log10(axis.min));
    const last = Math.round(Math.log10(axis.max));
    for (let power = first; power <= last; power++) {
      const decade = 10 ** power;
      ticks.push({ value: decade, label: decadeLabel(power) });
      if (power < last) {
        for (let m = 2; m <= 9; m++) ticks.push({ value: m * decade, label: null });
      }
    }
    return ticks;
  }
  const { ticks, decimals } = niceTicks(axis.min, axis.max);
  return ticks.map((value) => ({ value, label: roundLabel(value, decimals) }));
}

/** A power of ten as an axis labels it: 0.001, 0.01, 0.1, 1, 10, 100, 1,000. */
function decadeLabel(power: number) {
  return power >= 0 ? (10 ** power).toLocaleString("en-US") : `0.${"0".repeat(-power - 1)}1`;
}

/**
 * The band of a frame `height` tall that the lab's pieces (the steps, the headline, the
 * sources) leave free across its whole width: below those in its upper half, above those in
 * its lower.
 */
export function openBand(pieces: Box[], height: number): { top: number; bottom: number } {
  let top = 0;
  let bottom = height;
  for (const box of pieces) {
    if ((box.top + box.bottom) / 2 < height / 2) top = Math.max(top, box.bottom);
    else bottom = Math.min(bottom, box.top);
  }
  return { top, bottom: Math.max(top, bottom) };
}
