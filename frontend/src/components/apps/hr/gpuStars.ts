// Draws the H-R diagram's stars with WebGL2, so every frame of a pan or a zoom is drawn at
// the screen's own resolution. It is built as the Milky Way map's star layer is (gaia/
// starlayer/): each star is an instance of a quad, their light adds up in a half-float
// target, and one pass lays the sums onto the canvas. What differs is the look, which is
// splat.ts's: the shaders below are its accumulate and toneMap, so the picture is the same
// whichever draws it, and a change to one is a change to both.
import { freeRemoved } from "#/lib/canvas";
import {
  createLightTarget,
  createProgram,
  freeLightTarget,
  FULL_VIEW_VERTEX,
  type Program,
} from "#/lib/webgl";
import type { StarPainter, StarScene } from "./painter";
import { zoomOf, type Plotted } from "./plot";
import {
  LEAST_WEIGHT,
  pointOf,
  pointRadius,
  STAR_LIGHT,
  UNSELECTED,
  WHITEN_FROM,
  WHITEN_MOST,
  WHITEN_SCALE,
} from "./splat";

/** Bytes per star: its BP - RP and absolute G, 2 × float32, then its color, 3 × uint8, and a spare. */
export const STAR_BYTES = 12;

/** The stars the filters show, packed for the GPU: the hidden ones aren't sent. */
export function packStars(p: Plotted, mask: Uint8Array): { count: number; bytes: ArrayBuffer } {
  let count = 0;
  for (let i = 0; i < p.count; i++) count += mask[i] ? 1 : 0;
  const bytes = new ArrayBuffer(count * STAR_BYTES);
  const floats = new Float32Array(bytes);
  const u8 = new Uint8Array(bytes);
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const f = (n * STAR_BYTES) / 4;
    floats[f] = p.bpRp[i];
    floats[f + 1] = p.absoluteG[i];
    const b = n * STAR_BYTES + 8;
    u8[b] = p.rgb[i * 3];
    u8[b + 1] = p.rgb[i * 3 + 1];
    u8[b + 2] = p.rgb[i * 3 + 2];
    n++;
  }
  return { count, bytes };
}

const glsl = (n: number) => n.toFixed(6);

/**
 * A star at its place, as a quad over the pixels its light reaches. Pixels count from the top
 * left, as the CPU's do, and only gl_Position turns them over.
 */
const STAR_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aPlace;
layout(location = 2) in vec3 aColor;
// The view's top left corner, and canvas pixels per magnitude of color and of absolute G.
uniform vec2 uFrom;
uniform vec2 uPerMag;
// The canvas, and how far a star's light reaches, in pixels.
uniform vec2 uSize;
uniform float uReach;
// The light at a star's middle.
uniform float uLight;
// A soft point's middle is a pixel's (accumulate); a disc is placed where it lies.
uniform bool uDisc;
// The selected box as its least and greatest corners, if there is one.
uniform bool uSelecting;
uniform vec4 uSelected;
out vec2 vPx;
flat out vec3 vLight;
void main() {
  vec2 at = (aPlace - uFrom) * uPerMag;
  if (!uDisc) at = floor(at) + 0.5;
  vPx = aCorner * uReach;
  vec2 clip = (at + vPx) / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  bool selected = !uSelecting
    || (all(greaterThanEqual(aPlace, uSelected.xy)) && all(lessThanEqual(aPlace, uSelected.zw)));
  vLight = aColor * uLight * (selected ? 1.0 : ${glsl(UNSELECTED)});
}`;

/** A star's light at a pixel, added to the others' there (accumulate, accumulateDiscs). */
const STAR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vPx;
flat in vec3 vLight;
uniform bool uDisc;
// A soft point's 1 / (2 sigma^2); a disc's outer radius, and the width its edge fades over.
uniform float uFall;
uniform vec2 uEdge;
out vec4 outColor;
void main() {
  float weight;
  if (uDisc) {
    weight = clamp((uEdge.x - length(vPx)) / uEdge.y, 0.0, 1.0);
  } else {
    weight = exp(-dot(vPx, vPx) * uFall);
    if (weight < ${glsl(LEAST_WEIGHT)}) weight = 0.0;
  }
  outColor = vec4(vLight * weight, 0.0);
}`;

/**
 * The sums onto the canvas (toneMap): as opaque as the strongest channel is bright, through
 * 1 - e^-m, in the stars' own color, which turns toward white only in a dense crowd.
 */
const TONE_FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D uSums;
out vec4 outColor;
void main() {
  vec3 sum = texelFetch(uSums, ivec2(gl_FragCoord.xy), 0).rgb;
  float most = max(sum.r, max(sum.g, sum.b));
  if (most <= 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float white = most <= ${glsl(WHITEN_FROM)}
    ? 0.0
    : min(${glsl(WHITEN_MOST)}, log(most / ${glsl(WHITEN_FROM)}) * ${glsl(WHITEN_SCALE)});
  // Premultiplied, as the canvas is.
  outColor = vec4(mix(sum / most, vec3(1.0), white), 1.0) * (1.0 - exp(-most));
}`;

/**
 * Starts drawing the stars into `canvas` on the GPU, or returns null where it can't: no WebGL2,
 * only a software renderer, which is slower at this than splat.ts is, or no float target.
 * `onLost` is called if the GPU context is lost, after which this draws nothing.
 */
export function gpuStars(canvas: HTMLCanvasElement, onLost: () => void): StarPainter | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl || gl.isContextLost()) return null;
  if (!gl.getExtension("EXT_color_buffer_float")) return null;
  // One pixel to begin with, which says whether there can be one at all.
  let sums = createLightTarget(gl, 1, 1);
  if (!sums) return null;

  let programs: Record<"star" | "tone", Program>;
  const emptyVao = gl.createVertexArray();
  const starVao = gl.createVertexArray();
  const stars = gl.createBuffer();
  try {
    programs = {
      star: createProgram(gl, STAR_VERTEX, STAR_FRAGMENT),
      tone: createProgram(gl, FULL_VIEW_VERTEX, TONE_FRAGMENT),
    };
  } catch (error) {
    console.error("The diagram's stars aren't drawn on the GPU:", error);
    return null;
  }
  // A quad's corners per vertex, a star per instance.
  gl.bindVertexArray(starVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, stars);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STAR_BYTES, 0);
  gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, STAR_BYTES, 8);
  gl.vertexAttribDivisor(1, 1);
  gl.vertexAttribDivisor(2, 1);
  for (const location of [0, 1, 2]) gl.enableVertexAttribArray(location);
  gl.bindVertexArray(null);

  let lost = false;
  const onContextLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    onLost();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  /** The stars on the GPU: whose they are, and how many. */
  let held: { plotted: Plotted; mask: Uint8Array; count: number } | null = null;
  const hold = ({ plotted, mask }: StarScene) => {
    if (held?.plotted === plotted && held.mask === mask) return held.count;
    const { count, bytes } = packStars(plotted, mask);
    gl.bindBuffer(gl.ARRAY_BUFFER, stars);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    held = { plotted, mask, count };
    return count;
  };

  const sumsOf = (width: number, height: number) => {
    if (sums?.width === width && sums.height === height) return sums;
    if (sums) freeLightTarget(gl, sums);
    sums = createLightTarget(gl, width, height);
    return sums;
  };

  /** Adds the shown stars' light up in the target bound. */
  const addUp = (scene: StarScene, width: number, height: number, scale: number) => {
    const { view, shown, selection } = scene;
    const count = hold(scene);
    const { program, uniform } = programs.star;
    const point = pointOf(pointRadius(zoomOf(view), shown, scale));
    gl.useProgram(program);
    gl.uniform2f(uniform("uFrom"), view.x0, view.y0);
    gl.uniform2f(uniform("uPerMag"), width / (view.x1 - view.x0), height / (view.y1 - view.y0));
    gl.uniform2f(uniform("uSize"), width, height);
    if ("radius" in point) {
      const outer = point.radius + point.edge / 2;
      gl.uniform1i(uniform("uDisc"), 1);
      gl.uniform1f(uniform("uReach"), outer);
      gl.uniform2f(uniform("uEdge"), outer, point.edge);
      gl.uniform1f(uniform("uLight"), point.light);
    } else {
      gl.uniform1i(uniform("uDisc"), 0);
      gl.uniform1f(uniform("uReach"), point.reach + 0.5);
      gl.uniform1f(uniform("uFall"), 1 / (2 * point.sigma ** 2));
      gl.uniform1f(uniform("uLight"), STAR_LIGHT);
    }
    gl.uniform1i(uniform("uSelecting"), selection ? 1 : 0);
    if (selection)
      gl.uniform4f(uniform("uSelected"), selection.x0, selection.y0, selection.x1, selection.y1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(starVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.disable(gl.BLEND);
  };

  return {
    // A 4K screen's.
    maxPixels: 8_300_000,
    movingScale: 1,
    draw(scene, width, height, scale) {
      if (lost) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      const target = scene && sumsOf(width, height);
      if (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.clear(gl.COLOR_BUFFER_BIT);
        addUp(scene, width, height, scale);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!target) return;
      const { program, uniform } = programs.tone;
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.uniform1i(uniform("uSums"), 0);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },
    stop() {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      lost = true;
      freeRemoved(canvas);
    },
  };
}
