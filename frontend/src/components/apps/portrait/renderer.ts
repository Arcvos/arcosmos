// Draws a portrait into a canvas with WebGL2. Loaded only in the browser, when a portrait
// mounts, so none of it reaches the server bundle.
import { closeRadii, layoutAt } from "#/components/apps/sizes/layout";
import type { ChainView } from "#/components/apps/scale/chain";
import type { PlanetSpec, World } from "#/components/apps/sizes/planet";
import type { Insets } from "#/components/apps/viewport/insets";
import { fitCanvas, layoutSize, startRenderLoop } from "#/lib/canvas";
import type { Portrait, StarSpec } from "./portrait";
import { displayColor, type SizeClass } from "./spectral";
import { perfMode, perfReadings } from "./perf";
import {
  BASE_PIXELS,
  GPU_SHARE,
  ResolutionGovernor,
  gpuTimer,
  pixelRange,
  waitTimer,
  type PixelRange,
} from "./resolution";
import { NOISE_SIZE, PULSAR_FRAGMENT, STAR_FRAGMENT, VERTEX, chainFragment } from "./shaders";
import { HeldClock, Turning, starTurning } from "./turning";

/** Stars move slowly, so 30 frames per second looks smooth. */
const MAX_FPS = 30;
/** Turned by hand, a star follows the pointer, which at 30 looks like it's lagging. */
const GRIP_FPS = 60;
/**
 * The least radius a drag turns a star by, in CSS pixels. By its own, a white dwarf would
 * spin around at a touch.
 */
const GRIP_MIN = 80;

/** The part of the canvas to center the picture in, in canvas pixels from its top left. */
interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Scene {
  /**
   * Canvas size, canvas pixels per CSS pixel, the area to center in, and canvas pixels per
   * pixel of the canvas the shaders' looks are set on (uScale in shaders.ts).
   */
  resize: (width: number, height: number, pixelRatio: number, area: Area, scale: number) => void;
  draw: (time: number) => void;
  /** Turning the star by hand, in a scene that can be. */
  grip?: Grip;
}

/**
 * A drag that turns a star, in CSS pixels from the canvas's top left, y down. Times are
 * events' (timeStamp), ms.
 */
export interface Grip {
  /** Takes hold of the star nearest a place: it stops spinning. */
  grab: (x: number, y: number) => void;
  drag: (dx: number, dy: number, at: number) => void;
  /** Lets go: it glides on if it was flicked, then spins as before. Null lets go at rest. */
  release: (at: number | null) => void;
  /** Whether a star is held or still gliding. */
  moving: () => boolean;
}

/**
 * The grip on a scene's bodies. `frame` is the area the picture is centered in and canvas
 * pixels per CSS pixel; `pick` gives the body nearest a place, and its radius, both in the
 * picture's units (uFrame).
 */
function gripOn(
  turnings: Turning[],
  frame: () => { area: Area; ratio: number },
  pick: (x: number, y: number) => { turning: Turning; radius: number },
): Grip {
  let held: { turning: Turning; radius: number } | null = null;
  return {
    grab(x, y) {
      const { area, ratio } = frame();
      const { turning, radius } = pick(
        (x * ratio - area.x - area.width / 2) / area.height,
        -(y * ratio - area.y - area.height / 2) / area.height,
      );
      held?.turning.release(null);
      held = { turning, radius: Math.max((radius * area.height) / ratio, GRIP_MIN) };
      turning.grab();
    },
    drag(dx, dy, at) {
      held?.turning.drag(dx / held.radius, -dy / held.radius, at);
    },
    release(at) {
      held?.turning.release(at);
      held = null;
    },
    moving: () => turnings.some((t) => t.moving),
  };
}

/**
 * Puts the picture's center and unit length (uFrame in shaders.ts) on `area`, and sets the
 * pixels its looks are set in (uScale).
 */
function frameUniform(
  gl: WebGL2RenderingContext,
  uniform: (name: string) => WebGLUniformLocation | null,
  height: number,
  area: Area,
  scale: number,
) {
  gl.uniform3f(
    uniform("uFrame"),
    area.x + area.width / 2,
    height - area.y - area.height / 2,
    area.height,
  );
  gl.uniform1f(uniform("uScale"), scale);
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "Shader failed to compile");
  }
  return shader;
}

/**
 * The shaders' noise: random bytes in four channels, filtered and repeating, bound to
 * texture unit 0. A fixed seed, so a star looks the same on every visit. 128 KB.
 */
function noiseTexture(gl: WebGL2RenderingContext) {
  const data = new Uint8Array(NOISE_SIZE ** 3 * 4);
  let state = 0x2545f491;
  for (let i = 0; i < data.length; i++) {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    data[i] = state >>> 24;
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.RGBA8,
    NOISE_SIZE,
    NOISE_SIZE,
    NOISE_SIZE,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    data,
  );
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, wrap, gl.REPEAT);
  }
}

/** A program drawing one oversized triangle over the viewport, and its uniform lookup. */
function fullscreen(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "Shader program failed to link");
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  const cache = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  };
  noiseTexture(gl);
  gl.uniform1i(uniform("uNoise"), 0);
  return { uniform };
}

/** 0 for the coolest stars drawn, 1 for the hottest, on a log scale. */
function heat(kelvin: number) {
  const t = (Math.log10(kelvin) - Math.log10(2400)) / (Math.log10(40000) - Math.log10(2400));
  return Math.min(Math.max(t, 0), 1);
}

/**
 * Radius in canvas heights. The frame is 1 tall, so the largest, a hypergiant, still fits
 * with a margin; supergiants also read as giant by their few huge convection cells and wide
 * glow.
 */
const RADIUS: Record<SizeClass, number> = {
  white_dwarf: 0.05,
  brown_dwarf: 0.17,
  subdwarf: 0.16,
  dwarf: 0.22,
  subgiant: 0.25,
  giant: 0.31,
  bright_giant: 0.36,
  supergiant: 0.41,
  hypergiant: 0.445,
  wolf_rayet: 0.14,
};

/** Clear space kept between a star's edge and the frame's, in canvas heights. */
const MARGIN = 0.045;
/** Granulation cells: fine on a dwarf, a few huge ones on a supergiant; 0 draws cloud bands. */
const GRANULATION: Record<SizeClass, number> = {
  white_dwarf: 12,
  brown_dwarf: 0,
  subdwarf: 9,
  dwarf: 8,
  subgiant: 7,
  giant: 5,
  bright_giant: 4,
  supergiant: 2.6,
  hypergiant: 2.3,
  wolf_rayet: 6,
};
/**
 * How strongly convection marks a star's surface, by its size: a red supergiant's few giant
 * cells dominate it, while a dwarf's granules are small and many and darken it less.
 */
const CONVECTION: Record<SizeClass, number> = {
  white_dwarf: 0.5,
  brown_dwarf: 0,
  subdwarf: 0.6,
  dwarf: 0.6,
  subgiant: 0.7,
  giant: 0.85,
  bright_giant: 0.9,
  supergiant: 1,
  hypergiant: 1,
  wolf_rayet: 0.35,
};

/**
 * Convection's mark on a star (uConvect), 0 to 1. Above about 7,000 K a star's outer layers
 * carry their energy out mostly as radiation, with at most a thin, weak convection zone near
 * the surface, so its surface fades to a fainter mottling by 9,000 K.
 */
function convectionOf(star: StarSpec) {
  const t = Math.min(Math.max((star.temperature - 6500) / 2500, 0), 1);
  return CONVECTION[star.size] * (1 - 0.65 * t * t * (3 - 2 * t));
}

/** Spin, radians per second: brown dwarfs turn fast, supergiants barely. */
const SPIN: Record<SizeClass, number> = {
  white_dwarf: 0.3,
  brown_dwarf: 0.12,
  subdwarf: 0.06,
  dwarf: 0.05,
  subgiant: 0.04,
  giant: 0.025,
  bright_giant: 0.018,
  supergiant: 0.01,
  hypergiant: 0.008,
  wolf_rayet: 0.04,
};

function radiusOf(star: StarSpec) {
  // Hotter main-sequence stars are larger.
  if (star.size === "dwarf") return 0.18 + 0.08 * heat(star.temperature);
  return RADIUS[star.size];
}

function glowOf(star: StarSpec) {
  if (star.size === "white_dwarf") return 1.7;
  if (star.size === "wolf_rayet") return 2.1;
  if (star.size === "brown_dwarf") return 0.25;
  return 0.7 + 0.55 * heat(star.temperature) + (star.outflow ? 0.3 : 0);
}

type Uniform = (name: string) => WebGLUniformLocation | null;

/** One side of the size comparison: a star, or a planet (sizes/planet.ts). */
export type BodyLook = { kind: "star"; star: StarSpec } | { kind: "planet"; planet: PlanetSpec };

/** How the shader tells planets apart (uWorld): 0 is a star. */
const WORLD_CODE: Record<World, number> = { rocky: 1, neptune: 2, giant: 3 };
/** A planet's turn, radians per second: a giant's bands drift past, rock barely moves. */
const WORLD_SPIN: Record<World, number> = { rocky: 0.02, neptune: 0.035, giant: 0.045 };

/**
 * What each body looks like, one or two of them: everything but where it is and how large
 * it's drawn. `spin` is each body's turn in radians per second, `spike` how far a
 * point-like star's diffraction spikes reach, in frame heights. A planet sets none of a
 * star's light: no convection, glow, wind or flares.
 * `slots` is how many bodies the shader holds: two, but for the scale instrument's chain.
 * Returns each body's turning, for turnUniform on each frame.
 */
function bodyUniforms(
  gl: WebGL2RenderingContext,
  uniform: Uniform,
  bodies: BodyLook[],
  seed: number,
  { spin, flares, spike }: { spin: number[]; flares: boolean; spike: number },
  slots = 2,
): Turning[] {
  const each = Array.from({ length: slots }, (_, i) => i);
  const seeds = each.map((i) => (bodies[i] ? (seed * (i + 1) * 0.618) % 1 : 0));
  const star = (i: number) => (bodies[i]?.kind === "star" ? bodies[i].star : null);
  const per = (f: (s: StarSpec, i: number) => number) =>
    new Float32Array(
      each.map((i) => {
        const s = star(i);
        return s ? f(s, i) : 0;
      }),
    );
  const colors = (pick: (b: BodyLook) => [number, number, number]) =>
    new Float32Array(
      each.flatMap((i) => {
        const b = bodies[i];
        if (!b) return [0, 0, 0];
        return b.kind === "star" ? displayColor(pick(b)) : pick(b);
      }),
    );
  gl.uniform1i(uniform("uCount"), bodies.length);
  gl.uniform1f(uniform("uSpike"), spike);
  // A planet's colors are its own, linear already: displayColor is for star colors.
  gl.uniform3fv(
    uniform("uColor"),
    colors((b) => (b.kind === "star" ? b.star.color : b.planet.color)),
  );
  gl.uniform3fv(
    uniform("uLanes"),
    colors((b) => (b.kind === "star" ? b.star.lanes : b.planet.band)),
  );
  gl.uniform1fv(
    uniform("uWorld"),
    new Float32Array(
      each.map((i) => {
        const b = bodies[i];
        return b?.kind === "planet" ? WORLD_CODE[b.planet.world] : 0;
      }),
    ),
  );
  gl.uniform1fv(
    uniform("uFlat"),
    new Float32Array(
      each.map((i) => {
        const b = bodies[i];
        return b?.kind === "planet" ? b.planet.flattening : 0;
      }),
    ),
  );
  gl.uniform1fv(
    uniform("uGran"),
    per((s) => GRANULATION[s.size]),
  );
  gl.uniform1fv(uniform("uConvect"), per(convectionOf));
  gl.uniform1fv(uniform("uSpin"), new Float32Array(each.map((i) => (bodies[i] ? spin[i] : 0))));
  gl.uniform1fv(uniform("uGlow"), per(glowOf));
  gl.uniform1fv(
    uniform("uWind"),
    per((s) => (s.outflow ? 1 : s.size === "supergiant" || s.size === "hypergiant" ? 0.35 : 0)),
  );
  gl.uniform1fv(
    uniform("uFlares"),
    per((s) => (flares && s.flares ? 1 : 0)),
  );
  gl.uniform1fv(
    uniform("uSpots"),
    per((s) => (s.spots ? 1 : 0)),
  );
  gl.uniform1fv(uniform("uSeed"), new Float32Array(seeds));
  gl.uniform3fv(
    uniform("uAir"),
    new Float32Array(
      each.flatMap((i) => {
        const b = bodies[i];
        return b?.kind === "planet" && b.planet.air ? b.planet.air : [0, 0, 0];
      }),
    ),
  );
  gl.uniform1fv(uniform("uMapped"), new Float32Array(slots));
  return bodies.map((_, i) => starTurning(seeds[i], spin[i]));
}

/** How each star is turned at `time` (uTurn). A planet turns by uSpin, in the shader. */
function turnUniform(
  gl: WebGL2RenderingContext,
  uniform: Uniform,
  turnings: Turning[],
  time: number,
) {
  gl.uniformMatrix3fv(
    uniform("uTurn"),
    true,
    new Float32Array(turnings.flatMap((t) => [...t.at(time)])),
  );
}

/** The texture unit body `i`'s map is bound to (unit 0 holds the noise). */
const mapUnit = (i: number) => i + 1;

/**
 * A texture on each body's map unit, one blank texel until a map loads into it, so the star
 * shader never samples an empty unit (portraits, which have no planets, included).
 */
function mapTextures(gl: WebGL2RenderingContext, uniform: Uniform, slots = 2) {
  return Array.from({ length: slots }, (_, i) => {
    const unit = mapUnit(i);
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.uniform1i(uniform(`uMap${i}`), unit);
    return texture;
  });
}

/**
 * Loads each planet's global map into its texture, and marks it drawn (uMapped) once there:
 * until then, and should it fail, the planet keeps its stand-in surface. Mipmapped and read
 * at an explicit level in the shader; longitude wraps, latitude doesn't.
 */
function loadMaps(
  gl: WebGL2RenderingContext,
  uniform: Uniform,
  bodies: BodyLook[],
  textures: WebGLTexture[],
  loaded: () => void,
) {
  const mapped = new Float32Array(textures.length);
  const width = new Float32Array(textures.length);
  const gain = new Float32Array(textures.length);
  let stopped = false;
  bodies.forEach((b, i) => {
    const map = b.kind === "planet" ? b.planet.map : null;
    if (!map) return;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (stopped || gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE0 + mapUnit(i));
      gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      mapped[i] = 1;
      width[i] = image.naturalWidth;
      gain[i] = map.gain;
      gl.uniform1fv(uniform("uMapped"), mapped);
      gl.uniform1fv(uniform("uMapWidth"), width);
      gl.uniform1fv(uniform("uMapGain"), gain);
      loaded();
    };
    image.onerror = () => console.warn(`Planet map ${map.url} didn't load; drawing a stand-in`);
    image.src = map.url;
  });
  return () => {
    stopped = true;
  };
}

function starScene(gl: WebGL2RenderingContext, stars: StarSpec[], seed: number): Scene {
  const { uniform } = fullscreen(gl, STAR_FRAGMENT);
  mapTextures(gl, uniform);
  const pair = stars.length === 2;
  // In a pair, both are smaller, and they orbit their middle on a tilted orbit, passing in
  // front of each other twice a turn. Each star's distance from the middle is in proportion
  // to the other's size.
  const radii = stars.map((s) => radiusOf(s) * (pair ? 0.8 : 1));
  const separation = pair ? radii[0] + radii[1] + 0.5 : 0;
  const share = pair ? radii[1] / (radii[0] + radii[1]) : 0;
  const offsets = pair ? [-share * separation, (1 - share) * separation] : [0];
  /** How far the orbit is squashed vertically, seen at a tilt. */
  const TILT = 0.3;

  // Scales the scene down, if needed, so every star stays inside the frame with a margin:
  // a pair at its widest apart on a narrow screen, or the largest star in a short frame.
  let fit = 1;
  const fitTo = (aspect: number) => {
    const extentX = Math.max(...offsets.map((o, i) => Math.abs(o) + radii[i]));
    const extentY = Math.max(...offsets.map((o, i) => Math.abs(o) * TILT + radii[i]));
    fit = Math.min(1, (aspect / 2 - MARGIN) / extentX, (0.5 - MARGIN) / extentY);
    gl.uniform1fv(uniform("uRadius"), new Float32Array([0, 1].map((i) => (radii[i] ?? 0) * fit)));
  };

  const bodies: BodyLook[] = stars.map((star) => ({ kind: "star", star }));
  const turnings = bodyUniforms(gl, uniform, bodies, seed, {
    spin: stars.map((s) => SPIN[s.size]),
    flares: true,
    spike: 0.16,
  });

  let width = 0;
  let height = 0;
  let frame = { area: { x: 0, y: 0, width: 1, height: 1 }, ratio: 1 };
  // Where each star was last drawn, and which was in front. They stay there while one is held.
  let centers = [0, 0, 0, 0];
  let front = 0;
  const orbit = new HeldClock();
  const grip = gripOn(
    turnings,
    () => frame,
    (x, y) => {
      const off = radii.map((r, i) =>
        Math.max(Math.hypot(x - centers[2 * i], y - centers[2 * i + 1]) - r * fit, 0),
      );
      const i = pair && off[1 - front] < off[front] ? 1 - front : front;
      return { turning: turnings[i], radius: radii[i] * fit };
    },
  );
  return {
    grip,
    resize(w, h, ratio, area, scale) {
      width = w;
      height = h;
      frame = { area, ratio };
      gl.uniform2f(uniform("uRes"), w, h);
      frameUniform(gl, uniform, h, area, scale);
      fitTo(area.width / area.height);
    },
    draw(time) {
      if (!width) return;
      gl.viewport(0, 0, width, height);
      if (pair) {
        // They start near their widest apart, side by side, and meet about 12 seconds in.
        const held = turnings.some((t) => t.held);
        const angle = (2 * Math.PI * orbit.at(time, held)) / 48 + (seed - 0.5) * 0.8;
        centers = offsets.flatMap((o) => [
          o * fit * Math.cos(angle),
          o * fit * Math.sin(angle) * TILT,
        ]);
        // The star with the larger depth toward the viewer is in front.
        front = offsets[0] * Math.sin(angle) > offsets[1] * Math.sin(angle) ? 0 : 1;
      }
      gl.uniform2fv(uniform("uCenter"), new Float32Array(centers));
      gl.uniform1i(uniform("uFront"), front);
      turnUniform(gl, uniform, turnings, time);
      gl.uniform1f(uniform("uTime"), time % 3600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** A scene the size comparison zooms: 0 shows both stars, 1 the smaller one up close. */
interface ZoomScene extends Scene {
  setZoom: (t: number) => void;
}

/**
 * Where a planet's light comes from, in the view (x right, y up, z toward the viewer): from
 * the side the other body is on when that's a star, else from the upper left. Mostly from
 * the front, so the planet shows a gibbous face with its terminator to one side.
 */
function lightFor(bodies: [BodyLook, BodyLook], i: 0 | 1): [number, number, number] {
  const other = bodies[1 - i];
  const side = other.kind === "star" ? (i === 0 ? 1 : -1) : -1;
  return [0.55 * side, 0.3, 0.78];
}

/**
 * Two bodies side by side at their true relative size (sizes/layout.ts). Each star's surface
 * detail is sized as for a portrait at the largest it's drawn, up to a hypergiant's
 * portrait: the smaller star up close, the larger with both in view. Closer in, the larger
 * star's granules grow into a smooth wall. It turns only as fast as a star half the frame
 * tall, so its surface doesn't stream past up close. No flares: they'd be out of scale. A
 * star too small to show a disk gets short spikes, which don't cross the frame. A planet is
 * lit from its star's side (lightFor), and wears its global map once it loads, when
 * `mapLoaded` is called to draw it.
 */
function comparisonScene(
  gl: WebGL2RenderingContext,
  bodies: [BodyLook, BodyLook],
  radii: [number, number],
  seed: number,
  mapLoaded: () => void,
): ZoomScene & { stopMaps: () => void } {
  const { uniform } = fullscreen(gl, STAR_FRAGMENT);
  const textures = mapTextures(gl, uniform);
  const close = closeRadii(radii);
  const turn = (b: BodyLook) =>
    b.kind === "star" ? SPIN[b.star.size] : WORLD_SPIN[b.planet.world];
  const turnings = bodyUniforms(gl, uniform, bodies, seed, {
    spin: bodies.map((b, i) => turn(b) * Math.min(1, 0.5 / close[i])),
    flares: false,
    spike: 0.05,
  });
  gl.uniform3fv(
    uniform("uLight"),
    new Float32Array([...lightFor(bodies, 0), ...lightFor(bodies, 1)]),
  );
  const stopMaps = loadMaps(gl, uniform, bodies, textures, mapLoaded);

  let aspect = 1;
  let zoom = 0;
  let width = 0;
  let height = 0;
  const place = () => {
    const layout = layoutAt(radii, aspect, zoom);
    gl.uniform2fv(uniform("uCenter"), new Float32Array(layout.centers.flat()));
    gl.uniform1fv(uniform("uRadius"), new Float32Array(layout.radii));
    // The smaller star in front, so the larger's glow doesn't wash over its disk.
    gl.uniform1i(uniform("uFront"), layout.smaller);
  };
  return {
    resize(w, h, _ratio, area, scale) {
      width = w;
      height = h;
      gl.uniform2f(uniform("uRes"), w, h);
      frameUniform(gl, uniform, h, area, scale);
      aspect = area.width / area.height;
      place();
    },
    draw(time) {
      if (!width) return;
      gl.viewport(0, 0, width, height);
      turnUniform(gl, uniform, turnings, time);
      gl.uniform1f(uniform("uTime"), time % 3600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    setZoom(t) {
      zoom = t;
      place();
    },
    stopMaps,
  };
}

/**
 * Where planet `i` of a chain is lit from: the side of the row its nearest star is on, else
 * the upper left, as in the size comparison (lightFor).
 */
function chainLight(bodies: BodyLook[], i: number): [number, number, number] {
  let star = -1;
  bodies.forEach((b, j) => {
    if (b.kind === "star" && (star < 0 || Math.abs(j - i) < Math.abs(star - i))) star = j;
  });
  const side = star > i ? 1 : -1;
  return [0.55 * side, 0.3, 0.78];
}

/**
 * The scale instrument's chain: any number of bodies in a row, each drawn as the size
 * comparison draws it, where `view` puts them on each frame (scale/chain.ts). Surface detail
 * is sized for a body about half the frame tall, the largest a scene draws one. A body the
 * view doesn't show isn't drawn. Larger bodies are layered behind smaller ones, so a glow
 * never washes over a disk. `onFrame` is told each view drawn, for labels that follow it.
 */
function chainScene(
  gl: WebGL2RenderingContext,
  bodies: BodyLook[],
  seed: number,
  view: () => ChainView,
  onFrame: (view: ChainView) => void,
  mapLoaded: () => void,
): Scene & { stopMaps: () => void } {
  const slots = bodies.length;
  const { uniform } = fullscreen(gl, chainFragment(slots));
  const textures = mapTextures(gl, uniform, slots);
  const turnings = bodyUniforms(
    gl,
    uniform,
    bodies,
    seed,
    {
      spin: bodies.map((b) => (b.kind === "star" ? SPIN[b.star.size] : WORLD_SPIN[b.planet.world])),
      flares: false,
      spike: 0.05,
    },
    slots,
  );
  gl.uniform3fv(
    uniform("uLight"),
    new Float32Array(bodies.flatMap((_, i) => chainLight(bodies, i))),
  );
  const stopMaps = loadMaps(gl, uniform, bodies, textures, mapLoaded);

  let width = 0;
  let height = 0;
  return {
    resize(w, h, _ratio, area, scale) {
      width = w;
      height = h;
      gl.uniform2f(uniform("uRes"), w, h);
      frameUniform(gl, uniform, h, area, scale);
    },
    draw(time) {
      if (!width) return;
      const v = view();
      gl.uniform2fv(uniform("uCenter"), new Float32Array(v.centers.flat()));
      gl.uniform1fv(
        uniform("uRadius"),
        new Float32Array(v.radii.map((r, i) => (v.shown[i] ? r : 0))),
      );
      gl.uniform1fv(uniform("uAlpha"), new Float32Array(v.alpha));
      gl.uniform1f(uniform("uSky"), v.sky);
      const order = v.radii.map((_, i) => i).sort((a, b) => v.radii[b] - v.radii[a]);
      gl.uniform1iv(uniform("uOrder"), new Int32Array(order));
      turnUniform(gl, uniform, turnings, time);
      gl.viewport(0, 0, width, height);
      gl.uniform1f(uniform("uTime"), time % 3600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      onFrame(v);
    },
    stopMaps,
  };
}

/** How far a neutron star's field lines reach, about, in frame heights: what a drag grips. */
const FIELD_RADIUS = 0.25;

/**
 * A neutron star turning about an axis tipped toward the viewer, with its magnetic axis
 * inclined from the spin axis by about as much, so a pulsar's beam sweeps across the
 * viewer once a turn. Real pulsars turn up to hundreds of times a second; this one is
 * slowed to a turn every two seconds. A drag turns both axes, by the size of its field.
 */
function pulsarScene(gl: WebGL2RenderingContext, pulsar: boolean, seed: number): Scene {
  const { uniform } = fullscreen(gl, PULSAR_FRAGMENT);
  gl.uniform1f(uniform("uPulsar"), pulsar ? 1 : 0);
  gl.uniform1f(uniform("uSeed"), seed);
  const spinAxis = normalize([0.22, 0.78, 0.58]);
  const u = normalize(cross(spinAxis, [0, 0, 1]));
  const tilt = Math.acos(spinAxis[2]);
  const turning = new Turning([...u, ...spinAxis, ...cross(u, spinAxis)], pulsar ? -Math.PI : -0.4);
  let width = 0;
  let height = 0;
  let frame = { area: { x: 0, y: 0, width: 1, height: 1 }, ratio: 1 };
  return {
    grip: gripOn(
      [turning],
      () => frame,
      () => ({ turning, radius: FIELD_RADIUS }),
    ),
    resize(w, h, ratio, area, scale) {
      width = w;
      height = h;
      frame = { area, ratio };
      gl.uniform2f(uniform("uRes"), w, h);
      frameUniform(gl, uniform, h, area, scale);
    },
    draw(time) {
      if (!width) return;
      gl.viewport(0, 0, width, height);
      // The magnetic axis in the body is (sin tilt, cos tilt, 0); this is it in the view.
      const turn = turning.at(time);
      const m = [0, 1, 2].map((k) => Math.sin(tilt) * turn[k] + Math.cos(tilt) * turn[3 + k]);
      gl.uniform3f(uniform("uMag"), m[0], m[1], m[2]);
      gl.uniform1f(uniform("uTime"), time % 3600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** The landing page's black hole, centered in the frame. */
async function blackHoleScene(gl: WebGL2RenderingContext): Promise<Scene> {
  const { createBlackHoleRenderer } = await import("#/components/home/blackHoleRenderer");
  const renderer = createBlackHoleRenderer(gl);
  return {
    resize(w, h, pixelRatio, area) {
      // The hole's shadow takes a fifth of the area's height, as on the landing page.
      renderer.trace(
        w,
        h,
        {
          centerX: (area.x + area.width / 2 - w / 2) / h,
          centerY: (h / 2 - area.y - area.height / 2) / h,
          shadowRadius: area.height / h / 4.9,
        },
        pixelRatio,
      );
    },
    draw(time) {
      renderer.draw(time);
    },
  };
}

type Vec3 = [number, number, number];
function normalize(a: number[]): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
}
function cross(a: number[], b: number[]): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** A running portrait: stop it, or move it into the space the panels over it leave. */
export interface PortraitRun {
  stop: () => void;
  /** CSS pixels taken off each edge of the canvas by panels: the picture centers in the rest. */
  setInsets: (insets: Insets) => void;
}

/** A running portrait of one object, whose star can be turned by hand. */
export interface ObjectPortraitRun extends PortraitRun {
  /** Null where nothing turns: a black hole. */
  grip: Grip | null;
}

/** A WebGL2 context for a portrait, or null on a device that can't draw one quickly. */
function context(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    failIfMajorPerformanceCaveat: true,
  });
  return !gl || gl.isContextLost() ? null : gl;
}

/**
 * Starts drawing `portrait` into `canvas`, sized to the canvas and paused while it's off
 * screen. Returns its controls, or null when the device can't draw it (no WebGL2, or only
 * a software renderer), in which case the canvas stays blank.
 */
export async function startPortrait(
  canvas: HTMLCanvasElement,
  portrait: Portrait,
  seed: number,
  initialInsets: Insets,
): Promise<ObjectPortraitRun | null> {
  const gl = context(canvas);
  if (!gl) return null;

  let scene: Scene;
  try {
    scene =
      portrait.kind === "black_hole"
        ? await blackHoleScene(gl)
        : portrait.kind === "neutron_star"
          ? pulsarScene(gl, portrait.pulsar, seed)
          : starScene(gl, portrait.stars, seed);
  } catch (error) {
    console.error("Object portrait disabled:", error);
    return null;
  }

  // The black hole is soft glow and renders at 70% of the screen's resolution, as on the
  // landing page; star surfaces render as sharp as the GPU allows.
  const resolution: Resolution =
    portrait.kind === "black_hole" ? { maxRatio: 3, fraction: 0.7 } : "measured";
  const { redraw, ...run } = runScene(canvas, gl, scene, initialInsets, resolution);
  const { grip = null } = scene;
  return {
    ...run,
    // With reduced motion the loop is at rest, so each move of a drag draws its own frame.
    grip: grip && {
      ...grip,
      drag: (dx, dy, at) => {
        grip.drag(dx, dy, at);
        redraw();
      },
    },
  };
}

/** A running size comparison: a portrait whose zoom can also be set. */
export interface ComparisonRun extends PortraitRun {
  /** 0 shows both stars, 1 the smaller one up close (sizes/layout.ts). */
  setZoom: (t: number) => void;
}

/**
 * Starts drawing two bodies at their true relative size, `radii` in solar radii, the first
 * on the left, at zoom `initialZoom`. Returns its controls, or null when the device can't
 * draw it, as startPortrait does.
 */
export function startComparison(
  canvas: HTMLCanvasElement,
  bodies: [BodyLook, BodyLook],
  radii: [number, number],
  seed: number,
  initialInsets: Insets,
  initialZoom: number,
): ComparisonRun | null {
  const gl = context(canvas);
  if (!gl) return null;
  // A planet's map loads after the loop starts, and is drawn once it's in.
  let mapLoaded = () => {};
  let scene: ReturnType<typeof comparisonScene>;
  try {
    scene = comparisonScene(gl, bodies, radii, seed, () => mapLoaded());
  } catch (error) {
    console.error("Size comparison drawing disabled:", error);
    return null;
  }
  scene.setZoom(initialZoom);
  const { redraw, ...run } = runScene(canvas, gl, scene, initialInsets, "measured");
  mapLoaded = redraw;
  return {
    ...run,
    stop: () => {
      scene.stopMaps();
      run.stop();
    },
    setZoom: (t) => {
      scene.setZoom(t);
      redraw();
    },
  };
}

/** A running chain: a portrait whose view comes from the scale instrument's camera. */
export interface ChainRun extends PortraitRun {
  /** Draws a frame now: after the camera moves with the loop at rest (reduced motion). */
  redraw: () => void;
}

/**
 * Starts drawing the bodies of a chain in a row (scale/chain.ts), each frame where `view`
 * puts them, telling `onFrame` each view drawn. Smooth at up to 60 frames a second, since
 * the camera flies. Returns its controls, or null when the device can't draw it, as
 * startPortrait does.
 */
export function startChain(
  canvas: HTMLCanvasElement,
  bodies: BodyLook[],
  seed: number,
  initialInsets: Insets,
  view: () => ChainView,
  onFrame: (view: ChainView) => void,
): ChainRun | null {
  const gl = context(canvas);
  if (!gl) return null;
  let mapLoaded = () => {};
  let scene: ReturnType<typeof chainScene>;
  try {
    scene = chainScene(gl, bodies, seed, view, onFrame, () => mapLoaded());
  } catch (error) {
    console.error("Scale chain drawing disabled:", error);
    return null;
  }
  const run = runScene(canvas, gl, scene, initialInsets, "measured", 60);
  mapLoaded = run.redraw;
  return {
    ...run,
    stop: () => {
      scene.stopMaps();
      run.stop();
    },
  };
}

/**
 * How a scene sets its resolution: `measured` renders as many pixels as the screen has, up to
 * what the GPU shades in its share of time (resolution.ts); otherwise `maxRatio` canvas
 * pixels per CSS pixel times `fraction`, at most BASE_PIXELS.
 */
type Resolution = "measured" | { maxRatio: number; fraction: number };

/**
 * Draws `scene` into `canvas` until stopped: sized to the canvas, centered in the space the
 * insets leave, paused while off screen, at `resolution`, `maxFps` frames a second at most,
 * or GRIP_FPS while its star is turned by hand.
 */
function runScene(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  scene: Scene,
  initialInsets: Insets,
  resolution: Resolution,
  maxFps = MAX_FPS,
): PortraitRun & { redraw: () => void } {
  let insets = initialInsets;
  const measured = resolution === "measured";
  const perf = measured ? perfMode() : "off";
  // Where the browser can't time the GPU (Safari, Firefox), frames are timed by waiting.
  const timer = measured ? (perf !== "wait" && gpuTimer(gl)) || waitTimer(gl) : null;
  const governor = new ResolutionGovernor((GPU_SHARE * 1000) / maxFps, 0);
  let range: PixelRange = { base: 1, start: 1, native: 1, top: 1, screen: 1 };
  let begun = false;
  // The browser gave the canvas fewer pixels than asked: past its limit for a drawing buffer.
  let refused = false;
  let published = -Infinity;
  const publish = (now: number) => {
    if (perf === "off" || !timer) return;
    published = now;
    perfReadings.set({
      now,
      timing: timer.kind,
      frameMs: governor.frameMs(),
      budgetMs: governor.budgetMs,
      fps: maxFps,
      canvas: { width: canvas.width, height: canvas.height },
      range,
      last: governor.last,
      refused,
    });
  };
  const measure = () => {
    const box = layoutSize(canvas);
    const css = Math.max(1, box.width * box.height);
    const dpr = window.devicePixelRatio || 1;
    let pixelRatio: number;
    // Canvas pixels per pixel of the canvas the shaders' looks are set on.
    let scale = 1;
    if (measured) {
      range = pixelRange(css, dpr);
      if (refused) range.top = range.native;
      if (!begun) governor.pixels = range.start;
      begun = true;
      // fitCanvas takes the ratio as a share of the screen's, so it may pass it (2×).
      pixelRatio = fitCanvas(canvas, dpr, Math.sqrt(governor.fit(range) / css) / dpr);
      if (gl.drawingBufferWidth < canvas.width || gl.drawingBufferHeight < canvas.height) {
        refused = true;
        range.top = range.native;
        pixelRatio = fitCanvas(canvas, dpr, Math.sqrt(governor.fit(range) / css) / dpr);
      }
      scale = pixelRatio / Math.sqrt(range.base / css);
    } else {
      // Filling a large viewport, a full-resolution frame is millions of pixels for a shader
      // that runs on each: past BASE_PIXELS, render fewer and let the browser scale them up.
      const { maxRatio, fraction } = resolution;
      const pixels = css * (Math.min(dpr, maxRatio) * fraction) ** 2;
      const cap = pixels > BASE_PIXELS ? Math.sqrt(BASE_PIXELS / pixels) : 1;
      pixelRatio = fitCanvas(canvas, maxRatio, fraction * cap);
    }
    const k = canvas.width / Math.max(1, box.width);
    const area = {
      x: insets.left * k,
      y: insets.top * k,
      width: Math.max(1, canvas.width - (insets.left + insets.right) * k),
      height: Math.max(1, canvas.height - (insets.top + insets.bottom) * k),
    };
    scene.resize(canvas.width, canvas.height, pixelRatio, area, scale);
    publish(performance.now());
  };
  measure();
  const draw = (time: number) => {
    if (timer) {
      // Frames timed earlier: a step resizes the canvas before this one is drawn.
      const now = performance.now();
      for (const { ms, pixels } of timer.read()) {
        if (governor.sample(ms, pixels, now, range) !== null) measure();
      }
      if (now - published > 500) publish(now);
      timer.begin();
    }
    scene.draw(time);
    timer?.end(canvas.width * canvas.height);
  };
  const loop = startRenderLoop(canvas, draw, {
    maxFps: () => (scene.grip?.moving() ? Math.max(GRIP_FPS, maxFps) : maxFps),
    // Reduced motion draws one still frame; this one has the stars settled and no flare.
    startTime: 2,
    restTime: 4,
  });
  /** Measures again, and draws at once where that cleared the canvas. */
  const remeasure = () => {
    const { width, height } = canvas;
    measure();
    loop.redraw(canvas.width !== width || canvas.height !== height);
  };
  const resize = new ResizeObserver(remeasure);
  resize.observe(canvas);
  return {
    stop: () => {
      loop.stop();
      resize.disconnect();
      timer?.dispose();
      if (perf !== "off") perfReadings.set(null);
    },
    setInsets: (next) => {
      insets = next;
      remeasure();
    },
    redraw: () => loop.redraw(),
  };
}
