import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { perfLines, type PerfReading } from "./perf";
import {
  BASE_PIXELS,
  GPU_SHARE,
  MAX_PIXELS,
  MAX_SUPERSAMPLED,
  ResolutionGovernor,
  pixelRange,
  waitTimer,
  type PixelRange,
} from "./resolution";

/** A portrait's budget at 30 frames a second, ms. */
const BUDGET = (GPU_SHARE * 1000) / 30;

describe("pixelRange", () => {
  it("lets a 1440p screen render its own pixels, then twice them each way", () => {
    const css = 2560 * 1303;
    const range = pixelRange(css, 1);
    expect(range.base).toBe(BASE_PIXELS);
    expect(range.start).toBe(2 * BASE_PIXELS);
    expect(range.native).toBe(css);
    expect(range.top).toBe(4 * css);
  });

  it("reaches a 4K screen's pixels at 150% scaling, and no more on a 5K one", () => {
    const fourK = pixelRange(2560 * 1303, 1.5);
    expect(fourK.native).toBeCloseTo(3840 * 1954.5, -2);
    // Twice that each way would pass MAX_SUPERSAMPLED.
    expect(fourK.top).toBe(fourK.native);
    expect(pixelRange(2560 * 1440, 2).native).toBe(MAX_PIXELS);
    expect(pixelRange(2560 * 1440, 2).top).toBe(MAX_PIXELS);
  });

  it("keeps a small screen's old canvas as its base, and stops at its own pixels", () => {
    // A phone: 390 by 700 CSS pixels at 3 device pixels each, drawn at most at 2.
    const css = 390 * 700;
    const range = pixelRange(css, 3);
    expect(range.base).toBeCloseTo(css * 1.25 ** 2);
    expect(range.start).toBeCloseTo(2 * range.base);
    expect(range.native).toBeCloseTo(css * 4);
    // Its own pixels are capped, so it isn't supersampled.
    expect(range.top).toBe(range.native);
    // A laptop's screen whose old canvas wasn't capped: it starts at its own pixels.
    const laptop = pixelRange(1280 * 650, 1);
    expect(laptop.base).toBe(1280 * 650);
    expect(laptop.start).toBe(laptop.native);
    expect(laptop.top).toBe(4 * laptop.native);
  });

  it("never asks for more than MAX_SUPERSAMPLED", () => {
    for (const [w, h, dpr] of [
      [1920, 950, 1],
      [2560, 1303, 1],
      [3440, 1300, 1],
      [1440, 690, 2],
      [1512, 800, 2],
      [2560, 1303, 1.5],
    ]) {
      expect(pixelRange(w * h, dpr).top).toBeLessThanOrEqual(MAX_SUPERSAMPLED);
    }
  });
});

/** Feeds the governor frames costing `perMegapixel` ms a million pixels, 30 a second. */
function run(
  governor: ResolutionGovernor,
  range: PixelRange,
  perMegapixel: (pixels: number) => number,
  seconds: number,
  from = 0,
) {
  const steps: number[] = [];
  for (let frame = 0; frame < seconds * 30; frame++) {
    const pixels = governor.pixels;
    const next = governor.sample(
      (perMegapixel(pixels) * pixels) / 1e6,
      pixels,
      from + (frame * 1000) / 30,
      range,
    );
    if (next !== null) steps.push(next);
  }
  return steps;
}

describe("ResolutionGovernor", () => {
  // A 4K screen at 150% scaling, which isn't supersampled.
  const fourK = {
    base: BASE_PIXELS,
    start: 2 * BASE_PIXELS,
    native: 7.5e6,
    top: 7.5e6,
    screen: 7.5e6,
  };
  // A 1440p screen at 100%, and a MacBook Air's at 200%.
  const qhd = pixelRange(2560 * 1303, 1);
  const retina = pixelRange(1440 * 690, 2);

  it("climbs straight to a 4K screen's pixels on a fast GPU", () => {
    // An RTX 3070: about 0.25 ms a million pixels.
    const governor = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    expect(run(governor, fourK, () => 0.25, 5)).toEqual([fourK.native]);
  });

  it("supersamples a 1440p screen where a frame of it fits the budget with room", () => {
    const governor = new ResolutionGovernor(BUDGET, qhd.start);
    // First its own pixels, measured, then twice them each way: nothing between.
    expect(run(governor, qhd, () => 0.3, 5)).toEqual([qhd.native, qhd.top]);
  });

  it("stays at the screen's own pixels where 2× wouldn't fit", () => {
    const governor = new ResolutionGovernor(BUDGET, qhd.start);
    // 0.6 ms a million: 2× would take 8 ms, within the 8.3 ms budget but past the 7.1 a
    // step aims at.
    expect(run(governor, qhd, () => 0.6, 10)).toEqual([qhd.native]);
  });

  it("drops from 2× straight to the screen's own, and stays there half a minute", () => {
    const governor = new ResolutionGovernor(BUDGET, qhd.top);
    // A costlier view: 13 ms a frame at 2×.
    expect(run(governor, qhd, () => 1, 2)).toEqual([qhd.native]);
    expect(run(governor, qhd, () => 0.3, 10, 2000)).toEqual([]);
    expect(run(governor, qhd, () => 0.3, 5, 40_000)).toEqual([qhd.top]);
  });

  it("gives a laptop's GPU most of a Retina screen", () => {
    // An M1's GPU, estimated at 2.3 ms a million pixels.
    const governor = new ResolutionGovernor(BUDGET, retina.start);
    const steps = run(governor, retina, () => 2.3, 10);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toBeCloseTo((0.85 * BUDGET) / 2.3e-6, -3);
    expect(steps[0] / retina.native).toBeGreaterThan(0.75);
  });

  it("stays at the base on a slow GPU, never under", () => {
    const slow = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    expect(run(slow, fourK, () => 25, 5)).toEqual([BASE_PIXELS]);
    expect(run(slow, fourK, () => 25, 5, 5000)).toEqual([]);
  });

  it("holds a level whose cost is within its band", () => {
    const governor = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    // 7 ms a frame at its start: under 1.3 times the budget, over 0.7.
    expect(run(governor, fourK, () => 7 / 2.3, 10)).toEqual([]);
  });

  it("doesn't climb back into a cost it stepped down from", () => {
    const governor = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    // A costlier view (a star filling the frame) for two seconds, then the usual one.
    run(governor, fourK, () => 6, 2);
    const down = governor.pixels;
    expect(down).toBeLessThan(2 * BASE_PIXELS);
    const back = run(governor, fourK, () => 0.25, 10, 2000);
    expect(Math.max(...back)).toBeLessThan(2 * BASE_PIXELS);
    // Half a minute on, it may.
    expect(run(governor, fourK, () => 0.25, 5, 40_000)).toEqual([fourK.native]);
  });

  it("settles where the cost a pixel grows with the pixels", () => {
    // Finer detail shows at a sharper render: a third more a pixel at 4K than at the base.
    const governor = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    const cost = (pixels: number) => 1.2 * (1 + (0.33 * Math.log2(pixels / BASE_PIXELS)) / 2.7);
    const steps = run(governor, fourK, cost, 60);
    expect(steps.length).toBeLessThanOrEqual(2);
    const frame = (cost(governor.pixels) * governor.pixels) / 1e6;
    expect(frame).toBeLessThan(BUDGET * 1.3);
  });

  it("ignores frames that report no time", () => {
    const governor = new ResolutionGovernor(BUDGET, 2 * BASE_PIXELS);
    expect(run(governor, fourK, () => 0, 5)).toEqual([]);
  });

  it("keeps its pixels within a screen that changes", () => {
    const governor = new ResolutionGovernor(BUDGET, qhd.top);
    // A smaller window: still 2× of it.
    const half = pixelRange(1280 * 1303, 1);
    expect(governor.fit(half)).toBe(half.top);
    // A larger one: its own pixels, from which 2× must be measured again.
    expect(governor.fit(qhd)).toBe(qhd.native);
    // A window too small for the old canvas keeps the base.
    governor.pixels = 1;
    expect(governor.fit(qhd)).toBe(qhd.base);
  });
});

describe("waitTimer", () => {
  afterEach(() => vi.restoreAllMocks());

  /** A context whose every wait for the GPU takes `trip` ms on the clock `now`. */
  function fakeGl(clock: { t: number }, trip: number) {
    const readPixels = vi.fn(() => {
      clock.t += trip;
    });
    return {
      readPixels,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
    } as unknown as WebGL2RenderingContext & {
      readPixels: typeof readPixels;
    };
  }

  it("times a frame a few times a second, less the trip to the GPU and back", () => {
    const clock = { t: 1000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.t);
    const gl = fakeGl(clock, 0.4);
    const timer = waitTimer(gl);
    timer.begin();
    // The frame's draws take 3 ms on the GPU.
    clock.t += 3;
    timer.end(100);
    expect(gl.readPixels).toHaveBeenCalledTimes(3);
    const [reading] = timer.read();
    expect(reading.ms).toBeCloseTo(3);
    expect(reading.pixels).toBe(100);
    expect(timer.read()).toEqual([]);
    // The next frame, 33 ms on, isn't timed.
    clock.t += 33;
    timer.begin();
    timer.end(100);
    expect(gl.readPixels).toHaveBeenCalledTimes(3);
    expect(timer.read()).toEqual([]);
  });

  it("counts a frame a coarse clock reads as no longer than the trip as half a millisecond", () => {
    const clock = { t: 5000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.t);
    const timer = waitTimer(fakeGl(clock, 0));
    timer.begin();
    timer.end(100);
    expect(timer.read()).toEqual([{ ms: 0.5, pixels: 100 }]);
  });
});

describe("perfLines", () => {
  const reading = (range: PixelRange, width: number, height: number): PerfReading => ({
    now: 5000,
    timing: "gpu",
    frameMs: 3.8,
    budgetMs: BUDGET,
    fps: 30,
    canvas: { width, height },
    range,
    last: { from: 3.3e6, to: 13.3e6, at: 3000 },
    refused: false,
  });

  it("says a 1440p frame is supersampled, and what it costs", () => {
    const lines = perfLines(reading(pixelRange(2560 * 1303, 1), 5120, 2606));
    expect(lines[0]).toBe("GPU 3.8 ms a frame of 8.3 (25% at 30 fps) · timed on the GPU");
    expect(lines[1]).toBe("Canvas 5120×2606 · 13.3M · 2× the screen's each way");
    expect(lines[3]).toBe("Up from 3.3M 2 s ago");
    expect(lines[4]).toBe("Canvas memory about 107 to 160 MB");
  });

  it("says why a 4K frame isn't", () => {
    const lines = perfLines(reading(pixelRange(2560 * 1303, 1.5), 3840, 1955));
    expect(lines[1]).toContain("the screen's own");
    expect(lines[2]).toContain("is past 16M");
  });
});
