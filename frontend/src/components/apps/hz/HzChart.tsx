import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ExpandIcon,
  MinusIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareDashedMousePointerIcon,
} from "lucide-react";
import { cn } from "cn";
import {
  ButtonWord,
  useViewport,
  ViewportButton,
  ViewportControls,
} from "#/components/apps/viewport/Viewport";
import { drawKeyCorner, drawKeyCursor, type Place } from "#/components/apps/viewport/chartKeys";
import { ChartHint, useChartKeys } from "#/components/apps/viewport/useChartKeys";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import {
  bandEdges,
  boxOf,
  HOME,
  inView,
  nearestPlanet,
  panBy,
  toData,
  toScreen,
  WHOLE,
  zoomAbout,
  type Box,
  type Plotted,
  type Rect,
  type View,
} from "./chart";
import { drawChart, type Mark } from "./draw";
import { bandInWords, kelvins, placeInWords, starlightText } from "./words";

/** What's picked on the chart: a plotted planet, by its index, or one of the Sun's, by its id. */
export type Pick = { kind: "planet"; index: number } | { kind: "solar"; id: string };

/** One of the Sun's planets as the chart marks it. */
export interface SolarMark extends Mark {
  id: string;
}

function samePick(a: Pick | null, b: Pick | null) {
  if (a === null || b === null || a.kind !== b.kind) return a === b;
  return a.kind === "planet"
    ? a.index === (b as typeof a).index
    : a.id === (b as { id: string }).id;
}

/** A press that moves less than this, in CSS pixels, is a click. */
const CLICK_SLOP = 5;
/** How near the cursor a planet must be to be hovered or picked, CSS pixels. */
const REACH = 10;
/** One of the Sun's planets is taken within this, before any other. */
const SOLAR_REACH = 8;
/** How far down the frame the full screen button in its corner reaches, with space, CSS pixels. */
const CORNER = 66;
/** How much one press of a zoom button or key scales the view. */
const BUTTON_STEP = 1.6;
/** A dragged box smaller than this, CSS pixels, clears the selection instead of making one. */
const LEAST_BOX = 6;

type Gesture =
  | { kind: "pan"; x: number; y: number; moved: number }
  | { kind: "brush"; from: [number, number] }
  | { kind: "pinch"; distance: number; x: number; y: number };

/** The view that shows a point: the zone's window if it holds it, else the whole chart, else one centered on it. */
function viewFor(x: number, y: number, now: View): View {
  if (inView(now, x, y)) return now;
  if (inView(HOME, x, y)) return HOME;
  if (inView(WHOLE, x, y)) return WHOLE;
  const halfX = (WHOLE.x0 - WHOLE.x1) / 2;
  const halfY = (WHOLE.y1 - WHOLE.y0) / 2;
  return { x0: x + halfX, x1: x - halfX, y0: y - halfY, y1: y + halfY };
}

/**
 * The chart: every shown planet at its starlight and its star's temperature, over the
 * habitable zone, filling the space the Viewport's interface leaves. Drag pans it; scrolling,
 * a pinch, a double click and the + and - keys zoom; a click picks the planet under the
 * cursor; Shift + drag, or a drag with `brushing` on, selects a box.
 */
export function HzChart({
  plotted,
  mask,
  shown,
  selection,
  pick,
  solar,
  ringed,
  masses,
  calculatedRadii,
  brushing,
  picking,
  onPick,
  onSelect,
  onBrushing,
  onPicking,
  label,
}: {
  plotted: Plotted | null;
  /** 1 for each plotted planet the filters show. */
  mask: Uint8Array | null;
  shown: number;
  selection: Box | null;
  pick: Pick | null;
  solar: SolarMark[];
  /** Plotted planets to ring and name: a searched star's. */
  ringed: number[];
  /** Draws the inner edge for 0.1 and 5 Earth masses too. */
  masses: boolean;
  /** A radius the archive calculated counts by its value (the filters' calculatedRadii). */
  calculatedRadii: boolean;
  /** A plain drag selects rather than pans. */
  brushing: boolean;
  onPick: (pick: Pick | null) => void;
  onSelect: (box: Box | null) => void;
  onBrushing: (on: boolean) => void;
  /** The keys' cursor is out, to pick with (viewport/useChartKeys.tsx). */
  picking: boolean;
  onPicking: (on: boolean) => void;
  /** What it is of, in words. A lab's names no group a question asks for. */
  label: string;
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
    ? { left: 62, right: 30, top: 16, bottom: 48 }
    : { left: 70, right: 36, top: 20, bottom: 50 };
  // With nothing above it, its corner keeps under the full screen button.
  const top = Math.max(insets.top, CORNER - margin.top) + margin.top;
  const rect: Rect = {
    left: insets.left + margin.left,
    top,
    width: Math.max(40, size.width - insets.left - insets.right - margin.left - margin.right),
    height: Math.max(40, size.height - top - insets.bottom - margin.bottom),
  };

  const band = useMemo(() => bandEdges(1), []);
  const massBands = useMemo(() => [bandEdges(0.1), bandEdges(5)], []);

  const view = useRef<View>(HOME);
  const hover = useRef<Pick | null>(null);
  const brush = useRef<Box | null>(null);
  /** The first of two corners clicked, in the chart's units, while the second is awaited. */
  const corner = useRef<Place | null>(null);
  const fontFamily = useRef("ui-sans-serif, system-ui, sans-serif");
  const zoneRgb = useRef("111, 220, 156");
  const frame = useRef(0);
  const hoverFrame = useRef(0);

  // Read by the drawing and the listeners, which are set up once.
  const now = {
    plotted,
    mask,
    selection,
    pick,
    solar,
    ringed,
    masses,
    calculatedRadii,
    brushing,
    rect,
    size,
    onPick,
    onSelect,
    onBrushing,
  };
  const latest = useRef(now);
  latest.current = now;

  const markOf = (which: Pick | null): Mark | null => {
    const s = latest.current;
    if (!which) return null;
    if (which.kind === "solar") return s.solar.find((m) => m.id === which.id) ?? null;
    const p = s.plotted;
    if (!p || which.index >= p.count) return null;
    return { x: p.x[which.index], y: p.y[which.index], label: p.planets.name[p.rows[which.index]] };
  };

  /** The keys' cursor, or the corner of a box that moves next, over the chart. */
  const paintKeys = (ctx: CanvasRenderingContext2D) => {
    const { cursor, box } = keysRef.current?.current ?? { cursor: null, box: null };
    const at = cursor ?? box?.[1] ?? corner.current;
    if (!at) return;
    const [x, y] = toScreen(view.current, latest.current.rect, ...at);
    if (cursor) drawKeyCursor(ctx, x, y);
    else drawKeyCorner(ctx, x, y);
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
    const p = s.plotted;
    drawChart(
      ctx,
      {
        view: view.current,
        rect: s.rect,
        width: s.size.width,
        height: s.size.height,
        plotted: p,
        mask: s.mask,
        band,
        masses: s.masses ? massBands : null,
        selection: s.selection,
        brush: brush.current,
        calculatedRadii: s.calculatedRadii,
        solar: s.solar,
        ringed: s.ringed,
        // The picked planet is ringed and named already, so hovering it adds nothing.
        hover: samePick(hover.current, s.pick) ? null : markOf(hover.current),
        pick: markOf(s.pick),
        zoneRgb: zoneRgb.current,
        fontFamily: fontFamily.current,
      },
      ratio,
      // A planet's name without its star's, where it starts with it: "e" for TRAPPIST-1 e.
      p
        ? s.ringed.map((i) => {
            const row = p.rows[i];
            const name = p.planets.name[row];
            const host = p.planets.hostName[row];
            return host && name.startsWith(`${host} `) ? name.slice(host.length + 1) : name;
          })
        : [],
    );
    paintKeys(ctx);
    // `markOf` reads the latest state through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [band, massBands]);

  const redraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(render);
  }, [render]);

  const setView = useCallback(
    (next: View) => {
      view.current = next;
      redraw();
    },
    [redraw],
  );

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const style = getComputedStyle(box);
    fontFamily.current = style.fontFamily || fontFamily.current;
    // The site's habitable-zone color (styles.css), as the system viewer draws the zone.
    const hex = style.getPropertyValue("--color-habitable").trim();
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (match)
      zoneRgb.current = match
        .slice(1)
        .map((h) => parseInt(h, 16))
        .join(", ");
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

  // Anything the page changes redraws.
  useEffect(
    () => redraw(),
    [
      redraw,
      plotted,
      mask,
      shown,
      selection,
      pick,
      solar,
      ringed,
      masses,
      calculatedRadii,
      size,
      insets,
    ],
  );

  // A planet picked from outside the view, as a search does, is brought into it; so are a
  // searched star's planets.
  useEffect(() => {
    const at = markOf(pick);
    if (at) {
      setView(viewFor(at.x, at.y, view.current));
      return;
    }
    if (plotted && ringed.length > 0) {
      const all = ringed.every((i) => inView(HOME, plotted.x[i], plotted.y[i]));
      const first = ringed[0];
      setView(all ? HOME : viewFor(plotted.x[first], plotted.y[first], WHOLE));
    }
    // `markOf` reads the latest state; only a new pick or ring, or the planets arriving, asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotted, pick, ringed, solar, setView]);

  const placeOf = (event: { clientX: number; clientY: number }) => {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const inside = (r: Rect, x: number, y: number) =>
    x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;

  /** The Sun's planet or the shown planet under a point. */
  const under = (x: number, y: number, reach = REACH): Pick | null => {
    const s = latest.current;
    if (!inside(s.rect, x, y)) return null;
    let solar: SolarMark | null = null;
    let solarAt = SOLAR_REACH;
    for (const m of s.solar) {
      const [sx, sy] = toScreen(view.current, s.rect, m.x, m.y);
      const away = Math.hypot(sx - x, sy - y);
      if (away <= solarAt) {
        solar = m;
        solarAt = away;
      }
    }
    if (solar) return { kind: "solar", id: solar.id };
    if (s.plotted && s.mask) {
      const index = nearestPlanet(s.plotted, s.mask, view.current, s.rect, x, y, reach);
      if (index >= 0) return { kind: "planet", index };
    }
    return null;
  };

  const zoomAt = (x: number, y: number, factor: number) => {
    const r = latest.current.rect;
    const fx = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (y - r.top) / r.height));
    setView(zoomAbout(view.current, fx, fy, factor));
  };
  const zoomMiddle = (factor: number) => setView(zoomAbout(view.current, 0.5, 0.5, factor));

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
      setView(zoomAbout(view.current, fx, fy, factor));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [setView]);

  const keys = useChartKeys<Pick>({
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
    brushing,
    onBrushing,
    picking,
    onPicking,
    selected: () => {
      const box = latest.current.selection;
      return (
        box && [
          [box.xHi, box.yHi],
          [box.xLo, box.yLo],
        ]
      );
    },
    picked: () => {
      const at = markOf(latest.current.pick);
      return at && [at.x, at.y];
    },
    nearest: (x, y) => under(x, y, Infinity),
    onAim: (what) => {
      hover.current = what;
      redraw();
    },
    onPick,
    onBox: (a, b) => onSelect(boxOf(...a, ...b)),
    redraw: () => {
      const { box } = keys.keys.current;
      brush.current = box && boxOf(...box[0], ...box[1]);
      redraw();
    },
    words: {
      at: ([x, y], what) => {
        const near = markOf(what);
        return `${placeInWords(x, y)}, ${bandInWords(x, y, band)}. ${near ? `Nearest planet: ${near.label}, at ${placeInWords(near.x, near.y)}.` : "No planets are shown."}`;
      },
      box: (a, b) =>
        `${starlightText(b[0])} to ${starlightText(a[0])} times Earth's starlight, stars of ${kelvins(b[1])} to ${kelvins(a[1])} K.`,
      picked: (what) => {
        const at = markOf(what);
        return at ? `Picked ${at.label}, at ${placeInWords(at.x, at.y)}.` : "";
      },
    },
  });
  const keysRef = useRef<typeof keys.keys | null>(null);
  keysRef.current = keys.keys;
  const helpId = useId();

  /** A click while a box is being drawn: its first corner, the next click the opposite one. */
  function firstCorner(at: Place) {
    corner.current = at;
    brush.current = null;
    keys.say("First corner set. Click the opposite corner.");
    redraw();
  }
  // A corner left over from a box given up on.
  useEffect(() => {
    if (brushing) return;
    corner.current = null;
    brush.current = null;
    redraw();
  }, [brushing, redraw]);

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
    const s = latest.current;
    if (pointers.current.size === 2) {
      brush.current = null;
      gesture.current = { kind: "pinch", ...twoFingers() };
    } else if ((s.brushing || event.shiftKey) && inside(s.rect, at.x, at.y)) {
      keys.release();
      gesture.current = {
        kind: "brush",
        from: corner.current ?? toData(view.current, s.rect, at.x, at.y),
      };
      // A second tap comes with no move before it, as a mouse's click has: the box is drawn now.
      if (corner.current) {
        const [x, y] = toData(view.current, s.rect, at.x, at.y);
        brush.current = boxOf(...corner.current, x, y);
      }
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
        // The keys' cursor has what it aims at shown; a first corner, the box to the pointer.
        if (keys.keys.current.cursor) return;
        if (corner.current) {
          const [x, y] = toData(view.current, latest.current.rect, at.x, at.y);
          brush.current = boxOf(...corner.current, x, y);
          redraw();
          return;
        }
        const next = under(at.x, at.y);
        if (samePick(next, hover.current)) return;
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
    } else if (g.kind === "brush") {
      const [x, y] = toData(view.current, s.rect, at.x, at.y);
      brush.current = boxOf(g.from[0], g.from[1], x, y);
      redraw();
    }
  }

  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>, cancelled = false) {
    if (!pointers.current.delete(event.pointerId)) return;
    const s = latest.current;
    const g = gesture.current;
    setGrabbing(false);
    if (pointers.current.size > 0) {
      // A pinch that lost a finger goes on as a pan, and won't end as a click.
      const [rest] = [...pointers.current.values()];
      gesture.current = { kind: "pan", x: rest.x, y: rest.y, moved: Infinity };
      return;
    }
    gesture.current = null;
    if (!g || cancelled) {
      brush.current = null;
      redraw();
      return;
    }
    if (g.kind === "pan" && g.moved < CLICK_SLOP) {
      const at = placeOf(event);
      s.onPick(under(at.x, at.y));
    } else if (g.kind === "brush") {
      const dragged = brush.current;
      brush.current = null;
      if (dragged) {
        const [x0, y0] = toScreen(view.current, s.rect, dragged.xHi, dragged.yHi);
        const [x1, y1] = toScreen(view.current, s.rect, dragged.xLo, dragged.yLo);
        const large = Math.abs(x1 - x0) >= LEAST_BOX && Math.abs(y1 - y0) >= LEAST_BOX;
        if (!large && s.brushing && !corner.current) return firstCorner(g.from);
        s.onSelect(large ? dragged : null);
      } else if (s.brushing && !corner.current) {
        return firstCorner(g.from);
      }
      corner.current = null;
      s.onBrushing(false);
      redraw();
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
    if (inside(latest.current.rect, at.x, at.y)) zoomAt(at.x, at.y, 2);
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
    else if (event.key === "0") setView(HOME);
    else if (key === "a") setView(WHOLE);
    else if (event.key === "ArrowLeft") setView(panBy(view.current, step, 0));
    else if (event.key === "ArrowRight") setView(panBy(view.current, -step, 0));
    else if (event.key === "ArrowUp") setView(panBy(view.current, 0, step));
    else if (event.key === "ArrowDown") setView(panBy(view.current, 0, -step));
    else if (key === "b") onBrushing(!brushing);
    else if (event.key === "Escape" && (brushing || selection || pick)) {
      // One thing at a time: the selecting, then the selection, then the pick.
      if (brushing) onBrushing(false);
      else if (selection) onSelect(null);
      else onPick(null);
    } else return;
    event.preventDefault();
  }

  return (
    <div ref={boxRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        // Not an image: a screen reader passes it the arrow keys, which work it.
        role="application"
        aria-label={label}
        aria-describedby={helpId}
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
          brushing
            ? "cursor-crosshair"
            : grabbing
              ? "cursor-grabbing"
              : pointing
                ? "cursor-pointer"
                : "cursor-grab",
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
          aria-label="Show the habitable zone"
          title="The habitable zone (0)"
          onClick={() => setView(HOME)}
        >
          <RotateCcwIcon />
          <ButtonWord>Zone</ButtonWord>
        </ViewportButton>
        <ViewportButton
          aria-label="Show every planet"
          title="Every planet (A)"
          onClick={() => setView(WHOLE)}
        >
          <ExpandIcon />
          <ButtonWord>All planets</ButtonWord>
        </ViewportButton>
        <ViewportButton
          aria-label="Select a box of planets"
          aria-pressed={brushing}
          title="Select a box of planets (B, or Shift + drag)"
          onClick={() => onBrushing(!brushing)}
          className="aria-pressed:bg-nebula/40"
        >
          <SquareDashedMousePointerIcon />
          <ButtonWord>Select</ButtonWord>
        </ViewportButton>
      </ViewportControls>

      <ChartHint
        driving={keys.driving}
        brushing={brushing}
        focused={keys.focused}
        things="planets"
        rect={rect}
        width={size.width}
        height={size.height}
      />
      <p id={helpId} hidden>
        Arrow keys move the chart, plus and minus zoom, zero goes back to the start. Enter puts out
        a cursor to pick a planet with, and B a box to select planets with.
      </p>
      <p role="status" className="sr-only">
        {keys.status}
      </p>
    </div>
  );
}
