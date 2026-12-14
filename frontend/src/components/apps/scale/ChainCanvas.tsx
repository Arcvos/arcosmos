import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { PerfReadout } from "#/components/apps/portrait/PerfReadout";
import type { BodyLook, ChainRun } from "#/components/apps/portrait/renderer";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import {
  anchorOf,
  cameraAt,
  clampCamera,
  flightOf,
  labelPlaces,
  panBy,
  rowOf,
  sceneCamera,
  viewOf,
  zoomAbout,
  type Area,
  type Camera,
  type ChainView,
  type Flight,
  type Scene,
} from "./chain";

/** One body of the chain, as the drawing labels it. */
export interface ChainBody {
  name: string;
  /** Its radius as the page prints it. */
  radius: string;
  /** Its radius in solar radii, which places and sizes it. */
  value: number;
  look: BodyLook;
}

/**
 * Where the camera is: at rest on a scene (so it follows the frame's shape), flying into one,
 * or where the reader moved it.
 */
type Mode =
  | { kind: "scene"; index: number }
  | { kind: "flight"; index: number; flight: Flight; start: number }
  | { kind: "free"; camera: Camera };

/** How much one key press scales the view. */
const KEY_STEP = 1.25;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The scale instrument's drawing: the chain's bodies in a row at their true relative size,
 * filling the Viewport, the camera on scene `scene`. Moving to the next or previous scene
 * flies the camera there (chain.ts); any other move, a reload or reduced motion cuts to it.
 * Scrolling, a pinch, a drag and the + − keys move the camera freely within a scene, 0 flies
 * it back, and ← → ask for the previous or next scene (`onStep`). Each body is named, and one
 * too small to see is ringed.
 */
export function ChainCanvas({
  bodies,
  scenes,
  scene,
  seed,
  onStep,
}: {
  bodies: ChainBody[];
  scenes: Scene[];
  scene: number;
  seed: number;
  onStep: (by: 1 | -1) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ChainRun | null>(null);
  const labels = useRef<(HTMLDivElement | null)[]>([]);
  const rings = useRef<(HTMLDivElement | null)[]>([]);
  const [live, setLive] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { insets } = useViewport();

  const radii = useMemo(() => bodies.map((b) => b.value), [bodies]);
  const row = useMemo(() => rowOf(radii), [radii]);
  const looks = useMemo(() => bodies.map((b) => b.look), [bodies]);

  // The frame's free area, in CSS pixels, where the bodies are centered.
  const area: Area = {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, size.width - insets.left - insets.right),
    height: Math.max(1, size.height - insets.top - insets.bottom),
  };
  const aspect = area.width / area.height;

  // Read on every frame and by the listeners, which are set up once.
  const now = { area, aspect, insets, radii, row, scenes, onStep };
  const latest = useRef(now);
  latest.current = now;
  const mode = useRef<Mode>({ kind: "scene", index: scene });

  /** The camera at time `t` (performance.now()), ending a flight that's over. */
  const cameraNow = (t: number): Camera => {
    const { aspect: a, radii: r, row: x, scenes: s } = latest.current;
    const m = mode.current;
    if (m.kind === "free") return m.camera;
    const target = sceneCamera(s[m.index], r, x, a);
    if (m.kind === "scene") return target;
    const progress = (t - m.start) / (m.flight.duration * 1000);
    if (progress >= 1) {
      mode.current = { kind: "scene", index: m.index };
      return target;
    }
    return cameraAt({ ...m.flight, to: target }, progress);
  };

  /** Where the camera moved freely: kept where the scenes go, then drawn. */
  const moveTo = (camera: Camera) => {
    const { aspect: a, radii: r, row: x, scenes: s } = latest.current;
    const framed = s.map((sc) => sceneCamera(sc, r, x, a));
    mode.current = { kind: "free", camera: clampCamera(camera, framed, r, x) };
    run.current?.redraw();
  };

  /** Flies from wherever the camera is to scene `index`, following `anchor` along the row. */
  const flyTo = (index: number, anchor: number) => {
    const t = performance.now();
    const { aspect: a, radii: r, row: x, scenes: s } = latest.current;
    const from = cameraNow(t);
    const to = sceneCamera(s[index], r, x, a);
    mode.current = prefersReducedMotion()
      ? { kind: "scene", index }
      : { kind: "flight", index, flight: flightOf(from, to, anchor), start: t };
    run.current?.redraw();
  };

  /** Moves each label and ring to where the frame just drawn put its body. */
  const placeLabels = (view: ChainView) => {
    const places = labelPlaces(view, latest.current.area);
    places.forEach((place, i) => {
      const label = labels.current[i];
      const ring = rings.current[i];
      if (label) {
        label.style.opacity = place.shown ? "1" : "0";
        label.style.left = `${place.x}px`;
        label.style.top = `${place.y}px`;
        label.style.transform =
          place.edge === "left"
            ? "none"
            : place.edge === "right"
              ? "translateX(-100%)"
              : "translateX(-50%)";
        label.dataset.edge = place.edge ?? "";
      }
      if (ring) {
        ring.style.opacity = place.ring ? "1" : "0";
        if (place.ring) {
          ring.style.left = `${place.ring.x}px`;
          ring.style.top = `${place.ring.y}px`;
          ring.style.width = ring.style.height = `${2 * place.ring.r}px`;
        }
      }
    });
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
    void import("#/components/apps/portrait/renderer").then(({ startChain }) => {
      if (cancelled) return;
      const view = () => {
        const { aspect: a, radii: r, row: x } = latest.current;
        return viewOf(cameraNow(performance.now()), r, x, a);
      };
      const started = startChain(canvas, looks, seed, latest.current.insets, view, placeLabels);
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
    // The drawing restarts only for other bodies; the camera and insets are read as they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looks, seed]);

  useEffect(() => {
    run.current?.setInsets(insets);
    run.current?.redraw();
  }, [insets]);

  // A new scene: the next or previous is flown to, following the body the two share; any
  // other is cut to.
  const shownScene = useRef(scene);
  useEffect(() => {
    const previous = shownScene.current;
    shownScene.current = scene;
    if (previous === scene) return;
    const { radii: r, row: x, scenes: s } = latest.current;
    if (Math.abs(scene - previous) === 1) {
      flyTo(scene, x[anchorOf(s[previous], s[scene], r)]);
    } else {
      mode.current = { kind: "scene", index: scene };
      run.current?.redraw();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  // A scroll over the drawing zooms about the pointer, and never moves the page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      focusVisual(canvas);
      const { area: a } = latest.current;
      const box = canvas.getBoundingClientRect();
      const at = (event.clientX - box.left - (a.x + a.width / 2)) / a.height;
      const factor = Math.exp(-wheelPixels(event, canvas.clientHeight) * 0.002);
      moveTo(zoomAbout(cameraNow(performance.now()), factor, at));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One finger or the mouse drags the row; two fingers pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ spread: number; middle: number; camera: Camera } | null>(null);
  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()];
    return { spread: Math.hypot(a.x - b.x, a.y - b.y), middle: (a.x + b.x) / 2 };
  };
  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      gesture.current = { ...twoFingers(), camera: cameraNow(performance.now()) };
    }
  }
  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const last = pointers.current.get(event.pointerId);
    if (!last) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const { area: a } = latest.current;
    const start = gesture.current;
    if (pointers.current.size === 2 && start && start.spread > 0) {
      const { spread, middle } = twoFingers();
      const box = event.currentTarget.getBoundingClientRect();
      const at = (middle - box.left - (a.x + a.width / 2)) / a.height;
      const zoomed = zoomAbout(start.camera, spread / start.spread, at);
      moveTo(panBy(zoomed, (middle - start.middle) / a.height));
    } else if (pointers.current.size === 1) {
      moveTo(panBy(cameraNow(performance.now()), (event.clientX - last.x) / a.height));
    }
  }
  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLCanvasElement>) {
    const zoomBy = (factor: number) => moveTo(zoomAbout(cameraNow(performance.now()), factor, 0));
    if (event.key === "+" || event.key === "=") zoomBy(KEY_STEP);
    else if (event.key === "-" || event.key === "_") zoomBy(1 / KEY_STEP);
    else if (event.key === "0") {
      const { radii: r, row: x, scenes: s } = latest.current;
      flyTo(scene, x[anchorOf(null, s[scene], r)]);
    } else if (event.key === "ArrowRight") onStep(1);
    else if (event.key === "ArrowLeft") onStep(-1);
    else return;
    event.preventDefault();
  }

  const names = bodies.map((b) => `${b.name} (radius ${b.radius})`).join(", ");
  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${names}, drawn in a row at their true relative size`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        className={cn(
          "absolute inset-0 block size-full cursor-grab touch-none outline-none transition-opacity duration-700 active:cursor-grabbing",
          live ? "opacity-100" : "opacity-0",
        )}
      />
      {bodies.map((body, i) => (
        <div key={`ring-${body.name}`}>
          <div
            ref={(el) => {
              rings.current[i] = el;
            }}
            aria-hidden
            className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/50 opacity-0 transition-opacity duration-200"
          />
          <div
            ref={(el) => {
              labels.current[i] = el;
            }}
            aria-hidden
            className="group/label pointer-events-none absolute opacity-0 transition-opacity duration-200"
          >
            <div className="flex flex-col items-center rounded-md bg-background/55 px-2 py-1 text-center leading-tight backdrop-blur-sm">
              <span className="text-sm font-medium whitespace-nowrap text-foreground/95">
                <span className="hidden group-data-[edge=left]/label:inline">← </span>
                {body.name}
                <span className="hidden group-data-[edge=right]/label:inline"> →</span>
              </span>
              <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground">
                {body.radius}
              </span>
            </div>
          </div>
        </div>
      ))}
      <PerfReadout insets={insets} />
    </div>
  );
}
