// Draws the Milky Way behind the Gaia map, with WebGL2 (shaders.ts): Gaia's
// real sky near the Sun, the model (model.ts) farther out. Loaded only in the browser, when
// the map mounts, so none of it reaches the server bundle.
import type { Vec3 } from "#/components/apps/nearby/space";
import { BAR, MAX_PIECES, pieceUniforms } from "./model";
import { FACE, FACE_HALF, FACE_SIZE, SKY, VERTEX } from "./shaders";
import { NOISE_SIZE } from "#/components/apps/portrait/shaders";

/** What to draw: the camera in the model's frame, and how to mix (map.ts, galaxyView). */
export interface GalaxyView {
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  /** The view's size, and the distance to the image plane, CSS pixels (map.ts, projector). */
  width: number;
  height: number;
  focal: number;
  /** How much of the real sky to show, 0 to 1; the model shows in the rest. */
  sky: number;
  /** How quiet the sky is, 0 to 1: at 1 only its broad glow shows, faint (shaders.ts, uQuiet). */
  quiet: number;
  /**
   * How much of the Gaia field shows in front, 0 to 1, 0 without one: the model's light gives
   * way to it, so its stars stand on black (shaders.ts, uField).
   */
  field: number;
}

export interface Galaxy {
  draw: (view: GalaxyView) => void;
  stop: () => void;
}

/** The sky's files (frontend/scripts/build-sky-map.py): luma in tiles, and chroma. */
const SKY_FILES = {
  base: "/sky/gaia-edr3/",
  rows: 2,
  columns: 4,
  tile: 2048,
  chroma: { file: "chroma.jpg", width: 2048, height: 1024 },
};
/** The sky fades in over this long once loaded. */
const SKY_FADE_MS = 700;
/**
 * Canvas pixels per CSS pixel at most, and the most pixels drawn: still, a full 1440p
 * screen; while the model moves, fewer. Past that, fewer, upscaled.
 */
const MAX_RATIO = 2;
const MAX_PIXELS = 3_700_000;
const MOVING_PIXELS = 2_500_000;
/** Frames this close together, ms, are a view in motion. */
const MOVING_MS = 150;
/**
 * While moving, frames further apart than SLOW_MS (under about 40 per second) lower the
 * resolution drawn; a long run of frames closer than FAST_MS (keeping up with 60) raises it.
 */
const SLOW_MS = 24;
const FAST_MS = 18;
/** The least share of full resolution drawn while moving, on a GPU that can't keep up. */
const MIN_QUALITY = 0.5;
/** Samples along each ray through the model: fewer on a touch screen, usually a phone's GPU. */
const STEPS = () => (window.matchMedia("(pointer: coarse)").matches ? 64 : 96);

const RAD = Math.PI / 180;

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

function link(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "Shader program failed to link");
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  };
  return { program, uniform };
}

function levels(size: number) {
  return Math.floor(Math.log2(size)) + 1;
}

/** Random bytes in four channels, filtered and repeating, on texture unit 0, as the portraits' noise. */
function noiseTexture(gl: WebGL2RenderingContext) {
  const data = new Uint8Array(NOISE_SIZE ** 3 * 4);
  let state = 0x2545f491;
  for (let i = 0; i < data.length; i++) {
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

/** A 2D texture of fixed size and format on `unit`, mipmapped, with its filtering set. */
function texture(
  gl: WebGL2RenderingContext,
  unit: number,
  format: number,
  width: number,
  height: number,
  wrapS: number,
) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels(Math.max(width, height)), format, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  if (aniso) {
    const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
    gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
  }
  return tex;
}

const bar = {
  // Along the bar toward its near end, and across it, the way the Galaxy turns there.
  u: [-Math.cos(BAR.angle * RAD), Math.sin(BAR.angle * RAD)],
  v: [Math.sin(BAR.angle * RAD), Math.cos(BAR.angle * RAD)],
};

/** Renders the face-on Galaxy (FACE) into a texture on unit 1, once. */
function faceTexture(gl: WebGL2RenderingContext) {
  const tex = texture(gl, 1, gl.RGBA8, FACE_SIZE, FACE_SIZE, gl.CLAMP_TO_EDGE);
  const { program, uniform } = link(gl, FACE(MAX_PIECES));
  gl.useProgram(program);
  const pieces = pieceUniforms();
  gl.uniform1i(uniform("uNoise"), 0);
  gl.uniform1f(uniform("uHalf"), FACE_HALF);
  gl.uniform1f(uniform("uSize"), FACE_SIZE);
  gl.uniform1i(uniform("uCount"), pieces.count);
  gl.uniform4fv(uniform("uA"), pieces.a);
  gl.uniform4fv(uniform("uB"), pieces.b);
  gl.uniform4fv(uniform("uC"), pieces.c);
  gl.uniform2fv(uniform("uBarU"), bar.u);
  gl.uniform2fv(uniform("uBarV"), bar.v);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, FACE_SIZE, FACE_SIZE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteProgram(program);
  gl.activeTexture(gl.TEXTURE1);
  gl.generateMipmap(gl.TEXTURE_2D);
}

async function download(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.blob();
}

/** Decodes an image and uploads it into the bound 2D texture at (x, y), in `format`'s channels. */
async function upload(
  gl: WebGL2RenderingContext,
  blob: Blob,
  unit: number,
  tex: WebGLTexture,
  x: number,
  y: number,
  format: number,
) {
  const image = await createImageBitmap(blob, {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  try {
    if (gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, format, gl.UNSIGNED_BYTE, image);
  } finally {
    image.close();
  }
}

/**
 * Loads Gaia's sky into the textures on units 2 (luma) and 3 (chroma). The files download
 * together but decode one at a time, so a phone never holds more than one tile's pixels.
 */
async function loadSky(
  gl: WebGL2RenderingContext,
  luma: WebGLTexture,
  chroma: WebGLTexture,
  signal: AbortSignal,
) {
  const { base, rows, columns, tile } = SKY_FILES;
  const tiles = Array.from({ length: rows * columns }, (_, i) => {
    const row = Math.floor(i / columns);
    const column = i % columns;
    return { row, column, blob: download(`${base}y-${row}-${column}.jpg`, signal) };
  });
  const colors = download(base + SKY_FILES.chroma.file, signal);
  // A failed download rejects once, through the loop below; don't report it twice.
  for (const t of tiles) t.blob.catch(() => {});
  colors.catch(() => {});

  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  for (const { row, column, blob } of tiles) {
    await upload(gl, await blob, 2, luma, column * tile, row * tile, gl.RED);
    if (signal.aborted) return;
  }
  await upload(gl, await colors, 3, chroma, 0, 0, gl.RG);
  if (signal.aborted || gl.isContextLost()) return;
  for (const [unit, tex] of [
    [2, luma],
    [3, chroma],
  ] as const) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}

/**
 * Starts the Milky Way in `canvas`, or returns null where it can't be drawn quickly (no
 * WebGL2, or only a software renderer): the map then stays on black. `request` asks the
 * map for a frame, while the sky fades in.
 */
export function startGalaxy(canvas: HTMLCanvasElement, request: () => void): Galaxy | null {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl || gl.isContextLost()) return null;

  let draw: (view: GalaxyView) => void;
  let stopSettle = () => {};
  const abort = new AbortController();
  try {
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    noiseTexture(gl);
    faceTexture(gl);

    const skyWidth = SKY_FILES.columns * SKY_FILES.tile;
    const skyHeight = SKY_FILES.rows * SKY_FILES.tile;
    // A GPU that can't hold the sky at full size shows the model alone.
    const fits = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) >= skyWidth;
    const luma = texture(gl, 2, gl.R8, fits ? skyWidth : 1, fits ? skyHeight : 1, gl.REPEAT);
    const { width: cw, height: ch } = SKY_FILES.chroma;
    const chroma = texture(gl, 3, gl.RG8, fits ? cw : 1, fits ? ch : 1, gl.REPEAT);

    const { program, uniform } = link(gl, SKY);
    gl.useProgram(program);
    gl.uniform1i(uniform("uNoise"), 0);
    gl.uniform1i(uniform("uFace"), 1);
    gl.uniform1i(uniform("uSkyY"), 2);
    gl.uniform1i(uniform("uSkyC"), 3);
    gl.uniform1f(uniform("uHalf"), FACE_HALF);
    gl.uniform1f(uniform("uTexel"), (2 * FACE_HALF) / FACE_SIZE);
    gl.uniform2fv(uniform("uBarU"), bar.u);
    gl.uniform2fv(uniform("uBarV"), bar.v);
    gl.uniform1i(uniform("uSteps"), STEPS());

    let sky: "loading" | "ready" | "failed" = fits ? "loading" : "failed";
    let skyAt = 0;
    if (fits) {
      loadSky(gl, luma, chroma, abort.signal).then(
        () => {
          if (abort.signal.aborted) return;
          sky = "ready";
          skyAt = performance.now();
          request();
        },
        (error: unknown) => {
          if (abort.signal.aborted) return;
          console.error("The real sky didn't load; the map shows the model alone:", error);
          sky = "failed";
          request();
        },
      );
    }

    let last = "";
    // While the view moves, the model draws at most MOVING_PIXELS, and a GPU that can't keep
    // up draws fewer (`quality`: lowered after a run of slow frames, raised again after a
    // long run of fast ones); once it stops, one more frame at full resolution. Only the
    // model counts: the sky alone is cheap.
    let quality = 1;
    let lastDrawn = 0;
    let slow = 0;
    let fast = 0;
    let settle = 0;
    const started = performance.now();
    stopSettle = () => window.clearTimeout(settle);
    draw = (view) => {
      if (gl.isContextLost() || view.width <= 0 || view.height <= 0) return;
      const now = performance.now();
      const gap = now - lastDrawn;

      const fade = sky === "ready" ? Math.min(1, (now - skyAt) / SKY_FADE_MS) : 0;
      const real = view.sky * fade;
      // While the sky loads, what it will cover stays dark rather than flashing the model.
      const model = sky === "loading" ? 1 - view.sky : 1 - real;
      const moving = gap < MOVING_MS && model > 0;

      // Fewer pixels than the screen has, past MAX_PIXELS, or while moving on a slow GPU.
      let ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
      const pixels = view.width * view.height * ratio * ratio;
      const budget = moving ? MOVING_PIXELS : MAX_PIXELS;
      if (pixels > budget) ratio *= Math.sqrt(budget / pixels);
      if (moving) ratio *= quality;
      const width = Math.max(1, Math.round(view.width * ratio));
      const height = Math.max(1, Math.round(view.height * ratio));
      const values = [
        width,
        height,
        ...view.eye,
        ...view.forward,
        ...view.right,
        ...view.up,
        view.focal,
        real,
        model,
        view.quiet,
        view.field,
      ];
      const key = values.join(",");
      if (key === last) return;
      last = key;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      // Past the first second (shaders compiling, the sky arriving), six slow frames in a row
      // while moving lower the resolution drawn while moving; 90 fast ones raise it again.
      if (moving && now - started > 1000) {
        slow = gap > SLOW_MS ? slow + 1 : 0;
        fast = gap < FAST_MS ? fast + 1 : 0;
        if (slow >= 6 && quality > MIN_QUALITY) {
          quality = Math.max(MIN_QUALITY, quality * 0.85);
          slow = 0;
        } else if (fast >= 90 && quality < 1) {
          quality = Math.min(1, quality / 0.85);
          fast = 0;
        }
      }
      lastDrawn = now;

      gl.viewport(0, 0, width, height);
      gl.uniform2f(uniform("uRes"), width, height);
      gl.uniform1f(uniform("uFocal"), view.focal * (width / view.width));
      gl.uniform3fv(uniform("uEye"), view.eye);
      gl.uniform3fv(uniform("uF"), view.forward);
      gl.uniform3fv(uniform("uR"), view.right);
      gl.uniform3fv(uniform("uU"), view.up);
      gl.uniform1f(uniform("uSky"), real);
      gl.uniform1f(uniform("uModel"), model);
      gl.uniform1f(uniform("uQuiet"), view.quiet);
      gl.uniform1f(uniform("uField"), view.field);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (fade > 0 && fade < 1) request();
      // Drawn at reduced resolution: once frames stop coming, one more at full.
      window.clearTimeout(settle);
      if (moving && (quality < 1 || pixels > MOVING_PIXELS)) {
        settle = window.setTimeout(request, MOVING_MS + 50);
      }
    };
  } catch (error) {
    console.error("Milky Way disabled:", error);
    abort.abort();
    return null;
  }

  const onLost = (event: Event) => event.preventDefault();
  canvas.addEventListener("webglcontextlost", onLost);
  return {
    draw: (view) => draw(view),
    stop: () => {
      abort.abort();
      stopSettle();
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
