// Draws the mass–radius chart on a 2D canvas: the grid and axes, lines of equal density, the
// models' curves, every planet as a point with its errors, Earth and Jupiter as yardsticks, and
// the ringed, marked, picked and hovered planets with their names. About 1,600 points, so the
// whole chart is drawn each frame. The colors are the drawing's own: each says what a curve or
// a planet is made of, as the card's legend says.
import type { Placed } from "./data";
import type { Layer } from "./lab";
import { MODEL_IDS, MODELS, massRange, radiusOn, type Composition, type ModelId } from "./models";
import { logTicks, tickLabel, toScreen, type LogView, type Rect } from "./plot";

/** Each model's color, densest warmest: iron to rock in the colors of rock, water blue, hydrogen lilac. */
export const MODEL_COLORS: Record<ModelId, string> = {
  iron: "#ff8f70",
  earthLike: "#ffb27a",
  rock: "#e6d3a3",
  water: "#7fc4ff",
  hydrogen: "#c3b3ff",
};

/**
 * Each composition's color, as its curve's: rock and iron, water or a little gas, thick gas;
 * and denser than iron, a deeper red than iron's curve so it stands apart from rock's.
 */
export const COMPOSITION_COLORS: Record<Composition, string> = {
  dense: "#ff5f57",
  rock: "#ffb27a",
  between: "#7fc4ff",
  gas: "#c3b3ff",
};

/** A planet's color before the compositions are shown. */
const PLAIN = "rgba(233, 227, 255, 0.78)";
const MUTED = "rgba(255, 255, 255, 0.55)";
const FAINT = "rgba(255, 255, 255, 0.07)";
const PICK = "#f3efff";
const EARTH = "#6fb7ff";
const JUPITER = "#e3b98c";

/** The densities the chart draws lines at, g/cm³. */
export const DENSITY_LINES = [0.1, 0.3, 1, 3, 10, 30];

/** A named point on the chart. */
export interface Mark {
  mass: number;
  radius: number;
  label: string;
}

export interface ChartState {
  view: LogView;
  rect: Rect;
  width: number;
  height: number;
  placed: Placed | null;
  /** Each placed planet's composition by the models, for coloring by it. */
  compositions: (Composition | null)[] | null;
  layers: ReadonlySet<Layer>;
  /** Earth's density, g/cm³: the chart's unit of density. */
  earthDensity: number;
  earth: Mark;
  jupiter: Mark;
  /** Placed planets ringed and named, by index. */
  ringed: number[];
  /** Placed planets marked, by index. */
  marked: ReadonlySet<number>;
  picked: Mark | null;
  hover: Mark | null;
  /** A made-up planet the step marks. */
  madeUp: Mark | null;
  fontFamily: string;
}

function inside(r: Rect, x: number, y: number, slack = 0) {
  return (
    x >= r.left - slack &&
    x <= r.left + r.width + slack &&
    y >= r.top - slack &&
    y <= r.top + r.height + slack
  );
}

function drawGrid(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { rect, view } = s;
  ctx.lineWidth = 1;
  ctx.strokeStyle = FAINT;
  ctx.beginPath();
  for (const { value } of logTicks(view.x0, view.x1, rect.width)) {
    const [x] = toScreen(view, rect, value, 1);
    ctx.moveTo(Math.round(x) + 0.5, rect.top);
    ctx.lineTo(Math.round(x) + 0.5, rect.top + rect.height);
  }
  for (const { value } of logTicks(view.y0, view.y1, rect.height)) {
    const [, y] = toScreen(view, rect, 1, value);
    ctx.moveTo(rect.left, Math.round(y) + 0.5);
    ctx.lineTo(rect.left + rect.width, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

/** Text along a line, outlined so it reads over the points: above it, or `below`. */
function textAlong(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  angle: number,
  color: string,
  align: CanvasTextAlign,
  below = false,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.textAlign = align;
  ctx.textBaseline = below ? "top" : "bottom";
  const off = below ? 3 : -3;
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(5, 6, 12, 0.85)";
  ctx.strokeText(text, 0, off);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, off);
  ctx.restore();
}

/** The density lines named first where their names crowd: water's, then outward from it. */
const DENSITY_NAME_ORDER = [1, 0.3, 3, 0.1, 10, 30];

type DensityEnds = Map<number, { a: [number, number]; b: [number, number] }>;

/**
 * The lines of equal density: a planet's radius grows as the cube root of its mass along each.
 * Gives where each crosses the view, for `nameDensity`.
 */
function drawDensity(ctx: CanvasRenderingContext2D, s: ChartState): DensityEnds {
  const { rect, view } = s;
  const lo = 10 ** view.x0;
  const hi = 10 ** view.x1;
  const ends: DensityEnds = new Map();
  for (const gcm3 of DENSITY_LINES) {
    const per = gcm3 / s.earthDensity;
    const radiusAt = (mass: number) => Math.cbrt(mass / per);
    const a = toScreen(view, rect, lo, radiusAt(lo));
    const b = toScreen(view, rect, hi, radiusAt(hi));
    const water = gcm3 === 1;
    ctx.setLineDash(water ? [] : [5, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = water ? "rgba(255, 255, 255, 0.38)" : "rgba(255, 255, 255, 0.2)";
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.setLineDash([]);
    ends.set(gcm3, { a, b });
  }
  return ends;
}

/** Where a name along a line could go: its anchor, its slant, and the boxes it takes. */
interface Spot {
  x: number;
  y: number;
  angle: number;
  align: "left" | "right";
  below: boolean;
  boxes: Taken[];
}

/**
 * The boxes a name along a line takes (`textAlong`'s), as a few small boxes on the screen, one
 * per stretch of it, so a slanted name doesn't claim the whole square around it.
 */
function boxesAlong(
  width: number,
  x: number,
  y: number,
  angle: number,
  align: "left" | "right",
  below: boolean,
): Taken[] {
  const height = 13;
  const top = below ? 3 : -3 - height;
  const start = align === "right" ? -width : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const stretches = Math.max(1, Math.ceil(width / height));
  const boxes: Taken[] = [];
  for (let i = 0; i < stretches; i++) {
    const u0 = start + (i * width) / stretches;
    const u1 = start + ((i + 1) * width) / stretches;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [u, v] of [
      [u0, top],
      [u1, top],
      [u0, top + height],
      [u1, top + height],
    ]) {
      xs.push(x + u * cos - v * sin);
      ys.push(y + u * sin + v * cos);
    }
    boxes.push({
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    });
  }
  return boxes;
}

function overlaps(b: Taken, taken: readonly Taken[]) {
  return taken.some(
    (t) => b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top,
  );
}

function clashes(boxes: readonly Taken[], taken: readonly Taken[]) {
  return boxes.some((b) => overlaps(b, taken));
}

function withinPlot(boxes: readonly Taken[], rect: Rect) {
  return boxes.every(
    (b) =>
      b.left >= rect.left + 2 &&
      b.right <= rect.left + rect.width - 2 &&
      b.top >= rect.top + 2 &&
      b.bottom <= rect.top + rect.height - 2,
  );
}

/**
 * Each density line's name, under it: near where it leaves the view at the top or the right, a
 * little farther back, else near where it comes in at the left or the bottom. A spot must be
 * clear of the other lines' names and of the planets' names and marks (`taken`). Drawn over the
 * planets, so a crowd doesn't hide it. Water's, which the activity reads, goes where only the
 * lines' names are clear of it if it must; another with no clear spot isn't drawn. Gives where
 * the names went.
 */
function nameDensity(
  ctx: CanvasRenderingContext2D,
  s: ChartState,
  ends: DensityEnds,
  taken: readonly Taken[],
): Taken[] {
  const { rect } = s;
  ctx.font = `11px ${s.fontFamily}`;
  const bottom = rect.top + rect.height;
  const names: Taken[] = [];
  for (const gcm3 of DENSITY_NAME_ORDER) {
    const line = ends.get(gcm3);
    if (!line) continue;
    const [ax, ay] = line.a;
    const [bx, by] = line.b;
    // The line runs up and to the right. Where it leaves the view: the top edge, else the right.
    const tOut = (rect.top - ay) / (by - ay);
    const [ex, ey] = tOut > 0 && tOut < 1 ? [ax + tOut * (bx - ax), rect.top] : [bx, by];
    // Where it comes in: the bottom edge, else the left.
    const tIn = (bottom - ay) / (by - ay);
    const [sx, sy] = tIn > 0 && tIn < 1 ? [ax + tIn * (bx - ax), bottom] : [ax, ay];
    if (!inside(rect, ex, ey, 1) || !inside(rect, sx, sy, 1)) continue;
    const angle = Math.atan2(by - ay, bx - ax);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const water = gcm3 === 1;
    const text = water ? "1 g/cm³, water" : `${gcm3} g/cm³`;
    const width = ctx.measureText(text).width;
    const spots: Spot[] = [];
    for (const [px, py, sign, align] of [
      [ex, ey, -1, "right"],
      [sx, sy, 1, "left"],
    ] as const) {
      for (let k = 0; k < 3; k++) {
        const step = 8 + k * (width / 2 + 8);
        const x = px + sign * step * cos;
        const y = py + sign * step * sin;
        const boxes = boxesAlong(width, x, y, angle, align, true);
        if (withinPlot(boxes, rect) && !clashes(boxes, names)) {
          spots.push({ x, y, angle, align, below: true, boxes });
        }
      }
    }
    const spot = spots.find((p) => !clashes(p.boxes, taken)) ?? (water ? spots[0] : undefined);
    if (!spot) continue;
    const color = water ? "rgba(255, 255, 255, 0.75)" : MUTED;
    textAlong(ctx, text, spot.x, spot.y, angle, color, spot.align, true);
    names.push(...spot.boxes);
  }
  return names;
}

/** The models' curves. Their names are drawn last, by `nameModels`. */
function drawModels(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { rect, view } = s;
  for (const id of MODEL_IDS) {
    const points = MODELS[id].curve.map(([m, r]) => toScreen(view, rect, m, r));
    ctx.strokeStyle = MODEL_COLORS[id];
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

/** The curves the activity reads most are named first, where the curves crowd. */
const NAME_ORDER: readonly ModelId[] = ["rock", "water", "hydrogen", "iron", "earthLike"];
const READ_MOST: ReadonlySet<ModelId> = new Set(["rock", "water", "hydrogen"]);

/**
 * Each curve's name, over it near where it leaves the view or ends, or farther back along it
 * where that spot is taken: by another curve's name, the density lines' names (`lines`), or the
 * planets' names and marks (`marks`). Rock's, water's and hydrogen's, which the activity reads by
 * name, go over the planets' marks if they must; another with no clear spot isn't drawn. The
 * card's legend names every curve.
 */
function nameModels(
  ctx: CanvasRenderingContext2D,
  s: ChartState,
  lines: readonly Taken[],
  marks: readonly Taken[],
) {
  const { rect, view } = s;
  ctx.font = `600 11px ${s.fontFamily}`;
  const named: Taken[] = [];
  const massAtX = (x: number) =>
    10 ** (view.x0 + ((x - rect.left) / rect.width) * (view.x1 - view.x0));
  for (const id of NAME_ORDER) {
    const { curve, label } = MODELS[id];
    const width = ctx.measureText(label).width;
    const [lo, hi] = massRange(curve);
    const [xFirst] = toScreen(view, rect, lo, 1);
    const [xLast] = toScreen(view, rect, hi, 1);
    const xEnd = Math.min(xLast, rect.left + rect.width - 6);
    // Spots along the curve, from its end in view back toward its start.
    const spots: Spot[] = [];
    for (let k = 0; k < 12; k++) {
      const x = xEnd - k * (width / 2 + 8);
      if (x - width < Math.max(xFirst, rect.left)) break;
      const radius = radiusOn(curve, massAtX(x));
      const before = radiusOn(curve, massAtX(x - 12));
      if (radius === null || before === null) continue;
      const [px, py] = toScreen(view, rect, massAtX(x), radius);
      const [bx, by] = toScreen(view, rect, massAtX(x - 12), before);
      const angle = Math.atan2(py - by, px - bx);
      // Over the curve, or under it near the top, so the name stays in the view.
      const below = py - rect.top < 18;
      const boxes = boxesAlong(width, px, py, angle, "right", below);
      if (withinPlot(boxes, rect) && !clashes(boxes, named) && !clashes(boxes, lines)) {
        spots.push({ x: px, y: py, angle, align: "right", below, boxes });
      }
    }
    const spot =
      spots.find((p) => !clashes(p.boxes, marks)) ?? (READ_MOST.has(id) ? spots[0] : undefined);
    if (!spot) continue;
    textAlong(ctx, label, spot.x, spot.y, spot.angle, MODEL_COLORS[id], "right", spot.below);
    named.push(...spot.boxes);
  }
}

/** Every planet: its errors faintly, then its point, in its composition's color where shown. */
function drawPlanets(ctx: CanvasRenderingContext2D, s: ChartState) {
  const p = s.placed;
  if (!p) return;
  const { rect, view } = s;
  const colored = s.layers.has("classes") && s.compositions;
  const colorOf = (i: number) => {
    const c = colored ? s.compositions?.[i] : null;
    return c ? COMPOSITION_COLORS[c] : PLAIN;
  };
  // The errors: a faint cross through each point, as published (either side as given).
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < p.count; i++) {
    const m = p.mass[i];
    const r = p.radius[i];
    const [x, y] = toScreen(view, rect, m, r);
    if (!inside(rect, x, y, 40)) continue;
    ctx.strokeStyle = colorOf(i);
    ctx.beginPath();
    const mp = p.massPlus[i];
    const mm = p.massMinus[i];
    if (mp !== null && mm !== null && m + mm > 0) {
      const [x0] = toScreen(view, rect, m + mm, r);
      const [x1] = toScreen(view, rect, m + mp, r);
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
    }
    const rp = p.radiusPlus[i];
    const rm = p.radiusMinus[i];
    if (rp !== null && rm !== null && r + rm > 0) {
      const [, y0] = toScreen(view, rect, m, r + rm);
      const [, y1] = toScreen(view, rect, m, r + rp);
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
    }
    ctx.stroke();
  }
  // Where the step rings some, the rest step back, so the ringed ones stand out.
  const ringed = new Set(s.ringed);
  ctx.globalAlpha = ringed.size > 0 ? 0.35 : 1;
  for (let i = 0; i < p.count; i++) {
    if (ringed.has(i)) continue;
    const [x, y] = toScreen(view, rect, p.mass[i], p.radius[i]);
    if (!inside(rect, x, y, 4)) continue;
    ctx.fillStyle = colorOf(i);
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const i of ringed) {
    const [x, y] = toScreen(view, rect, p.mass[i], p.radius[i]);
    if (!inside(rect, x, y, 4)) continue;
    ctx.fillStyle = colorOf(i);
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Where a name was drawn, in CSS pixels. */
interface Taken {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * A name beside a point, outlined so it reads over the crowd: to its right, else its left, else
 * above or below. With `force`, drawn on its first side even where another name is.
 */
function label(
  ctx: CanvasRenderingContext2D,
  s: ChartState,
  text: string,
  x: number,
  y: number,
  color: string,
  weight: number,
  taken: Taken[],
  force: boolean,
  gap = 10,
) {
  ctx.font = `${weight} 12px ${s.fontFamily}`;
  const width = ctx.measureText(text).width;
  const boxes: Taken[] = [
    { left: x + gap, right: x + gap + width, top: y - 8, bottom: y + 8 },
    { left: x - gap - width, right: x - gap, top: y - 8, bottom: y + 8 },
    { left: x - width / 2, right: x + width / 2, top: y - gap - 16, bottom: y - gap },
    { left: x - width / 2, right: x + width / 2, top: y + gap, bottom: y + gap + 16 },
  ].filter(
    (b) => b.left >= s.rect.left && b.right <= s.rect.left + s.rect.width && b.top >= s.rect.top,
  );
  const box = boxes.find((b) => !overlaps(b, taken)) ?? (force ? boxes[0] : null);
  if (!box) return;
  taken.push(box);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(5, 6, 12, 0.9)";
  const middle = (box.top + box.bottom) / 2;
  ctx.strokeText(text, box.left, middle);
  ctx.fillStyle = color;
  ctx.fillText(text, box.left, middle);
}

function ring(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  width: number,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/**
 * Earth and Jupiter, the made-up planet, the marked, ringed, picked and hovered planets: their
 * marks, then their names, the pick's and the hover's first, each where no name placed before
 * it is.
 */
function drawMarks(ctx: CanvasRenderingContext2D, s: ChartState): Taken[] {
  const { rect, view } = s;
  const at = (m: { mass: number; radius: number }) => {
    const [x, y] = toScreen(view, rect, m.mass, m.radius);
    return inside(rect, x, y) ? ([x, y] as const) : null;
  };
  const taken: Taken[] = [];
  const hold = (x: number, y: number, r: number) =>
    taken.push({ left: x - r, right: x + r, top: y - r, bottom: y + r });

  // Earth and Jupiter: a disk in their own color, ringed.
  const yardsticks = (
    [
      [s.earth, EARTH],
      [s.jupiter, JUPITER],
    ] as const
  ).flatMap(([m, color]) => {
    const p = at(m);
    if (!p) return [];
    ctx.beginPath();
    ctx.arc(p[0], p[1], 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ring(ctx, p[0], p[1], 7.5, "rgba(255, 255, 255, 0.9)", 1.4);
    hold(p[0], p[1], 8);
    return [{ m, p, color }];
  });

  // The made-up planet: a diamond.
  const madeUp = s.madeUp && at(s.madeUp);
  if (s.madeUp && madeUp) {
    const [x, y] = madeUp;
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x + 8, y);
    ctx.lineTo(x, y + 8);
    ctx.lineTo(x - 8, y);
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
    ctx.fill();
    ctx.strokeStyle = "rgba(5, 6, 12, 0.9)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    hold(x, y, 9);
  }

  const p = s.placed;
  const planetAt = (i: number) => (p ? at({ mass: p.mass[i], radius: p.radius[i] }) : null);

  // Marked planets: a thick ring.
  for (const i of s.marked) {
    const q = planetAt(i);
    if (!q) continue;
    ring(ctx, q[0], q[1], 7, "#ffffff", 2.5);
    hold(q[0], q[1], 8);
  }
  // Ringed planets: a thin ring.
  const ringed = s.ringed.flatMap((i) => {
    const q = planetAt(i);
    if (!q || !p) return [];
    if (!s.marked.has(i)) ring(ctx, q[0], q[1], 7, "rgba(233, 227, 255, 0.9)", 1.4);
    hold(q[0], q[1], 8);
    return [{ name: p.name[i], q }];
  });

  const picked = s.picked && at(s.picked);
  if (picked) {
    ring(ctx, picked[0], picked[1], 10, PICK, 2);
    hold(picked[0], picked[1], 11);
  }
  const hover = s.hover && at(s.hover);
  if (hover) {
    ring(ctx, hover[0], hover[1], 9, "rgba(243, 239, 255, 0.55)", 1.5);
    hold(hover[0], hover[1], 10);
  }

  if (s.picked && picked)
    label(ctx, s, s.picked.label, picked[0], picked[1], PICK, 600, taken, true, 13);
  if (s.hover && hover && s.hover !== s.picked)
    label(
      ctx,
      s,
      s.hover.label,
      hover[0],
      hover[1],
      "rgba(243, 239, 255, 0.85)",
      500,
      taken,
      true,
      12,
    );
  for (const { m, p: q, color } of yardsticks) {
    if (s.picked?.label === m.label) continue;
    label(ctx, s, m.label, q[0], q[1], color, 600, taken, true, 11);
  }
  if (s.madeUp && madeUp) {
    label(ctx, s, s.madeUp.label, madeUp[0], madeUp[1], "#ffffff", 600, taken, true, 12);
  }
  for (const { name, q } of ringed) {
    if (s.picked?.label === name) continue;
    label(ctx, s, name, q[0], q[1], "rgba(233, 227, 255, 0.95)", 500, taken, false);
  }
  return taken;
}

function drawAxes(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { rect, view, fontFamily } = s;
  const bottom = rect.top + rect.height;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.left + 0.5, rect.top + 0.5, rect.width - 1, rect.height - 1);

  ctx.fillStyle = MUTED;
  ctx.font = `11px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const { value } of logTicks(view.x0, view.x1, rect.width)) {
    const [x] = toScreen(view, rect, value, 1);
    ctx.fillText(tickLabel(value), x, bottom + 6);
  }
  ctx.textBaseline = "bottom";
  ctx.fillText("Mass (Earth = 1)", rect.left + rect.width / 2, bottom + 40);

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const { value } of logTicks(view.y0, view.y1, rect.height)) {
    const [, y] = toScreen(view, rect, 1, value);
    ctx.fillText(tickLabel(value), rect.left - 6, y);
  }
  ctx.save();
  ctx.translate(rect.left - 44, rect.top + rect.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Radius (Earth = 1)", 0, 0);
  ctx.restore();
}

/** Draws the whole chart, at the screen's density. */
export function drawChart(ctx: CanvasRenderingContext2D, s: ChartState, ratio: number) {
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, s.width, s.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(s.rect.left, s.rect.top, s.rect.width, s.rect.height);
  ctx.clip();
  drawGrid(ctx, s);
  const density = s.layers.has("density") ? drawDensity(ctx, s) : null;
  if (s.layers.has("planets")) drawPlanets(ctx, s);
  if (s.layers.has("models")) drawModels(ctx, s);
  ctx.restore();

  drawAxes(ctx, s);
  // The planets' names and marks first, then the lines' and curves' names where they're clear.
  const marks = drawMarks(ctx, s);
  const densityNames = density ? nameDensity(ctx, s, density, marks) : [];
  if (s.layers.has("models")) nameModels(ctx, s, densityNames, marks);
}
