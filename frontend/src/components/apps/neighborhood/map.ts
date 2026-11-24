// Draws the stellar neighborhood into a 2D canvas: a perspective view of the stars around
// the center, seen by a camera orbiting a focus point the reader can move anywhere
// (camera.ts). Up is the north galactic pole, and the grid lies in the plane through the
// center parallel to the galactic plane. Each star can stand on a line down (or up) to that
// plane, so its height above it reads at a glance.
//
// The camera can pull back until the whole Milky Way is in view. The Galaxy itself is drawn
// behind this canvas, from the same camera (galaxy/renderer.ts, galaxyView); this canvas
// adds its labels and rings. As the camera gets farther from the map's center, the grid and
// the stars fade, the Galaxy's labels come in, and the center's bracket stays, marking
// where the neighborhood is.
//
// The stars themselves are drawn on the GPU (starlayer/), on a canvas of their own between
// the two, from the same camera (starView); this canvas then only labels and rings the few
// that need it. Without WebGL2 it draws them itself (drawStars).
//
// A scene can hold a second, larger set of stars, `bulk` (allStars.ts): every star in the
// nearby-stars table, packed for the GPU with no object per star. The GPU draws it after the
// scene's own; this canvas makes an object only for the few of it that it labels or rings.
import type { BulkStars } from "./allStars";
import { FADE_MS, labelState, NEAR_EVERY_MS, nearNamed, type LabelState } from "./labels";
import { eyeOf, frameOf, initialCamera, remoteness, type Camera, type View } from "./camera";
import { ARM_LABELS, modelToMap, mapToModel } from "./galaxy/model";
import type { GalaxyView } from "./galaxy/renderer";
import type { StarView } from "./starlayer/renderer";
import { crowdOf, fadeAt, radiusAt } from "./starlayer/crowd";
import { STAR_BYTES } from "./starlayer/data";
import { flareOf, SPIKE_STRENGTH, spikeLength } from "./starlayer/flare";
import { glowColor, RIM_GLOW } from "./starlayer/palette";
import { HOLLOW_WIDTH, markRadius, RING } from "./starlayer/rings";
import { LY_PER_PC, starSize, type MapStar, type Rgb, type Vec3 } from "./stars";

export interface Scene {
  stars: MapStar[];
  /** More stars, drawn after `stars`: every star in the table, for the "All" option. */
  bulk?: BulkStars | null;
  radiusPc: number;
  ringStepLy: number;
  center: { label: string; color: Rgb };
  /** The Sun's place on the map: parsecs from the center, galactic axes. */
  sun: Vec3;
  /** Ring the stars with planets: off when only such stars are shown. */
  ringHosts: boolean;
  /** Draw each star's line down to the plane, and where it meets it. On unless false. */
  stems?: boolean;
  /**
   * Draw the stars alone, as the movie does and the interface hidden: no grid, names, rings,
   * marks, measurements or brackets, nor the Galaxy's labels. The center is drawn as a star.
   */
  bare?: boolean;
  selected: string | null;
  hovered: string | null;
  /** Two stars' keys and the label of the distance between them. */
  measure: { from: string; to: string; label: string | null } | null;
}

/** How many stars the scene draws. */
export function starCount(scene: Pick<Scene, "stars" | "bulk">) {
  return scene.stars.length + (scene.bulk?.data.count ?? 0);
}

/** A star of the scene by key, from its own stars or else its bulk set. */
export function findStar(scene: Pick<Scene, "stars" | "bulk">, key: string): MapStar | undefined {
  const own = indexOf(scene.stars).byKey.get(key);
  if (own) return own;
  const index = scene.bulk?.find(key) ?? -1;
  return index >= 0 ? scene.bulk!.mapStar(index) : undefined;
}

/** Nothing nearer the camera than this share of its distance from its focus is drawn. */
const NEAR = 0.02;
/** The camera's distances from the Sun, parsecs, over which the real sky gives way to the model. */
const SKY_UNTIL = 500;
const MODEL_FROM = 3_000;

/** 0 at `from` and below, 1 at `to` and above, smooth between, on a log scale. */
function logStep(x: number, from: number, to: number) {
  const t = Math.min(1, Math.max(0, Math.log(x / from) / Math.log(to / from)));
  return t * t * (3 - 2 * t);
}

/**
 * For a crowd (starlayer/crowd.ts), the camera's distances from the Sun, parsecs, past which
 * its light dims and by which it's gone (scales). A crowd is part of the nearby-stars table,
 * within about 125 pc of the Sun, so it dims as the real sky gives way to the model, and "All"'s
 * opening view (camera.ts, initialCamera: 340 pc from a center within 100 pc of the Sun)
 * keeps nearly all of it.
 */
export const CROWD_DIM_PC = 500;
export const CROWD_GONE_PC = 2_000;

/**
 * How much of each layer shows, 0 to 1, for how far the camera is from the map's center
 * (camera.ts, remoteness): the grid and the stars' labels while the sphere fills the view,
 * the stars until it shrinks to a speck, the Galaxy's labels and rings once it's in view.
 *
 * A crowd's stars go much sooner. Each keeps at least a pixel and the crowd's floor of light
 * (crowd.ts, CROWD_FLOOR) however far away it is. Seen from outside, the crowd's light stays
 * about the same while its disc shrinks, so it gets brighter the farther the camera goes,
 * until every star in the table is a white ball against the Galaxy. So past CROWD_DIM_PC
 * its light falls with the square of the camera's distance, as a real cluster's does,
 * holding the disc at the brightness it had there. It fades out altogether by
 * CROWD_GONE_PC, before the Galaxy's labels come in. The grid and the names never outlast
 * the stars.
 */
export function scales(camera: Camera, scene: Pick<Scene, "radiusPc" | "stars" | "bulk" | "sun">) {
  const d = remoteness(camera);
  const r = scene.radiusPc;
  let stars = 1 - logStep(d, r * 40, r * 160);
  const crowd = crowdOf(starCount(scene));
  if (crowd > 0) {
    const [x, y, z] = eyeOf(camera);
    const { sun } = scene;
    const fromSun = Math.hypot(x - sun[0], y - sun[1], z - sun[2]);
    const sky =
      Math.min(1, CROWD_DIM_PC / fromSun) ** 2 *
      (1 - logStep(fromSun, CROWD_DIM_PC, CROWD_GONE_PC));
    stars = Math.min(stars, 1 + (sky - 1) * crowd);
  }
  return {
    grid: Math.min(stars, 1 - logStep(d, r * 12, r * 40)),
    stars,
    galaxy: logStep(d, 1_800, 6_000),
  };
}

/** The galactic center on the map, parsecs. */
function galacticCenter(scene: Pick<Scene, "sun">): Vec3 {
  return modelToMap([0, 0, 0], scene.sun);
}

/** What the Milky Way behind the map draws for this camera (galaxy/renderer.ts). */
export function galaxyView(camera: Camera, view: View, scene: Scene): GalaxyView {
  const { eye, forward, right, up, focal } = frameOf(camera, view);
  const fromSun = Math.hypot(eye[0] - scene.sun[0], eye[1] - scene.sun[1], eye[2] - scene.sun[2]);
  return {
    eye: mapToModel(eye, scene.sun),
    forward,
    right,
    up,
    width: view.width,
    height: view.height,
    focal,
    sky: 1 - logStep(fromSun, SKY_UNTIL, MODEL_FROM),
    // Behind the neighborhood the sky is nearly black, only its broad glow showing faintly,
    // brightest toward the galactic center, so nothing in it competes with the map's stars.
    // It comes up gradually as the camera leaves the neighborhood, and is at full
    // brightness once the Galaxy fills the view.
    quiet: 1 - logStep(remoteness(camera), Math.min(scene.radiusPc * 30, 3_000), 6_000),
  };
}

/** What the GPU draws of the stars for this camera (starlayer/renderer.ts): as drawStars would. */
export function starView(camera: Camera, view: View, scene: Scene): StarView {
  const { eye, forward, right, up, focal } = frameOf(camera, view);
  const show = scales(camera, scene);
  return {
    eye,
    forward,
    right,
    up,
    width: view.width,
    height: view.height,
    focal,
    near: camera.distance * NEAR,
    reference: sizeReference(scene.radiusPc),
    density: densityOf(starCount(scene)),
    crowd: crowdOf(starCount(scene)),
    ...starLook(densityOf(starCount(scene))),
    stars: show.stars,
    stems: scene.stems === false || scene.bare ? 0 : show.grid,
    grid: show.grid,
    ringHosts: scene.ringHosts,
    marks: !scene.bare,
  };
}

export interface Projected {
  x: number;
  y: number;
  depth: number;
  /** The size reference over depth: above 1 nearer the camera than that. */
  scale: number;
}

/**
 * The depth at which a star is drawn at its own size (stars.ts, starSize): the starting
 * camera's distance. Nearer, as the camera closes in, it's drawn larger; farther, smaller.
 */
export function sizeReference(radiusPc: number) {
  return initialCamera(radiusPc).distance;
}

/**
 * Projects points in the scene to canvas pixels, for one camera and view; `reference` sets
 * the scale each point is drawn at (sizeReference).
 */
export function projector(camera: Camera, view: View, reference = camera.distance) {
  const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view);
  const midX = view.width / 2;
  const midY = view.height / 2;
  const near = camera.distance * NEAR;
  return (p: Vec3): Projected | null => {
    const vx = p[0] - eye[0];
    const vy = p[1] - eye[1];
    const vz = p[2] - eye[2];
    const depth = vx * f[0] + vy * f[1] + vz * f[2];
    if (depth < near) return null;
    const xc = vx * r[0] + vy * r[1] + vz * r[2];
    const yc = vx * u[0] + vy * u[1] + vz * u[2];
    return {
      x: midX + (xc / depth) * focal,
      y: midY - (yc / depth) * focal,
      depth,
      scale: reference / depth,
    };
  };
}

/**
 * A star's radius on screen: its size at the starting distance, growing as the camera
 * closes in (up to 3 times) and shrinking as it pulls back (down to half); in a crowd, its
 * size for its apparent brightness (starlayer/crowd.ts). The star layer's shaders do the
 * same (starlayer/shaders.ts, radiusOf).
 */
function radiusOf(star: MapStar, p: Projected, crowd: number) {
  return radiusAt(star.size, p.depth, p.scale, crowd);
}

/**
 * How a star is drawn for how crowded the view is (densityOf): its solid body, in radii,
 * 0.85 with a hundred or two stars and down to 0.4 among thousands, so a crowd doesn't add
 * up to a white blot; how far its glow reaches, in radii; how strong the glow is, in its
 * vivid color (starlayer/palette.ts, darker than the star's own, so a little stronger); and
 * how strong its flare is (starlayer/flare.ts), down to about half in a crowd, so a thousand
 * spikes don't turn into a mesh.
 */
export function starLook(density: number) {
  const sparse = Math.min(1, Math.max(0, (density - 0.35) / 0.65));
  const body = 0.4 + 0.45 * sparse;
  return {
    body,
    reach: Math.max(body + 0.55, 3 * density),
    halo: 0.5 * (0.4 + 0.6 * sparse),
    flare: 0.45 + 0.55 * sparse,
  };
}

/**
 * The star under a point on the canvas, if any: the nearest on screen within reach. None
 * once the camera is so far out that the stars run together.
 */
export function pick(
  camera: Camera,
  view: View,
  scene: Scene,
  x: number,
  y: number,
): string | null {
  if (scales(camera, scene).stars < 0.5) return null;
  const project = projector(camera, view, sizeReference(scene.radiusPc));
  const crowd = crowdOf(starCount(scene));
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const star of scene.stars) {
    const p = project(star.position);
    if (!p) continue;
    const reach = Math.max(9, radiusOf(star, p, crowd) + 5);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= reach && d < bestDistance) {
      best = star.key;
      bestDistance = d;
    }
  }
  // The bulk set, read from its packed records: an object only for the nearest.
  const bulk = scene.bulk;
  if (bulk) {
    const floats = new Float32Array(bulk.data.bytes);
    let bestIndex = -1;
    for (let i = 0; i < bulk.data.count; i++) {
      const f = (i * STAR_BYTES) / 4;
      const p = project([floats[f], floats[f + 1], floats[f + 2]]);
      if (!p) continue;
      const reach = Math.max(9, radiusAt(floats[f + 4], p.depth, p.scale, crowd) + 5);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= reach && d < bestDistance) {
        bestIndex = i;
        bestDistance = d;
      }
    }
    if (bestIndex >= 0) best = bulk.keyAt(bestIndex);
  }
  return best;
}

/** The size the center is drawn at when bare: a star of the Sun's absolute G (stars.ts, starSize). */
const CENTER_SIZE = starSize(4.67);

const sprites = new Map<string, HTMLCanvasElement>();

/**
 * A star in its color, drawn scaled to its glow (starLook's reach, in radii): a solid body to
 * 0.85 radii, white-hot at its middle and turning toward the glow's color at its edge, and a
 * halo in the glow's color (starlayer/palette.ts) fading beyond. As the star layer's GLOW
 * (starlayer/shaders.ts) draws it when the glow reaches 3 radii; in crowds it's close.
 */
function sprite(color: Rgb) {
  const key = color.join(",");
  let canvas = sprites.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const glow = glowColor(color);
  const [r, g, b] = glow;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  const hot = color.map((c) => Math.round(c + (255 - c) * 0.6));
  const rim = color.map((c, i) => Math.round(c + (glow[i] - c) * RIM_GLOW));
  const mid = color.map((c, i) => Math.round((c + hot[i]) / 2));
  gradient.addColorStop(0, `rgb(${hot[0]} ${hot[1]} ${hot[2]})`);
  gradient.addColorStop(0.14, `rgb(${mid[0]} ${mid[1]} ${mid[2]})`);
  gradient.addColorStop(0.27, `rgb(${rim[0]} ${rim[1]} ${rim[2]})`);
  gradient.addColorStop(0.3, `rgb(${r} ${g} ${b} / 0.47)`);
  gradient.addColorStop(0.45, `rgb(${r} ${g} ${b} / 0.26)`);
  gradient.addColorStop(0.65, `rgb(${r} ${g} ${b} / 0.09)`);
  gradient.addColorStop(1, `rgb(${r} ${g} ${b} / 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  sprites.set(key, canvas);
  return canvas;
}

const flareSprites = new Map<string, HTMLCanvasElement>();

/**
 * A star's flare in its glow's color (starlayer/palette.ts), drawn scaled to its spikes'
 * length (starlayer/flare.ts): four spikes along the axes, fading and narrowing to a point. As
 * the star layer's GLOW draws them, though without its halo drawn in between them.
 */
function flareSprite(color: Rgb) {
  const key = color.join(",");
  let canvas = flareSprites.get(key);
  if (canvas) return canvas;
  const size = 96;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  const tint = glowColor(color);
  // One spike at `along` and `across` it, in spike lengths: about 1.5 px wide at a 25 px spike.
  const spike = (along: number, across: number) => {
    const t = Math.min(along, 1);
    const w = 0.06 * (1 - t) + 0.018;
    return (1 - t) ** 2.4 * Math.exp(-((across / w) ** 2));
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = Math.abs(((x + 0.5) / size) * 2 - 1);
      const v = Math.abs(((y + 0.5) / size) * 2 - 1);
      const a = Math.min(1, spike(u, v) + spike(v, u));
      const i = (y * size + x) * 4;
      image.data[i] = tint[0];
      image.data[i + 1] = tint[1];
      image.data[i + 2] = tint[2];
      image.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  flareSprites.set(key, canvas);
  return canvas;
}

const GRID = "rgb(156 128 255 / 0.16)";
const GRID_EDGE = "rgb(184 160 255 / 0.42)";
const GRID_TEXT = "rgb(200 186 255 / 0.62)";
const HOST = "rgb(185 161 255 / 0.9)";
const LABEL_FONT = "500 12px 'IBM Plex Sans', system-ui, sans-serif";
const SMALL_FONT = "500 11px 'IBM Plex Sans', system-ui, sans-serif";

/** Draws a closed curve (a circle in a plane), broken where it passes behind the camera. */
function ring(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  at: (t: number) => Vec3,
) {
  ctx.beginPath();
  let open = false;
  for (let i = 0; i <= 120; i++) {
    const p = project(at((i / 120) * Math.PI * 2));
    if (!p) {
      open = false;
      continue;
    }
    if (open) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
    open = true;
  }
  ctx.stroke();
}

/** A circle of `radius` around the map's center, in its plane. */
const around =
  (radius: number) =>
  (t: number): Vec3 => [radius * Math.cos(t), radius * Math.sin(t), 0];

type Box = [left: number, top: number, right: number, bottom: number];

function overlaps(box: Box, boxes: Box[]) {
  return boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
}

/** Draws the grid, and returns where its distance labels went, for star labels to avoid. */
function grid(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  scene: Scene,
  canvasWidth: number,
): Box[] {
  const boxes: Box[] = [];
  const step = scene.ringStepLy / LY_PER_PC;
  const R = scene.radiusPc;
  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  for (let k = 1; k * step < R - step * 0.25; k++) ring(ctx, project, around(k * step));
  // Spokes every 30 degrees, out to the search radius.
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    const a = project([0, 0, 0]);
    const b = project([R * Math.cos(t), R * Math.sin(t), 0]);
    if (!a || !b) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  // The search radius.
  ctx.strokeStyle = GRID_EDGE;
  ctx.setLineDash([4, 5]);
  ring(ctx, project, around(R));
  ctx.setLineDash([]);

  // The direction of the galactic center, past the end of the spoke toward it, with an arrow
  // the way it lies on screen.
  ctx.font = SMALL_FONT;
  ctx.fillStyle = GRID_TEXT;
  ctx.textBaseline = "middle";
  const center = project([0, 0, 0]);
  const edge = project([R * 1.12, 0, 0]);
  if (center && edge) {
    const dx = edge.x - center.x;
    const dy = edge.y - center.y;
    const text =
      Math.abs(dx) > 0.5 * Math.hypot(dx, dy)
        ? dx > 0
          ? "Galactic center →"
          : "← Galactic center"
        : dy < 0
          ? "↑ Galactic center"
          : "↓ Galactic center";
    const width = ctx.measureText(text).width;
    // Kept inside the canvas: on a narrow one the point can lie past its edge.
    const x = Math.min(Math.max(edge.x, width / 2 + 6), canvasWidth - width / 2 - 6);
    ctx.textAlign = "center";
    ctx.fillText(text, x, edge.y);
    boxes.push([x - width / 2, edge.y - 7, x + width / 2, edge.y + 7]);
  }
  // Ring distances along the same spoke, each where it overlaps no label already placed:
  // looking along the spoke, they crowd together.
  ctx.textAlign = "left";
  for (let k = 1; k * step <= R + 1e-9; k++) {
    const p = project([k * step, 0, 0]);
    if (!p) continue;
    const text = `${formatLy(k * scene.ringStepLy)} ly`;
    const box: Box = [p.x + 2, p.y - 14, p.x + 6 + ctx.measureText(text).width, p.y];
    if (overlaps(box, boxes)) continue;
    ctx.fillText(text, p.x + 4, p.y - 7);
    boxes.push(box);
  }
  return boxes;
}

function formatLy(ly: number) {
  return Number.isInteger(ly) ? String(ly) : ly.toFixed(1);
}

/** Light-years per kiloparsec, for the Galaxy's rings. */
const LY_PER_KPC = LY_PER_PC * 1000;

/** Rings in the galactic plane around its center, every 10,000 light-years, labeled. */
function galaxyGrid(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  scene: Scene,
  alpha: number,
  boxes: Box[],
) {
  ctx.lineWidth = 1;
  ctx.strokeStyle = `rgb(184 160 255 / ${0.16 * alpha})`;
  ctx.font = SMALL_FONT;
  ctx.fillStyle = `rgb(200 186 255 / ${0.6 * alpha})`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (let k = 1; k <= 5; k++) {
    const r = (k * 10_000) / LY_PER_KPC;
    ring(ctx, project, (t) => modelToMap([r * Math.cos(t), r * Math.sin(t), 0], scene.sun));
    // Labeled on the side the arms' labels leave clear (l = 270°, a quarter turn back).
    const p = project(modelToMap([0, -r, 0], scene.sun));
    if (!p) continue;
    const text = `${(k * 10_000).toLocaleString("en-US")} ly`;
    const width = ctx.measureText(text).width;
    const box: Box = [p.x + 2, p.y - 14, p.x + 6 + width, p.y];
    if (overlaps(box, boxes)) continue;
    ctx.fillText(text, p.x + 4, p.y - 7);
    boxes.push(box);
  }
}

interface Placed {
  star: MapStar;
  p: Projected;
  /** Its radius on screen (radiusOf), and the radius its marks hug (rings.ts, markRadius). */
  r: number;
  m: number;
}

interface LabelStyle {
  /** Drawn even where every spot overlaps another label. */
  force?: boolean;
  strong?: boolean;
  /** On a dark backing, for text over busy parts of the map. */
  backed?: boolean;
  /** The text's color, for labels of the Galaxy rather than of stars. */
  color?: string;
}

/**
 * A label beside a point drawn with radius `r`: to its right, else its left, else (for a
 * forced label) above or below it, wherever it overlaps no label already placed. A label
 * with no clear spot is left out, unless forced, when it goes to the right regardless.
 */
function label(
  ctx: CanvasRenderingContext2D,
  boxes: Box[],
  text: string,
  x: number,
  y: number,
  r: number,
  { force = false, strong = false, backed = false, color }: LabelStyle = {},
) {
  ctx.font = strong ? "600 13px 'IBM Plex Sans', system-ui, sans-serif" : LABEL_FONT;
  const width = ctx.measureText(text).width;
  const gap = r + 6;
  const spots: [number, number][] = [
    [x + gap, y],
    [x - gap - width, y],
    ...(force
      ? ([
          [x - width / 2, y - gap - 6],
          [x - width / 2, y + gap + 6],
          [x - width / 2, y - gap - 26],
          [x - width / 2, y + gap + 26],
        ] as [number, number][])
      : []),
  ];
  const boxAt = ([lx, ly]: [number, number]): Box => [lx - 3, ly - 9, lx + width + 3, ly + 9];
  let spot = spots.find((s) => !overlaps(boxAt(s), boxes));
  if (!spot) {
    if (!force) return;
    spot = spots[0];
  }
  const box = boxAt(spot);
  boxes.push(box);
  if (backed) {
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgb(5 6 12 / 0.82)";
    ctx.beginPath();
    ctx.roundRect(box[0] - 2, box[1] - 1, box[2] - box[0] + 4, box[3] - box[1] + 2, 5);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = color ?? (strong ? "rgb(255 255 255)" : "rgb(255 255 255 / 0.86)");
  ctx.fillText(text, spot[0], spot[1]);
}

/**
 * How much to soften each glow: 1 for a hundred or two stars, less as more crowd the view,
 * so a thousand overlapping glows don't add up to a white blot.
 */
function densityOf(count: number) {
  return Math.min(1, Math.max(0.35, 1 - 0.42 * Math.log10(Math.max(1, count / 150))));
}

/** For each set of stars, found once: each star by key, and the popular ones (names.ts). */
const indexes = new WeakMap<
  readonly MapStar[],
  { byKey: Map<string, MapStar>; popular: MapStar[] }
>();

function indexOf(stars: readonly MapStar[]) {
  let index = indexes.get(stars);
  if (!index) {
    index = {
      byKey: new Map(stars.map((s) => [s.key, s])),
      popular: stars.filter((s) => s.popular),
    };
    indexes.set(stars, index);
  }
  return index;
}

export interface DrawOptions {
  /** The stars are drawn on the GPU (starlayer/): this canvas only labels and rings them. */
  gpuStars?: boolean;
  /** What the names remember between frames (labels.ts); without it, they don't fade. */
  labels?: LabelState;
  /** The frame's time, ms (performance.now()), for the names' fades. */
  now?: number;
}

/**
 * Draws one frame. The context is set to CSS pixels, the view's unit. Returns whether
 * another frame is wanted though nothing moves: a name is still fading in or out.
 */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  view: View,
  camera: Camera,
  scene: Scene,
  { gpuStars = false, labels, now = 0 }: DrawOptions = {},
): boolean {
  ctx.clearRect(0, 0, view.width, view.height);
  const project = projector(camera, view, sizeReference(scene.radiusPc));
  const show = scales(camera, scene);
  const boxes: Box[] = [];

  if (show.galaxy > 0 && !scene.bare) galaxyGrid(ctx, project, scene, show.galaxy, boxes);
  if (show.grid > 0 && !scene.bare) {
    ctx.globalAlpha = show.grid;
    boxes.push(...grid(ctx, project, scene, view.width));
    ctx.globalAlpha = 1;
  }

  // The stars placed on screen here: every one when this canvas draws them; with the stars
  // on the GPU, only those it labels or rings, so a frame never visits every star.
  const placed: Placed[] = [];
  const density = densityOf(starCount(scene));
  const look = starLook(density);
  const { body } = look;
  const crowd = crowdOf(starCount(scene));
  if (show.stars > 0) {
    let stars: readonly MapStar[] = scene.stars;
    if (gpuStars) {
      // Only those it rings or measures from (none when bare). drawStarLabels finds the ones
      // it names.
      const keys = scene.bare
        ? []
        : [scene.selected, scene.hovered, scene.measure?.from, scene.measure?.to];
      stars = [...new Set(keys.flatMap((k) => (k && findStar(scene, k)) || []))];
    }
    for (const star of stars) {
      const p = project(star.position);
      if (!p) continue;
      const r = radiusOf(star, p, crowd);
      placed.push({ star, p, r, m: markRadius(r, body) });
    }
  }
  // Farthest first, so nearer stars draw over them.
  placed.sort((a, b) => b.p.depth - a.p.depth);
  if (!gpuStars) {
    if (scene.bulk && show.stars > 0) drawBulk(ctx, project, scene.bulk, show, crowd);
    drawStars(ctx, project, placed, scene, show, crowd);
  }

  // The center: a star with corner brackets around it, at every distance, marking where
  // the neighborhood is once the Galaxy fills the view. Drawn bare, it's only a star, sized
  // as the others are, as one of the Sun's size (the API gives no photometry for it).
  const c = project([0, 0, 0]);
  if (scene.bare) {
    if (c && show.stars > 0) {
      const r = radiusAt(CENTER_SIZE, c.depth, c.scale, crowd) * look.reach;
      ctx.globalAlpha = (0.4 + 0.6 * density) * show.stars * fadeAt(CENTER_SIZE, c.depth, crowd);
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(sprite(scene.center.color), c.x - r, c.y - r, r * 2, r * 2);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }
    return false;
  }
  if (c) {
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(sprite(scene.center.color), c.x - 15, c.y - 15, 30, 30);
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgb(255 255 255 / 0.85)";
    ctx.lineWidth = 1.5;
    const s = 11;
    const k = 4;
    ctx.beginPath();
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.moveTo(c.x + dx * s, c.y + dy * (s - k));
      ctx.lineTo(c.x + dx * s, c.y + dy * s);
      ctx.lineTo(c.x + dx * (s - k), c.y + dy * s);
    }
    ctx.stroke();
  }

  drawAnnotations(ctx, project, placed, scene, show, c, boxes);
  const state = labels ?? labelState();
  const animating = drawStarLabels(ctx, project, view, camera, scene, show, boxes, {
    state,
    now,
    fades: labels !== undefined,
    crowd,
    body,
  });
  ctx.shadowBlur = 0;
  return animating;
}

/**
 * The bulk set on this canvas, when the GPU can't draw it: a dot per star in its color, with
 * none of the glows or rings, since a canvas can't draw hundreds of thousands of them a frame.
 * The labels and rings of the few that need them come with the scene's own (drawMap).
 */
function drawBulk(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  bulk: BulkStars,
  show: ReturnType<typeof scales>,
  crowd: number,
) {
  const floats = new Float32Array(bulk.data.bytes);
  const u8 = new Uint8Array(bulk.data.bytes);
  for (let i = 0; i < bulk.data.count; i++) {
    const f = (i * STAR_BYTES) / 4;
    const p = project([floats[f], floats[f + 1], floats[f + 2]]);
    if (!p) continue;
    ctx.globalAlpha = 0.8 * show.stars * fadeAt(floats[f + 4], p.depth, crowd);
    const b = i * STAR_BYTES + 12;
    ctx.fillStyle = `rgb(${u8[b]} ${u8[b + 1]} ${u8[b + 2]})`;
    ctx.fillRect(p.x - 0.75, p.y - 0.75, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
}

/**
 * The stars on this canvas, when the GPU can't draw them (starlayer/ draws the same): each
 * one's line to the plane, its glow or open circle, and its rings. `placed` is farthest first.
 */
function drawStars(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  placed: Placed[],
  scene: Scene,
  show: ReturnType<typeof scales>,
  crowd: number,
) {
  const density = densityOf(placed.length);

  // Each star's line to the plane, and where it meets it, unless they're turned off. Drawn
  // bare, the stars have no lines, nor marks.
  const bare = scene.bare === true;
  const lines = scene.stems === false || bare ? 0 : show.grid;
  ctx.lineWidth = 1;
  for (const { star } of lines > 0 ? placed : []) {
    const [x, y, z] = star.position;
    const top = project(star.position);
    const foot = project([x, y, 0]);
    if (!top || !foot) continue;
    const [r, g, b] = star.color;
    const alpha = (star.uncertain ? 0.12 : 0.26) * density * lines;
    ctx.strokeStyle = `rgb(${r} ${g} ${b} / ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(foot.x, foot.y);
    ctx.stroke();
    if (Math.abs(z) > 1e-6) {
      ctx.fillStyle = `rgb(${r} ${g} ${b} / ${0.35 * density * lines})`;
      ctx.fillRect(foot.x - 1, foot.y - 1, 2, 2);
    }
  }

  // The stars: a glow and any flare for those with Gaia G, an open circle for those without.
  const look = starLook(density);
  const glow = look.reach;
  for (const { star, p, r, m } of placed) {
    const [cr, cg, cb] = star.color;
    const alpha =
      (star.uncertain ? 0.5 : 1) *
      (0.4 + 0.6 * density) *
      show.stars *
      fadeAt(star.size, p.depth, crowd);
    ctx.globalAlpha = alpha;
    if (star.hollow) {
      if (bare) {
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = `rgb(${cr} ${cg} ${cb} / 0.95)`;
      ctx.lineWidth = HOLLOW_WIDTH;
      ctx.beginPath();
      ctx.arc(p.x, p.y, m, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(sprite(star.color), p.x - r * glow, p.y - r * glow, r * glow * 2, r * glow * 2);
      const flare = flareOf(star.size);
      const spike = spikeLength(r, flare);
      if (spike > 0) {
        ctx.globalAlpha = alpha * flare * look.flare * SPIKE_STRENGTH;
        ctx.drawImage(flareSprite(star.color), p.x - spike, p.y - spike, spike * 2, spike * 2);
        ctx.globalAlpha = alpha;
      }
    }
    ctx.globalCompositeOperation = "source-over";
    if (bare) {
      ctx.globalAlpha = 1;
      continue;
    }
    if (star.uncertain) {
      ctx.strokeStyle = `rgb(${cr} ${cg} ${cb} / 0.9)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, m + RING.uncertain, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    if (star.host && scene.ringHosts) {
      ctx.strokeStyle = HOST;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha =
        (0.15 + 0.85 * density ** 2) * show.grid * fadeAt(star.size, p.depth, crowd);
      ctx.beginPath();
      ctx.arc(p.x, p.y, m + RING.host, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

/**
 * Everything drawn over the stars: the measuring line, rings around the picked and hovered
 * stars, and the labels. `c` is the center on screen, `boxes` where labels already are.
 */
function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  placed: Placed[],
  scene: Scene,
  show: ReturnType<typeof scales>,
  c: Projected | null,
  boxes: Box[],
) {
  const byKey = new Map(placed.map((x) => [x.star.key, x]));

  // A measurement: a dashed line between the two stars.
  const measure = scene.measure;
  const from = measure && byKey.get(measure.from);
  const to = measure && byKey.get(measure.to);
  if (measure && from && to) {
    ctx.strokeStyle = `rgb(255 255 255 / ${0.8 * show.stars})`;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(from.p.x, from.p.y);
    ctx.lineTo(to.p.x, to.p.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Rings around the picked and hovered stars.
  for (const [key, alpha] of [
    [scene.selected, 1],
    [scene.hovered, 0.55],
  ] as const) {
    const hit = key ? byKey.get(key) : undefined;
    if (!hit) continue;
    ctx.strokeStyle = `rgb(255 255 255 / ${alpha * show.stars})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hit.p.x, hit.p.y, hit.m + RING.picked, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Labels: the center always, the measurement while the stars show, and the Galaxy's once
  // it's in view. The stars' names come after (drawStarLabels), where these leave room.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgb(5 6 12 / 0.95)";
  ctx.shadowBlur = 4;
  if (c) label(ctx, boxes, scene.center.label, c.x, c.y, 11, { force: true, strong: true });
  if (show.stars >= 0.5) {
    if (measure?.label && from && to) {
      const mx = (from.p.x + to.p.x) / 2;
      const my = (from.p.y + to.p.y) / 2;
      label(ctx, boxes, measure.label, mx, my, 2, { force: true, strong: true, backed: true });
    }
  }
  if (show.galaxy > 0) {
    ctx.globalAlpha = show.galaxy;
    const gc = project(galacticCenter(scene));
    if (gc) label(ctx, boxes, "Galactic center", gc.x, gc.y, 4, { force: true });
    for (const arm of ARM_LABELS) {
      const p = project(modelToMap(arm.at, scene.sun));
      if (p) label(ctx, boxes, arm.name, p.x, p.y, 0, { color: "rgb(214 204 255 / 0.85)" });
    }
    ctx.globalAlpha = 1;
  }
}

/** The spots a star's name can take, by preference: right, left, and for `around`, above and below. */
function labelSpots(x: number, y: number, r: number, width: number, around: boolean) {
  const gap = r + 6;
  const spots: [number, number][] = [
    [x + gap, y],
    [x - gap - width, y],
  ];
  if (around) {
    spots.push([x - width / 2, y - gap - 6], [x - width / 2, y + gap + 6]);
  }
  return spots;
}

function labelBox([x, y]: [number, number], width: number): Box {
  return [x - 3, y - 9, x + width + 3, y + 9];
}

/** Text widths by text: a name is measured once, not every frame. */
const widths = new Map<string, number>();
function textWidth(ctx: CanvasRenderingContext2D, text: string) {
  let width = widths.get(text);
  if (width === undefined) {
    width = ctx.measureText(text).width;
    widths.set(text, width);
  }
  return width;
}

/**
 * The stars' names (labels.ts says which): placed in order where each overlaps no name
 * placed before it, a name already shown trying its own spot first, and faded in and out.
 * Returns whether a name is still fading, or the nearest stars are due to be found again.
 */
function drawStarLabels(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  view: View,
  camera: Camera,
  scene: Scene,
  show: ReturnType<typeof scales>,
  boxes: Box[],
  {
    state,
    now,
    fades,
    crowd,
    body,
  }: { state: LabelState; now: number; fades: boolean; crowd: number; body: number },
): boolean {
  const step = fades ? Math.min(100, state.time ? now - state.time : 0) / FADE_MS : 1;
  state.time = now;
  ctx.font = LABEL_FONT;

  // The named stars nearest the camera, found again once it has moved and NEAR_EVERY_MS
  // passed; until then, another frame is due.
  let due = false;
  const eye = frameOf(camera, view).eye;
  const near = state.near;
  const sameSet = near !== null && near.own === scene.stars && near.bulk === scene.bulk;
  const moved = !sameSet || near.eye.some((v, i) => v !== eye[i]);
  if (moved) {
    if (!sameSet || !fades || now - near.at >= NEAR_EVERY_MS) {
      state.near = {
        stars: show.stars > 0 ? nearNamed(scene, camera, view, camera.distance * NEAR) : [],
        at: now,
        eye,
        own: scene.stars,
        bulk: scene.bulk,
      };
    } else {
      due = true;
    }
  }

  // Each candidate, where its star is on screen, by rank: forced, popular, nearest.
  const margin = 40;
  const candidates: { star: MapStar; p: Projected; m: number; rank: number; weight: number }[] = [];
  const add = (star: MapStar | undefined, rank: number, weight: number) => {
    if (!star) return;
    const p = project(star.position);
    if (!p) return;
    if (p.x < -margin || p.y < -margin || p.x > view.width + margin || p.y > view.height + margin)
      return;
    const m = markRadius(radiusOf(star, p, crowd), body);
    candidates.push({ star, p, m: rank === 0 ? m + 2 : m, rank, weight });
  };
  if (show.stars >= 0.5) {
    for (const key of new Set([scene.selected, scene.measure?.to, scene.hovered])) {
      if (key) add(findStar(scene, key), 0, 1);
    }
  }
  if (show.grid > 0) {
    for (const star of indexOf(scene.stars).popular) add(star, 1, show.grid);
    for (const star of scene.bulk?.popular ?? []) add(star, 1, show.grid);
    for (const star of state.near?.stars ?? []) add(star, 2, show.grid);
  }
  // Within a rank, names already showing first, then the stars nearest the camera.
  const showing = (key: string) => (state.shown.get(key)?.target ?? 0) === 1;
  candidates.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(showing(b.star.key)) - Number(showing(a.star.key)) ||
      a.p.depth - b.p.depth,
  );

  const placedKeys = new Set<string>();
  for (const { star, p, m, rank, weight } of candidates) {
    if (placedKeys.has(star.key)) continue;
    placedKeys.add(star.key);
    const entry = state.shown.get(star.key) ?? {
      alpha: 0,
      target: 0,
      spot: 0,
      text: star.label,
      x: 0,
      y: 0,
      weight,
    };
    const width = textWidth(ctx, star.label);
    const spots = labelSpots(p.x, p.y, m, width, rank < 2);
    const order =
      entry.target === 1 && entry.spot < spots.length
        ? [entry.spot, ...spots.keys()]
        : [...spots.keys()];
    let spot = order.find((i) => !overlaps(labelBox(spots[i], width), boxes)) ?? -1;
    if (spot < 0 && rank === 0) spot = Math.min(entry.spot, spots.length - 1);
    if (spot >= 0) {
      boxes.push(labelBox(spots[spot], width));
      entry.spot = spot;
      entry.target = 1;
    } else {
      entry.target = 0;
    }
    const at = spots[Math.min(entry.spot, spots.length - 1)];
    Object.assign(entry, { text: star.label, x: at[0], y: at[1], weight });
    state.shown.set(star.key, entry);
  }

  // Names no longer wanted fade out beside their stars, where those are still in view.
  for (const [key, entry] of state.shown) {
    if (placedKeys.has(key)) continue;
    entry.target = 0;
    const star = findStar(scene, key);
    const p = star && project(star.position);
    if (!star || !p) {
      state.shown.delete(key);
      continue;
    }
    const width = textWidth(ctx, entry.text);
    const spots = labelSpots(p.x, p.y, markRadius(radiusOf(star, p, crowd), body), width, true);
    const at = spots[Math.min(entry.spot, spots.length - 1)];
    entry.x = at[0];
    entry.y = at[1];
    entry.weight = Math.min(entry.weight, show.grid);
  }

  // Fade each toward showing or not, draw it, and forget it once gone. Each is outlined
  // in the night's color, which keeps it readable over a crowd of stars where a soft
  // shadow doesn't, and costs far less than one.
  let animating = due;
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgb(255 255 255 / 0.88)";
  ctx.strokeStyle = "rgb(5 6 12 / 0.85)";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  for (const [key, entry] of state.shown) {
    entry.alpha = entry.target ? Math.min(1, entry.alpha + step) : Math.max(0, entry.alpha - step);
    if (entry.alpha !== entry.target) animating = true;
    if (entry.alpha <= 0 && entry.target === 0) {
      state.shown.delete(key);
      continue;
    }
    ctx.globalAlpha = entry.alpha * entry.weight;
    ctx.strokeText(entry.text, entry.x, entry.y);
    ctx.fillText(entry.text, entry.x, entry.y);
  }
  ctx.globalAlpha = 1;
  return animating;
}
