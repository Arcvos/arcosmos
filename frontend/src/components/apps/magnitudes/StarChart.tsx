import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn } from "cn";
import { openBand } from "#/components/apps/star-size/model";
import type { Box } from "#/components/apps/viewport/insets";
import {
  distanceTicks,
  glowOf,
  magnitudeIn,
  magnitudeTicks,
  placeLabels,
  placesOf,
  rangeOf,
  spanOf,
  uOfLy,
  type Labeled,
  type Rect,
} from "./chart";
import { inSet, type Show, type StarSet } from "./lab";
import type { MagStar } from "./model";

/** How long the stars take to move to 10 parsecs or back, and any other change, in milliseconds. */
const TO_TEN_MS = 3200;
const MOVE_MS = 1400;

/** The move's easing: slow out, slow in. */
const EASE = "cubic-bezier(0.65, 0, 0.35, 1)";

/**
 * The room around the plot, in CSS pixels: at each side, for the magnitude axis, under the plot
 * for the distance axis, the strip for stars with no G, a star's size at the brightest, and how
 * far a tap reaches.
 */
const ROOM = {
  phone: { side: 10, axis: 30, under: 46, strip: 30, pad: 24, core: 6.5, hit: 18, max: Infinity },
  wide: { side: 40, axis: 46, under: 56, strip: 34, pad: 24, core: 9, hit: 14, max: 1500 },
};

/** A star's name on the drawing: 13 px, the smallest text to read. */
const NAME_PX = 13;

function onMotionChange(change: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/** Whether the reader asks for less motion. False on the server. */
function useReducedMotion() {
  return useSyncExternalStore(
    onMotionChange,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** A minus sign, not a hyphen, for a negative magnitude. */
/** Every whole magnitude the axis can tick, in any view. */
const WHOLE_MAGNITUDES = Array.from({ length: 35 }, (_, i) => i - 12);

const SUN_WORDS = "The Sun, from 10 parsecs";
const TEN_WORDS = "10 parsecs";

const signed = (m: number) => (m < 0 ? `−${Math.abs(m)}` : String(m));

/**
 * The stars as a chart, drawn as an SVG across the lab's frame: up and down by their magnitude in
 * G, brighter higher, and across by the order they look bright in (`sky`) or by their distance
 * (`distance`, `ten`). In `ten` they stay at their distances and rise or sink to how bright each
 * would look from 10 parsecs. Each is drawn as large and as bright as it looks in the layout,
 * colored by its BP − RP: a picture, not a value.
 *
 * Every change of layout moves the stars there, more slowly to 10 parsecs and back; names fade
 * out while they move. With reduced motion everything is where it's going at once.
 */
export function StarChart({
  stars,
  show,
  set,
  marks,
  pick,
  eye,
  sun,
  standardLy,
  reachLy,
  tenLine,
  avoid,
  wide,
  quiet,
  label,
  note,
  onPick,
  onTravel,
  onStep,
}: {
  stars: MagStar[];
  show: Show;
  set: StarSet;
  /** Names of stars to point out: ringed and always named. */
  marks: string[];
  /** The picked star's key. */
  pick: string | undefined;
  /** The eye's limit, the Sun's absolute G, and 10 parsecs in light-years. */
  eye: number;
  sun: number;
  standardLy: number;
  /** How far the nearest stars reach, in light-years: shaded where they're shown by distance. */
  reachLy: number;
  /** Whether to draw where 10 parsecs is, by distance. */
  tenLine: boolean;
  /** The lab's pieces, which the chart is drawn between (useLabShell().chrome). */
  avoid: Box[];
  wide: boolean;
  /** Drawn faintly, behind a card that covers it. */
  quiet: boolean;
  /** What the drawing shows, for a screen reader. */
  label: string;
  /** The picked star's note, placed beside it. */
  note: React.ReactNode;
  onPick: (key: string | undefined) => void;
  /** Told when the stars set out for 10 parsecs, and when they've arrived. */
  onTravel: (traveling: boolean) => void;
  /** The arrow keys, over the drawing. */
  onStep: (by: number) => void;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const boxRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [noteSize, setNoteSize] = useState({ width: 0, height: 0 });
  const [font, setFont] = useState("sans-serif");
  const reduced = useReducedMotion();
  const room = wide ? ROOM.wide : ROOM.phone;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    setFont(getComputedStyle(box).fontFamily);
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  // How long this layout's move takes, kept from the render that changed it.
  const layoutKey = `${show}|${set}`;
  const motion = useRef({ key: layoutKey, show, ms: MOVE_MS, travels: false });
  if (motion.current.key !== layoutKey) {
    const ten = (show === "ten") !== (motion.current.show === "ten");
    const travels = show === "ten" && motion.current.show !== "ten";
    motion.current = { key: layoutKey, show, ms: ten ? TO_TEN_MS : MOVE_MS, travels };
  }
  const ms = reduced ? 0 : motion.current.ms;

  // Names show only once the stars have arrived: not before `restAt`, which a new layout
  // and a new frame each push back.
  const [resting, setResting] = useState(true);
  const restAt = useRef(0);
  const restLater = (wait: number) => {
    restAt.current = Math.max(restAt.current, performance.now() + wait);
    setResting(false);
    return setTimeout(() => {
      if (performance.now() >= restAt.current - 5) setResting(true);
    }, wait);
  };
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduced) return;
    const { ms, travels } = motion.current;
    if (travels) onTravel(true);
    const rest = restLater(ms + 100);
    const timer = setTimeout(() => {
      if (travels) onTravel(false);
    }, ms + 100);
    return () => {
      clearTimeout(rest);
      clearTimeout(timer);
      if (travels) onTravel(false);
    };
    // Only a new layout moves the stars this way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  const plot = useMemo(() => {
    const band = openBand(avoid, size.height);
    const width = Math.min(size.width - 2 * room.side, room.max);
    const left = (size.width - width) / 2 + room.axis;
    const right = left - room.axis + width - 8;
    const top = band.top + room.pad + NAME_PX;
    const strip = stars.some((s) => inSet(s, set) && magnitudeIn(s, show) === null);
    const bottom = band.bottom - room.under - (strip ? room.strip : 0);
    return { band, left, right, top, bottom: Math.max(top + 40, bottom), strip };
  }, [avoid, size, room, stars, set, show]);

  // A new frame (the headline grew, the window changed) glides the stars to their places
  // too, so the names wait for them. Not the first frame measured: nothing moves into it.
  const frame = [plot.top, plot.bottom, plot.left, plot.right].map(Math.round).join("|");
  const lastFrame = useRef({ frame, measured: false });
  useLayoutEffect(() => {
    const before = lastFrame.current;
    lastFrame.current = { frame, measured: size.width > 0 };
    if (!before.measured || before.frame === frame || reduced) return;
    const timer = restLater(MOVE_MS + 100);
    return () => clearTimeout(timer);
    // Only a new frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  const span = useMemo(() => spanOf(stars, standardLy), [stars, standardLy]);
  const range = useMemo(
    () => rangeOf(stars, show, set, { eye, sun }),
    [stars, show, set, eye, sun],
  );
  const places = useMemo(() => placesOf(stars, show, set, span), [stars, show, set, span]);

  const xOf = (u: number) => plot.left + u * (plot.right - plot.left);
  const yOf = (m: number) =>
    plot.top + ((m - range.bright) / (range.faint - range.bright)) * (plot.bottom - plot.top);
  const stripY = plot.bottom + room.under + room.strip * 0.4;
  const top = range.bright + 0.6;

  const drawn = stars.map((star) => {
    const place = places.get(star.key)!;
    const x = xOf(place.u);
    const y = place.mag === null ? stripY : yOf(place.mag);
    const k = place.mag === null ? 0.16 : glowOf(place.mag, top);
    const core = room.core * k;
    const ring = Math.max(core * 1.5, 5) + 3;
    const ringed = set === "both" && (star.brightRank !== null || star.nearRank !== null);
    const twice = set === "both" && star.brightRank !== null && star.nearRank !== null;
    const pointed = marks.includes(star.name) || star.key === pick;
    // How far out the star reaches as drawn, its rings included.
    const reach = pointed ? ring + 7 : twice ? ring + 3 : ringed ? ring : Math.max(core * 1.4, 4);
    return { star, x, y, k, alpha: place.alpha, core, ring, reach };
  });

  const byDistance = show !== "sky";
  const xTicks = byDistance ? distanceTicks(span) : [];
  const yTicks = magnitudeTicks(range, plot.bottom - plot.top, wide ? 34 : 26);
  const reachX = xOf(uOfLy(reachLy, span));
  const tenX = xOf(uOfLy(standardLy, span));
  const shaded = show === "distance" && set !== "brightest";
  const absolute = show === "ten";
  const yTitle = absolute
    ? "Magnitude from 10 parsecs (brighter up)"
    : "Magnitude in G (brighter up)";
  const xTitle = byDistance
    ? wide
      ? "Distance from the Sun, in light-years (each line about 3 times farther)"
      : "Distance from the Sun, light-years"
    : wide
      ? "In order of how bright they look: brightest at the left"
      : "Brightest-looking at the left";
  const eyeWords = wide ? "The faintest the eye can see, about 6" : "Faintest by eye, about 6";
  const nearWords = wide ? "Where the 20 nearest lie" : "The nearest";

  // The note on a picked star: beside it, or on a phone above or below it.
  function besideStar(star: { x: number; y: number }) {
    return {
      left: Math.min(
        Math.max(
          8,
          star.x + room.hit + noteSize.width + 8 <= size.width - 8
            ? star.x + room.hit
            : star.x - room.hit - noteSize.width,
        ),
        size.width - 8 - noteSize.width,
      ),
      top: Math.min(
        Math.max(plot.band.top + 4, star.y - noteSize.height / 2),
        plot.band.bottom - noteSize.height - 4,
      ),
    };
  }
  function overOrUnder(star: { x: number; y: number }) {
    const under = star.y < (plot.band.top + plot.band.bottom) / 2;
    return {
      left: Math.min(Math.max(8, star.x - noteSize.width / 2), size.width - 8 - noteSize.width),
      top: under
        ? Math.min(star.y + room.hit, plot.band.bottom - noteSize.height - 4)
        : Math.max(star.y - room.hit - noteSize.height, plot.band.top + 4),
    };
  }

  const picked = drawn.find((d) => d.star.key === pick && d.alpha > 0) ?? null;
  useLayoutEffect(() => {
    const el = noteRef.current;
    if (!el) return;
    const next = { width: el.offsetWidth, height: el.offsetHeight };
    if (next.width !== noteSize.width || next.height !== noteSize.height) setNoteSize(next);
  });
  const notePlace = picked && (wide ? besideStar(picked) : overOrUnder(picked));

  // Names: the picked and the pointed out first, then the brightest-looking.
  const labels = useMemo(() => {
    if (size.width === 0) return new Map<string, Rect>();
    const ctx = document.createElement("canvas").getContext("2d");
    const widthOf = (text: string, bold: boolean) => {
      if (!ctx) return text.length * 7.5;
      ctx.font = `${bold ? 600 : 400} ${NAME_PX}px ${font}`;
      return ctx.measureText(text).width;
    };
    const wanted = drawn
      .filter((d) => d.alpha > 0 && !(note && d.star.key === pick))
      .map((d) => ({
        d,
        rank:
          d.star.key === pick
            ? -2
            : marks.includes(d.star.name)
              ? -1
              : (magnitudeIn(d.star, show) ?? 99),
      }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ d }): Labeled => ({
        key: d.star.key,
        x: d.x,
        y: d.y,
        clear: d.reach + 4,
        width: widthOf(d.star.name, d.star.key === pick || marks.includes(d.star.name)) + 2,
        height: NAME_PX + 4,
      }));
    const forced = new Set(
      drawn
        .filter((d) => d.star.key === pick || marks.includes(d.star.name))
        .map((d) => d.star.key),
    );
    const bounds = {
      left: room.side,
      right: size.width - room.side,
      top: plot.band.top + 2,
      bottom: plot.band.bottom - 2,
    };
    const discs = drawn
      .filter((d) => d.alpha > 0)
      .map((d) => ({ key: d.star.key, x: d.x, y: d.y, r: d.reach + 6 }));
    // The words the chart writes itself, where they are once the stars have arrived.
    const words = (text: string, px: number, x: number, y: number, anchor = "start"): Rect => {
      let w = text.length * px * 0.55;
      if (ctx) {
        ctx.font = `400 ${px}px ${font}`;
        w = ctx.measureText(text).width;
      }
      const left = anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x;
      return { left: left - 2, top: y - px * 0.8, right: left + w + 2, bottom: y + px * 0.3 };
    };
    const guides: Rect[] = [
      words(yTitle, 13, plot.left - room.axis, plot.top - NAME_PX - 6),
      ...yTicks.map((m) => words(signed(m), 11, plot.left - 8, yOf(m) + 4, "end")),
      ...(byDistance ? xTicks : []).map((ly) =>
        words(ly.toLocaleString("en-US"), 11, xOf(uOfLy(ly, span)), plot.bottom + 16, "middle"),
      ),
      words(
        xTitle,
        13,
        (plot.left + plot.right) / 2,
        plot.bottom + (byDistance ? 36 : 24),
        "middle",
      ),
    ];
    if (plot.strip) guides.push(words("No G", 13, plot.left - room.axis, stripY + 4));
    if (!absolute) guides.push(words(eyeWords, 13, plot.right, yOf(eye) - 7, "end"));
    if (absolute) guides.push(words(SUN_WORDS, 13, plot.right, yOf(sun) - 7, "end"));
    if (byDistance && (tenLine || absolute)) {
      guides.push(words(TEN_WORDS, 13, tenX + 6, plot.bottom - 6));
    }
    if (shaded)
      guides.push(words(nearWords, 13, Math.max(plot.left + 6, reachX - 6), plot.top - 2, "end"));
    if (note && notePlace && noteSize.width > 0) {
      guides.push({
        left: notePlace.left,
        top: notePlace.top,
        right: notePlace.left + noteSize.width,
        bottom: notePlace.top + noteSize.height,
      });
    }
    // A phone has no room to spare: a name a little farther out reads as another star's.
    return placeLabels(wanted, bounds, [...avoid, ...guides], forced, discs, wide);
    // `drawn` follows from the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    places,
    range,
    plot,
    size,
    font,
    marks,
    pick,
    note,
    show,
    set,
    avoid,
    room,
    noteSize,
    tenLine,
    wide,
  ]);

  const moving = (extra = "") => ({
    transition: ms ? `transform ${ms}ms ${EASE}, opacity 700ms ease${extra}` : "none",
  });
  const fade = (on: boolean, wait = 0): React.CSSProperties => ({
    opacity: on ? 1 : 0,
    transition: reduced ? "none" : `opacity 500ms ease ${on ? wait : 0}ms`,
  });

  return (
    <div
      ref={boxRef}
      className={cn(
        "absolute inset-0 overflow-hidden transition-opacity duration-700",
        quiet && "opacity-35",
      )}
    >
      {size.width > 0 && (
        <svg
          width={size.width}
          height={size.height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onClick={() => onPick(undefined)}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") onStep(1);
            else if (event.key === "ArrowLeft") onStep(-1);
            else if (event.key === "Escape" && pick) onPick(undefined);
            else return;
            event.preventDefault();
          }}
          className="absolute inset-0 block outline-none select-none"
        >
          <defs>
            {drawn.map(({ star }, i) => {
              const [r, g, b] = star.color;
              const color = `rgb(${r} ${g} ${b})`;
              return (
                <radialGradient key={star.key} id={`${id}-${i}`}>
                  <stop offset="0" stopColor="white" />
                  <stop offset="0.14" stopColor={color} />
                  <stop offset="0.4" stopColor={color} stopOpacity="0.32" />
                  <stop offset="1" stopColor={color} stopOpacity="0" />
                </radialGradient>
              );
            })}
          </defs>

          {/* Where the nearest stars lie, by distance. */}
          <g style={fade(shaded, ms)}>
            <rect
              x={plot.left}
              y={plot.top - NAME_PX}
              width={Math.max(0, reachX - plot.left)}
              height={plot.bottom - plot.top + NAME_PX}
              className="fill-cool/10"
            />
            <text
              x={Math.max(plot.left + 6, reachX - 6)}
              y={plot.top - 2}
              textAnchor="end"
              className="fill-cool text-xs"
            >
              {nearWords}
            </text>
          </g>

          {/* The magnitude axis, its lines across the plot. */}
          <text
            x={plot.left - room.axis}
            y={plot.top - NAME_PX - 6}
            className="fill-muted-foreground text-xs"
          >
            {yTitle}
          </text>
          {/* Every whole magnitude is drawn, those not ticked unseen, so a tick that comes or
              goes moves with the scale rather than jumping to its place. */}
          {WHOLE_MAGNITUDES.map((m) => (
            <g
              key={m}
              style={{
                transform: `translate(0px, ${yOf(m)}px)`,
                opacity: yTicks.includes(m) ? 1 : 0,
                ...moving(),
              }}
            >
              <line
                x1={plot.left}
                x2={plot.right}
                className="stroke-foreground/8"
                strokeWidth={1}
              />
              <text
                x={plot.left - 8}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-2xs tabular-nums"
              >
                {signed(m)}
              </text>
            </g>
          ))}

          {/* The distance axis, or what the order means. */}
          {byDistance ? (
            <g>
              {xTicks.map((ly) => (
                <g key={ly} style={{ transform: `translate(${xOf(uOfLy(ly, span))}px, 0px)` }}>
                  <line y1={plot.top} y2={plot.bottom} className="stroke-foreground/8" />
                  <text
                    y={plot.bottom + 16}
                    textAnchor="middle"
                    className="fill-muted-foreground text-2xs tabular-nums"
                  >
                    {ly.toLocaleString("en-US")}
                  </text>
                </g>
              ))}
              <text
                x={(plot.left + plot.right) / 2}
                y={plot.bottom + 36}
                textAnchor="middle"
                className="fill-muted-foreground text-xs"
              >
                {xTitle}
              </text>
            </g>
          ) : (
            <text
              x={(plot.left + plot.right) / 2}
              y={plot.bottom + 24}
              textAnchor="middle"
              className="fill-muted-foreground text-xs"
            >
              {xTitle}
            </text>
          )}

          {/* The stars with no G, under the plot. */}
          {plot.strip && (
            <text
              x={plot.left - room.axis}
              y={stripY}
              dominantBaseline="middle"
              className="fill-muted-foreground text-xs"
            >
              No G
            </text>
          )}

          {/* The eye's limit, as the stars look. */}
          <g style={{ ...fade(!absolute, ms) }}>
            <g style={{ transform: `translate(0px, ${yOf(eye)}px)`, ...moving() }}>
              <line
                x1={plot.left}
                x2={plot.right}
                strokeDasharray="6 5"
                strokeWidth={1.5}
                className="stroke-foreground/45"
              />
              <text x={plot.right} y={-7} textAnchor="end" className="fill-foreground/70 text-xs">
                {eyeWords}
              </text>
            </g>
          </g>

          {/* The Sun, from 10 parsecs. */}
          <g style={fade(absolute && resting)}>
            <g style={{ transform: `translate(0px, ${yOf(sun)}px)`, ...moving() }}>
              <line
                x1={plot.left}
                x2={plot.right}
                strokeDasharray="6 5"
                strokeWidth={1.5}
                className="stroke-warm/70"
              />
              <text x={plot.right} y={-7} textAnchor="end" className="fill-warm text-xs">
                {SUN_WORDS}
              </text>
            </g>
          </g>

          {/* Where 10 parsecs is. */}
          <g style={fade(byDistance && (tenLine || absolute))}>
            <line
              x1={tenX}
              x2={tenX}
              y1={plot.top - NAME_PX}
              y2={plot.bottom}
              strokeDasharray="3 4"
              strokeWidth={1.5}
              className="stroke-nebula-soft/70"
            />
            <text x={tenX + 6} y={plot.bottom - 6} className="fill-nebula-soft text-xs">
              {TEN_WORDS}
            </text>
          </g>

          {/* How far each star moved to 10 parsecs. */}
          <g style={fade(absolute && resting, 0)}>
            {drawn.map(({ star, x, alpha }) =>
              alpha > 0 && star.g && star.absG ? (
                <line
                  key={star.key}
                  x1={x}
                  x2={x}
                  y1={yOf(star.g.value)}
                  y2={yOf(star.absG.value)}
                  strokeWidth={1}
                  className="stroke-foreground/20"
                />
              ) : null,
            )}
          </g>

          {/* The stars. */}
          {drawn.map(({ star, x, y, k, alpha, ring }, i) => {
            const both = set === "both";
            const marked = marks.includes(star.name);
            const isPicked = star.key === pick;
            const at = labels.get(star.key);
            const shown = alpha > 0;
            return (
              <g
                key={star.key}
                style={{
                  transform: `translate(${x}px, ${y}px)`,
                  opacity: alpha,
                  ...moving(),
                }}
                aria-hidden
              >
                <g
                  style={{
                    transform: `scale(${k})`,
                    opacity: 0.55 + 0.45 * k,
                    ...moving(),
                  }}
                >
                  <circle r={room.core * 3} fill={`url(#${id}-${i})`} />
                </g>
                {both && star.brightRank !== null && (
                  <circle r={ring} fill="none" strokeWidth={1.5} className="stroke-nebula-soft" />
                )}
                {both && star.nearRank !== null && (
                  <circle
                    r={ring + (star.brightRank !== null ? 3 : 0)}
                    fill="none"
                    strokeWidth={1.5}
                    className="stroke-cool"
                  />
                )}
                {(marked || isPicked) && (
                  <circle
                    r={ring + 7}
                    fill="none"
                    strokeWidth={isPicked ? 2 : 1.5}
                    strokeDasharray={isPicked ? undefined : "3 3"}
                    className="stroke-foreground"
                  />
                )}
                <circle
                  r={room.hit}
                  fill="transparent"
                  pointerEvents={shown ? "all" : "none"}
                  className="cursor-pointer"
                  onClick={(event) => {
                    event.stopPropagation();
                    onPick(isPicked ? undefined : star.key);
                  }}
                >
                  <title>{star.name}</title>
                </circle>
                {at && (
                  <text
                    x={at.left - x}
                    y={(at.top + at.bottom) / 2 - y}
                    dominantBaseline="central"
                    stroke="var(--color-void)"
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    style={fade(resting && shown, 150)}
                    className={cn(
                      "pointer-events-none text-xs",
                      marked || isPicked ? "fill-foreground font-semibold" : "fill-foreground/80",
                    )}
                  >
                    {star.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {picked && note && (
        <div
          ref={noteRef}
          className="absolute z-10"
          style={{
            left: notePlace?.left ?? 0,
            top: notePlace?.top ?? 0,
            ...fade(resting && noteSize.width > 0),
          }}
        >
          {note}
        </div>
      )}
    </div>
  );
}
