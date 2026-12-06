// How many of the Gaia field's stars the map draws at once: its budget (loader.ts, lod.ts).
//
// A desktop draws 2M. A touch screen, usually a phone's, starts at 600k and climbs a ladder
// to 2M while its frames keep pace with the screen, stepping back down when they don't, never
// below where it started (BudgetGovernor). So a phone never draws fewer stars than it did
// with a fixed 600k, and draws more only while it can.
//
// What more stars cost a phone: GPU time every frame (each is a quad whose vertex shader runs
// four times), 20 bytes each of GPU memory for 1.5 times the budget (60 MB at 2M), and the
// download of their nodes. The frames show it first, so they're what the governor watches.
//
// `?budget=` pins the budget on any device instead (parseBudget), and `?perf` shows the frame
// times and the budget over the map (PerfReadout): for measuring what a device can draw.

/** What a desktop draws, fixed. */
export const DESKTOP_BUDGET = 2_000_000;

/** What a touch screen may draw, smallest first: it starts at the first. */
export const TOUCH_LADDER: readonly number[] = [
  600_000, 800_000, 1_000_000, 1_250_000, 1_600_000, 2_000_000,
];

/** The least and most `?budget=` may pin. */
const PINNED_MIN = 50_000;
const PINNED_MAX = 4_000_000;

/**
 * A budget from the address (`?budget=`): a count, or one with k or m after it (`800k`,
 * `1.5m`), held within PINNED_MIN to PINNED_MAX. Null when there's none, or it isn't one.
 */
export function parseBudget(raw: string | null | undefined): number | null {
  const m = raw
    ?.trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(PINNED_MAX, Math.max(PINNED_MIN, n)));
}

/**
 * Why the budget is what it is: pinned by the address, climbing on a touch screen, held at
 * the ladder's foot on a touch screen asking to save data, or a desktop's.
 */
export type BudgetMode = "pinned" | "adaptive" | "save-data" | "desktop";

export interface BudgetPlan {
  /** The budgets it may take, smallest first; it starts at the first. One means fixed. */
  ladder: readonly number[];
  mode: BudgetMode;
}

export function budgetPlan(device: {
  /** A budget the address pins (parseBudget). */
  pinned: number | null;
  /** The main pointer is a finger: `(pointer: coarse)`. */
  coarse: boolean;
  /** The browser asks pages to save data (Chrome's Data Saver; Safari never says). */
  saveData: boolean;
}): BudgetPlan {
  if (device.pinned !== null) return { ladder: [device.pinned], mode: "pinned" };
  if (!device.coarse) return { ladder: [DESKTOP_BUDGET], mode: "desktop" };
  // More stars means downloading more nodes: a reader saving data keeps the foot.
  if (device.saveData) return { ladder: [TOUCH_LADDER[0]], mode: "save-data" };
  return { ladder: TOUCH_LADDER, mode: "adaptive" };
}

/** The browser's own settings for this device, where it gives them. */
export function deviceBudgetPlan(pinned: number | null): BudgetPlan {
  const coarse =
    typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const connection =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      : undefined;
  return budgetPlan({ pinned, coarse, saveData: connection?.saveData === true });
}

// --- How fast frames come -----------------------------------------------------------------

/** Frames whose gaps make a window: the median of one is a pace kept. */
const PACE_WINDOW = 30;
/** A gap longer than this, ms, isn't a frame's: the tab was hidden, or the page busy. */
const MAX_GAP = 250;
/** The shortest a screen's frame is taken to be, ms (240 Hz). */
const MIN_INTERVAL = 1000 / 240;
/**
 * The longest, ms: a little over 30 Hz, a phone in Low Power Mode. A slower window is the page
 * busy (loading the octree's index, compiling shaders), not a screen's pace.
 */
const MAX_INTERVAL = 1000 / 28;
/** 60 frames a second, ms a frame: the most the map asks of a faster screen. */
const SIXTY = 1000 / 60;

/**
 * How fast the map's frames come, from the gaps between them (StarMap's frame loop). A gap is
 * a fair measure only when the next frame was asked for in time to come straight after the
 * last: from within a frame's own work (the camera moving, the field loading), or from outside
 * (a finger moving) before the next frame would have come. Otherwise the gap is how long
 * nothing was asked, not how slow drawing is.
 *
 * The screen's own pace is the fastest the map has kept over a window of frames (`interval`):
 * a 60 Hz screen's 16.7 ms, a phone in Low Power Mode's 33.3. Frame gaps alone can't tell a
 * screen held to 30 frames a second from one whose GPU only manages 30, so this is the fastest
 * seen, not a promise of what the screen can do. A window slower than any screen's (MAX_INTERVAL)
 * never counts: while the page loads, frames can take 90 ms, and keeping that pace isn't
 * keeping up.
 */
export class FramePace {
  private last = 0;
  private chained = false;
  private recent: number[] = [];
  private best = Infinity;

  /** A frame was asked for at `at` (performance.now()), within a frame's work or not. */
  requested(at: number, inFrame: boolean) {
    this.chained = inFrame || (this.last > 0 && at - this.last < 0.8 * this.interval);
  }

  /** A frame starts at `now`, its requestAnimationFrame time: the gap since the last, if fair. */
  frame(now: number): number | null {
    const gap = this.chained && this.last > 0 ? now - this.last : null;
    this.last = now;
    this.chained = false;
    if (gap === null || gap <= 0 || gap > MAX_GAP) return null;
    this.recent.push(gap);
    if (this.recent.length > PACE_WINDOW) this.recent.shift();
    if (this.recent.length === PACE_WINDOW) {
      const median = quantile(this.recent, 0.5);
      if (median <= MAX_INTERVAL) this.best = Math.max(MIN_INTERVAL, Math.min(this.best, median));
    }
    return gap;
  }

  /** The screen's frame, ms: the fastest pace kept over a window; 60 Hz's until one is. */
  get interval() {
    return Number.isFinite(this.best) ? this.best : SIXTY;
  }

  /** The pace to keep, ms a frame: the screen's, but no more than 60 frames a second. */
  get target() {
    return Math.max(this.interval, SIXTY);
  }

  /** The last window's median and 90th percentile gaps, ms; null before any gap. */
  get recentGaps(): { median: number; p90: number } | null {
    if (!this.recent.length) return null;
    return { median: quantile(this.recent, 0.5), p90: quantile(this.recent, 0.9) };
  }
}

/** The q-th quantile of the values, by the nearest rank. */
export function quantile(values: readonly number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

// --- The governor ---------------------------------------------------------------------------

/** One frame, as the governor sees it. */
export interface PaceSample {
  /** performance.now(). */
  now: number;
  /** ms since the frame before, when a fair measure (FramePace.frame); else null. */
  gap: number | null;
  /** Stars drawn this frame. */
  drawn: number;
  /** Whether the frame uploaded nodes to the GPU: a hitch of its own, not the budget's. */
  uploaded: boolean;
  /** The pace to keep, ms a frame (FramePace.target). */
  target: number;
}

/** A step the governor took, and the frames that decided it. */
export interface BudgetStep {
  from: number;
  to: number;
  /** performance.now(). */
  at: number;
  /** The median gap (a step down) or 90th percentile (a step up) that decided it, ms. */
  frameMs: number;
}

/**
 * After a step, or at the start, frames are ignored this long, ms: the cutoff eases to the
 * new budget (about 1 s) and new nodes fade in (0.4 s).
 */
const SETTLE_MS = 1500;
/** Frames drawing about the whole budget that must keep pace before a step up. */
const UP_FRAMES = 90;
/** A frame draws about the whole budget at this share of it. */
const SATURATED = 0.85;
/** Keeping pace: 90% of those frames within this many times the target (one missed vsync is 2). */
const KEEPS_PACE = 1.2;
/** Frames whose median decides a step down. */
const DOWN_FRAMES = 30;
/** Falling behind: their median past this many times the target. */
const SLOW = 1.5;
/**
 * A rung stepped down from isn't climbed to again for this long, ms, doubling each time it
 * fails again, up to BLOCK_MAX_MS: a phone at its limit stutters for a moment every so often,
 * not every few seconds. A phone that has cooled down climbs back.
 */
const BLOCK_MS = 30_000;
const BLOCK_MAX_MS = 480_000;

/**
 * Moves the budget along its ladder by how fast frames come: up a rung once UP_FRAMES frames
 * drawing about the whole budget have kept pace, down a rung once DOWN_FRAMES frames that a
 * rung lower would draw fewer stars in have fallen behind. Frames that measure nothing (no
 * fair gap, an upload, the settling after a step) are left out. It never leaves the ladder,
 * so never goes below its first rung.
 */
export class BudgetGovernor {
  private rung = 0;
  private holdUntil: number | null = null;
  private up: number[] = [];
  private down: number[] = [];
  private blocked = new Map<number, { failures: number; until: number }>();
  /** The last step taken, if any. */
  last: BudgetStep | null = null;

  constructor(readonly ladder: readonly number[]) {
    if (!ladder.length) throw new Error("A budget ladder needs a rung");
  }

  get budget() {
    return this.ladder[this.rung];
  }

  /** Takes a frame; returns the new budget when it steps, else null. */
  observe(s: PaceSample): number | null {
    if (this.ladder.length < 2) return null;
    this.holdUntil ??= s.now + SETTLE_MS;
    if (s.now < this.holdUntil || s.gap === null || s.uploaded) return null;

    // Down: frames a rung lower would draw fewer stars in.
    if (this.rung > 0 && s.drawn > this.ladder[this.rung - 1]) {
      this.down.push(s.gap);
      if (this.down.length > DOWN_FRAMES) this.down.shift();
      if (this.down.length === DOWN_FRAMES) {
        const median = quantile(this.down, 0.5);
        if (median > s.target * SLOW) return this.step(-1, s.now, median);
      }
    }
    // Up: frames drawing about the whole budget, with a rung above open to climb.
    const next = this.rung + 1;
    if (next < this.ladder.length && s.drawn >= this.budget * SATURATED && this.open(next, s.now)) {
      this.up.push(s.gap);
      if (this.up.length > UP_FRAMES) this.up.shift();
      if (this.up.length === UP_FRAMES) {
        const p90 = quantile(this.up, 0.9);
        if (p90 <= s.target * KEEPS_PACE) return this.step(1, s.now, p90);
      }
    }
    return null;
  }

  private open(rung: number, now: number) {
    const block = this.blocked.get(rung);
    return !block || now >= block.until;
  }

  private step(by: 1 | -1, now: number, frameMs: number) {
    const from = this.budget;
    if (by < 0) {
      // The rung left was too much: don't climb back to it for a while.
      const failures = (this.blocked.get(this.rung)?.failures ?? 0) + 1;
      const hold = Math.min(BLOCK_MAX_MS, BLOCK_MS * 2 ** (failures - 1));
      this.blocked.set(this.rung, { failures, until: now + hold });
    }
    this.rung += by;
    this.up = [];
    this.down = [];
    this.holdUntil = now + SETTLE_MS;
    this.last = { from, to: this.budget, at: now, frameMs };
    return this.budget;
  }
}
