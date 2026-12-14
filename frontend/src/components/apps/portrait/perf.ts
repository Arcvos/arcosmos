// What a portrait's drawing costs, shown over it with `?perf` in the address (PerfReadout.tsx):
// the GPU time a frame takes against its budget and how it was timed, the canvas's pixels
// against the screen's, and the resolution's last step (resolution.ts). For reading a
// device's numbers off the screen, a school laptop's above all. `?perf=wait` times frames by
// waiting for them (waitTimer), as Safari and Firefox must, so Chrome shows what they get.
// The renderer writes it at most twice a second, outside React's state, so only the readout
// re-renders. It's the portrait's own: the Gaia app's readout is another.
import { MAX_SUPERSAMPLED, type PixelRange } from "./resolution";

export interface PerfReading {
  /** performance.now() when taken. */
  now: number;
  timing: "gpu" | "wait";
  /** GPU ms a frame takes at the canvas's pixels; null until measured. */
  frameMs: number | null;
  budgetMs: number;
  fps: number;
  canvas: { width: number; height: number };
  range: PixelRange;
  last: { from: number; to: number; at: number } | null;
  /** Whether the browser gave the canvas fewer pixels than asked, so 2× is off. */
  refused: boolean;
}

/** `?perf` in the address: off, on, or on with frames timed by waiting. */
export function perfMode(): "off" | "on" | "wait" {
  if (typeof window === "undefined") return "off";
  const value = new URLSearchParams(window.location.search).get("perf");
  if (value === null || value === "0" || value === "false") return "off";
  return value === "wait" ? "wait" : "on";
}

let reading: PerfReading | null = null;
const listeners = new Set<() => void>();

/** The latest reading of whichever portrait is drawing. */
export const perfReadings = {
  get: () => reading,
  set: (next: PerfReading | null) => {
    reading = next;
    for (const listener of listeners) listener();
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** A count of pixels, short: 1.15M, 13.3M. */
function px(n: number) {
  return `${Number((n / 1e6).toPrecision(3))}M`;
}

const ms = (v: number) => v.toFixed(1);

/** The readout's lines, from a reading. */
export function perfLines(r: PerfReading): string[] {
  const { base, native, top, screen } = r.range;
  const pixels = r.canvas.width * r.canvas.height;
  const share = Math.round((100 * r.budgetMs * r.fps) / 1000);
  const timed = r.timing === "gpu" ? "timed on the GPU" : "timed by waiting";
  const lines = [
    r.frameMs === null
      ? `GPU not measured yet · budget ${ms(r.budgetMs)} ms (${share}% at ${r.fps} fps) · ${timed}`
      : `GPU ${ms(r.frameMs)} ms a frame of ${ms(r.budgetMs)} (${share}% at ${r.fps} fps) · ${timed}`,
  ];
  const level =
    top > native && pixels >= 0.98 * top
      ? "2× the screen's each way"
      : pixels >= 0.98 * screen
        ? "the screen's own"
        : `${Math.round((100 * pixels) / screen)}% of the screen's`;
  lines.push(`Canvas ${r.canvas.width}×${r.canvas.height} · ${px(pixels)} · ${level}`);
  const supersampled =
    top > native
      ? `2× ${px(top)}`
      : r.refused
        ? "no 2×: the browser refused it"
        : native < screen
          ? "no 2×: the screen is past the cap"
          : `no 2×: ${px(4 * screen)} is past ${px(MAX_SUPERSAMPLED)}`;
  lines.push(`Floor ${px(base)} · screen ${px(screen)} · ${supersampled}`);
  if (r.last) {
    const up = r.last.to > r.last.from;
    const ago = Math.max(0, Math.round((r.now - r.last.at) / 1000));
    lines.push(`${up ? "Up" : "Down"} from ${px(r.last.from)} ${ago} s ago`);
  } else lines.push("No steps yet");
  // 8 to 12 bytes a pixel: no depth, alpha or multisampling, in two or three buffers.
  lines.push(
    `Canvas memory about ${Math.round((pixels * 8) / 1e6)} to ${Math.round((pixels * 12) / 1e6)} MB`,
  );
  return lines;
}
