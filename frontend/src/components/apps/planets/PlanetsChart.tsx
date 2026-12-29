import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ExpandIcon, MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { cn } from "cn";
import {
  ButtonWord,
  useViewport,
  ViewportButton,
  ViewportControls,
} from "#/components/apps/viewport/Viewport";
import { drawKeyCursor } from "#/components/apps/viewport/chartKeys";
import { ChartHint, useChartKeys } from "#/components/apps/viewport/useChartKeys";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import type { Placed } from "./data";
import { drawChart, type Mark } from "./draw";
import type { Layer } from "./lab";
import type { Composition } from "./models";
import {
  inView,
  nearestPoint,
  panBy,
  toData,
  toScreen,
  viewOf,
  zoomAbout,
  type LogView,
  type Rect,
  type Spans,
} from "./plot";
import { linesAt, placeInWords } from "./words";

/** What's picked on the chart: a placed planet, by its index, or Earth or Jupiter. */
export type Target = { kind: "planet"; index: number } | { kind: "earth" } | { kind: "jupiter" };

function sameTarget(a: Target | null, b: Target | null) {
  if (a === null || b === null || a.kind !== b.kind) return a === b;
  return a.kind !== "planet" || a.index === (b as typeof a).index;
}

/** Every planet but the far outliers: 0.03 to 30,000 Earth masses, 0.4 to 40 Earth radii. */
export const ALL: LogView = viewOf([0.03, 30000], [0.4, 40]);
/** Earth and Jupiter, with room around them. */
export const YARDSTICKS: LogView = viewOf([0.25, 2000], [0.5, 25]);
/** The small planets, to about 40 Earth masses. */
export const SMALL: LogView = viewOf([0.25, 40], [0.6, 4.6]);

/** How far the view may zoom: decades across and up. */
const SPANS: Spans = { x: [0.4, 9], y: [0.2, 3.5] };

/** A press that moves less than this, in CSS pixels, is a click. */
const CLICK_SLOP = 5;
/** How near the cursor a planet must be to be hovered or picked, CSS pixels. */
const REACH = 10;
/** A ringed planet is taken within this, before any other. */
const RINGED_REACH = 14;
/** Earth or Jupiter is taken within this, before any planet. */
const YARDSTICK_REACH = 9;
/** How far down the frame the full screen button in its corner reaches, with space, CSS pixels. */
const CORNER = 66;
/** How much one press of a zoom button or key scales the view. */
const BUTTON_STEP = 1.6;

type Gesture =
  | { kind: "pan"; x: number; y: number; moved: number }
  | { kind: "pinch"; distance: number; x: number; y: number };

/**
 * The mass–radius chart: every placed planet at its mass (across) and radius (up), on log
 * scales, with Earth and Jupiter, over whatever layers the step draws, filling the space the
 * frame leaves. Drag pans it; scrolling, a pinch, a double click and the + and − keys zoom; a
 * click picks the planet under the cursor. `home` is the view the step opens on, which 0 and
 * the reset button return to.
 */
export function PlanetsChart({
  placed,
  compositions,
  layers,
  earthDensity,
  earth,
  jupiter,
  ringed,
  marked,
  picked,
  madeUp,
  home,
  picking,
  onPick,
  onPicking,
}: {
  placed: Placed | null;
  compositions: (Composition | null)[] | null;
  layers: ReadonlySet<Layer>;
  earthDensity: number;
  earth: Mark;
  jupiter: Mark;
  ringed: number[];
  marked: ReadonlySet<number>;
  picked: Target | null;
  madeUp: Mark | null;
  home: LogView;
  /** The keys' cursor is out, to pick with (viewport/useChartKeys.tsx). */
  picking: boolean;
  onPick: (target: Target | null) => void;
  onPicking: (on: boolean) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [grabbing, setGrabbing] = useState(false);
  const [pointing, setPointing] = useState(false);
  const { insets } = useViewport();

  // Where the chart goes: the frame's free area, less room for the axes around it.
  const narrow = size.width - insets.left - insets.right < 520;
  const margin = narrow
    ? { left: 56, right: 18, top: 14, bottom: 48 }
    : { left: 64, right: 28, top: 18, bottom: 50 };
  // With nothing above it, its corner keeps under the full screen button.
  const top = Math.max(insets.top, CORNER - margin.top) + margin.top;
  const rect: Rect = {
    left: insets.left + margin.left,
    top,
    width: Math.max(40, size.width - insets.left - insets.right - margin.left - margin.right),
    height: Math.max(40, size.height - top - insets.bottom - margin.bottom),
  };

  const view = useRef<LogView>(home);
  const hover = useRef<Target | null>(null);
  const fontFamily = useRef("ui-sans-serif, system-ui, sans-serif");
  const frame = useRef(0);
  const hoverFrame = useRef(0);

  // Read by the drawing and the listeners, which are set up once.
  const now = {
    placed,
    compositions,
    layers,
    earthDensity,
    earth,
    jupiter,
    ringed,
    marked,
    picked,
    madeUp,
    rect,
    size,
    onPick,
  };
  const latest = useRef(now);
  latest.current = now;

  const markOf = (which: Target | null): Mark | null => {
    const s = latest.current;
    if (!which) return null;
    if (which.kind === "earth") return s.earth;
    if (which.kind === "jupiter") return s.jupiter;
    const p = s.placed;
    if (!p || which.index >= p.count) return null;
    return { mass: p.mass[which.index], radius: p.radius[which.index], label: p.name[which.index] };
  };

  const render = useCallback(() => {
    frame.current = 0;
    const s = latest.current;
    const canvas = canvasRef.current;
    if (!canvas || s.size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(s.size.width * ratio);
    const height = Math.round(s.size.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawChart(
      ctx,
      {
        view: view.current,
        rect: s.rect,
        width: s.size.width,
        height: s.size.height,
        placed: s.layers.has("planets") ? s.placed : null,
        compositions: s.compositions,
        layers: s.layers,
        earthDensity: s.earthDensity,
        earth: s.earth,
        jupiter: s.jupiter,
        ringed: s.ringed,
        marked: s.marked,
        picked: markOf(s.picked),
        // The picked planet is ringed and named already, so hovering it adds nothing.
        hover: sameTarget(hover.current, s.picked) ? null : markOf(hover.current),
        madeUp: s.madeUp,
        fontFamily: fontFamily.current,
      },
      ratio,
    );
    const cursor = keysRef.current?.current.cursor;
    if (cursor) drawKeyCursor(ctx, ...toScreen(view.current, s.rect, ...cursor));
    // Where the plot is, for scripts that click a planet (as a walk through an activity does).
    const v = view.current;
    canvas.dataset.plot = [
      v.x0,
      v.x1,
      v.y0,
      v.y1,
      s.rect.left,
      s.rect.top,
      s.rect.width,
      s.rect.height,
    ]
      .map((n) => Number(n.toFixed(4)))
      .join(",");
    // `markOf` reads the latest state through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const redraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(render);
  }, [render]);

  const setView = useCallback(
    (next: LogView) => {
      view.current = next;
      redraw();
    },
    [redraw],
  );

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    fontFamily.current = getComputedStyle(box).fontFamily || fontFamily.current;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(hoverFrame.current);
      frame.current = 0;
      hoverFrame.current = 0;
    };
  }, []);

  // A step's own view, whenever the step changes it.
  const homeKey = `${home.x0},${home.x1},${home.y0},${home.y1}`;
  useEffect(() => {
    setView(home);
    // Only a new view of the step's moves the chart; `home` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeKey, setView]);

  // Anything the page changes redraws.
  useEffect(
    () => redraw(),
    [redraw, placed, compositions, layers, ringed, marked, picked, madeUp, size, insets],
  );

  const placeOf = (event: { clientX: number; clientY: number }) => {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const insideRect = (r: Rect, x: number, y: number) =>
    x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;

  /** Earth, Jupiter or the planet under a point. */
  const under = (x: number, y: number, far = false): Target | null => {
    const s = latest.current;
    if (!insideRect(s.rect, x, y)) return null;
    for (const [kind, m] of [
      ["earth", s.earth],
      ["jupiter", s.jupiter],
    ] as const) {
      const at = nearestPoint([m.mass], [m.radius], view.current, s.rect, x, y, YARDSTICK_REACH);
      if (at === 0) return { kind };
    }
    const p = s.layers.has("planets") ? s.placed : null;
    if (p && s.ringed.length > 0) {
      // The ringed planets first, from a little farther: they're what the step is about.
      const masses = s.ringed.map((i) => p.mass[i]);
      const radii = s.ringed.map((i) => p.radius[i]);
      const at = nearestPoint(masses, radii, view.current, s.rect, x, y, RINGED_REACH);
      if (at >= 0) return { kind: "planet", index: s.ringed[at] };
    }
    if (p) {
      const index = nearestPoint(
        p.mass,
        p.radius,
        view.current,
        s.rect,
        x,
        y,
        far ? Infinity : REACH,
      );
      if (index >= 0) return { kind: "planet", index };
    }
    if (far) {
      // Only Earth and Jupiter are drawn.
      const at = nearestPoint(
        [s.earth.mass, s.jupiter.mass],
        [s.earth.radius, s.jupiter.radius],
        view.current,
        s.rect,
        x,
        y,
        Infinity,
      );
      if (at >= 0) return { kind: at === 0 ? "earth" : "jupiter" };
    }
    return null;
  };

  const zoomAt = (x: number, y: number, factor: number) => {
    const r = latest.current.rect;
    const fx = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (y - r.top) / r.height));
    setView(zoomAbout(view.current, fx, fy, factor, SPANS));
  };
  const zoomMiddle = (factor: number) => setView(zoomAbout(view.current, 0.5, 0.5, factor, SPANS));

  // A scroll over the chart zooms it at once, about the cursor, and never moves the page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      focusVisual(canvas);
      const box = canvas.getBoundingClientRect();
      const r = latest.current.rect;
      const fx = Math.min(1, Math.max(0, (event.clientX - box.left - r.left) / r.width));
      const fy = Math.min(1, Math.max(0, (event.clientY - box.top - r.top) / r.height));
      const factor = Math.exp(-wheelPixels(event, canvas.clientHeight) * 0.002);
      setView(zoomAbout(view.current, fx, fy, factor, SPANS));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [setView]);

  // A planet picked from outside the view is brought into it.
  useEffect(() => {
    const at = markOf(picked);
    if (at && !inView(view.current, at.mass, at.radius)) setView(home);
    // `markOf` reads the latest state; only a new pick asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  const keys = useChartKeys<Target>({
    canvas: canvasRef,
    space: () => {
      const { rect } = latest.current;
      return {
        rect,
        toScreen: (x, y) => toScreen(view.current, rect, x, y),
        toData: (sx, sy) => toData(view.current, rect, sx, sy),
        pan: (fx, fy) => setView(panBy(view.current, fx, fy)),
        zoomAt,
      };
    },
    brushing: false,
    onBrushing: () => {},
    picking,
    onPicking,
    selected: () => null,
    picked: () => {
      const at = markOf(latest.current.picked);
      return at && [at.mass, at.radius];
    },
    nearest: (x, y) => under(x, y, true),
    onAim: (what) => {
      hover.current = what;
      redraw();
    },
    onPick,
    onBox: () => {},
    redraw,
    words: {
      at: ([mass, radius], what) => {
        const near = markOf(what);
        return `${placeInWords(mass, radius)}. ${near ? `Nearest planet: ${near.label}, at ${placeInWords(near.mass, near.radius)}. ` : ""}${linesAt(mass, latest.current.layers)}`;
      },
      box: () => "",
      picked: (what) => {
        const at = markOf(what);
        return at ? `Picked ${at.label}, at ${placeInWords(at.mass, at.radius)}.` : "";
      },
    },
  });
  const keysRef = useRef<typeof keys.keys | null>(null);
  keysRef.current = keys.keys;
  const helpId = useId();

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);

  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = placeOf(event);
    pointers.current.set(event.pointerId, at);
    if (pointers.current.size === 2) {
      gesture.current = { kind: "pinch", ...twoFingers() };
    } else {
      gesture.current = { kind: "pan", x: at.x, y: at.y, moved: 0 };
      setGrabbing(true);
      // A pointer has taken over from the keys' cursor.
      if (picking) onPicking(false);
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const at = placeOf(event);
    const s = latest.current;
    const g = gesture.current;
    if (!pointers.current.has(event.pointerId) || !g) {
      // Hovering: the nearest planet is found at most once a frame.
      if (event.pointerType === "touch" || hoverFrame.current) return;
      hoverFrame.current = requestAnimationFrame(() => {
        hoverFrame.current = 0;
        // The keys' cursor has what it aims at shown.
        if (keys.keys.current.cursor) return;
        const next = under(at.x, at.y);
        if (sameTarget(next, hover.current)) return;
        hover.current = next;
        setPointing(next !== null);
        redraw();
      });
      return;
    }
    pointers.current.set(event.pointerId, at);
    if (g.kind === "pinch" && pointers.current.size === 2) {
      const next = twoFingers();
      const r = s.rect;
      let moved = panBy(view.current, (next.x - g.x) / r.width, (next.y - g.y) / r.height);
      if (g.distance > 0 && next.distance > 0) {
        moved = zoomAbout(
          moved,
          Math.min(1, Math.max(0, (next.x - r.left) / r.width)),
          Math.min(1, Math.max(0, (next.y - r.top) / r.height)),
          next.distance / g.distance,
          SPANS,
        );
      }
      gesture.current = { kind: "pinch", ...next };
      setView(moved);
    } else if (g.kind === "pan") {
      const dx = at.x - g.x;
      const dy = at.y - g.y;
      g.moved += Math.abs(dx) + Math.abs(dy);
      g.x = at.x;
      g.y = at.y;
      if (g.moved >= CLICK_SLOP)
        setView(panBy(view.current, dx / s.rect.width, dy / s.rect.height));
    }
  }

  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>, cancelled = false) {
    if (!pointers.current.delete(event.pointerId)) return;
    const g = gesture.current;
    setGrabbing(false);
    if (pointers.current.size > 0) {
      // A pinch that lost a finger goes on as a pan, and won't end as a click.
      const [rest] = [...pointers.current.values()];
      gesture.current = { kind: "pan", x: rest.x, y: rest.y, moved: Infinity };
      return;
    }
    gesture.current = null;
    if (!g || cancelled) return;
    if (g.kind === "pan" && g.moved < CLICK_SLOP) {
      const at = placeOf(event);
      latest.current.onPick(under(at.x, at.y));
    }
  }

  function onPointerLeave() {
    if (hover.current === null) return;
    hover.current = null;
    setPointing(false);
    redraw();
  }

  function onDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const at = placeOf(event);
    if (insideRect(latest.current.rect, at.x, at.y)) zoomAt(at.x, at.y, 2);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (keys.press(event)) {
      event.preventDefault();
      return;
    }
    const step = 0.12;
    const key = event.key.toLowerCase();
    if (event.key === "+" || event.key === "=") zoomMiddle(BUTTON_STEP);
    else if (event.key === "-" || event.key === "_") zoomMiddle(1 / BUTTON_STEP);
    else if (event.key === "0") setView(home);
    else if (key === "a") setView(ALL);
    else if (event.key === "ArrowLeft") setView(panBy(view.current, step, 0));
    else if (event.key === "ArrowRight") setView(panBy(view.current, -step, 0));
    else if (event.key === "ArrowUp") setView(panBy(view.current, 0, step));
    else if (event.key === "ArrowDown") setView(panBy(view.current, 0, -step));
    else if (event.key === "Escape" && picked) onPick(null);
    else return;
    event.preventDefault();
  }

  const shown = layers.has("planets") && placed ? placed.count : 0;
  return (
    <div ref={boxRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        // Not an image: a screen reader passes it the arrow keys, which work it.
        role="application"
        aria-describedby={helpId}
        aria-label={
          shown > 0
            ? `Chart of ${shown.toLocaleString("en-US")} exoplanets by mass (across) and radius (up), both on scales where each step is ten times the last, with Earth and Jupiter marked.`
            : "Chart of mass (across) against radius (up), both on scales where each step is ten times the last, with Earth and Jupiter marked."
        }
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={(event) => onPointerEnd(event, true)}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
        {...keys.focus}
        className={cn(
          "absolute inset-0 block size-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          grabbing ? "cursor-grabbing" : pointing ? "cursor-pointer" : "cursor-grab",
        )}
      />

      <ViewportControls>
        <ViewportButton
          data-control="zoom"
          aria-label="Zoom out"
          title="Zoom out (−)"
          onClick={() => zoomMiddle(1 / BUTTON_STEP)}
        >
          <MinusIcon />
        </ViewportButton>
        <ViewportButton
          data-control="zoom"
          aria-label="Zoom in"
          title="Zoom in (+)"
          onClick={() => zoomMiddle(BUTTON_STEP)}
        >
          <PlusIcon />
        </ViewportButton>
        <span data-control="divider" aria-hidden="true" className="hidden" />
        <ViewportButton
          aria-label="Back to the step's view"
          title="The step's view (0)"
          onClick={() => setView(home)}
        >
          <RotateCcwIcon />
          <ButtonWord>Reset</ButtonWord>
        </ViewportButton>
        <ViewportButton
          aria-label="Show every planet"
          title="Every planet (A)"
          onClick={() => setView(ALL)}
        >
          <ExpandIcon />
          <ButtonWord>All planets</ButtonWord>
        </ViewportButton>
      </ViewportControls>

      <ChartHint
        driving={keys.driving}
        brushing={false}
        boxes={false}
        focused={keys.focused}
        things="planets"
        rect={rect}
        width={size.width}
        height={size.height}
      />
      <p id={helpId} hidden>
        Arrow keys move the chart, plus and minus zoom, zero goes back to the step's view. Enter
        puts out a cursor to pick a planet with.
      </p>
      <p role="status" className="sr-only">
        {keys.status}
      </p>
    </div>
  );
}
