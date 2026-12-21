// A log–log plot's geometry: what it shows, where a value falls on screen and back, how it pans
// and zooms, how it fits a set of points, and the ticks its axes mark. Nothing here knows what
// is plotted, so a chart of any two positive quantities (an exoplanet's mass and radius, its
// period and its star's temperature) can use it.

/**
 * What the plot shows, in log10 of each quantity: `x0` at the left edge to `x1` at the right,
 * `y0` at the bottom to `y1` at the top.
 */
export interface LogView {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The part of the canvas the plot fills, CSS pixels. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far a view may zoom: the least and most decades across, and up. */
export interface Spans {
  x: readonly [number, number];
  y: readonly [number, number];
}

/** A view of values (not their logs): `x` from lo to hi across, `y` from lo to hi up. */
export function viewOf(x: readonly [number, number], y: readonly [number, number]): LogView {
  return { x0: Math.log10(x[0]), x1: Math.log10(x[1]), y0: Math.log10(y[0]), y1: Math.log10(y[1]) };
}

/** Where a value (not its log) falls on screen. */
export function toScreen(view: LogView, r: Rect, x: number, y: number): [number, number] {
  return [
    r.left + ((Math.log10(x) - view.x0) / (view.x1 - view.x0)) * r.width,
    r.top + ((view.y1 - Math.log10(y)) / (view.y1 - view.y0)) * r.height,
  ];
}

/** The value (not its log) at a point on screen. */
export function toData(view: LogView, r: Rect, sx: number, sy: number): [number, number] {
  return [
    10 ** (view.x0 + ((sx - r.left) / r.width) * (view.x1 - view.x0)),
    10 ** (view.y1 - ((sy - r.top) / r.height) * (view.y1 - view.y0)),
  ];
}

/** Whether a value lies in the view. */
export function inView(view: LogView, x: number, y: number) {
  const lx = Math.log10(x);
  const ly = Math.log10(y);
  return lx >= view.x0 && lx <= view.x1 && ly >= view.y0 && ly <= view.y1;
}

/** The view moved by a share of its width and height: positive moves the plot right and down. */
export function panBy(view: LogView, fx: number, fy: number): LogView {
  const dx = fx * (view.x1 - view.x0);
  const dy = fy * (view.y1 - view.y0);
  return { x0: view.x0 - dx, x1: view.x1 - dx, y0: view.y0 + dy, y1: view.y1 + dy };
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/**
 * The view zoomed by `factor` (above 1 closer) about the point at a share `fx` across and `fy`
 * down, which stays where it is. Each axis keeps within its spans.
 */
export function zoomAbout(
  view: LogView,
  fx: number,
  fy: number,
  factor: number,
  spans: Spans,
): LogView {
  const spanX = view.x1 - view.x0;
  const spanY = view.y1 - view.y0;
  const nextX = clamp(spanX / factor, spans.x);
  const nextY = clamp(spanY / factor, spans.y);
  const px = view.x0 + fx * spanX;
  const py = view.y1 - fy * spanY;
  const x0 = px - fx * nextX;
  const y1 = py + fy * nextY;
  return { x0, x1: x0 + nextX, y0: y1 - nextY, y1 };
}

/**
 * The view that holds every point (values, not logs), each kept `margin` decades from the
 * edges, and at least `least` decades across and up, centered on them. Null for no points.
 */
export function fitView(
  points: readonly (readonly [number, number])[],
  { margin = 0.15, least = [1, 0.6] }: { margin?: number; least?: readonly [number, number] } = {},
): LogView | null {
  const xs = points.map(([x]) => Math.log10(x)).filter(Number.isFinite);
  const ys = points.map(([, y]) => Math.log10(y)).filter(Number.isFinite);
  if (xs.length === 0 || ys.length === 0) return null;
  const around = (values: number[], least: number): [number, number] => {
    const lo = Math.min(...values) - margin;
    const hi = Math.max(...values) + margin;
    const grow = Math.max(0, least - (hi - lo)) / 2;
    return [lo - grow, hi + grow];
  };
  const [x0, x1] = around(xs, least[0]);
  const [y0, y1] = around(ys, least[1]);
  return { x0, x1, y0, y1 };
}

/**
 * The view made to fill a rectangle without stretching either axis past what's asked: the
 * axis with room to spare widens about its middle, so a decade is as long across as up where
 * `square` is set. Otherwise the view as it is.
 */
export function shapeTo(view: LogView, r: Rect, square: boolean): LogView {
  if (!square || r.width <= 0 || r.height <= 0) return view;
  const perX = r.width / (view.x1 - view.x0);
  const perY = r.height / (view.y1 - view.y0);
  if (perX > perY) {
    const span = r.width / perY;
    const mid = (view.x0 + view.x1) / 2;
    return { ...view, x0: mid - span / 2, x1: mid + span / 2 };
  }
  const span = r.height / perX;
  const mid = (view.y0 + view.y1) / 2;
  return { ...view, y0: mid - span / 2, y1: mid + span / 2 };
}

/** A tick on a log axis: its value, and whether it's a power of ten. */
export interface Tick {
  value: number;
  major: boolean;
}

/**
 * The values a log axis marks between lo and hi (logs): every power of ten, or every second
 * one when the axis is crowded, and 2 and 5 between them when each decade has the room (more
 * still when the view is zoomed far in).
 */
export function logTicks(lo: number, hi: number, pixels: number): Tick[] {
  const decades = hi - lo;
  const perDecade = pixels / Math.max(decades, 1e-9);
  const steps =
    perDecade >= 450
      ? [1, 1.5, 2, 3, 4, 5, 7]
      : perDecade >= 150
        ? [1, 2, 5]
        : perDecade >= 90
          ? [1, 3]
          : [1];
  const every = perDecade < 28 ? 2 : 1;
  const ticks: Tick[] = [];
  for (let d = Math.floor(lo); d <= Math.ceil(hi); d++) {
    for (const s of steps) {
      const at = d + Math.log10(s);
      if (at < lo || at > hi) continue;
      if (s === 1 && d % every !== 0) continue;
      ticks.push({ value: Number((10 ** at).toPrecision(2)), major: s === 1 });
    }
  }
  return ticks;
}

/** A tick's value as an axis writes it: 10,000, 1, 0.01. */
export function tickLabel(value: number) {
  return value >= 1 ? value.toLocaleString("en-US") : String(value);
}

/** The point nearest a place on screen within `reach` pixels, by its index, or -1. */
export function nearestPoint(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  view: LogView,
  r: Rect,
  sx: number,
  sy: number,
  reach: number,
  skip?: (index: number) => boolean,
) {
  let best = -1;
  let bestAway = reach;
  for (let i = 0; i < xs.length; i++) {
    if (skip?.(i)) continue;
    const [px, py] = toScreen(view, r, xs[i], ys[i]);
    const away = Math.hypot(px - sx, py - sy);
    if (away <= bestAway) {
      best = i;
      bestAway = away;
    }
  }
  return best;
}
