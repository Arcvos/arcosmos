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
  orbitLabels,
  orbitRings,
  panBy,
  placeAt,
  placeOf,
  rowOf,
  sceneCamera,
  TURN_SECONDS,
  viewOf,
  zoomAbout,
  type Area,
  type Camera,
  type ChainView,
  type Flight,
  type NotePlace,
  type NoteSize,
  type Orbit,
  type Place,
  type RingMark,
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
 * Where the camera is: at rest on a scene (so it follows the frame's shape), flying into one
 * (turning from `place`, the body in the Sun's place as the flight began, if any), or where
 * the reader moved it, turned as far as it was then.
 */
type Mode =
  | { kind: "scene"; index: number }
  | { kind: "flight"; index: number; flight: Flight; start: number; place: Place | null }
  | { kind: "free"; camera: Camera; place: Place | null };

/** Where an orbit starts to draw in: at the top of its ring, sweeping clockwise. */
const RING_FROM = Math.PI / 2;

const samePlace = (a: Place | null, b: Place | null) =>
  a?.body === b?.body && (a?.shown ?? 0) === (b?.shown ?? 0);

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
 *
 * A scene of orbits puts its body in the Sun's place: flying there, the row's other bodies
 * fade, and `orbits` draw in around it as rings, each named on its ring. A ring inside the
 * body's surface, an orbit it would reach past, is dashed.
 */
export function ChainCanvas({
  bodies,
  scenes,
  scene,
  seed,
  onStep,
  notes,
  orbits = NO_ORBITS,
  avoid = NOTHING,
}: {
  bodies: ChainBody[];
  scenes: Scene[];
  scene: number;
  seed: number;
  onStep: (by: 1 | -1) => void;
  /** Each body's note in a scene, in the bodies' order. */
  notes: (scene: number) => React.ReactNode[];
  /** The planets' orbits a scene of orbits draws, smallest first. */
  orbits?: readonly Orbit[];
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
  // Each orbit's ring, drawn twice (a dark band under a light line, so it reads over a star),
  // and its name.
  const orbitUnder = useRef<(SVGPathElement | null)[]>([]);
  const orbitOver = useRef<(SVGPathElement | null)[]>([]);
  const orbitNames = useRef<(HTMLDivElement | null)[]>([]);
  const orbitNameSizes = useRef<(NoteSize | undefined)[]>([]);
  /** Where the orbits' names shown on the last frame are: the notes keep clear of them. */
  const orbitNameBoxes = useRef<Box[]>([]);
  /** Whether the orbits need drawing again on a still frame: the cards moved, a name was measured. */
  const orbitsStale = useRef(false);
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
  const now = {
    area,
    aspect,
    insets,
    radii,
    row,
    scenes,
    orbits,
    onStep,
    avoid,
    scene,
    noteScene,
  };
  const latest = useRef(now);
  latest.current = now;
  const mode = useRef<Mode>({ kind: "scene", index: scene });

  /**
   * The camera at time `t` (performance.now()), and how far the view has turned to a body in
   * the Sun's place, ending a flight that's over.
   */
  const stateAt = (t: number): { camera: Camera; place: Place | null } => {
    const { aspect: a, radii: r, row: x, scenes: s, orbits: o } = latest.current;
    const m = mode.current;
    if (m.kind === "free") return { camera: m.camera, place: m.place };
    const target = sceneCamera(s[m.index], r, x, a, o);
    const place = placeOf(s[m.index]);
    if (m.kind === "scene") return { camera: target, place };
    const progress = (t - m.start) / (m.flight.duration * 1000);
    if (progress >= 1) {
      mode.current = { kind: "scene", index: m.index };
      return { camera: target, place };
    }
    return {
      camera: cameraAt({ ...m.flight, to: target }, progress),
      place: placeAt(m.place, place, progress),
    };
  };
  const cameraNow = (t: number) => stateAt(t).camera;

  /** Where the camera moved freely: kept where the scenes go, then drawn. */
  const moveTo = (camera: Camera) => {
    const { aspect: a, radii: r, row: x, scenes: s, orbits: o } = latest.current;
    const framed = s.map((sc) => sceneCamera(sc, r, x, a, o));
    const { place } = stateAt(performance.now());
    mode.current = { kind: "free", camera: clampCamera(camera, framed, r, x), place };
    run.current?.redraw();
  };

  /**
   * Flies from wherever the camera is to scene `index`, following `anchor` along the row. A
   * flight that turns to or from the Sun's place takes long enough for the orbits to draw.
   */
  const flyTo = (index: number, anchor: number) => {
    const t = performance.now();
    const { aspect: a, radii: r, row: x, scenes: s, orbits: o } = latest.current;
    const { camera: from, place } = stateAt(t);
    const to = sceneCamera(s[index], r, x, a, o);
    const least = samePlace(place, placeOf(s[index])) ? 0 : TURN_SECONDS;
    mode.current = prefersReducedMotion()
      ? { kind: "scene", index }
      : { kind: "flight", index, flight: flightOf(from, to, anchor, least), start: t, place };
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

  /**
   * Each frame drawn: the orbits follow it, and the notes go while the view moves and come
   * back once it settles.
   */
  const onFrame = (view: ChainView) => {
    lastView.current = view;
    const { area: a } = latest.current;
    const key = [
      a.x,
      a.y,
      a.width,
      a.height,
      ...view.radii,
      ...view.centers.flat(),
      view.place?.shown ?? 0,
    ].join();
    const moving = key !== viewKey.current || mode.current.kind === "flight";
    if (moving || orbitsStale.current) {
      orbitsStale.current = false;
      drawOrbits(view);
    }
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

  /**
   * Draws the orbits around the body in the Sun's place as the frame just drawn has it: each
   * ring as far as it has drawn in, and its name where there's room. None without one.
   */
  const drawOrbits = (view: ChainView) => {
    const { area: a, avoid: clear, orbits: o } = latest.current;
    const marks = orbitRings(view, a, o);
    const labels = orbitLabels(marks, a, orbitNameSizes.current, clear);
    const boxes: Box[] = [];
    o.forEach((_, i) => {
      const mark = marks[i];
      const path = mark ? arcPath(mark) : "";
      orbitUnder.current[i]?.setAttribute("d", path);
      const over = orbitOver.current[i];
      if (over) {
        over.setAttribute("d", path);
        // Inside the body's surface: dashed, an orbit it would reach past.
        over.dataset.inside = String(mark?.inside ?? false);
        over.setAttribute("stroke-dasharray", mark?.inside ? "5 4" : "none");
      }
      const name = orbitNames.current[i];
      const label = labels[i];
      if (!name) return;
      name.style.opacity = label?.shown ? String(label.opacity) : "0";
      if (!label?.shown) return;
      name.style.left = `${label.x}px`;
      name.style.top = `${label.y}px`;
      const size = orbitNameSizes.current[i];
      if (size) {
        boxes.push({
          left: label.x,
          top: label.y,
          right: label.x + size.width,
          bottom: label.y + size.height,
        });
      }
    });
    orbitNameBoxes.current = boxes;
  };

  /** Moves each note and ring to where the frame just drawn put its body, and shows it. */
  const placeNotes = (view: ChainView) => {
    const { area: a, avoid: cards } = latest.current;
    const clear = [...cards, ...orbitNameBoxes.current];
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

  // Each orbit's name as drawn, which places it.
  useEffect(() => {
    const resize = new ResizeObserver(() => {
      orbitNames.current.forEach((el, i) => {
        orbitNameSizes.current[i] = el
          ? { width: el.offsetWidth, height: el.offsetHeight }
          : undefined;
      });
      orbitsStale.current = true;
      run.current?.redraw();
    });
    orbitNames.current.forEach((el) => el && resize.observe(el));
    return () => resize.disconnect();
  }, [orbits]);

  // The lab's cards moved or changed size: the notes and the orbits' names keep clear of them
  // where they are now.
  useEffect(() => {
    orbitsStale.current = true;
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
        const { camera, place } = stateAt(performance.now());
        return viewOf(camera, r, x, a, place);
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
  const shown = scenes[scene];
  const label =
    shown?.kind === "orbits" && bodies[shown.body]
      ? `${bodies[shown.body].name} (radius ${bodies[shown.body].radius}) in the Sun's place, the orbits of ${orbits.map((o) => o.name).join(", ")} drawn around it at the same scale`
      : `${names}, drawn in a row at their true relative size`;
  const written = notes(noteScene);
  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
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
      {orbits.length > 0 && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full fill-none">
          {orbits.map((orbit, i) => (
            <g key={orbit.name}>
              <path
                ref={(el) => {
                  orbitUnder.current[i] = el;
                }}
                className="stroke-black/45"
                strokeWidth={3}
              />
              <path
                ref={(el) => {
                  orbitOver.current[i] = el;
                }}
                className="stroke-foreground/70 data-[inside=true]:stroke-foreground/90"
                strokeWidth={1.25}
              />
            </g>
          ))}
        </svg>
      )}
      {orbits.map((orbit, i) => (
        <div
          key={`orbit-${orbit.name}`}
          ref={(el) => {
            orbitNames.current[i] = el;
          }}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-full bg-[rgb(9_8_22/0.72)] px-1.5 py-px text-[11px] leading-4 font-medium whitespace-nowrap text-foreground/90 opacity-0"
        >
          {orbit.name}
        </div>
      ))}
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
const NO_ORBITS: readonly Orbit[] = [];

/**
 * An orbit's ring as an SVG path, as far as it has drawn in: from the top, clockwise, a
 * whole circle once drawn. Empty before it starts.
 */
function arcPath({ x, y, r, drawn }: RingMark) {
  if (drawn <= 0 || r <= 0) return "";
  if (drawn >= 1) {
    return `M ${x + r} ${y} A ${r} ${r} 0 1 1 ${x - r} ${y} A ${r} ${r} 0 1 1 ${x + r} ${y}`;
  }
  // Angles counterclockwise from the right, y up; on screen y runs down, so a decreasing
  // angle with SVG's sweep flag 1 goes clockwise.
  const at = (angle: number) => `${x + r * Math.cos(angle)} ${y - r * Math.sin(angle)}`;
  const end = RING_FROM - drawn * 2 * Math.PI;
  return `M ${at(RING_FROM)} A ${r} ${r} 0 ${drawn > 0.5 ? 1 : 0} 1 ${at(end)}`;
}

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
