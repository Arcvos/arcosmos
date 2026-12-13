// Where the size comparison draws its two stars, at true relative size, for a zoom between
// the widest view (both fit, side by side) and the closest (the smaller star fills much of
// the frame, the larger a wall of its surface beside it). Lengths are in frame heights,
// from the middle of the free area, y up, as the portrait shaders take them.

/** Clear space between the two stars' edges, in frame heights, at every zoom. */
export const GAP = 0.06;
/** At the widest view, the pair spans at most this share of the frame's width... */
const FIT_WIDTH = 0.86;
/** ...and the larger star at most this share of its height. */
export const FIT_HEIGHT = 0.78;
/** At the closest view, the smaller star's diameter is this share of the frame's shorter side. */
const CLOSE = 0.5;
/** Below this ratio of closest to widest scale there's nothing to zoom into. */
export const MIN_ZOOM_RANGE = 1.5;

/** Frame heights per solar radius at the widest view (`fit`) and the closest (`close`). */
export function zoomRange(radii: readonly [number, number], aspect: number) {
  const [a, b] = radii;
  const fit = Math.min(
    (FIT_WIDTH * aspect - GAP) / (2 * (a + b)),
    FIT_HEIGHT / (2 * Math.max(a, b)),
  );
  const close = (CLOSE * Math.min(1, aspect)) / (2 * Math.min(a, b));
  return { fit, close: Math.max(fit, close) };
}

/**
 * Each star's radius at the closest view, ignoring the frame's shape: the largest it's
 * drawn, which the renderer sizes surface detail for.
 */
export function closeRadii(radii: readonly [number, number]): [number, number] {
  const scale = CLOSE / (2 * Math.min(...radii));
  return [radii[0] * scale, radii[1] * scale];
}

/** Whether the pair differs enough in size to offer a zoom. */
export function canZoom(radii: readonly [number, number], aspect: number) {
  const { fit, close } = zoomRange(radii, aspect);
  return close / fit >= MIN_ZOOM_RANGE;
}

/** Zoom `t` after scaling the view by `factor` (above 1 closer), kept within 0 to 1. */
export function zoomBy(
  radii: readonly [number, number],
  aspect: number,
  t: number,
  factor: number,
) {
  const { fit, close } = zoomRange(radii, aspect);
  const span = Math.log(close / fit);
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, t + Math.log(factor) / span));
}

/** How many times larger the view at zoom `t` draws the stars than the widest view. */
export function magnification(radii: readonly [number, number], aspect: number, t: number) {
  const { fit, close } = zoomRange(radii, aspect);
  return (close / fit) ** Math.min(1, Math.max(0, t));
}

export interface Layout {
  /** Frame heights per solar radius. */
  scale: number;
  /** Each star's center, the first on the left. */
  centers: [[number, number], [number, number]];
  /** Each star's radius. */
  radii: [number, number];
  /** Which star is the smaller (the second, when they're equal). */
  smaller: 0 | 1;
}

/**
 * The two stars, the first on the left, at zoom `t`: 0 the widest view, 1 the closest, the
 * scale between them on a log scale. As it closes in, the smaller star moves from its place
 * in the widest view to the middle of the frame, so it stays in view throughout, and the
 * larger keeps the same gap from it.
 */
export function layoutAt(radii: readonly [number, number], aspect: number, t: number): Layout {
  const [a, b] = radii;
  const zoom = Math.min(1, Math.max(0, t));
  const { fit, close } = zoomRange(radii, aspect);
  const scale = fit * (close / fit) ** zoom;
  const smaller = a < b ? 0 : 1;

  // The widest view: the pair centered, with the gap between them.
  const half = (2 * (a + b) * fit + GAP) / 2;
  const fitX = smaller === 0 ? -half + a * fit : half - b * fit;
  const x = fitX * (1 - zoom);
  const between = a * scale + GAP + b * scale;
  const [xa, xb] = smaller === 0 ? [x, x + between] : [x - between, x];
  return {
    scale,
    centers: [
      [xa, 0],
      [xb, 0],
    ],
    radii: [a * scale, b * scale],
    smaller,
  };
}
