import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { Box } from "#/components/apps/viewport/insets";
import { openBand } from "./model";
import type { Measured, Method } from "./moon";

/** The room kept around the chart, in CSS pixels, and the widest it's drawn. */
const MARGIN = 24;
const MAX_WIDTH = 760;

/** Each measurement's line, and each method's heading, in CSS pixels. */
const LINE = 26;
const HEADING = 34;

/** The room on the left for each line's year, and on the right for its value. */
const YEAR = 52;
const VALUE = 112;

const METHODS: { method: Method; words: string }[] = [
  { method: "moon", words: "By the Moon's edge" },
  { method: "telescopes", words: "By combining telescopes" },
];

/**
 * A star's widths as measured, one line each, by the Moon's edge and by combining telescopes:
 * each a dot with its one-sigma error either side, on one scale of milliarcseconds, oldest
 * first under its method, with its year and its value as published.
 */
export function Methods({
  name,
  widths,
  avoid,
  quiet,
  onStep,
}: {
  name: string;
  widths: Record<Method, Measured[]>;
  avoid: Box[];
  quiet: boolean;
  onStep: (by: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  const all = useMemo(() => [...widths.moon, ...widths.telescopes], [widths]);
  const lo = Math.floor(Math.min(...all.map((m) => m.mas - m.error)));
  const hi = Math.ceil(Math.max(...all.map((m) => m.mas + m.error)));
  const step = hi - lo > 12 ? 2 : 1;

  const band = openBand(avoid, size.height);
  const width = Math.min(MAX_WIDTH, Math.max(240, size.width - 2 * MARGIN));
  const lines = all.length;
  // The axis and its label take a fixed room; the lines and headings close up to fit a short
  // band (a phone's, under the question), down to 0.6 of their size.
  const AXIS_ROOM = 50;
  const room = band.bottom - band.top - 2 * MARGIN - AXIS_ROOM;
  const fit = Math.min(1, Math.max(0.6, room / (METHODS.length * HEADING + lines * LINE)));
  const line = LINE * fit;
  const heading = HEADING * fit;
  const height = METHODS.length * heading + lines * line + AXIS_ROOM;
  const left = (size.width - width) / 2;
  const top = Math.max(band.top + MARGIN, (band.top + band.bottom - height) / 2);
  const x0 = left + YEAR;
  const x1 = left + width - VALUE;
  const x = (mas: number) => x0 + ((x1 - x0) * (mas - lo)) / (hi - lo);
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);

  let y = top;
  const rows: React.ReactNode[] = [];
  for (const { method, words } of METHODS) {
    y += heading;
    rows.push(
      <text key={method} x={left} y={y - 10} className="fill-foreground text-sm font-semibold">
        {words}
      </text>,
    );
    for (const m of widths[method]) {
      const at = y + line / 2;
      rows.push(
        <g key={`${m.bibcode}-${m.basis}`}>
          <title>{`${m.mas} ± ${m.error} mas, ${m.basis}, ${m.bibcode}`}</title>
          <text x={left} y={at + 4} className="fill-foreground/75 text-xs tabular-nums">
            {m.year}
          </text>
          <line
            x1={x(m.mas - m.error)}
            x2={x(m.mas + m.error)}
            y1={at}
            y2={at}
            className="stroke-nebula-soft"
            strokeWidth={2}
          />
          <circle cx={x(m.mas)} cy={at} r={5} className="fill-nebula-soft" />
          <text
            x={left + width}
            y={at + 4}
            textAnchor="end"
            className="fill-foreground/85 text-sm tabular-nums"
          >
            {`${m.mas} ± ${m.error}`}
          </text>
        </g>,
      );
      y += line;
    }
  }
  const axis = y + 10;

  return (
    <div
      ref={boxRef}
      className={cn("absolute inset-0 transition-opacity duration-700", quiet && "opacity-35")}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") onStep(1);
        else if (event.key === "ArrowLeft") onStep(-1);
        else return;
        event.preventDefault();
      }}
    >
      <svg
        role="img"
        aria-label={`${name}'s width as measured ${lines} times, by the Moon's edge and by combining telescopes`}
        tabIndex={0}
        className="absolute inset-0 size-full outline-none"
        width={size.width}
        height={size.height}
      >
        {size.width > 0 && (
          <>
            {ticks.map((mas) => (
              <g key={mas}>
                <line
                  x1={x(mas)}
                  x2={x(mas)}
                  y1={top + 8}
                  y2={axis}
                  className="stroke-foreground/10"
                />
                <text
                  x={x(mas)}
                  y={axis + 16}
                  textAnchor="middle"
                  className="fill-foreground/75 text-xs tabular-nums"
                >
                  {mas}
                </text>
              </g>
            ))}
            {rows}
            <text
              x={(x0 + x1) / 2}
              y={axis + 34}
              textAnchor="middle"
              className="fill-foreground/85 text-sm"
            >
              How wide it looks, in milliarcseconds (mas)
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
