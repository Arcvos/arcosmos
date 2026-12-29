// Draws the habitable zone chart on a 2D canvas: the zone as a band across the model's
// range, the grid and axes, every shown planet as a point shaded by its size, the Sun's
// planets as marks, and the picked, hovered and ringed planets with their names. About
// 6,000 points, so the whole chart is drawn each frame. Its look is provisional until the
// labs' redesign: the zone takes the site's --color-habitable, and the rest few colors.
import { MAIN_SEQUENCE_TABLE } from "#/components/apps/system/main-sequence";
import {
  BAND_TEMPERATURES,
  MODEL_COOLEST,
  MODEL_HOTTEST,
  SIZE_CLASSES,
  inBox,
  toScreen,
  type BandEdges,
  type Box,
  type Plotted,
  type Rect,
  type SizeClass,
  type View,
} from "./chart";

/** A point named on the chart: a planet picked, hovered or ringed, or one of the Sun's. */
export interface Mark {
  /** log10 of its starlight, S⊕. */
  x: number;
  /** Its star's temperature, K. */
  y: number;
  label: string;
}

/** Each size's color and radius on screen, CSS pixels. */
export const SIZE_LOOKS: Record<SizeClass, { color: string; radius: number }> = {
  rocky: { color: "#ffb27a", radius: 2.6 },
  between: { color: "#9cc0ff", radius: 3.2 },
  giant: { color: "#c3b3ff", radius: 4.2 },
  unmeasured: { color: "#8a8fa6", radius: 2.2 },
};

/** The order sizes are drawn in, so small points stay on top of large ones. */
const DRAW_ORDER: readonly SizeClass[] = ["giant", "between", "unmeasured", "rocky"];

export interface ChartState {
  view: View;
  rect: Rect;
  width: number;
  height: number;
  plotted: Plotted | null;
  mask: Uint8Array | null;
  /** The zone's edges for an Earth-mass planet, and with `masses`, for 0.1 and 5 M⊕. */
  band: BandEdges;
  masses: BandEdges[] | null;
  selection: Box | null;
  brush: Box | null;
  /** A radius the archive calculated is colored by its value, as the filters count it then. */
  calculatedRadii: boolean;
  /** The Sun's planets, placed by L / a² at the Sun's temperature. */
  solar: Mark[];
  /** Plotted planets ringed and named: the planets of a searched star. */
  ringed: number[];
  hover: Mark | null;
  pick: Mark | null;
  /** The site's habitable-zone color, as an "r, g, b" triple. */
  zoneRgb: string;
  fontFamily: string;
}

const MUTED = "rgba(255, 255, 255, 0.55)";
const FAINT = "rgba(255, 255, 255, 0.07)";
const PICK = "#e9e3ff";

/** The starlight values the x axis marks: decades, and 2 and 5 between them when close in. */
function starlightTicks(view: View) {
  const decades = view.x0 - view.x1;
  const steps = decades < 2.5 ? [1, 2, 5] : decades < 6 ? [1] : [1];
  const every = decades > 9 ? 2 : 1;
  const ticks: { x: number; major: boolean }[] = [];
  for (let d = Math.floor(view.x1); d <= Math.ceil(view.x0); d++) {
    for (const s of steps) {
      const x = d + Math.log10(s);
      if (x < view.x1 || x > view.x0) continue;
      if (s === 1 && d % every !== 0) continue;
      ticks.push({ x, major: s === 1 });
    }
  }
  return ticks;
}

/** A starlight as an axis writes it: 1,000, 1, 0.01. */
export function starlightLabel(x: number) {
  const v = Number((10 ** x).toPrecision(1));
  return v >= 1 ? v.toLocaleString("en-US") : String(v);
}

/** The temperatures the y axis marks, about every 60 to 120 pixels. */
function temperatureTicks(view: View, height: number) {
  const span = view.y1 - view.y0;
  const want = Math.max(3, Math.round(height / 70));
  const step =
    [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((s) => span / s <= want) ?? 20000;
  const ticks: number[] = [];
  for (let t = Math.ceil(view.y0 / step) * step; t <= view.y1; t += step) ticks.push(t);
  return ticks;
}

/** The main-sequence types the right axis names. */
const CLASS_TICKS = MAIN_SEQUENCE_TABLE.filter((s) => /^[FGKM][05]V$/.test(s.type));

/** The band between two edges, filled, across the model's range. */
function fillBand(
  ctx: CanvasRenderingContext2D,
  s: ChartState,
  inner: number[],
  outer: number[],
  fill: string,
) {
  ctx.beginPath();
  BAND_TEMPERATURES.forEach((t, i) => {
    const [x, y] = toScreen(s.view, s.rect, Math.log10(inner[i]), t);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  for (let i = BAND_TEMPERATURES.length - 1; i >= 0; i--) {
    const [x, y] = toScreen(s.view, s.rect, Math.log10(outer[i]), BAND_TEMPERATURES[i]);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeEdge(ctx: CanvasRenderingContext2D, s: ChartState, edge: number[]) {
  ctx.beginPath();
  BAND_TEMPERATURES.forEach((t, i) => {
    const [x, y] = toScreen(s.view, s.rect, Math.log10(edge[i]), t);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function drawBand(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { band } = s;
  const zone = (alpha: number) => `rgba(${s.zoneRgb}, ${alpha})`;
  fillBand(ctx, s, band.recentVenus, band.earlyMars, zone(0.1));
  fillBand(ctx, s, band.runawayGreenhouse, band.maximumGreenhouse, zone(0.22));
  ctx.lineWidth = 1;
  ctx.strokeStyle = zone(0.5);
  for (const edge of [
    band.recentVenus,
    band.runawayGreenhouse,
    band.maximumGreenhouse,
    band.earlyMars,
  ]) {
    strokeEdge(ctx, s, edge);
  }
  if (s.masses) {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = zone(0.7);
    for (const edges of s.masses) strokeEdge(ctx, s, edges.runawayGreenhouse);
    ctx.setLineDash([]);
  }

  // The model's range: past it there is no band, and a planet is placed at the nearest end.
  ctx.setLineDash([2, 5]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.font = `10px ${s.fontFamily}`;
  ctx.textAlign = "right";
  for (const [t, words] of [
    [MODEL_COOLEST, `${MODEL_COOLEST.toLocaleString("en-US")} K: the model's coolest star`],
    [MODEL_HOTTEST, `${MODEL_HOTTEST.toLocaleString("en-US")} K: its hottest`],
  ] as const) {
    const [, y] = toScreen(s.view, s.rect, 0, t);
    if (y < s.rect.top || y > s.rect.top + s.rect.height) continue;
    ctx.beginPath();
    ctx.moveTo(s.rect.left, y);
    ctx.lineTo(s.rect.left + s.rect.width, y);
    ctx.stroke();
    ctx.textBaseline = t === MODEL_COOLEST ? "top" : "bottom";
    ctx.fillText(words, s.rect.left + s.rect.width - 6, y + (t === MODEL_COOLEST ? 3 : -3));
  }
  ctx.setLineDash([]);

  // Its name, inside the conservative band near the top of what's in view.
  const top = Math.min(MODEL_HOTTEST - 300, s.view.y1 - 0.08 * (s.view.y1 - s.view.y0));
  const i = BAND_TEMPERATURES.findIndex((t) => t >= top);
  if (i > 0) {
    const t = BAND_TEMPERATURES[i];
    const inner = Math.log10(band.runawayGreenhouse[i]);
    const outer = Math.log10(band.maximumGreenhouse[i]);
    const [xa, y] = toScreen(s.view, s.rect, inner, t);
    const [xb] = toScreen(s.view, s.rect, outer, t);
    if (xb - xa > 96 && y > s.rect.top + 10) {
      ctx.font = `600 11px ${s.fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = zone(0.9);
      ctx.fillText("HABITABLE ZONE", (xa + xb) / 2, y);
    }
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { rect } = s;
  ctx.lineWidth = 1;
  ctx.strokeStyle = FAINT;
  ctx.beginPath();
  for (const { x } of starlightTicks(s.view)) {
    const [sx] = toScreen(s.view, rect, x, 0);
    ctx.moveTo(Math.round(sx) + 0.5, rect.top);
    ctx.lineTo(Math.round(sx) + 0.5, rect.top + rect.height);
  }
  for (const t of temperatureTicks(s.view, rect.height)) {
    const [, sy] = toScreen(s.view, rect, 0, t);
    ctx.moveTo(rect.left, Math.round(sy) + 0.5);
    ctx.lineTo(rect.left + rect.width, Math.round(sy) + 0.5);
  }
  ctx.stroke();
  // Earth's starlight, the chart's unit.
  const [earth] = toScreen(s.view, rect, 0, 0);
  if (earth >= rect.left && earth <= rect.left + rect.width) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.beginPath();
    ctx.moveTo(Math.round(earth) + 0.5, rect.top);
    ctx.lineTo(Math.round(earth) + 0.5, rect.top + rect.height);
    ctx.stroke();
  }
}

function drawAxes(ctx: CanvasRenderingContext2D, s: ChartState) {
  const { rect, fontFamily } = s;
  const bottom = rect.top + rect.height;
  const right = rect.left + rect.width;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.left + 0.5, rect.top + 0.5, rect.width - 1, rect.height - 1);

  ctx.fillStyle = MUTED;
  ctx.font = `11px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const { x, major } of starlightTicks(s.view)) {
    if (!major && rect.width < 420) continue;
    const [sx] = toScreen(s.view, rect, x, 0);
    ctx.fillText(starlightLabel(x), sx, bottom + 6);
  }
  ctx.textBaseline = "bottom";
  ctx.fillText(
    "Starlight the planet receives (Earth = 1)",
    rect.left + rect.width / 2,
    bottom + 40,
  );
  ctx.textAlign = "left";
  ctx.fillText("← more", rect.left, bottom + 40);
  ctx.textAlign = "right";
  ctx.fillText("less →", right, bottom + 40);

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const t of temperatureTicks(s.view, rect.height)) {
    const [, sy] = toScreen(s.view, rect, 0, t);
    ctx.fillText(t.toLocaleString("en-US"), rect.left - 6, sy);
  }
  ctx.save();
  ctx.translate(rect.left - 50, rect.top + rect.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Star's temperature (K)", 0, 0);
  ctx.restore();

  // The spectral type of a main-sequence star of each temperature.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  for (const star of CLASS_TICKS) {
    const [, sy] = toScreen(s.view, rect, 0, star.temperature);
    if (sy < rect.top || sy > bottom) continue;
    ctx.fillText(star.type.replace(/V$/, ""), right + 6, sy);
  }
}

function drawPlanets(ctx: CanvasRenderingContext2D, s: ChartState) {
  const p = s.plotted;
  const mask = s.mask;
  if (!p || !mask) return;
  const { view, rect } = s;
  // Planets outside a selection are drawn faintly, under those in it.
  for (const pass of s.selection ? [0, 1] : [1]) {
    ctx.globalAlpha = pass === 0 ? 0.22 : 1;
    for (const size of DRAW_ORDER) {
      const look = SIZE_LOOKS[size];
      ctx.fillStyle = look.color;
      ctx.strokeStyle = look.color;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < p.count; i++) {
        // Colored by the size the filters count it as, so a hidden size leaves no point of its color.
        const counted =
          p.radiusCalculated[i] && !s.calculatedRadii ? "unmeasured" : SIZE_CLASSES[p.size[i]];
        if (!mask[i] || counted !== size) continue;
        const selected = !s.selection || inBox(s.selection, p.x[i], p.y[i]);
        if ((pass === 1) !== selected) continue;
        const [x, y] = toScreen(view, rect, p.x[i], p.y[i]);
        if (x < rect.left - 6 || x > rect.left + rect.width + 6) continue;
        if (y < rect.top - 6 || y > rect.top + rect.height + 6) continue;
        ctx.beginPath();
        // A radius the archive calculated from a mass is drawn hollow: it isn't a measurement.
        if (p.radiusCalculated[i]) {
          ctx.arc(x, y, look.radius - 0.6, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.arc(x, y, look.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** Where a name was drawn, in CSS pixels. */
interface Taken {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * A name beside a point, outlined so it reads over the crowd: to its right, else its left.
 * With `taken`, a side another name holds is skipped, and so is the name when both are;
 * without, it's drawn wherever it falls (a pick's, a hover's).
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
) {
  ctx.font = `${weight} 12px ${s.fontFamily}`;
  ctx.textBaseline = "middle";
  const width = ctx.measureText(text).width;
  const sides = [
    { left: x + 10, right: x + 10 + width },
    { left: x - 10 - width, right: x - 10 },
  ].filter((b) => b.left >= s.rect.left && b.right <= s.rect.left + s.rect.width);
  const boxes = sides.map((b) => ({ ...b, top: y - 8, bottom: y + 8 }));
  const clear = (b: Taken) =>
    !taken.some(
      (t) => b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top,
    );
  const box =
    boxes.find(clear) ??
    (force
      ? (boxes[0] ?? { left: x + 10, right: x + 10 + width, top: y - 8, bottom: y + 8 })
      : null);
  if (!box) return;
  taken.push(box);
  ctx.textAlign = "left";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(8, 8, 18, 0.85)";
  ctx.strokeText(text, box.left, y);
  ctx.fillStyle = color;
  ctx.fillText(text, box.left, y);
}

/**
 * The Sun's planets, a searched star's planets, and the hovered and picked ones: their rings,
 * then their names, the pick's and the hover's first, then the Sun's planets', then the
 * searched star's, each where no name placed before it is.
 */
function drawMarks(ctx: CanvasRenderingContext2D, s: ChartState, ringedNames: string[]) {
  const { view, rect } = s;
  const onScreen = (x: number, y: number) => {
    const [sx, sy] = toScreen(view, rect, x, y);
    return sx >= rect.left &&
      sx <= rect.left + rect.width &&
      sy >= rect.top &&
      sy <= rect.top + rect.height
      ? ([sx, sy] as const)
      : null;
  };
  const ring = (x: number, y: number, radius: number, color: string, width: number) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  // The Sun's planets: a ring with a dot.
  const solar = s.solar.flatMap((m) => {
    const at = onScreen(m.x, m.y);
    if (!at) return [];
    ring(at[0], at[1], 5, "rgba(255, 255, 255, 0.9)", 1.4);
    ctx.beginPath();
    ctx.arc(at[0], at[1], 1.6, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    return [{ m, at }];
  });

  // A searched star's planets, ringed.
  const p = s.plotted;
  const ringed = p
    ? s.ringed.flatMap((i, n) => {
        const at = onScreen(p.x[i], p.y[i]);
        if (!at) return [];
        ring(at[0], at[1], 7, "rgba(200, 185, 255, 0.85)", 1.4);
        const picked = s.pick !== null && s.pick.x === p.x[i] && s.pick.y === p.y[i];
        return picked ? [] : [{ name: ringedNames[n], at }];
      })
    : [];

  const marked = (
    [
      [s.pick, true],
      [s.hover, false],
    ] as const
  ).flatMap(([m, strong]) => {
    const at = m && onScreen(m.x, m.y);
    if (!m || !at) return [];
    ring(
      at[0],
      at[1],
      strong ? 8 : 7,
      strong ? PICK : "rgba(233, 227, 255, 0.55)",
      strong ? 2 : 1.5,
    );
    return [{ m, at, strong }];
  });

  // Every mark holds its own place, so no name covers one.
  const taken: Taken[] = solar.map(({ at }) => ({
    left: at[0] - 6,
    right: at[0] + 6,
    top: at[1] - 6,
    bottom: at[1] + 6,
  }));
  for (const { m, at, strong } of marked) {
    label(
      ctx,
      s,
      m.label,
      at[0],
      at[1],
      strong ? PICK : "rgba(233, 227, 255, 0.8)",
      strong ? 600 : 500,
      taken,
      true,
    );
  }
  for (const { m, at } of solar) {
    // A picked or hovered one is named already.
    if (marked.some(({ m: k }) => k.x === m.x && k.y === m.y)) continue;
    label(ctx, s, m.label, at[0], at[1], "rgba(255, 255, 255, 0.85)", 500, taken, false);
  }
  for (const { name, at } of ringed) {
    label(ctx, s, name, at[0], at[1], "rgba(200, 185, 255, 0.9)", 500, taken, false);
  }
}

function drawBoxes(ctx: CanvasRenderingContext2D, s: ChartState) {
  for (const [box, dashed] of [
    [s.selection, true],
    [s.brush, false],
  ] as const) {
    if (!box) continue;
    const [x0, y0] = toScreen(s.view, s.rect, box.xHi, box.yHi);
    const [x1, y1] = toScreen(s.view, s.rect, box.xLo, box.yLo);
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.strokeStyle = "rgba(233, 227, 255, 0.8)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    if (!dashed) {
      ctx.fillStyle = "rgba(167, 139, 250, 0.1)";
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  ctx.setLineDash([]);
}

/** Draws the whole chart, at the screen's density. `ringedNames` names `ringed`'s planets. */
export function drawChart(
  ctx: CanvasRenderingContext2D,
  s: ChartState,
  ratio: number,
  ringedNames: string[],
) {
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, s.width, s.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(s.rect.left, s.rect.top, s.rect.width, s.rect.height);
  ctx.clip();
  drawGrid(ctx, s);
  drawBand(ctx, s);
  drawPlanets(ctx, s);
  drawBoxes(ctx, s);
  ctx.restore();

  drawAxes(ctx, s);
  drawMarks(ctx, s, ringedNames);
}
