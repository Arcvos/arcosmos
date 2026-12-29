import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { BodyLook, ChainRun } from "#/components/apps/portrait/renderer";
import { NO_INSETS, type Box } from "#/components/apps/viewport/insets";
import { Button } from "#/components/ui/button";
import { ON_THE_SKY } from "#/components/ui/looks";
import { freeRemoved, prefersReducedMotion } from "#/lib/canvas";
import { openBand } from "./model";
import { FADE_STARTS_MS as LEAD_MS, lightAt } from "./moon";
import { SLOWED } from "./rows";

/** How much of the curve's time follows the fade, at least, in milliseconds. */
export const TAIL_MS = 20;

/** The curve's time marks, in milliseconds: labelled, and fainter between. */
const TICK_MS = 10;
const MINOR_MS = 5;

/** The room kept around the drawing, in CSS pixels. */
const MARGIN = 24;

/** The star's radius, as a share of the telescope's round view. */
const STAR_SHARE = 0.28;

/** The Moon's radius, in the view's radii: so large its edge is nearly straight, as it is. */
const MOON_RADII = 14;

/** How far the playback has got, in milliseconds of the star's own time. */
type Clock = number;

/**
 * The Moon's dark edge passing over a star, in a telescope's round view, slowed down, and the
 * star's light as it goes, drawn as a light curve beside it (under it on a phone). The edge
 * moves right to left, as the Moon moves east against the stars, north up. Its light is a
 * simulation from the star's measured width (moon.ts).
 */
export function Occultation({
  name,
  look,
  fade,
  seed,
  avoid,
  wide,
  quiet,
  label,
  onStep,
}: {
  name: string;
  look: BodyLook;
  /** How long the star's light takes to fade, in milliseconds. */
  fade: number;
  seed: number;
  /** The lab's pieces, which the drawing keeps between. */
  avoid: Box[];
  wide: boolean;
  quiet: boolean;
  label: string;
  onStep: (by: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ChainRun | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drawing, setDrawing] = useState<"starting" | "live" | "flat">("starting");
  const end = Math.ceil((LEAD_MS + fade + TAIL_MS) / TICK_MS) * TICK_MS;
  const [clock, setClock] = useState<Clock>(end);
  const [plays, setPlays] = useState(0);

  const layout = useMemo(() => layoutOf(size, avoid, wide), [size, avoid, wide]);
  const latest = useRef({ layout, size });
  latest.current = { layout, size };

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  // The star, drawn as the other steps draw it, in the middle of the telescope's view.
  const looks = useMemo(() => [look], [look]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    void import("#/components/apps/portrait/renderer").then(({ startChain }) => {
      if (cancelled) return;
      const view = () => {
        const { layout, size } = latest.current;
        const h = Math.max(1, size.height);
        const { x, y, r } = layout.view;
        return {
          centers: [[(x - size.width / 2) / h, (size.height / 2 - y) / h] as [number, number]],
          radii: [(r * STAR_SHARE) / h],
          shown: [size.width > 0],
          alpha: [1],
          sky: 1,
          place: null,
        };
      };
      const started = startChain(canvas, looks, seed, NO_INSETS, view, () => {});
      run.current = started;
      setDrawing(started ? "live" : "flat");
    });
    return () => {
      cancelled = true;
      run.current?.stop();
      run.current = null;
      freeRemoved(canvas);
    };
  }, [looks, seed]);

  useEffect(() => run.current?.redraw(), [layout]);

  // Plays once when shown, and again when asked; at rest with reduced motion.
  useEffect(() => {
    if (prefersReducedMotion()) {
      setClock(end);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const at = Math.min(end, (now - start) / SLOWED);
      setClock(at);
      if (at < end) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [end, plays]);

  const { view, chart } = layout;
  const starR = view.r * STAR_SHARE;
  // The edge's place: on the star's right edge as the fade starts, on its left as it ends.
  const edgeAt = (ms: number) => view.x + starR - (2 * starR * (ms - LEAD_MS)) / fade;
  const moonR = view.r * MOON_RADII;
  const light = (ms: number) => lightAt((ms - LEAD_MS) / fade);
  const clip = `occultation-view-${seed}`;

  return (
    <div
      ref={boxRef}
      className={cn(
        "absolute inset-0 overflow-hidden transition-opacity duration-700",
        quiet && "opacity-35",
      )}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") onStep(1);
        else if (event.key === "ArrowLeft") onStep(-1);
        else return;
        event.preventDefault();
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className={cn(
          "absolute inset-0 block size-full transition-opacity duration-700",
          drawing === "live" ? "opacity-100" : "opacity-0",
        )}
      />
      <svg
        role="img"
        aria-label={label}
        tabIndex={0}
        className="absolute inset-0 size-full outline-none"
        width={size.width}
        height={size.height}
      >
        <defs>
          <clipPath id={clip}>
            <circle cx={view.x} cy={view.y} r={view.r} />
          </clipPath>
        </defs>
        {drawing === "flat" && (
          <circle cx={view.x} cy={view.y} r={starR} className="fill-foreground/90" />
        )}
        <g clipPath={`url(#${clip})`}>
          <circle
            cx={edgeAt(clock) + moonR}
            cy={view.y}
            r={moonR}
            className="fill-background stroke-foreground/25"
            strokeWidth={1.5}
          />
        </g>
        <circle
          cx={view.x}
          cy={view.y}
          r={view.r}
          className="fill-none stroke-foreground/20"
          strokeWidth={1}
        />
        <LightCurve chart={chart} end={end} clock={clock} light={light} name={name} />
      </svg>
      <div
        className={cn(
          ON_THE_SKY,
          "absolute flex -translate-x-1/2 flex-col items-center gap-1 text-center text-sm text-foreground/85 tabular-nums",
        )}
        style={{ left: view.x, top: view.y + view.r + 8 }}
      >
        <span>
          <span className="font-semibold text-foreground">{Math.round(clock)} ms</span>, slowed down{" "}
          {SLOWED} times
        </span>
        <Button size="sm" onClick={() => setPlays((n) => n + 1)} disabled={clock < end}>
          Play it again
        </Button>
      </div>
    </div>
  );
}

/** Where the telescope's view and the curve go, in CSS pixels, between the lab's pieces. */
function layoutOf(size: { width: number; height: number }, avoid: Box[], wide: boolean) {
  const band = openBand(avoid, size.height);
  const top = band.top + MARGIN;
  // Under the view: the clock and its button.
  const under = 84;
  const height = Math.max(120, band.bottom - MARGIN - top);
  const width = Math.max(200, size.width - 2 * MARGIN);
  if (wide) {
    const half = (width - MARGIN) / 2;
    const r = Math.max(40, Math.min(half, height - under) / 2);
    const chartHeight = Math.min(height, half * 0.75);
    return {
      view: { x: MARGIN + half / 2, y: top + (height - under) / 2, r },
      chart: {
        left: MARGIN + half + MARGIN,
        top: top + (height - chartHeight) / 2,
        width: half,
        height: chartHeight,
      },
    };
  }
  const chartHeight = Math.min(220, height * 0.42);
  const viewSpace = height - chartHeight - under;
  const r = Math.max(36, Math.min(width, viewSpace) / 2);
  return {
    view: { x: size.width / 2, y: top + r, r },
    chart: { left: MARGIN, top: top + viewSpace + under, width, height: chartHeight },
  };
}

/** The room the curve's labels take, in CSS pixels: the light's on the left, time's below. */
const AXIS = { left: 64, bottom: 40, top: 8, right: 12 };

/** The star's light against time, drawn as far as the playback has got. */
function LightCurve({
  chart,
  end,
  clock,
  light,
  name,
}: {
  chart: { left: number; top: number; width: number; height: number };
  end: number;
  clock: Clock;
  light: (ms: number) => number;
  name: string;
}) {
  const x0 = chart.left + AXIS.left;
  const x1 = chart.left + chart.width - AXIS.right;
  const y0 = chart.top + AXIS.top;
  const y1 = chart.top + chart.height - AXIS.bottom;
  const x = (ms: number) => x0 + ((x1 - x0) * ms) / end;
  const y = (share: number) => y1 - (y1 - y0) * share;
  const points: string[] = [];
  for (let ms = 0; ms <= clock; ms += 0.25) points.push(`${x(ms)},${y(light(ms))}`);
  points.push(`${x(clock)},${y(light(clock))}`);
  const ticks = Array.from({ length: Math.floor(end / MINOR_MS) + 1 }, (_, i) => i * MINOR_MS);
  return (
    <g aria-hidden>
      {ticks.map((ms) => (
        <line
          key={ms}
          x1={x(ms)}
          x2={x(ms)}
          y1={y0}
          y2={y1}
          className={ms % TICK_MS === 0 ? "stroke-foreground/25" : "stroke-foreground/10"}
        />
      ))}
      {[0, 0.5, 1].map((share) => (
        <line
          key={share}
          x1={x0}
          x2={x1}
          y1={y(share)}
          y2={y(share)}
          className="stroke-foreground/25"
        />
      ))}
      {ticks
        .filter((ms) => ms % TICK_MS === 0)
        .map((ms) => (
          <text
            key={ms}
            x={x(ms)}
            y={y1 + 16}
            textAnchor="middle"
            className="fill-foreground/75 text-xs tabular-nums"
          >
            {ms}
          </text>
        ))}
      <text
        x={(x0 + x1) / 2}
        y={y1 + 34}
        textAnchor="middle"
        className="fill-foreground/85 text-sm"
      >
        Milliseconds
      </text>
      {[
        [1, "All"],
        [0.5, "Half"],
        [0, "None"],
      ].map(([share, words]) => (
        <text
          key={words}
          x={x0 - 8}
          y={y(share as number) + 4}
          textAnchor="end"
          className="fill-foreground/75 text-xs"
        >
          {words}
        </text>
      ))}
      <text
        x={chart.left + 12}
        y={(y0 + y1) / 2}
        textAnchor="middle"
        transform={`rotate(-90 ${chart.left + 12} ${(y0 + y1) / 2})`}
        className="fill-foreground/85 text-sm"
      >
        {`${name}'s light`}
      </text>
      <polyline
        points={points.join(" ")}
        className="fill-none stroke-nebula-soft"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      <circle cx={x(clock)} cy={y(light(clock))} r={4} className="fill-nebula-soft" />
    </g>
  );
}
