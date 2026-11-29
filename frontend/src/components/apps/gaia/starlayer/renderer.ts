// Draws the Gaia map's stars with WebGL2, on a canvas between the Milky Way's (galaxy/) and
// the 2D canvas on top, which rings and names the hovered star (map.ts).
//
// Every star is drawn alike, as a point of light (psf.ts): the Gaia field's nodes (field/),
// and the map's own stars, the nearby-stars catalogs' and the Sun, as one more node of the
// same records (OWN_NODE, field/pick.ts, ownRecords). Each node is one instanced call from its
// own buffer and vertex array; their light adds up in a half-float target, laid onto the
// canvas through a soft curve. Picking draws each star's node and place into a one-pixel
// target under the cursor.
import { colorTable, COLOR_ENTRIES } from "../field/colors";
import type { FieldDraw } from "../field/loader";
import { RECORD_BYTES } from "../field/octree";
import type { Vec3 } from "../stars";
import {
  COMPOSE_FRAGMENT,
  COMPOSE_VERTEX,
  FIELD_FRAGMENT,
  FIELD_PICK_VERTEX,
  FIELD_VERTEX,
  PICK_FIELD,
  PICK_FRAGMENT,
} from "./shaders";

/** The node the map's own stars are drawn as, among the field's (whose ids index the octree). */
export const OWN_NODE = 0xffffffff;

/** The view's size, CSS pixels. */
export interface ViewSize {
  width: number;
  height: number;
}

/** How the stars are drawn (map.ts, fieldView). */
export interface FieldView extends ViewSize {
  /** The camera, heliocentric: its place from the Sun, and its axes. */
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  focal: number;
  near: number;
  /** How strong the luminous stars' flares are (flare.ts), 0 to 1. */
  flare: number;
  /** How much of the stars show, 0 to 1. */
  alpha: number;
  /**
   * The apparent magnitude at which a star's light, summed over its pixels, is 1 (psf.ts):
   * the exposure. And the magnitude at which a star is gone.
   */
  full: number;
  cut: number;
  /** How bright the added light is laid onto the canvas (COMPOSE_FRAGMENT). */
  gain: number;
}

/** The nodes to draw this frame (field/loader.ts, and OWN_NODE), and how. */
export interface FieldPass {
  view: FieldView;
  draws: readonly FieldDraw[];
}

export interface StarLayer {
  /** Draws the nodes `field` names, or clears the canvas. */
  draw: (size: ViewSize, field: FieldPass | null) => void;
  /** Keeps a node on the GPU: its records, as the octree has them. */
  uploadField: (id: number, bytes: ArrayBuffer, count: number) => void;
  freeField: (id: number) => void;
  /**
   * The star under (x, y), CSS pixels from the canvas's top left, among the nodes `field`
   * draws, if any. The nearest, measured in each one's reach, wins.
   */
  pick: (size: ViewSize, x: number, y: number, field: FieldPass | null) => Picked | null;
  stop: () => void;
}

/** A star picked: its node's id and its place in the node, with its record read back. */
export interface Picked {
  node: number;
  index: number;
  record: Uint8Array;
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
 * then draws its own stars on its 2D canvas, and there is no field. Unlike the Milky Way it
 * accepts a software renderer, since the stars are the map. `onLost` is called if the GPU
 * context is lost, after which the layer draws nothing and the map falls back to its 2D canvas.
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

  let programs: Record<"field" | "fieldPick" | "compose", Program>;
  const corners = gl.createBuffer();
  const colors = gl.createTexture();
  const emptyVao = gl.createVertexArray();
  /**
   * The nodes on the GPU, a buffer and a vertex array each, so drawing one binds one thing:
   * with a hundred or more nodes a frame, pointing the attributes at each node's buffer took
   * most of the frame's time in JavaScript.
   */
  const nodes = new Map<
    number,
    { buffer: WebGLBuffer; vao: WebGLVertexArrayObject; count: number }
  >();
  /**
   * Where the light adds up: half floats, so millions of faint stars, each far below what 8
   * bits can hold, still add up to the haze they make. Without float targets
   * (EXT_color_buffer_float) the stars are drawn straight onto the canvas instead.
   */
  let floatTargets = gl.getExtension("EXT_color_buffer_float") !== null;
  let light: { framebuffer: WebGLFramebuffer; texture: WebGLTexture; w: number; h: number } | null =
    null;
  let pickTarget: { framebuffer: WebGLFramebuffer } | null = null;
  try {
    programs = {
      field: program(gl, FIELD_VERTEX, FIELD_FRAGMENT),
      fieldPick: program(gl, FIELD_PICK_VERTEX, PICK_FRAGMENT),
      compose: program(gl, COMPOSE_VERTEX, COMPOSE_FRAGMENT),
    };
    // A quad's corners, for every node (uploadField).
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    // The colors, by BP - RP (field/colors.ts), read with texelFetch.
    gl.bindTexture(gl.TEXTURE_2D, colors);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      COLOR_ENTRIES,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      colorTable(),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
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

  /** Sizes the canvas to the view at the screen's resolution; returns canvas pixels per CSS pixel. */
  const fit = (size: ViewSize) => {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    const width = Math.max(1, Math.round(size.width * ratio));
    const height = Math.max(1, Math.round(size.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return canvas.width / Math.max(1, size.width);
  };

  /** The float target for the light, the canvas's size; null where there can't be one. */
  const lightTarget = () => {
    if (!floatTargets) return null;
    if (light && light.w === canvas.width && light.h === canvas.height) return light;
    if (light) {
      gl.deleteFramebuffer(light.framebuffer);
      gl.deleteTexture(light.texture);
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      canvas.width,
      canvas.height,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      console.warn("No float target for the stars; drawing them on the canvas directly.");
      floatTargets = false;
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      light = null;
      return null;
    }
    light = { framebuffer, texture, w: canvas.width, h: canvas.height };
    return light;
  };

  /** The uniforms the two programs share (FIELD_HEAD in shaders.ts). */
  const uniforms = (p: Program, view: FieldView, ratio: number) => {
    gl.useProgram(p.program);
    gl.uniform3fv(p.uniform("uEye"), view.eye);
    gl.uniform3fv(p.uniform("uF"), view.forward);
    gl.uniform3fv(p.uniform("uR"), view.right);
    gl.uniform3fv(p.uniform("uU"), view.up);
    gl.uniform1f(p.uniform("uFocal"), view.focal);
    gl.uniform2f(p.uniform("uView"), view.width, view.height);
    gl.uniform1f(p.uniform("uNear"), view.near);
    gl.uniform1f(p.uniform("uFull"), view.full);
    gl.uniform1f(p.uniform("uCut"), view.cut);
    gl.uniform1f(p.uniform("uDevice"), ratio);
  };

  /** Each node's stars, added up; its alpha is how far it has faded in. */
  const drawStars = ({ view, draws }: FieldPass, ratio: number) => {
    const p = programs.field;
    uniforms(p, view, ratio);
    gl.uniform1f(p.uniform("uFlare"), view.flare);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, colors);
    gl.uniform1i(p.uniform("uColors"), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const alpha = p.uniform("uAlpha");
    // Most nodes have faded in fully, so their alpha is the same: set it only when it changes.
    let set = -1;
    for (const d of draws) {
      const node = nodes.get(d.id);
      if (!node) continue;
      gl.bindVertexArray(node.vao);
      const a = view.alpha * d.alpha;
      if (a !== set) {
        gl.uniform1f(alpha, a);
        set = a;
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, node.count);
    }
    gl.bindVertexArray(null);
  };

  return {
    uploadField(id, bytes, n) {
      if (lost) return;
      // The quad's corners per vertex, the node's records per instance.
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, RECORD_BYTES, 0);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, RECORD_BYTES, 12);
      gl.vertexAttribPointer(3, 1, gl.SHORT, false, RECORD_BYTES, 16);
      gl.vertexAttribPointer(4, 1, gl.UNSIGNED_BYTE, false, RECORD_BYTES, 18);
      for (const loc of [1, 2, 3, 4]) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribDivisor(loc, 1);
      }
      gl.bindVertexArray(null);
      const old = nodes.get(id);
      if (old) {
        gl.deleteVertexArray(old.vao);
        gl.deleteBuffer(old.buffer);
      }
      nodes.set(id, { buffer, vao, count: n });
    },

    freeField(id) {
      const node = nodes.get(id);
      if (!node) return;
      if (!lost) {
        gl.deleteVertexArray(node.vao);
        gl.deleteBuffer(node.buffer);
      }
      nodes.delete(id);
    },

    draw(size, field) {
      if (lost || size.width <= 0 || size.height <= 0) return;
      const ratio = fit(size);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!field || !field.draws.length || field.view.alpha <= 0) return;
      const target = lightTarget();
      if (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      drawStars(field, ratio);
      if (!target) return;
      // The added light onto the canvas, through 1 - e^-x (COMPOSE_FRAGMENT).
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const c = programs.compose;
      gl.bindVertexArray(emptyVao);
      gl.useProgram(c.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.uniform1i(c.uniform("uLight"), 0);
      gl.uniform1f(c.uniform("uGain"), field.view.gain);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },

    pick(size, x, y, field) {
      const draws = field && field.view.alpha > 0 ? field.draws : [];
      if (lost || !field || size.width <= 0 || !draws.length) return null;
      const ratio = fit(size);
      if (!pickTarget) {
        // Integers: the kind of star, its node, and its place in the node.
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        const color = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA32UI, 1, 1);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        const depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 1, 1);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        pickTarget = { framebuffer };
      }
      // The whole view, shifted so the pixel under the cursor lands on the target's one.
      const px = Math.floor(x * ratio);
      const py = Math.floor((size.height - y) * ratio);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pickTarget.framebuffer);
      gl.viewport(-px, -py, canvas.width, canvas.height);
      gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4));
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      const p = programs.fieldPick;
      uniforms(p, field.view, ratio);
      const node = p.uniform("uNode");
      const alpha = p.uniform("uAlpha");
      for (const d of draws) {
        const n = nodes.get(d.id);
        if (!n) continue;
        gl.bindVertexArray(n.vao);
        gl.uniform1ui(node, d.id);
        gl.uniform1f(alpha, field.view.alpha * d.alpha);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n.count);
      }
      const out = new Uint32Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, out);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindVertexArray(null);
      if (out[0] !== PICK_FIELD) return null;
      // The star's record, read back from its node's buffer.
      const n = nodes.get(out[1]);
      if (!n || out[2] >= n.count) return null;
      const record = new Uint8Array(RECORD_BYTES);
      gl.bindBuffer(gl.COPY_READ_BUFFER, n.buffer);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, out[2] * RECORD_BYTES, record);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      return { node: out[1], index: out[2], record };
    },

    // The context isn't lost on purpose: React may start the layer again on the same canvas
    // (StrictMode does), which then gets the same context back. The canvas frees it.
    stop() {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      lost = true;
    },
  };
}
