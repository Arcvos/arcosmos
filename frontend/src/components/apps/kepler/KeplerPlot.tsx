import { useId, useMemo } from "react";
import { cn } from "cn";
import { roundToSignificant } from "@arcosmos/astronomy";
import { isLog, meanMass, withSun, years, type Orbit, type PlotView, type Situation } from "./lab";
import { SERIES_FILL, SERIES_STROKE, type Series } from "./OrbitsDrawing";
import { along, axisOver, ticksOf, type Axis } from "./plot";

/** Room for the axes' numbers and titles, in CSS pixels, on a phone and wider. */
const ROOM = {
  phone: { left: 46, bottom: 40, top: 8, right: 10 },
  wide: { left: 62, bottom: 50, top: 10, right: 18 },
};

/** How large a point is drawn, and how near a click must come to pick it, in CSS pixels. */
const POINT = 5;
const REACH = 14;

/** Below this many pixels between two of the star's points, only its first and last are named. */
const CROWDED = 16;

interface Point {
  orbit: Orbit;
  series: Series;
  x: number;
  y: number;
}

/**
 * Each planet's year against its distance from its star. On even steps (`linear`) the star's
 * planets alone, the year in days; on steps of ten (`log`) the year in years, where P² ∝ a³ is
 * a straight line climbing three steps for every two, and the Sun's planets fit beside them
 * (`both`). `lines` draws Kepler's law through each star's planets, at the mass their own a³ ÷ P²
 * gives it.
 */
export function KeplerPlot({
  situation: s,
  plot,
  picked,
  onPick,
  width,
  height,
  wide,
}: {
  situation: Situation;
  plot: Exclude<PlotView, "none">;
  picked: string | null;
  onPick: (label: string) => void;
  width: number;
  height: number;
  wide: boolean;
}) {
  const clip = useId();
  const log = isLog(plot);
  const sun = withSun(plot);
  const room = wide ? ROOM.wide : ROOM.phone;
  const left = room.left;
  const right = Math.max(left + 1, width - room.right);
  const top = room.top;
  const bottom = Math.max(top + 1, height - room.bottom);

  /** A planet's year in the plot's unit: days on even steps, years on steps of ten. */
  const yearOf = (o: Orbit) => (log ? years(s, o).value : o.days.value);

  const shown = useMemo(
    () => [
      ...s.planets
        .filter((o) => s.marked.includes(o.label))
        .map((o) => ({ o, series: "host" as const })),
      ...(sun ? s.sun.map((o) => ({ o, series: "sun" as const })) : []),
    ],
    [s, sun],
  );
  // The axes hold every planet the plot may show, marked yet or not, so they don't move as
  // the plot fills.
  const { xAxis, yAxis } = useMemo(() => {
    const all = [...s.planets, ...(sun ? s.sun : [])];
    return {
      xAxis: axisOver(
        all.map((o) => o.au.value),
        log,
      ),
      yAxis: axisOver(all.map(yearOf), log),
    };
    // yearOf reads only `log` and the situation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, sun, log]);

  const px = (value: number) => left + along(xAxis, value) * (right - left);
  const py = (value: number) => bottom - along(yAxis, value) * (bottom - top);
  const points: Point[] = shown.map(({ o, series }) => ({
    orbit: o,
    series,
    x: px(o.au.value),
    y: py(yearOf(o)),
  }));

  // Where the star's points crowd (on steps of ten, on a phone), only its ends are named, and
  // beside the Sun's planets those go by their full names, so it's clear whose they are. A name
  // goes in the first of its places that keeps inside the plot and off the other names and points
  // (the star's first above to the left, the Sun's to the right), or is left out: the picked
  // planet's placed first, then the star's ends, then the Sun's planets.
  const hosts = points.filter((p) => p.series === "host");
  const crowded = hosts.some(
    (p, i) => i > 0 && Math.hypot(p.x - hosts[i - 1].x, p.y - hosts[i - 1].y) < CROWDED,
  );
  const isEnd = (p: Point) => {
    const at = hosts.indexOf(p);
    return at === 0 || at === hosts.length - 1;
  };
  const rank = (p: Point) =>
    p.orbit.label === picked ? 0 : isEnd(p) ? 1 : p.series === "sun" ? 2 : 3;
  const names: { p: Point; text: string; box: NameBox; toLeft: boolean }[] = [];
  for (const p of [...points].sort((x, y) => rank(x) - rank(y))) {
    const mine = p.orbit.label === picked;
    if (p.series === "host" && crowded && !isEnd(p) && !mine) continue;
    const text = p.series === "host" && sun && isEnd(p) ? p.orbit.name : p.orbit.label;
    const fits = (box: NameBox) =>
      box.x0 >= left + 2 &&
      box.x1 <= width - 2 &&
      box.y0 >= top &&
      box.y1 <= bottom &&
      !names.some((n) => overlap(n.box, box)) &&
      !points.some((o) => o !== p && overlap(box, around(o)));
    const places = PLACES[p.series];
    const place = places.find((at) => fits(nameBox(p, text, at))) ?? (mine ? places[0] : null);
    if (place) names.push({ p, text, box: nameBox(p, text, place), toLeft: place.toLeft });
  }
  const taken = [...points.map(around), ...names.map((n) => n.box)];

  const unit = log ? "years" : "days";
  const lines =
    plot === "lines" ? lawLines(s, xAxis, px, py, { left, right, top, bottom }, points, taken) : [];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Each planet's year, in ${unit}, against its distance from its star, in AU${log ? ", on axes that go up in steps of ten" : ""}`}
      className="block touch-manipulation select-none"
    >
      <defs>
        <clipPath id={clip}>
          <rect x={left} y={top} width={right - left} height={bottom - top} />
        </clipPath>
      </defs>
      {ticksOf(xAxis).map(({ value, label }) => (
        <g key={`x${value}`}>
          <line
            x1={px(value)}
            x2={px(value)}
            y1={top}
            y2={bottom}
            className={label ? "stroke-white/12" : "stroke-white/5"}
          />
          {label && (
            <text
              x={px(value)}
              y={bottom + 16}
              textAnchor="middle"
              className="fill-muted-foreground text-2xs"
            >
              {label}
            </text>
          )}
        </g>
      ))}
      {ticksOf(yAxis).map(({ value, label }) => (
        <g key={`y${value}`}>
          <line
            x1={left}
            x2={right}
            y1={py(value)}
            y2={py(value)}
            className={label ? "stroke-white/12" : "stroke-white/5"}
          />
          {label && (
            <text
              x={left - 6}
              y={py(value) + 4}
              textAnchor="end"
              className="fill-muted-foreground text-2xs"
            >
              {label}
            </text>
          )}
        </g>
      ))}
      <rect
        x={left}
        y={top}
        width={right - left}
        height={bottom - top}
        className="fill-none stroke-white/25"
      />
      <text
        x={(left + right) / 2}
        y={height - 6}
        textAnchor="middle"
        className="fill-foreground/85 text-xs"
      >
        Distance from its star, in AU
      </text>
      <text
        transform={`translate(${wide ? 14 : 11} ${(top + bottom) / 2}) rotate(-90)`}
        textAnchor="middle"
        className="fill-foreground/85 text-xs"
      >
        Its year, in {unit}
      </text>

      <g clipPath={`url(#${clip})`}>
        {lines.map((line) => (
          <g key={line.series}>
            <polyline
              points={line.points}
              className={cn("fill-none", SERIES_STROKE[line.series])}
              strokeWidth={1.5}
              strokeDasharray="6 4"
              opacity={0.8}
            />
            <text
              transform={`translate(${line.label.x} ${line.label.y}) rotate(${line.label.degrees})`}
              textAnchor="middle"
              dominantBaseline="middle"
              className={cn("text-xs", SERIES_FILL[line.series])}
            >
              {line.text}
            </text>
          </g>
        ))}
      </g>

      {points.map((p) => (
        <g
          key={p.orbit.id}
          transform={`translate(${p.x} ${p.y})`}
          className="cursor-pointer"
          onPointerDown={(event) => {
            event.preventDefault();
            onPick(p.orbit.label);
          }}
        >
          <circle r={REACH} className="fill-transparent" />
          {picked === p.orbit.label && (
            <circle r={POINT + 4} className="fill-none stroke-white" strokeWidth={1.5} />
          )}
          <circle r={POINT} className={SERIES_FILL[p.series]} />
        </g>
      ))}
      {names.map(({ p, text, box, toLeft }) => (
        <text
          key={`name-${p.orbit.id}`}
          x={toLeft ? box.x1 : box.x0}
          y={box.y1 - 3}
          textAnchor={toLeft ? "end" : "start"}
          className="pointer-events-none fill-foreground text-xs"
        >
          {text}
        </text>
      ))}
      {s.marked.length === 0 && (
        <text
          x={(left + right) / 2}
          y={(top + bottom) / 2}
          textAnchor="middle"
          className="fill-muted-foreground text-sm"
        >
          Click a planet to put it here
        </text>
      )}
    </svg>
  );
}

/** About how wide a character of the plot's small text is, in CSS pixels. */
const CHAR = 7;

/** How far a line's name sits from the line, to its middle, in CSS pixels. */
const NAME_OFFSET = 11;

/** Enough room around a line's name: beyond this, nearer its own planets is better. */
const CLEAR = 10;

/** What a line's name gives up for going on the other side of its line, in the score's pixels. */
const AWAY = 40;

/** Half the height of the plot's small text, in CSS pixels. */
const TEXT_HALF = 7;

interface Spot {
  x: number;
  y: number;
}

/** A planet's name's box on the plot, in CSS pixels: x0 to x1 across, y0 to y1 down. */
interface NameBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Where a name can go beside its point: to its left or right, and above, level with or below it. */
interface Place {
  toLeft: boolean;
  level: "above" | "level" | "below";
}

/**
 * The places a name tries, in turn: the star's planets' above to the left first, since their
 * points run up to the right; the Sun's level to the right.
 */
const PLACES: Record<Series, Place[]> = {
  host: [
    { toLeft: true, level: "above" },
    { toLeft: false, level: "below" },
    { toLeft: true, level: "below" },
    { toLeft: false, level: "above" },
  ],
  sun: [
    { toLeft: false, level: "level" },
    { toLeft: false, level: "below" },
    { toLeft: true, level: "level" },
    { toLeft: true, level: "above" },
  ],
};

/** A planet's name's box in a place beside its point. */
function nameBox(p: Point, text: string, { toLeft, level }: Place): NameBox {
  const width = text.length * CHAR;
  const x0 = toLeft ? p.x - POINT - 4 - width : p.x + POINT + 5;
  const y1 = level === "above" ? p.y - POINT + 2 : level === "level" ? p.y + 7 : p.y + POINT + 12;
  return { x0, x1: x0 + width, y0: y1 - 14, y1 };
}

/** How far a spot is from a box, in CSS pixels: 0 inside it. */
function distance(x: number, y: number, b: NameBox) {
  return Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
}

/** A point's own box, for names to keep off. */
const around = (p: Point): NameBox => ({
  x0: p.x - POINT,
  x1: p.x + POINT,
  y0: p.y - POINT,
  y1: p.y + POINT,
});

const overlap = (a: NameBox, b: NameBox) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Kepler's law through each star's planets: P = √(a³ ÷ M), at the mass M their own a³ ÷ P²
 * gives the star, drawn across the plot. Each is named along the line, the star's above its
 * line and the Sun's below its own so the two face apart, where the name keeps clear of the
 * points, their names and the other line's name, as near its own planets as that allows.
 */
function lawLines(
  s: Situation,
  xAxis: Axis,
  px: (au: number) => number,
  py: (years: number) => number,
  box: { left: number; right: number; top: number; bottom: number },
  points: Point[],
  taken: NameBox[],
) {
  const lines: {
    series: Series;
    points: string;
    text: string;
    label: { x: number; y: number; degrees: number };
  }[] = [];
  const kept = [...taken];
  for (const series of ["sun", "host"] as const) {
    const mass = meanMass(s, series);
    const yearAt = (au: number) => Math.sqrt(au ** 3 / mass);
    const steps = 48;
    const xy: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const au = xAxis.min * (xAxis.max / xAxis.min) ** (i / steps);
      xy.push([px(au), py(yearAt(au))]);
    }
    const name = series === "sun" ? "The Sun" : s.host.name;
    const suns = roundToSignificant(mass, 2);
    const amount = `${suns} ${suns === "1" ? "Sun" : "Suns"}`;
    const own = points.filter((p) => p.series === series);
    // Its side first (the star's above its line, the Sun's below), then the other; with the
    // star's name, else, where that finds no clear place (a phone), the mass alone, in the
    // line's color.
    const side = series === "sun" ? -NAME_OFFSET : NAME_OFFSET;
    let best: Spot & { score: number; angle: number; spots: Spot[]; text: string } = {
      score: -Infinity,
      x: -1000,
      y: -1000,
      angle: 0,
      spots: [],
      text: amount,
    };
    for (const text of [`${name}: ${amount}`, amount]) {
      const half = (text.length * CHAR) / 2;
      for (const lift of [side, -side]) {
        const tries = 60;
        for (let i = 1; i < tries; i++) {
          const au = xAxis.min * (xAxis.max / xAxis.min) ** (i / tries);
          const [x0, y0] = [px(au), py(yearAt(au))];
          const [x1, y1] = [px(au * 1.05), py(yearAt(au * 1.05))];
          const angle = Math.atan2(y1 - y0, x1 - x0);
          const x = x0 + lift * Math.sin(angle);
          const y = y0 - lift * Math.cos(angle);
          // Spots along the name, a few pixels apart, each standing for the text around it.
          const count = Math.max(2, Math.ceil((2 * half) / 6));
          const spots = Array.from({ length: count + 1 }, (_, k) => {
            const t = (2 * k) / count - 1;
            return { x: x + t * half * Math.cos(angle), y: y + t * half * Math.sin(angle) };
          });
          const inside = spots.every(
            (p) =>
              p.x > box.left + 4 &&
              p.x < box.right - 4 &&
              p.y > box.top + 8 &&
              p.y < box.bottom - 8,
          );
          if (!inside) continue;
          // How far the text keeps from what's there, its own half height taken off.
          const clearance =
            Math.min(...spots.flatMap((p) => kept.map((k) => distance(p.x, p.y, k)))) - TEXT_HALF;
          const near = Math.min(...own.map((p) => Math.hypot(p.x - x, p.y - y)), 1e6);
          const score = Math.min(clearance, CLEAR) * 100 - near - (lift === side ? 0 : AWAY);
          if (score > best.score) best = { score, x, y, angle, spots, text };
        }
      }
      // A clear place with this text: keep it.
      const clear = best.spots.length
        ? Math.min(...best.spots.flatMap((p) => kept.map((k) => distance(p.x, p.y, k)))) - TEXT_HALF
        : -Infinity;
      if (clear >= 0) break;
    }
    kept.push(...best.spots.map((p) => ({ x0: p.x - 3, x1: p.x + 3, y0: p.y - 6, y1: p.y + 6 })));
    lines.push({
      series,
      points: xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      text: best.text,
      label: { x: best.x, y: best.y, degrees: (best.angle * 180) / Math.PI },
    });
  }
  return lines;
}
