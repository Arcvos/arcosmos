import { describe, expect, it } from "vite-plus/test";
import { TOUCH_LADDER } from "./field/budget";
import { perfLines, stars, type PerfReading } from "./PerfReadout";

const reading: PerfReading = {
  now: 20_000,
  gaps: { median: 1000 / 60, p90: 17.1 },
  target: 1000 / 60,
  interval: 1000 / 60,
  budget: 1_000_000,
  plan: { ladder: TOUCH_LADDER, mode: "adaptive" },
  last: { from: 800_000, to: 1_000_000, at: 8_000, frameMs: 16.9 },
  drawn: 985_000,
  cut: 8.34,
  held: { stars: 1_480_000, pool: 1_500_000 },
  ratio: { screen: 3, drawn: 2 },
};

describe("the perf readout", () => {
  it("counts stars short", () => {
    expect(stars(600_000)).toBe("600k");
    expect(stars(1_250_000)).toBe("1.25M");
    expect(stars(2_000_000)).toBe("2M");
    expect(stars(985_400)).toBe("985k");
  });

  it("says how fast frames come, the budget and why, and what's drawn and held", () => {
    expect(perfLines(reading)).toEqual([
      "60 fps · median 16.7 · p90 17.1 · target 16.7 ms",
      "Budget 1M · adapting, 600k to 2M",
      "Up from 800k 12 s ago (p90 16.9 ms)",
      "985k drawn · cutoff G 8.3",
      "GPU holds 1.48M of 1.5M stars, 30 MB",
      "Pixels 2× of 3× · screen 16.7 ms a frame",
    ]);
  });

  it("says so before any frame is measured or step taken", () => {
    const lines = perfLines({ ...reading, gaps: null, last: null, cut: NaN });
    expect(lines[0]).toBe("No frames measured yet · target 16.7 ms");
    expect(lines).toHaveLength(5);
    expect(lines[2]).toBe("985k drawn · cutoff G none");
  });
});
