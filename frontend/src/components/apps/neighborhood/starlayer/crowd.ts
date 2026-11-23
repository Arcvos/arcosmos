// How a crowd of stars is drawn: the look the map's sets get past about 20,000 stars, as
// every star in the nearby-stars table (allStars.ts). Shared by the star layer's shaders and
// map.ts's 2D drawing, so they match.
//
// A small set is a map: each star drawn at a size for its absolute magnitude (stars.ts,
// starSize), growing a little as the camera closes in. Hundreds of thousands drawn that way
// add up to a white ball. A crowd is drawn as the sky would show it instead: each star at
// the size its *apparent* brightness from the camera gives, on the same scale, so a star
// ten times farther is five magnitudes fainter. Fainter than the smallest size, it fades by
// its flux, to a floor, so the faint majority reads as a haze and the bright ones stand out.
import { MIN_SIZE, STAR_SCALE } from "../stars";

/** Star counts over which the map's look gives way to the sky's: none below, all above. */
const CROWD_FROM = 20_000;
const CROWD_TO = 200_000;

/** In the sky's look, the camera distance (pc) at which a star appears at its own size. */
export const CROWD_REFERENCE_PC = 10;

/** The faintest a star fades to, so a crowd's faint majority still adds up to a glow. */
export const CROWD_FLOOR = 0.045;

/** Pixels per magnitude in starSize. */
const PX_PER_MAG = 0.32;

/** How far a set of `count` stars has gone to the sky's look, 0 to 1. */
export function crowdOf(count: number) {
  const t = Math.log(count / CROWD_FROM) / Math.log(CROWD_TO / CROWD_FROM);
  return Math.min(1, Math.max(0, t));
}

/** A star's size for its apparent brightness from `depth` pc: its own size at CROWD_REFERENCE_PC. */
export function apparentSize(size: number, depth: number) {
  return size - 5 * PX_PER_MAG * Math.log10(depth / CROWD_REFERENCE_PC);
}

/**
 * A star's radius on screen, CSS pixels, at `depth` pc, for a set `crowd` of the way to the
 * sky's look: the map's (its size, times the square root of `scale`, the reference depth
 * over its depth, kept within half and three times) blended toward the sky's, both times
 * STAR_SCALE.
 */
export function radiusAt(size: number, depth: number, scale: number, crowd: number) {
  const map = size * Math.min(3, Math.max(0.5, Math.sqrt(scale)));
  if (crowd <= 0) return map * STAR_SCALE;
  const sky = Math.max(1, apparentSize(size, depth));
  return (map + (sky - map) * crowd) * STAR_SCALE;
}

/** How much of a star's light shows at `depth`: all of it, unless fainter than the smallest size. */
export function fadeAt(size: number, depth: number, crowd: number) {
  if (crowd <= 0) return 1;
  const below = Math.max(0, MIN_SIZE - apparentSize(size, depth)) / PX_PER_MAG;
  const sky = Math.max(10 ** (-0.4 * below), CROWD_FLOOR);
  return 1 + (sky - 1) * crowd;
}

/** The same, in GLSL, for the star layer's shaders: uCrowd is crowdOf. */
export const CROWD_GLSL = `
uniform float uCrowd;
const float CROWD_REFERENCE_PC = ${CROWD_REFERENCE_PC.toFixed(1)};
const float CROWD_FLOOR = ${CROWD_FLOOR.toFixed(3)};
float apparentSize(float size, float depth) {
  return size - ${(5 * PX_PER_MAG).toFixed(2)} * log2(depth / CROWD_REFERENCE_PC) * 0.30103;
}
float radiusAt(float size, float depth, float scale) {
  float map = size * clamp(sqrt(scale), 0.5, 3.0);
  if (uCrowd <= 0.0) return map * ${STAR_SCALE.toFixed(3)};
  float sky = max(1.0, apparentSize(size, depth));
  return mix(map, sky, uCrowd) * ${STAR_SCALE.toFixed(3)};
}
float fadeAt(float size, float depth) {
  if (uCrowd <= 0.0) return 1.0;
  float below = max(0.0, ${MIN_SIZE.toFixed(2)} - apparentSize(size, depth)) / ${PX_PER_MAG.toFixed(2)};
  return mix(1.0, max(exp2(-1.32877 * below), CROWD_FLOOR), uCrowd);
}
`;
