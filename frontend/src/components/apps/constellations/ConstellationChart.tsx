import { useId, useMemo } from "react";
import {
  LABEL,
  fit,
  placeLabels,
  project,
  scaleBar,
  skyCenter,
  starRadius,
  starTint,
  type Disc,
  type Size,
} from "./chart";
import type { ChartStar } from "./data";
import type { Figure } from "./figures";

/** Stars brighter than this get diffraction spikes. */
const SPIKES_BELOW = 1.5;

/**
 * A neighbor is drawn at about a third of the size, so its stars are drawn this much larger
 * to still read as stars.
 */
const SIDE_STAR = 1.7;

/** A figure's own animations: when first drawn, its lines draw themselves and its stars come up. */
export const CHART_STYLES = `
@keyframes cst-draw { from { stroke-dashoffset: 1; } }
@keyframes cst-rise { from { opacity: 0; } }
@keyframes cst-pulse { 50% { opacity: 0.35; } }
.cst-line { animation: cst-draw 620ms ease-out backwards; }
.cst-star { animation: cst-rise 480ms ease-out backwards; }
.cst-picked { animation: cst-pulse 2.4s ease-in-out infinite; }
.cst-fade { transition: opacity 400ms ease; }
@media (prefers-reduced-motion: reduce) {
  .cst-line, .cst-star, .cst-picked { animation: none; }
  .cst-fade { transition: none; }
}
`;

/**
 * A constellation as a chart, `size` large: its stars at their positions on the sky (north
 * up, east left), sized by apparent magnitude and tinted by color, joined by the figure's
 * lines. `focused`, each star has its name and is a button; otherwise it is only the
 * figure, as the carousel shows a neighbor.
 */
export function ConstellationChart({
  figure,
  stars,
  size,
  focused,
  picked,
  onPick,
}: {
  figure: Figure;
  /** One per star of the figure, in its order; null for a star the API didn't place. */
  stars: (ChartStar | null)[];
  size: Size;
  focused: boolean;
  picked: number | null;
  onPick: (index: number | null) => void;
}) {
  const uid = useId();

  const chart = useMemo(() => {
    if (size.width < 80 || size.height < 80) return null;
    const placedStars = stars.flatMap((s, i) => (s ? [{ ...s, index: i }] : []));
    if (placedStars.length === 0) return null;
    const center = skyCenter(placedStars.map((s) => s.position));
    const fitted = fit(
      project(
        placedStars.map((s) => s.position),
        center,
      ),
      size,
    );
    const discs: (Disc | null)[] = stars.map(() => null);
    placedStars.forEach((s, n) => {
      discs[s.index] = { ...fitted.points[n], r: starRadius(figure.stars[s.index].mag) };
    });
    const labels = placeLabels(
      discs,
      stars.map((s) => s?.label ?? ""),
      figure.lines,
      size,
    );
    // The order the stars come up in: brightest first.
    const rank = new Map(
      placedStars
        .map((s) => s.index)
        .sort((a, b) => figure.stars[a].mag - figure.stars[b].mag)
        .map((index, n) => [index, n]),
    );
    return { discs, labels, rank, scale: fitted.scale };
  }, [figure, stars, size]);

  if (!chart) return null;
  const bar = scaleBar(chart.scale);
  const grow = focused ? 1 : SIDE_STAR;

  return (
    <svg
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
      role="group"
      aria-label={`${figure.name}, drawn from ${figure.stars.length} stars. Pick a star for what's known about it.`}
      className="block overflow-visible select-none"
      onClick={focused ? () => onPick(null) : undefined}
    >
      <defs>
        {chart.discs.map(
          (d, i) =>
            d && (
              <radialGradient key={i} id={`${uid}-glow-${i}`}>
                <stop offset="0" stopColor={starTint(figure.stars[i].bv)} stopOpacity="0.7" />
                <stop offset="0.3" stopColor={starTint(figure.stars[i].bv)} stopOpacity="0.2" />
                <stop offset="1" stopColor={starTint(figure.stars[i].bv)} stopOpacity="0" />
              </radialGradient>
            ),
        )}
      </defs>

      {figure.lines.map(([a, b], n) => {
        const from = chart.discs[a];
        const to = chart.discs[b];
        if (!from || !to) return null;
        const ends = between(from, to, grow);
        if (!ends) return null;
        const lit = focused && (picked === a || picked === b);
        return (
          <line
            key={`${a}-${b}`}
            {...ends}
            pathLength={1}
            strokeDasharray={1}
            stroke="rgb(190, 200, 255)"
            strokeOpacity={lit ? 0.75 : focused ? 0.34 : 0.5}
            strokeWidth={lit ? 1.4 : focused ? 1.1 : 2.6}
            strokeLinecap="round"
            className="cst-line transition-[stroke-opacity]"
            style={{ animationDelay: `${160 + n * 38}ms` }}
          />
        );
      })}

      {chart.discs.map((d, i) => {
        const star = stars[i];
        const place = chart.labels[i];
        if (!d || !star) return null;
        const spec = figure.stars[i];
        const tint = starTint(spec.bv);
        const isPicked = focused && picked === i;
        const r = d.r * grow;
        return (
          <g
            key={spec.id}
            role="button"
            tabIndex={focused ? 0 : -1}
            aria-label={`${star.label}, magnitude ${spec.mag}`}
            aria-pressed={isPicked}
            className="cst-star group cursor-pointer outline-none"
            style={{ animationDelay: `${80 + (chart.rank.get(i) ?? 0) * 45}ms` }}
            onClick={(event) => {
              event.stopPropagation();
              onPick(isPicked ? null : i);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onPick(isPicked ? null : i);
            }}
          >
            <circle
              cx={d.x}
              cy={d.y}
              r={r * 5 + 4}
              fill={`url(#${uid}-glow-${i})`}
              pointerEvents="none"
            />
            {spec.mag < SPIKES_BELOW && (
              <g
                stroke={tint}
                strokeWidth={0.8}
                strokeOpacity={0.5}
                strokeLinecap="round"
                pointerEvents="none"
              >
                <line x1={d.x - r * 4.5} y1={d.y} x2={d.x + r * 4.5} y2={d.y} />
                <line x1={d.x} y1={d.y - r * 4.5} x2={d.x} y2={d.y + r * 4.5} />
              </g>
            )}
            <circle cx={d.x} cy={d.y} r={r} fill="white" stroke={tint} strokeWidth={1} />
            {focused && (
              <circle
                cx={d.x}
                cy={d.y}
                r={d.r + 6}
                fill="none"
                strokeWidth={1.2}
                className={
                  isPicked
                    ? "cst-picked stroke-nebula-soft"
                    : "stroke-white/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                }
              />
            )}
            {place && (
              <g className="cst-fade" opacity={focused ? 1 : 0}>
                <text
                  x={place.x}
                  y={place.y}
                  textAnchor={place.anchor}
                  dominantBaseline="central"
                  fontSize={LABEL.size}
                  stroke="#04040c"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  className={
                    isPicked
                      ? "fill-foreground font-semibold"
                      : "fill-foreground/70 transition-[fill] group-hover:fill-foreground group-focus-visible:fill-foreground"
                  }
                >
                  {star.label}
                </text>
              </g>
            )}
            {/* A target a finger can hit, whatever the star's size. */}
            <circle cx={d.x} cy={d.y} r={Math.max(16, d.r + 8)} fill="transparent" />
          </g>
        );
      })}

      <g
        aria-hidden
        transform={`translate(${size.width - 18 - bar.pixels}, ${size.height - 16})`}
        opacity={focused ? 1 : 0}
        className="cst-fade text-muted-foreground"
      >
        <path
          d={`M0,-4 V0 H${bar.pixels} V-4`}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.7}
        />
        <text
          x={bar.pixels / 2}
          y={-7}
          textAnchor="middle"
          fontSize={10}
          fill="currentColor"
          className="font-mono"
        >
          {bar.degrees}°
        </text>
      </g>
    </svg>
  );
}

/** A line's ends, stopping short of each star so it doesn't run into its disc. */
function between(a: Disc, b: Disc, grow: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const fromGap = a.r * grow + 5;
  const toGap = b.r * grow + 5;
  if (length <= fromGap + toGap + 2) return null;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  return {
    x1: a.x + ux * fromGap,
    y1: a.y + uy * fromGap,
    x2: b.x - ux * toGap,
    y2: b.y - uy * toGap,
  };
}
