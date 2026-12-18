import { useEffect, useMemo, useState } from "react";
import { PauseIcon, PlayIcon } from "lucide-react";
import { cn } from "cn";
import { segment, SEGMENTS, toggle } from "#/components/apps/viewport/overlay";
import type { HabitableZone } from "@arcosmos/astronomy";
import {
  defaultScale,
  drawingReach,
  eccentricAnomaly,
  niceLength,
  roundLabel,
  startingAnomaly,
  trueAnomaly,
  type DiagramPlanet,
  type OrbitScale,
} from "./orbits";
import type { OverlayOrbit } from "./zone";

export type { DiagramPlanet } from "./orbits";

const SIZE = 560;
const CENTER = SIZE / 2;
/** The farthest any orbit reaches from the center, px. */
const OUTER = 236;
/** Where the innermost orbit sits on the log scale, px, clear of the star. */
const INNER_LOG = 44;
/** The largest planet's dot radius, px; the others are in proportion. */
const LARGEST_DOT = 10;
const SMALLEST_DOT = 2.5;
/** Seconds the innermost planet takes to go round once, when playing. */
const SECONDS_PER_INNER_ORBIT = 5;

/** Days of orbit shown per second while playing: the innermost planet goes round in a few seconds. */
function daysPerSecondOf(planets: DiagramPlanet[]) {
  const periods = planets.flatMap((p) => (p.period ? [p.period] : []));
  return periods.length > 0 ? Math.min(...periods) / SECONDS_PER_INNER_ORBIT : 0;
}

/** Whether the planets can be played: at least one has a published period. */
export function canPlay(planets: DiagramPlanet[]) {
  return daysPerSecondOf(planets) > 0;
}

/**
 * The scale a set of orbits reads best on, with any other distances the drawing holds (the
 * habitable zone's edges): log when they span a wide range.
 */
export function scaleFor(planets: DiagramPlanet[], radii: number[] = []): OrbitScale {
  return defaultScale([...planets.map((p) => p.a), ...radii]);
}

/** The star's drawn radius, px, at most: it shrinks to stay inside the innermost orbit. */
const STAR = 7;
const STAR_MIN = 2;
/** Where an orbit's label sits, radians from the top, moving left, for the Nth orbit. */
const OVERLAY_LABEL_STEP = 0.36;

/**
 * A top-down view of one star's planets, filling its box (a viewport's Stage) as a square.
 * Each orbit is drawn from the planet's published semi-major axis and eccentricity, with
 * its closest approach to the right, since the direction isn't published. Dots are sized
 * by published radius. Positions along the orbits are made up; when playing, each planet
 * moves at its published period. OrbitControls sets the scale and plays it.
 *
 * Under the orbits, the habitable zone (`zone`) as two bands, the optimistic and inside it
 * the conservative; over them, other orbits at the same scale (`overlay`, the Sun's planets),
 * dashed. The drawing reaches the planets' farthest points and `radii` (the host's own
 * zone), so a zone put in the star's place can fall outside it, and the planets stay put.
 */
export function OrbitDiagram({
  hostName,
  planets,
  scale,
  playing,
  selectedId,
  hoveredId,
  onHover,
  onSelect,
  zone = null,
  radii = [],
  overlay = [],
  marked = null,
}: {
  hostName: string;
  planets: DiagramPlanet[];
  scale: OrbitScale;
  playing: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  /**
   * Planets marked by a click, as a lab's task has them picked, each ringed; a click then
   * marks or unmarks. Null where nothing is being marked.
   */
  marked?: readonly string[] | null;
  /** The habitable zone to draw, or null for none. */
  zone?: HabitableZone | null;
  /** Distances in au the drawing must reach besides the planets'. */
  radii?: number[];
  /** Orbits drawn over these, at the same scale. */
  overlay?: OverlayOrbit[];
}) {
  const [days, setDays] = useState(0);
  const daysPerSecond = daysPerSecondOf(planets);

  useEffect(() => {
    if (!playing || daysPerSecond === 0) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Capped, so a frame after the tab was hidden doesn't jump.
      const seconds = Math.min(now - last, 100) / 1000;
      last = now;
      setDays((d) => d + seconds * daysPerSecond);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, daysPerSecond]);

  const geometry = useMemo(() => {
    const reach = drawingReach(planets, [...radii, ...overlay.map((o) => o.a * (1 + o.e))]);
    const pxPerAu = OUTER / reach;
    const axes = [...planets.map((p) => p.a), ...radii, ...overlay.map((o) => o.a)];
    const [minA, maxA] = [Math.min(...axes), Math.max(...axes)];
    // Inside the innermost distance the log scale turns linear down to the star, so a
    // what-if zone closer in than every orbit is still drawn, in its place.
    const logRadius = (a: number) =>
      maxA === minA
        ? (OUTER * 0.7 * Math.min(a, minA)) / minA
        : a < minA
          ? (INNER_LOG * a) / minA
          : INNER_LOG +
            ((Math.log(a) - Math.log(minA)) / (Math.log(maxA) - Math.log(minA))) *
              (OUTER - INNER_LOG);
    const largest = Math.max(0, ...planets.map((p) => p.radius ?? 0));
    const dot = (p: DiagramPlanet) =>
      p.radius === null || largest === 0
        ? 3
        : Math.max(SMALLEST_DOT, (LARGEST_DOT * p.radius) / largest);
    // The star stays inside the innermost orbit, so it never hides a planet.
    const innermost = Math.min(
      ...planets.map((p) => (scale === "log" ? logRadius(p.a) : pxPerAu * p.a * (1 - p.e))),
    );
    const star = Math.max(STAR_MIN, Math.min(STAR, innermost * 0.5));
    return { pxPerAu, reach, minA, maxA, logRadius, dot, star };
  }, [planets, radii, overlay, scale]);

  /** A distance from the star (au) as drawn, px; never below 0. */
  const radiusOf = (au: number) =>
    Math.max(0, scale === "log" ? geometry.logRadius(au) : geometry.pxPerAu * au);

  const position = (p: DiagramPlanet, index: number) => {
    const mean = startingAnomaly(index) + (p.period ? (2 * Math.PI * days) / p.period : 0);
    const E = eccentricAnomaly(mean, p.e);
    if (scale === "linear") {
      const k = geometry.pxPerAu * p.a;
      return { x: k * (Math.cos(E) - p.e), y: -k * Math.sqrt(1 - p.e ** 2) * Math.sin(E) };
    }
    const nu = trueAnomaly(E, p.e);
    const r = geometry.logRadius(p.a);
    return { x: r * Math.cos(nu), y: -r * Math.sin(nu) };
  };

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="group"
      aria-label={`The orbits of ${hostName}'s planets, seen from above${zone ? ", with the habitable zone" : ""}${overlay.length > 0 ? ", and the Sun's planets at the same scale" : ""}`}
      className="size-full select-none"
    >
      <defs>
        <radialGradient id="star-glow">
          <stop offset="0%" stopColor="var(--color-warm)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--color-warm)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g transform={`translate(${CENTER} ${CENTER})`}>
        {zone && <ZoneBands zone={zone} radiusOf={radiusOf} />}
        {scale === "log" && <LogRings {...geometry} />}

        {planets.map((p) => {
          const active = p.id === selectedId || p.id === hoveredId;
          const className = cn(
            "fill-none transition-[stroke]",
            p.id === selectedId
              ? "stroke-nebula-soft"
              : active
                ? "stroke-foreground/60"
                : "stroke-foreground/18",
          );
          const width = active ? 1.5 : 1;
          if (scale === "log") {
            return (
              <circle
                key={p.id}
                r={geometry.logRadius(p.a)}
                className={className}
                strokeWidth={width}
              />
            );
          }
          const rx = geometry.pxPerAu * p.a;
          return (
            <ellipse
              key={p.id}
              cx={-rx * p.e}
              rx={rx}
              ry={rx * Math.sqrt(1 - p.e ** 2)}
              className={className}
              strokeWidth={width}
            />
          );
        })}

        {overlay.map((o, i) => (
          <OverlayOrbitMark key={o.id} orbit={o} index={i} scale={scale} radius={radiusOf(o.a)} />
        ))}

        <circle r={geometry.star * (30 / STAR)} fill="url(#star-glow)" />
        <circle r={geometry.star} className="fill-warm" />

        {/*
            Always in the same order: moving a planet's element to draw it on top would cancel
            a click in progress and drop keyboard focus.
          */}
        {planets.map((p, i) => {
          const { x, y } = position(p, i);
          const size = geometry.dot(p);
          const selected = p.id === selectedId;
          const active = selected || p.id === hoveredId;
          const isMarked = marked?.includes(p.id) ?? false;
          return (
            <g
              key={p.id}
              transform={`translate(${x} ${y})`}
              role="button"
              tabIndex={0}
              aria-label={
                marked
                  ? `${p.name}: ${isMarked ? "unmark it" : "mark it"}`
                  : `${p.name}: show its published parameter sets`
              }
              aria-pressed={marked ? isMarked : selected}
              className="cursor-pointer outline-none [&:focus-visible>.focus]:stroke-ring"
              onPointerEnter={() => onHover(p.id)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => onHover(p.id)}
              onBlur={() => onHover(null)}
              onClick={() => onSelect(p.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(p.id);
                }
              }}
            >
              {/* The hit area: bigger than the dot, so small planets are easy to reach. */}
              <circle r={Math.max(size + 6, 13)} className="fill-transparent" />
              <circle
                r={size + 4.5}
                strokeWidth={1.5}
                className={cn(
                  "focus fill-none",
                  selected ? "stroke-nebula-soft" : "stroke-transparent",
                )}
              />
              {isMarked && (
                <circle r={size + 8} strokeWidth={2} className="fill-none stroke-warm" />
              )}
              {p.radius === null ? (
                <circle r={3} className="fill-muted-foreground stroke-card" strokeWidth={2} />
              ) : p.radiusCalculated ? (
                <circle
                  r={Math.max(size - 0.75, 1.5)}
                  strokeWidth={1.5}
                  className="fill-card stroke-nebula-soft"
                />
              ) : (
                <circle r={size} strokeWidth={2} className="fill-nebula-soft stroke-card" />
              )}
              <text
                x={size + 5}
                y={4.5}
                className={cn(
                  "font-mono text-[13px] transition-[fill]",
                  active ? "fill-foreground" : "fill-muted-foreground",
                )}
                style={{ paintOrder: "stroke" }}
                stroke="var(--color-card)"
                strokeWidth={3}
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </g>

      {scale === "linear" && <ScaleBar pxPerAu={geometry.pxPerAu} reach={geometry.reach} />}
    </svg>
  );
}

/** The diagram's controls: its distance scale, and playing the orbits at their periods. */
export function OrbitControls({
  scale,
  onScale,
  playing,
  onPlay,
  playable,
}: {
  scale: OrbitScale;
  onScale: (scale: OrbitScale) => void;
  playing: boolean;
  onPlay: (playing: boolean) => void;
  playable: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label="Distance scale" className={cn(SEGMENTS, "flex-1 sm:max-w-56")}>
        {(["linear", "log"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={scale === s}
            onClick={() => onScale(s)}
            className={segment(scale === s)}
          >
            {s === "linear" ? "Linear" : "Log"}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={!playable}
        aria-pressed={playing}
        onClick={() => onPlay(!playing)}
        className={toggle(playing)}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
        {playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}

/** A bar of round length in AU, for the linear scale. */
function ScaleBar({ pxPerAu, reach }: { pxPerAu: number; reach: number }) {
  const au = niceLength(reach / 4);
  const px = au * pxPerAu;
  const decimals = Math.max(0, -Math.floor(Math.log10(au)));
  return (
    <g transform={`translate(20 ${SIZE - 22})`} className="text-muted-foreground">
      <line x2={px} className="stroke-muted-foreground" strokeWidth={1.5} />
      <line y1={-4} y2={4} className="stroke-muted-foreground" strokeWidth={1.5} />
      <line x1={px} x2={px} y1={-4} y2={4} className="stroke-muted-foreground" strokeWidth={1.5} />
      <text
        x={px / 2}
        y={-9}
        textAnchor="middle"
        className="fill-muted-foreground font-mono text-[13px]"
      >
        {roundLabel(au, decimals)} AU
      </text>
    </g>
  );
}

/** Faint rings at each power of ten AU the orbits span, for the log scale. */
function LogRings({
  minA,
  maxA,
  logRadius,
}: {
  minA: number;
  maxA: number;
  logRadius: (a: number) => number;
}) {
  const rings: number[] = [];
  for (let n = Math.ceil(Math.log10(minA)); n <= Math.floor(Math.log10(maxA)); n++) rings.push(n);
  return (
    <g>
      {rings.map((n) => {
        const r = logRadius(10 ** n);
        return (
          <g key={n}>
            <circle r={r} className="fill-none stroke-border" strokeWidth={1} />
            <text
              y={-r - 5}
              textAnchor="middle"
              className="fill-muted-foreground/80 font-mono text-[12px]"
            >
              {roundLabel(10 ** n, Math.max(0, -n))} AU
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** An annulus between two radii, px, as one path: filled, it leaves the inside clear. */
function annulus(inner: number, outer: number) {
  const ring = (r: number) => `M ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 Z`;
  return inner > 0 ? `${ring(outer)} ${ring(inner)}` : ring(outer);
}

/** The narrowest band, px, that still carries its name. */
const LABELED_BAND = 14;

/**
 * The habitable zone as two bands around the star: the optimistic zone (recent Venus to
 * early Mars), and over it the conservative one (runaway to maximum greenhouse), stronger,
 * with its edges outlined.
 */
function ZoneBands({ zone, radiusOf }: { zone: HabitableZone; radiusOf: (au: number) => number }) {
  const { recentVenus, runawayGreenhouse, maximumGreenhouse, earlyMars } = zone.distance;
  const [optimisticIn, optimisticOut] = [radiusOf(recentVenus), radiusOf(earlyMars)];
  const [conservativeIn, conservativeOut] = [
    radiusOf(runawayGreenhouse),
    radiusOf(maximumGreenhouse),
  ];
  if (optimisticOut <= 0) return null;
  const labelAt = (conservativeIn + conservativeOut) / 2;
  return (
    <g aria-hidden>
      <path
        d={annulus(optimisticIn, optimisticOut)}
        fillRule="evenodd"
        className="fill-habitable/10"
      />
      <path
        d={annulus(conservativeIn, conservativeOut)}
        fillRule="evenodd"
        className="fill-habitable/22"
      />
      <circle r={conservativeIn} className="fill-none stroke-habitable/45" strokeWidth={1} />
      <circle r={conservativeOut} className="fill-none stroke-habitable/45" strokeWidth={1} />
      {conservativeOut - conservativeIn >= LABELED_BAND && (
        <text
          y={labelAt}
          dy={4}
          textAnchor="middle"
          className="fill-habitable/90 font-mono text-[11px] tracking-[0.08em] uppercase"
        >
          Habitable zone
        </text>
      )}
    </g>
  );
}

/** One of another system's orbits (the Sun's planets), dashed, named along it. */
function OverlayOrbitMark({
  orbit,
  index,
  scale,
  radius,
}: {
  orbit: OverlayOrbit;
  index: number;
  scale: OrbitScale;
  /** The orbit's semi-major axis as drawn, px. */
  radius: number;
}) {
  const e = scale === "linear" ? orbit.e : 0;
  const ry = radius * Math.sqrt(1 - e ** 2);
  // Each name at its own angle, from the top leftwards, so neighbouring names don't meet.
  const angle = Math.PI / 2 + index * OVERLAY_LABEL_STEP;
  const x = radius * (Math.cos(angle) - e);
  const y = -ry * Math.sin(angle);
  return (
    <g aria-hidden>
      <ellipse
        cx={-radius * e}
        rx={radius}
        ry={ry}
        className="fill-none stroke-cool/55"
        strokeWidth={1}
        strokeDasharray="4 4"
      />
      <text
        x={x}
        y={y - 5}
        textAnchor="middle"
        className="fill-cool/85 font-mono text-[11px]"
        style={{ paintOrder: "stroke" }}
        stroke="var(--color-card)"
        strokeWidth={3}
      >
        {orbit.name}
      </text>
    </g>
  );
}
