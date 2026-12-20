// The color a star's halo and flare are drawn in: its own color (stars.ts, starColor) made
// vivid. A star's true color is pale at most temperatures, the Sun's nearly white, so glows
// drawn in it all looked white. This one exaggerates it, as a long exposure does: blue for
// B and A stars, white for F, yellow for G, orange for K, red-orange for M. The body keeps the
// star's own color at its middle, so only the light around it is exaggerated. Shared by the
// star layer's shaders and map.ts's 2D drawing, so they match.
import type { Rgb } from "#/components/apps/nearby/stars";

/**
 * The glow's color, sRGB, by where the star's color lies along the blackbody curve: its blue
 * less its red, as fractions. starColor gives about -0.66 for an M5 dwarf, -0.11 for the Sun,
 * 0.08 for an F0 star, 0.25 for A0 and 0.38 for a B star.
 */
const PALETTE: [at: number, glow: Rgb][] = [
  [-0.66, [255, 92, 48]],
  [-0.48, [255, 120, 50]],
  [-0.36, [255, 145, 55]],
  [-0.24, [255, 175, 70]],
  [-0.11, [255, 210, 100]],
  [-0.02, [255, 238, 190]],
  [0.08, [196, 216, 255]],
  [0.25, [120, 165, 255]],
  [0.38, [92, 136, 255]],
];

/** How far a star's body, from its middle out, turns to the glow's color at its edge. */
export const RIM_GLOW = 0.6;

/** The color a star's halo and flare are drawn in, for its own color. */
export function glowColor(color: Rgb): Rgb {
  const at = (color[2] - color[0]) / 255;
  if (at <= PALETTE[0][0]) return PALETTE[0][1];
  for (let i = 1; i < PALETTE.length; i++) {
    const [a1, c1] = PALETTE[i];
    if (at <= a1) {
      const [a0, c0] = PALETTE[i - 1];
      const t = (at - a0) / (a1 - a0);
      return c0.map((c, k) => Math.round(c + (c1[k] - c) * t)) as Rgb;
    }
  }
  return PALETTE[PALETTE.length - 1][1];
}

const glsl = (n: number) => n.toFixed(4);

/** The same, in GLSL, for the star layer's shaders: the color as a 0-1 vec3. */
export const PALETTE_GLSL = `
const float GLOW_AT[${PALETTE.length}] = float[${PALETTE.length}](${PALETTE.map(([at]) => glsl(at)).join(", ")});
const vec3 GLOW_RGB[${PALETTE.length}] = vec3[${PALETTE.length}](${PALETTE.map(
  ([, c]) => `vec3(${c.map((v) => glsl(v / 255)).join(", ")})`,
).join(", ")});
vec3 glowColor(vec3 color) {
  float at = color.b - color.r;
  if (at <= GLOW_AT[0]) return GLOW_RGB[0];
  for (int i = 1; i < ${PALETTE.length}; i++) {
    if (at <= GLOW_AT[i]) {
      return mix(GLOW_RGB[i - 1], GLOW_RGB[i], (at - GLOW_AT[i - 1]) / (GLOW_AT[i] - GLOW_AT[i - 1]));
    }
  }
  return GLOW_RGB[${PALETTE.length - 1}];
}
`;
