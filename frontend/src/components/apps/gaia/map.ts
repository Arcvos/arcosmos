// The Gaia map's cameras and its 2D canvas: a perspective view of the stars around the Sun,
// the origin, seen by a camera orbiting a focus point the reader can move anywhere
// (camera.ts). Up is the north galactic pole.
//
// The camera can pull back until the whole Milky Way is in view. The Galaxy itself is drawn
// behind this canvas, from the same camera (galaxy/renderer.ts, galaxyView); this canvas
// adds its labels and rings. As the camera gets farther from the Sun, the stars fade and the
// Galaxy's labels come in.
//
// The stars themselves are drawn on the GPU (starlayer/), on a canvas of their own between
// the two, every one as a point of light (fieldView): the Gaia field's and the map's own
// alike. This canvas only rings and names the picked and hovered stars, names a handful of
// landmarks (landmarks.ts), and draws a measurement. Without WebGL2 it draws the map's own
// stars itself (drawStars), and there is no field.
//
// A scene can hold a second, larger set of stars, `bulk` (allStars.ts): every star in the
// nearby-stars table, packed for the GPU with no object per star. The GPU draws it after the
// scene's own; this canvas makes an object only for the few of it that it labels or rings.
import { distanceModulusPc } from "@arcosmos/astronomy";
import { NO_INSETS, type Insets } from "#/components/apps/viewport/insets";
import type { BulkStars } from "./allStars";
import { FADE_MS, labelState, type LabelState } from "./labels";
import { eyeOf, frameOf, initialCamera, remoteness, type Camera, type View } from "./camera";
import { ARM_LABELS, modelToMap, mapToModel } from "./galaxy/model";
import type { GalaxyView } from "./galaxy/renderer";
import type { FieldEye } from "./field/lod";
import type { FieldView } from "./starlayer/renderer";
import { crowdOf, fadeAt, radiusAt } from "./starlayer/crowd";
import { STAR_BYTES } from "./starlayer/data";
import { flareOf, SPIKE_STRENGTH, spikeLength } from "./starlayer/flare";
import { glowColor, RIM_GLOW } from "./starlayer/palette";
import {
  FIELD_PICK_MIN,
  FIELD_PICK_PAD,
  FIELD_VISIBLE,
  fieldLight,
  PSF_NORM,
  psfRadius,
} from "./starlayer/psf";
import { markRadius, RING } from "./starlayer/rings";
import { LY_PER_PC, type MapStar, type Rgb, type Vec3 } from "./stars";

export interface Scene {
  stars: MapStar[];
  /** More stars, drawn after `stars`: every star in the table, for the "All" option. */
  bulk?: BulkStars | null;
  /** How far around the Sun the map's own stars reach, pc: the camera frames it to start. */
  radiusPc: number;
  /** The Sun's place on the map: parsecs from the origin, galactic axes (the origin itself). */
  sun: Vec3;
  /**
   * Draw the stars alone, as the movie does and the interface hidden: no ring, name or
   * measurement, nor the Galaxy's labels.
   */
  bare?: boolean;
  selected: string | null;
  hovered: string | null;
  /** Two stars' keys and the label of the distance between them. */
  measure: { from: string; to: string; label: string | null } | null;
  /**
   * Stars the map marks but doesn't draw: the Gaia field's picked and hovered stars, which
   * the field draws (field/pick.ts), and a searched star the field holds.
   */
  extra?: readonly MapStar[];
  /**
   * The stars named wherever there's room, so a reader can find the stars they know
   * (landmarks.ts): some of the map's own, and Gaia field stars, which the field draws. Each
   * is named by its `label`.
   */
  landmarks?: readonly MapStar[];
}

/** How many stars the scene draws. */
export function starCount(scene: Pick<Scene, "stars" | "bulk">) {
  return scene.stars.length + (scene.bulk?.data.count ?? 0);
}

/** A star of the scene by key, from its own stars, its bulk set, or those it only marks or names. */
export function findStar(
  scene: Pick<Scene, "stars" | "bulk" | "extra" | "landmarks">,
  key: string,
): MapStar | undefined {
  const own = indexOf(scene.stars).byKey.get(key);
  if (own) return own;
  const index = scene.bulk?.find(key) ?? -1;
  if (index >= 0) return scene.bulk!.mapStar(index);
  return scene.extra?.find((s) => s.key === key) ?? scene.landmarks?.find((s) => s.key === key);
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

/**
 * What the Milky Way behind the map draws for this camera (galaxy/renderer.ts). `field` is
 * how much of the Gaia field shows in front of it (fieldShown), null without a field.
 */
export function galaxyView(
  camera: Camera,
  view: View,
  scene: Scene,
  field: number | null = null,
): GalaxyView {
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
    // Behind the stars the sky is nearly black, only its broad glow showing faintly,
    // brightest toward the galactic center, so nothing in it competes with them. Without
    // the Gaia field, it comes up as the camera leaves the map's own stars. With it, the
    // field's stars are the Galaxy, kiloparsecs out: the model's disk, seen from inside,
    // was a bright haze over them 300 pc (1,000 ly) from the Sun already, and the bulge a
    // wall of light around the galactic center. So it stays as quiet as the field shows,
    // and the model's light gives way to the field altogether (shaders.ts, uField): its
    // stars stand on black, as at the Sun.
    quiet:
      field ?? 1 - logStep(remoteness(camera), Math.min(scene.radiusPc * 30, 3_000), 6_000),
    field: field ?? 0,
  };
}

/**
 * The Gaia field's exposure: the apparent magnitude at which a field star's light, summed
 * over its pixels, is 1 (starlayer/psf.ts). Fainter, it has less, though more slowly than the
 * magnitude says (FIELD_FAINT_SLOPE), so dim stars still show; brighter, more, until its core
 * saturates and its glow shows.
 */
export const FIELD_FULL = 8;
/** How strong the field's flares are (starlayer/flare.ts): a crowd's, as starLook gives. */
const FIELD_FLARE = starLook(0.35).flare;
/** How bright the field's added light is laid onto the canvas (renderer.ts, COMPOSE_FRAGMENT). */
export const FIELD_GAIN = 1.5;
/**
 * The camera's distances from its focus (its zoom), pc, over which the field fades out as the
 * model Galaxy takes over: the field is the stars seen up close, the model the Galaxy seen
 * whole. By the zoom, not by where the camera is, so panning or flying across the field,
 * into the bulge included, keeps its stars clear, and pulling back to see the disk brings
 * the model in. Around the Sun the two are the same distance.
 */
const FIELD_DIM_PC = 3_000;
const FIELD_GONE_PC = 8_000;
/**
 * Past the octree's reach from the Sun (index.json's max_distance_pc), the field holds no
 * stars, so with the focus there it gives way to the model too, gone by this many reaches.
 */
const PAST_REACH = 1.25;

/**
 * How much of the Gaia field shows, 0 to 1 (FIELD_DIM_PC, PAST_REACH). `reach` is the
 * octree's, pc from the Sun, null when it isn't known. The Milky Way behind stays as quiet
 * as the field shows (galaxyView).
 */
export function fieldShown(camera: Camera, scene: Pick<Scene, "sun">, reach: number | null) {
  const zoomed = 1 - logStep(camera.distance, FIELD_DIM_PC, FIELD_GONE_PC);
  if (reach === null) return zoomed;
  const { focus: f } = camera;
  const { sun } = scene;
  const fromSun = Math.hypot(f[0] - sun[0], f[1] - sun[1], f[2] - sun[2]);
  return zoomed * (1 - logStep(fromSun, reach, reach * PAST_REACH));
}

/** The camera as the Gaia field sees it (field/lod.ts): from the Sun, since the octree is heliocentric. */
export function fieldEye(camera: Camera, view: View, scene: Pick<Scene, "sun">): FieldEye {
  const { eye, forward, right, up, focal } = frameOf(camera, view);
  const { sun } = scene;
  return {
    eye: [eye[0] - sun[0], eye[1] - sun[1], eye[2] - sun[2]],
    forward,
    right,
    up,
    focal,
    width: view.width,
    height: view.height,
  };
}

/**
 * How the GPU draws the Gaia field for this camera, its stars fading out at `cut`, and
 * `shown` of it drawn (fieldShown).
 */
export function fieldView(
  camera: Camera,
  view: View,
  scene: Scene,
  cut: number,
  shown: number,
): FieldView {
  const e = fieldEye(camera, view, scene);
  return {
    ...e,
    near: camera.distance * NEAR,
    flare: FIELD_FLARE,
    alpha: shown,
    full: FIELD_FULL,
    gain: FIELD_GAIN,
    cut,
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
  if (star.point) return fieldRadius(star.point.absG, p.depth);
  return radiusAt(star.size, p.depth, p.scale, crowd);
}

/**
 * A Gaia field star's radius on screen, CSS pixels, as the field draws it (starlayer/psf.ts):
 * where its light falls to FIELD_VISIBLE, `depth` pc from the camera. At least FIELD_PICK_MIN
 * less its padding, so a faint star's ring still clears it.
 */
function fieldRadius(absG: number, depth: number) {
  if (Number.isNaN(absG)) return FIELD_PICK_MIN - FIELD_PICK_PAD;
  const m = absG + distanceModulusPc(Math.max(depth, 1e-6));
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
  const peak = fieldLight(m, FIELD_FULL) * PSF_NORM * ratio * ratio;
  return Math.max(FIELD_PICK_MIN - FIELD_PICK_PAD, psfRadius(peak, FIELD_VISIBLE) / ratio);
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

type Box = [left: number, top: number, right: number, bottom: number];

function overlaps(box: Box, boxes: Box[]) {
  return boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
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
  /**
   * How much of the stars the GPU draws as points of light shows, 0 to 1: the field's alpha
   * (fieldShown), which the map's own stars are drawn with too. Their rings and names fade
   * with it, since they show far past where `scales`' stars fade.
   */
  points?: number;
  /**
   * What the inspector takes off each edge of the view (viewport/insets.ts): a landmark is
   * named only where its star shows beside it, and no name goes under it that can go elsewhere.
   */
  free?: Insets;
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
  { gpuStars = false, labels, now = 0, points = 1, free = NO_INSETS }: DrawOptions = {},
): boolean {
  ctx.clearRect(0, 0, view.width, view.height);
  const project = projector(camera, view, sizeReference(scene.radiusPc));
  const show = scales(camera, scene);
  const boxes: Box[] = [];
  // How much of a star shows, for its ring and name: as the GPU draws points of light, or as
  // this canvas draws the map's own stars.
  const lit = (star: MapStar) => (gpuStars && (star.point || star.field) ? points : show.stars);

  if (show.galaxy > 0 && !scene.bare) galaxyGrid(ctx, project, scene, show.galaxy, boxes);

  // The stars placed on screen here: every one when this canvas draws them; with the stars
  // on the GPU, only the picked and hovered ones and those measured between, so a frame
  // never visits every star. A point of light (the field's look) even past where the map's
  // own stars would fade, since the field shows farther out.
  const placed: Placed[] = [];
  const density = densityOf(starCount(scene));
  const { body } = starLook(density);
  const crowd = crowdOf(starCount(scene));
  {
    let stars: readonly MapStar[] = show.stars > 0 ? scene.stars : [];
    if (gpuStars) {
      const keys = scene.bare
        ? []
        : [scene.selected, scene.hovered, scene.measure?.from, scene.measure?.to];
      stars = [...new Set(keys.flatMap((k) => (k && findStar(scene, k)) || []))].filter(
        (s) => s.point || show.stars > 0,
      );
    }
    for (const star of stars) {
      const p = project(star.position);
      if (!p) continue;
      const r = radiusOf(star, p, crowd);
      placed.push({ star, p, r, m: star.point ? r : markRadius(r, body) });
    }
  }
  // Farthest first, so nearer stars draw over them.
  placed.sort((a, b) => b.p.depth - a.p.depth);
  if (!gpuStars) {
    if (scene.bulk && show.stars > 0) drawBulk(ctx, project, scene.bulk, show, crowd);
    drawStars(ctx, placed, show, crowd);
  }
  // Drawn bare, the stars alone: no ring, measurement or name.
  if (scene.bare) return false;

  drawAnnotations(ctx, project, placed, scene, show, boxes, lit);
  const state = labels ?? labelState();
  const animating = drawStarLabels(ctx, project, view, scene, boxes, {
    state,
    now,
    fades: labels !== undefined,
    crowd,
    body,
    lit,
    free,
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
 * The map's own stars on this canvas, when the GPU can't draw them: a glow each, in a crowd's
 * look. `placed` is farthest first.
 */
function drawStars(
  ctx: CanvasRenderingContext2D,
  placed: Placed[],
  show: ReturnType<typeof scales>,
  crowd: number,
) {
  const density = densityOf(placed.length);

  // The stars: a glow and any flare each. No rings or marks: a star with no G is drawn dim,
  // and an uncertain distance faint. Only where the GPU can't draw the field's look.
  const look = starLook(density);
  const glow = look.reach;
  for (const { star, p, r } of placed) {
    if (star.field) continue; // the field draws it, on the GPU only
    const alpha =
      (star.uncertain || star.hollow ? 0.5 : 1) *
      (0.4 + 0.6 * density) *
      show.stars *
      fadeAt(star.size, p.depth, crowd);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(sprite(star.color), p.x - r * glow, p.y - r * glow, r * glow * 2, r * glow * 2);
    const flare = flareOf(star.size);
    const spike = spikeLength(r, flare);
    if (spike > 0) {
      ctx.globalAlpha = alpha * flare * look.flare * SPIKE_STRENGTH;
      ctx.drawImage(flareSprite(star.color), p.x - spike, p.y - spike, spike * 2, spike * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
}

/**
 * Everything drawn over the stars: the measuring line, rings around the picked and hovered
 * stars, and the labels. `boxes` is where labels already are, `lit` how much of a star shows.
 */
function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  placed: Placed[],
  scene: Scene,
  show: ReturnType<typeof scales>,
  boxes: Box[],
  lit: (star: MapStar) => number,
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

  // A ring around the picked star, which stays as the camera moves so it can be found again,
  // and a fainter one around the hovered star; no others: among the Gaia field's millions of
  // stars, rings on more would clutter the view.
  for (const [key, alpha] of [
    [scene.selected, 1],
    [scene.hovered === scene.selected ? null : scene.hovered, 0.55],
  ] as const) {
    const hit = key ? byKey.get(key) : undefined;
    if (!hit) continue;
    ctx.strokeStyle = `rgb(255 255 255 / ${alpha * lit(hit.star)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hit.p.x, hit.p.y, hit.m + RING.picked, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Labels: the measurement while the stars show, and the Galaxy's once it's in view. The
  // stars' names come after (drawStarLabels), where these leave room.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgb(5 6 12 / 0.95)";
  ctx.shadowBlur = 4;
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

/** How strongly a landmark's name shows (landmarks.ts), against a picked or hovered star's. */
const LANDMARK_WEIGHT = 0.8;

/**
 * The stars' names: the picked, measured and hovered stars', placed even where nothing is
 * free, then the landmarks' (landmarks.ts) wherever there's room. No others: among millions of
 * stars, names on more would clutter the view. Each takes a spot where it overlaps no label
 * already placed if it can, a name already shown keeping its spot, and fades in and out.
 * Returns whether a name is still fading.
 */
function drawStarLabels(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  view: View,
  scene: Scene,
  boxes: Box[],
  {
    state,
    now,
    fades,
    crowd,
    body,
    lit,
    free,
  }: {
    state: LabelState;
    now: number;
    fades: boolean;
    crowd: number;
    body: number;
    lit: (star: MapStar) => number;
    free: Insets;
  },
): boolean {
  const step = fades ? Math.min(100, state.time ? now - state.time : 0) / FADE_MS : 1;
  state.time = now;
  ctx.font = LABEL_FONT;

  // The inspector is in the way of every name: a picked star's goes under it only where no
  // other spot is free.
  const right = view.width - free.right;
  const bottom = view.height - free.bottom;
  if (free.left > 0) boxes.push([-Infinity, -Infinity, free.left, Infinity]);
  if (free.top > 0) boxes.push([-Infinity, -Infinity, Infinity, free.top]);
  if (free.right > 0) boxes.push([right, -Infinity, Infinity, Infinity]);
  if (free.bottom > 0) boxes.push([-Infinity, bottom, Infinity, Infinity]);
  const beside = (p: Projected) =>
    p.x >= free.left && p.x <= right && p.y >= free.top && p.y <= bottom;

  // A landmark goes by its landmark's name, picked or hovered too: a field star's own is its
  // Gaia designation.
  const landmarks = scene.landmarks ?? [];
  const nameOf = (star: MapStar) => landmarks.find((l) => l.key === star.key)?.label ?? star.label;

  // The candidates, where their stars are on screen.
  const margin = 40;
  const candidates: {
    star: MapStar;
    text: string;
    p: Projected;
    m: number;
    rank: number;
    weight: number;
  }[] = [];
  const add = (star: MapStar | undefined, rank: number, weight: number) => {
    if (!star) return;
    // A field star's name comes once its id has loaded (field/pick.ts): none until then.
    const text = nameOf(star);
    if (!text || weight <= 0) return;
    const p = project(star.position);
    if (!p) return;
    if (p.x < -margin || p.y < -margin || p.x > view.width + margin || p.y > view.height + margin)
      return;
    // A landmark hidden by the inspector goes unnamed.
    if (rank > 0 && !beside(p)) return;
    const m = markRadius(radiusOf(star, p, crowd), body);
    candidates.push({ star, text, p, m: rank === 0 ? m + 2 : m, rank, weight });
  };
  for (const key of new Set([scene.selected, scene.measure?.to, scene.hovered])) {
    const star = key ? findStar(scene, key) : undefined;
    if (star) add(star, 0, lit(star));
  }
  for (const star of landmarks) add(star, 1, LANDMARK_WEIGHT * lit(star));
  // Within a rank, names already showing first, then the stars nearest the camera.
  const showing = (key: string) => (state.shown.get(key)?.target ?? 0) === 1;
  candidates.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(showing(b.star.key)) - Number(showing(a.star.key)) ||
      a.p.depth - b.p.depth,
  );

  const placedKeys = new Set<string>();
  for (const { star, text, p, m, rank, weight } of candidates) {
    if (placedKeys.has(star.key)) continue;
    placedKeys.add(star.key);
    const entry = state.shown.get(star.key) ?? {
      alpha: 0,
      target: 0,
      spot: 0,
      text,
      x: 0,
      y: 0,
      weight,
    };
    const width = textWidth(ctx, text);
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
    Object.assign(entry, { text, x: at[0], y: at[1], weight });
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
  }

  // Fade each toward showing or not, draw it, and forget it once gone. Each is outlined
  // in the night's color, which keeps it readable over a crowd of stars where a soft
  // shadow doesn't, and costs far less than one.
  let animating = false;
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
