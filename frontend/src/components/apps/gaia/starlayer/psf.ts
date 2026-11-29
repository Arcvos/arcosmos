// How a Gaia field star is drawn (shaders.ts, FIELD_VERTEX and FIELD_FRAGMENT): as a point of
// light, the way a telescope's image shows one. Its light follows its apparent magnitude from
// the camera, spread over the canvas's pixels by a Moffat profile, the usual model of a star's
// image (Moffat 1969): a sharp core with wide, faint wings.
//
// A faint star is a crisp point a pixel or two across. A bright one has so much light that its
// core saturates (COMPOSE_FRAGMENT) to white and its wings show as a glow, so it looks larger
// without being drawn larger. Its width is in canvas pixels, not CSS pixels, so a high-density
// screen shows the points as sharp as its pixels allow.
//
// The map's own stars are drawn differently (GLOW_FRAGMENT): as discs sized by absolute
// magnitude, since they are the map's markers.

/** The profile's width at half its peak, canvas pixels. Narrower would shimmer as a star moves. */
export const PSF_FWHM = 1.6;

/** Its shape: how fast the wings fall, as r^-2β. The shaders hard-code it (psf). */
export const PSF_BETA = 2.5;

/** Its scale, α, for that width and shape: FWHM = 2α√(2^(1/β) − 1). */
export const PSF_ALPHA = PSF_FWHM / (2 * Math.sqrt(2 ** (1 / PSF_BETA) - 1));

/** The light at its center for a star whose light, summed over every pixel, is 1. */
export const PSF_NORM = (PSF_BETA - 1) / (Math.PI * PSF_ALPHA ** 2);

/** The faintest light drawn, in the field's float target (renderer.ts): far below a step of 8 bits. */
export const PSF_FLOOR = 1 / 4096;

/**
 * How far out, CSS pixels, a star's glow may reach before its light is capped: a star the
 * camera flies right up to becomes a glare this wide, not one that fills the view.
 */
export const PSF_MAX_REACH = 96;

/**
 * The light at which a field star counts as showing, as the field's float target holds it:
 * about 7% grey once laid onto the canvas (COMPOSE_FRAGMENT, FIELD_GAIN). A star whose center
 * is fainter can't be picked, and its ring hugs where its light falls to this.
 */
export const FIELD_VISIBLE = 0.05;

/** How far a click reaches a field star, CSS pixels: past its visible light, and at least this. */
export const FIELD_PICK_PAD = 4;
export const FIELD_PICK_MIN = 6;

/** A star's light `d` canvas pixels from its center, as a share of the light at the center. */
export function psf(d: number) {
  return (1 + (d * d) / PSF_ALPHA ** 2) ** -PSF_BETA;
}

/** How far from its center, canvas pixels, a star with `peak` light at its center falls to `level`. */
export function psfRadius(peak: number, level: number) {
  if (peak <= level) return 0;
  return PSF_ALPHA * Math.sqrt((peak / level) ** (1 / PSF_BETA) - 1);
}

const glsl = (n: number) => n.toPrecision(8);

/** The same, in GLSL. */
export const PSF_GLSL = `
const float PSF_A2 = ${glsl(PSF_ALPHA ** 2)};
const float PSF_NORM = ${glsl(PSF_NORM)};
const float PSF_FLOOR = ${glsl(PSF_FLOOR)};
const float PSF_MAX_REACH = ${PSF_MAX_REACH.toFixed(1)};
// The light at squared distance d2, canvas pixels squared, as a share of the center's: β = 2.5.
float psf(float d2) {
  float t = 1.0 / (1.0 + d2 / PSF_A2);
  return t * t * sqrt(t);
}
// How far from the center the light falls from peak to level, canvas pixels.
float psfRadius(float peak, float level) {
  return peak <= level ? 0.0 : sqrt(PSF_A2 * (pow(peak / level, ${glsl(1 / PSF_BETA)}) - 1.0));
}
// The light at the center whose glow falls to the floor reach canvas pixels out.
float psfPeakFor(float reach) {
  return PSF_FLOOR * pow(1.0 + reach * reach / PSF_A2, ${PSF_BETA.toFixed(1)});
}
`;
