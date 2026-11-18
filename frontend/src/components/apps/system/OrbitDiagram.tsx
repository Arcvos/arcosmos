import { useEffect, useMemo, useState } from "react";
import { PauseIcon, PlayIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "#/components/ui/button";
import {
  defaultScale,
  eccentricAnomaly,
  niceLength,
  roundLabel,
  startingAnomaly,
  trueAnomaly,
  type OrbitScale,
} from "./orbits";

/** What the diagram needs to draw one planet, all from published composite values. */
export interface DiagramPlanet {
  id: string;
  name: string;
  /** Its letter, or its name when it has none. */
  label: string;
  /** Semi-major axis, AU. */
  a: number;
  /** Eccentricity; 0 when none is published. */
  e: number;
  /** Orbital period, days; null when none is published, and the planet doesn't move. */
  period: number | null;
  /** Radius, Earth radii; null when none is published. */
  radius: number | null;
  /** True when the archive calculated the radius from the mass. */
  radiusCalculated: boolean;
}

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

/** The scale a set of orbits reads best on: log when they span a wide range. */
export function scaleFor(planets: DiagramPlanet[]): OrbitScale {
  return defaultScale(planets.map((p) => p.a));
}

/**
 * A top-down view of one star's planets, filling its box (a viewport's Stage) as a square.
 * Each orbit is drawn from the planet's published semi-major axis and eccentricity, with
 * its closest approach to the right, since the direction isn't published. Dots are sized
 * by published radius. Positions along the orbits are made up; when playing, each planet
 * moves at its published period. OrbitControls sets the scale and plays it.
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
}: {
  hostName: string;
  planets: DiagramPlanet[];
  scale: OrbitScale;
  playing: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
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
    const reach = Math.max(...planets.map((p) => p.a * (1 + p.e)));
    const pxPerAu = OUTER / reach;
    const axes = planets.map((p) => p.a);
    const [minA, maxA] = [Math.min(...axes), Math.max(...axes)];
    const logRadius = (a: number) =>
      maxA === minA
        ? OUTER * 0.7
        : INNER_LOG +
          ((Math.log(a) - Math.log(minA)) / (Math.log(maxA) - Math.log(minA))) *
            (OUTER - INNER_LOG);
    const largest = Math.max(0, ...planets.map((p) => p.radius ?? 0));
    const dot = (p: DiagramPlanet) =>
      p.radius === null || largest === 0
        ? 3
        : Math.max(SMALLEST_DOT, (LARGEST_DOT * p.radius) / largest);
    return { pxPerAu, reach, minA, maxA, logRadius, dot };
  }, [planets]);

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
      aria-label={`The orbits of ${hostName}'s planets, seen from above`}
      className="size-full select-none"
    >
      <defs>
        <radialGradient id="star-glow">
          <stop offset="0%" stopColor="var(--color-warm)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--color-warm)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g transform={`translate(${CENTER} ${CENTER})`}>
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

        <circle r={30} fill="url(#star-glow)" />
        <circle r={7} className="fill-warm" />

        {/*
            Always in the same order: moving a planet's element to draw it on top would cancel
            a click in progress and drop keyboard focus.
          */}
        {planets.map((p, i) => {
          const { x, y } = position(p, i);
          const size = geometry.dot(p);
          const selected = p.id === selectedId;
          const active = selected || p.id === hoveredId;
          return (
            <g
              key={p.id}
              transform={`translate(${x} ${y})`}
              role="button"
              tabIndex={0}
              aria-label={`${p.name}: show its published parameter sets`}
              aria-pressed={selected}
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
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label="Distance scale"
        className="inline-flex rounded-lg border border-border bg-background/40 p-0.5"
      >
        {(["linear", "log"] as const).map((s) => (
          <Button
            key={s}
            variant={scale === s ? "secondary" : "ghost"}
            size="xs"
            aria-pressed={scale === s}
            onClick={() => onScale(s)}
            className="px-2.5"
          >
            {s === "linear" ? "Linear" : "Log scale"}
          </Button>
        ))}
      </div>
      <Button
        variant="outline"
        size="xs"
        disabled={!playable}
        onClick={() => onPlay(!playing)}
        className="px-2.5"
      >
        {playing ? <PauseIcon data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
        {playing ? "Pause" : "Play orbits"}
      </Button>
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
