import { SHADE_FRAGMENT, TRACE_FRAGMENT, VERTEX } from "./blackHoleShaders";

/** View of the hole, in canvas heights: center from the canvas center (y up) and shadow radius. */
export interface BlackHoleView {
  centerX: number;
  centerY: number;
  shadowRadius: number;
}

/**
 * 0 gives the symmetric disk from Interstellar, 1 the full relativistic beaming a real
 * observer would see (the side rotating toward the camera far brighter and bluer).
 */
const DOPPLER = 0.35;

/**
 * The bloom was tuned on a 1080p desktop: 0.7 canvas pixels per CSS pixel, with a shadow
 * radius of about 63 canvas pixels. Its mip levels shift so the glow keeps that size on
 * screen at any resolution, but never grows wider relative to the hole than it is there.
 * On a phone the hole is half as big, and a glow of the desktop's size blurs the disk.
 */
const BLOOM_PIXEL_RATIO = 0.7;
const BLOOM_SHADOW_PIXELS = 63;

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
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  return { program, uniform };
}

/**
 * Two-pass renderer. `trace` follows light around the hole once per resize or move and
 * stores the result in four half-float textures; `draw` colors each frame from them.
 * Throws if the device can't render to half-float textures, so the caller can fall back.
 */
export function createBlackHoleRenderer(gl: WebGL2RenderingContext) {
  if (
    !gl.getExtension("EXT_color_buffer_float") &&
    !gl.getExtension("EXT_color_buffer_half_float")
  ) {
    throw new Error("Rendering to half-float textures is not supported");
  }
  const trace = link(gl, TRACE_FRAGMENT);
  const shade = link(gl, SHADE_FRAGMENT);

  // One oversized triangle covers the viewport.
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const framebuffer = gl.createFramebuffer();
  // near hit, far hit, sky direction, glow with the photon ring in alpha (mipmapped for bloom)
  let targets: WebGLTexture[] = [];
  let width = 0;
  let height = 0;

  const allocate = (w: number, h: number) => {
    for (const texture of targets) gl.deleteTexture(texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    targets = [0, 1, 2, 3].map((i) => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const glow = i === 3;
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        glow ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, glow ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
      return texture;
    });
    gl.drawBuffers([0, 1, 2, 3].map((i) => gl.COLOR_ATTACHMENT0 + i));
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`Framebuffer incomplete (${status})`);
    width = w;
    height = h;
  };

  gl.useProgram(shade.program);
  ["uNear", "uFar", "uSky", "uGlow"].forEach((name, unit) =>
    gl.uniform1i(shade.uniform(name), unit),
  );

  let current: BlackHoleView = { centerX: 0, centerY: 0, shadowRadius: 0.1 };
  let bloomLod = 0;

  return {
    /**
     * Re-traces light paths. Call when the canvas size or the view changes. `pixelRatio` is
     * canvas pixels per CSS pixel, as `fitCanvas` returns.
     */
    trace(w: number, h: number, view: BlackHoleView, pixelRatio: number) {
      if (w !== width || h !== height) allocate(w, h);
      current = view;
      bloomLod = Math.min(
        Math.log2(pixelRatio / BLOOM_PIXEL_RATIO),
        Math.log2((view.shadowRadius * h) / BLOOM_SHADOW_PIXELS),
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, w, h);
      gl.useProgram(trace.program);
      gl.uniform2f(trace.uniform("uRes"), w, h);
      gl.uniform2f(trace.uniform("uCenter"), view.centerX, view.centerY);
      gl.uniform1f(trace.uniform("uScale"), view.shadowRadius);
      gl.uniform1f(trace.uniform("uDoppler"), DOPPLER);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, targets[3]);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    /** Draws one frame to the canvas at `time` seconds. */
    draw(time: number) {
      if (!width) return;
      gl.viewport(0, 0, width, height);
      gl.useProgram(shade.program);
      targets.forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      gl.uniform2f(shade.uniform("uRes"), width, height);
      gl.uniform2f(shade.uniform("uCenter"), current.centerX, current.centerY);
      gl.uniform1f(shade.uniform("uScale"), current.shadowRadius);
      gl.uniform1f(shade.uniform("uTime"), time % 3600);
      gl.uniform1f(shade.uniform("uDoppler"), DOPPLER);
      gl.uniform1f(shade.uniform("uBloomLod"), bloomLod);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
