/*
 * Shaders for the Gaia map's stars (WebGL2, renderer.ts). Every star, the Gaia field's and the
 * map's own alike, is one instance of a quad, its record (field/octree.ts) read as instance
 * attributes, a node at a time:
 *
 * - FIELD: each star as a point of light (psf.ts), its light added up in a float target that
 *   COMPOSE lays onto the canvas;
 * - FIELD_PICK and PICK_FRAGMENT: each star that shows, its node and place, in a disc as far
 *   as a click reaches it, the nearest winning through the depth test.
 *
 * Lengths on screen are CSS pixels from the view's center, y up. Colors are sRGB.
 */
import { COLOR_ENTRIES, COLOR_FROM, COLOR_STEP } from "../field/colors";
import { FLAG_HIDDEN, FLAG_NO_G, NO_COLOR } from "../field/octree";
import { MAX_SIZE, MIN_SIZE } from "../stars";
import { FLARE_GLSL, SPIKE_STRENGTH } from "./flare";
import { PALETTE_GLSL, RIM_GLOW } from "./palette";
import { FIELD_PICK_MIN, FIELD_PICK_PAD, FIELD_VISIBLE, PSF_GLSL } from "./psf";

/**
 * Magnitudes over which a star fades out before the cutoff (FIELD_VERTEX). Nothing pops
 * however narrow, since the cutoff eases (field/loader.ts); wider dims more of the stars
 * shown. At 1.5, a star a magnitude short of a cutoff of G 9.7 had under half its light.
 */
export const FIELD_CUT_SOFT = 1;

/** The camera and projection. */
const CAMERA = `
// The camera (map.ts, frameOf): where it is and its axes, in parsecs from the Sun; its focal
// length and the view's size, in CSS pixels; the nearest depth drawn.
uniform vec3 uEye;
uniform vec3 uF;
uniform vec3 uR;
uniform vec3 uU;
uniform float uFocal;
uniform vec2 uView;
uniform float uNear;

const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);

// p on screen, and its depth; false behind the near plane (map.ts, projector).
bool project(vec3 p, out vec2 s, out float depth) {
  vec3 v = p - uEye;
  depth = dot(v, uF);
  s = vec2(0.0);
  if (depth < uNear) return false;
  s = vec2(dot(v, uR), dot(v, uU)) / depth * uFocal;
  return true;
}

vec4 clipOf(vec2 s) { return vec4(s / (0.5 * uView), 0.0, 1.0); }
`;

/** A flare's four spikes (flare.ts), for FIELD_FRAGMENT. */
const SPIKES_GLSL = `
// One spike, at a point along its length and across it, in CSS pixels: brightest at the star,
// fading and narrowing to a point at len, from base pixels wide at the star. Never under half
// a pixel, so it doesn't shimmer as the star moves across pixels.
float spike(float along, float across, float len, float base) {
  float t = min(along / len, 1.0);
  float w = base * (1.0 - t) + 0.45;
  return pow(1.0 - t, 2.4) * exp(-(across * across) / (w * w));
}

// The four spikes along the screen's axes at px, CSS pixels from the center of a star r
// pixels in radius, reaching len pixels: 1 at the center.
float spikesAt(vec2 px, float r, float len) {
  vec2 q = abs(px);
  float base = 0.55 + 0.16 * r;
  return spike(q.x, q.y, len, base) + spike(q.y, q.x, len, base);
}
`;

/** Kinds of star in the pick target's first channel (renderer.ts, pick); 0 is none. */
export const PICK_FIELD = 2;

/**
 * The star nearest the cursor wins, measured in its own reach, so a bright star reaching
 * farther wins over a faint one a pixel nearer. The target holds integers: the kind of star
 * and where to find it.
 */
export const PICK_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPx;
in float vReach;
flat in uvec3 vId;
out uvec4 outId;
void main() {
  float d = length(vPx);
  if (d > vReach) discard;
  gl_FragDepth = d / vReach;
  outId = uvec4(vId, 1u);
}`;

/**
 * The Gaia field's stars (field/), one node at a time, with FIELD_FRAGMENT. Each instance is
 * an octree record as published (field/octree.ts): position from the Sun, absolute G, BP − RP
 * in millimag, flags. Positions are heliocentric, so uEye is the camera's from the Sun.
 *
 * Each star is a point of light (psf.ts) as the sky would show it: its light, summed over its
 * pixels, is 1 at apparent magnitude uFull, and falls more slowly than the magnitude past it
 * (fieldLight), so dim stars still show. It fades out entirely toward uCut, the faintest the
 * level of detail reaches (field/lod.ts), so a star never pops: by the time its node is
 * loaded or dropped, it has faded to nothing. The quad
 * covers only as far as its light reaches the floor, so a faint star costs a few pixels.
 *
 * uDevice is canvas pixels per CSS pixel. The light is per canvas pixel, so a star's light
 * summed over the same CSS area is the same on every screen.
 */
const FIELD_HEAD = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aPos;
layout(location = 2) in float aAbsG;
layout(location = 3) in float aBpRp;
layout(location = 4) in float aFlags;
${CAMERA}
${PSF_GLSL}
uniform float uFull;
uniform float uCut;
uniform float uAlpha;
uniform float uDevice;

const int SKIP = ${FLAG_HIDDEN | FLAG_NO_G};

// Whether the star is drawn at all, and where: it has a G, isn't drawn elsewhere, and is
// in front of the camera.
bool placed(out vec2 s, out float depth) {
  s = vec2(0.0);
  depth = 0.0;
  return (int(aFlags + 0.5) & SKIP) == 0 && project(aPos, s, depth);
}

// Its apparent magnitude from the camera.
float magnitude() {
  return aAbsG + 1.50515 * log2(max(length(aPos - uEye), 1e-6) / 10.0);
}

// The light at its center (psf.ts) for apparent magnitude m: its light, summed over its
// canvas pixels, fading out toward the cutoff; at most what a glare PSF_MAX_REACH wide holds.
float peakOf(float m) {
  float light = uAlpha * fieldLight(m, uFull)
    * (1.0 - smoothstep(uCut - ${FIELD_CUT_SOFT.toFixed(2)}, uCut, m)) * uDevice * uDevice;
  return min(light * PSF_NORM, psfPeakFor(PSF_MAX_REACH * uDevice));
}
`;

export const FIELD_VERTEX = `${FIELD_HEAD}
${FLARE_GLSL}
${PALETTE_GLSL}
uniform sampler2D uColors;
uniform float uFlare;
out vec2 vPx;
out float vPeak;
out float vPixels;
out vec3 vColor;
out vec3 vGlow;
out float vFlare;
out float vSpike;

// The color table's entry for a BP - RP in millimag (field/colors.ts).
vec3 colorOf(float bpRp) {
  int i = bpRp < ${(NO_COLOR + 0.5).toFixed(1)}
    ? ${COLOR_ENTRIES - 1}
    : int(clamp(floor((bpRp * 0.001 - ${COLOR_FROM.toFixed(4)}) / ${COLOR_STEP.toFixed(6)} + 0.5), 0.0, ${(COLOR_ENTRIES - 2).toFixed(1)}));
  return texelFetch(uColors, ivec2(i, 0), 0).rgb;
}

void main() {
  vec2 s;
  float depth;
  float m = magnitude();
  float peak = placed(s, depth) ? peakOf(m) : 0.0;
  // Added up in a float target (renderer.ts), even this little light counts toward the haze.
  if (peak < PSF_FLOOR) {
    gl_Position = NOWHERE;
    return;
  }
  // Where it saturates (COMPOSE_FRAGMENT), its solid core, CSS pixels: what spikes reach from.
  float r = psfRadius(peak, 1.0) / uDevice;
  // Spikes only on the luminous stars that look bright from here, as a camera's would show.
  float size = clamp(${MIN_SIZE.toFixed(2)} + 0.32 * (15.5 - aAbsG), ${MIN_SIZE.toFixed(2)}, ${MAX_SIZE.toFixed(2)});
  float flare = uFlare * flareOf(size) * (1.0 - smoothstep(uFull - 4.0, uFull - 1.0, m));
  float spike = spikeLength(r, flare);
  // As far as its light reaches the floor, and at least the pixels around its center.
  float reach = max(psfRadius(peak, PSF_FLOOR), 1.5) / uDevice;
  vPx = aCorner * max(reach, spike);
  gl_Position = clipOf(s + vPx);
  vPeak = peak;
  vPixels = r;
  vec3 color = colorOf(aBpRp);
  vGlow = glowColor(color);
  vColor = mix(color, vGlow, ${RIM_GLOW.toFixed(2)});
  vFlare = flare;
  vSpike = spike;
}`;

/**
 * The Gaia field's stars for picking (renderer.ts, pick), with PICK_FRAGMENT: each one that
 * shows (its center at least FIELD_VISIBLE), in a disc reaching past its visible light, with
 * its node (uNode) and its place in the node.
 */
export const FIELD_PICK_VERTEX = `${FIELD_HEAD}
uniform uint uNode;
out vec2 vPx;
out float vReach;
flat out uvec3 vId;
void main() {
  vec2 s;
  float depth;
  float peak = placed(s, depth) ? peakOf(magnitude()) : 0.0;
  if (peak < ${FIELD_VISIBLE.toFixed(4)}) {
    gl_Position = NOWHERE;
    return;
  }
  vReach = max(${FIELD_PICK_MIN.toFixed(1)}, psfRadius(peak, ${FIELD_VISIBLE.toFixed(4)}) / uDevice + ${FIELD_PICK_PAD.toFixed(1)});
  vPx = aCorner * vReach;
  gl_Position = clipOf(s + vPx);
  vId = uvec3(${PICK_FIELD}u, uNode, uint(gl_InstanceID));
}`;

/**
 * A Gaia field star's light (FIELD_VERTEX): its point-spread function (psf.ts), in its color
 * turned toward its glow's (palette.ts) as a map star's rim is, and in its glow's color
 * farther out; and its flare's spikes. Its light is added in a float target, so the core of
 * a bright star saturates to white there (COMPOSE_FRAGMENT).
 */
export const FIELD_FRAGMENT = `#version 300 es
precision highp float;
uniform float uDevice;
in vec2 vPx;
in float vPeak;
in float vPixels;
in vec3 vColor;
in vec3 vGlow;
in float vFlare;
in float vSpike;
out vec4 outColor;
${PSF_GLSL}
${SPIKES_GLSL}
void main() {
  float d = length(vPx) * uDevice;
  float core = vPeak * psf(d * d);
  float spikes = vSpike > 0.0
    ? spikesAt(vPx, vPixels, vSpike) * ${SPIKE_STRENGTH.toFixed(2)} * vFlare
    : 0.0;
  vec3 light = mix(vColor, vGlow, smoothstep(1.5, 5.0, d)) * core + vGlow * spikes;
  outColor = vec4(light, max(light.r, max(light.g, light.b)));
}`;

/** A triangle over the whole view, for laying the field's light onto the canvas. */
export const COMPOSE_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * The field's added light (renderer.ts's float target) onto the canvas: times uGain, through
 * 1 - e^-x, which is linear for faint light and saturates gently, so where thousands of stars
 * overlap the view turns bright but never clips to a flat white. Premultiplied, its alpha the
 * brightest channel, so the Milky Way's canvas shows through where the field is dark.
 */
export const COMPOSE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uLight;
uniform float uGain;
out vec4 outColor;
void main() {
  vec3 c = 1.0 - exp(-texelFetch(uLight, ivec2(gl_FragCoord.xy), 0).rgb * uGain);
  outColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;
