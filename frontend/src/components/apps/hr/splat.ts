// How the H-R diagram's stars are drawn: each adds its color's light to the pixels around its
// place, and the sums are mapped to the screen so one star is a visible point and a thousand
// in the same pixels are a bright band, still in their color.
//
// The GPU does it (gpuStars.ts), by the sizes and constants here. `accumulate` and `toneMap`
// do the same on the processor, where the browser has no GPU to give (painter.ts), and for the
// selection's small sphere (SkyInset.tsx). A change to the look is made in both.
import type { Box, Plotted, View } from "./plot";

/** A star's light spread over the pixels around it: offsets from its pixel, and each one's share. */
export interface Kernel {
  /** The Gaussian's width, and how many pixels out from its middle one it is cut at. */
  sigma: number;
  reach: number;
  dx: Int8Array;
  dy: Int8Array;
  weight: Float32Array;
}

/** A soft point's light is left out where it is under this share of its middle's. */
export const LEAST_WEIGHT = 0.04;

/**
 * A round, soft-edged point `radius` pixels across its half-light: a Gaussian cut at about
 * twice that. Its middle pixel has weight 1.
 */
export function kernelOf(radius: number): Kernel {
  const sigma = Math.max(0.35, radius / 1.18);
  const reach = Math.min(8, Math.max(1, Math.ceil(sigma * 2.2)));
  const dx: number[] = [];
  const dy: number[] = [];
  const weight: number[] = [];
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      const w = Math.exp(-(x * x + y * y) / (2 * sigma * sigma));
      if (w < LEAST_WEIGHT) continue;
      dx.push(x);
      dy.push(y);
      weight.push(w);
    }
  }
  return {
    sigma,
    reach,
    dx: Int8Array.from(dx),
    dy: Int8Array.from(dy),
    weight: Float32Array.from(weight),
  };
}

/**
 * A star drawn as a disc with a sharp edge, placed to a fraction of a pixel: `radius` pixels
 * to the edge's middle, which fades over `edge` pixels, and `light` at its middle.
 */
export interface Disc {
  radius: number;
  edge: number;
  light: number;
}

/** From this radius, in drawn pixels, a star is a disc rather than a soft point. */
const DISC_FROM = 1.3;
/** A disc's light at its middle once its edge is sharp: nearly opaque. */
const DISC_LIGHT = 2.6;

/**
 * How a star `radius` pixels across is drawn. Small, it is a soft point, which reads well in
 * a crowd. Closed in, a soft point that size is a blur, so it becomes a disc, whose edge
 * sharpens from as soft as the point's (where the two meet) to one pixel.
 */
export function pointOf(radius: number): Kernel | Disc {
  if (radius < DISC_FROM) return kernelOf(radius);
  // 0 where the disc takes over, 1 once it is twice that size.
  const sharp = Math.min(1, (radius - DISC_FROM) / DISC_FROM);
  return {
    radius,
    edge: Math.max(1, radius * 1.6 * (1 - sharp) ** 2),
    light: STAR_LIGHT + (DISC_LIGHT - STAR_LIGHT) * sharp,
  };
}

/** The light one star adds at its middle pixel: enough to show alone. */
export const STAR_LIGHT = 1.2;
/** A star outside the selection keeps this share of its light. */
export const UNSELECTED = 0.22;

/**
 * Adds the shown stars' light to `sums` (three floats a pixel, `width` by `height`, cleared
 * first), for a view that fills it. With a selection, stars outside it are dimmed.
 */
export function accumulate(
  sums: Float32Array,
  width: number,
  height: number,
  p: Plotted,
  mask: Uint8Array,
  view: View,
  point: Kernel | Disc,
  selection: Box | null,
) {
  sums.fill(0);
  if ("radius" in point) {
    accumulateDiscs(sums, width, height, p, mask, view, point, selection);
    return;
  }
  const kernel = point;
  const kx = width / (view.x1 - view.x0);
  const ky = height / (view.y1 - view.y0);
  const taps = kernel.weight.length;
  const light = STAR_LIGHT / 255;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const x = p.bpRp[i];
    const y = p.absoluteG[i];
    const px = Math.floor((x - view.x0) * kx);
    const py = Math.floor((y - view.y0) * ky);
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    let gain = light;
    if (
      selection &&
      !(x >= selection.x0 && x <= selection.x1 && y >= selection.y0 && y <= selection.y1)
    )
      gain *= UNSELECTED;
    const r = p.rgb[i * 3] * gain;
    const g = p.rgb[i * 3 + 1] * gain;
    const b = p.rgb[i * 3 + 2] * gain;
    for (let t = 0; t < taps; t++) {
      const tx = px + kernel.dx[t];
      const ty = py + kernel.dy[t];
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      const at = (ty * width + tx) * 3;
      const w = kernel.weight[t];
      sums[at] += r * w;
      sums[at + 1] += g * w;
      sums[at + 2] += b * w;
    }
  }
}

/**
 * The same with each star a disc. Each is placed where it lies within its pixel, not at the
 * pixel's middle, and one whose middle is just outside the view still shows its near side.
 */
function accumulateDiscs(
  sums: Float32Array,
  width: number,
  height: number,
  p: Plotted,
  mask: Uint8Array,
  view: View,
  disc: Disc,
  selection: Box | null,
) {
  const kx = width / (view.x1 - view.x0);
  const ky = height / (view.y1 - view.y0);
  // Light is full out to `inner` and gone by `outer`.
  const outer = disc.radius + disc.edge / 2;
  const inner = disc.radius - disc.edge / 2;
  const outer2 = outer * outer;
  const inner2 = inner > 0 ? inner * inner : 0;
  const light = disc.light / 255;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const x = p.bpRp[i];
    const y = p.absoluteG[i];
    // In pixels, a pixel's middle at its index.
    const cx = (x - view.x0) * kx - 0.5;
    const cy = (y - view.y0) * ky - 0.5;
    if (cx < -outer || cy < -outer || cx > width - 1 + outer || cy > height - 1 + outer) continue;
    let gain = light;
    if (
      selection &&
      !(x >= selection.x0 && x <= selection.x1 && y >= selection.y0 && y <= selection.y1)
    )
      gain *= UNSELECTED;
    const r = p.rgb[i * 3] * gain;
    const g = p.rgb[i * 3 + 1] * gain;
    const b = p.rgb[i * 3 + 2] * gain;
    const left = Math.max(0, Math.ceil(cx - outer));
    const right = Math.min(width - 1, Math.floor(cx + outer));
    const top = Math.max(0, Math.ceil(cy - outer));
    const bottom = Math.min(height - 1, Math.floor(cy + outer));
    for (let ty = top; ty <= bottom; ty++) {
      const dy = ty - cy;
      for (let tx = left; tx <= right; tx++) {
        const dx = tx - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= outer2) continue;
        const w = d2 <= inner2 ? 1 : Math.min(1, (outer - Math.sqrt(d2)) / disc.edge);
        const at = (ty * width + tx) * 3;
        sums[at] += r * w;
        sums[at + 1] += g * w;
        sums[at + 2] += b * w;
      }
    }
  }
}

/** (1 - e^-m) / m for m from 0 up to TONE_MAX, in steps of 1 / TONE_STEPS. */
const TONE_MAX = 16;
const TONE_STEPS = 64;
const TONE = new Float32Array(TONE_MAX * TONE_STEPS + 1);
for (let i = 0; i < TONE.length; i++) {
  const m = i / TONE_STEPS;
  TONE[i] = m === 0 ? 1 : -Math.expm1(-m) / m;
}

/**
 * From this much light a pixel turns toward white, by the logarithm of its light, and is
 * whitest at WHITEN_TO: a few stars keep their color, and a crowd's density still reads
 * where every pixel is already as bright as it can be.
 */
export const WHITEN_FROM = 3;
const WHITEN_TO = 500;
export const WHITEN_MOST = 0.9;
/** How much whiter a pixel is for each factor of e in its light, from WHITEN_FROM up. */
export const WHITEN_SCALE = WHITEN_MOST / Math.log(WHITEN_TO / WHITEN_FROM);

/**
 * Maps the sums to pixels (RGBA, not premultiplied, the same size). A pixel's opacity is
 * 1 - e^-m of its strongest channel, so it never clips, and its color is kept; only a dense
 * crowd whitens. Pixels no star lit stay clear, and the frame's background shows through.
 */
export function toneMap(sums: Float32Array, pixels: Uint8ClampedArray) {
  const count = pixels.length / 4;
  for (let i = 0; i < count; i++) {
    const r = sums[i * 3];
    const g = sums[i * 3 + 1];
    const b = sums[i * 3 + 2];
    const most = r > g ? (r > b ? r : b) : g > b ? g : b;
    const at = i * 4;
    if (most <= 0) {
      pixels[at + 3] = 0;
      continue;
    }
    const scale = most >= TONE_MAX ? 1 / most : TONE[Math.round(most * TONE_STEPS)];
    const white =
      most <= WHITEN_FROM ? 0 : Math.min(WHITEN_MOST, Math.log(most / WHITEN_FROM) * WHITEN_SCALE);
    // The pixel is its color at full strength, laid over the frame as strongly as it is
    // bright, so faint light doesn't box the frame's own gradient in black.
    const red = r / most;
    const green = g / most;
    const blue = b / most;
    pixels[at] = 255 * (red + (1 - red) * white);
    pixels[at + 1] = 255 * (green + (1 - green) * white);
    pixels[at + 2] = 255 * (blue + (1 - blue) * white);
    pixels[at + 3] = 255 * most * scale;
  }
}

/**
 * How large a star is drawn, in the pixels it's drawn in: larger as the view closes in, and
 * when few stars are shown, so a few hundred are each easy to see.
 */
export function pointRadius(zoom: number, shown: number, pixelRatio: number) {
  const sparse = Math.min(2.6, Math.max(1, (20000 / Math.max(shown, 1)) ** 0.25));
  return Math.min(4.5, 0.62 * Math.sqrt(Math.max(zoom, 0.5)) * sparse) * pixelRatio;
}
