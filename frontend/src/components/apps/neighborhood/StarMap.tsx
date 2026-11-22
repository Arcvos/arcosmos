import { useEffect, useRef, useState } from "react";
import {
  AlignEndHorizontalIcon,
  GalaxyIcon,
  LocateFixedIcon,
  MinusIcon,
  PlusIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useViewport, ViewportButton, ViewportControls } from "#/components/apps/viewport/Viewport";
import { fitCanvas } from "#/lib/canvas";
import type { Galaxy } from "./galaxy/renderer";
import {
  MAX_PITCH,
  cameraBetween,
  drawMap,
  galaxyCamera,
  galaxyView,
  initialCamera,
  pick,
  scales,
  showsGalaxy,
  starView,
  zoomLimits,
  type Camera,
  type Scene,
  type View,
} from "./map";
import { packStars } from "./starlayer/data";
import { startStarLayer, type StarLayer } from "./starlayer/renderer";
import type { MapStar } from "./stars";

/** Radians per second the map turns until it's touched. */
const AUTO_TURN = 0.05;
/** Radians per CSS pixel dragged. */
const DRAG_TURN = 0.0075;
/** Pointer travel, in CSS pixels, below which a press is a click rather than a drag. */
const CLICK_SLOP = 5;
/** How long the camera takes to fly out to the whole Milky Way, or back, in milliseconds. */
const FLIGHT_MS = 2600;

/**
 * The 3D map, filling its Viewport and centered in it, the panels floating over it: drag
 * to turn it, pinch or Ctrl+scroll (or the buttons) to zoom, click a star to pick it. It
 * turns slowly on its own until touched, unless the reader prefers reduced motion. A new
 * `resetKey` (a new center or radius) starts the camera over.
 *
 * Three canvases share one camera, back to front:
 * - the Milky Way (galaxy/): the real sky around the neighborhood, and the whole Galaxy when
 *   the camera pulls back far enough, which a button does in one flight;
 * - the stars, on the GPU (starlayer/), every one in a few calls, picked on the GPU too;
 * - the grid, labels and brackets, on a 2D canvas (map.ts, drawMap), which takes the input.
 *   Where WebGL2 can't draw the stars, it draws them too.
 */
export function StarMap({
  scene,
  resetKey,
  onPick,
  label,
}: {
  scene: Scene;
  resetKey: string;
  /** A star's key, or null for empty space. */
  onPick: (key: string | null) => void;
  /** What the map shows, for screen readers. */
  label: string;
}) {
  const viewport = useViewport();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const galaxyRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);
  /** The key of the star under a point on the map, CSS pixels from its top left, if any. */
  const pickAt = useRef<(x: number, y: number) => string | null>(() => null);
  const view = useRef<View>({ width: 0, height: 0 });
  const camera = useRef<Camera>(initialCamera(scene.radiusPc));
  /** A flight under way: from where, to where, and when it started (performance.now()). */
  const flight = useRef<{ from: Camera; to: Camera; start: number } | null>(null);
  const sceneRef = useRef(scene);
  const hovered = useRef<string | null>(null);
  const redraw = useRef<() => void>(() => {});
  const stopTurning = useRef<() => void>(() => {});
  const fullscreenRef = useRef(viewport.fullscreen);
  fullscreenRef.current = viewport.fullscreen;
  const [hint, setHint] = useState(false);
  /** Whether the camera is out at the Galaxy, which turns the Milky Way button around. */
  const [atGalaxy, setAtGalaxy] = useState(false);
  const atGalaxyRef = useRef(false);
  /**
   * Whether each star stands on a line down to the plane. Off to start: with thousands of
   * stars they turn into noise. A reader can turn them on.
   */
  const [stems, setStems] = useState(false);
  const stemsRef = useRef(stems);
  stemsRef.current = stems;
  useEffect(() => redraw.current(), [stems]);

  sceneRef.current = scene;
  // A new pick, measurement or set of stars: draw it.
  useEffect(() => redraw.current(), [scene]);

  // Filling the screen: focus the map, so its keys work at once.
  useEffect(() => {
    if (viewport.fullscreen) canvasRef.current?.focus({ preventScroll: true });
  }, [viewport.fullscreen]);

  // A new center or radius: frame the new sphere from the starting angle.
  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current === resetKey) return;
    lastReset.current = resetKey;
    hovered.current = null;
    flight.current = null;
    camera.current = initialCamera(sceneRef.current.radiusPc);
    redraw.current();
  }, [resetKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let raf = 0;
    let visible = true;
    let last = 0;
    let turning = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // The Milky Way, once its code has loaded; until then, or where WebGL2 can't draw it,
    // the map is on black.
    let galaxy: Galaxy | null = null;
    let stopped = false;
    import("./galaxy/renderer")
      .then(({ startGalaxy }) => {
        if (stopped || !galaxyRef.current) return;
        galaxy = startGalaxy(galaxyRef.current, () => request());
        request();
      })
      .catch((error: unknown) => console.error("Milky Way disabled:", error));

    // The stars on the GPU; where WebGL2 can't draw them, or once its context is lost, the
    // 2D canvas does. They upload once per set of stars, not per frame.
    let stars: StarLayer | null = starsRef.current
      ? startStarLayer(starsRef.current, () => {
          stars = null;
          request();
        })
      : null;
    let uploaded: readonly MapStar[] | null = null;
    const upload = () => {
      if (stars && uploaded !== sceneRef.current.stars) {
        uploaded = sceneRef.current.stars;
        stars.setStars(packStars(uploaded));
      }
    };
    pickAt.current = (x, y) => {
      const scene = sceneRef.current;
      if (!stars) return pick(camera.current, view.current, scene, x, y);
      if (scales(camera.current, scene.radiusPc).stars < 0.5) return null;
      upload();
      const index = stars.pick(starView(camera.current, view.current, scene), x, y);
      return index === null ? null : (scene.stars[index]?.key ?? null);
    };

    const draw = () => {
      const current = { ...sceneRef.current, hovered: hovered.current, stems: stemsRef.current };
      galaxy?.draw(galaxyView(camera.current, view.current, current));
      if (stars) {
        upload();
        stars.draw(starView(camera.current, view.current, current));
      }
      drawMap(ctx, view.current, camera.current, current, { gpuStars: stars !== null });
      const out = showsGalaxy(camera.current);
      if (out !== atGalaxyRef.current) {
        atGalaxyRef.current = out;
        setAtGalaxy(out);
      }
    };
    const frame = (now: number) => {
      raf = 0;
      const f = flight.current;
      if (f && visible) {
        const t = Math.min(1, Math.max(0, (now - f.start) / FLIGHT_MS));
        camera.current = cameraBetween(f.from, f.to, t);
        if (t < 1) raf = requestAnimationFrame(frame);
        else flight.current = null;
      } else if (turning && visible) {
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
        camera.current.yaw += dt * AUTO_TURN;
        last = now;
        raf = requestAnimationFrame(frame);
      }
      draw();
    };
    const request = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    redraw.current = request;
    stopTurning.current = () => {
      turning = false;
    };

    const measure = () => {
      const scale = fitCanvas(canvas, 2);
      const box = canvas.getBoundingClientRect();
      view.current = { width: box.width, height: box.height };
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      request();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(canvas);
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      last = 0;
      if (visible) request();
    });
    seen.observe(canvas);

    return () => {
      stopped = true;
      galaxy?.stop();
      stars?.stop();
      pickAt.current = () => null;
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      redraw.current = () => {};
    };
  }, []);

  // --- Input ----------------------------------------------------------------------------

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ travel: 0, pinch: 0, pinchDistance: 0 });

  function local(event: React.PointerEvent) {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function zoom(factor: number) {
    flight.current = null;
    const { min, max } = zoomLimits(sceneRef.current.radiusPc);
    camera.current.distance = Math.min(max, Math.max(min, camera.current.distance * factor));
    stopTurning.current();
    redraw.current();
  }

  /** Flies the camera to `to`, or jumps there for a reader who prefers reduced motion. */
  function flyTo(to: Camera) {
    stopTurning.current();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      flight.current = null;
      camera.current = to;
    } else {
      flight.current = { from: { ...camera.current }, to, start: performance.now() };
    }
    redraw.current();
  }

  function turn(dx: number, dy: number) {
    flight.current = null;
    const c = camera.current;
    c.yaw -= dx * DRAG_TURN;
    c.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, c.pitch + dy * DRAG_TURN));
    redraw.current();
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stopTurning.current();
    flight.current = null;
    if (pointers.current.size === 1) gesture.current.travel = 0;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.pinch = camera.current.distance;
      gesture.current.travel = Infinity; // a pinch never ends in a click
    }
  }

  /** Where the mouse hovers, picked once per frame however often it moves (a pick draws every star). */
  const hoverAt = useRef<{ x: number; y: number } | null>(null);
  const hoverFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(hoverFrame.current), []);

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) {
      // Hovering with a mouse: ring the star under it.
      if (event.pointerType !== "mouse") return;
      hoverAt.current = local(event);
      const target = event.currentTarget;
      if (!hoverFrame.current) {
        hoverFrame.current = requestAnimationFrame(() => {
          hoverFrame.current = 0;
          const at = hoverAt.current;
          if (!at) return;
          const key = pickAt.current(at.x, at.y);
          if (key !== hovered.current) {
            hovered.current = key;
            target.style.cursor = key ? "pointer" : "grab";
            redraw.current();
          }
        });
      }
      return;
    }
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > 0 && gesture.current.pinchDistance > 0) {
        const { min, max } = zoomLimits(sceneRef.current.radiusPc);
        const target = (gesture.current.pinch * gesture.current.pinchDistance) / distance;
        camera.current.distance = Math.min(max, Math.max(min, target));
        redraw.current();
      }
      return;
    }
    gesture.current.travel += Math.hypot(dx, dy);
    if (gesture.current.travel > CLICK_SLOP) turn(dx, dy);
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const was = pointers.current.size;
    pointers.current.delete(event.pointerId);
    if (was === 1 && gesture.current.travel <= CLICK_SLOP) {
      const { x, y } = local(event);
      onPick(pickAt.current(x, y));
    }
  }

  function onPointerCancel(event: React.PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
  }

  function onPointerLeave() {
    hoverAt.current = null;
    if (hovered.current) {
      hovered.current = null;
      redraw.current();
    }
  }

  // Scrolling the page over the map shouldn't zoom it: Ctrl (or ⌘) + scroll does. Filling
  // the screen, there's no page to scroll, so scrolling zooms.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let timer = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey && !fullscreenRef.current) {
        setHint(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setHint(false), 1400);
        return;
      }
      event.preventDefault();
      zoom(Math.exp(event.deltaY * 0.002));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      window.clearTimeout(timer);
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    const step = 18;
    switch (event.key) {
      case "ArrowLeft":
        turn(-step, 0);
        break;
      case "ArrowRight":
        turn(step, 0);
        break;
      case "ArrowUp":
        turn(0, -step);
        break;
      case "ArrowDown":
        turn(0, step);
        break;
      case "+":
      case "=":
        zoom(1 / 1.15);
        break;
      case "-":
      case "_":
        zoom(1.15);
        break;
      case "Escape":
        // Browsers usually leave native fullscreen on Escape before the page sees it; if
        // one passes it on, leave it here. Only outside fullscreen does Escape clear a pick.
        if (!viewport.exitFullscreen()) onPick(null);
        break;
      default:
        return;
    }
    stopTurning.current();
    event.preventDefault();
  }

  function reset() {
    flyTo(initialCamera(sceneRef.current.radiusPc));
  }

  return (
    <>
      <canvas
        ref={galaxyRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block size-full"
      />
      <canvas
        ref={starsRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block size-full"
      />
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
        className="absolute inset-0 block size-full cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-nebula/60 focus-visible:ring-inset active:cursor-grabbing"
      />
      <ViewportControls>
        <ViewportButton aria-label="Zoom in" onClick={() => zoom(1 / 1.3)}>
          <PlusIcon />
        </ViewportButton>
        <ViewportButton aria-label="Zoom out" onClick={() => zoom(1.3)}>
          <MinusIcon />
        </ViewportButton>
        <ViewportButton
          aria-label={atGalaxy ? "Back to the neighborhood" : "Zoom out to the Milky Way"}
          title={atGalaxy ? "Back to the neighborhood" : "Zoom out to the Milky Way"}
          onClick={() =>
            flyTo(
              atGalaxy ? initialCamera(sceneRef.current.radiusPc) : galaxyCamera(camera.current),
            )
          }
        >
          {atGalaxy ? <LocateFixedIcon /> : <GalaxyIcon />}
        </ViewportButton>
        <ViewportButton
          aria-label="Lines to the plane"
          aria-pressed={stems}
          title={stems ? "Hide the lines to the plane" : "Show the lines to the plane"}
          onClick={() => setStems((on) => !on)}
        >
          <AlignEndHorizontalIcon className={stems ? undefined : "opacity-40"} />
        </ViewportButton>
        <ViewportButton aria-label="Reset the view" onClick={reset}>
          <RotateCcwIcon />
        </ViewportButton>
      </ViewportControls>
      <p className="pointer-events-none absolute right-4 bottom-3 hidden text-right text-[11px] text-muted-foreground/80 sm:block">
        Drag to turn · {viewport.fullscreen ? "Scroll" : "Ctrl + scroll"} to zoom · Click a star ·
        Arrow keys work too
        <br />
        Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO · The Galaxy from outside is a model
      </p>
      {hint && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-background/80 px-3 py-1.5 text-sm text-foreground/90 backdrop-blur-sm">
          Hold Ctrl (or ⌘) and scroll to zoom
        </p>
      )}
    </>
  );
}
