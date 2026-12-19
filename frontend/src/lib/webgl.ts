// WebGL2 pieces that renderers drawing stars share: the Milky Way map's stars
// (components/apps/gaia/starlayer/) and the H-R diagram's (components/apps/hr/gpuStars.ts).
// Both add each star's light up in a float target, then lay the sums onto the canvas through
// a curve of their own.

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

/** A program and its uniforms, looked up once. Throws where a shader doesn't build. */
export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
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

export type Program = ReturnType<typeof createProgram>;

/** Where stars' light adds up (createLightTarget), `width` by `height` canvas pixels. */
export interface LightTarget {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

/**
 * A target of half floats: thousands of stars on one pixel never clip, and millions of faint
 * ones, each far below what 8 bits can hold, still add up. Null where the GPU can't draw into
 * one. It needs EXT_color_buffer_float, which the caller asks for once.
 */
export function createLightTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): LightTarget | null {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const target = { framebuffer, texture, width, height };
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) return target;
  freeLightTarget(gl, target);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return null;
}

export function freeLightTarget(gl: WebGL2RenderingContext, target: LightTarget) {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

/**
 * One triangle over the whole view, for a pass that reads every pixel of a light target: three
 * vertices, with no attributes (an empty vertex array).
 */
export const FULL_VIEW_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
