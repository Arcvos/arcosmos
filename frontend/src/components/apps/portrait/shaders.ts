/*
 * Shaders for object portraits (WebGL2). Positions are in canvas heights, with the origin
 * at the canvas center and y up. Colors are linear until the final tone map.
 *
 * STAR draws one star or a pair: a rotating sphere whose surface burns with turbulent
 * convection (photosphere): where its largest cells well up the gas burns in ragged regions
 * of sparks and veins, and where they sink it is quiet and deeper in color. Burning gas
 * fills each color channel in turn and burns through yellow toward white, as an exposure
 * would (plasma). Then a darker limb, flames licking up from it and a corona; cloud bands
 * instead for a brown dwarf; starspots and flares with a rising loop for an active star.
 * In the size comparison
 * either may be a planet instead (uWorld): a lit sphere of rock, haze or bands, which the
 * page calls illustrative. chainFragment draws the same bodies, any number of them, in a row
 * (the scale instrument). PULSAR draws a neutron star with its dipole field lines and, for
 * a pulsar, two beams that flash as they sweep past. Behind each is the sky (space): black,
 * with stars as points of light, the one thing here measured in pixels rather than the frame.
 *
 * Noise comes from a small texture of random values (renderer.ts), one fetch per octave,
 * so the detail costs far less than hashing every lattice point would.
 */

export const VERTEX = `#version 300 es
layout(location = 0) in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

/** Texels along each side of the noise texture: the noise repeats every this many units. */
export const NOISE_SIZE = 32;
/**
 * The noise's variance (noise4): random bytes, eased and blended between eight texels.
 * Measured over two million points, 0.0342; a single texel's would be 1/12.
 */
const NOISE_VARIANCE = 0.0342;

/*
 * The sky behind every portrait, comparison and chain (space, in COMMON): black, with its stars
 * drawn as the Gaia viewer draws its field (gaia/starlayer/psf.ts), each a point of light spread
 * by a Moffat profile. A faint star is a crisp point a pixel across; a bright one saturates to a
 * white core inside a glow in its color. Unlike Gaia's they're no record's: the sky is
 * decoration, kept dimmer than anything in front of it.
 */

/**
 * The profile's width at half its peak, and its shape (wings fall as r^-2β). The sky is laid
 * out in the pixels of the canvas a portrait rendered before its resolution followed the GPU
 * (uScale; resolution.ts, BASE_PIXELS), which the browser stretched over 1.3 to 2.4 of a large
 * screen's: so a sharper render draws the same stars, the same size, only more finely. Half
 * Gaia's 1.6: at 1.6 they looked out of focus, stretched. Each star also sits on a pixel's
 * center (skyLayer), so a faint one is one pixel with a dim edge, not a smear across four.
 * Measured at 2560 × 1380 on 2026-12-13, a star of middling brightness went from 4.2 screen
 * pixels wide at half its height to 2.7.
 */
const SKY_FWHM = 0.8;
const SKY_BETA = 2.5;
const SKY_ALPHA = SKY_FWHM / (2 * Math.sqrt(2 ** (1 / SKY_BETA) - 1));
/** The light at a star's center when its light, summed over every pixel, is 1. */
const SKY_NORM = (SKY_BETA - 1) / (Math.PI * SKY_ALPHA ** 2);

/**
 * The stars' glow colors, sRGB, coolest to hottest: Gaia's palette (gaia/starlayer/palette.ts),
 * with more of it warm, as most stars in a field are K and M giants and dwarfs. A star takes a
 * color between two neighbors, the share of each even.
 */
const SKY_TINTS: [number, number, number][] = [
  [255, 110, 50],
  [255, 145, 55],
  [255, 175, 70],
  [255, 210, 100],
  [255, 238, 190],
  [196, 216, 255],
  [120, 165, 255],
];

/**
 * The sky's layers, each a star in a share `often` of square cells `cell` canvas pixels wide,
 * its light, summed over its pixels, between `lo` and `hi`, most of them near `lo`: many faint
 * stars, fewer brighter, a few that saturate. About 2,000, 300 and 30 in a 1440 × 760 canvas.
 * `clump` is how far the sky's richness (skyDensity) moves that share, up or down, so the
 * faint stars gather in places as a real field's do; the bright ones, the nearest, don't.
 * Each star's light reaches its floor well inside 0.65 of its cell, which skyLayer relies on
 * (skyReach).
 */
export const SKY_LAYERS = [
  { cell: 15, often: 0.4, clump: 0.85, lo: 0.015, hi: 0.08 },
  { cell: 36, often: 0.35, clump: 0.6, lo: 0.08, hi: 1.2 },
  { cell: 110, often: 0.35, clump: 0, lo: 1.2, hi: 45 },
];

/** How bright the sky's brightest light is, linear, against a star's surface of about 1. */
const SKY_GAIN = 0.8;

/**
 * A star bright enough to saturate gets four short spikes, as Gaia's luminous stars do
 * (gaia/starlayer/flare.ts): reaching this many times the radius it saturates within, at
 * this strength against its middle. They fade in as that radius grows from SKY_SPIKE_FROM
 * pixels to a pixel more, so a star that only just saturates has none. Only the few brightest
 * have them, at most 9 pixels long.
 */
const SKY_SPIKE_LENGTH = 5;
const SKY_SPIKE = 0.4;
const SKY_SPIKE_FROM = 0.5;

/** The faintest light that counts, linear: far below a step of 8 bits, even through gamma. */
const SKY_FLOOR = 1 / 4096;

/** How far from its center, canvas pixels, a sky star of `light` falls to `level`. */
function skyRadius(light: number, level: number) {
  const peak = light * SKY_NORM;
  return peak <= level ? 0 : SKY_ALPHA * Math.sqrt((peak / level) ** (1 / SKY_BETA) - 1);
}

/** How long a sky star's spikes are, canvas pixels: 0 where it has none. */
export function skySpikeLength(light: number) {
  const saturated = skyRadius(light, 1);
  return saturated > SKY_SPIKE_FROM ? saturated * SKY_SPIKE_LENGTH : 0;
}

/**
 * How far from its center, canvas pixels, a sky star of `light` shows: where its glow falls to
 * SKY_FLOOR, or its spikes end. A star is found only within 0.65 of its layer's cell, less
 * half a pixel (skyLayer), so this must stay inside that.
 */
export function skyReach(light: number) {
  return Math.max(skyRadius(light, SKY_FLOOR), skySpikeLength(light));
}

const glsl = (n: number) => n.toPrecision(8);
const linear = (c: number) => (c / 255) ** 2.2;

const SKY = `
const float SKY_A2 = ${glsl(SKY_ALPHA ** 2)};
const float SKY_NORM = ${glsl(SKY_NORM)};
const vec3 SKY_TINT[${SKY_TINTS.length}] = vec3[${SKY_TINTS.length}](${SKY_TINTS.map(
  (c) => `vec3(${c.map((v) => glsl(linear(v))).join(", ")})`,
).join(", ")});

// A star's light at squared distance d2, canvas pixels squared, as a share of its center's.
float skyPsf(float d2) {
  float t = 1.0 / (1.0 + d2 / SKY_A2);
  return t * t * sqrt(t);
}

// One of a bright star's spikes at a point \`along\` it and \`across\` it, pixels: brightest at
// the star, narrowing from \`base\` wide to a point at \`len\` (gaia/starlayer/shaders.ts, spike).
float skySpike(float along, float across, float len, float base) {
  float t = min(along / len, 1.0);
  float w = base * (1.0 - t) + 0.45;
  return pow(1.0 - t, 2.4) * exp(-(across * across) / (w * w));
}

// How rich the sky is at canvas pixel px, 0 to 1: a soft field of two octaves of the noise
// texture, its features some 500 pixels across. Read at an explicit level, as noiseLod is.
float skyDensity(vec2 px, float seed) {
  vec3 q = vec3(px / 480.0, seed * 11.0);
  float n = 0.0;
  for (int k = 0; k < 2; k++) {
    vec3 i = floor(q), f = fract(q);
    vec4 v = textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${NOISE_SIZE.toFixed(1)}, 0.0);
    n += k == 0 ? 0.65 * v.x : 0.35 * v.y;
    q = q * 2.3 + 5.0;
  }
  return smoothstep(0.25, 0.75, n);
}

// One layer's light at canvas pixel px (SKY_LAYERS), its cells shifted by \`shift\` cells. A
// star sits at least 0.15 of a cell in from its cell's edges, less the half pixel it moves to a
// pixel's center, so the four cells nearest a pixel hold every star within 0.65 of a cell less
// that half pixel.
vec3 skyLayer(vec2 px, float seed, float shift, float cell, float often, float clump, float lo,
              float hi) {
  vec2 g = px / cell + shift;
  vec2 base = floor(g - 0.5);
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec2 id = base + vec2(float(k & 1), float(k >> 1));
    // A star in a share of cells that the sky's richness at the cell's middle moves between
    // these, read in canvas pixels so every layer gathers alike; read only when it decides.
    float h = hash12(id);
    if (h > often * (1.0 + clump)) continue;
    if (h > often * (1.0 - clump)) {
      float rich = skyDensity((id + 0.5 - shift) * cell, seed);
      if (h > often * (1.0 + clump * (2.0 * rich - 1.0))) continue;
    }
    // Its place, moved to the nearest pixel's center: the sky never moves, so nothing shimmers,
    // and a narrow profile lands whole in one pixel instead of splitting across its neighbors.
    vec2 at = id + 0.5 + (vec2(hash12(id + 3.1), hash12(id + 7.7)) - 0.5) * 0.7;
    vec2 d = px - (floor((at - shift) * cell) + 0.5);
    float d2 = dot(d, d);
    float light = lo * pow(hi / lo, pow(hash12(id + 5.3), 2.0));
    float t = hash12(id + 9.9) * ${(SKY_TINTS.length - 1).toFixed(1)};
    int i = int(t);
    vec3 glow = mix(SKY_TINT[i], SKY_TINT[i + 1], fract(t));
    // A little paler at its middle, as Gaia's are, the glow around it in its color; a bright
    // star's middle whitens as it saturates (space).
    vec3 tint = mix(mix(glow, vec3(1.0), 0.15), glow, smoothstep(1.0, 4.0, sqrt(d2)));
    float peak = light * SKY_NORM;
    sum += tint * peak * skyPsf(d2);
    // Where its middle saturates (peak past 1) over r pixels, short spikes along the screen's
    // axes (skySpikeLength).
    float r = peak > 1.0 ? sqrt(SKY_A2 * (pow(peak, ${glsl(1 / SKY_BETA)}) - 1.0)) : 0.0;
    if (r > ${glsl(SKY_SPIKE_FROM)}) {
      float len = r * ${SKY_SPIKE_LENGTH.toFixed(1)};
      float width = 0.55 + 0.16 * r;
      vec2 q = abs(d);
      sum += glow * (skySpike(q.x, q.y, len, width) + skySpike(q.y, q.x, len, width))
        * ${glsl(SKY_SPIKE)} * smoothstep(${glsl(SKY_SPIKE_FROM)}, ${glsl(SKY_SPIKE_FROM + 1)}, r);
    }
  }
  return sum;
}

// The sky behind the object, at this pixel: black, with stars as points of light. Placed in
// canvas pixels, not in the frame, so it stays put while the picture moves over to make room
// for a panel; in the pixels of the canvas the look was set on (uScale), so a sharper render
// draws the same stars. No twinkle: there's no air in space.
vec3 space(float seed) {
  vec2 px = gl_FragCoord.xy / uScale;
  vec3 sum = ${SKY_LAYERS.map(
    (l, i) =>
      `skyLayer(px, seed, seed * ${(91 + 37 * i).toFixed(1)}, ${l.cell.toFixed(1)}, ${glsl(l.often)}, ${glsl(l.clump)}, ${glsl(l.lo)}, ${glsl(l.hi)})`,
  ).join("\n    + ")};
  // Each channel saturates on its own, as Gaia's field does: a bright star's core whitens,
  // and where its light thins, its glow keeps its color.
  return (1.0 - exp(-sum)) * ${glsl(SKY_GAIN)};
}
`;

const COMMON = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform vec2 uRes;
// The area to center the picture in, in canvas pixels (y up): its center, and its height,
// the unit of every length here. The canvas less the panels over it, or all of it.
uniform vec3 uFrame;
// Canvas pixels per pixel of the canvas a portrait rendered before its resolution followed the
// GPU (resolution.ts): 1 there, more on a screen it now draws sharper. A look chosen by size
// on screen (a star's surface, a point's spikes, the sky's stars) is set in those pixels, so
// rendering sharper changes how fine it's drawn, not what's drawn.
uniform float uScale;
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
// between texels hides the texture's linear filtering, which would show as creases. Read at
// the texture's only level, so it takes no derivatives, and ANGLE (Chrome and Edge on
// Windows) keeps the branches that read it instead of running them at every pixel.
vec4 noise4(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${NOISE_SIZE.toFixed(1)}, 0.0);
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

${SKY}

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
uniform float uConvect[${slots}]; // how strongly convection marks the surface, 0 to 1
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

// The photosphere's heat at a point of the turning sphere: the quiet gas below 1, where its
// color deepens, the burning gas above. Convection is turbulent, as fire is:
// - a flow as wide as the star's largest cells (gran across the sphere) bends everything,
//   drifting and curling;
// - where those cells well up (rise) the gas burns, in regions ragged at every scale; where
//   it sinks it is quiet, only mottled;
// - eddies, each octave half the last one's size and turning over faster, break the burning
//   gas into sparks, and their ridges, where an octave crosses its average, into veins;
// - the smallest eddies, weighted more, make it crackle: bright grains and dark pits down to
//   the finest the screen shows, so a sharper render shows finer fire, not a blur of it.
// Burning gas brightens exponentially with the eddies, as a flame does, so its hottest
// sparks burn through to white. A supergiant's few cells gather its burning gas into
// regions with wide quiet stretches between them, at a strong contrast; a dwarf's many
// smaller ones spread it, more of it in veins, at a weaker one, as its convection has.
// \`px\` is screen pixels per unit of the sphere here.
float photosphere(vec3 sp, float gran, float seed, float px) {
  float t = uTime;
  float dwarf = smoothstep(3.0, 8.0, gran);
  vec3 o = sp * gran + seed * 17.0;
  vec3 flow = (noise4(o * 0.55 + vec3(0.0, 0.0, t * 0.035)).xyz - 0.5) * 0.7;
  flow += (noise4((o + flow) * 1.3 + vec3(t * 0.06, 3.0, 0.0)).xyz - 0.5) * 0.3;
  vec3 p = o + flow;
  float rise = 0.65 * noise(p) + 0.35 * noise(TURN * p * 2.1 + vec3(5.0, t * 0.04, 0.0));

  // The eddies, as departures from the average, each faded out before it shrinks to a pixel
  // or two, so the surface never shimmers. They follow only part of the flow: all of it
  // stretched them into streaks. A sharper render (uScale) shows smaller ones.
  float eddies = 0.0, fine = 0.0, veins = 0.0, sparks = 0.0, amp = 0.5, spark = 0.0;
  // The variance the sharper render adds to \`fine\`, and the sparks', in noise variances.
  float added = 0.0, sparkle = 0.0;
  vec3 q = TURN * (o + 0.35 * flow) * 2.0;
  float size = px / (gran * 2.0);
  float speed = 0.04;
  for (int i = 0; i < 9; i++) {
    float shown = smoothstep(1.2, 3.0, size);
    if (shown <= 0.0) break;
    float n = noise(q + vec3(speed * t, -0.5 * speed * t, 0.0));
    float e = amp * (n - 0.5) * shown;
    eddies += e;
    if (i > 0) {
      fine += e;
      float base = smoothstep(1.2, 3.0, size / uScale);
      added += amp * amp * (shown * shown - base * base);
      float ridge = 1.0 - abs(2.0 * n - 1.0);
      ridge *= ridge * ridge;
      veins += amp * ridge * ridge * shown;
    }
    // The sparks: the smallest eddies again, fading more slowly with size than the eddies do,
    // so the burning gas crackles down to the finest grain drawn: bright grains, dark pits.
    if (i == 2) spark = amp;
    sparks += spark * (n - 0.5) * shown;
    sparkle += spark * spark * shown * shown;
    spark *= 0.88;
    q = TURN * q * 2.03 + 17.1;
    amp *= 0.74;
    size *= 0.5;
    speed = min(speed * 1.4, 0.3);
  }

  // How much of the gas here burns, the eddies deciding where, so a region's edge breaks
  // into scattered sparks; and its core, where the gas wells up most and burns brightest.
  float burns = smoothstep(0.47, 0.64, rise + 0.6 * eddies);
  float core = smoothstep(0.58, 0.78, rise);
  float quiet = mix(0.5, 0.6, dwarf) * exp(0.8 * eddies + 1.5 * fine);
  // Burning gas brightens as exp(k x) of eddies x, whose mean grows by exp(k^2 var / 2) with
  // their variance: so the sparks', and the finer eddies' a sharper render shows, are taken
  // back out, and they add grain without brightening the disk or paling its color.
  float k = mix(9.0, 6.0, dwarf), ks = mix(8.0, 5.0, dwarf);
  float spread = ${glsl(NOISE_VARIANCE / 2)} * (k * k * added + ks * ks * sparkle);
  float burning = mix(1.4, 0.9, dwarf) * exp(k * fine + ks * sparks - spread)
    * (0.8 + mix(1.8, 0.8, dwarf) * core);
  return mix(quiet, burning, burns) + mix(1.5, 3.0, dwarf) * veins * (0.25 + burns);
}

// The surface's light at a heat, as a camera exposed for the photosphere records it. Gas at
// heat 1 is \`rich\`, the star's color; cooler gas deepens toward the lanes' color. Hotter
// gas is so bright that each channel fills in turn, red first, so it burns through yellow
// toward white. Saturation only falls as the heat rises, so no paler band rims the burning
// regions. Every channel stays under 1.
vec3 plasma(vec3 rich, vec3 lanes, float heat) {
  vec3 c = mix(lanes, rich, smoothstep(0.25, 1.0, heat));
  return 1.0 - exp(-c * heat * 1.4);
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

Star shade(vec2 p, vec2 c, float R, vec3 col, vec3 lanes, float gran, float convect,
           float spin, float glow, float wind, float flares, float spots, float seed) {
  Star s;
  s.surface = vec3(0.0);
  float px = 1.0 / uFrame.z;
  float Rpx = R * uFrame.z;
  // Its radius in the pixels its look is set in (uScale).
  float Rlook = Rpx / uScale;
  // A star far larger than the frame, as when the size comparison zooms in on a smaller
  // star beside it, keeps its rim, glow and flames the size they'd be at a radius of half
  // the frame, so they don't flood the view. No portrait is that large: they're unchanged.
  float lim = min(1.0, 0.5 / R);
  vec2 q = (p - c) / R;
  float d = length(q);
  s.cover = 1.0 - smoothstep(1.0 - 1.5 * px / R, 1.0, d);
  // Surface detail fades out on a star too small on screen to show it.
  float detail = smoothstep(18.0, 60.0, Rlook);
  // A star too small to show a disk is drawn as the brightest point in its glow.
  float point = 1.0 - smoothstep(10.0, 40.0, Rlook);

  if (s.cover > 0.0) {
    // The sphere, its spin axis tipped toward the viewer, turning.
    float z = sqrt(max(1.0 - d * d, 0.0));
    vec3 n = vec3(q, z);
    float tilt = 0.3 + 0.25 * seed;
    n = vec3(n.x, n.y * cos(tilt) - n.z * sin(tilt), n.y * sin(tilt) + n.z * cos(tilt));
    float a = uTime * spin + seed * 6.2831;
    vec3 sp = vec3(n.x * cos(a) + n.z * sin(a), n.y, -n.x * sin(a) + n.z * cos(a));

    float rim = exp(-(1.0 - d) / max(0.04 * lim, 2.5 * px / R));
    float spotted = 1.0;
    if (spots > 0.0) {
      float f = fbm(sp * 2.6 + vec3(seed * 11.0, 3.0, 0.0));
      spotted = 1.0 - spots * (0.3 * smoothstep(0.56, 0.6, f) + 0.4 * smoothstep(0.62, 0.66, f));
    }
    if (gran > 0.0) {
      float marked = detail * convect;
      float heat = mix(1.0, photosphere(sp, gran, seed, Rpx * max(z, 0.3)), marked);
      // Gas at heat 1 is a deeper shade of the star's color the more convection marks it, as
      // the burning gas, paler, balances it: so the disk's mean color stays the star's.
      vec3 rich = pow(col, vec3(1.0 + 0.45 * marked));
      // The limb: toward it the surface is seen through higher, cooler gas, so it darkens
      // and deepens in color. At the very edge the corona's glow overlaps the disk.
      heat *= spotted * (0.4 + 0.6 * z);
      s.surface = plasma(rich, lanes, heat) * 1.45 + col * rim * 0.45;
    } else {
      // Cloud bands, bent by turbulence, as on a brown dwarf.
      float turb = fbm(sp * 3.0 + vec3(seed * 5.0, 0.0, uTime * 0.03));
      float band = sin((sp.y + 0.14 * turb) * 15.0 + seed * 4.0);
      float heat = mix(1.0, 0.85 + 0.2 * band + 0.45 * (turb - 0.5), detail) * spotted;
      heat *= 1.0 - 0.3 * (1.0 - z);
      heat += (0.3 * pow(1.0 - z, 2.0) + 1.1 * rim) * 0.3;
      s.surface = ramp(col, lanes, heat) * 1.35;
    }
    s.surface *= 1.0 + 2.5 * point;
  }

  // Corona: a tight halo and a wider one broken into streamers, in canvas heights so a
  // tiny white dwarf still glows. Even a supergiant's falls to black well inside the frame,
  // so the sky around it stays dark, not fogged by its light.
  float e = max(length(p - c) - R, 0.0);
  float Rg = R * lim;
  float angle = atan(q.y, q.x);
  vec3 around = vec3(cos(angle) * 1.7, sin(angle) * 1.7, uTime * 0.05 + seed * 7.0);
  // A wind streams outward; its pattern stays coarse, as fine rings far out read as stripes.
  float flow = e * (2.0 + wind) - uTime * 0.12 * wind;
  float streamers = 0.55 + (0.7 + 0.6 * wind) * fbm(around + vec3(flow, 0.0, 0.0));
  float g = 0.9 * exp(-e / (0.006 + 0.035 * Rg))
    + 0.3 * streamers * exp(-e / (0.02 + 0.06 * Rg + 0.1 * wind))
    + 0.012 * exp(-e / 0.14);
  // Farther out it fades faster still: through the tone map's gamma, even half a percent of
  // light reads as gray.
  float fade = e / (0.12 + 0.25 * Rg);
  g *= exp(-fade * fade);
  vec3 hot = mix(col, vec3(1.0), 0.12);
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
    float spikes = exp(-abs(r.x) / (1.6 * px * uScale)) * exp(-abs(r.y) / uSpike)
      + exp(-abs(r.y) / (1.6 * px * uScale)) * exp(-abs(r.x) / uSpike);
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
  float detail = smoothstep(8.0, 40.0, Rpx / uScale);
  float point = 1.0 - smoothstep(1.5, 5.0, Rpx / uScale);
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
  s.light += mid * exp(-length(p - c) / (1.2 * px * uScale)) * point * 0.9;
  s.light *= 1.0 - s.cover;
  return s;
}

Star starAt(int i, vec2 p) {
  if (uWorld[i] > 0.5) return world(i, p);
  return shade(p, uCenter[i], uRadius[i], uColor[i], uLanes[i], uGran[i], uConvect[i],
               uSpin[i], uGlow[i], uWind[i], uFlares[i], uSpots[i], uSeed[i]);
}
`;
}

export const STAR_FRAGMENT = `${COMMON}
${starBodies(2)}
uniform int uFront;

void main() {
  vec2 p = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  vec3 col;
  // The sky only where a body leaves some of it showing.
  if (uCount == 1) {
    Star s = starAt(0, p);
    col = s.cover < 1.0 ? space(uSeed[0]) : vec3(0.0);
    col = mix(col, s.surface, s.cover) + s.light;
  } else {
    Star front = starAt(uFront, p);
    Star back = starAt(1 - uFront, p);
    col = max(front.cover, back.cover) < 1.0 ? space(uSeed[0]) : vec3(0.0);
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
// How much of each body is drawn, 0 to 1: the row's others fade as one takes the Sun's place.
uniform float uAlpha[${slots}];
// How much of the sky behind is drawn, 0 to 1: across the gulf to a star, nothing else shows.
uniform float uSky;

void main() {
  vec2 p = (gl_FragCoord.xy - uFrame.xy) / uFrame.z;
  vec3 col = space(uSeed[0]) * uSky;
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
      int f = uOrder[j];
      open *= 1.0 - s[f].cover * uAlpha[f];
    }
    col = mix(col, s[i].surface, s[i].cover * uAlpha[i]) + s[i].light * open * uAlpha[i];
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
  vec3 col = space(uSeed);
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
  float spikes = exp(-abs(p.x) / (1.6 * px * uScale)) * exp(-abs(p.y) / 0.2)
    + exp(-abs(p.y) / (1.6 * px * uScale)) * exp(-abs(p.x) / 0.2);
  col += hot * spikes * 0.35 * (1.0 + flash * 3.0);
  col = mix(col, hot * 2.0, 1.0 - smoothstep(R - 1.5 * px, R, d));
  outColor = vec4(finish(col), 1.0);
}
`;
