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
import {
  MAX_PITCH,
  flight as flightPath,
  galaxyCamera,
  initialCamera,
  liftBy,
  moveBy,
  panBy,
  showsGalaxy,
  starCamera,
  zoomAt,
  zoomLimits,
  type Camera,
  type Flight,
  type View,
} from "./camera";
import type { Galaxy } from "./galaxy/renderer";
import { labelState } from "./labels";
import { drawMap, findStar, galaxyView, pick, scales, starView, type Scene } from "./map";
import { joinStars, packStars } from "./starlayer/data";
import { startStarLayer, type StarLayer } from "./starlayer/renderer";
import type { MapStar, Vec3 } from "./stars";

/** Radians per second the map turns until it's touched. */
const AUTO_TURN = 0.05;
/** Radians per CSS pixel dragged. */
const DRAG_TURN = 0.0075;
/** Pointer travel, in CSS pixels, below which a press is a click rather than a drag. */
const CLICK_SLOP = 5;
/** How long the focus and zoom must hold still, ms, before the map counts them as settled. */
const SETTLE_MS = 400;
/** Two taps this close in time (ms) and space (CSS pixels) are a double tap. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_SLOP = 24;
/** How fast the keys move the focus, in camera distances per second, and with Shift held. */
const KEY_SPEED = 0.8;
const KEY_SPEED_FAST = 2.4;
/** Keys that move the focus: along the plane the way the camera faces, to its right, and up. */
const MOVE_KEYS: Record<string, [ahead: number, right: number, up: number]> = {
  w: [1, 0, 0],
  s: [-1, 0, 0],
  d: [0, 1, 0],
  a: [0, -1, 0],
  e: [0, 0, 1],
  q: [0, 0, -1],
};

/**
 * The 3D map, filling its Viewport and centered in it, the panels floating over it. Its
 * camera orbits a focus point (camera.ts) the reader moves anywhere:
 * - drag to turn; right-drag up and down to raise and lower the focus (as E and Q);
 *   Shift-drag to pan; on a touch screen, two fingers pan and
 *   pinch to zoom;
 * - Ctrl+scroll (scroll, full screen), the buttons or + and − to zoom about the middle of
 *   the view; a pinch zooms about the fingers;
 * - W A S D move along the galactic plane, Q and E down and up, Shift faster; the arrow keys
 *   turn;
 * - click a star to pick it; double-click (double-tap) it, or press Enter with it picked, to
 *   fly there;
 * - the Milky Way button flies out to the whole Galaxy, and back.
 * It turns slowly on its own until touched, unless the reader prefers reduced motion. A new
 * `resetKey` (a new center or radius) starts the camera over.
 *
 * Three canvases share the camera, back to front:
 * - the Milky Way (galaxy/): the real sky around the neighborhood, the model Galaxy beyond;
 * - the stars, on the GPU (starlayer/), every one in a few calls, picked on the GPU too;
 * - the grid, labels and brackets, on a 2D canvas (map.ts, drawMap), which takes the input.
 *   Where WebGL2 can't draw the stars, it draws them too.
 */
export function StarMap({
  scene,
  resetKey,
  onPick,
  onSettle,
  goTo,
  label,
}: {
  scene: Scene;
  resetKey: string;
  /** A star's key, or null for empty space. */
  onPick: (key: string | null) => void;
  /**
   * The camera's focus and its distance from it, once they've held still (SETTLE_MS) with the
   * stars in view: where the map can load the stars around (useExploration.ts).
   */
  onSettle?: (focus: Vec3, distance: number) => void;
  /**
   * A place to fly to and orbit, as a double-clicked star: a searched star's. Each new value
   * flies there once; `n` tells a second search for the same place from the first.
   */
  goTo?: { position: Vec3; n: number } | null;
  /** What the map shows, for screen readers. */
  label: string;
}) {
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  const viewport = useViewport();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const galaxyRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);
  /** The key of the star under a point on the map, CSS pixels from its top left, if any. */
  const pickAt = useRef<(x: number, y: number) => string | null>(() => null);
  const view = useRef<View>({ width: 0, height: 0 });
  const camera = useRef<Camera>(initialCamera(scene.radiusPc));
  /** A flight under way, and when it started (performance.now()). */
  const flight = useRef<{ path: Flight; start: number } | null>(null);
  /** The keys held that move the focus, and whether Shift is held with them. */
  const held = useRef(new Set<string>());
  const fast = useRef(false);
  const sceneRef = useRef(scene);
  /** What the names remember between frames, to fade in and out (labels.ts). */
  const labels = useRef(labelState());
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
    labels.current = labelState();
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
    // The scene's own stars, then its bulk set (allStars.ts), as one buffer: an index
    // below the own stars' count is theirs, the rest the bulk set's.
    let uploaded: { stars: readonly MapStar[]; bulk: Scene["bulk"] } | null = null;
    const upload = () => {
      const { stars: own, bulk } = sceneRef.current;
      if (stars && (uploaded?.stars !== own || uploaded.bulk !== bulk)) {
        uploaded = { stars: own, bulk };
        stars.setStars(joinStars(packStars(own), bulk?.data));
      }
    };
    pickAt.current = (x, y) => {
      const scene = sceneRef.current;
      if (!stars) return pick(camera.current, view.current, scene, x, y);
      if (scales(camera.current, scene.radiusPc).stars < 0.5) return null;
      upload();
      const index = stars.pick(starView(camera.current, view.current, scene), x, y);
      if (index === null) return null;
      if (index < scene.stars.length) return scene.stars[index].key;
      return scene.bulk && index - scene.stars.length < scene.bulk.data.count
        ? scene.bulk.keyAt(index - scene.stars.length)
        : null;
    };

    // Once the focus and zoom stop changing (turning doesn't count), say where they settled.
    let settled: { focus: Vec3; distance: number } | null = null;
    let settleTimer = 0;
    const watchSettle = () => {
      const c = camera.current;
      const same =
        settled !== null &&
        settled.distance === c.distance &&
        settled.focus.every((v, i) => v === c.focus[i]);
      if (same) return;
      settled = { focus: [...c.focus], distance: c.distance };
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        const now = camera.current;
        if (flight.current || scales(now, sceneRef.current.radiusPc).stars < 0.5) return;
        onSettleRef.current?.([...now.focus], now.distance);
      }, SETTLE_MS);
    };

    const draw = () => {
      watchSettle();
      const current = { ...sceneRef.current, hovered: hovered.current, stems: stemsRef.current };
      galaxy?.draw(galaxyView(camera.current, view.current, current));
      if (stars) {
        upload();
        stars.draw(starView(camera.current, view.current, current));
      }
      const animating = drawMap(ctx, view.current, camera.current, current, {
        gpuStars: stars !== null,
        labels: labels.current,
        now: performance.now(),
      });
      const out = showsGalaxy(camera.current);
      if (out !== atGalaxyRef.current) {
        atGalaxyRef.current = out;
        setAtGalaxy(out);
      }
      return animating;
    };
    /** Where the held keys move the focus, if anywhere. */
    const keyMove = () => {
      let ahead = 0;
      let right = 0;
      let up = 0;
      for (const key of held.current) {
        const move = MOVE_KEYS[key];
        if (!move) continue;
        ahead += move[0];
        right += move[1];
        up += move[2];
      }
      return ahead || right || up ? { ahead, right, up } : null;
    };
    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      let again = false;
      const f = flight.current;
      if (f && visible) {
        const t = Math.min(1, Math.max(0, (now - f.start) / f.path.duration));
        camera.current = f.path.at(t);
        if (t < 1) again = true;
        else flight.current = null;
      } else if (visible) {
        const move = keyMove();
        if (move) {
          const step = (fast.current ? KEY_SPEED_FAST : KEY_SPEED) * dt;
          camera.current = moveBy(
            camera.current,
            move.ahead * step,
            move.right * step,
            move.up * step,
          );
          again = true;
        }
        if (turning) {
          camera.current = { ...camera.current, yaw: camera.current.yaw + dt * AUTO_TURN };
          again = true;
        }
      }
      if (again) raf = requestAnimationFrame(frame);
      else last = 0;
      // A name still fading wants frames of its own, though nothing else moves.
      if (draw() && !raf) raf = requestAnimationFrame(frame);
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
      window.clearTimeout(settleTimer);
      galaxy?.stop();
      stars?.stop();
      pickAt.current = () => null;
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      redraw.current = () => {};
    };
  }, []);

  // --- Camera -----------------------------------------------------------------------------

  /** Takes the camera from here: ends a flight and the slow turn, and draws. */
  function steer(next: Camera) {
    flight.current = null;
    stopTurning.current();
    camera.current = next;
    redraw.current();
  }

  /** Zooms by `factor` (above 1 out) toward (x, y), or the middle of the view. */
  function zoom(factor: number, x = view.current.width / 2, y = view.current.height / 2) {
    const limits = zoomLimits(sceneRef.current.radiusPc);
    steer(zoomAt(camera.current, view.current, x, y, factor, limits));
  }

  /** Flies the camera to `to`, or jumps there for a reader who prefers reduced motion. */
  function flyTo(to: Camera) {
    stopTurning.current();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      flight.current = null;
      camera.current = to;
    } else {
      flight.current = { path: flightPath(camera.current, to), start: performance.now() };
    }
    redraw.current();
  }

  /** Flies to orbit a star. */
  function flyToStar(key: string | null) {
    const scene = sceneRef.current;
    const star = key ? findStar(scene, key) : undefined;
    if (star) flyTo(starCamera(camera.current, star.position, scene.radiusPc));
  }

  // A searched star: fly there as to a double-clicked one.
  const flyToRef = useRef(flyTo);
  flyToRef.current = flyTo;
  useEffect(() => {
    if (!goTo) return;
    flyToRef.current(starCamera(camera.current, goTo.position, sceneRef.current.radiusPc));
  }, [goTo]);

  function turn(dx: number, dy: number) {
    const c = camera.current;
    steer({
      ...c,
      yaw: c.yaw - dx * DRAG_TURN,
      pitch: Math.min(MAX_PITCH, Math.max(-MAX_PITCH, c.pitch + dy * DRAG_TURN)),
    });
  }

  // --- Input ----------------------------------------------------------------------------

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  /**
   * A press under way: how far it has moved; whether it turns the camera (a drag), pans it
   * (Shift-drag) or lifts and lowers its focus (right-drag); and a pinch's middle and spread.
   */
  const gesture = useRef({
    travel: 0,
    mode: "turn" as "turn" | "pan" | "lift",
    middle: { x: 0, y: 0 },
    spread: 0,
  });
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);

  function local(event: { clientX: number; clientY: number }) {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  /** The middle of two pointers, CSS pixels on the canvas, and how far apart they are. */
  function pinchOf() {
    const [a, b] = [...pointers.current.values()];
    return {
      middle: local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }),
      spread: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    flight.current = null;
    stopTurning.current();
    if (pointers.current.size === 1) {
      gesture.current.travel = 0;
      gesture.current.mode = event.button === 2 ? "lift" : event.shiftKey ? "pan" : "turn";
      if (event.button === 2) event.currentTarget.style.cursor = "ns-resize";
    }
    if (pointers.current.size === 2) {
      Object.assign(gesture.current, pinchOf());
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
      // Two fingers: their middle pans, their spread zooms about it.
      const { middle, spread } = pinchOf();
      const g = gesture.current;
      if (g.spread > 0 && spread > 0) {
        const limits = zoomLimits(sceneRef.current.radiusPc);
        const panned = panBy(
          camera.current,
          view.current,
          middle.x - g.middle.x,
          middle.y - g.middle.y,
        );
        steer(zoomAt(panned, view.current, middle.x, middle.y, g.spread / spread, limits));
      }
      g.middle = middle;
      g.spread = spread;
      return;
    }
    gesture.current.travel += Math.hypot(dx, dy);
    if (gesture.current.travel <= CLICK_SLOP) return;
    const mode = gesture.current.mode;
    // Lifting takes only the drag's up and down: up raises the focus, as E; down, as Q.
    if (mode === "lift") steer(liftBy(camera.current, view.current, dy));
    else if (mode === "pan") steer(panBy(camera.current, view.current, dx, dy));
    else turn(dx, dy);
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const was = pointers.current.size;
    pointers.current.delete(event.pointerId);
    if (event.button === 2) event.currentTarget.style.cursor = hovered.current ? "pointer" : "grab";
    if (was !== 1 || gesture.current.travel > CLICK_SLOP || event.button === 2) return;
    const { x, y } = local(event);
    const key = pickAt.current(x, y);
    // A second tap soon after the first, near it, flies to the star (a mouse double-clicks).
    if (event.pointerType !== "mouse") {
      const now = performance.now();
      const tap = lastTap.current;
      if (
        tap &&
        now - tap.time < DOUBLE_TAP_MS &&
        Math.hypot(x - tap.x, y - tap.y) < DOUBLE_TAP_SLOP
      ) {
        lastTap.current = null;
        flyToStar(key);
      } else {
        lastTap.current = { time: now, x, y };
      }
    }
    onPick(key);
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

  function onDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { x, y } = local(event);
    flyToStar(pickAt.current(x, y));
  }

  // Scrolling the page over the map shouldn't zoom it: Ctrl (or ⌘) + scroll does. Filling
  // the screen, there's no page to scroll, so scrolling zooms. It zooms about the middle of
  // the view, the focus, wherever the cursor is: steadier than toward the cursor.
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
    const key = event.key.toLowerCase();
    if (key in MOVE_KEYS && !event.ctrlKey && !event.metaKey && !event.altKey) {
      held.current.add(key);
      fast.current = event.shiftKey;
      flight.current = null;
      stopTurning.current();
      redraw.current();
      event.preventDefault();
      return;
    }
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
      case "Enter":
        flyToStar(sceneRef.current.selected);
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

  function onKeyUp(event: React.KeyboardEvent<HTMLCanvasElement>) {
    held.current.delete(event.key.toLowerCase());
    fast.current = event.shiftKey;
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
        onDoubleClick={onDoubleClick}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => held.current.clear()}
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
              atGalaxy
                ? initialCamera(sceneRef.current.radiusPc)
                : galaxyCamera(camera.current, sceneRef.current.sun),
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
        Drag to turn · Shift-drag to pan · {viewport.fullscreen ? "Scroll" : "Ctrl + scroll"} to
        zoom
        <br />W A S D to move · Q E or right-drag for down and up · Double-click a star to fly to it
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
