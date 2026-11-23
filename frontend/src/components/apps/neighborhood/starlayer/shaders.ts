/*
 * Shaders for the stellar neighborhood's stars (WebGL2, renderer.ts). Every star is one
 * instance of a quad, its record (data.ts) read as instance attributes, so each pass draws
 * every star in one call. They reproduce what map.ts draws on a 2D canvas, the fallback:
 *
 * - STEM and FOOT: each star's line down to the plane through the center, and where it
 *   meets it;
 * - GLOW: the star, a soft glow in its color, and its flare's spikes (flare.ts), added (as the
 *   2D canvas's "lighter");
 * - MARKS: the open circle of a star without Gaia G, the dashed ring of one whose distance
 *   is uncertain, the ring of a planet host;
 * - PICK: each star's index, in a disc as far as a click reaches it, the nearest center
 *   winning through the depth test.
 *
 * Lengths on screen are CSS pixels from the view's center, y up. Colors are sRGB, written
 * premultiplied, as the 2D canvas mixes them.
 */
import { CROWD_GLSL } from "./crowd";
import { FLARE_GLSL, SPIKE_STRENGTH } from "./flare";
import { PALETTE_GLSL, RIM_GLOW } from "./palette";
import { HOLLOW_WIDTH, MIN_MARK, RING } from "./rings";

const HEAD = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aPos;
layout(location = 2) in vec4 aColor;
layout(location = 3) in float aSize;

// The camera (map.ts, frameOf): where it is and its axes, in parsecs from the map's center;
// its focal length and the view's size, in CSS pixels; the nearest depth drawn, and the
// depth at which a star is drawn at its own size (map.ts, sizeReference).
uniform vec3 uEye;
uniform vec3 uF;
uniform vec3 uR;
uniform vec3 uU;
uniform float uFocal;
uniform vec2 uView;
uniform float uNear;
uniform float uReference;

const int HOLLOW = 1;
const int HOST = 2;
const int UNCERTAIN = 4;
const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);

int flagsOf() { return int(aColor.a * 255.0 + 0.5); }

// p on screen, and its depth; false behind the near plane (map.ts, projector).
bool project(vec3 p, out vec2 s, out float depth) {
  vec3 v = p - uEye;
  depth = dot(v, uF);
  s = vec2(0.0);
  if (depth < uNear) return false;
  s = vec2(dot(v, uR), dot(v, uU)) / depth * uFocal;
  return true;
}

${CROWD_GLSL}
// A star's radius on screen: its size, growing as the camera closes in, or in a crowd, for
// its apparent brightness (crowd.ts, radiusAt; map.ts, radiusOf).
float radiusOf(float depth) { return radiusAt(aSize, depth, uReference / depth); }

vec4 clipOf(vec2 s) { return vec4(s / (0.5 * uView), 0.0, 1.0); }
`;

/** Each star's line down to the plane, 1 CSS pixel wide. */
export const STEM_VERTEX = `${HEAD}
uniform float uAlpha;
out vec4 vColor;
void main() {
  vec2 a, b;
  float da, db;
  bool top = project(aPos, a, da);
  bool foot = project(vec3(aPos.xy, 0.0), b, db);
  vec2 along = b - a;
  float len = length(along);
  if (uAlpha <= 0.0 || !top || !foot || len < 0.5) {
    gl_Position = NOWHERE;
    return;
  }
  along /= len;
  vec2 across = vec2(-along.y, along.x);
  gl_Position = clipOf(mix(a, b, aCorner.x * 0.5 + 0.5) + across * aCorner.y * 0.5);
  float alpha = uAlpha * ((flagsOf() & UNCERTAIN) != 0 ? 0.12 : 0.26);
  vColor = vec4(aColor.rgb * alpha, alpha);
}`;

/** Where each star's line meets the plane: a 2 CSS pixel square. */
export const FOOT_VERTEX = `${HEAD}
uniform float uAlpha;
out vec4 vColor;
void main() {
  vec2 s;
  float depth;
  if (uAlpha <= 0.0 || abs(aPos.z) <= 1e-6 || !project(vec3(aPos.xy, 0.0), s, depth)) {
    gl_Position = NOWHERE;
    return;
  }
  gl_Position = clipOf(s + aCorner);
  vColor = vec4(aColor.rgb * uAlpha, uAlpha);
}`;

export const FLAT_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() { outColor = vColor; }`;

/**
 * Each star with Gaia G: a body and a glow reaching uReach radii (map.ts, starLook), and its
 * flare's spikes (flare.ts), whichever reaches farther.
 */
export const GLOW_VERTEX = `${HEAD}
${FLARE_GLSL}
${PALETTE_GLSL}
uniform float uReach;
uniform float uAlpha;
out vec2 vPx;
out float vPixels;
out vec3 vColor;
out vec3 vGlow;
out float vAlpha;
out float vFlare;
out float vSpike;
void main() {
  vec2 s;
  float depth;
  int flags = flagsOf();
  if ((flags & HOLLOW) != 0 || !project(aPos, s, depth)) {
    gl_Position = NOWHERE;
    return;
  }
  float r = radiusOf(depth);
  float flare = flareOf(aSize);
  float spike = spikeLength(r, flare);
  vPx = aCorner * max(r * uReach, spike);
  gl_Position = clipOf(s + vPx);
  vPixels = r;
  vColor = aColor.rgb;
  vGlow = glowColor(aColor.rgb);
  vAlpha = uAlpha * ((flags & UNCERTAIN) != 0 ? 0.5 : 1.0) * fadeAt(aSize, depth);
  vFlare = flare;
  vSpike = spike;
}`;

/**
 * A solid body to uBody radii, white-hot at its middle, turning toward the glow's color at its
 * edge, smoothed over a pixel; and a halo of strength uHalo in the glow's color (palette.ts),
 * fading out to the glow's reach (map.ts, starLook, which shrinks both as stars crowd the
 * view). map.ts's sprite draws the same.
 *
 * A star with a flare (flare.ts) also gets four spikes in the glow's color, along the screen's
 * axes, tapering to a point at vSpike pixels, and its halo drawn in between them, so it reads
 * as a four-pointed star. uFlare softens both as stars crowd the view (map.ts, starLook).
 */
export const GLOW_FRAGMENT = `#version 300 es
precision highp float;
uniform float uReach;
uniform float uBody;
uniform float uHalo;
uniform float uFlare;
in vec2 vPx;
in float vPixels;
in vec3 vColor;
in vec3 vGlow;
in float vAlpha;
in float vFlare;
in float vSpike;
out vec4 outColor;

// One spike, at a point along its length and across it, in CSS pixels: brightest at the star,
// fading and narrowing to a point at len, from base pixels wide at the star. Never under half
// a pixel, so it doesn't shimmer as the star moves across pixels.
float spike(float along, float across, float len, float base) {
  float t = min(along / len, 1.0);
  float w = base * (1.0 - t) + 0.45;
  return pow(1.0 - t, 2.4) * exp(-(across * across) / (w * w));
}

void main() {
  // Where the pixel is, in star radii, and its distance from the center.
  vec2 p = vPx / vPixels;
  float d = length(p);
  float flare = vFlare * uFlare;
  float spikes = 0.0;
  if (vSpike > 0.0) {
    vec2 q = abs(vPx);
    float base = 0.55 + 0.16 * vPixels;
    spikes = (spike(q.x, q.y, vSpike, base) + spike(q.y, q.x, vSpike, base)) * ${SPIKE_STRENGTH.toFixed(2)} * flare;
  }
  if (d >= uReach && spikes < 0.002) discard;

  // The halo's distance, drawn in between the axes toward (sqrt|x| + sqrt|y|)^2, which is the
  // same on the axes and 2.8 times as far on a diagonal: never farther out than the circle.
  vec2 a = abs(p);
  float pointed = sqrt(a.x) + sqrt(a.y);
  float dh = mix(d, pointed * pointed, 0.5 * flare);
  float edge = 0.7 / max(vPixels, 0.5);
  float body = 1.0 - smoothstep(uBody - edge, uBody + edge, d);
  float halo = uHalo * pow(1.0 - clamp((dh - uBody) / (uReach - uBody), 0.0, 1.0), 2.2);
  vec3 rim = mix(vColor, vGlow, ${RIM_GLOW.toFixed(2)});
  vec3 color = mix(vColor + (1.0 - vColor) * 0.6, rim, smoothstep(0.0, uBody, d));
  // The body in its own color, and the halo and the spikes, outside the body, in the glow's.
  float around = max(halo - body, 0.0) + spikes * (1.0 - body);
  vec3 light = color * body + vGlow * around;
  outColor = vec4(light, body + around) * vAlpha;
}`;

/**
 * Stars with a mark: open, uncertain, or (when shown) a planet host. The marks hug the star's
 * solid body, uBody radii (rings.ts, markRadius).
 */
export const MARKS_VERTEX = `${HEAD}
uniform float uAlpha;
uniform float uHostAlpha;
uniform float uBody;
out vec2 vPx;
out float vRadius;
out vec3 vColor;
out float vAlpha;
out float vFade;
flat out int vFlags;
void main() {
  vec2 s;
  float depth;
  int flags = flagsOf();
  bool marked = (flags & (HOLLOW | UNCERTAIN)) != 0 || ((flags & HOST) != 0 && uHostAlpha > 0.0);
  if (!marked || !project(aPos, s, depth)) {
    gl_Position = NOWHERE;
    return;
  }
  float r = max(radiusOf(depth) * uBody, ${MIN_MARK.toFixed(2)});
  vPx = aCorner * (r + ${(RING.host + 2).toFixed(1)});
  gl_Position = clipOf(s + vPx);
  vRadius = r;
  vColor = aColor.rgb;
  // In a crowd, a mark fades with its star (crowd.ts, fadeAt).
  vFade = fadeAt(aSize, depth);
  vAlpha = uAlpha * ((flags & UNCERTAIN) != 0 ? 0.5 : 1.0) * vFade;
  vFlags = flags;
}`;

export const MARKS_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPx;
in float vRadius;
in vec3 vColor;
in float vAlpha;
in float vFade;
flat in int vFlags;
uniform float uHostAlpha;
out vec4 outColor;

const int HOLLOW = 1;
const int HOST = 2;
const int UNCERTAIN = 4;
const vec3 HOST_COLOR = vec3(185.0, 161.0, 255.0) / 255.0;

// How much of a pixel at distance d a circle of this radius and line width covers.
float stroke(float d, float radius, float width) {
  return clamp(width * 0.5 + 0.5 - abs(d - radius), 0.0, 1.0);
}

vec4 over(vec4 src, vec4 dst) { return src + dst * (1.0 - src.a); }

void main() {
  float d = length(vPx);
  vec4 color = vec4(0.0);
  if ((vFlags & HOLLOW) != 0) {
    float a = stroke(d, vRadius, ${HOLLOW_WIDTH.toFixed(2)}) * 0.95 * vAlpha;
    color = over(vec4(vColor * a, a), color);
  }
  if ((vFlags & UNCERTAIN) != 0) {
    // Dashed 2 on, 2 off along the ring, as setLineDash([2, 2]).
    float r = vRadius + ${RING.uncertain.toFixed(1)};
    float on = step(mod(atan(vPx.y, vPx.x) * r, 4.0), 2.0);
    float a = stroke(d, r, 1.0) * on * 0.9 * vAlpha;
    color = over(vec4(vColor * a, a), color);
  }
  if ((vFlags & HOST) != 0 && uHostAlpha > 0.0) {
    float a = stroke(d, vRadius + ${RING.host.toFixed(1)}, 1.3) * 0.9 * uHostAlpha * vFade;
    color = over(vec4(HOST_COLOR * a, a), color);
  }
  if (color.a <= 0.0) discard;
  outColor = color;
}`;

/** Each star's index + 1, in a disc as far as a click reaches it (pick in map.ts). */
export const PICK_VERTEX = `${HEAD}
uniform int uBase;
out vec2 vPx;
out float vReach;
flat out int vId;
void main() {
  vec2 s;
  float depth;
  if (!project(aPos, s, depth)) {
    gl_Position = NOWHERE;
    return;
  }
  vReach = max(9.0, radiusOf(depth) + 5.0);
  vPx = aCorner * vReach;
  gl_Position = clipOf(s + vPx);
  vId = uBase + gl_InstanceID + 1;
}`;

/** The nearest center wins: depth is the distance from it, in pixels. */
export const PICK_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPx;
in float vReach;
flat in int vId;
out vec4 outColor;
void main() {
  float d = length(vPx);
  if (d > vReach) discard;
  gl_FragDepth = d / 4096.0;
  outColor = vec4(float(vId & 255), float((vId >> 8) & 255), float((vId >> 16) & 255), 255.0) / 255.0;
}`;
