// Everything the H-R diagram draws but its stars (splat.ts): the axes and their second
// readings (spectral class and temperature along the top, luminosity down the right), the
// lines of constant radius, the regions' names, the Sun, the selection, and the rings and
// names of the hovered and picked stars. On a 2D canvas over the stars, in CSS pixels.
import { ticks, toScreen, type Box, type Rect, type View } from "./plot";
import {
  absoluteGOfLuminosity,
  absoluteGOfRadius,
  bpRpForTemperature,
  RADIUS_LINES,
  REGION_LABELS,
  SPECTRAL_BANDS,
  SUN,
  TEMPERATURE_TICKS,
} from "./scales";

/** A star the overlay rings and names. */
export interface Marked {
  bpRp: number;
  absoluteG: number;
  label: string;
}

export interface Overlay {
  view: View;
  /** Where the diagram is, in the canvas's CSS pixels. */
  rect: Rect;
  /** The canvas's size, CSS pixels. */
  width: number;
  height: number;
  regions: boolean;
  radii: boolean;
  selection: Box | null;
  /** A selection being dragged. */
  brush: Box | null;
  hover: Marked | null;
  pick: Marked | null;
  sunHovered: boolean;
  sunPicked: boolean;
  fontFamily: string;
}

const INK = "rgba(228, 233, 255, 0.86)";
const MUTED = "rgba(196, 205, 235, 0.6)";
const FAINT = "rgba(196, 205, 235, 0.38)";
const GRID = "rgba(160, 175, 220, 0.085)";
const FRAME = "rgba(160, 175, 220, 0.3)";
const GUIDE = "rgba(170, 190, 255, 0.42)";
const SUN_COLOR = "rgba(255, 214, 120, 0.95)";
const SELECTION = "rgba(167, 139, 250, 0.95)";

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A power of ten as an axis prints it: 100, 0.01, 10⁴, 10⁻⁴. */
export function powerOfTen(exponent: number) {
  if (exponent >= 0 && exponent <= 3) return String(10 ** exponent);
  if (exponent < 0 && exponent >= -2) return (10 ** exponent).toFixed(-exponent);
  const digits = String(Math.abs(exponent))
    .split("")
    .map((d) => SUPERSCRIPTS[Number(d)])
    .join("");
  return `10${exponent < 0 ? "⁻" : ""}${digits}`;
}

export function drawOverlay(ctx: CanvasRenderingContext2D, o: Overlay, pixelRatio: number) {
  const { view, rect } = o;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, o.width, o.height);
  const font = (px: number, weight = 400) => `${weight} ${px}px ${o.fontFamily}`;
  const right = rect.left + rect.width;
  const bottom = rect.top + rect.height;
  const narrow = rect.width < 420;
  const sx = (x: number) => toScreen(view, rect, x, 0)[0];
  const sy = (y: number) => toScreen(view, rect, 0, y)[1];
  ctx.lineWidth = 1;

  // The grid, and the axes' own numbers: BP - RP along the bottom, absolute G down the left.
  const xTicks = ticks(view.x0, view.x1, rect.width / 90);
  const yTicks = ticks(view.y0, view.y1, rect.height / 56);
  ctx.strokeStyle = GRID;
  ctx.beginPath();
  for (const x of xTicks) {
    const at = Math.round(sx(x)) + 0.5;
    ctx.moveTo(at, rect.top);
    ctx.lineTo(at, bottom);
  }
  for (const y of yTicks) {
    const at = Math.round(sy(y)) + 0.5;
    ctx.moveTo(rect.left, at);
    ctx.lineTo(right, at);
  }
  ctx.stroke();

  ctx.fillStyle = MUTED;
  ctx.font = font(11);
  ctx.textBaseline = "top";
  ctx.textAlign = "center";
  for (const x of xTicks) ctx.fillText(String(x), sx(x), bottom + 6);
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (const y of yTicks) ctx.fillText(String(y), rect.left - 7, sy(y));

  ctx.fillStyle = INK;
  ctx.font = font(11.5, 500);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(
    narrow ? "BP − RP color" : "← bluer        BP − RP color (mag)        redder →",
    rect.left + rect.width / 2,
    bottom + 22,
  );
  vertical(ctx, rect.left - (narrow ? 30 : 38), rect.top + rect.height / 2, -1, () =>
    ctx.fillText(narrow ? "Absolute G" : "Absolute G magnitude        more luminous →", 0, 0),
  );

  // Along the top: the spectral class and temperature a main-sequence star of each color has.
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = FAINT;
  ctx.beginPath();
  for (const band of SPECTRAL_BANDS) {
    const from = Math.max(band.from, view.x0);
    const to = Math.min(band.to, view.x1);
    if (Number.isFinite(band.to) && band.to > view.x0 && band.to < view.x1) {
      const at = Math.round(sx(band.to)) + 0.5;
      ctx.moveTo(at, rect.top - 30);
      ctx.lineTo(at, rect.top - 18);
    }
    if (to - from <= 0 || sx(to) - sx(from) < 14) continue;
    ctx.fillStyle = INK;
    ctx.font = font(12, 600);
    ctx.textAlign = "center";
    ctx.fillText(band.letter, (sx(from) + sx(to)) / 2, rect.top - 20);
  }
  ctx.stroke();
  ctx.font = font(10.5);
  ctx.fillStyle = MUTED;
  ctx.strokeStyle = FRAME;
  let lastEnd = -Infinity;
  ctx.beginPath();
  for (const kelvin of [...TEMPERATURE_TICKS].reverse()) {
    // Reversed: the coolest is rightmost, and the labels are placed right to left.
    const x = bpRpForTemperature(kelvin);
    if (x < view.x0 || x > view.x1) continue;
    const at = sx(x);
    ctx.moveTo(Math.round(at) + 0.5, rect.top - 4);
    ctx.lineTo(Math.round(at) + 0.5, rect.top);
    const text = `${kelvin.toLocaleString("en-US")} K`;
    const half = ctx.measureText(text).width / 2;
    if (at + half > right + 30 || (lastEnd !== -Infinity && at + half > lastEnd - 8)) continue;
    ctx.textAlign = "center";
    ctx.fillText(text, at, rect.top - 6);
    lastEnd = at - half;
  }
  ctx.stroke();

  // Down the right: luminosity in the G band, the Sun's as 1.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.beginPath();
  for (let exponent = -10; exponent <= 10; exponent++) {
    const y = absoluteGOfLuminosity(10 ** exponent);
    if (y < view.y0 || y > view.y1) continue;
    const at = Math.round(sy(y)) + 0.5;
    ctx.moveTo(right, at);
    ctx.lineTo(right + 4, at);
    ctx.fillText(powerOfTen(exponent), right + 7, at);
  }
  ctx.stroke();
  if (!narrow) {
    ctx.fillStyle = INK;
    ctx.font = font(11.5, 500);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    vertical(ctx, right + 40, rect.top + rect.height / 2, 1, () =>
      ctx.fillText("Luminosity in G (Sun = 1)", 0, 0),
    );
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.left, rect.top, rect.width, rect.height);
  ctx.clip();

  if (o.radii) drawRadiusLines(ctx, o, font(10.5));

  if (o.regions) {
    ctx.font = font(12.5, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const region of REGION_LABELS) {
      const text = region.label.toUpperCase();
      const [x, y] = toScreen(view, rect, region.bpRp, region.absoluteG);
      // Kept whole where its place is near an edge in view; the tracking adds about a sixth.
      const half = (ctx.measureText(text).width * 1.18) / 2 + 6;
      const inside = Math.min(Math.max(x, rect.left + half), right - half);
      const near = Math.abs(inside - x) < half * 2 && rect.width > half * 2;
      outlined(ctx, text, near ? inside : x, y, "rgba(214, 222, 255, 0.78)", "0.12em");
    }
  }

  if (o.selection) drawBox(ctx, o, o.selection, false);
  if (o.brush) drawBox(ctx, o, o.brush, true);

  // The Sun, always marked: it's the star every other is compared with.
  const [sunX, sunY] = toScreen(view, rect, SUN.bpRp, SUN.absoluteG);
  ctx.strokeStyle = SUN_COLOR;
  ctx.fillStyle = SUN_COLOR;
  ctx.lineWidth = o.sunHovered || o.sunPicked ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sunX, sunY, 1.6, 0, Math.PI * 2);
  ctx.fill();
  if (o.sunPicked) {
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.font = font(12, 600);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  outlined(ctx, "Sun", sunX + (o.sunPicked ? 15 : 11), sunY, SUN_COLOR);

  if (o.pick) drawMark(ctx, o, o.pick, true, font(12.5, 600));
  if (o.hover) drawMark(ctx, o, o.hover, false, font(12, 500));
  ctx.restore();

  ctx.strokeStyle = FRAME;
  ctx.lineWidth = 1;
  ctx.strokeRect(
    Math.round(rect.left) + 0.5,
    Math.round(rect.top) + 0.5,
    Math.round(rect.width),
    Math.round(rect.height),
  );
}

/** Draws text turned on its side, centered on a point: reading up (-1) or down (1). */
function vertical(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  direction: 1 | -1,
  draw: () => void,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((direction * Math.PI) / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  draw();
  ctx.restore();
}

/** Text with a dark outline, readable over a crowd of stars. */
function outlined(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  letterSpacing = "0px",
) {
  ctx.save();
  // Not every browser spaces canvas text; where one doesn't, the text is set plain.
  if ("letterSpacing" in ctx) ctx.letterSpacing = letterSpacing;
  ctx.lineJoin = "round";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(4, 4, 14, 0.85)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * The lines along which stars of one radius lie. Each is named at an end of it in view: the
 * Sun's size and larger at the right, clear of the upper main sequence, and smaller ones at
 * the left. The lines fall to the right, so a name above the left end or below the right one
 * is clear of its line.
 */
function drawRadiusLines(ctx: CanvasRenderingContext2D, o: Overlay, font: string) {
  const { view, rect } = o;
  const from = Math.max(view.x0, -0.35);
  const to = Math.min(view.x1, 5.8);
  if (to <= from) return;
  const steps = 96;
  ctx.save();
  ctx.strokeStyle = GUIDE;
  ctx.setLineDash([5, 5]);
  ctx.font = font;
  const bottom = rect.top + rect.height;
  const right = rect.left + rect.width;
  for (const line of RADIUS_LINES) {
    const atRight = line.radius >= 1;
    let labelAt: [number, number] | null = null;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = from + ((to - from) * i) / steps;
      const y = absoluteGOfRadius(x, line.radius);
      const [px, py] = toScreen(view, rect, x, y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      if (atRight) {
        if (py > rect.top + 4 && py < bottom - 18 && px < right - 8) labelAt = [px, py];
      } else if (!labelAt && py > rect.top + 16 && py < bottom - 4 && px > rect.left + 6) {
        labelAt = [px, py];
      }
    }
    ctx.stroke();
    if (labelAt) {
      ctx.setLineDash([]);
      ctx.textAlign = atRight ? "right" : "left";
      ctx.textBaseline = atRight ? "top" : "bottom";
      outlined(
        ctx,
        line.label,
        labelAt[0] + (atRight ? -2 : 2),
        labelAt[1] + (atRight ? 4 : -3),
        "rgba(190, 205, 255, 0.85)",
      );
      ctx.setLineDash([5, 5]);
    }
  }
  ctx.restore();
}

function drawBox(ctx: CanvasRenderingContext2D, o: Overlay, box: Box, dragging: boolean) {
  const [x0, y0] = toScreen(o.view, o.rect, Math.min(box.x0, box.x1), Math.min(box.y0, box.y1));
  const [x1, y1] = toScreen(o.view, o.rect, Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
  ctx.save();
  ctx.fillStyle = "rgba(167, 139, 250, 0.07)";
  ctx.strokeStyle = SELECTION;
  ctx.lineWidth = 1.25;
  if (dragging) ctx.setLineDash([4, 4]);
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
  ctx.restore();
}

/** A ring around a star and its name beside it, on the side with room. */
function drawMark(
  ctx: CanvasRenderingContext2D,
  o: Overlay,
  star: Marked,
  picked: boolean,
  font: string,
) {
  const [x, y] = toScreen(o.view, o.rect, star.bpRp, star.absoluteG);
  ctx.save();
  ctx.strokeStyle = picked ? "rgba(255, 255, 255, 0.95)" : "rgba(255, 255, 255, 0.75)";
  ctx.lineWidth = picked ? 1.75 : 1.25;
  ctx.beginPath();
  ctx.arc(x, y, picked ? 8 : 6.5, 0, Math.PI * 2);
  ctx.stroke();
  if (picked) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, 12.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.font = font;
  ctx.textBaseline = "middle";
  const gap = picked ? 17 : 11;
  const width = ctx.measureText(star.label).width;
  const fits = x + gap + width < o.rect.left + o.rect.width - 4;
  ctx.textAlign = fits ? "left" : "right";
  outlined(ctx, star.label, fits ? x + gap : x - gap, y, "rgba(255, 255, 255, 0.96)");
  ctx.restore();
}
