// Draws the stellar neighborhood's stars with WebGL2, on a canvas between the Milky Way's
// (galaxy/) and the 2D canvas on top, which keeps the grid, labels and brackets (map.ts).
// Every pass draws every star in one instanced call from one buffer (data.ts), so the cost
// in JavaScript doesn't grow with the stars: a frame sets a few uniforms and makes five calls.
// Picking draws each star's index into a one-pixel target under the cursor.
import type { Vec3 } from "../stars";
import { STAR_BYTES, type StarData } from "./data";
import {
  FLAT_FRAGMENT,
  FOOT_VERTEX,
  GLOW_FRAGMENT,
  GLOW_VERTEX,
  MARKS_FRAGMENT,
  MARKS_VERTEX,
  PICK_FRAGMENT,
  PICK_VERTEX,
  STEM_VERTEX,
} from "./shaders";

/** What to draw: the camera, and how much of each part shows (map.ts, starView). */
export interface StarView {
  /** The camera: where it is and its axes, parsecs from the map's center (map.ts, frameOf). */
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  /** The view's size and the distance to the image plane, CSS pixels. */
  width: number;
  height: number;
  focal: number;
  /** The nearest depth drawn, and the depth at which a star is drawn at its own size, pc (map.ts, sizeReference). */
  near: number;
  reference: number;
  /** How much to soften each glow as stars crowd the view (map.ts, densityOf). */
  density: number;
  /** How far the set has gone to the sky's look, 0 to 1 (crowd.ts, crowdOf). */
  crowd: number;
  /**
   * For that crowding: the body and the glow's reach in radii, the glow's strength, and the
   * flare's (map.ts, starLook).
   */
  body: number;
  reach: number;
  halo: number;
  flare: number;
  /**
   * How much of the stars and of their lines to the plane show, 0 to 1 (map.ts, scales; the
   * lines are 0 when turned off), and of what fades with the grid, the planet hosts' rings.
   */
  stars: number;
  stems: number;
  grid: number;
  /** Ring the stars with planets: off when only such stars are shown. */
  ringHosts: boolean;
  /**
   * Draw the marks: open circles, the rings of uncertain distances and planet hosts. Off when
   * the stars are drawn alone (map.ts, Scene's `bare`).
   */
  marks: boolean;
}

export interface StarLayer {
  /** Replaces the stars drawn. Their indices are those of `data` (packStars keeps order). */
  setStars: (data: StarData) => void;
  draw: (view: StarView) => void;
  /** The index of the star under (x, y), CSS pixels from the canvas's top left, if any. */
  pick: (view: StarView, x: number, y: number) => number | null;
  stop: () => void;
}

/** Canvas pixels per CSS pixel at most, as the 2D canvas over it (fitCanvas). */
const MAX_RATIO = 2;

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

/** A program and its uniforms, looked up once. */
function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p) ?? "Shader program failed to link");
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
    return cache.get(name) ?? null;
  };
  return { program: p, uniform };
}

type Program = ReturnType<typeof program>;

/**
 * Starts drawing stars into `canvas`, or returns null where WebGL2 isn't available: the map
 * then draws them on its 2D canvas. Unlike the Milky Way it accepts a software renderer, since
 * the stars are the map. `onLost` is called if the GPU context is lost, after which the layer
 * draws nothing and the map falls back to its 2D canvas.
 */
export function startStarLayer(canvas: HTMLCanvasElement, onLost: () => void): StarLayer | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl || gl.isContextLost()) return null;

  let programs: Record<"stem" | "foot" | "glow" | "marks" | "pick", Program>;
  const instances = gl.createBuffer();
  let count = 0;
  let pickTarget: { framebuffer: WebGLFramebuffer } | null = null;
  try {
    programs = {
      stem: program(gl, STEM_VERTEX, FLAT_FRAGMENT),
      foot: program(gl, FOOT_VERTEX, FLAT_FRAGMENT),
      glow: program(gl, GLOW_VERTEX, GLOW_FRAGMENT),
      marks: program(gl, MARKS_VERTEX, MARKS_FRAGMENT),
      pick: program(gl, PICK_VERTEX, PICK_FRAGMENT),
    };
    // One vertex array for every pass: the quad's corners per vertex, the star per instance.
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STAR_BYTES, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STAR_BYTES, 12);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STAR_BYTES, 16);
    gl.vertexAttribDivisor(3, 1);
  } catch (error) {
    console.error("Stars on the GPU disabled; drawing them on the 2D canvas:", error);
    return null;
  }

  let lost = false;
  const onContextLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    onLost();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  /** The camera's uniforms, shared by every pass, for a view `width` × `height` CSS pixels. */
  const camera = (p: Program, view: StarView) => {
    gl.useProgram(p.program);
    gl.uniform3fv(p.uniform("uEye"), view.eye);
    gl.uniform3fv(p.uniform("uF"), view.forward);
    gl.uniform3fv(p.uniform("uR"), view.right);
    gl.uniform3fv(p.uniform("uU"), view.up);
    gl.uniform1f(p.uniform("uFocal"), view.focal);
    gl.uniform2f(p.uniform("uView"), view.width, view.height);
    gl.uniform1f(p.uniform("uNear"), view.near);
    gl.uniform1f(p.uniform("uReference"), view.reference);
    gl.uniform1f(p.uniform("uCrowd"), view.crowd);
  };

  const quads = () => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

  /** Sizes the canvas to the view at the screen's resolution; returns canvas pixels per CSS pixel. */
  const fit = (view: StarView) => {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    const width = Math.max(1, Math.round(view.width * ratio));
    const height = Math.max(1, Math.round(view.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return canvas.width / Math.max(1, view.width);
  };

  return {
    setStars(data) {
      if (lost) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      gl.bufferData(gl.ARRAY_BUFFER, data.bytes, gl.STATIC_DRAW);
      count = data.count;
    },

    draw(view) {
      if (lost || view.width <= 0 || view.height <= 0) return;
      fit(view);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count || view.stars <= 0) return;
      gl.enable(gl.BLEND);

      // Lines to the plane and their feet, under the stars, laid over what's behind.
      const d = view.density;
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (view.stems > 0) {
        const { stem, foot } = programs;
        camera(stem, view);
        gl.uniform1f(stem.uniform("uAlpha"), d * view.stems);
        quads();
        camera(foot, view);
        gl.uniform1f(foot.uniform("uAlpha"), 0.35 * d * view.stems);
        quads();
      }

      // The glows add up, as the 2D canvas's "lighter".
      const alpha = (0.4 + 0.6 * d) * view.stars;
      gl.blendFunc(gl.ONE, gl.ONE);
      camera(programs.glow, view);
      gl.uniform1f(programs.glow.uniform("uReach"), view.reach);
      gl.uniform1f(programs.glow.uniform("uBody"), view.body);
      gl.uniform1f(programs.glow.uniform("uHalo"), view.halo);
      gl.uniform1f(programs.glow.uniform("uFlare"), view.flare);
      gl.uniform1f(programs.glow.uniform("uAlpha"), alpha);
      quads();

      // Rings, laid over.
      if (!view.marks) return;
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const { marks } = programs;
      camera(marks, view);
      gl.uniform1f(marks.uniform("uAlpha"), alpha);
      gl.uniform1f(marks.uniform("uBody"), view.body);
      const host = view.ringHosts ? (0.15 + 0.85 * d * d) * view.grid : 0;
      gl.uniform1f(marks.uniform("uHostAlpha"), host);
      quads();
    },

    pick(view, x, y) {
      if (lost || !count || view.width <= 0) return null;
      const ratio = fit(view);
      if (!pickTarget) {
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        const color = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        const depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 1, 1);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        pickTarget = { framebuffer };
      }
      // The whole view, shifted so the pixel under the cursor lands on the target's one.
      const px = Math.floor(x * ratio);
      const py = Math.floor((view.height - y) * ratio);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pickTarget.framebuffer);
      gl.viewport(-px, -py, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      camera(programs.pick, view);
      gl.uniform1i(programs.pick.uniform("uBase"), 0);
      quads();
      const out = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const id = out[0] | (out[1] << 8) | (out[2] << 16);
      return id > 0 && id <= count ? id - 1 : null;
    },

    // The context isn't lost on purpose: React may start the layer again on the same canvas
    // (StrictMode does), which then gets the same context back. The canvas frees it.
    stop() {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      lost = true;
    },
  };
}
