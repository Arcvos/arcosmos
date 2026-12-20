// Loading stars around wherever the map's camera settles (useExploration.ts runs it): which
// sphere to load, whether one already loaded covers it, and whether the nearby-stars table
// reaches it. Lengths are parsecs, in the map's frame (stars.ts): from the map's center,
// galactic axes, the Sun at `sun`.
import type { Sphere, Vec3 } from "#/components/apps/nearby/space";

/** A sphere whose stars have all loaded, with their keys. */
export interface LoadedSphere extends Sphere {
  stars: readonly string[];
}

/** The nearby-stars table holds stars to about this far from the Sun (GET /sky/nearby). */
export const VOLUME_RADIUS_PC = 100;

/**
 * The radius loaded around a focus: about the camera's distance from it, so what's around
 * the middle of the view fills in, kept between 4 and 25 pc. At the Sun's neighborhood's
 * density, 25 pc is about 5,000 stars, six pages.
 */
export function exploreRadius(cameraDistance: number) {
  return Math.min(25, Math.max(4, cameraDistance * 0.9));
}

function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Whether the focus is inside the search's own sphere, around the map's center. There the
 * map shows what was searched, and nothing more loads, however wide the view.
 */
export function insideSearch(focus: Vec3, searchRadius: number) {
  return Math.hypot(focus[0], focus[1], focus[2]) <= searchRadius;
}

/**
 * Whether loading `radius` around `focus` would add little: its middle half already lies
 * inside a sphere loaded or being loaded.
 */
export function covered(focus: Vec3, radius: number, spheres: readonly Sphere[]) {
  return spheres.some((s) => distance(focus, s.center) + radius / 2 <= s.radius);
}

/**
 * The loaded spheres that still have all their stars: one that lost any to make room no
 * longer counts as loaded, so settling there again loads it again.
 */
export function intact(
  spheres: readonly LoadedSphere[],
  kept: { has(key: string): boolean },
): LoadedSphere[] {
  return spheres.filter((s) => s.stars.every((key) => kept.has(key)));
}

/** Whether any of a sphere of `radius` around `focus` lies within the nearby-stars table. */
export function reachable(focus: Vec3, radius: number, sun: Vec3) {
  return distance(focus, sun) - radius < VOLUME_RADIUS_PC;
}
