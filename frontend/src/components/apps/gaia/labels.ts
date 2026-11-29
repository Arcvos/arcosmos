// Which stars the map names besides the picked, hovered and measured ones, and what the
// names remember from frame to frame. map.ts places and draws them (drawStarLabels):
//
// 1. the picked, measured and hovered stars, placed even where nothing is free;
// 2. the popular stars (names.ts): proper names bright to the eye or near the Sun;
// 3. the NEAR_LABELS named stars nearest the camera, in view (nearNamed), found again
//    every NEAR_EVERY_MS while the camera moves.
//
// Each name takes the first spot beside its star that overlaps no name placed before it.
// A name already showing tries its own spot first and goes before new ones of its rank, so
// names don't trade places as the view moves. Each fades in over FADE_MS and out the same,
// rather than popping.
import { frameOf, type Camera, type View } from "./camera";
import type { Scene } from "./map";
import { isLabelName } from "./names";
import { STAR_BYTES } from "./starlayer/data";
import type { MapStar, Vec3 } from "./stars";

/** How many of the named stars nearest the camera are named on the map. */
export const NEAR_LABELS = 10;

/** How often the nearest are found again while the camera moves, ms. */
export const NEAR_EVERY_MS = 150;

/** How long a name takes to fade in, or out, ms. */
export const FADE_MS = 180;

/** A name on the map, across the frames it fades in, shows and fades out. */
export interface ShownLabel {
  /** How much of it shows, 0 to 1. */
  alpha: number;
  /** What it's fading to: 1 while it has room, 0 once it hasn't or isn't wanted. */
  target: number;
  /** The spot beside its star it took (map.ts, labelSpots), kept while it can be. */
  spot: number;
  /** Where it was drawn this frame, and how much its rank lets it show (the grid's fade). */
  text: string;
  x: number;
  y: number;
  weight: number;
}

/** What the map's names remember from frame to frame. StarMap keeps one per search. */
export interface LabelState {
  shown: Map<string, ShownLabel>;
  /** When the last frame was drawn, ms (performance.now()). */
  time: number;
  /** The named stars nearest the camera, and where and when they were found. */
  near: {
    stars: MapStar[];
    at: number;
    eye: Vec3;
    own: Scene["stars"];
    bulk: Scene["bulk"];
  } | null;
}

export function labelState(): LabelState {
  return { shown: new Map(), time: 0, near: null };
}

/**
 * The `count` named stars nearest the camera's eye that are in front of it (beyond
 * `nearest` pc) and in view, nearest first, whose names are worth showing (isLabelName): the
 * scene's own, and its bulk set's read from their packed records, so the bulk set's are made
 * objects, and their names read, only once found.
 */
export function nearNamed(
  scene: Pick<Scene, "stars" | "bulk">,
  camera: Camera,
  view: View,
  nearest: number,
  count = NEAR_LABELS,
): MapStar[] {
  const { eye, forward: f, right: r, up: u, focal } = frameOf(camera, view);
  const halfWidth = view.width / 2;
  const halfHeight = view.height / 2;
  // The best so far, nearest first: squared distance, and the star or its packed index.
  const best: { d: number; star: MapStar | null; index: number }[] = [];
  const consider = (
    x: number,
    y: number,
    z: number,
    star: MapStar | null,
    index: number,
    worth: () => boolean,
  ) => {
    const vx = x - eye[0];
    const vy = y - eye[1];
    const vz = z - eye[2];
    const d = vx * vx + vy * vy + vz * vz;
    if (best.length === count && d >= best[count - 1].d) return;
    const depth = vx * f[0] + vy * f[1] + vz * f[2];
    if (depth < nearest) return;
    const sx = ((vx * r[0] + vy * r[1] + vz * r[2]) / depth) * focal;
    const sy = ((vx * u[0] + vy * u[1] + vz * u[2]) / depth) * focal;
    if (Math.abs(sx) > halfWidth || Math.abs(sy) > halfHeight) return;
    if (!worth()) return;
    let at = best.length;
    while (at > 0 && best[at - 1].d > d) at--;
    best.splice(at, 0, { d, star, index });
    if (best.length > count) best.pop();
  };
  for (const star of scene.stars) {
    if (!star.named) continue;
    const [x, y, z] = star.position;
    consider(x, y, z, star, -1, () => isLabelName(star.label));
  }
  const bulk = scene.bulk;
  if (bulk) {
    const floats = new Float32Array(bulk.data.bytes);
    for (let i = 0; i < bulk.data.count; i++) {
      if (!bulk.named[i]) continue;
      const k = (i * STAR_BYTES) / 4;
      const worth = () => isLabelName(bulk.all.name.get(bulk.rows[i]) ?? "");
      consider(floats[k], floats[k + 1], floats[k + 2], null, i, worth);
    }
  }
  return best.map((b) => b.star ?? bulk!.mapStar(b.index));
}
