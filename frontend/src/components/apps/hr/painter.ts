// What draws the H-R diagram's stars: the GPU (gpuStars.ts), or, where the browser has none to
// give, the processor (cpuStars, below). Both draw one picture, by splat.ts's rules.
import { zoomOf, type Box, type Plotted, type View } from "./plot";
import { accumulate, pointOf, pointRadius, toneMap } from "./splat";

/** The stars to draw, and the view of them. */
export interface StarScene {
  plotted: Plotted;
  /** 1 for each plotted star to draw. */
  mask: Uint8Array;
  /** How many that is, which sizes them. */
  shown: number;
  view: View;
  /** Stars outside it are dimmed. */
  selection: Box | null;
}

export interface StarPainter {
  /** It draws at most this many pixels, however dense the screen. */
  maxPixels: number;
  /** The share of that resolution, each way, it can draw at while the view moves: 1 is all. */
  movingScale: number;
  /**
   * Draws the scene, or clears the canvas without one, at `width` by `height` canvas pixels,
   * `scale` of them to a CSS pixel.
   */
  draw: (scene: StarScene | null, width: number, height: number, scale: number) => void;
  stop: () => void;
}

/**
 * Draws the stars on the processor, into an ImageData. A frame costs about 10 ms per million
 * pixels, so it draws fewer than the GPU does, and half as many each way while the view moves.
 */
export function cpuStars(canvas: HTMLCanvasElement): StarPainter | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  let buffers: { sums: Float32Array; image: ImageData } | null = null;
  return {
    maxPixels: 2_000_000,
    movingScale: 0.5,
    draw(scene, width, height, scale) {
      if (!buffers || canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        buffers = {
          sums: new Float32Array(width * height * 3),
          image: ctx.createImageData(width, height),
        };
      }
      if (!scene) {
        ctx.clearRect(0, 0, width, height);
        return;
      }
      const { plotted, mask, shown, view, selection } = scene;
      const point = pointOf(pointRadius(zoomOf(view), shown, scale));
      accumulate(buffers.sums, width, height, plotted, mask, view, point, selection);
      toneMap(buffers.sums, buffers.image.data);
      ctx.putImageData(buffers.image, 0, 0);
    },
    stop() {
      buffers = null;
    },
  };
}
