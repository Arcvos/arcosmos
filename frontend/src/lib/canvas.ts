export interface RenderLoop {
  /**
   * Draws one frame at the current time. Use after a resize while paused. While it runs, the
   * next frame is soon enough, unless `now`: a resize clears the canvas, which would show
   * blank until then.
   */
  redraw: (now?: boolean) => void;
  stop: () => void;
}

interface RenderLoopOptions {
  /** Scene time, in seconds, when the loop first starts. */
  startTime?: number;
  /** Scene time drawn as a single still frame when the user prefers reduced motion. */
  restTime?: number;
  /**
   * Upper bound on frames drawn per second. Without it, a 144 or 165 Hz display redraws
   * two to three times more often than a 60 Hz one for the same animation. A function is
   * asked before each frame, for a scene that sometimes needs more.
   */
  maxFps?: number | (() => number);
}

/**
 * Calls `frame` on animation frames while `target` is on screen, and pauses it when
 * scrolled away. With reduced motion it draws one still frame and never animates.
 */
export function startRenderLoop(
  target: Element,
  frame: (time: number, delta: number) => void,
  { startTime = 0, restTime = startTime, maxFps = 60 }: RenderLoopOptions = {},
): RenderLoop {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A little under the frame interval, so jitter in rAF timestamps doesn't skip frames
  // that should be drawn (for example every frame at 60 Hz with maxFps 60).
  const minInterval = () => 1000 / (typeof maxFps === "function" ? maxFps() : maxFps) - 2;
  let time = reduced ? restTime : startTime;
  let raf = 0;
  let lastDraw = 0;

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const elapsed = now - lastDraw;
    if (elapsed < minInterval()) return;
    lastDraw = now;
    const delta = Math.min(0.1, elapsed / 1000);
    time += delta;
    frame(time, delta);
  };
  const play = () => {
    if (raf || reduced) return;
    lastDraw = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? play() : pause()));
  observer.observe(target);
  frame(time, 0);

  return {
    redraw: (now = false) => {
      if (now || !raf) frame(time, 0);
    },
    stop: () => {
      pause();
      observer.disconnect();
    },
  };
}

/**
 * An element's size as it's laid out, in CSS pixels, fractions kept. Not as a transform shows
 * it, which is what getBoundingClientRect gives: a dialog that opens by growing from nothing
 * would start its canvas at no size, and no ResizeObserver tells of a transform.
 */
export function layoutSize(element: Element): { width: number; height: number } {
  const { width, height } = getComputedStyle(element);
  // An element that isn't laid out (display: none) gives its style's own words, such as "100%".
  const px = (length: string) => (length.endsWith("px") ? parseFloat(length) : 0);
  return { width: px(width), height: px(height) };
}

/**
 * Matches the canvas backing store to its CSS size times the device pixel ratio, capped at
 * `maxRatio`, times `fraction`. A fraction below 1 suits soft scenes: fewer pixels to shade,
 * upscaled by the browser. It applies to the screen's resolution, not the CSS size, so a
 * denser screen keeps more detail. Returns the scale, in canvas pixels per CSS pixel.
 */
export function fitCanvas(canvas: HTMLCanvasElement, maxRatio: number, fraction = 1): number {
  const box = layoutSize(canvas);
  const scale = Math.min(window.devicePixelRatio || 1, maxRatio) * fraction;
  const width = Math.max(1, Math.round(box.width * scale));
  const height = Math.max(1, Math.round(box.height * scale));
  // Assigning a size clears the canvas, even an unchanged one.
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return scale;
}

/**
 * Frees a removed canvas's WebGL context now, not when the canvas is collected. A browser holds
 * only so many (Chrome about 16), then drops the oldest: in the Gaia viewer, where each pick
 * draws a portrait, the map's own. Only once the canvas has left the page: React may run an
 * effect twice on one canvas (StrictMode), which gets the same context back.
 */
export function freeRemoved(canvas: HTMLCanvasElement) {
  setTimeout(() => {
    if (canvas.isConnected) return;
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  });
}

/** Whether the reader asks for less motion: a drawing then goes straight to where it would end. */
export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Deterministic PRNG (mulberry32), so every visitor sees the same starfield. */
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Approximately normal random numbers (sum of four uniforms), mean 0 and deviation 1. */
export function gaussian(random: () => number): () => number {
  return () => (random() + random() + random() + random() - 2) / 0.5775;
}
