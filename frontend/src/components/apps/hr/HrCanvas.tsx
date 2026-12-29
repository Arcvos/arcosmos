import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MinusIcon, PlusIcon, RotateCcwIcon, SquareDashedMousePointerIcon } from "lucide-react";
import { cn } from "cn";
import { labelOfRow } from "#/components/apps/nearby/allStars";
import {
  ButtonWord,
  useViewport,
  ViewportButton,
  ViewportControls,
} from "#/components/apps/viewport/Viewport";
import { drawKeyCorner, drawKeyCursor, type Place } from "#/components/apps/viewport/chartKeys";
import { ChartHint, useChartKeys } from "#/components/apps/viewport/useChartKeys";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import type { Luminary } from "./bright";
import { drawOverlay, type Marked } from "./draw";
import { gpuStars } from "./gpuStars";
import { cpuStars, type StarPainter } from "./painter";
import {
  HOME,
  inView,
  nearestStar,
  orderedBox,
  panBy,
  toData,
  toScreen,
  zoomAbout,
  type Box,
  type Plotted,
  type Rect,
  type View,
} from "./plot";
import { SUN } from "./scales";
import { signed } from "./words";

/**
 * What's picked on the diagram: a plotted star, by its index, the Sun's mark, or one of the
 * brightest stars the diagram marks from Hipparcos, by its HIP number.
 */
export type Pick =
  | { kind: "star"; index: number }
  | { kind: "sun" }
  | { kind: "bright"; hip: number };

function samePick(a: Pick | null, b: Pick | null) {
  if (a === null || b === null || a.kind !== b.kind) return a === b;
  if (a.kind === "star") return a.index === (b as typeof a).index;
  if (a.kind === "bright") return a.hip === (b as typeof a).hip;
  return true;
}

/**
 * Where the stars are drawn coarser while the view moves (StarPainter's movingScale, on the
 * processor only), they're drawn in full once it has been still this long, milliseconds.
 */
const SETTLE = 140;
/** A press that moves less than this, in CSS pixels, is a click. */
const CLICK_SLOP = 5;
/** How near the cursor a star must be to be hovered or picked, CSS pixels. */
const REACH = 12;
/** One of the brightest stars' marks is taken within this, before any plotted star. */
const MARK_REACH = 9;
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

/**
 * The diagram: every shown star as a point of light at its color and absolute magnitude,
 * under the axes and guides, filling the space the Viewport's interface leaves. Drag pans it;
 * scrolling, a pinch, a double click and the + and - keys zoom; a click picks the star under
 * the cursor; Shift + drag, or a drag with `brushing` on, selects a box of stars.
 */
export function HrCanvas({
  plotted,
  mask,
  shown,
  selection,
  pick,
  bright,
  regions,
  radii,
  brushing,
  picking,
  onPick,
  onSelect,
  onBrushing,
  onPicking,
  label,
}: {
  plotted: Plotted | null;
  /** 1 for each plotted star the filters show. */
  mask: Uint8Array | null;
  /** How many that is, which sizes the points. */
  shown: number;
  selection: Box | null;
  pick: Pick | null;
  /** The brightest stars the filters show, brightest first, or null while they're hidden. */
  bright: Luminary[] | null;
  /** Whether the regions are named, and the lines of constant radius drawn. */
  regions: boolean;
  radii: boolean;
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
  const starsRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [grabbing, setGrabbing] = useState(false);
  const [pointing, setPointing] = useState(false);
  const viewport = useViewport();
  const { insets } = viewport;

  // Where the diagram goes: the frame's free area, less room for the axes around it.
  const narrow = size.width - insets.left - insets.right < 520;
  const margin = narrow
    ? { left: 44, right: 40, top: 38, bottom: 42 }
    : { left: 58, right: 58, top: 40, bottom: 44 };
  // With nothing above it, its corner keeps under the full screen button.
  const top = Math.max(insets.top, CORNER - margin.top) + margin.top;
  const rect: Rect = {
    left: insets.left + margin.left,
    top,
    width: Math.max(40, size.width - insets.left - insets.right - margin.left - margin.right),
    height: Math.max(40, size.height - top - insets.bottom - margin.bottom),
  };

  const view = useRef<View>(HOME);
  const hover = useRef<Pick | null>(null);
  const brush = useRef<Box | null>(null);
  /** The first of two corners clicked, in the chart's units, while the second is awaited. */
  const corner = useRef<Place | null>(null);
  const painter = useRef<StarPainter | null>(null);
  /** Whether the GPU draws the stars; false once it can't, or its context is lost. */
  const [onGpu, setOnGpu] = useState(true);
  const fontFamily = useRef("ui-sans-serif, system-ui, sans-serif");
  const frame = useRef(0);
  const hoverFrame = useRef(0);
  /** When the view last moved, and the timer that redraws a coarser picture in full. */
  const moved = useRef({ at: -Infinity, timer: 0 });
  const stale = useRef(true);

  // Read by the drawing and the listeners, which are set up once.
  const now = {
    plotted,
    mask,
    shown,
    selection,
    pick,
    bright,
    regions,
    radii,
    brushing,
    rect,
    size,
    onPick,
    onSelect,
    onBrushing,
  };
  const latest = useRef(now);
  latest.current = now;

  const luminary = (which: Pick | null) =>
    which?.kind === "bright"
      ? (latest.current.bright?.find((s) => s.hip === which.hip) ?? null)
      : null;

  const marked = (p: Plotted | null, which: Pick | null): Marked | null => {
    if (which?.kind === "bright") return luminary(which);
    if (which?.kind !== "star" || !p) return null;
    // One of the brightest stars on its own point goes by the name it's written with.
    const known = latest.current.bright?.find((s) => s.plotted === which.index);
    return {
      bpRp: p.bpRp[which.index],
      absoluteG: p.absoluteG[which.index],
      label: known?.label ?? labelOfRow(p.all, p.rows[which.index]),
    };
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
    const overlay = overlayRef.current;
    if (!overlay || s.size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;

    const paint = painter.current;
    if (stale.current && paint) {
      stale.current = false;
      // The stars' canvas is the diagram's own box, at the screen's density up to a cap.
      const coarse = paint.movingScale < 1 && performance.now() - moved.current.at < SETTLE;
      const scale =
        Math.min(ratio, Math.sqrt(paint.maxPixels / (s.rect.width * s.rect.height))) *
        (coarse ? paint.movingScale : 1);
      if (coarse) {
        window.clearTimeout(moved.current.timer);
        moved.current.timer = window.setTimeout(() => {
          stale.current = true;
          if (!frame.current) frame.current = requestAnimationFrame(render);
        }, SETTLE);
      }
      const width = Math.max(1, Math.round(s.rect.width * scale));
      const height = Math.max(1, Math.round(s.rect.height * scale));
      const { plotted, mask, shown, selection } = s;
      const scene =
        plotted && mask ? { plotted, mask, shown, selection, view: view.current } : null;
      paint.draw(scene, width, height, scale);
    }

    const width = Math.round(s.size.width * ratio);
    const height = Math.round(s.size.height * ratio);
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    drawOverlay(
      ctx,
      {
        view: view.current,
        rect: s.rect,
        width: s.size.width,
        height: s.size.height,
        regions: s.regions,
        radii: s.radii,
        selection: s.selection,
        brush: brush.current,
        // The picked star is ringed and named already, so hovering it adds nothing.
        hover: samePick(hover.current, s.pick) ? null : marked(s.plotted, hover.current),
        pick: marked(s.plotted, s.pick),
        sunHovered: hover.current?.kind === "sun",
        sunPicked: s.pick?.kind === "sun",
        bright:
          s.bright?.map((star) => {
            const is = (which: Pick | null) =>
              (which?.kind === "bright" && which.hip === star.hip) ||
              (which?.kind === "star" && which.index === star.plotted);
            return {
              ...star,
              marked: star.plotted < 0,
              emphasized: is(s.pick) || is(hover.current),
            };
          }) ?? null,
        fontFamily: fontFamily.current,
      },
      ratio,
    );
    paintKeys(ctx);
    // `paintKeys` reads refs alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Draws on the next frame: the names and rings, and with `stars`, the stars again too. */
  const redraw = useCallback(
    (stars: boolean) => {
      if (stars) stale.current = true;
      if (!frame.current) frame.current = requestAnimationFrame(render);
    },
    [render],
  );

  const setView = useCallback(
    (next: View) => {
      view.current = next;
      moved.current.at = performance.now();
      redraw(true);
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
      window.clearTimeout(moved.current.timer);
      frame.current = 0;
      hoverFrame.current = 0;
    };
  }, []);

  // The GPU draws the stars, or the processor where it can't. A canvas keeps the first kind of
  // context it gives, so the other painter gets a canvas of its own (its `key`).
  useEffect(() => {
    const canvas = starsRef.current;
    if (!canvas) return;
    const started = onGpu ? gpuStars(canvas, () => setOnGpu(false)) : cpuStars(canvas);
    if (!started) {
      setOnGpu(false);
      return;
    }
    painter.current = started;
    redraw(true);
    return () => {
      painter.current = null;
      started.stop();
    };
  }, [onGpu, redraw]);

  // Anything the page changes (the stars, a filter, the selection, the frame's size) redraws.
  useEffect(
    () => redraw(true),
    [redraw, plotted, mask, shown, selection, pick, bright, regions, radii, size, insets],
  );

  // A star picked from outside the view, as a search does, brings the whole diagram back.
  useEffect(() => {
    const at = marked(plotted, pick);
    if (at && !inView(view.current, at.bpRp, at.absoluteG)) setView(HOME);
    // `marked` reads the latest stars; only a new pick, or the stars arriving, asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotted, pick, bright, setView]);

  /** A pointer's place on the canvas, CSS pixels. */
  const placeOf = (event: { clientX: number; clientY: number }) => {
    const box = overlayRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const inside = (r: Rect, x: number, y: number) =>
    x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;

  /** The star or the Sun's mark under a point, whichever is nearer. */
  const under = (x: number, y: number, reach = REACH): Pick | null => {
    const s = latest.current;
    if (!inside(s.rect, x, y)) return null;
    const [sunX, sunY] = toScreen(view.current, s.rect, SUN.bpRp, SUN.absoluteG);
    const sun = Math.hypot(sunX - x, sunY - y);
    if (sun <= 8) return { kind: "sun" };
    // A mark is drawn over the stars, so it's taken first; among marks, the nearest.
    let mark: Luminary | null = null;
    let markAt = MARK_REACH;
    for (const star of s.bright ?? []) {
      if (star.plotted >= 0) continue;
      const [bx, by] = toScreen(view.current, s.rect, star.bpRp, star.absoluteG);
      const away = Math.hypot(bx - x, by - y);
      if (away <= markAt) {
        mark = star;
        markAt = away;
      }
    }
    if (mark) return { kind: "bright", hip: mark.hip };
    if (s.plotted && s.mask) {
      const index = nearestStar(s.plotted, s.mask, view.current, s.rect, x, y, reach);
      if (index >= 0) return { kind: "star", index };
    }
    return sun <= reach ? { kind: "sun" } : null;
  };

  const zoomAt = (x: number, y: number, factor: number) => {
    const r = latest.current.rect;
    const fx = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (y - r.top) / r.height));
    setView(zoomAbout(view.current, fx, fy, factor));
  };
  const zoomMiddle = (factor: number) => setView(zoomAbout(view.current, 0.5, 0.5, factor));

  // A scroll over the diagram zooms it at once, about the cursor, and never moves the page:
  // the pointer is in the app. It also takes the focus, so the keys work from then on.
  useEffect(() => {
    const canvas = overlayRef.current;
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

  /** Where a pick is and its name, the Sun's among them. */
  const placeOfPick = (what: Pick | null) =>
    what?.kind === "sun"
      ? { label: "the Sun", bpRp: SUN.bpRp, absoluteG: SUN.absoluteG }
      : marked(latest.current.plotted, what);

  const keys = useChartKeys<Pick>({
    canvas: overlayRef,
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
          [box.x0, box.y0],
          [box.x1, box.y1],
        ]
      );
    },
    picked: () => {
      const at = placeOfPick(latest.current.pick);
      return at && [at.bpRp, at.absoluteG];
    },
    nearest: (x, y) => under(x, y, Infinity),
    onAim: (what) => {
      hover.current = what;
      redraw(false);
    },
    onPick,
    onBox: (a, b) => onSelect(orderedBox({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] })),
    redraw: () => {
      const { box } = keys.keys.current;
      brush.current = box && { x0: box[0][0], y0: box[0][1], x1: box[1][0], y1: box[1][1] };
      redraw(false);
    },
    words: {
      at: ([x, y], what) => {
        const near = placeOfPick(what);
        return `BP − RP ${signed(x, 2)}, absolute G ${signed(y, 1)}. ${near ? `Nearest star: ${near.label}, at ${signed(near.bpRp, 2)} and ${signed(near.absoluteG, 1)}.` : "No stars are shown."}`;
      },
      box: (a, b) =>
        `BP − RP ${signed(a[0], 2)} to ${signed(b[0], 2)}, absolute G ${signed(a[1], 1)} to ${signed(b[1], 1)}.`,
      picked: (what) => {
        const at = placeOfPick(what);
        return at
          ? `Picked ${at.label}, at BP − RP ${signed(at.bpRp, 2)} and absolute G ${signed(at.absoluteG, 1)}.`
          : "";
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
    redraw(false);
  }
  // A corner left over from a box given up on.
  useEffect(() => {
    if (brushing) return;
    corner.current = null;
    brush.current = null;
    redraw(false);
  }, [brushing, redraw]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);

  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()];
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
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
        brush.current = { x0: corner.current[0], y0: corner.current[1], x1: x, y1: y };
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
      // Hovering: the nearest star is found at most once a frame.
      if (event.pointerType === "touch" || hoverFrame.current) return;
      hoverFrame.current = requestAnimationFrame(() => {
        hoverFrame.current = 0;
        // The keys' cursor has what it aims at shown; a first corner, the box to the pointer.
        if (keys.keys.current.cursor) return;
        if (corner.current) {
          const [x, y] = toData(view.current, latest.current.rect, at.x, at.y);
          brush.current = { x0: corner.current[0], y0: corner.current[1], x1: x, y1: y };
          redraw(false);
          return;
        }
        const next = under(at.x, at.y);
        if (samePick(next, hover.current)) return;
        hover.current = next;
        setPointing(next !== null);
        redraw(false);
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
      brush.current = { x0: g.from[0], y0: g.from[1], x1: x, y1: y };
      redraw(false);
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
      redraw(false);
      return;
    }
    if (g.kind === "pan" && g.moved < CLICK_SLOP) {
      const at = placeOf(event);
      s.onPick(under(at.x, at.y));
    } else if (g.kind === "brush") {
      const dragged = brush.current;
      brush.current = null;
      if (dragged) {
        const [x0, y0] = toScreen(view.current, s.rect, dragged.x0, dragged.y0);
        const [x1, y1] = toScreen(view.current, s.rect, dragged.x1, dragged.y1);
        const large = Math.abs(x1 - x0) >= LEAST_BOX && Math.abs(y1 - y0) >= LEAST_BOX;
        if (!large && s.brushing && !corner.current) return firstCorner(g.from);
        s.onSelect(large ? orderedBox(dragged) : null);
      } else if (s.brushing && !corner.current) {
        return firstCorner(g.from);
      }
      corner.current = null;
      s.onBrushing(false);
      redraw(false);
    }
  }

  function onPointerLeave() {
    if (hover.current === null) return;
    hover.current = null;
    setPointing(false);
    redraw(false);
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
    if (event.key === "+" || event.key === "=") zoomMiddle(BUTTON_STEP);
    else if (event.key === "-" || event.key === "_") zoomMiddle(1 / BUTTON_STEP);
    else if (event.key === "0") setView(HOME);
    else if (event.key === "ArrowLeft") setView(panBy(view.current, step, 0));
    else if (event.key === "ArrowRight") setView(panBy(view.current, -step, 0));
    else if (event.key === "ArrowUp") setView(panBy(view.current, 0, step));
    else if (event.key === "ArrowDown") setView(panBy(view.current, 0, -step));
    else if (event.key.toLowerCase() === "b") onBrushing(!brushing);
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
        key={onGpu ? "gpu" : "cpu"}
        ref={starsRef}
        aria-hidden
        className="pointer-events-none absolute"
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      />
      <canvas
        ref={overlayRef}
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
          aria-label="Show the whole diagram"
          title="Whole diagram (0)"
          onClick={() => setView(HOME)}
        >
          <RotateCcwIcon />
          <ButtonWord>Reset</ButtonWord>
        </ViewportButton>
        <ViewportButton
          aria-label="Select a box of stars"
          aria-pressed={brushing}
          title="Select a box of stars (B, or Shift + drag)"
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
        things="stars"
        rect={rect}
        width={size.width}
        height={size.height}
      />
      <p id={helpId} hidden>
        Arrow keys move the chart, plus and minus zoom, zero goes back to the start. Enter puts out
        a cursor to pick a star with, and B a box to select stars with.
      </p>
      <p role="status" className="sr-only">
        {keys.status}
      </p>
    </div>
  );
}
