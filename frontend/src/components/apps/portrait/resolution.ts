// How many pixels a portrait renders. Each runs a shader on every pixel, so a large screen at
// its full resolution costs millions of them a frame. Until 2026-12-14 every portrait rendered
// at most BASE_PIXELS, and a 1440p or 4K screen stretched that 1.7 to 2.7 times, blurring the
// surface. Now it renders as many as the screen has, and where the GPU has time to spare,
// exactly twice as many each way (supersampled), up to what it shades in a quarter of its
// time, which it measures (gpuTimer, or waitTimer where the browser can't time the GPU).

/** The most pixels any portrait rendered before: about a 1280 by 900 frame. */
export const BASE_PIXELS = 1_150_000;
/** The most it renders at the screen's own pixels, a 4K screen's. */
export const MAX_PIXELS = 8_300_000;
/**
 * The most it renders supersampled: a 1440p frame at twice its pixels each way is 13.3
 * million. Each pixel costs the canvas 8 to 12 bytes (no depth, alpha or multisampling,
 * kept in two or three buffers), so this is at most about 130 to 190 MB. Chrome won't make a
 * WebGL canvas past about 33.5 million: 4× of a 1440p frame was given 8073 by 4109.
 */
export const MAX_SUPERSAMPLED = 16_000_000;
/**
 * Canvas pixels per CSS pixel at most at the screen's own: a phone's or a Mac's screen at
 * twice its CSS pixels is drawn at them, as the budget allows. It was 1.25.
 */
export const MAX_RATIO = 2;
/**
 * The share of the GPU's time a portrait may take, drawing at its frame rate: a quarter, so
 * about 8 ms a frame at 30 frames a second, 4 ms at the scale chain's 60, leaving three
 * quarters of each frame free. An RTX 3070 shades a star at about 0.3 ms a million pixels,
 * so it draws a 1440p frame supersampled; an M1's or an Iris Xe's GPU, about 2.5 ms
 * (estimated from their throughput, not measured), about 3 million.
 */
export const GPU_SHARE = 0.25;

/** Frames whose median cost decides a step. */
const WINDOW = 9;
/** No two steps within this long, ms. */
const COOLDOWN_MS = 1000;
/** A frame's cost past this many times the budget steps down; under LOW, up. */
const HIGH = 1.3;
const LOW = 0.7;
/** A step aims at this share of the budget, leaving room for a costlier view. */
const AIM = 0.85;
/** A step up smaller than this factor isn't worth the change in sharpness. */
const MIN_STEP_UP = 1.15;
/** After a step down, no step up past where it stepped from for this long, ms. */
const BLOCK_MS = 30_000;

/** The pixels a canvas of `cssPixels` renders at `ratio` canvas pixels per CSS pixel. */
function at(cssPixels: number, ratio: number) {
  return cssPixels * ratio * ratio;
}

/** The canvases a portrait may render for a screen (pixelRange). */
export interface PixelRange {
  /**
   * What it rendered before: the screen at up to 1.25 canvas pixels per CSS pixel, at most
   * BASE_PIXELS. It never renders fewer, and the shaders' looks are set on it (uScale in
   * shaders.ts).
   */
  base: number;
  /**
   * Twice that, which the shader, half as costly since, shades in the time `base` took: where
   * it starts.
   */
  start: number;
  /** The screen's own pixels, up to MAX_RATIO and MAX_PIXELS. */
  native: number;
  /**
   * The most it renders: twice the screen's own pixels each way, where those aren't capped and
   * that stays within MAX_SUPERSAMPLED; else `native`. Nothing between the two: a browser
   * scales a canvas down to the screen smoothly only by exactly 2 (at 3 it aliases, and at
   * an uneven factor it blurs).
   */
  top: number;
  /** The screen's own pixels, uncapped. */
  screen: number;
}

/** The canvases a portrait may render for `cssPixels` CSS pixels at a device pixel ratio `dpr`. */
export function pixelRange(cssPixels: number, dpr: number): PixelRange {
  const screen = at(cssPixels, dpr);
  const native = Math.min(at(cssPixels, Math.min(dpr, MAX_RATIO)), MAX_PIXELS);
  const base = Math.min(at(cssPixels, Math.min(dpr, 1.25)), BASE_PIXELS, native);
  const top = native >= screen && 4 * screen <= MAX_SUPERSAMPLED ? 4 * screen : native;
  return { base, start: Math.min(2 * base, native), native, top, screen };
}

/**
 * Chooses how many pixels to render from the GPU time frames take: down when the median of
 * the last few costs more than its budget, up when it costs well under. The cost per pixel
 * varies with the view (a star filling the frame costs more than one with sky around it), so
 * it's measured as it goes, at most a step a second. A step down closes the level it left
 * for half a minute, so it doesn't climb back into the same cost. It supersamples only from
 * the screen's own pixels, once it has measured them, and only where a frame of it would take
 * what any step aims at (AIM), leaving room for a costlier view and the browser scaling it down.
 */
export class ResolutionGovernor {
  private costs: number[] = [];
  private changedAt = -Infinity;
  private blockedAbove = Infinity;
  private blockedUntil = 0;
  /** The last step taken, for the perf readout. */
  last: { from: number; to: number; at: number } | null = null;

  /** `budgetMs` is the GPU time a frame may take; `pixels` where it starts. */
  constructor(
    readonly budgetMs: number,
    public pixels: number,
  ) {}

  /**
   * Keeps `pixels` within the screen's range: never under `base`, and past `native` only at
   * `top`. A screen that grew starts again from its own pixels, a step under its new `top`.
   */
  fit(range: PixelRange) {
    let pixels = this.pixels;
    if (pixels > range.native)
      pixels = range.top > range.native && pixels >= range.top ? range.top : range.native;
    this.pixels = Math.max(pixels, range.base);
    return this.pixels;
  }

  /** What a frame costs now, from the frames measured since the last step, ms. */
  frameMs() {
    return this.costs.length ? median(this.costs) * this.pixels : null;
  }

  /**
   * A frame took `ms` of GPU time at `pixels` (the pixels it was drawn at, which may be an
   * earlier step's), at `now` (performance.now()), with the screen's range of `range`.
   * Returns the pixels to render from now on, or null to keep them.
   */
  sample(ms: number, pixels: number, now: number, range: PixelRange) {
    if (!(ms > 0) || !(pixels > 0)) return null;
    this.costs.push(ms / pixels);
    if (this.costs.length > WINDOW) this.costs.shift();
    if (this.costs.length < WINDOW || now - this.changedAt < COOLDOWN_MS) return null;

    const perPixel = median(this.costs);
    const frame = perPixel * this.pixels;
    const aim = (AIM * this.budgetMs) / perPixel;
    let next: number | null = null;
    if (frame > HIGH * this.budgetMs && this.pixels > range.base) {
      // From 2× straight to the screen's own or under: nothing between is sharper.
      next = Math.min(range.native, Math.max(range.base, Math.min(aim, this.pixels / MIN_STEP_UP)));
      this.blockedAbove = this.pixels;
      this.blockedUntil = now + BLOCK_MS;
    } else if (frame < LOW * this.budgetMs && this.pixels < range.top) {
      const blocked = now < this.blockedUntil ? this.blockedAbove : Infinity;
      let up = Math.min(range.native, aim, blocked / MIN_STEP_UP);
      if (
        this.pixels >= range.native &&
        range.top < blocked &&
        perPixel * range.top <= AIM * this.budgetMs
      )
        up = range.top;
      if (
        up > this.pixels &&
        (up >= this.pixels * MIN_STEP_UP || up === range.native || up === range.top)
      )
        next = up;
    }
    if (next === null) return null;
    this.last = { from: this.pixels, to: next, at: now };
    this.pixels = next;
    this.changedAt = now;
    this.costs = [];
    return this.pixels;
  }
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Times frames: start before a frame's draws, end after, then read in later frames. */
export interface GpuTimer {
  /** On the GPU itself, or by waiting for the GPU to finish (waitTimer). */
  kind: "gpu" | "wait";
  begin: () => void;
  /** Ends the frame begun, drawn at `pixels`. */
  end: (pixels: number) => void;
  /** The frames whose times have come back since the last call: GPU ms and pixels. */
  read: () => { ms: number; pixels: number }[];
  dispose: () => void;
}

/** How many frames may be timed at once, waiting for their results. */
const IN_FLIGHT = 4;

/**
 * A GpuTimer on EXT_disjoint_timer_query_webgl2, or null where the browser doesn't offer it
 * (Firefox and Safari don't). A result comes back a frame or two later; one that spans a
 * disjoint event (the GPU's clock reset, a context switch) is dropped.
 */
export function gpuTimer(gl: WebGL2RenderingContext): GpuTimer | null {
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  if (!ext) return null;
  const pending: { query: WebGLQuery; pixels: number }[] = [];
  let open: WebGLQuery | null = null;
  return {
    kind: "gpu",
    begin() {
      if (open || pending.length >= IN_FLIGHT) return;
      open = gl.createQuery();
      if (open) gl.beginQuery(ext.TIME_ELAPSED_EXT, open);
    },
    end(pixels) {
      if (!open) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push({ query: open, pixels });
      open = null;
    },
    read() {
      const done: { ms: number; pixels: number }[] = [];
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
      while (pending.length) {
        const { query, pixels } = pending[0];
        if (!disjoint && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
        if (!disjoint)
          done.push({ ms: gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, pixels });
        gl.deleteQuery(query);
        pending.shift();
      }
      return done;
    },
    dispose() {
      if (open) gl.endQuery(ext.TIME_ELAPSED_EXT);
      for (const { query } of pending) gl.deleteQuery(query);
      pending.length = 0;
      open = null;
    },
  };
}

/** How often waitTimer times a frame, ms. */
const WAIT_EVERY_MS = 250;
/**
 * What a frame whose wait the clock read as no longer than an empty one counts as, ms.
 * Safari's and Firefox's clocks may be coarsened to a millisecond, so a short frame can read
 * 0; counting it as half keeps the median fair.
 */
const COARSE_ZERO_MS = 0.5;

/**
 * A GpuTimer for browsers with no GPU timer (Safari, Firefox): a few times a second it waits
 * for the GPU to finish what came before a frame, times an empty wait (the trip to the GPU
 * process and back), then times the wait for the frame itself, less the empty one, reading
 * one pixel back each time. The main thread waits about as long as the frame's GPU time, a
 * few times a second.
 */
export function waitTimer(gl: WebGL2RenderingContext): GpuTimer {
  const pixel = new Uint8Array(4);
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  let next = 0;
  let started: number | null = null;
  let trip = 0;
  let done: { ms: number; pixels: number }[] = [];
  return {
    kind: "wait",
    begin() {
      const now = performance.now();
      if (now < next) return;
      next = now + WAIT_EVERY_MS;
      finish();
      const before = performance.now();
      finish();
      started = performance.now();
      trip = started - before;
    },
    end(pixels) {
      if (started === null) return;
      finish();
      const ms = performance.now() - started - trip;
      done.push({ ms: ms > 0 ? ms : COARSE_ZERO_MS, pixels });
      started = null;
    },
    read() {
      const out = done;
      done = [];
      return out;
    },
    dispose() {
      started = null;
      done = [];
    },
  };
}
