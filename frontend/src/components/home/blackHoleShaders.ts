/*
 * Shaders for the hero black hole (WebGL2).
 *
 * Units are Schwarzschild radii (rs = 1). Light paths around a non-spinning black hole are
 * traced with the standard trick for null geodesics: integrating
 *   x'' = -1.5 h^2 x / r^5,  where h = |x cross x'| is conserved,
 * which bends rays exactly as the Schwarzschild metric does. Rays that cross the thin
 * accretion disk (y = 0) between R_IN and R_OUT record where they hit it.
 *
 * Because the camera and hole never move, those paths are fixed. TRACE runs once per resize
 * and stores, per pixel, the first two disk hits, the sky direction of rays that escape,
 * and a static glow image. SHADE runs every frame and only colors the rotating disk.
 */

export const VERTEX = `#version 300 es
layout(location = 0) in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const COMMON = `
const float R_IN = 3.0;   // innermost stable circular orbit, 3 rs
const float R_OUT = 18.0;

// Static radial brightness of the disk: bright inner edge fading out to R_OUT.
float emission(float r) {
  return 2.2 * pow(R_IN / r, 2.0) * smoothstep(R_IN, R_IN * 1.06, r) * smoothstep(R_OUT, R_OUT * 0.4, r);
}

// Relative temperature of the disk material (1 at the inner edge).
float temperature(float r) { return pow(R_IN / r, 0.55); }

// Redshift of a circular orbit with no Doppler term: gravity plus time dilation.
float gravityShift(float r) { return sqrt(max(1.0 - 1.5 / r, 0.0)); }

// Observed shift, blending in Doppler beaming by 'doppler' and normalized so the typical
// inner disk is 1. Interstellar drops most of the redshift dimming for the same reason.
float observedShift(float r, float g, float doppler) {
  return mix(gravityShift(r), g, doppler) / 0.75;
}

// Observed color for a shifted temperature: deep orange, through amber, to warm and blue-white.
vec3 diskColor(float t) {
  vec3 c = mix(vec3(0.75, 0.18, 0.04), vec3(1.0, 0.52, 0.18), smoothstep(0.25, 0.7, t));
  c = mix(c, vec3(1.0, 0.86, 0.66), smoothstep(0.7, 1.05, t));
  return mix(c, vec3(0.86, 0.91, 1.0), smoothstep(1.25, 1.8, t));
}`;

export const TRACE_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uCenter;   // hole center, in canvas heights from the canvas center, y up
uniform float uScale;   // apparent shadow radius, in canvas heights
uniform float uDoppler; // 0 = Interstellar's symmetric disk, 1 = full relativistic beaming
layout(location = 0) out vec4 oNear;  // first disk hit: r, phi, redshift g, hit flag
layout(location = 1) out vec4 oFar;   // second disk hit (the image bent over and under the hole)
layout(location = 2) out vec4 oSky;   // escape direction (zero if captured)
layout(location = 3) out vec4 oGlow;  // static disk brightness, blurred later for bloom
${COMMON}
const float CAM_DIST = 28.0;
const float CAM_ELEV = 0.09;  // camera about 5 degrees above the disk plane
const float ROLL = -0.06;
const float B_CRIT = 2.598;    // critical impact parameter, 3 sqrt(3) / 2 rs

vec3 accel(vec3 x, float h2) {
  float r2 = dot(x, x);
  return -1.5 * h2 * x / (r2 * r2 * sqrt(r2));
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = gl_FragCoord.xy / uRes.y - vec2(aspect * 0.5, 0.5) - uCenter;
  p = mat2(cos(ROLL), sin(ROLL), -sin(ROLL), cos(ROLL)) * p;
  vec2 ang = p / uScale * (B_CRIT / CAM_DIST);

  vec3 pos = CAM_DIST * vec3(0.0, sin(CAM_ELEV), -cos(CAM_ELEV));
  vec3 fwd = normalize(-pos);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 vel = normalize(fwd + ang.x * right + ang.y * up);

  vec3 h = cross(pos, vel);
  float h2 = dot(h, h);
  float lz = -h.y;  // photon angular momentum about the disk axis (rays are traced backward)

  vec4 near = vec4(0.0), far = vec4(0.0);
  vec3 sky = vec3(0.0), glow = vec3(0.0);
  float transmit = 1.0;
  int hits = 0;
  vec3 acc = accel(pos, h2);

  for (int i = 0; i < 420; i++) {
    float r = length(pos);
    if (r < 1.0) break;
    if (r > 64.0 && dot(pos, vel) > 0.0) { sky = normalize(vel); break; }
    float dt = clamp(0.07 * (r - 0.95), 0.015, 1.5);
    // Velocity Verlet.
    vec3 npos = pos + vel * dt + 0.5 * acc * dt * dt;
    vec3 nacc = accel(npos, h2);
    vec3 nvel = vel + 0.5 * (acc + nacc) * dt;

    if (pos.y * npos.y < 0.0) {
      vec3 c = mix(pos, npos, pos.y / (pos.y - npos.y));
      float rc = length(c.xz);
      if (rc > R_IN && rc < R_OUT) {
        // Redshift of light from gas on a circular orbit, rotating toward +phi.
        float om = sqrt(0.5 / (rc * rc * rc));
        float ut = 1.0 / sqrt(max(1.0 - 1.5 / rc, 1e-4));
        float g = 1.0 / (ut * (1.0 + om * lz));
        float gm = observedShift(rc, g, uDoppler);
        float intensity = emission(rc) * pow(gm, 3.0);
        vec4 hit = vec4(rc, atan(c.z, c.x), g, 1.0);
        if (hits == 0) near = hit;
        else if (hits == 1) far = hit;
        glow += transmit * diskColor(gm * temperature(rc)) * intensity;
        transmit *= 1.0 - clamp(intensity * 1.5, 0.0, 1.0);
        hits++;
      }
    }
    pos = npos;
    vel = nvel;
    acc = nacc;
  }

  oNear = near;
  oFar = far;
  oSky = vec4(sky, 0.0);
  oGlow = vec4(glow, 1.0);
}`;

export const SHADE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform sampler2D uSky;
uniform sampler2D uGlow;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uScale;
uniform float uTime;
uniform float uDoppler;
uniform float uBloomLod;  // mip level offset that keeps the bloom one size on screen
out vec4 outColor;
${COMMON}
const float SPIN = 2.4;    // speed-up of the Keplerian rotation, so the disk visibly turns
const float CYCLE = 20.0;  // seconds per noise layer; two offset layers keep shear bounded
const vec3 VOID = vec3(5.0, 6.0, 12.0) / 255.0;  // --color-void in styles.css (#05060c)

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 3.7; a *= 0.5; }
  return v;
}

// Color and opacity of the disk at a stored hit, with turbulence carried round by rotation.
vec4 shade(vec4 hit) {
  if (hit.w < 0.5) return vec4(0.0);
  float r = hit.x;
  float g = observedShift(r, hit.z, uDoppler);
  float om = sqrt(0.5 / (r * r * r)) * SPIN;
  float n = 0.0;
  for (int k = 0; k < 2; k++) {
    float phase = fract(uTime / CYCLE + float(k) * 0.5);
    float a = hit.y - om * phase * CYCLE + float(k) * 1.7;
    vec2 ring = vec2(cos(a), sin(a));
    float clumps = fbm(vec3(ring * 1.6, r * 1.1));
    float streaks = fbm(vec3(ring * 3.0, r * 9.0));
    n += (1.0 - abs(2.0 * phase - 1.0)) * (0.55 * clumps + 0.45 * streaks);
  }
  float intensity = emission(r) * pow(g, 3.0) * (0.25 + 1.6 * n * n);
  return vec4(diskColor(g * temperature(r)) * intensity, clamp(intensity * 1.5, 0.0, 1.0));
}

vec3 sky(vec3 d) {
  if (dot(d, d) < 0.5) return vec3(0.0);
  float lon = atan(d.z, d.x) + uTime * 0.004;  // stars drift slowly behind the lens
  float lat = asin(clamp(d.y, -1.0, 1.0));
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float density = layer == 0 ? 55.0 : 120.0;
    vec2 cell = vec2(lon, lat) * density;
    vec2 id = floor(cell);
    vec2 f = fract(cell) - 0.5;
    float seed = hash(vec3(id, float(layer)));
    vec2 offset = vec2(hash(vec3(id, 2.0 + float(layer))), hash(vec3(id, 5.0 + float(layer)))) - 0.5;
    float star = smoothstep(0.13, 0.0, length(f - offset * 0.7)) * step(0.86, seed);
    float twinkle = 0.6 + 0.4 * sin(uTime * 1.3 + seed * 60.0);
    col += star * twinkle * (layer == 0 ? 1.0 : 0.5) * mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), hash(vec3(id, 9.0)));
  }
  return col;
}

// Photon ring: light that orbits the hole before escaping piles up just outside the shadow's
// edge (apparent radius ~0.99 of uScale for this camera). It is thinner than a pixel, so it is
// drawn analytically with a width of at least about one pixel to stay smooth at any size.
float photonRing() {
  float aspect = uRes.x / uRes.y;
  vec2 p = gl_FragCoord.xy / uRes.y - vec2(aspect * 0.5, 0.5) - uCenter;
  float len = max(length(p), 1e-5);
  float width = max(0.012, 0.8 / (uScale * uRes.y));
  float approaching = 1.0 - 0.8 * uDoppler * p.x / len;  // brighter on the left, like the disk
  return exp(-pow((len / uScale - 0.99) / width, 2.0)) * (0.012 / width) * approaching;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 s = texelFetch(uSky, px, 0);
  vec3 col = sky(s.xyz);
  vec4 far = shade(texelFetch(uFar, px, 0));
  vec4 near = shade(texelFetch(uNear, px, 0));
  col = far.rgb + col * (1.0 - far.a);
  col += vec3(1.0, 0.88, 0.7) * photonRing() * 0.8;
  col = near.rgb + col * (1.0 - near.a);
  vec3 bloom = textureLod(uGlow, uv, 3.0 + uBloomLod).rgb * 0.2
    + textureLod(uGlow, uv, 5.0 + uBloomLod).rgb * 0.25
    + textureLod(uGlow, uv, 7.0 + uBloomLod).rgb * 0.25;
  col += bloom * 0.9;
  col = 1.0 - exp(-col * 1.5);  // filmic exposure: the bright inner disk saturates to warm white
  // Light film grain, faded out in empty sky so the background stays an even black.
  float lit = smoothstep(0.0, 0.08, max(col.r, max(col.g, col.b)));
  col += (hash(vec3(gl_FragCoord.xy, fract(uTime) * 61.0)) - 0.5) * 0.02 * lit;
  // Empty sky is the page's black, so the hero meets the sections around it without a seam.
  col = VOID + col * (1.0 - VOID);
  outColor = vec4(col, 1.0);
}`;
