// The flare around a star: four tapered spikes in its glow's color (palette.ts), as a camera's
// optics draw around a bright light, and its halo drawn in toward them, so a star reads as a
// point of light rather than a dot. Shared by the star layer's shaders and map.ts's 2D
// drawing, so they match.
//
// How strong it is follows the star's luminosity, its size (stars.ts, starSize): none for the
// red dwarfs, most of the neighborhood, which stay plain discs, a hint for the orange K dwarfs,
// and all of it from Sun-like stars up, so the luminous stars stand out. The spikes are fixed on
// the screen, as a lens's are, and their length follows the star's radius on screen.

/** Sizes over which a star's flare grows from none to all: absolute G about 8.8 (M0) to 5.5 (G5). */
const FLARE_FROM = 3.85;
const FLARE_TO = 4.9;

/** A full flare's spikes reach this many radii from the center, a faint one about a third of it. */
const FLARE_LENGTH = 5;

/** Nor more than this many CSS pixels, so a star the camera closes in on doesn't cross the view. */
const FLARE_MAX_PX = 56;

/** How bright a full flare's spikes are, against the star's body. */
export const SPIKE_STRENGTH = 0.6;

/** How strong a star's flare is, 0 to 1, for its size (stars.ts, starSize). */
export function flareOf(size: number) {
  const t = Math.min(1, Math.max(0, (size - FLARE_FROM) / (FLARE_TO - FLARE_FROM)));
  return t * t * (3 - 2 * t);
}

/** How far a star's spikes reach, CSS pixels, for its radius on screen and its flare (flareOf). */
export function spikeLength(radius: number, flare: number) {
  if (flare <= 0) return 0;
  return Math.min(FLARE_MAX_PX, radius * FLARE_LENGTH * (0.35 + 0.65 * flare));
}

/** The same, in GLSL, for the star layer's shaders. */
export const FLARE_GLSL = `
float flareOf(float size) {
  return smoothstep(${FLARE_FROM.toFixed(2)}, ${FLARE_TO.toFixed(2)}, size);
}
float spikeLength(float radius, float flare) {
  if (flare <= 0.0) return 0.0;
  return min(${FLARE_MAX_PX.toFixed(1)}, radius * ${FLARE_LENGTH.toFixed(1)} * (0.35 + 0.65 * flare));
}
`;
