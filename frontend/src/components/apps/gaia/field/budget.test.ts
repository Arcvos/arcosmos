import { describe, expect, it } from "vite-plus/test";
import {
  BudgetGovernor,
  budgetPlan,
  DESKTOP_BUDGET,
  FramePace,
  parseBudget,
  quantile,
  TOUCH_LADDER,
} from "./budget";

const SIXTY = 1000 / 60;

describe("a budget from the address", () => {
  it("reads counts, with k or m", () => {
    expect(parseBudget("800k")).toBe(800_000);
    expect(parseBudget("1.5m")).toBe(1_500_000);
    expect(parseBudget(" 1.25M ")).toBe(1_250_000);
    expect(parseBudget("1000000")).toBe(1_000_000);
  });

  it("holds it within bounds, and reads nothing else", () => {
    expect(parseBudget("10")).toBe(50_000);
    expect(parseBudget("50m")).toBe(4_000_000);
    for (const raw of [null, undefined, "", "auto", "-1m", "1e6", "0", "1.5 g"]) {
      expect(parseBudget(raw)).toBeNull();
    }
  });
});

describe("the plan for a device", () => {
  it("pins what the address pins, on any device", () => {
    for (const coarse of [true, false]) {
      expect(budgetPlan({ pinned: 900_000, coarse, saveData: false })).toEqual({
        ladder: [900_000],
        mode: "pinned",
      });
    }
  });

  it("fixes a desktop's, climbs a touch screen's, and holds one saving data at the foot", () => {
    expect(budgetPlan({ pinned: null, coarse: false, saveData: false }).ladder).toEqual([
      DESKTOP_BUDGET,
    ]);
    const touch = budgetPlan({ pinned: null, coarse: true, saveData: false });
    expect(touch.mode).toBe("adaptive");
    expect(touch.ladder[0]).toBe(600_000);
    expect(touch.ladder[touch.ladder.length - 1]).toBe(DESKTOP_BUDGET);
    expect(budgetPlan({ pinned: null, coarse: true, saveData: true }).ladder).toEqual([600_000]);
  });

  it("climbs in order", () => {
    for (let i = 1; i < TOUCH_LADDER.length; i++) {
      expect(TOUCH_LADDER[i]).toBeGreaterThan(TOUCH_LADDER[i - 1]);
    }
  });
});

describe("the pace of frames", () => {
  /** Frames every `ms`, each asked for within the last: what a moving camera makes. */
  function run(pace: FramePace, from: number, ms: number, n: number) {
    let now = from;
    const gaps: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      gaps.push(pace.frame(now));
      pace.requested(now + 2, true);
      now += ms;
    }
    return { now, gaps };
  }

  it("measures a frame asked for in time, and not one asked for after a pause", () => {
    const pace = new FramePace();
    expect(pace.frame(1000)).toBeNull();
    pace.requested(1003, true);
    expect(pace.frame(1000 + SIXTY)).toBeCloseTo(SIXTY);
    // Asked for from outside (a finger) soon after the last frame: still fair.
    pace.requested(1000 + SIXTY + 4, false);
    expect(pace.frame(1000 + 2 * SIXTY)).toBeCloseTo(SIXTY);
    // Nothing asked for a second, then a frame: that's idling, not drawing.
    pace.requested(3000, false);
    expect(pace.frame(3010)).toBeNull();
  });

  it("leaves out gaps no frame takes", () => {
    const pace = new FramePace();
    pace.frame(1000);
    pace.requested(1001, true);
    expect(pace.frame(1400)).toBeNull();
  });

  it("learns the screen's pace as the fastest kept, and keeps to 60 frames a second at most", () => {
    const sixty = new FramePace();
    expect(sixty.target).toBeCloseTo(SIXTY);
    let { now } = run(sixty, 1000, SIXTY, 40);
    expect(sixty.interval).toBeCloseTo(SIXTY, 1);
    // Falling behind doesn't make the screen slower.
    ({ now } = run(sixty, now, 2 * SIXTY, 60));
    expect(sixty.interval).toBeCloseTo(SIXTY, 1);
    expect(sixty.recentGaps?.median).toBeCloseTo(2 * SIXTY, 1);

    // Low Power Mode holds a phone to 30 frames a second: that's the pace to keep.
    const held = new FramePace();
    run(held, 1000, 2 * SIXTY, 40);
    expect(held.target).toBeCloseTo(2 * SIXTY, 1);

    // A page busy loading isn't a screen's pace: the 60 Hz guess stands until one is kept.
    const busy = new FramePace();
    ({ now } = run(busy, 1000, 90, 40));
    expect(busy.target).toBeCloseTo(SIXTY);
    run(busy, now, 2 * SIXTY, 40);
    expect(busy.target).toBeCloseTo(2 * SIXTY, 1);

    // A 120 Hz screen: the map asks for no more than 60.
    const fast = new FramePace();
    run(fast, 1000, SIXTY / 2, 40);
    expect(fast.interval).toBeCloseTo(SIXTY / 2, 1);
    expect(fast.target).toBeCloseTo(SIXTY);
  });
});

describe("the budget governor", () => {
  /**
   * A phone whose frame takes `fixed` ms plus `perStar` ms a star, delivered on the screen's
   * vsync (`vsync` ms): it keeps pace up to some budget, then misses every other vsync.
   */
  function phone({ fixed = 4, perStar = 8e-6, vsync = SIXTY } = {}) {
    return (budget: number) => Math.ceil((fixed + budget * perStar) / vsync) * vsync;
  }

  /** Runs the governor `seconds` with every frame drawing its whole budget. */
  function simulate(
    governor: BudgetGovernor,
    gapOf: (budget: number) => number,
    seconds: number,
    target = SIXTY,
  ) {
    const visits: number[] = [];
    let now = 0;
    while (now < seconds * 1000) {
      const gap = gapOf(governor.budget);
      now += gap;
      governor.observe({ now, gap, drawn: governor.budget, uploaded: false, target });
      visits.push(governor.budget);
    }
    return visits;
  }

  it("climbs the whole ladder on a phone that keeps pace", () => {
    const governor = new BudgetGovernor(TOUCH_LADDER);
    expect(governor.budget).toBe(600_000);
    const visits = simulate(governor, () => SIXTY, 30);
    expect(governor.budget).toBe(DESKTOP_BUDGET);
    // A rung at a time, each after the settling and 90 frames that kept pace.
    const firstAt = visits.indexOf(800_000);
    expect(firstAt).toBeGreaterThanOrEqual(90);
    expect(new Set(visits)).toEqual(new Set(TOUCH_LADDER));
  });

  it("settles below where frames fall behind, trying the rung above ever less often", () => {
    // Keeps pace up to 1.25M stars (14 ms), misses a vsync at 1.6M (16.8 ms).
    const gapOf = phone();
    expect(gapOf(1_250_000)).toBeCloseTo(SIXTY);
    expect(gapOf(1_600_000)).toBeCloseTo(2 * SIXTY);
    const governor = new BudgetGovernor(TOUCH_LADDER);
    const visits = simulate(governor, gapOf, 600);
    expect(governor.budget).toBe(1_250_000);
    expect(visits).not.toContain(DESKTOP_BUDGET);
    // Of ten minutes, only moments at the rung it can't hold: each try is a second or two.
    const tries = visits.filter((b, i) => b === 1_600_000 && visits[i - 1] !== 1_600_000).length;
    expect(tries).toBeGreaterThan(1);
    expect(tries).toBeLessThanOrEqual(6);
    const slowFrames = visits.filter((b) => b === 1_600_000).length;
    expect((slowFrames * 2 * SIXTY) / 600_000).toBeLessThan(0.03);
  });

  it("climbs on a phone held to 30 frames a second, at that pace", () => {
    const governor = new BudgetGovernor(TOUCH_LADDER);
    simulate(governor, () => 2 * SIXTY, 60, 2 * SIXTY);
    expect(governor.budget).toBe(DESKTOP_BUDGET);
  });

  it("never goes below its foot, nor leaves a ladder of one", () => {
    const slow = new BudgetGovernor(TOUCH_LADDER);
    simulate(slow, () => 4 * SIXTY, 60);
    expect(slow.budget).toBe(600_000);
    expect(slow.last).toBeNull();
    const fixed = new BudgetGovernor([2_000_000]);
    simulate(fixed, () => SIXTY, 30);
    simulate(fixed, () => 4 * SIXTY, 30);
    expect(fixed.budget).toBe(2_000_000);
  });

  it("counts only frames that measure the budget", () => {
    const governor = new BudgetGovernor(TOUCH_LADDER);
    let now = 0;
    const feed = (sample: { gap: number | null; drawn: number; uploaded: boolean }) => {
      for (let i = 0; i < 400; i++) {
        now += SIXTY;
        governor.observe({ now, target: SIXTY, ...sample });
      }
    };
    // No fair gap, uploads, and frames drawing far less than the budget prove nothing.
    feed({ gap: null, drawn: 600_000, uploaded: false });
    feed({ gap: SIXTY, drawn: 600_000, uploaded: true });
    feed({ gap: SIXTY, drawn: 300_000, uploaded: false });
    expect(governor.budget).toBe(600_000);
    feed({ gap: SIXTY, drawn: 600_000, uploaded: false });
    expect(governor.budget).toBeGreaterThan(600_000);
  });

  it("steps down only where a rung lower would draw fewer stars", () => {
    const governor = new BudgetGovernor(TOUCH_LADDER);
    simulate(governor, () => SIXTY, 6);
    const high = governor.budget;
    expect(high).toBeGreaterThan(600_000);
    const below = TOUCH_LADDER[TOUCH_LADDER.indexOf(high) - 1];
    let now = 10_000;
    // Slow frames drawing no more than a rung lower would: no step.
    for (let i = 0; i < 200; i++) {
      now += 50;
      governor.observe({ now, gap: 50, drawn: below, uploaded: false, target: SIXTY });
    }
    expect(governor.budget).toBe(high);
    // Slow while drawing the whole budget, and keeping pace a rung lower: one step down.
    for (let i = 0; i < 400; i++) {
      const gap = governor.budget >= high ? 50 : SIXTY;
      now += gap;
      governor.observe({ now, gap, drawn: governor.budget, uploaded: false, target: SIXTY });
    }
    expect(governor.budget).toBe(below);
    expect(governor.last).toMatchObject({ from: high, to: below });
    expect(governor.last?.frameMs).toBeCloseTo(50);
  });
});

describe("quantiles", () => {
  it("take the nearest rank", () => {
    const values = [5, 1, 4, 2, 3, 6, 7, 8, 9, 10];
    expect(quantile(values, 0.5)).toBe(5);
    expect(quantile(values, 0.9)).toBe(9);
    expect(quantile([3], 0.9)).toBe(3);
  });
});
