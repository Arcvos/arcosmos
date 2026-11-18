/*
 * Shaders for object portraits (WebGL2). Positions are in canvas heights, with the origin
 * at the canvas center and y up. Colors are linear until the final tone map.
 *
 * STAR draws one star or a pair: a rotating sphere with boiling granulation (cellular
 * noise), limb darkening and a corona; cloud bands instead for a brown dwarf; starspots
 * and flares with a rising loop for an active star. PULSAR draws a neutron star with its
 * dipole field lines and, for a pulsar, two beams that flash as they sweep past.
 */

export const VERTEX = `#version 300 es
layout(location = 0) in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes;
// The area to center the picture in, in canvas pixels (y up): its center, and its height,
// the unit of every length here. The canvas less the panels over it, or all of it.
uniform vec3 uFrame;
uniform float uTime;
out vec4 outColor;

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}

float fbm(vec3 p) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise(p);
    p = p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum;
}

// Deep space behind the object: a faint purple haze and two layers of twinkling stars.
vec3 space(vec2 p, float seed) {
  float haze = fbm(vec3(p * 1.4, seed * 7.0));
  vec3 col = vec3(0.0035, 0.0035, 0.009) + vec3(0.022, 0.012, 0.05) * smoothstep(0.4, 0.85, haze);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 24.0 : 46.0;
    vec2 g = p * scale + seed * 91.0;
    vec2 id = floor(g);
    float h = hash12(id + float(layer) * 37.0);
    if (h < 0.9) continue;
    vec2 offset = vec2(hash12(id + 3.1), hash12(id + 7.7)) - 0.5;
    float d = length(fract(g) - 0.5 - offset * 0.7);
    float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + h * 2.5) + h * 50.0);
    vec3 tint = mix(vec3(1.0, 0.85, 0.72), vec3(0.75, 0.85, 1.0), hash12(id + 9.0));
    col += smoothstep(0.11, 0.0, d) * twinkle * (layer == 0 ? 0.8 : 0.4) * tint;
  }
  return col;
}

vec3 finish(vec3 col) {
  // Tone mapped on the brightest channel, which keeps each color's hue and saturation;
  // mapping channels one by one washes a red star out to tan.
  float peak = max(max(col.r, col.g), col.b);
  col *= (1.0 - exp(-peak * 1.3)) / max(peak, 1e-5);
  col = pow(col, vec3(1.0 / 2.2));
  // A little noise, so the glow's gradients don't band.
  return col + (hash12(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
}
`;

export const STAR_FRAGMENT = `${COMMON}
uniform int uCount;
uniform int uFront;
uniform vec2 uCenter[2];
uniform float uRadius[2];
uniform vec3 uColor[2];
uniform float uGran[2];   // granulation cells per unit of sphere; 0 for cloud bands
uniform float uSpin[2];   // radians per second
uniform float uGlow[2];
uniform float uWind[2];   // turbulence in the corona: a Wolf-Rayet star's wind
uniform float uFlares[2];
uniform float uSpots[2];
uniform float uSeed[2];

// Cellular noise with drifting feature points: distances to the nearest two.
vec2 cells(vec3 p, float t) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 h = hash33(i + g);
    vec3 o = 0.5 + 0.42 * sin(t + 6.2831 * h);
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return vec2(d1, d2);
}

struct Star { vec3 surface; float cover; vec3 light; };

Star shade(vec2 p, vec2 c, float R, vec3 col, float gran, float spin, float glow, float wind,
           float flares, float spots, float seed) {
  Star s;
  float px = 1.0 / uFrame.z;
  vec2 q = (p - c) / R;
  float d = length(q);
  s.cover = 1.0 - smoothstep(1.0 - 1.5 * px / R, 1.0, d);

  // The sphere, its spin axis tipped toward the viewer, turning.
  float z = sqrt(max(1.0 - d * d, 0.0));
  vec3 n = vec3(q, z);
  float tilt = 0.3 + 0.25 * seed;
  n = vec3(n.x, n.y * cos(tilt) - n.z * sin(tilt), n.y * sin(tilt) + n.z * cos(tilt));
  float a = uTime * spin + seed * 6.2831;
  vec3 sp = vec3(n.x * cos(a) + n.z * sin(a), n.y, -n.x * sin(a) + n.z * cos(a));

  // Surface detail fades out on a star too small on screen to show it.
  float detail = smoothstep(18.0, 60.0, R * uFrame.z);
  float b;
  if (gran > 0.0) {
    // Granules: bright upwelling centers and soft dark lanes, with the cells warped by
    // noise so they read as boiling plasma rather than a mosaic.
    vec3 g = sp * gran + seed * 17.0;
    vec3 warp = vec3(fbm(g * 0.5 + 3.1), fbm(g * 0.5 + 7.7), fbm(g * 0.5 + 1.3)) - 0.5;
    vec2 w = cells(g + warp * 1.1, uTime * 0.3);
    float granule = 1.0 - smoothstep(0.0, 0.95, w.x);
    float lanes = smoothstep(0.0, 0.32, w.y - w.x);
    float mottle = fbm(sp * gran * 0.2 + vec3(seed * 9.0, 0.0, uTime * 0.02));
    // Cells only a few pixels wide read as cracks, so their edges fade into soft mottling.
    float crisp = smoothstep(7.0, 24.0, R * uFrame.z / gran);
    float cellular = 0.72 + 0.22 * granule + 0.14 * lanes;
    float soft = 0.72 + 0.36 * fbm(g * 1.3 + vec3(0.0, 0.0, uTime * 0.06));
    b = mix(soft, cellular, crisp) * (0.84 + 0.32 * mottle);
  } else {
    // Cloud bands, bent by turbulence, as on a brown dwarf.
    float turb = fbm(sp * 3.0 + vec3(seed * 5.0, 0.0, uTime * 0.03));
    float band = sin((sp.y + 0.14 * turb) * 15.0 + seed * 4.0);
    b = 0.8 + 0.14 * band + 0.3 * (turb - 0.5);
  }
  b = mix(1.0, b, detail);
  if (spots > 0.0) {
    float f = fbm(sp * 2.6 + vec3(seed * 11.0, 3.0, 0.0));
    b *= 1.0 - spots * (0.22 * smoothstep(0.56, 0.6, f) + 0.3 * smoothstep(0.62, 0.66, f));
  }
  // Limb darkening; the cooler limb is a deeper shade of the star's own color.
  float limb = 1.0 - 0.6 * (1.0 - z);
  vec3 tint = mix(pow(col, vec3(1.8)), col, smoothstep(0.0, 0.7, z));
  // A star too small to show a disk is drawn as the brightest point in its glow.
  float point = 1.0 - smoothstep(10.0, 40.0, R * uFrame.z);
  s.surface = tint * b * limb * 1.2 * (1.0 + 2.5 * point);

  // Corona: a tight glow and a wider one broken into streamers, in canvas heights so a
  // tiny white dwarf still glows.
  float e = max(length(p - c) - R, 0.0);
  float angle = atan(q.y, q.x);
  vec3 around = vec3(cos(angle) * 1.7, sin(angle) * 1.7, uTime * 0.05 + seed * 7.0);
  // A wind streams outward; its pattern stays coarse, as fine rings far out read as stripes.
  float flow = e * (2.0 + wind) - uTime * 0.12 * wind;
  float streamers = 0.55 + (0.7 + 0.6 * wind) * fbm(around + vec3(flow, 0.0, 0.0));
  float g = 0.85 * exp(-e / (0.018 + 0.08 * R))
    + 0.35 * streamers * exp(-e / (0.07 + 0.28 * R + 0.15 * wind))
    + 0.05 * exp(-e / 0.5);
  vec3 light = col * g * glow;

  // Spikes from the telescope's optics, on a star too small to show a disk.
  if (point > 0.0) {
    vec2 r = p - c;
    float spikes = exp(-abs(r.x) / (1.6 * px)) * exp(-abs(r.y) / 0.16)
      + exp(-abs(r.y) / (1.6 * px)) * exp(-abs(r.x) / 0.16);
    light += col * spikes * 0.6 * point * glow;
  }

  // A flare every few seconds: a bright kernel near the limb, a loop rising above it, and
  // the whole star briefly brighter.
  if (flares > 0.0) {
    float period = 6.5;
    float t = uTime + seed * 40.0;
    float cycle = floor(t / period);
    float phase = fract(t / period);
    float side = 6.2831 * hash11(cycle * 7.13 + seed * 13.0);
    vec2 dir = vec2(cos(side), sin(side));
    vec2 foot = c + dir * R * 0.94;
    float burst = smoothstep(0.0, 0.02, phase) * exp(-max(phase - 0.02, 0.0) * 8.0);
    vec3 hot = mix(col, vec3(0.92, 0.9, 1.0), 0.75);
    s.surface += hot * burst * 3.0 * exp(-length(p - foot) / (R * 0.06)) * flares;
    vec2 loopCenter = c + dir * R;
    float loopRadius = R * (0.08 + 0.08 * phase);
    float ring = abs(length(p - loopCenter) - loopRadius);
    float above = smoothstep(1.0, 1.03, length(p - c) / R);
    float loop = exp(-ring / (R * 0.012 + px)) * above;
    light += hot * flares * ((burst * 1.8 + 0.4 * exp(-phase * 4.0)) * loop
      + burst * 0.7 * exp(-length(p - foot) / (R * 0.3)));
    light *= 1.0 + 0.6 * burst * flares;
  }
  s.light = light * (1.0 - s.cover);
  return s;
}

Star starAt(int i, vec2 p) {
  return shade(p, uCenter[i], uRadius[i], uColor[i], uGran[i], uSpin[i], uGlow[i], uWind[i],
               uFlares[i], uSpots[i], uSeed[i]);
}

void main() {
  vec2 p = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  vec3 col = space(p, uSeed[0]);
  if (uCount == 1) {
    Star s = starAt(0, p);
    col = mix(col, s.surface, s.cover) + s.light;
  } else {
    Star front = starAt(uFront, p);
    Star back = starAt(1 - uFront, p);
    col = mix(col, back.surface, back.cover) + back.light * (1.0 - front.cover);
    col = mix(col, front.surface, front.cover) + front.light;
  }
  outColor = vec4(finish(col), 1.0);
}
`;

export const PULSAR_FRAGMENT = `${COMMON}
uniform vec3 uMag;      // the magnetic axis: x right, y up, z toward the viewer
uniform float uPulsar;  // 1 draws the beams
uniform float uSeed;

void main() {
  vec2 p = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  float px = 1.0 / uFrame.z;
  vec3 col = space(p, uSeed);
  vec3 hot = vec3(0.72, 0.84, 1.0);
  const float R = 0.028;
  float d = length(p);

  // The magnetic axis on screen, and how much of it faces the viewer.
  float reach = length(uMag.xy);
  vec2 axis = reach > 1e-4 ? uMag.xy / reach : vec2(0.0, 1.0);
  float along = dot(p, axis);
  float across = axis.x * p.y - axis.y * p.x;

  // Dipole field lines, r = L sin^2(theta) from the magnetic axis, foreshortened with it.
  vec2 f = vec2(along / max(reach, 0.3), across);
  float r = length(f);
  float s = abs(f.y) / max(r, 1e-5);
  float lines = 0.0;
  for (int k = 0; k < 4; k++) {
    float L = 0.08 + 0.07 * float(k);
    lines += exp(-abs(r - L * s * s) / (0.002 + 0.006 * r)) * (0.6 - 0.1 * float(k));
  }
  col += vec3(0.4, 0.45, 1.0) * lines * 0.3 * smoothstep(R, R * 2.5, d);

  // Two beams from the magnetic poles, and a flash as one sweeps across the viewer.
  float flash = 0.0;
  if (uPulsar > 0.5) {
    for (int k = 0; k < 2; k++) {
      float t = k == 0 ? along : -along;
      if (t <= 0.0) continue;
      float beam = exp(-abs(across) / (0.004 + t * 0.07)) * exp(-t * 1.1)
        * smoothstep(R * 0.8, R * 2.5, t);
      col += vec3(0.6, 0.72, 1.0) * beam * 1.5 * reach;
    }
    flash = smoothstep(0.9, 0.995, abs(uMag.z));
  }

  float e = max(d - R, 0.0);
  float halo = 0.9 * exp(-e / 0.02) + 0.25 * exp(-e / 0.11);
  col += hot * halo * (1.0 + flash * 4.0);
  col += hot * flash * 0.9 * exp(-d / 0.22);
  float spikes = exp(-abs(p.x) / (1.6 * px)) * exp(-abs(p.y) / 0.2)
    + exp(-abs(p.y) / (1.6 * px)) * exp(-abs(p.x) / 0.2);
  col += hot * spikes * 0.35 * (1.0 + flash * 3.0);
  col = mix(col, hot * 2.0, 1.0 - smoothstep(R - 1.5 * px, R, d));
  outColor = vec4(finish(col), 1.0);
}
`;
