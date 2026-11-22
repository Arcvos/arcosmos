// Draws the stellar neighborhood into a 2D canvas: a perspective view of the stars around
// the center, seen by a camera orbiting it. Up is the north galactic pole, and the grid
// lies in the plane through the center parallel to the galactic plane. Each star stands on
// a line down (or up) to that plane, so its height above it reads at a glance.
//
// The camera can pull back until the whole Milky Way is in view. The Galaxy itself is drawn
// behind this canvas, from the same camera (galaxy/renderer.ts, galaxyView); this canvas
// adds its labels and rings. As the camera pulls back it turns around a point that moves
// from the map's center to the galactic center, the grid and the stars fade, and the
// center's bracket stays, marking where the neighborhood is.
//
// The stars themselves are drawn on the GPU (starlayer/), on a canvas of their own between
// the two, from the same camera (starView); this canvas then only labels and rings the few
// that need it. Without WebGL2 it draws them itself (drawStars).
import { ARM_LABELS, modelToMap, mapToModel } from "./galaxy/model";
import type { GalaxyView } from "./galaxy/renderer";
import type { StarView } from "./starlayer/renderer";
import { RING } from "./starlayer/rings";
import { LY_PER_PC, type MapStar, type Rgb, type Vec3 } from "./stars";

/** Where the camera is: angles around the point it turns around, and distance from it, in parsecs. */
export interface Camera {
  /** Around the galactic pole, radians; 0 looks from the galactic center's side. */
  yaw: number;
  /** Above the plane, radians. */
  pitch: number;
  distance: number;
}

export interface Scene {
  stars: MapStar[];
  radiusPc: number;
  ringStepLy: number;
  center: { label: string; color: Rgb };
  /** The Sun's place on the map: parsecs from the center, galactic axes. */
  sun: Vec3;
  /** Ring the stars with planets: off when only such stars are shown. */
  ringHosts: boolean;
  /** Draw each star's line down to the plane, and where it meets it. On unless false. */
  stems?: boolean;
  selected: string | null;
  hovered: string | null;
  /** Two stars' keys and the label of the distance between them. */
  measure: { from: string; to: string; label: string | null } | null;
}

const FOV = (40 * Math.PI) / 180;
export const MAX_PITCH = (88 * Math.PI) / 180;
/** Nothing nearer the camera than this share of its distance from the pivot is drawn. */
const NEAR = 0.02;

/** The farthest the camera goes, parsecs: the whole Galaxy in view, with room around it. */
const MAX_DISTANCE = 75_000;
/** Where "the Milky Way" takes the camera: far enough to fit the disk, looking down on it. */
const GALAXY_DISTANCE = 44_000;
const GALAXY_PITCH = 0.95;
/** Past this distance, parsecs, the camera shows the Galaxy more than the neighborhood. */
const GALAXY_VIEW = 5_000;
/** Camera distances, parsecs, over which the point it turns around moves to the galactic center. */
const PIVOT_FROM = 1_500;
const PIVOT_TO = 30_000;
/** The camera's distances from the Sun, parsecs, over which the real sky gives way to the model. */
const SKY_UNTIL = 500;
const MODEL_FROM = 3_000;

/**
 * The camera a map starts with: a little above the plane, the whole sphere in view, the
 * Milky Way along the top. It looks 50° short of the galactic center (toward l = 310°), so
 * the map's slow turn brings the bulge in from the left.
 */
export function initialCamera(radiusPc: number): Camera {
  return { yaw: Math.PI - 0.87, pitch: 0.32, distance: radiusPc * 3.4 };
}

/** The camera that shows the whole Milky Way, turned as `camera` is. */
export function galaxyCamera(camera: Camera): Camera {
  return { yaw: camera.yaw, pitch: GALAXY_PITCH, distance: GALAXY_DISTANCE };
}

/** Whether the camera is far enough out that the Galaxy, not the neighborhood, is the view. */
export function showsGalaxy(camera: Camera) {
  return camera.distance >= GALAXY_VIEW;
}

/**
 * The camera a fraction `t` (0 to 1) of the way from `from` to `to`, eased at both ends:
 * distance on a log scale, so every factor of ten takes as long; yaw the short way round.
 */
export function cameraBetween(from: Camera, to: Camera, t: number): Camera {
  const e = t * t * t * (t * (6 * t - 15) + 10);
  const turn = 2 * Math.PI;
  const yaw = from.yaw + ((((to.yaw - from.yaw) % turn) + turn * 1.5) % turn) - turn / 2;
  return {
    yaw: from.yaw + (yaw - from.yaw) * e,
    pitch: from.pitch + (to.pitch - from.pitch) * e,
    distance: from.distance * (to.distance / from.distance) ** e,
  };
}

/** The nearest and farthest the camera may be. */
export function zoomLimits(radiusPc: number) {
  return { min: radiusPc * 0.35, max: MAX_DISTANCE };
}

/** 0 at `from` and below, 1 at `to` and above, smooth between, on a log scale. */
function logStep(x: number, from: number, to: number) {
  const t = Math.min(1, Math.max(0, Math.log(x / from) / Math.log(to / from)));
  return t * t * (3 - 2 * t);
}

/**
 * How much of each layer shows at the camera's distance, 0 to 1: the grid and the stars'
 * labels while the sphere fills the view, the stars until it shrinks to a speck, the
 * Galaxy's labels and rings once it's in view.
 */
export function scales(camera: Camera, radiusPc: number) {
  const d = camera.distance;
  return {
    grid: 1 - logStep(d, radiusPc * 12, radiusPc * 40),
    stars: 1 - logStep(d, radiusPc * 40, radiusPc * 160),
    galaxy: logStep(d, 1_800, 6_000),
  };
}

/** The galactic center on the map, parsecs. */
function galacticCenter(scene: Pick<Scene, "sun">): Vec3 {
  return modelToMap([0, 0, 0], scene.sun);
}

/** The point the camera turns around: the map's center, moving to the galactic center as it pulls back. */
export function pivotOf(camera: Camera, scene: Pick<Scene, "sun">): Vec3 {
  const s = logStep(camera.distance, PIVOT_FROM, PIVOT_TO);
  const gc = galacticCenter(scene);
  return [gc[0] * s, gc[1] * s, gc[2] * s];
}

/**
 * The canvas, in CSS pixels. The scene is centered on the whole canvas: the viewport's
 * panels float over the map rather than move it.
 */
export interface View {
  width: number;
  height: number;
}

/** Where the camera is, the way it looks (forward, right, up), and its focal length in CSS pixels. */
function frameOf(camera: Camera, view: View, pivot: Vec3) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const d = camera.distance;
  const eye: Vec3 = [pivot[0] + d * cp * cy, pivot[1] + d * cp * sy, pivot[2] + d * sp];
  // Forward, toward the pivot; right, level with the plane; up, the third axis.
  const forward: Vec3 = [-cp * cy, -cp * sy, -sp];
  const right: Vec3 = [-sy, cy, 0];
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  // The field of view spans the canvas's shorter side, so the sphere fits a portrait phone
  // too.
  const focal = Math.min(view.width, view.height) / 2 / Math.tan(FOV / 2);
  return { eye, forward, right, up, focal };
}

/** What the Milky Way behind the map draws for this camera (galaxy/renderer.ts). */
export function galaxyView(camera: Camera, view: View, scene: Scene): GalaxyView {
  const { eye, forward, right, up, focal } = frameOf(camera, view, pivotOf(camera, scene));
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
    // It comes up gradually from when the sphere starts to shrink away, and is at full
    // brightness once the Galaxy fills the view.
    quiet: 1 - logStep(camera.distance, Math.min(scene.radiusPc * 30, 3_000), 6_000),
  };
}

/** What the GPU draws of the stars for this camera (starlayer/renderer.ts): as drawStars would. */
export function starView(camera: Camera, view: View, scene: Scene): StarView {
  const { eye, forward, right, up, focal } = frameOf(camera, view, pivotOf(camera, scene));
  const show = scales(camera, scene.radiusPc);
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
    density: densityOf(scene.stars.length),
    ...starLook(densityOf(scene.stars.length)),
    stars: show.stars,
    stems: scene.stems === false ? 0 : show.grid,
    grid: show.grid,
    ringHosts: scene.ringHosts,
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
 * Projects points in the scene to canvas pixels, for one camera, view and pivot; `reference`
 * sets the scale each point is drawn at (sizeReference).
 */
export function projector(
  camera: Camera,
  view: View,
  pivot: Vec3 = [0, 0, 0],
  reference = camera.distance,
) {
  const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view, pivot);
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
 * closes in (up to 3 times) and shrinking as it pulls back (down to half). The star layer's
 * shaders do the same (starlayer/shaders.ts, radiusOf).
 */
function radiusOf(star: MapStar, p: Projected) {
  return star.size * Math.min(3, Math.max(0.5, Math.sqrt(p.scale)));
}

/**
 * How a star is drawn for how crowded the view is (densityOf): its solid body, in radii,
 * 0.85 with a hundred or two stars and down to 0.4 among thousands, so a crowd doesn't add
 * up to a white blot; how far its glow reaches, in radii; and how strong the glow is.
 */
export function starLook(density: number) {
  const sparse = Math.min(1, Math.max(0, (density - 0.35) / 0.65));
  const body = 0.4 + 0.45 * sparse;
  return { body, reach: Math.max(body + 0.55, 3 * density), halo: 0.38 * (0.4 + 0.6 * sparse) };
}

/** A star's glow reaches this many radii (starLook). */
function glowReach(density: number) {
  return starLook(density).reach;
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
  if (scales(camera, scene.radiusPc).stars < 0.5) return null;
  const project = projector(camera, view, pivotOf(camera, scene), sizeReference(scene.radiusPc));
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const star of scene.stars) {
    const p = project(star.position);
    if (!p) continue;
    const reach = Math.max(9, radiusOf(star, p) + 5);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= reach && d < bestDistance) {
      best = star.key;
      bestDistance = d;
    }
  }
  return best;
}

const sprites = new Map<string, HTMLCanvasElement>();

/**
 * A star in its color, drawn scaled to its glow (glowReach radii): a solid body to 0.85
 * radii, white-hot at its middle, and a halo fading beyond. As the star layer's GLOW
 * (starlayer/shaders.ts) draws it when the glow reaches 3 radii; in crowds it's close.
 */
function sprite(color: Rgb) {
  const key = color.join(",");
  let canvas = sprites.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const [r, g, b] = color;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  const hot = color.map((c) => Math.round(c + (255 - c) * 0.6));
  const mid = color.map((c, i) => Math.round((c + hot[i]) / 2));
  gradient.addColorStop(0, `rgb(${hot[0]} ${hot[1]} ${hot[2]})`);
  gradient.addColorStop(0.14, `rgb(${mid[0]} ${mid[1]} ${mid[2]})`);
  gradient.addColorStop(0.27, `rgb(${r} ${g} ${b})`);
  gradient.addColorStop(0.3, `rgb(${r} ${g} ${b} / 0.36)`);
  gradient.addColorStop(0.45, `rgb(${r} ${g} ${b} / 0.2)`);
  gradient.addColorStop(0.65, `rgb(${r} ${g} ${b} / 0.07)`);
  gradient.addColorStop(1, `rgb(${r} ${g} ${b} / 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  sprites.set(key, canvas);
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
  r: number;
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

/** For each set of stars, found once: each star by key, and those labeled on their own. */
const indexes = new WeakMap<
  readonly MapStar[],
  { byKey: Map<string, MapStar>; labeled: MapStar[] }
>();

function indexOf(stars: readonly MapStar[]) {
  let index = indexes.get(stars);
  if (!index) {
    index = {
      byKey: new Map(stars.map((s) => [s.key, s])),
      labeled: stars.filter((s) => s.labeled),
    };
    indexes.set(stars, index);
  }
  return index;
}

export interface DrawOptions {
  /** The stars are drawn on the GPU (starlayer/): this canvas only labels and rings them. */
  gpuStars?: boolean;
}

/** Draws one frame. The context is set to CSS pixels, the view's unit. */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  view: View,
  camera: Camera,
  scene: Scene,
  { gpuStars = false }: DrawOptions = {},
) {
  ctx.clearRect(0, 0, view.width, view.height);
  const project = projector(camera, view, pivotOf(camera, scene), sizeReference(scene.radiusPc));
  const show = scales(camera, scene.radiusPc);
  const boxes: Box[] = [];

  if (show.galaxy > 0) galaxyGrid(ctx, project, scene, show.galaxy, boxes);
  if (show.grid > 0) {
    ctx.globalAlpha = show.grid;
    boxes.push(...grid(ctx, project, scene, view.width));
    ctx.globalAlpha = 1;
  }

  // The stars placed on screen here: every one when this canvas draws them; with the stars
  // on the GPU, only those it labels or rings, so a frame never visits every star.
  const placed: Placed[] = [];
  if (show.stars > 0) {
    let stars: readonly MapStar[] = scene.stars;
    if (gpuStars) {
      const { byKey, labeled } = indexOf(scene.stars);
      const keys = [scene.selected, scene.hovered, scene.measure?.from, scene.measure?.to];
      const extra = new Set(keys.flatMap((k) => (k && byKey.get(k)) || []));
      stars = [...labeled, ...[...extra].filter((s) => !s.labeled)];
    }
    for (const star of stars) {
      const p = project(star.position);
      if (p) placed.push({ star, p, r: radiusOf(star, p) });
    }
  }
  // Farthest first, so nearer stars draw over them.
  placed.sort((a, b) => b.p.depth - a.p.depth);
  if (!gpuStars) drawStars(ctx, project, placed, scene, show);

  // The center: a star with corner brackets around it, at every distance, marking where
  // the neighborhood is once the Galaxy fills the view.
  const c = project([0, 0, 0]);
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
) {
  const density = densityOf(placed.length);

  // Each star's line to the plane, and where it meets it, unless they're turned off.
  const lines = scene.stems === false ? 0 : show.grid;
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

  // The stars: a glow for those with Gaia G, an open circle for those without.
  const glow = glowReach(density);
  for (const { star, p, r } of placed) {
    const [cr, cg, cb] = star.color;
    ctx.globalAlpha = (star.uncertain ? 0.5 : 1) * (0.4 + 0.6 * density) * show.stars;
    if (star.hollow) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = `rgb(${cr} ${cg} ${cb} / 0.95)`;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(sprite(star.color), p.x - r * glow, p.y - r * glow, r * glow * 2, r * glow * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    if (star.uncertain) {
      ctx.strokeStyle = `rgb(${cr} ${cg} ${cb} / 0.9)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + RING.uncertain, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    if (star.host && scene.ringHosts) {
      ctx.strokeStyle = HOST;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = (0.15 + 0.85 * density ** 2) * show.grid;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + RING.host, 0, Math.PI * 2);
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
    ctx.arc(hit.p.x, hit.p.y, hit.r + RING.picked, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Labels: the center always; the picked, hovered and measured stars while the stars
  // show; the Galaxy's once it's in view; the rest of the stars while there's room.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgb(5 6 12 / 0.95)";
  ctx.shadowBlur = 4;
  if (c) label(ctx, boxes, scene.center.label, c.x, c.y, 11, { force: true, strong: true });
  const forced = [...new Set([scene.selected, measure?.to, scene.hovered])];
  if (show.stars >= 0.5) {
    for (const key of forced) {
      const hit = key ? byKey.get(key) : undefined;
      if (hit) label(ctx, boxes, hit.star.label, hit.p.x, hit.p.y, hit.r + 2, { force: true });
    }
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
  if (show.grid > 0) {
    ctx.globalAlpha = show.grid;
    // Nearer stars first, so the labels that win the room are the ones in front.
    for (let i = placed.length - 1; i >= 0; i--) {
      const { star, p, r } = placed[i];
      if (star.labeled && !forced.includes(star.key)) label(ctx, boxes, star.label, p.x, p.y, r);
    }
    ctx.globalAlpha = 1;
  }
  ctx.shadowBlur = 0;
}
