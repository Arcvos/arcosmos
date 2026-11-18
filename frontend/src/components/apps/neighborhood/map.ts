// Draws the stellar neighborhood into a 2D canvas: a perspective view of the stars around
// the center, seen by a camera orbiting it. Up is the north galactic pole, and the grid
// lies in the plane through the center parallel to the galactic plane. Each star stands on
// a line down (or up) to that plane, so its height above it reads at a glance.
import { LY_PER_PC, type MapStar, type Rgb, type Vec3 } from "./stars";

/** Where the camera is: angles around the center and distance from it, in parsecs. */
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
  /** Ring the stars with planets: off when only such stars are shown. */
  ringHosts: boolean;
  selected: string | null;
  hovered: string | null;
  /** Two stars' keys and the label of the distance between them. */
  measure: { from: string; to: string; label: string | null } | null;
}

const FOV = (40 * Math.PI) / 180;
export const MAX_PITCH = (88 * Math.PI) / 180;

/** The camera a map starts with: a little above the plane, the whole sphere in view. */
export function initialCamera(radiusPc: number): Camera {
  return { yaw: -0.9, pitch: 0.42, distance: radiusPc * 3.4 };
}

/** The nearest and farthest the camera may be. */
export function zoomLimits(radiusPc: number) {
  return { min: radiusPc * 0.35, max: radiusPc * 9 };
}

export interface Projected {
  x: number;
  y: number;
  depth: number;
  /** Camera distance over depth: above 1 nearer the camera than the center is. */
  scale: number;
}

/**
 * The canvas, in CSS pixels. The scene is centered on the whole canvas: the viewport's
 * panels float over the map rather than move it.
 */
export interface View {
  width: number;
  height: number;
}

/** Projects points in the scene to canvas pixels, for one camera and view. */
export function projector(camera: Camera, view: View) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const eye: Vec3 = [camera.distance * cp * cy, camera.distance * cp * sy, camera.distance * sp];
  // Forward, toward the center; right, level with the plane; up, the third axis.
  const f: Vec3 = [-cp * cy, -cp * sy, -sp];
  const r: Vec3 = [-sy, cy, 0];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  // The field of view spans the canvas's shorter side, so the sphere fits a portrait phone
  // too.
  const focal = Math.min(view.width, view.height) / 2 / Math.tan(FOV / 2);
  const midX = view.width / 2;
  const midY = view.height / 2;
  const near = camera.distance * 0.02;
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
      scale: camera.distance / depth,
    };
  };
}

/** A star's radius on screen: its size, a little larger when nearer the camera. */
function radiusOf(star: MapStar, p: Projected) {
  return star.size * Math.min(2.2, Math.max(0.55, Math.sqrt(p.scale)));
}

/** The star under a point on the canvas, if any: the nearest on screen within reach. */
export function pick(
  camera: Camera,
  view: View,
  stars: MapStar[],
  x: number,
  y: number,
): string | null {
  const project = projector(camera, view);
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const star of stars) {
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

/** A soft glow in a star's color, drawn scaled: its core fills the middle third. */
function sprite(color: Rgb) {
  const key = color.join(",");
  let canvas = sprites.get(key);
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const [r, g, b] = color;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  const core = color.map((c) => Math.round(c + (255 - c) * 0.55));
  gradient.addColorStop(0, `rgb(${core[0]} ${core[1]} ${core[2]})`);
  gradient.addColorStop(0.24, `rgb(${r} ${g} ${b} / 0.95)`);
  gradient.addColorStop(0.36, `rgb(${r} ${g} ${b} / 0.38)`);
  gradient.addColorStop(0.62, `rgb(${r} ${g} ${b} / 0.08)`);
  gradient.addColorStop(1, `rgb(${r} ${g} ${b} / 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  sprites.set(key, canvas);
  return canvas;
}

const GRID = "rgb(156 128 255 / 0.16)";
const GRID_EDGE = "rgb(184 160 255 / 0.42)";
const HOST = "rgb(185 161 255 / 0.9)";
const LABEL_FONT = "500 12px 'IBM Plex Sans', system-ui, sans-serif";
const SMALL_FONT = "500 11px 'IBM Plex Sans', system-ui, sans-serif";

/** Draws a circle in the plane, broken where it passes behind the camera. */
function ring(
  ctx: CanvasRenderingContext2D,
  project: (p: Vec3) => Projected | null,
  radius: number,
) {
  ctx.beginPath();
  let open = false;
  for (let i = 0; i <= 120; i++) {
    const t = (i / 120) * Math.PI * 2;
    const p = project([radius * Math.cos(t), radius * Math.sin(t), 0]);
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
  for (let k = 1; k * step < R - step * 0.25; k++) ring(ctx, project, k * step);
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
  ring(ctx, project, R);
  ctx.setLineDash([]);

  // Ring distances, along the spoke toward the galactic center, and that direction.
  ctx.font = SMALL_FONT;
  ctx.fillStyle = "rgb(200 186 255 / 0.62)";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (let k = 1; k * step <= R + 1e-9; k++) {
    const p = project([k * step, 0, 0]);
    if (!p) continue;
    const text = `${formatLy(k * scene.ringStepLy)} ly`;
    ctx.fillText(text, p.x + 4, p.y - 7);
    boxes.push([p.x + 2, p.y - 14, p.x + 6 + ctx.measureText(text).width, p.y]);
  }
  const edge = project([R * 1.12, 0, 0]);
  if (edge) {
    const text = "Galactic center →";
    const width = ctx.measureText(text).width;
    // Kept inside the canvas: on a narrow one the point can lie past its edge.
    const x = Math.min(Math.max(edge.x, width / 2 + 6), canvasWidth - width / 2 - 6);
    ctx.textAlign = "center";
    ctx.fillText(text, x, edge.y);
    boxes.push([x - width / 2, edge.y - 7, x + width / 2, edge.y + 7]);
  }
  ctx.textAlign = "left";
  return boxes;
}

function formatLy(ly: number) {
  return Number.isInteger(ly) ? String(ly) : ly.toFixed(1);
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
  { force = false, strong = false, backed = false }: LabelStyle = {},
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
  ctx.fillStyle = strong ? "rgb(255 255 255)" : "rgb(255 255 255 / 0.86)";
  ctx.fillText(text, spot[0], spot[1]);
}

/**
 * How much to soften each glow: 1 for a hundred or two stars, less as more crowd the view,
 * so a thousand overlapping glows don't add up to a white blot.
 */
function densityOf(count: number) {
  return Math.min(1, Math.max(0.35, 1 - 0.42 * Math.log10(Math.max(1, count / 150))));
}

/** Draws one frame. The context is set to CSS pixels, the view's unit. */
export function drawMap(ctx: CanvasRenderingContext2D, view: View, camera: Camera, scene: Scene) {
  ctx.clearRect(0, 0, view.width, view.height);
  const project = projector(camera, view);
  const boxes = grid(ctx, project, scene, view.width);

  const placed: Placed[] = [];
  for (const star of scene.stars) {
    const p = project(star.position);
    if (p) placed.push({ star, p, r: radiusOf(star, p) });
  }
  // Farthest first, so nearer stars draw over them.
  placed.sort((a, b) => b.p.depth - a.p.depth);
  const density = densityOf(placed.length);

  // Each star's line to the plane, and where it meets it.
  ctx.lineWidth = 1;
  for (const { star } of placed) {
    const [x, y, z] = star.position;
    const top = project(star.position);
    const foot = project([x, y, 0]);
    if (!top || !foot) continue;
    const [r, g, b] = star.color;
    const alpha = (star.uncertain ? 0.12 : 0.26) * density;
    ctx.strokeStyle = `rgb(${r} ${g} ${b} / ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(foot.x, foot.y);
    ctx.stroke();
    if (Math.abs(z) > 1e-6) {
      ctx.fillStyle = `rgb(${r} ${g} ${b} / ${0.35 * density})`;
      ctx.fillRect(foot.x - 1, foot.y - 1, 2, 2);
    }
  }

  // The stars: a glow for those with Gaia G, an open circle for those without.
  const glow = 3 * density;
  for (const { star, p, r } of placed) {
    const [cr, cg, cb] = star.color;
    ctx.globalAlpha = (star.uncertain ? 0.5 : 1) * (0.4 + 0.6 * density);
    if (star.hollow) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = `rgb(${cr} ${cg} ${cb} / 0.95)`;
      ctx.lineWidth = 1.4;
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
      ctx.arc(p.x, p.y, r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    if (star.host && scene.ringHosts) {
      ctx.strokeStyle = HOST;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = 0.15 + 0.85 * density ** 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // The center: a star with corner brackets around it.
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

  const byKey = new Map(placed.map((x) => [x.star.key, x]));

  // A measurement: a dashed line between the two stars.
  const measure = scene.measure;
  const from = measure && byKey.get(measure.from);
  const to = measure && byKey.get(measure.to);
  if (measure && from && to) {
    ctx.strokeStyle = "rgb(255 255 255 / 0.8)";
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
    ctx.strokeStyle = `rgb(255 255 255 / ${alpha})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hit.p.x, hit.p.y, hit.r + 7, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Labels: the center, picked, hovered and measured stars always, each where it fits;
  // the rest while there's room.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgb(5 6 12 / 0.95)";
  ctx.shadowBlur = 4;
  if (c) label(ctx, boxes, scene.center.label, c.x, c.y, 11, { force: true, strong: true });
  const forced = [...new Set([scene.selected, measure?.to, scene.hovered])];
  for (const key of forced) {
    const hit = key ? byKey.get(key) : undefined;
    if (hit) label(ctx, boxes, hit.star.label, hit.p.x, hit.p.y, hit.r + 2, { force: true });
  }
  if (measure?.label && from && to) {
    const mx = (from.p.x + to.p.x) / 2;
    const my = (from.p.y + to.p.y) / 2;
    label(ctx, boxes, measure.label, mx, my, 2, { force: true, strong: true, backed: true });
  }
  // Nearer stars first, so the labels that win the room are the ones in front.
  for (let i = placed.length - 1; i >= 0; i--) {
    const { star, p, r } = placed[i];
    if (star.labeled && !forced.includes(star.key)) label(ctx, boxes, star.label, p.x, p.y, r);
  }
  ctx.shadowBlur = 0;
}
