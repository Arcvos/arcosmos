export interface RenderLoop {
  /** Draws one frame at the current time. Use after a resize while paused. */
  redraw: () => void;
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
    redraw: () => {
      if (!raf) frame(time, 0);
    },
    stop: () => {
      pause();
      observer.disconnect();
    },
  };
}

/**
 * Matches the canvas backing store to its CSS size times the device pixel ratio, capped at
 * `maxRatio`, times `fraction`. A fraction below 1 suits soft scenes: fewer pixels to shade,
 * upscaled by the browser. It applies to the screen's resolution, not the CSS size, so a
 * denser screen keeps more detail. Returns the scale, in canvas pixels per CSS pixel.
 */
export function fitCanvas(canvas: HTMLCanvasElement, maxRatio: number, fraction = 1): number {
  const box = canvas.getBoundingClientRect();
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
