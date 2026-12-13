/*
 * Shaders for object portraits (WebGL2). Positions are in canvas heights, with the origin
 * at the canvas center and y up. Colors are linear until the final tone map.
 *
 * STAR draws one star or a pair: a rotating sphere whose surface churns with convection
 * cells and fine filaments, shaded from deep to white-hot in the star's own color, with a
 * hot rim, flames licking up from the limb and a corona; cloud bands instead for a brown
 * dwarf; starspots and flares with a rising loop for an active star. In the size comparison
 * either may be a planet instead (uWorld): a lit sphere of rock, haze or bands, which the
 * page calls illustrative. chainFragment draws the same bodies, any number of them, in a row
 * (the scale instrument). PULSAR draws a neutron star with its dipole field lines and, for
 * a pulsar, two beams that flash as they sweep past.
 *
 * Noise comes from a small texture of random values (renderer.ts), one fetch per octave,
 * so the detail costs far less than hashing every lattice point would.
 */

export const VERTEX = `#version 300 es
layout(location = 0) in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

/** Texels along each side of the noise texture: the noise repeats every this many units. */
export const NOISE_SIZE = 32;

const COMMON = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform vec2 uRes;
// The area to center the picture in, in canvas pixels (y up): its center, and its height,
// the unit of every length here. The canvas less the panels over it, or all of it.
uniform vec3 uFrame;
uniform float uTime;
// Random values, four independent channels, repeating (renderer.ts).
uniform sampler3D uNoise;
out vec4 outColor;

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Value noise in [0, 1], four independent channels in one fetch. Easing the position
// between texels hides the texture's linear filtering, which would show as creases.
vec4 noise4(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  return texture(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${NOISE_SIZE.toFixed(1)});
}
float noise(vec3 p) { return noise4(p).x; }

// A rotation applied between octaves, so the texture's grid never lines up across them.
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

/**
 * The star shader's uniforms and functions, for `slots` bodies: everything but `main`, which
 * says how the bodies are layered. STAR_FRAGMENT has two; the scale instrument's chain
 * (chainFragment) has as many as it draws.
 */
function starBodies(slots: number) {
  const maps = Array.from({ length: slots }, (_, i) => `uniform sampler2D uMap${i};`).join("\n");
  // Sampler arrays take only constant indices, so the map is chosen by a chain of tests.
  const reads = Array.from({ length: slots }, (_, i) => `textureLod(uMap${i}, uv, lod).rgb`);
  const pick = reads
    .slice(0, -1)
    .reduceRight((rest, read, i) => `i == ${i} ? ${read} : ${rest}`, reads[slots - 1]);
  return `uniform int uCount;
uniform vec2 uCenter[${slots}];
uniform float uRadius[${slots}];
uniform vec3 uColor[${slots}];
uniform vec3 uLanes[${slots}];   // the color of the dark lanes between convection cells
uniform float uGran[${slots}];   // convection cells per unit of sphere; 0 for cloud bands
uniform float uGrain[${slots}];  // granules per unit of sphere, so each is a few pixels across
uniform float uSpin[${slots}];   // radians per second
uniform float uGlow[${slots}];
uniform float uWind[${slots}];   // turbulence in the corona: a Wolf-Rayet star's wind
uniform float uFlares[${slots}];
uniform float uSpots[${slots}];
uniform float uSeed[${slots}];
uniform float uSpike;     // how far a point-like star's diffraction spikes reach, in frame heights
// 0 for a star; a planet is 1 rocky, 2 Neptune-like, 3 a gas giant. A planet's colors are
// uColor (ground, haze or belts) and uLanes (highlands, clouds or zones).
uniform float uWorld[${slots}];
uniform vec3 uLight[${slots}];   // where a planet's light comes from: x right, y up, z toward the viewer
uniform float uFlat[${slots}];   // a planet's flattening, 1 - polar / equatorial radius
uniform vec3 uAir[${slots}];     // the glow of a planet's atmosphere; black for none
// A planet's global map (simple cylindrical, north up, east to the right), once loaded:
// uMapped is 1 then, uMapWidth its width in texels, uMapGain a brightness to draw it at.
${maps}
uniform float uMapped[${slots}];
uniform float uMapWidth[${slots}];
uniform float uMapGain[${slots}];

// The photosphere's heat at a point of the turning sphere, about 1 on average: large
// convection cells, brighter where hot gas wells up, under granulation in tangled threads,
// all carried by a slow flow so the surface churns. \`px\` is screen pixels per unit of the
// sphere here; an octave fades to its average before its features shrink to a pixel or
// two, so the surface never shimmers.
float photosphere(vec3 sp, float gran, float grain, float seed, float px) {
  float t = uTime;
  // A few huge cells on a supergiant, many on a dwarf.
  vec3 g = sp * gran + seed * 17.0;
  g += (noise4(g * 0.5 + vec3(0.0, 0.0, t * 0.03)).xyz - 0.5) * 0.8;
  float large = 0.6 * noise(g) + 0.4 * noise(TURN * g * 2.1 + 5.0);
  large = smoothstep(0.2, 0.8, large);

  // Granulation: several octaves summed, then pulled apart around their middle into hot
  // threads and cool pores.
  vec3 f = sp * grain + seed * 31.0;
  f += (noise4(f * 0.22 + vec3(t * 0.04, 0.0, 0.0)).xyz - 0.5) * 2.4;
  float sum = 0.0, amp = 0.5, total = 0.0, size = px / grain;
  for (int i = 0; i < 4; i++) {
    sum += amp * mix(0.5, noise(f + vec3(0.0, 0.0, t * 0.1)), smoothstep(1.5, 4.0, size));
    total += amp;
    f = TURN * f * 2.1 + 7.0;
    size /= 2.1;
    amp *= 0.6;
  }
  // Granules only a few pixels wide would turn to blocks at a hard edge, so theirs is soft.
  float edge = mix(0.4, 0.2, smoothstep(4.0, 10.0, px / grain));
  float threads = smoothstep(0.5 - edge, 0.5 + edge, sum / total);
  return (0.45 + 0.9 * large) * (0.35 + 1.3 * threads);
}

// The surface's color at a heat: toward the lanes' deeper color below 1, as cooler gas
// looks, and nearer white above. The shading is more in saturation than in brightness, so
// even the lanes glow.
vec3 ramp(vec3 col, vec3 lanes, float heat) {
  vec3 deep = lanes * 0.42;
  vec3 mid = pow(col, vec3(1.6));
  vec3 hot = mix(col, vec3(1.0), 0.55) * 2.0;
  return mix(mix(deep, mid, smoothstep(0.15, 1.1, heat)), hot, clamp(heat - 1.1, 0.0, 1.0));
}

struct Star { vec3 surface; float cover; vec3 light; };

Star shade(vec2 p, vec2 c, float R, vec3 col, vec3 lanes, float gran, float grain, float spin,
           float glow, float wind, float flares, float spots, float seed) {
  Star s;
  s.surface = vec3(0.0);
  float px = 1.0 / uFrame.z;
  float Rpx = R * uFrame.z;
  // A star far larger than the frame, as when the size comparison zooms in on a smaller
  // star beside it, keeps its rim, glow and flames the size they'd be at a radius of half
  // the frame, so they don't flood the view. No portrait is that large: they're unchanged.
  float lim = min(1.0, 0.5 / R);
  vec2 q = (p - c) / R;
  float d = length(q);
  s.cover = 1.0 - smoothstep(1.0 - 1.5 * px / R, 1.0, d);
  // Surface detail fades out on a star too small on screen to show it.
  float detail = smoothstep(18.0, 60.0, Rpx);
  // A star too small to show a disk is drawn as the brightest point in its glow.
  float point = 1.0 - smoothstep(10.0, 40.0, Rpx);

  if (s.cover > 0.0) {
    // The sphere, its spin axis tipped toward the viewer, turning.
    float z = sqrt(max(1.0 - d * d, 0.0));
    vec3 n = vec3(q, z);
    float tilt = 0.3 + 0.25 * seed;
    n = vec3(n.x, n.y * cos(tilt) - n.z * sin(tilt), n.y * sin(tilt) + n.z * cos(tilt));
    float a = uTime * spin + seed * 6.2831;
    vec3 sp = vec3(n.x * cos(a) + n.z * sin(a), n.y, -n.x * sin(a) + n.z * cos(a));

    float heat;
    if (gran > 0.0) {
      heat = photosphere(sp, gran, grain, seed, Rpx * max(z, 0.3));
    } else {
      // Cloud bands, bent by turbulence, as on a brown dwarf.
      float turb = fbm(sp * 3.0 + vec3(seed * 5.0, 0.0, uTime * 0.03));
      float band = sin((sp.y + 0.14 * turb) * 15.0 + seed * 4.0);
      heat = 0.85 + 0.2 * band + 0.45 * (turb - 0.5);
    }
    heat = mix(1.0, heat, detail);
    if (spots > 0.0) {
      float f = fbm(sp * 2.6 + vec3(seed * 11.0, 3.0, 0.0));
      heat *= 1.0 - spots * (0.3 * smoothstep(0.56, 0.6, f) + 0.4 * smoothstep(0.62, 0.66, f));
    }
    // The limb: the surface is seen through cooler gas toward it, then a hot rim at the
    // very edge, where the glow of the corona overlaps the disk.
    float rim = exp(-(1.0 - d) / max(0.04 * lim, 2.5 * px / R));
    heat *= 1.0 - 0.3 * (1.0 - z);
    heat += (0.3 * pow(1.0 - z, 2.0) + 1.1 * rim) * (gran > 0.0 ? 1.0 : 0.3);
    s.surface = ramp(col, lanes, heat) * 1.35 * (1.0 + 2.5 * point);
  }

  // Corona: a tight halo and a wider one broken into streamers, in canvas heights so a
  // tiny white dwarf still glows.
  float e = max(length(p - c) - R, 0.0);
  float Rg = R * lim;
  float angle = atan(q.y, q.x);
  vec3 around = vec3(cos(angle) * 1.7, sin(angle) * 1.7, uTime * 0.05 + seed * 7.0);
  // A wind streams outward; its pattern stays coarse, as fine rings far out read as stripes.
  float flow = e * (2.0 + wind) - uTime * 0.12 * wind;
  float streamers = 0.55 + (0.7 + 0.6 * wind) * fbm(around + vec3(flow, 0.0, 0.0));
  float g = 0.9 * exp(-e / (0.006 + 0.035 * Rg))
    + 0.3 * streamers * exp(-e / (0.025 + 0.1 * Rg + 0.12 * wind))
    + 0.02 * exp(-e / 0.3);
  vec3 hot = mix(col, vec3(1.0), 0.35);
  vec3 light = mix(col, hot, exp(-e / (0.02 * Rg + px))) * g * glow;

  // Flames: thin tongues of gas licking up from the limb and streaming outward, taller
  // where the limb is busiest, bending as they rise. The angle is read as a direction, so
  // the pattern has no seam. Heights are in radii, scaled by lim for a huge star.
  float h = max(d - 1.0, 0.0) / lim;
  if (gran > 0.0 && h < 0.2) {
    vec2 dir = q / max(d, 1e-5);
    float busy = noise(vec3(dir * 2.5, uTime * 0.04 + seed * 3.0));
    float reach = 0.012 + 0.05 * busy * busy + 1.5 * px / Rg;
    float bend = noise(vec3(dir * 6.0, h * 12.0 - uTime * 0.2)) - 0.5;
    vec2 sway = vec2(-dir.y, dir.x) * bend * h * 3.0;
    vec3 fp = vec3((dir + sway) * 46.0 / lim, h * 14.0 - uTime * 0.45 + seed * 13.0);
    float tongue = 0.6 * noise(fp) + 0.4 * noise(TURN * fp * 2.3 + 4.0);
    float flame = smoothstep(0.45, 0.85, tongue + 0.2 - 0.5 * h / reach) * exp(-h / reach);
    light += hot * flame * 1.1 * glow * detail;
  }

  // Spikes from the telescope's optics, on a star too small to show a disk.
  if (point > 0.0) {
    vec2 r = p - c;
    float spikes = exp(-abs(r.x) / (1.6 * px)) * exp(-abs(r.y) / uSpike)
      + exp(-abs(r.y) / (1.6 * px)) * exp(-abs(r.x) / uSpike);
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
    vec3 white = mix(col, vec3(0.92, 0.9, 1.0), 0.75);
    s.surface += white * burst * 3.0 * exp(-length(p - foot) / (R * 0.06)) * flares;
    vec2 loopCenter = c + dir * R;
    float loopRadius = R * (0.08 + 0.08 * phase);
    float ring = abs(length(p - loopCenter) - loopRadius);
    float above = smoothstep(1.0, 1.03, length(p - c) / R);
    float loop = exp(-ring / (R * 0.012 + px)) * above;
    light += white * flares * ((burst * 1.8 + 0.4 * exp(-phase * 4.0)) * loop
      + burst * 0.7 * exp(-length(p - foot) / (R * 0.3)));
    light *= 1.0 + 0.6 * burst * flares;
  }
  s.light = light * (1.0 - s.cover);
  return s;
}

// Noise for planets, read at the texture's only level with textureLod. It needs no
// derivatives, so ANGLE (Chrome and Edge on Windows) doesn't flatten the branch a planet is
// drawn in, and a star's pixels never pay for it.
float noiseLod(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${NOISE_SIZE.toFixed(1)}, 0.0).x;
}
float fbmLod(vec3 p) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * noiseLod(p);
    p = TURN * p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

// Planet \`i\`'s map at \`uv\`, linear, read at mip level \`lod\` (explicit, as for the noise).
vec3 mapAt(int i, vec2 uv, float lod) {
  vec3 c = ${pick};
  return pow(c, vec3(2.2)) * uMapGain[i];
}

// Planet \`i\`, lit from uLight. With its map loaded (uMapped), its surface is the map.
// Otherwise it's drawn by kind (uWorld): ground and highlands for rock, deep haze with faint
// bands and bright clouds for a Neptune-like world, belts and zones bent by turbulence for a
// giant, standing in for what its radius suggests. A planet too small to show a disk is a
// point of reflected light. Its radius (uRadius) is equatorial, and uFlat its flattening:
// with its north pole tipped toward the viewer by \`tilt\`, its outline is an ellipse
// sqrt((c cos tilt)^2 + (a sin tilt)^2) tall for a wide. It turns as the planets do, its
// near side moving left to right.
Star world(int i, vec2 p) {
  vec2 c = uCenter[i];
  float R = uRadius[i];
  vec3 col = uColor[i], band = uLanes[i], air = uAir[i];
  float kind = uWorld[i], seed = uSeed[i];
  Star s;
  s.surface = vec3(0.0);
  s.light = vec3(0.0);
  float px = 1.0 / uFrame.z;
  float Rpx = R * uFrame.z;
  // As for a star: a planet far larger than the frame keeps the haze it'd have at half of it.
  float lim = min(1.0, 0.5 / R);
  float tilt = 0.2 + 0.2 * seed;
  float squash = length(vec2((1.0 - uFlat[i]) * cos(tilt), sin(tilt)));
  vec2 q = (p - c) / R;
  q.y /= squash;
  float d = length(q);
  s.cover = 1.0 - smoothstep(1.0 - 1.5 * px / R, 1.0, d);
  float detail = smoothstep(8.0, 40.0, Rpx);
  float point = 1.0 - smoothstep(1.5, 5.0, Rpx);
  vec3 L = normalize(uLight[i]);
  vec3 mid = mix(col, band, 0.5);
  bool atmosphere = max(max(air.r, air.g), air.b) > 0.0;

  if (s.cover > 0.0) {
    float z = sqrt(max(1.0 - d * d, 0.0));
    vec3 n = vec3(q, z);
    vec3 m = vec3(n.x, n.y * cos(tilt) + n.z * sin(tilt), -n.y * sin(tilt) + n.z * cos(tilt));
    float a = -uTime * uSpin[i] + seed * 6.2831;
    vec3 sp = vec3(m.x * cos(a) + m.z * sin(a), m.y, -m.x * sin(a) + m.z * cos(a));

    vec3 albedo;
    if (uMapped[i] > 0.5) {
      // Longitude east to the right of the map, latitude north at its top. The level: the
      // map's texels per screen pixel around the equator, more toward the limb.
      vec2 uv = vec2(0.5 + atan(sp.x, sp.z) / 6.2831853,
                     0.5 - asin(clamp(sp.y, -1.0, 1.0)) / 3.1415927);
      float lod = log2(max(uMapWidth[i] / (6.2831853 * Rpx * max(z, 0.2)), 1.0));
      albedo = mapAt(i, uv, lod);
    } else {
      float tone;
      if (kind > 2.5) {
        float turb = fbmLod(sp * vec3(2.2, 9.0, 2.2) + seed * 9.0);
        float lat = sp.y + 0.07 * (turb - 0.5);
        tone = 0.5 + 0.5 * sin(lat * 19.0 + seed * 5.0) * (0.55 + 0.45 * sin(lat * 6.0 + seed * 2.0));
        tone = mix(tone, turb, 0.3);
      } else if (kind > 1.5) {
        float turb = fbmLod(sp * vec3(2.5, 7.0, 2.5) + seed * 5.0);
        tone = 0.3 + 0.12 * sin((sp.y + 0.06 * turb) * 13.0 + seed * 3.0);
        tone += 0.7 * smoothstep(0.62, 0.76, fbmLod(sp * vec3(4.0, 9.0, 4.0) + seed * 21.0));
      } else {
        float h = fbmLod(sp * 2.4 + seed * 13.0);
        tone = 0.75 * smoothstep(0.36, 0.64, h) + 0.25 * noiseLod(sp * 16.0 + seed * 3.0);
      }
      albedo = mix(col, band, mix(0.5, clamp(tone, 0.0, 1.0), detail));
    }

    // Lit as a matte sphere. A thick atmosphere softens the terminator, and any atmosphere
    // brightens the lit limb with haze in its color.
    float sun = dot(n, L);
    float soft = kind > 1.5 ? 0.2 : 0.06;
    float lit = 0.85 * max(sun, 0.0) + 0.15 * smoothstep(-soft, soft, sun);
    vec3 haze = air * pow(1.0 - z, 2.5) * 0.45 * smoothstep(-0.2, 0.5, sun);
    s.surface = (albedo * (1.2 * lit + 0.012) + haze) * (1.0 + 1.5 * point);
  }

  // A thin glow of atmosphere around the lit limb, from the outline; none for bare rock.
  float e = max(d - 1.0, 0.0) * R;
  if (atmosphere) {
    vec2 dir = q / max(d, 1e-5);
    float side = smoothstep(-0.3, 0.6, dot(dir, normalize(L.xy)));
    s.light += air * exp(-e / (0.025 * R * lim + 1.5 * px)) * 0.3 * side;
  }
  s.light += mid * exp(-length(p - c) / (1.2 * px)) * point * 0.9;
  s.light *= 1.0 - s.cover;
  return s;
}

Star starAt(int i, vec2 p) {
  if (uWorld[i] > 0.5) return world(i, p);
  return shade(p, uCenter[i], uRadius[i], uColor[i], uLanes[i], uGran[i], uGrain[i], uSpin[i],
               uGlow[i], uWind[i], uFlares[i], uSpots[i], uSeed[i]);
}
`;
}

export const STAR_FRAGMENT = `${COMMON}
${starBodies(2)}
uniform int uFront;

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

/**
 * The scale instrument's chain: `slots` bodies in a row, each a star or a planet as in the
 * size comparison, layered back to front by uOrder, so a larger body's glow never washes
 * over a smaller one's disk. A body with no radius is off screen and skipped. With two
 * bodies it layers them as STAR_FRAGMENT does.
 */
export function chainFragment(slots: number) {
  return `${COMMON}
${starBodies(slots)}
uniform int uOrder[${slots}];

void main() {
  vec2 p = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  vec3 col = space(p, uSeed[0]);
  Star s[${slots}];
  for (int i = 0; i < ${slots}; i++) {
    s[i] = Star(vec3(0.0), 0.0, vec3(0.0));
    if (i < uCount && uRadius[i] > 0.0) s[i] = starAt(i, p);
  }
  for (int k = 0; k < ${slots}; k++) {
    if (k >= uCount) break;
    int i = uOrder[k];
    // What the bodies in front of it cover of its light.
    float open = 1.0;
    for (int j = k + 1; j < ${slots}; j++) {
      if (j >= uCount) break;
      open *= 1.0 - s[uOrder[j]].cover;
    }
    col = mix(col, s[i].surface, s[i].cover) + s[i].light * open;
  }
  outColor = vec4(finish(col), 1.0);
}
`;
}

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
