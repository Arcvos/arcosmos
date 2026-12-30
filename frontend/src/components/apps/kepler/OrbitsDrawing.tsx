import { useEffect, useId, useMemo, useRef } from "react";
import { cn } from "cn";
import { displayColor, starColor } from "#/components/apps/portrait/spectral";
import { startRenderLoop } from "#/lib/canvas";
import type { Orbit } from "./lab";
import { ellipseOf, positionAt, reachOf, secondsPerDay } from "./plot";

/** Room kept around the outermost orbit, in CSS pixels, for its planet's label. */
const MARGIN = 22;

/** How large a planet is drawn, and how near a click must come to pick it, in CSS pixels. */
const PLANET = 5;
const REACH = 14;

/** The smallest a star is drawn, in CSS pixels, however small it is at the orbits' scale. */
const STAR_LEAST = 3;

/** Which planets: the star's, in purple, or the Sun's, in the plot's second color. */
export type Series = "host" | "sun";

export const SERIES_FILL: Record<Series, string> = { host: "fill-nebula-soft", sun: "fill-cool" };
export const SERIES_STROKE: Record<Series, string> = {
  host: "stroke-nebula-soft",
  sun: "stroke-cool",
};

/**
 * A star's planets going around it, seen from above, at their true distances and their true
 * relative speeds, sped up so the innermost goes around every few seconds: the inner ones lap
 * the outer. Where each is on its orbit, and which way an orbit points, are made up.
 *
 * In `marking`, a planet not yet on the plot is drawn hollow. Not `playing`, the planets stand
 * where they are. Without motion (reduced motion), they stand where they start.
 */
export function OrbitsDrawing({
  orbits,
  series,
  starRadiusAu,
  temperature,
  marked,
  picked,
  onPick,
  playing,
  width,
  height,
  label,
}: {
  orbits: Orbit[];
  series: Series;
  /** The star's radius in au, to draw it at the orbits' scale where that's large enough. */
  starRadiusAu: number | null;
  /** The star's temperature, for its color. */
  temperature: number | null;
  /** The planets on the plot, while the plot fills as they're clicked; else null. */
  marked: string[] | null;
  picked: string | null;
  onPick: (label: string) => void;
  playing: boolean;
  width: number;
  height: number;
  label: string;
}) {
  const svg = useRef<SVGSVGElement | null>(null);
  const planets = useRef<(SVGGElement | null)[]>([]);
  // The drawing's clock carries on across new steps and sizes, so the planets don't jump back.
  const clock = useRef(0);
  const glow = useId();

  const reach = reachOf(orbits);
  const scale = Math.max(1, (Math.min(width, height) / 2 - MARGIN) / reach);
  const cx = width / 2;
  const cy = height / 2;
  const perDay = useMemo(() => secondsPerDay(orbits), [orbits]);

  useEffect(() => {
    const el = svg.current;
    if (!el || width === 0) return;
    const place = (seconds: number) => {
      const days = seconds / perDay;
      orbits.forEach((o, i) => {
        const p = positionAt(o, i, days);
        planets.current[i]?.setAttribute(
          "transform",
          `translate(${(cx + p.x * scale).toFixed(2)} ${(cy - p.y * scale).toFixed(2)})`,
        );
      });
    };
    if (!playing) {
      place(clock.current);
      return;
    }
    const loop = startRenderLoop(
      el,
      (time) => {
        clock.current = time;
        place(time);
      },
      { startTime: clock.current, restTime: 0 },
    );
    return () => loop.stop();
  }, [orbits, perDay, scale, cx, cy, width, playing]);

  const color = temperature ? displayColor(starColor(temperature, null)) : [1, 0.85, 0.6];
  const rgb = `rgb(${color.map((c) => Math.round(255 * Math.min(1, c))).join(" ")})`;
  const starPx = Math.max(STAR_LEAST, (starRadiusAu ?? 0) * scale);

  return (
    <svg
      ref={svg}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className="block touch-manipulation select-none"
    >
      <defs>
        <radialGradient id={glow}>
          <stop offset="0%" style={{ stopColor: rgb, stopOpacity: 0.9 }} />
          <stop offset="100%" style={{ stopColor: rgb, stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      {orbits.map((o, i) => {
        const e = ellipseOf(o, i);
        return (
          <ellipse
            key={o.id}
            cx={cx + e.cx * scale}
            cy={cy - e.cy * scale}
            rx={e.rx * scale}
            ry={e.ry * scale}
            transform={`rotate(${-e.degrees} ${cx + e.cx * scale} ${cy - e.cy * scale})`}
            className={cn("fill-none", picked === o.label ? "stroke-white/45" : "stroke-white/15")}
            strokeWidth={1}
          />
        );
      })}
      <circle cx={cx} cy={cy} r={Math.max(starPx * 3.5, 10)} fill={`url(#${glow})`} />
      <circle cx={cx} cy={cy} r={starPx} style={{ fill: rgb }} />
      {orbits.map((o, i) => {
        const on = marked === null || marked.includes(o.label);
        return (
          <g
            key={o.id}
            ref={(el) => {
              planets.current[i] = el;
            }}
            transform={`translate(${cx} ${cy})`}
            className="cursor-pointer"
            onPointerDown={(event) => {
              event.preventDefault();
              onPick(o.label);
            }}
          >
            <circle r={REACH} className="fill-transparent" />
            {picked === o.label && (
              <circle r={PLANET + 4} className="fill-none stroke-white" strokeWidth={1.5} />
            )}
            <circle
              r={PLANET}
              className={on ? SERIES_FILL[series] : cn("fill-background", SERIES_STROKE[series])}
              strokeWidth={on ? 0 : 1.5}
            />
            <text x={PLANET + 4} y={-PLANET - 2} className="fill-foreground text-xs">
              {o.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
