// The boxes a class drew, over the diagram they were drawn on: the H–R diagram's stars, or
// the habitable zone chart's planets, as each opens. A box drawn while a student had moved
// closer is where it was, in the axes' own units.
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { drawOverlay } from "#/components/apps/hr/draw";
import { HOME as HR_HOME, toScreen as hrScreen } from "#/components/apps/hr/plot";
import * as chart from "#/components/apps/hz/chart";
import { drawChart } from "#/components/apps/hz/draw";
import { usePlanets } from "#/components/apps/hz/planets";
import { filtersOf, type HzSearch } from "#/components/apps/hz/search";
import { LABEL_GLASS } from "#/components/ui/looks";
import { boxLabel, boxLooks, placeLabels, typicalBox, type Area } from "./boxes";
import type { AnswerRow, Box } from "./tally";

/** The habitable zone's color (styles.css, --color-habitable), as the chart's drawing takes it. */
const ZONE_RGB = "111, 220, 156";

/** A diagram students draw boxes on, and the state its step opened it in. */
export type Drawing = { instrument: "hr" } | { instrument: "habitable-zone"; state: HzSearch };

/** Where the axes' inside is in the frame, CSS pixels. */
interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The room each diagram's axes take around it, narrow and wide: what each app leaves
 * (HrCanvas.tsx, HzChart.tsx).
 */
const MARGINS = {
  hr: [
    { left: 44, right: 40, top: 38, bottom: 42 },
    { left: 58, right: 58, top: 40, bottom: 44 },
  ],
  "habitable-zone": [
    { left: 62, right: 30, top: 16, bottom: 48 },
    { left: 70, right: 36, top: 20, bottom: 50 },
  ],
};

export function BoxPlot({
  drawing,
  rows,
  active,
}: {
  drawing: Drawing;
  rows: AnswerRow[];
  /** The kind of box to bring forward: its place among `rows`, or null for all alike. */
  active: number | null;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  const margin = MARGINS[drawing.instrument][size.width < 640 ? 0 : 1];
  const rect: Rect = {
    left: margin.left,
    top: margin.top,
    width: Math.max(0, size.width - margin.left - margin.right),
    height: Math.max(0, size.height - margin.top - margin.bottom),
  };
  const ready = rect.width > 0 && rect.height > 0;
  return (
    <div
      ref={frame}
      aria-hidden="true"
      className="relative h-[clamp(19rem,44vw,31rem)] overflow-hidden bg-black"
    >
      {ready && drawing.instrument === "hr" && <Stars rect={rect} size={size} />}
      {ready && drawing.instrument === "habitable-zone" && (
        <Planets rect={rect} size={size} state={drawing.state} />
      )}
      {ready && <Boxes instrument={drawing.instrument} rect={rect} rows={rows} active={active} />}
    </div>
  );
}

/** A box on a diagram, in the pixels of its axes' inside. */
function areaOf(instrument: Drawing["instrument"], rect: Rect, box: Box): Area {
  const inside = { left: 0, top: 0, width: rect.width, height: rect.height };
  const [a, b] =
    instrument === "hr"
      ? [hrScreen(HR_HOME, inside, box.x0, box.y0), hrScreen(HR_HOME, inside, box.x1, box.y1)]
      : [
          chart.toScreen(chart.HOME, inside, box.x0, box.y0),
          chart.toScreen(chart.HOME, inside, box.x1, box.y1),
        ];
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    width: Math.abs(a[0] - b[0]),
    height: Math.abs(a[1] - b[1]),
  };
}

/** Where the habitable zone chart writes the zone's name as it opens (drawBand in hz/draw.ts). */
function zoneName(rect: Rect): Area {
  const temperature = 6900;
  const i = chart.BAND_TEMPERATURES.indexOf(temperature);
  const band = chart.bandEdges(1);
  const { x, y, width } = areaOf("habitable-zone", rect, {
    x0: Math.log10(band.runawayGreenhouse[i]),
    x1: Math.log10(band.maximumGreenhouse[i]),
    y0: temperature,
    y1: temperature,
  });
  return { x: x + width / 2 - 54, y: y - 9, width: 108, height: 18 };
}

/** Under this width of axes, CSS pixels, a plot has one label. */
const SMALL_PLOT = 440;

/** A label's width, near enough to place it: its letters at 13 px, and its padding. */
const labelWidth = (text: string) => 7.1 * text.length + 14;

function Boxes({
  instrument,
  rect,
  rows,
  active,
}: {
  instrument: Drawing["instrument"];
  rect: Rect;
  rows: AnswerRow[];
  active: number | null;
}) {
  const looks = boxLooks(rows);
  const drawn = rows.reduce((n, { boxes }) => n + boxes.length, 0);
  /** The more boxes there are, the fainter each, so that where they agree stands out. */
  const faint = Math.min(0.9, Math.max(0.2, 24 / Math.max(1, drawn)));
  // The kind brought forward is labeled first, so it always has the room.
  // A small plot has room for one label, and the list under it tells the others by their lines.
  const only = active ?? (rect.width < SMALL_PLOT ? rows.findIndex(({ right }) => right) : null);
  const named = rows
    .map((row, i) => ({ i, box: typicalBox(row.boxes), text: `${boxLabel(row)}, ${row.count}` }))
    .filter((label) => label.box !== null && (only === null || label.i === only));
  const places = placeLabels(
    named.map(({ box, text }) => ({
      box: areaOf(instrument, rect, box!),
      width: labelWidth(text),
    })),
    rect,
    instrument === "habitable-zone" ? [zoneName(rect)] : [],
  );
  return (
    <div className="absolute overflow-hidden" style={{ ...rect }}>
      <svg width={rect.width} height={rect.height} className="absolute inset-0">
        {rows.map((row, i) => (
          <g
            key={`${row.right} ${row.label}`}
            fill="none"
            stroke={looks[i].color}
            strokeWidth={1.75}
            strokeDasharray={looks[i].dash}
            className="transition-opacity duration-200"
            opacity={active === null ? faint : active === i ? 1 : 0.12}
          >
            {row.boxes.map(({ box }, j) => (
              <rect key={j} rx={2} {...areaOf(instrument, rect, box)} />
            ))}
          </g>
        ))}
      </svg>
      {named.map(({ i, text }, n) => {
        const at = places[n];
        return (
          at && (
            <span
              key={i}
              className={cn(
                LABEL_GLASS,
                "absolute flex items-center px-1.5 text-xs font-semibold whitespace-nowrap",
              )}
              style={{ left: at.x, top: at.y, height: at.height, color: looks[i].color }}
            >
              {text}
            </span>
          )
        );
      })}
    </div>
  );
}

/** Draws on a canvas the size of the frame, at the screen's density, whenever `draw` changes. */
function Drawn({
  size,
  draw,
}: {
  size: { width: number; height: number };
  draw: (ctx: CanvasRenderingContext2D, ratio: number, fontFamily: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    draw(ctx, ratio, getComputedStyle(canvas).fontFamily);
  });
  return <canvas ref={ref} className="absolute inset-0 size-full" />;
}

/**
 * The H–R diagram: its axes drawn as the app draws them, over a picture of every star it
 * opens on (public/classroom/, made by scripts/build-star-picture.mjs). The stars themselves
 * are a 12 MB download, for a backdrop.
 */
function Stars({ rect, size }: { rect: Rect; size: { width: number; height: number } }) {
  return (
    <>
      <img
        src="/classroom/hr-stars.webp"
        alt=""
        className="absolute opacity-75"
        style={{ ...rect }}
      />
      <Drawn
        size={size}
        draw={(ctx, ratio, fontFamily) =>
          drawOverlay(
            ctx,
            {
              ...size,
              view: HR_HOME,
              rect,
              regions: false,
              radii: false,
              selection: null,
              brush: null,
              hover: null,
              pick: null,
              sunHovered: false,
              sunPicked: false,
              bright: null,
              fontFamily,
            },
            ratio,
          )
        }
      />
    </>
  );
}

/** The habitable zone chart, with the planets its step shows. */
function Planets({
  rect,
  size,
  state,
}: {
  rect: Rect;
  size: { width: number; height: number };
  state: HzSearch;
}) {
  const { planets } = usePlanets();
  const filters = filtersOf(state);
  const plotted = useMemo(() => planets && chart.placePlanets(planets), [planets]);
  const band = useMemo(() => chart.bandEdges(1), []);
  return (
    <Drawn
      size={size}
      draw={(ctx, ratio, fontFamily) =>
        drawChart(
          ctx,
          {
            ...size,
            view: chart.HOME,
            rect,
            plotted,
            mask: plotted && chart.visibility(plotted, filters),
            band,
            masses: null,
            selection: null,
            brush: null,
            calculatedRadii: filters.calculatedRadii,
            solar: [],
            ringed: [],
            hover: null,
            pick: null,
            zoneRgb: ZONE_RGB,
            fontFamily,
          },
          ratio,
          [],
        )
      }
    />
  );
}
