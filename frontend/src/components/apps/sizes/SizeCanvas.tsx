import { useEffect, useRef, useState } from "react";
import { MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { cn } from "cn";
import type { StarSpec } from "#/components/apps/portrait/portrait";
import type { ComparisonRun } from "#/components/apps/portrait/renderer";
import { displayColor } from "#/components/apps/portrait/spectral";
import { useViewport, ViewportControls } from "#/components/apps/viewport/Viewport";
import { Button } from "#/components/ui/button";
import { canZoom, layoutAt, zoomBy } from "./layout";

/** One of the stars compared, as the drawing labels it. */
export interface ComparedStar {
  name: string;
  /** Its radius, as the page prints it. */
  radius: string;
  spec: StarSpec;
}

/** Below this radius on screen, in CSS pixels, a star is ringed so it can be found. */
const TINY = 6;
/** How much one press of a zoom button scales the view. */
const BUTTON_STEP = 2;
/** How much one key press scales it. */
const KEY_STEP = 1.25;

/** A star's color for the drawing shown before WebGL starts, or without it. */
function cssColor(spec: StarSpec) {
  const [r, g, b] = displayColor(spec.color).map((c) => Math.round(255 * c ** (1 / 2.2)));
  return `rgb(${r} ${g} ${b})`;
}

/**
 * The two stars, side by side at their true relative size, filling the Viewport and drawn
 * in the space its panels leave. `zoom` runs from 0, both in view, to 1, the smaller star
 * up close: the buttons, Ctrl + scroll (plain scroll in full screen), a pinch and the + and
 * - keys set it through `onZoom`. Each star is labeled, and one too small to see is ringed.
 */
export function SizeCanvas({
  stars,
  radii,
  seed,
  zoom,
  onZoom,
  onAspect,
}: {
  stars: [ComparedStar, ComparedStar];
  /** In solar radii. */
  radii: [number, number];
  seed: number;
  zoom: number;
  onZoom: (t: number) => void;
  /** Told the free area's width over its height whenever it changes, for a zoom control. */
  onAspect?: (aspect: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ComparisonRun | null>(null);
  const [live, setLive] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hint, setHint] = useState(false);
  const viewport = useViewport();
  const { insets } = viewport;

  // The frame's free area, in CSS pixels, where the stars are centered.
  const area = {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, size.width - insets.left - insets.right),
    height: Math.max(1, size.height - insets.top - insets.bottom),
  };
  const aspect = area.width / area.height;
  const layout = layoutAt(radii, aspect, zoom);
  const zoomable = canZoom(radii, aspect);

  // Read by the listeners, which are set up once.
  const now = { zoom, aspect, radii, onZoom, insets, fullscreen: viewport.fullscreen };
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
        [stars[0].spec, stars[1].spec],
        radii,
        seed,
        initialInsets,
        initialZoom,
      );
      if (started) {
        run.current = started;
        setLive(true);
      }
    });
    return () => {
      cancelled = true;
      run.current?.stop();
      run.current = null;
    };
  }, [stars, radii, seed]);

  useEffect(() => run.current?.setInsets(insets), [insets]);
  useEffect(() => run.current?.setZoom(zoom), [zoom]);
  useEffect(() => {
    if (size.width > 0) onAspect?.(aspect);
  }, [aspect, size.width, onAspect]);

  // Scrolling the page over the drawing shouldn't zoom it: Ctrl (or ⌘) + scroll does.
  // Filling the screen, there's no page to scroll, so scrolling zooms.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let timer = 0;
    const onWheel = (event: WheelEvent) => {
      const { zoom: t, aspect: a, radii: r, onZoom: set, fullscreen } = latest.current;
      if (!event.ctrlKey && !event.metaKey && !fullscreen) {
        setHint(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setHint(false), 1400);
        return;
      }
      event.preventDefault();
      set(zoomBy(r, a, t, Math.exp(-event.deltaY * 0.002)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      window.clearTimeout(timer);
    };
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

  // Each star's center and radius on screen, in CSS pixels.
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
              fill={cssColor(stars[i].spec)}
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
          />
        ))}

      {zoomable && (
        <ViewportControls>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Zoom in"
            title="Zoom in (+)"
            disabled={zoom >= 1}
            onClick={() => zoomStep(BUTTON_STEP)}
          >
            <PlusIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Zoom out"
            title="Zoom out (-)"
            disabled={zoom <= 0}
            onClick={() => zoomStep(1 / BUTTON_STEP)}
          >
            <MinusIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Show both stars"
            title="Show both (0)"
            disabled={zoom <= 0}
            onClick={() => onZoom(0)}
          >
            <RotateCcwIcon />
          </Button>
        </ViewportControls>
      )}
      {zoomable && (
        <p className="pointer-events-none absolute right-4 bottom-3 hidden rounded bg-background/50 px-1.5 py-0.5 text-right text-[11px] text-muted-foreground backdrop-blur-sm sm:block">
          {viewport.fullscreen ? "Scroll" : "Ctrl + scroll"} or pinch to zoom
        </p>
      )}
      {hint && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-background/80 px-3 py-1.5 text-sm text-foreground/90 backdrop-blur-sm">
          Hold Ctrl (or ⌘) and scroll to zoom
        </p>
      )}
    </div>
  );
}

/**
 * A star's name and radius: under it when its center is in view, else at the top of the
 * view on its side, pointing to it, clear of the other star in the middle. A star too small
 * to see is ringed.
 */
function StarLabel({
  star,
  at,
  area,
  frameHeight,
}: {
  star: ComparedStar;
  at: { x: number; y: number; r: number };
  area: { x: number; y: number; width: number; height: number };
  /** Where the frame's free area ends, at the bottom. */
  frameHeight: number;
}) {
  const inView = at.x >= area.x && at.x <= area.x + area.width;
  const tiny = at.r < TINY;
  const chip = (arrow?: "left" | "right") => (
    <div className="flex flex-col items-center rounded-md bg-background/55 px-2 py-1 text-center leading-tight backdrop-blur-sm">
      <span className="text-sm font-medium whitespace-nowrap text-foreground/95">
        {arrow === "left" && "← "}
        {star.name}
        {arrow === "right" && " →"}
      </span>
      <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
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
            : { right: `calc(100% - ${area.x + area.width - 12}px)` }),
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
