// The constellation chart's geometry: where each star falls on the page, how large and what
// color it is drawn, and where its name goes. Nothing here draws; ConstellationChart does.

const RAD = Math.PI / 180;

export interface SkyPoint {
  /** ICRS right ascension and declination, in degrees. */
  ra: number;
  dec: number;
}

export type Vec = [number, number, number];

function unit({ ra, dec }: SkyPoint): Vec {
  const cos = Math.cos(dec * RAD);
  return [cos * Math.cos(ra * RAD), cos * Math.sin(ra * RAD), Math.sin(dec * RAD)];
}

function dot(a: Vec, b: Vec) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** The angle between two points on the sky, in degrees. */
export function separation(a: SkyPoint, b: SkyPoint) {
  return Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) / RAD;
}

/** The middle of a set of points on the sky: the direction of their summed unit vectors. */
export function skyCenter(points: SkyPoint[]): SkyPoint {
  const sum: Vec = [0, 0, 0];
  for (const p of points) {
    const v = unit(p);
    sum[0] += v[0];
    sum[1] += v[1];
    sum[2] += v[2];
  }
  const length = Math.hypot(...sum) || 1;
  const ra = Math.atan2(sum[1], sum[0]) / RAD;
  return { ra: (ra + 360) % 360, dec: Math.asin(sum[2] / length) / RAD };
}

/** The widest angle between any two of the points, in degrees. */
export function skyExtent(points: SkyPoint[]) {
  let widest = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      widest = Math.max(widest, separation(points[i], points[j]));
    }
  }
  return widest;
}

/** A chart's axes on the sky: the direction of its center, and east and north there. */
export interface Basis {
  center: Vec;
  east: Vec;
  north: Vec;
}

export function basisOf(center: SkyPoint): Basis {
  const c = unit(center);
  // East is the direction of growing right ascension at the center, north is toward the pole.
  const east: Vec = [-Math.sin(center.ra * RAD), Math.cos(center.ra * RAD), 0];
  const north: Vec = [
    c[1] * east[2] - c[2] * east[1],
    c[2] * east[0] - c[0] * east[2],
    c[0] * east[1] - c[1] * east[0],
  ];
  return { center: c, east, north };
}

/**
 * Points on the sky as a flat chart about `center`: a stereographic projection, which keeps
 * shapes true, with north up and east to the left, as the sky is seen. In degrees at the
 * center, x to the right and y down.
 */
export function project(points: SkyPoint[], center: SkyPoint): { x: number; y: number }[] {
  const { center: c, east, north } = basisOf(center);
  return points.map((p) => {
    const v = unit(p);
    const k = 2 / (1 + dot(v, c)) / RAD;
    return { x: -dot(v, east) * k, y: -dot(v, north) * k };
  });
}

/** The direction on the sky of a point of such a chart: `project`, inverted. */
export function unproject(x: number, y: number, { center, east, north }: Basis): Vec {
  const e = -x * RAD;
  const n = -y * RAD;
  const rho = Math.hypot(e, n);
  if (rho < 1e-12) return [center[0], center[1], center[2]];
  const angle = 2 * Math.atan(rho / 2);
  const along = Math.sin(angle) / rho;
  const toward = Math.cos(angle);
  return [
    toward * center[0] + along * (e * east[0] + n * north[0]),
    toward * center[1] + along * (e * east[1] + n * north[1]),
    toward * center[2] + along * (e * east[2] + n * north[2]),
  ];
}

export interface Size {
  width: number;
  height: number;
}

/**
 * Room kept around the figure, in pixels: at the sides and top for its stars' names, and
 * under it for the constellation's own.
 */
export const MARGIN = { x: 84, top: 44, bottom: 104 };

/** The margins for a box: less in a small one. */
export function marginsOf(size: Size) {
  return {
    x: Math.min(MARGIN.x, size.width * 0.2),
    top: Math.min(MARGIN.top, size.height * 0.12),
    bottom: Math.min(MARGIN.bottom, size.height * 0.2),
  };
}

/** The most a degree is drawn at, so a small figure (Crux) doesn't fill a wide screen. */
export const MAX_PIXELS_PER_DEGREE = 64;

/**
 * The projected points fitted to a box: the figure's bounding box in the middle of what the
 * margins leave, as large as they allow.
 */
export function fit(projected: { x: number; y: number }[], size: Size) {
  const xs = projected.map((p) => p.x);
  const ys = projected.map((p) => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const margins = marginsOf(size);
  const room = {
    width: Math.max(40, size.width - 2 * margins.x),
    height: Math.max(40, size.height - margins.top - margins.bottom),
  };
  const scale = Math.min(
    MAX_PIXELS_PER_DEGREE,
    room.width / Math.max(x1 - x0, 1e-6),
    room.height / Math.max(y1 - y0, 1e-6),
  );
  /** The projected point drawn at `middle`, and where in the box that is. */
  const origin = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const middle = { x: size.width / 2, y: margins.top + room.height / 2 };
  return {
    /** Pixels per degree at the chart's center. */
    scale,
    origin,
    middle,
    points: projected.map((p) => ({
      x: middle.x + (p.x - origin.x) * scale,
      y: middle.y + (p.y - origin.y) * scale,
    })),
  };
}

/** A star's drawn radius in pixels, by apparent magnitude: Sirius 8, a fourth-magnitude star 2. */
export function starRadius(magnitude: number) {
  return Math.max(2.2, Math.min(8.2, 8.2 - 1.1 * (magnitude + 1.5)));
}

/** B − V against a tint, bluest first. The colors are exaggerated: true star colors are pale. */
const TINTS: [number, [number, number, number]][] = [
  [-0.3, [150, 180, 255]],
  [0.0, [196, 214, 255]],
  [0.3, [240, 240, 255]],
  [0.6, [255, 242, 214]],
  [1.0, [255, 212, 154]],
  [1.5, [255, 176, 112]],
  [2.0, [255, 148, 88]],
];

/** The color a star is tinted, from its B − V. Without one, a neutral white. */
export function starTint(bv: number | null) {
  if (bv === null) return "rgb(232, 236, 255)";
  const i = TINTS.findIndex(([at]) => bv <= at);
  if (i === 0) return rgb(TINTS[0][1]);
  if (i === -1) return rgb(TINTS[TINTS.length - 1][1]);
  const [a, from] = TINTS[i - 1];
  const [b, to] = TINTS[i];
  const t = (bv - a) / (b - a);
  return rgb([0, 1, 2].map((c) => from[c] + (to[c] - from[c]) * t) as [number, number, number]);
}

function rgb(c: [number, number, number]) {
  return `rgb(${c.map(Math.round).join(", ")})`;
}

/** A star as drawn: its center and radius, in pixels. */
export interface Disc {
  x: number;
  y: number;
  r: number;
}

/** Where a star's name goes: the text's anchor point, at its vertical middle. */
export interface LabelPlace {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  /** The box the text takes, for tests and for keeping other names clear. */
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** The label's type, as ConstellationChart sets it. */
export const LABEL = { size: 11.5, height: 15, charWidth: 6.3, gap: 6 };

/** The places tried for a name, as [x direction, y direction], best first. */
const PLACES: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export type Box = LabelPlace["box"];

function boxAt(disc: Disc, [dx, dy]: [number, number], width: number): Box {
  const reach = disc.r + LABEL.gap;
  // Diagonal places tuck in toward the star, since a corner is what comes nearest it.
  const d = dx !== 0 && dy !== 0 ? reach * 0.72 : reach;
  const x0 = dx > 0 ? disc.x + d : dx < 0 ? disc.x - d - width : disc.x - width / 2;
  const y0 = dy > 0 ? disc.y + d : dy < 0 ? disc.y - d - LABEL.height : disc.y - LABEL.height / 2;
  return { x0, y0, x1: x0 + width, y1: y0 + LABEL.height };
}

function overlap(a: Box, b: Box) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** How much of a line lies inside a box, in pixels, sampled every 4. */
function lineInBox(a: Disc, b: Disc, box: Box) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(length / 4));
  let inside = 0;
  for (let s = 0; s <= steps; s++) {
    const x = a.x + ((b.x - a.x) * s) / steps;
    const y = a.y + ((b.y - a.y) * s) / steps;
    if (x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1) inside++;
  }
  return (inside * length) / steps;
}

/**
 * A place for each star's name, beside its star. The brightest stars choose first; each
 * takes the place that least covers the names already placed, the other stars and the
 * figure's lines, and stays inside the chart.
 */
export function placeLabels(
  discs: (Disc | null)[],
  labels: string[],
  lines: [number, number][],
  size: Size,
  avoid: Box[] = [],
): (LabelPlace | null)[] {
  const placed: (LabelPlace | null)[] = discs.map(() => null);
  const order = discs
    .map((d, i) => ({ d, i }))
    .filter((e): e is { d: Disc; i: number } => e.d !== null)
    .sort((a, b) => b.d.r - a.d.r);
  const segments = lines.flatMap(([a, b]) => {
    const from = discs[a];
    const to = discs[b];
    return from && to ? [[from, to] as const] : [];
  });

  for (const { d: disc, i } of order) {
    const width = labels[i].length * LABEL.charWidth + 4;
    let best: { cost: number; box: Box; place: [number, number] } | null = null;
    for (const [rank, place] of PLACES.entries()) {
      const box = boxAt(disc, place, width);
      let cost = rank * 6;
      for (const other of placed) if (other) cost += overlap(box, other.box) * 4;
      for (const other of discs) {
        if (!other || other === disc) continue;
        const pad = other.r + 3;
        cost +=
          overlap(box, {
            x0: other.x - pad,
            y0: other.y - pad,
            x1: other.x + pad,
            y1: other.y + pad,
          }) * 3;
      }
      for (const [from, to] of segments) cost += lineInBox(from, to, box) * 5;
      for (const kept of avoid) cost += overlap(box, kept) * 6;
      const outside =
        Math.max(0, -box.x0) +
        Math.max(0, box.x1 - size.width) +
        Math.max(0, -box.y0) +
        Math.max(0, box.y1 - size.height);
      cost += outside * 40;
      if (!best || cost < best.cost) best = { cost, box, place };
    }
    if (!best) continue;
    const { box, place } = best;
    placed[i] = {
      x: place[0] > 0 ? box.x0 : place[0] < 0 ? box.x1 : (box.x0 + box.x1) / 2,
      y: (box.y0 + box.y1) / 2,
      anchor: place[0] > 0 ? "start" : place[0] < 0 ? "end" : "middle",
      box,
    };
  }
  return placed;
}

/** The frame's edges a Viewport's panels and controls take, as `useViewport().insets`. */
export interface Edges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The focused figure's box is at least this wide before it gives up the frame's middle. */
export const MIN_FOCUS_WIDTH = 340;

/** A neighbor is drawn at most this large, against the focused figure's 1. */
export const SIDE_SCALE = 0.44;

/**
 * The carousel across a frame: the box the focused figure is drawn in, and where its
 * neighbors sit at each side, smaller.
 *
 * The box is in the middle of the frame, as wide as the panel's column on the left allows,
 * and the same margin is kept on the right, so the neighbors sit evenly either side. Where
 * that leaves too little (a tablet), the box takes the free area instead, and the left
 * neighbor is mostly under the panel. On a phone the neighbors are slivers at the edges.
 */
export function carouselLayout(size: Size, insets: Edges) {
  const phone = size.width < 640;
  const peek = phone ? 28 : size.width * 0.2;
  const left = Math.max(insets.left, peek);
  const right = Math.max(insets.right, peek);
  const even = Math.max(left, right);
  const centered = size.width - 2 * even >= MIN_FOCUS_WIDTH;
  const x0 = centered ? even : left;
  const x1 = size.width - (centered ? even : right);
  const y0 = insets.top;
  const width = Math.max(120, x1 - x0);
  const height = Math.max(120, size.height - insets.bottom - y0);
  const middle = x0 + width / 2;
  const scale = Math.max(0.2, Math.min(SIDE_SCALE, Math.min(x0, size.width - x1) / width));
  return {
    focus: { x: x0, y: y0, width, height },
    side: {
      scale,
      /** How far a neighbor's middle is from the focused figure's, to the left and right. */
      left: x0 / 2 - middle,
      right: (x1 + size.width) / 2 - middle,
      /** Neighbors sit a little lower, clear of the panel above the left one. */
      down: phone ? 0 : size.height * 0.12,
    },
  };
}

/** A round angle for the chart's scale bar, at most `maxPixels` long: 1°, 2°, 5°, 10°, 20°. */
export function scaleBar(pixelsPerDegree: number, maxPixels = 110) {
  const degrees = [20, 10, 5, 2, 1].find((d) => d * pixelsPerDegree <= maxPixels) ?? 1;
  return { degrees, pixels: degrees * pixelsPerDegree };
}
