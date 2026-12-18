// What the map's drawing costs, shown over it with `?perf` in the address: how fast frames
// come, the Gaia field's budget and why (field/budget.ts), what it draws and holds on the GPU,
// and the pixels drawn. For trying budgets on a device (`?budget=`), a phone above all, where
// there's no console to read. StarMap writes it at most twice a second, outside React's state,
// so only the readout re-renders (as field/status.ts does for the field's totals).
import { useState, useSyncExternalStore } from "react";
import type { BudgetPlan, BudgetStep } from "./field/budget";
import { RECORD_BYTES } from "./field/octree";

export interface PerfReading {
  /** performance.now() when taken. */
  now: number;
  /** The last window of fair frame gaps (FramePace), ms; null before any. */
  gaps: { median: number; p90: number } | null;
  /** The pace kept to, and the screen's own as measured, ms a frame. */
  target: number;
  interval: number;
  budget: number;
  plan: BudgetPlan;
  last: BudgetStep | null;
  drawn: number;
  /** The apparent G past which stars fade out. */
  cut: number;
  /** Stars the GPU holds, and at most. */
  held: { stars: number; pool: number };
  /** Canvas pixels per CSS pixel: the screen's, and drawn (capped at 2). */
  ratio: { screen: number; drawn: number };
}

export interface PerfStore {
  get: () => PerfReading | null;
  set: (reading: PerfReading) => void;
  subscribe: (listener: () => void) => () => void;
}

export function perfStore(): PerfStore {
  let reading: PerfReading | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => reading,
    set(next) {
      reading = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** A count of stars, short: 600k, 1.25M. */
export function stars(n: number) {
  if (n >= 1e6) return `${Number((n / 1e6).toFixed(2))}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}

const ms = (v: number) => v.toFixed(1);

function planText(plan: BudgetPlan) {
  switch (plan.mode) {
    case "adaptive":
      return `adapting, ${stars(plan.ladder[0])} to ${stars(plan.ladder[plan.ladder.length - 1])}`;
    case "pinned":
      return "pinned by ?budget";
    case "save-data":
      return "held: the browser asks to save data";
    case "desktop":
      return "fixed (desktop)";
  }
}

/** The readout's lines, from a reading. */
export function perfLines(r: PerfReading): string[] {
  const lines: string[] = [];
  lines.push(
    r.gaps
      ? `${Math.round(1000 / r.gaps.median)} fps · median ${ms(r.gaps.median)} · p90 ${ms(r.gaps.p90)} · target ${ms(r.target)} ms`
      : `No frames measured yet · target ${ms(r.target)} ms`,
  );
  lines.push(`Budget ${stars(r.budget)} · ${planText(r.plan)}`);
  if (r.last) {
    const up = r.last.to > r.last.from;
    const ago = Math.max(0, Math.round((r.now - r.last.at) / 1000));
    lines.push(
      `${up ? "Up" : "Down"} from ${stars(r.last.from)} ${ago} s ago (${up ? "p90" : "median"} ${ms(r.last.frameMs)} ms)`,
    );
  }
  const mb = (r.held.stars * RECORD_BYTES) / 1e6;
  lines.push(
    `${stars(r.drawn)} drawn · cutoff G ${Number.isFinite(r.cut) ? r.cut.toFixed(1) : "none"}`,
  );
  lines.push(
    `GPU holds ${stars(r.held.stars)} of ${stars(r.held.pool)} stars, ${mb.toFixed(0)} MB`,
  );
  lines.push(
    `Pixels ${r.ratio.drawn}× of ${r.ratio.screen}× · screen ${ms(r.interval)} ms a frame`,
  );
  return lines;
}

/**
 * The readout over the map, nothing until there's a reading: on a phone at the left, under the
 * search and the count of stars, and on a wider screen top middle, clear of the star's card.
 */
export function PerfReadout({ store }: { store: PerfStore }) {
  const reading = useSyncExternalStore(store.subscribe, store.get, () => null);
  if (!reading) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-38 right-18 left-2 w-fit rounded-md bg-black/75 md:top-2 md:right-0 md:left-0 md:mx-auto px-2 py-1 font-mono text-[10px] leading-snug text-white/90 sm:text-[11px]"
    >
      {perfLines(reading).map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}

/** A store for the readout, kept for the component's life. */
export function usePerfStore() {
  const [store] = useState(perfStore);
  return store;
}
