import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { PerfReadout } from "#/components/apps/portrait/PerfReadout";
import type { BodyLook, ChainRun } from "#/components/apps/portrait/renderer";
import { useViewport } from "#/components/apps/viewport/Viewport";
import type { Box } from "#/components/apps/viewport/insets";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import {
  anchorOf,
  cameraAt,
  clampCamera,
  flightOf,
  NOTE_GAP,
  notePlaces,
  panBy,
  rowOf,
  sceneCamera,
  viewOf,
  zoomAbout,
  type Area,
  type Camera,
  type ChainView,
  type Flight,
  type NotePlace,
  type NoteSize,
  type Scene,
} from "./chain";

/** One body of the chain, as the drawing names it. */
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

/**
 * How long the view holds still before the notes come back, so a zoom's wheel clicks don't
 * bring them in between.
 */
const SETTLE_MS = 350;
/** How long the notes take to fade out as the view starts to move, and in once it settles. */
const FADE_OUT_MS = 300;
const FADE_IN_MS = 400;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The scale instrument's drawing: the chain's bodies in a row at their true relative size,
 * filling the Viewport, the camera on scene `scene`. Moving to the next or previous scene
 * flies the camera there (chain.ts); any other move, a reload or reduced motion cuts to it.
 * Scrolling, a pinch, a drag and the + − keys move the camera freely within a scene, 0 flies
 * it back, and ← → ask for the previous or next scene (`onStep`). Each body has a note, the
 * page's for the scene (`notes`), placed beside it once the view holds still, clear of what
 * `avoid` lists (the lab's cards); one too small to see is ringed.
 */
export function ChainCanvas({
  bodies,
  scenes,
  scene,
  seed,
  onStep,
  notes,
  avoid = NOTHING,
}: {
  bodies: ChainBody[];
  scenes: Scene[];
  scene: number;
  seed: number;
  onStep: (by: 1 | -1) => void;
  /** Each body's note in a scene, in the bodies' order. */
  notes: (scene: number) => React.ReactNode[];
  /** What the notes keep clear of, in the frame's CSS pixels. */
  avoid?: readonly Box[];
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const run = useRef<ChainRun | null>(null);
  const noteEls = useRef<(HTMLDivElement | null)[]>([]);
  const leaders = useRef<(HTMLSpanElement | null)[]>([]);
  const noteSizes = useRef<(NoteSize | undefined)[]>([]);
  const rings = useRef<(HTMLDivElement | null)[]>([]);
  const [live, setLive] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The scene whose notes are written, which follows `scene` once the last scene's are gone.
  const [noteScene, setNoteScene] = useState(scene);
  const swapping = useRef<number | undefined>(undefined);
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
  const now = { area, aspect, insets, radii, row, scenes, onStep, avoid, scene, noteScene };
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

  // The notes stay off the drawing while it moves: placed afresh every frame of a flight or a
  // zoom, they jumped about beside their bodies. Once the view holds still they're placed
  // once and fade in.
  const lastView = useRef<ChainView | null>(null);
  const viewKey = useRef("");
  const settling = useRef<number | undefined>(undefined);
  const notesUp = useRef(false);
  /** When the notes last fading out are gone (performance.now()). */
  const notesGone = useRef(0);

  /** Fades every note and ring out where it is, as it is. */
  const hideNotes = () => {
    if (notesUp.current) notesGone.current = performance.now() + FADE_OUT_MS;
    notesUp.current = false;
    for (const note of noteEls.current) {
      if (!note) continue;
      note.style.transitionDuration = `${FADE_OUT_MS}ms`;
      note.style.opacity = "0";
      note.style.pointerEvents = "none";
      note.inert = true;
    }
    for (const ring of rings.current) {
      if (!ring) continue;
      ring.style.transitionDuration = `${FADE_OUT_MS}ms`;
      ring.style.opacity = "0";
    }
  };

  /** Each frame drawn: the notes go while the view moves, and come back once it settles. */
  const onFrame = (view: ChainView) => {
    lastView.current = view;
    const { area: a } = latest.current;
    const key = [a.x, a.y, a.width, a.height, ...view.radii, ...view.centers.flat()].join();
    const moving = key !== viewKey.current || mode.current.kind === "flight";
    viewKey.current = key;
    if (moving) {
      if (notesUp.current) hideNotes();
      window.clearTimeout(settling.current);
      settling.current = window.setTimeout(settle, SETTLE_MS);
    } else if (notesUp.current) {
      // Still: what they keep clear of, or their own size, may have changed.
      placeNotes(view);
    }
  };

  /** The view has held still: the notes are measured, placed and fade in. */
  const settle = () => {
    const { scene: now, noteScene: written } = latest.current;
    // A new scene's notes take over only once the last scene's are gone: wait for them.
    if (written !== now) {
      settling.current = window.setTimeout(settle, 50);
      return;
    }
    noteEls.current.forEach((el, i) => {
      noteSizes.current[i] = el ? { width: el.offsetWidth, height: el.offsetHeight } : undefined;
    });
    if (lastView.current) placeNotes(lastView.current);
  };
  useEffect(
    () => () => {
      window.clearTimeout(settling.current);
      window.clearTimeout(swapping.current);
    },
    [],
  );

  /** Moves each note and ring to where the frame just drawn put its body, and shows it. */
  const placeNotes = (view: ChainView) => {
    const { area: a, avoid: clear } = latest.current;
    const places = notePlaces(view, a, noteSizes.current, clear);
    notesUp.current = true;
    places.forEach((place, i) => {
      const note = noteEls.current[i];
      const ring = rings.current[i];
      if (note) {
        note.style.transitionDuration = `${FADE_IN_MS}ms`;
        note.style.opacity = place.shown ? "1" : "0";
        note.style.pointerEvents = place.shown ? "auto" : "none";
        note.inert = !place.shown;
        note.style.left = `${place.x}px`;
        note.style.top = `${place.y}px`;
        note.dataset.side = place.side;
        placeLeader(leaders.current[i], place, noteSizes.current[i]);
      }
      if (ring) {
        ring.style.transitionDuration = `${FADE_IN_MS}ms`;
        ring.style.opacity = place.ring ? "1" : "0";
        if (place.ring) {
          ring.style.left = `${place.ring.x}px`;
          ring.style.top = `${place.ring.y}px`;
          ring.style.width = ring.style.height = `${2 * place.ring.r}px`;
        }
      }
    });
  };

  // Each note's size as drawn, which places it; a note that changes size (a new step's) is
  // placed again.
  useEffect(() => {
    const resize = new ResizeObserver(() => {
      noteEls.current.forEach((el, i) => {
        noteSizes.current[i] = el ? { width: el.offsetWidth, height: el.offsetHeight } : undefined;
      });
      run.current?.redraw();
    });
    noteEls.current.forEach((el) => el && resize.observe(el));
    return () => resize.disconnect();
  }, [bodies.length]);

  // The lab's cards moved or changed size: the notes keep clear of them where they are now.
  useEffect(() => {
    run.current?.redraw();
  }, [avoid]);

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
      const started = startChain(canvas, looks, seed, latest.current.insets, view, onFrame);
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
  // other is cut to. The notes fade out at once as they are, still the last scene's, and
  // take the new scene's (another lead) only once they're gone, so none changes as it goes.
  const shownScene = useRef(scene);
  useEffect(() => {
    const previous = shownScene.current;
    shownScene.current = scene;
    if (previous === scene) return;
    hideNotes();
    window.clearTimeout(swapping.current);
    swapping.current = window.setTimeout(
      () => setNoteScene(scene),
      Math.max(0, notesGone.current - performance.now()),
    );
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
  const written = notes(noteScene);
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
        <div key={`note-${body.name}`}>
          <div
            ref={(el) => {
              rings.current[i] = el;
            }}
            aria-hidden
            className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/50 opacity-0 transition-opacity duration-200"
          />
          <div
            ref={(el) => {
              noteEls.current[i] = el;
            }}
            // Hidden until the first frame places it.
            inert
            className="pointer-events-none absolute top-0 left-0 w-max opacity-0 transition-opacity duration-200"
          >
            <span
              ref={(el) => {
                leaders.current[i] = el;
              }}
              aria-hidden
              className="pointer-events-none absolute hidden bg-foreground/60"
            />
            {written[i]}
          </div>
        </div>
      ))}
      <PerfReadout insets={insets} />
    </div>
  );
}

const NOTHING: readonly Box[] = [];

/**
 * A note's leader: a line across the gap between it and its body, from where the note
 * says it meets the note. Hidden for a note with none (at an edge, inside a disk).
 */
function placeLeader(line: HTMLSpanElement | null, place: NotePlace, size: NoteSize | undefined) {
  if (!line) return;
  if (place.leader === null || !size) {
    line.style.display = "none";
    return;
  }
  const along = `${place.leader}px`;
  const gap = `${NOTE_GAP}px`;
  const s = line.style;
  s.display = "block";
  if (place.side === "below" || place.side === "above") {
    s.left = along;
    s.top = place.side === "below" ? `-${gap}` : `${size.height}px`;
    s.width = "1px";
    s.height = gap;
  } else {
    s.top = along;
    s.left = place.side === "right" ? `-${gap}` : `${size.width}px`;
    s.width = gap;
    s.height = "1px";
  }
}
