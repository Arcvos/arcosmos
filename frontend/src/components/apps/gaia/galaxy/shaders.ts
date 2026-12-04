/*
 * Shaders for the Milky Way behind the Gaia map (WebGL2). Lengths are in
 * kiloparsecs, in the model's frame (model.ts): the galactic center at the origin, x toward
 * it from the Sun, z toward the north galactic pole.
 *
 * FACE renders once, into a texture: the Galaxy seen face-on, as arm, dust and HII-region
 * density. The arms are bands around Reid et al.'s log spirals (model.ts), broken into
 * clumps by noise; dust lanes run along their inner edges and the bar's leading edges.
 *
 * SKY draws every frame. Near the Sun it is the real sky: Gaia's map of it, in galactic
 * coordinates, so it lies behind the map's stars exactly as seen from here. Farther out
 * it marches each pixel's ray through the model, absorbing behind dust as it goes: old
 * disk, bulge and bar, young arms, HII regions. In between it blends the two.
 */
import { NOISE_SIZE } from "#/components/apps/portrait/shaders";

export { VERTEX } from "#/components/apps/portrait/shaders";

/** How many texels along each side of the face-on texture, and how far it reaches, kpc. */
export const FACE_SIZE = 2048;
export const FACE_HALF = 17.5;

const NOISE = `
uniform sampler3D uNoise;

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Value noise in [0, 1], one fetch (as in the portrait shaders). At an explicit level (the
// texture has only one): an implicit one needs derivatives, and a shader compiler that can't
// take them inside a branch or loop flattens it, running the galaxy's whole march even where
// uModel is 0 (ANGLE on Direct3D, Chrome and Edge on Windows).
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${NOISE_SIZE.toFixed(1)}, 0.0).x;
}

const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);

float fbm(vec3 p) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise(p);
    p = TURN * p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum;
}
`;

export const FACE = (maxPieces: number) => `#version 300 es
precision highp float;
precision highp sampler3D;
${NOISE}
uniform float uHalf;
uniform float uSize;
uniform int uCount;
// Per arm piece (model.ts, pieceUniforms): (from, to, anchor beta, anchor R);
// (tan pitch, cos pitch, strength, 0); (taper from, taper to, 0, 0).
uniform vec4 uA[${maxPieces}];
uniform vec4 uB[${maxPieces}];
uniform vec4 uC[${maxPieces}];
// The bar: along it toward its near end, and across it in the direction of rotation.
uniform vec2 uBarU;
uniform vec2 uBarV;
out vec4 outColor;

const float TAU = 6.28318530718;

void main() {
  vec2 p = (gl_FragCoord.xy / uSize * 2.0 - 1.0) * uHalf;
  float R = length(p);
  float beta = atan(p.y, -p.x);

  float young = 0.0, dust = 0.0;
  for (int i = 0; i < ${maxPieces}; i++) {
    if (i >= uCount) break;
    vec4 a = uA[i], b = uB[i], c = uC[i];
    // The point's azimuth a turn either side, for pieces that wind past a full turn.
    for (int k = -1; k <= 1; k++) {
      float bb = beta + float(k) * TAU;
      if (bb < a.x || bb >= a.y) continue;
      float ra = a.w * exp(-(bb - a.z) * b.x);
      // Reid et al.'s width, Gaussian 1 sigma, growing outward.
      float w = clamp(0.336 + 0.036 * (ra - 8.15), 0.12, 0.7);
      float d = (R - ra) * b.y;
      float taper = (c.x > 0.0 ? smoothstep(0.0, c.x, bb - a.x) : 1.0)
                  * (c.y > 0.0 ? smoothstep(0.0, c.y, a.y - bb) : 1.0);
      float s = b.z * taper;
      float ys = 0.75 * w;
      young += s * exp(-0.5 * d * d / (ys * ys));
      // Dust lanes on the inner, concave edge, where gas piles up entering the arm.
      float dl = (d + 0.55 * w) / (0.38 * w);
      dust += s * exp(-0.5 * dl * dl);
    }
  }

  // Straight dust lanes along the bar's leading edges, point-symmetric about the center.
  float along = dot(p, uBarU), across = dot(p, uBarV);
  float side = along >= 0.0 ? 1.0 : -1.0;
  float a = along * side, c = across * side;
  float lane = exp(-0.5 * pow((c - 0.3 - 0.08 * a) / 0.17, 2.0))
             * smoothstep(0.2, 0.9, a) * (1.0 - smoothstep(3.6, 4.8, a));
  dust += 0.9 * lane;

  // Clumps: star-forming complexes along the arms, gaps between them, and finer knots.
  float large = fbm(vec3(p * 1.15, 0.37));
  float fine = fbm(vec3(p * 4.6, 5.1));
  young *= 0.3 + 1.4 * smoothstep(0.32, 0.74, 0.55 * large + 0.45 * fine);
  // HII regions: nebulae a few hundred parsecs across strung along the arms, big enough to
  // show from outside the Galaxy, and smaller knots between them.
  float nebulae = smoothstep(0.53, 0.8, fbm(vec3(p * 2.2, 2.3)));
  float hii = young * (2.4 * nebulae * nebulae * nebulae + 0.4 * smoothstep(0.58, 0.76, fbm(vec3(p * 10.0, 4.1))));
  // Faint feathering between the arms.
  float feathers = 0.12 * smoothstep(0.5, 0.75, fbm(vec3(p * 2.2, 7.7)));
  dust = dust * (0.35 + 1.3 * smoothstep(0.3, 0.72, 0.5 * large + 0.5 * fbm(vec3(p * 6.5, 8.9))))
       + feathers;

  // The arms fade inside the bar's reach and past the disk's edge.
  float radial = smoothstep(2.6, 3.5, R) * (1.0 - smoothstep(13.5, 16.5, R));
  outColor = vec4(young * radial / 1.6, min(dust, 1.6) / 1.6 * (1.0 - smoothstep(14.0, 17.0, R)),
                  hii * radial / 1.6, 1.0);
}`;

export const SKY = `#version 300 es
precision highp float;
precision highp sampler3D;
${NOISE}
uniform vec2 uRes;
// Canvas pixels from the center to the edge of a 1-unit-wide view: as the map projects.
uniform float uFocal;
// The camera, in the model's frame: where it is, and forward, right and up.
uniform vec3 uEye;
uniform vec3 uF;
uniform vec3 uR;
uniform vec3 uU;
// The real sky, Gaia's: full-resolution luma, and chroma at a quarter (renderer.ts).
uniform sampler2D uSkyY;
uniform sampler2D uSkyC;
// The face-on Galaxy (FACE), and how far it reaches and the size of a texel, kpc.
uniform sampler2D uFace;
uniform float uHalf;
uniform float uTexel;
uniform vec2 uBarU;
uniform vec2 uBarV;
// How much of the real sky and of the model to show, and how quiet the sky is, 0 to 1: 1
// behind the neighborhood, where only its broad glow shows, faint (sky, main).
uniform float uSky;
uniform float uModel;
uniform float uQuiet;
// How much of the Gaia field shows in front, 0 to 1: the model's light gives way to it (main).
uniform float uField;
uniform int uSteps;
out vec4 outColor;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// Linear colors of each population, a little exaggerated, as artists' renderings are, so
// the Galaxy isn't only white: the old disk golden toward the center and cooler outward,
// the arms' stars blue, their brightest bluish white, HII regions red.
const vec3 OLD = vec3(1.0, 0.8, 0.6);
const vec3 DISK = vec3(0.55, 0.64, 0.92);
const vec3 BULGE = vec3(1.0, 0.7, 0.42);
const vec3 ARM = vec3(0.5, 0.65, 1.0);
const vec3 YOUNG = vec3(0.36, 0.55, 1.0);
const vec3 BRIGHT = vec3(0.8, 0.88, 1.0);
const vec3 HII = vec3(1.0, 0.16, 0.42);
// Dust dims blue light more than red (interstellar reddening), so its lanes read brown.
const vec3 REDDEN = vec3(0.75, 1.0, 1.3);

// Where direction d falls on Gaia's map, equirectangular in galactic coordinates: l = 0 in
// the middle, l growing to the left, b = +90 at the top.
vec2 skyUv(vec3 d) {
  float l = atan(d.y, d.x);
  float b = asin(clamp(d.z, -1.0, 1.0));
  return vec2(0.5 - l / TAU, 0.5 - b / PI);
}

// The sky at uv, with its derivatives across the screen, taken outside any branch (noise).
vec3 sky(vec2 uv, vec2 gx, vec2 gy) {
  // Across l = 180 the texture coordinate jumps by 1: take the short way round, so the
  // filter doesn't fall back to the coarsest level along that seam.
  gx.x -= round(gx.x);
  gy.x -= round(gy.x);
  // A quiet sky is read from coarser levels, up to 8 times coarser: its broad glow without
  // the stars and grain, which would pass for more stars behind the map's.
  float soft = exp2(3.0 * uQuiet);
  gx *= soft;
  gy *= soft;
  float y = textureGrad(uSkyY, uv, gx, gy).r;
  vec2 c = textureGrad(uSkyC, uv, gx, gy).rg - 0.5;
  // Full-range BT.601, as the build script split it.
  vec3 rgb = vec3(y + 1.402 * c.y, y - 0.344136 * c.x - 0.714136 * c.y, y + 1.772 * c.x);
  // Away from the plane the map is a faint grain of unresolved stars: below this level it
  // goes to black, leaving the brighter ones as specks. A quiet sky keeps only the band.
  float floor = 0.1 + 0.2 * uQuiet;
  rgb = max(rgb - floor, 0.0) / (1.0 - floor);
  return pow(clamp(rgb, 0.0, 1.0), vec3(2.2));
}

// Fine structure the face-on texture is too coarse to hold, centered on 0: octaves of noise
// from 170 pc down to a pixel or two, each fading out as it shrinks toward that, so it is
// sharp without shimmering however close the camera is.
float fine(vec3 p, float footprint) {
  float sum = 0.0, amp = 0.5, freq = 6.0;
  // Five octaves: the finest, 9 pc, is already a pixel or two in the closest views shown.
  for (int i = 0; i < 5; i++) {
    float w = smoothstep(1.2, 3.5, 1.0 / (freq * footprint));
    if (w <= 0.0) break;
    sum += amp * w * (noise(p * freq + float(i) * 7.3) - 0.5);
    freq *= 2.07;
    amp *= 0.6;
  }
  return sum;
}

// Speckle about 2 pixels across at any zoom, in [0, 1]: the two octaves of noise nearest
// that size, blended by how near each is. The disk's unresolved stars.
float speckle(vec3 p, float footprint) {
  // Octave k has cells 1 / (6 * 2^k) kpc across.
  float k = max(0.0, log2(1.0 / (12.0 * footprint)));
  float base = 6.0 * exp2(floor(k));
  float a = noise(p * base + 31.7), b = noise(p * base * 2.0 + 53.1);
  return mix(a, b, fract(k));
}

// What the model emits and absorbs at p, per kpc; footprint is a pixel's size there, kpc.
void medium(vec3 p, float footprint, out vec3 emit, out vec3 kappa) {
  float R = length(p.xy);
  float z = abs(p.z);
  // Half a level sharper than the pixel's footprint: the march's jitter hides the aliasing.
  float lod = max(0.0, log2(footprint / uTexel) - 0.5);
  vec4 f = textureLod(uFace, p.xy / (2.0 * uHalf) + 0.5, lod);

  float edge = 1.0 - smoothstep(13.0, 17.0, R);
  // The old disk, where most of the light is: exponential, 2.6 kpc scale length, rising
  // smoothly into the bulge, and a little brighter along the arms, which gather old stars
  // too, so the arms stand out of a disk that glows everywhere. And a thick disk.
  float disk = exp(-R / 2.6) * smoothstep(0.0, 2.4, R) * edge;
  float old = disk * exp(-z / 0.3);
  float thick = 0.15 * exp(-R / 2.2) * exp(-z / 0.9) * edge;
  // The boxy bulge, and the long bar reaching 5 kpc.
  float a = dot(p.xy, uBarU), c = dot(p.xy, uBarV);
  vec3 q = abs(vec3(a / 1.3, c / 0.8, z / 0.5));
  float bulge = exp(-3.2 * pow(q.x * q.x * q.x + q.y * q.y * q.y + q.z * q.z * q.z, 1.0 / 3.0));
  float bar = exp(-pow(abs(a) / 4.6, 6.0) - c * c / 0.6 - z / 0.14);
  // Young stars, HII regions and dust lie in thinner layers than the old disk. Star
  // formation thins out with radius too (5 kpc scale), so the outer arms are fainter.
  float outward = exp(-(R - 8.15) / 5.0);
  float young = 1.6 * f.r * exp(-z / 0.06) * outward;
  float hii = f.b * exp(-z / 0.05) * outward;
  float dust = (1.6 * f.g + 0.5 * disk) * exp(-z / 0.09);

  // Star-forming regions are compact in all three dimensions, tens of parsecs across, not
  // the face-on pattern drawn up into columns. Up close they break into clumps, the HII
  // regions within their nebulae; as the clumps shrink below a few pixels they blend back
  // to the face-on average.
  float resolved = smoothstep(1.5, 5.0, 0.06 / footprint);
  if (resolved > 0.0) {
    float k = noise(p * 17.0 + 3.1) * 0.65 + noise(p * 41.0 + 8.7) * 0.35;
    float clumps = smoothstep(0.42, 0.78, k);
    young *= mix(1.0, 0.35 + 2.0 * clumps, resolved);
    hii *= mix(1.0, 0.3 + 7.0 * clumps * clumps * clumps, resolved);
  }
  float n = fine(p, footprint);
  dust *= exp(3.2 * n);
  young *= max(0.0, 1.0 + 2.0 * n);
  // The disk is unresolved stars, its arms too: speckled, not smooth, so an arm reads as a
  // denser, bluer stretch of the same disk. A quiet sky is smooth, as its real sky is
  // (sky): behind the Gaia field the speckle would pass for more stars.
  float grain = mix(exp(3.0 * (speckle(p, footprint) - 0.5)) * 0.9, 1.0, uQuiet);
  // The brightest young stars, scattered through the arms: sparse points about two pixels
  // across, where a second speckle peaks. Looked up only where there are young stars, and
  // left out of a quiet sky, where the real stars are drawn.
  float bright = young > 1e-3 && uQuiet < 1.0
    ? pow(smoothstep(0.6, 0.85, speckle(p * 1.37 + 7.0, footprint)), 3.0) * (1.0 - uQuiet)
    : 0.0;

  // The old disk in its color for its radius; the old stars the arms gather, which make
  // them stand out of a disk that glows everywhere, in the arms' color.
  vec3 oldColor = mix(OLD, DISK, smoothstep(3.0, 9.0, R));
  emit = ((2.25 * old + 0.8 * thick) * oldColor + 7.5 * old * f.r * ARM + 1.8 * young * YOUNG) * grain
       + 16.0 * young * bright * BRIGHT
       + (12.0 * bulge + 3.2 * bar) * BULGE + 14.0 * hii * HII;
  kappa = 11.0 * dust * REDDEN;
}

// The model along one ray: emitted light, dimmed by the dust in front of it.
vec3 galaxy(vec3 o, vec3 d) {
  const float H = 2.0;
  const float RMAX = 17.5;
  float t0 = 0.0, t1 = 1e4;
  if (abs(d.z) > 1e-6) {
    float ta = (H - o.z) / d.z, tb = (-H - o.z) / d.z;
    t0 = max(t0, min(ta, tb));
    t1 = min(t1, max(ta, tb));
  } else if (abs(o.z) > H) {
    return vec3(0.0);
  }
  float A = dot(d.xy, d.xy), B = dot(o.xy, d.xy), C = dot(o.xy, o.xy) - RMAX * RMAX;
  if (A > 1e-9) {
    float disc = B * B - A * C;
    if (disc <= 0.0) return vec3(0.0);
    float s = sqrt(disc);
    t0 = max(t0, (-B - s) / A);
    t1 = min(t1, (-B + s) / A);
  } else if (C > 0.0) {
    return vec3(0.0);
  }
  if (t1 <= t0) return vec3(0.0);

  float span = t1 - t0;
  // As many samples as the ray needs to resolve the disk where it crosses it: the dense
  // layers lie within about 250 pc of the midplane, so a ray looking down on it crosses a
  // short stretch and needs few, one grazing it crosses kiloparsecs and needs them all.
  float dense = abs(d.z) > 1e-4 ? min(span, 0.5 / abs(d.z)) : span;
  int steps = int(clamp(24.0 + dense / 0.08, 24.0, float(uSteps)));
  float n = float(steps);
  float jitter = hash12(gl_FragCoord.xy);
  // Nearly everything is in thin layers about the midplane, so a ray that crosses heights
  // takes its samples evenly in asinh(z / Z0): closest together near z = 0, a few parsecs
  // apart there, and sparse in the empty space above and below. A ray that stays at one
  // height steps along its length instead, from inside starting small and growing, so
  // nearby dust is resolved.
  const float Z0 = 0.06;
  float za = o.z + d.z * t0, zb = o.z + d.z * t1;
  bool byHeight = abs(zb - za) > 0.25;
  float wa = asinh(za / Z0), wb = asinh(zb / Z0);
  bool inside = t0 <= 0.0;
  vec3 light = vec3(0.0);
  vec3 T = vec3(1.0);
  for (int i = 0; i < 256; i++) {
    if (i >= steps || max(T.r, max(T.g, T.b)) < 0.01) break;
    float s = (float(i) + jitter) / n;
    float t, dt;
    if (byHeight) {
      float w = mix(wa, wb, s);
      t = (Z0 * sinh(w) - o.z) / d.z;
      dt = Z0 * cosh(w) * abs(wb - wa) / n / abs(d.z);
    } else {
      t = inside ? t0 + span * s * s : t0 + span * s;
      dt = inside ? span * (2.0 * s + 1.0 / n) / n : span / n;
    }
    vec3 e, k;
    medium(o + d * t, max(t, 1e-3) / uFocal, e, k);
    vec3 kd = k * dt;
    vec3 att = exp(-kd);
    // The light emitted across the step that gets out of it, per channel.
    vec3 through = mix(vec3(dt), (1.0 - att) / max(k, vec3(1e-9)), step(vec3(1e-5), kd));
    light += T * e * through;
    T *= att;
  }
  return light;
}

void main() {
  vec2 s = (gl_FragCoord.xy - 0.5 * uRes) / uFocal;
  vec3 d = normalize(uF + s.x * uR + s.y * uU);
  vec3 col = vec3(0.0);
  vec2 uv = skyUv(d);
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  if (uSky > 0.0) col += uSky * sky(uv, gx, gy);
  // With the Gaia field in front, the model's light gives way to it, so the field's stars
  // stand on black, as the real sky leaves them at the Sun. Seen from inside the disk, and
  // most of all inside the bulge, the model is bright every way: even quiet, it was a flat
  // gray veil over the stars (26 of 255 at the galactic center, where the Sun's sky is 0
  // between the stars). Squared, so it stays out until the field is mostly gone.
  float keep = (1.0 - uField) * (1.0 - uField);
  if (uModel > 0.0 && keep > 0.0) col += uModel * keep * (1.0 - exp(-galaxy(uEye, d) * 0.9));
  // A quiet sky is faint, its bright end (the bulge) held down most, so the galactic
  // center still shows as the brightest part of a nearly black sky. Nothing in it gets much
  // brighter than the band does seen from the Sun (about 28 of 255 at most).
  col = col / (1.0 + 6.0 * uQuiet * col) * (1.0 - 0.945 * uQuiet);
  // Dithered, so the dark gradients don't band.
  col = pow(col, vec3(1.0 / 2.2)) + (hash12(gl_FragCoord.xy + 0.5) - 0.5) / 255.0;
  outColor = vec4(col, 1.0);
}`;
