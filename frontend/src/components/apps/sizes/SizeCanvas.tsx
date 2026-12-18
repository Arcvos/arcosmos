import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { PerfReadout } from "#/components/apps/portrait/PerfReadout";
import type { BodyLook, ComparisonRun } from "#/components/apps/portrait/renderer";
import { displayColor } from "#/components/apps/portrait/spectral";
import { LABEL_GLASS } from "#/components/apps/viewport/surface";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import { freeRemoved } from "#/lib/canvas";
import { layoutAt, zoomBy } from "./layout";

/** One of the two bodies compared, as the drawing labels it. */
export interface ComparedBody {
  name: string;
  /** Its radius, as the page prints it. */
  radius: string;
  look: BodyLook;
}

/** Below this radius on screen, in CSS pixels, a body is ringed so it can be found. */
const TINY = 6;
/** How much one key press scales the view. */
const KEY_STEP = 1.25;

/** A body's color for the drawing shown before WebGL starts, or without it. */
function cssColor(look: BodyLook) {
  const linear =
    look.kind === "star"
      ? displayColor(look.star.color)
      : look.planet.color.map((c, i) => (c + look.planet.band[i]) / 2);
  const [r, g, b] = linear.map((c) => Math.round(255 * c ** (1 / 2.2)));
  return `rgb(${r} ${g} ${b})`;
}

/**
 * The two bodies, stars or planets, side by side at their true relative size, filling the
 * Viewport and drawn in the space its interface leaves. `zoom` runs from 0, both in view, to
 * 1, the smaller one up close: the card's zoom bar, the dock's buttons, scrolling over the
 * drawing, a pinch and the + and - keys set it through `onZoom`. Each is labeled, and one too
 * small to see is ringed.
 */
export function SizeCanvas({
  stars,
  radii,
  seed,
  zoom,
  onZoom,
  onAspect,
  onDrawn,
  clearCorner = 0,
}: {
  stars: [ComparedBody, ComparedBody];
  /** In solar radii. */
  radii: [number, number];
  seed: number;
  zoom: number;
  onZoom: (t: number) => void;
  /** Told the free area's width over its height whenever it changes, for a zoom control. */
  onAspect?: (aspect: number) => void;
  /** Told once its first frame is drawn, or that the device can't draw it. */
  onDrawn?: () => void;
  /** Something sits in the frame's top right corner, this many CSS pixels wide: labels clear it. */
  clearCorner?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ComparisonRun | null>(null);
  // Null until it's known whether the device can draw it.
  const [live, setLive] = useState<boolean | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const viewport = useViewport();
  const { insets } = viewport;

  // The frame's free area, in CSS pixels, where the bodies are centered.
  const area = {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, size.width - insets.left - insets.right),
    height: Math.max(1, size.height - insets.top - insets.bottom),
  };
  const aspect = area.width / area.height;
  const layout = layoutAt(radii, aspect, zoom);

  // Read by the listeners, which are set up once.
  const now = { zoom, aspect, radii, onZoom, insets };
  const latest = useRef(now);
  latest.current = now;
  /** Scales the view by `factor`, above 1 closer. */
  const zoomStep = (factor: number) => {
    const { zoom: t, aspect: a, radii: r, onZoom: set } = latest.current;
    set(zoomBy(r, a, t, factor));
  };

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    void import("#/components/apps/portrait/renderer").then(({ startComparison }) => {
      if (cancelled) return;
      const { insets: initialInsets, zoom: initialZoom } = latest.current;
      const started = startComparison(
        canvas,
        [stars[0].look, stars[1].look],
        radii,
        seed,
        initialInsets,
        initialZoom,
      );
      run.current = started;
      setLive(started !== null);
    });
    return () => {
      cancelled = true;
      if (!run.current) return;
      run.current.stop();
      run.current = null;
      freeRemoved(canvas);
    };
  }, [stars, radii, seed]);

  // Told from here, not as it starts, so the canvas is on the page by then.
  useEffect(() => {
    if (live !== null) onDrawn?.();
  }, [live, onDrawn]);

  useEffect(() => run.current?.setInsets(insets), [insets]);
  useEffect(() => run.current?.setZoom(zoom), [zoom]);
  useEffect(() => {
    if (size.width > 0) onAspect?.(aspect);
  }, [aspect, size.width, onAspect]);

  // A scroll over the drawing zooms it at once, and never moves the page: the pointer is in
  // the app. It also takes the focus, so the keys work from then on.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      focusVisual(canvas);
      const { zoom: t, aspect: a, radii: r, onZoom: set } = latest.current;
      set(zoomBy(r, a, t, Math.exp(-wheelPixels(event, canvas.clientHeight) * 0.002)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  // A pinch zooms: the view scales with the distance between the fingers.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) pinch.current = { distance: spread(), zoom };
  }
  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const start = pinch.current;
    if (pointers.current.size === 2 && start && start.distance > 0) {
      onZoom(zoomBy(radii, aspect, start.zoom, spread() / start.distance));
    }
  }
  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    if (event.key === "+" || event.key === "=") zoomStep(KEY_STEP);
    else if (event.key === "-" || event.key === "_") zoomStep(1 / KEY_STEP);
    else if (event.key === "0") onZoom(0);
    else return;
    event.preventDefault();
  }

  // Each body's center and radius on screen, in CSS pixels.
  const placed = layout.centers.map(([x, y], i) => ({
    x: area.x + area.width / 2 + x * area.height,
    y: area.y + area.height / 2 - y * area.height,
    r: layout.radii[i] * area.height,
  }));

  return (
    <div ref={boxRef} className="absolute inset-0">
      {/* Shown until the canvas draws, and kept on a device without WebGL. */}
      <svg aria-hidden className="absolute inset-0 size-full">
        {size.width > 0 &&
          placed.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={Math.max(p.r, 1.5)}
              fill={cssColor(stars[i].look)}
            />
          ))}
      </svg>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${stars[0].name} (radius ${stars[0].radius}) and ${stars[1].name} (radius ${stars[1].radius}), drawn side by side at their true relative size`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        className={cn(
          "absolute inset-0 block size-full touch-none outline-none transition-opacity duration-700 focus-visible:ring-2 focus-visible:ring-nebula/60 focus-visible:ring-inset",
          live ? "opacity-100" : "opacity-0",
        )}
      />

      {size.width > 0 &&
        placed.map((p, i) => (
          <StarLabel
            key={i}
            star={stars[i]}
            at={p}
            area={area}
            frameHeight={size.height - insets.bottom}
            clearCorner={clearCorner}
          />
        ))}
      <PerfReadout insets={insets} />
    </div>
  );
}

/**
 * A body's name and radius: under it when its center is in view, else at the top of the
 * view on its side, pointing to it, clear of the other in the middle. One too small to see
 * is ringed.
 */
function StarLabel({
  star,
  at,
  area,
  frameHeight,
  clearCorner,
}: {
  star: ComparedBody;
  at: { x: number; y: number; r: number };
  area: { x: number; y: number; width: number; height: number };
  /** Where the frame's free area ends, at the bottom. */
  frameHeight: number;
  clearCorner: number;
}) {
  const inView = at.x >= area.x && at.x <= area.x + area.width;
  const tiny = at.r < TINY;
  const chip = (arrow?: "left" | "right") => (
    <div
      className={cn(LABEL_GLASS, "flex flex-col items-center px-2 py-1 text-center leading-tight")}
    >
      <span className="text-sm font-semibold whitespace-nowrap">
        {arrow === "left" && "← "}
        {star.name}
        {arrow === "right" && " →"}
      </span>
      <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        {star.radius}
      </span>
    </div>
  );

  if (!inView) {
    const left = at.x < area.x;
    return (
      <div
        className="pointer-events-none absolute"
        style={{
          top: area.y + 12,
          ...(left
            ? { left: area.x + 12 }
            : { right: `calc(100% - ${area.x + area.width - 12 - clearCorner}px)` }),
        }}
      >
        {chip(left ? "left" : "right")}
      </div>
    );
  }

  const below = at.y + Math.max(at.r, TINY * 2) + 10;
  const top = below + 40 <= frameHeight ? below : at.y - Math.max(at.r, TINY * 2) - 50;
  return (
    <>
      {tiny && (
        <div
          className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/50"
          style={{ left: at.x, top: at.y }}
        />
      )}
      <div
        className="pointer-events-none absolute -translate-x-1/2"
        style={{ left: at.x, top: Math.max(area.y + 4, top) }}
      >
        {chip()}
      </div>
    </>
  );
}
