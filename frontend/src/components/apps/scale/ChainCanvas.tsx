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
  leastSeconds,
  liftedClear,
  NOTE_GAP,
  NOTE_MARGIN,
  notePlaces,
  orbitLabels,
  orbitRings,
  panBy,
  placeAt,
  placeOf,
  rowOf,
  rulerOf,
  sceneCamera,
  viewOf,
  wordsPlace,
  zoomAbout,
  type Area,
  type Camera,
  type ChainView,
  type Far,
  type Flight,
  type NotePlace,
  type NoteSize,
  type Orbit,
  type Place,
  type RingMark,
  type Ruler,
  type Scene,
} from "./chain";
import { auInKm, inAu, kmCount } from "./gulf";

/** One body of the chain, as the drawing names it. */
export interface ChainBody {
  name: string;
  /** Its radius as the page prints it. */
  radius: string;
  /** Its radius in solar radii, which places and sizes it. */
  value: number;
  look: BodyLook;
}

/** A fact a scene shows on the drawing: a figure, and what it means. */
export interface Fact {
  figure: string;
  words: string;
}

/** What the gulf scene shows once the view holds still on it. */
export interface GulfFacts {
  /** What the ruler measures, written over its label ("Distance to the nearest star"). */
  title?: string;
  /** The ruler's label there: the distance in kilometers, rounded to its uncertainty ("40,174,600,000,000"). */
  distance: string;
  /** Shown one after another. */
  facts: Fact[];
  /** How many years light takes to cross: a pulse of light runs along the ruler, 0.7 s a year. */
  years: number;
  /** Shown one after another once the pulse arrives. */
  light: Fact[];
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

/** The space between the ruler and its label above it, and the facts below it, in CSS pixels. */
const RULER_LABEL_GAP = 10;
const FACTS_GAP = 40;
/** The space between the gulf's title and the ruler's label under it. */
const TITLE_GAP = 8;
/** How long the gulf's title shows before its facts begin. */
const TITLE_LEAD_MS = 1000;
/** How long each fact waits after the one before, and the light's after it arrives. */
const FACT_STEP_MS = 1600;
const LIGHT_AFTER_MS = 400;
/** How long the pulse of light takes to run the ruler for each year light takes to cross it. */
const PULSE_MS_PER_YEAR = 700;
/** How long each of a scene's words waits after the one before. */
const WORDS_STEP_MS = 500;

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

/** A note's size as drawn; none for a body with no note in the scene, which isn't placed. */
function noteSizeOf(el: HTMLDivElement | null): NoteSize | undefined {
  return el?.dataset.note === "true"
    ? { width: el.offsetWidth, height: el.offsetHeight }
    : undefined;
}

/**
 * The scale instrument's drawing: the chain's bodies in a row at their true relative size,
 * filling the Viewport, the camera on scene `scene`. Moving to the next or previous scene
 * flies the camera there (chain.ts); any other move, a reload or reduced motion cuts to it.
 * ← → ask for the previous or next scene (`onStep`). With `free`, scrolling, a pinch, a drag
 * and the + − keys also move the camera within a scene, and 0 flies it back. Each body has a
 * note, the page's for the scene (`notes`), placed beside it once the view holds still, clear
 * of what `avoid` lists (the lab's cards); one too small to see is ringed.
 *
 * A scene of orbits puts its body in the Sun's place: flying there, the row's other bodies
 * fade, the body slides there, and `orbits` draw in around it as rings, each named on its
 * ring. A ring inside the body's surface, an orbit it would reach past, is dashed; one too
 * small on screen fades away. An orbit marked has a ruler out to it, labeled in kilometers. The
 * page's `words` for the scene show beside the orbit it reaches to once the view holds still
 * (wordsPlace).
 *
 * The gulf scene puts the Sun and a star (a body in `far`) at their true distance apart:
 * flying there, the ruler counts out from the marked orbit to the star as the view pulls
 * back and the sky fades to black. Once the view holds still there, the page's `gulf` title
 * shows over the ruler, saying what it measures, then its facts one after another, then a
 * pulse of light runs from the Sun to the star, 0.7 s for each year light takes, and the
 * facts about light show.
 */
export function ChainCanvas({
  bodies,
  scenes,
  scene,
  seed,
  onStep,
  notes,
  orbits = NO_ORBITS,
  far = NO_FAR,
  gulf = null,
  words = NO_WORDS,
  avoid = NOTHING,
  free = false,
}: {
  bodies: ChainBody[];
  scenes: Scene[];
  scene: number;
  seed: number;
  onStep: (by: 1 | -1) => void;
  /** Each body's note in a scene, in the bodies' order. */
  notes: (scene: number) => React.ReactNode[];
  /** What a scene of orbits says on the drawing, shown one after another; none for the others. */
  words?: (scene: number) => Fact[] | null;
  /** The planets' orbits a scene of orbits draws, smallest first. */
  orbits?: readonly Orbit[];
  /** The bodies off the row: a star at its distance from the Sun. */
  far?: readonly Far[];
  /** What the gulf scene shows once the view holds still on it. */
  gulf?: GulfFacts | null;
  /** What the notes keep clear of, in the frame's CSS pixels. */
  avoid?: readonly Box[];
  /** Whether the reader may move the camera within a scene: off in the scale lab for now. */
  free?: boolean;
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
  const orbitRingEls = useRef<(SVGGElement | null)[]>([]);
  const orbitUnder = useRef<(SVGPathElement | null)[]>([]);
  const orbitOver = useRef<(SVGPathElement | null)[]>([]);
  const orbitNames = useRef<(HTMLDivElement | null)[]>([]);
  const orbitNameSizes = useRef<(NoteSize | undefined)[]>([]);
  /** Where the orbits' names shown on the last frame are: the notes keep clear of them. */
  const orbitNameBoxes = useRef<Box[]>([]);
  /** Whether the orbits need drawing again on a still frame: the cards moved, a name was measured. */
  const orbitsStale = useRef(false);
  // The ruler, drawn twice as an orbit is, and its label, measured to keep names clear of it.
  const rulerEl = useRef<SVGGElement>(null);
  const rulerUnder = useRef<SVGPathElement>(null);
  const rulerOver = useRef<SVGPathElement>(null);
  const rulerLabel = useRef<HTMLDivElement>(null);
  const rulerLabelSize = useRef<NoteSize | undefined>(undefined);
  const rulerLabelBox = useRef<Box | null>(null);
  // The gulf's facts, the pulse of light, its trail and the years it has taken so far.
  const factsEl = useRef<HTMLDivElement>(null);
  const factEls = useRef<(HTMLDivElement | null)[]>([]);
  const factsBox = useRef<Box | null>(null);
  // The gulf's title over the ruler: where it is, and its words, which show as a fact does.
  // Its home is over the ruler's label; a note in the way lifts it.
  const titleEl = useRef<HTMLDivElement>(null);
  const titleText = useRef<HTMLDivElement>(null);
  const titleHome = useRef<Box | null>(null);
  const titleBox = useRef<Box | null>(null);
  const pulseEl = useRef<HTMLDivElement>(null);
  const trailEl = useRef<HTMLDivElement>(null);
  const counterEl = useRef<HTMLDivElement>(null);
  const factTimers = useRef<number[]>([]);
  const pulseFrame = useRef<number | undefined>(undefined);
  /** Whether the gulf's facts have played since the scene was last arrived at: then they show at once. */
  const factsPlayed = useRef(false);
  // A scene's words, and where they are while they show.
  const wordsEl = useRef<HTMLDivElement>(null);
  const wordEls = useRef<(HTMLDivElement | null)[]>([]);
  const wordsBox = useRef<Box | null>(null);
  const wordTimers = useRef<number[]>([]);
  const [live, setLive] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The scene whose notes are written, which follows `scene` once the last scene's are gone.
  const [noteScene, setNoteScene] = useState(scene);
  const swapping = useRef<number | undefined>(undefined);
  const { insets } = useViewport();

  const radii = useMemo(() => bodies.map((b) => b.value), [bodies]);
  const row = useMemo(() => rowOf(radii, far), [radii, far]);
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
    gulf,
    free,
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
    const place = placeOf(s[m.index], x, o);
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
   * flight that turns to or from the Sun's place takes long enough for the orbits to draw,
   * and one across the gulf long enough to watch the ruler count.
   */
  const flyTo = (index: number, anchor: number) => {
    const t = performance.now();
    const { aspect: a, radii: r, row: x, scenes: s, orbits: o } = latest.current;
    const { camera: from, place } = stateAt(t);
    const to = sceneCamera(s[index], r, x, a, o);
    const least = leastSeconds(place, placeOf(s[index], x, o));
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

  /** Fades every note and ring out where it is, as it is, and the facts and words with them. */
  const hideNotes = () => {
    if (notesUp.current) notesGone.current = performance.now() + FADE_OUT_MS;
    notesUp.current = false;
    hideFacts();
    hideWords();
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
    const place = view.place;
    const key = [
      a.x,
      a.y,
      a.width,
      a.height,
      ...view.radii,
      ...view.centers.flat(),
      ...view.alpha,
      view.sky,
      ...(place ? [place.rings, place.marked, place.others, place.ruler, place.reach ?? 0] : []),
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
      noteSizes.current[i] = noteSizeOf(el);
    });
    if (!lastView.current) return;
    showFacts(lastView.current);
    showWords(lastView.current);
    placeNotes(lastView.current);
  };
  useEffect(
    () => () => {
      window.clearTimeout(settling.current);
      window.clearTimeout(swapping.current);
      stopFacts();
      wordTimers.current.forEach((t) => window.clearTimeout(t));
    },
    [],
  );

  /** Fades the scene's words out, as they are. */
  const hideWords = () => {
    wordTimers.current.forEach((t) => window.clearTimeout(t));
    wordTimers.current = [];
    wordsBox.current = null;
    const box = wordsEl.current;
    if (!box) return;
    box.style.transitionDuration = `${FADE_OUT_MS}ms`;
    box.style.opacity = "0";
  };

  /**
   * The scene's words, once the view holds still on a scene of orbits: placed by the ring of
   * the orbit it reaches to (wordsPlace), then shown one after another. With reduced motion,
   * all at once.
   */
  const showWords = (view: ChainView) => {
    const { area: a, avoid: cards, orbits: o, scenes: s, scene: index } = latest.current;
    const sc = s[index];
    const box = wordsEl.current;
    if (!box || sc?.kind !== "orbits" || box.childElementCount === 0) return;
    const at = o.findIndex((orbit) => orbit.name === sc.reach);
    const ring = orbitRings(view, a, o)[at];
    if (!ring) return;
    const size = { width: box.offsetWidth, height: box.offsetHeight };
    if (size.width === 0) return;
    const chosen = wordsPlace(ring, sc.mark !== undefined, a, size, cards);
    wordsBox.current = chosen;
    box.style.left = `${chosen.left}px`;
    box.style.top = `${chosen.top}px`;
    // Back to hidden, without fading, before they show again.
    for (const el of wordEls.current) {
      if (!el) continue;
      el.style.transition = "none";
      el.style.opacity = "0";
      el.style.translate = "";
      void el.offsetWidth;
      el.style.transition = "";
    }
    box.style.transitionDuration = `${FADE_IN_MS}ms`;
    box.style.opacity = "1";
    const show = (el: HTMLDivElement | null) => {
      if (!el) return;
      el.style.opacity = "1";
      el.style.translate = "none";
    };
    const shown = wordEls.current.slice(0, box.childElementCount);
    if (prefersReducedMotion()) {
      shown.forEach(show);
      return;
    }
    wordTimers.current = shown.map((el, i) => window.setTimeout(() => show(el), i * WORDS_STEP_MS));
  };

  /** Stops the gulf's facts where they are: their timers and the pulse. */
  const stopFacts = () => {
    factTimers.current.forEach((t) => window.clearTimeout(t));
    factTimers.current = [];
    if (pulseFrame.current !== undefined) cancelAnimationFrame(pulseFrame.current);
    pulseFrame.current = undefined;
  };

  /** Fades the gulf's facts and the pulse out, as they are. */
  const hideFacts = () => {
    stopFacts();
    factsBox.current = null;
    titleHome.current = null;
    titleBox.current = null;
    for (const el of [
      factsEl.current,
      titleEl.current,
      pulseEl.current,
      trailEl.current,
      counterEl.current,
    ]) {
      if (el) el.style.opacity = "0";
    }
  };

  /** Shows one of the gulf's facts (the last is the light's), or its title. */
  const reveal = (el: HTMLElement | null | undefined) => {
    if (!el) return;
    el.style.opacity = "1";
    el.style.translate = "none";
  };
  const showFact = (i: number) => reveal(factEls.current[i]);

  /**
   * The gulf's facts, once the view holds still on the gulf scene: its title over the ruler's
   * label, saying what it measures, then the facts, placed under the ruler's middle (above the
   * title where a card is in the way) and shown one after another, then the pulse of light
   * runs the ruler and the facts about light show, one after another. Played once since the
   * scene was arrived at; after that, or with reduced motion, all at once.
   */
  const showFacts = (view: ChainView) => {
    const { area: a, avoid: cards, gulf: facts, scenes: s, scene: index } = latest.current;
    const ruler = rulerOf(view, a);
    const box = factsEl.current;
    if (!facts || !ruler || !box || s[index]?.kind !== "gulf" || (view.place?.gulf ?? 0) < 1) {
      return;
    }
    stopFacts();
    // The ruler's middle, kept far enough in for a box `w` wide.
    const middle = (w: number) =>
      Math.max(
        a.x + w / 2 + NOTE_GAP,
        Math.min(a.x + a.width - w / 2 - NOTE_GAP, (ruler.x0 + ruler.x1) / 2),
      );
    // What stands over the ruler: its label, then the title over that.
    let over = ruler.y - RULER_LABEL_GAP - (rulerLabelSize.current?.height ?? 0);
    const title = titleEl.current;
    titleHome.current = titleBox.current = null;
    if (title && facts.title) {
      const tw = title.offsetWidth;
      const th = title.offsetHeight;
      const tm = middle(tw);
      const at: Box = {
        left: tm - tw / 2,
        top: over - TITLE_GAP - th,
        right: tm + tw / 2,
        bottom: over - TITLE_GAP,
      };
      title.style.left = `${at.left}px`;
      title.style.top = `${at.top}px`;
      title.style.opacity = "1";
      titleHome.current = titleBox.current = at;
      over = at.top;
    }
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const mid = middle(w);
    const boxAt = (top: number): Box => ({
      left: mid - w / 2,
      top,
      right: mid + w / 2,
      bottom: top + h,
    });
    const below = boxAt(ruler.y + FACTS_GAP);
    const above = boxAt(over - FACTS_GAP / 2 - h);
    const blocked = (b: Box) =>
      b.bottom > a.y + a.height ||
      b.top < a.y ||
      cards.some(
        (c) => b.left < c.right && c.left < b.right && b.top < c.bottom && c.top < b.bottom,
      );
    const chosen = blocked(below) && !blocked(above) ? above : below;
    factsBox.current = chosen;
    box.style.left = `${chosen.left}px`;
    box.style.top = `${chosen.top}px`;
    const atOnce = factsPlayed.current || prefersReducedMotion();
    if (!atOnce) {
      // Back to hidden, without fading, before they play again.
      for (const el of [titleText.current, ...factEls.current]) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.opacity = "0";
        el.style.translate = "";
        void el.offsetWidth;
        el.style.transition = "";
      }
    }
    box.style.opacity = "1";

    const all = [...facts.facts, ...facts.light].map((_, i) => i);
    const lightAt = facts.facts.length;
    const place = (f: number) => {
      const x = ruler.x0 + f * (ruler.x1 - ruler.x0);
      const pulse = pulseEl.current;
      const trail = trailEl.current;
      const counter = counterEl.current;
      if (pulse) {
        pulse.style.left = `${x}px`;
        pulse.style.top = `${ruler.y}px`;
        pulse.style.opacity = f < 1 ? "1" : "0";
      }
      if (trail) {
        trail.style.left = `${ruler.x0}px`;
        trail.style.top = `${ruler.y}px`;
        trail.style.width = `${x - ruler.x0}px`;
        trail.style.opacity = "1";
      }
      if (counter) {
        counter.textContent = `${(f * facts.years).toFixed(2)} years`;
        counter.style.left = `${x}px`;
        counter.style.top = `${ruler.y + RULER_LABEL_GAP}px`;
        counter.style.opacity = "1";
      }
    };
    // The light's first fact gives the years, so the counter gives way to it.
    const arrived = () => {
      showFact(lightAt);
      if (counterEl.current) counterEl.current.style.opacity = "0";
    };
    if (atOnce) {
      place(1);
      reveal(titleText.current);
      all.forEach(showFact);
      arrived();
      return;
    }
    factsPlayed.current = true;
    // The title first, on its own for a moment, so the facts read as what it measures.
    reveal(titleText.current);
    const lead = titleBox.current ? TITLE_LEAD_MS : 0;
    const timers = facts.facts.map((_, i) =>
      window.setTimeout(() => showFact(i), lead + i * FACT_STEP_MS),
    );
    timers.push(
      window.setTimeout(
        () => {
          const start = performance.now();
          const run = (now: number) => {
            const f = Math.min(1, (now - start) / (facts.years * PULSE_MS_PER_YEAR));
            place(f);
            if (f < 1) {
              pulseFrame.current = requestAnimationFrame(run);
              return;
            }
            pulseFrame.current = undefined;
            factTimers.current.push(
              window.setTimeout(arrived, LIGHT_AFTER_MS),
              ...facts.light
                .slice(1)
                .map((_, k) =>
                  window.setTimeout(
                    () => showFact(lightAt + 1 + k),
                    LIGHT_AFTER_MS + (k + 1) * FACT_STEP_MS,
                  ),
                ),
            );
          };
          pulseFrame.current = requestAnimationFrame(run);
        },
        lead + facts.facts.length * FACT_STEP_MS,
      ),
    );
    factTimers.current = timers;
  };

  /**
   * Draws the orbits around the body in the Sun's place as the frame just drawn has it: each
   * ring as far as it has drawn in, and its name where there's room. Then the ruler, if
   * there's one. None without a body there.
   */
  const drawOrbits = (view: ChainView) => {
    const { area: a, avoid: cards, orbits: o } = latest.current;
    const ruler = drawRuler(view);
    const clear = ruler ? [...cards, ruler] : cards;
    const marks = orbitRings(view, a, o);
    const labels = orbitLabels(marks, a, orbitNameSizes.current, clear);
    const boxes: Box[] = [];
    o.forEach((_, i) => {
      const mark = marks[i];
      const path = mark ? arcPath(mark) : "";
      const ring = orbitRingEls.current[i];
      if (ring) ring.style.opacity = String(mark?.opacity ?? 0);
      orbitUnder.current[i]?.setAttribute("d", path);
      const over = orbitOver.current[i];
      if (over) {
        over.setAttribute("d", path);
        // Inside the body's surface: dashed, an orbit it would reach past.
        over.dataset.inside = String(mark?.inside ?? false);
        over.dataset.marked = String((mark?.marked ?? 0) > 0.5);
        over.setAttribute("stroke-dasharray", mark?.inside ? "5 4" : "none");
        over.setAttribute("stroke-width", String(1.25 + (mark?.marked ?? 0)));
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

  /**
   * Draws the ruler out from the Sun's place as the frame just drawn has it, labeled with its
   * length in kilometers: counting while it grows, the page's distance across the gulf at rest.
   * Returns its label's box, which names and notes keep clear of; null without a ruler.
   */
  const drawRuler = (view: ChainView): Box | null => {
    const { area: a, gulf: facts } = latest.current;
    const ruler: Ruler | null = rulerOf(view, a);
    const group = rulerEl.current;
    const label = rulerLabel.current;
    if (group) group.style.opacity = String(ruler?.opacity ?? 0);
    if (label) label.style.opacity = String(ruler?.opacity ?? 0);
    if (!ruler) {
      rulerLabelBox.current = null;
      return null;
    }
    const { x0, x1, y } = ruler;
    const tick = 5;
    const path = `M ${x0} ${y} H ${x1} M ${x0} ${y - tick} V ${y + tick} M ${x1} ${y - tick} V ${y + tick}`;
    rulerUnder.current?.setAttribute("d", path);
    rulerOver.current?.setAttribute("d", path);
    const mid = (x0 + x1) / 2;
    if (label) {
      const across = (view.place?.gulf ?? 0) >= 1 && facts;
      const text = `${across ? facts.distance : kmCount(auInKm(inAu(ruler.length)))} km`;
      if (label.textContent !== text) label.textContent = text;
      label.style.left = `${mid}px`;
      label.style.top = `${y - RULER_LABEL_GAP}px`;
    }
    const size = rulerLabelSize.current ?? { width: 0, height: 0 };
    const box: Box = {
      left: mid - size.width / 2,
      top: y - RULER_LABEL_GAP - size.height,
      right: mid + size.width / 2,
      bottom: y - RULER_LABEL_GAP,
    };
    rulerLabelBox.current = box;
    return box;
  };

  /** Moves each note and ring to where the frame just drawn put its body, and shows it. */
  const placeNotes = (view: ChainView) => {
    const { area: a, avoid: cards } = latest.current;
    const clear = [...cards, ...orbitNameBoxes.current];
    if (rulerLabelBox.current) clear.push(rulerLabelBox.current);
    if (factsBox.current) clear.push(factsBox.current);
    if (wordsBox.current) clear.push(wordsBox.current);
    let places = notePlaces(view, a, noteSizes.current, clear);
    // The gulf's title gives way: lifted over a note in its way (on a phone, the Sun's, over
    // its point), unless that takes it off the frame or past facts above it. Then it stays
    // over the ruler's label, and the notes keep clear of it.
    const home = titleHome.current;
    if (home) {
      const notes = places.flatMap((p, i) => {
        const size = noteSizes.current[i];
        return p.shown && size
          ? [
              {
                left: p.x - NOTE_MARGIN,
                top: p.y - NOTE_MARGIN,
                right: p.x + size.width + NOTE_MARGIN,
                bottom: p.y + size.height + NOTE_MARGIN,
              },
            ]
          : [];
      });
      let at = liftedClear(home, [...cards, ...notes], a);
      const factsAbove = factsBox.current !== null && factsBox.current.bottom <= home.top;
      if (at !== home && factsAbove) at = null;
      if (!at) places = notePlaces(view, a, noteSizes.current, [...clear, home]);
      titleBox.current = at ?? home;
      const title = titleEl.current;
      if (title) title.style.top = `${titleBox.current.top}px`;
    }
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
        noteSizes.current[i] = noteSizeOf(el);
      });
      run.current?.redraw();
    });
    noteEls.current.forEach((el) => el && resize.observe(el));
    return () => resize.disconnect();
  }, [bodies.length]);

  // The ruler's label as drawn, which the orbits' names and the notes keep clear of.
  useEffect(() => {
    const label = rulerLabel.current;
    if (!label) return;
    const resize = new ResizeObserver(() => {
      rulerLabelSize.current = { width: label.offsetWidth, height: label.offsetHeight };
      orbitsStale.current = true;
      run.current?.redraw();
    });
    resize.observe(label);
    return () => resize.disconnect();
  }, []);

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
    factsPlayed.current = false;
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

  // With `free`, a scroll over the drawing zooms about the pointer, and never moves the page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (!latest.current.free) return;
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

  // With `free`, one finger or the mouse drags the row; two fingers pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ spread: number; middle: number; camera: Camera } | null>(null);
  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()];
    return { spread: Math.hypot(a.x - b.x, a.y - b.y), middle: (a.x + b.x) / 2 };
  };
  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!free) return;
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
    if (free && (event.key === "+" || event.key === "=")) zoomBy(KEY_STEP);
    else if (free && (event.key === "-" || event.key === "_")) zoomBy(1 / KEY_STEP);
    else if (free && event.key === "0") {
      const { radii: r, row: x, scenes: s } = latest.current;
      flyTo(scene, x[anchorOf(null, s[scene], r)]);
    } else if (event.key === "ArrowRight") onStep(1);
    else if (event.key === "ArrowLeft") onStep(-1);
    else return;
    event.preventDefault();
  }

  const label = labelOf(scenes[scene], bodies, orbits, gulf);
  const written = notes(noteScene);
  const said = words(noteScene) ?? [];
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
          "absolute inset-0 block size-full touch-none outline-none transition-opacity duration-700",
          free && "cursor-grab active:cursor-grabbing",
          live ? "opacity-100" : "opacity-0",
        )}
      />
      {(orbits.length > 0 || gulf) && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full fill-none">
          {orbits.map((orbit, i) => (
            <g
              key={orbit.name}
              ref={(el) => {
                orbitRingEls.current[i] = el;
              }}
            >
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
                className="stroke-foreground/70 transition-[stroke] duration-500 data-[inside=true]:stroke-foreground/90 data-[marked=true]:stroke-nebula-soft"
                strokeWidth={1.25}
              />
            </g>
          ))}
          <g ref={rulerEl} style={{ opacity: 0 }}>
            <path ref={rulerUnder} className="stroke-black/45" strokeWidth={3} />
            <path ref={rulerOver} className="stroke-nebula-soft" strokeWidth={1.5} />
          </g>
        </svg>
      )}
      <div
        ref={rulerLabel}
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 -translate-x-1/2 -translate-y-full rounded-full bg-[rgb(9_8_22/0.72)] px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-nebula-soft tabular-nums opacity-0 md:text-base"
      />
      {gulf && (
        <>
          <div
            ref={trailEl}
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 h-0.5 -translate-y-1/2 bg-[linear-gradient(to_right,rgb(255_236_190/0.15),rgb(255_244_214/0.95))] opacity-0 transition-opacity duration-300"
          />
          <div
            ref={pulseEl}
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(255_248_228)] opacity-0 shadow-[0_0_10px_4px_rgb(255_236_190/0.7)]"
          />
          <div
            ref={counterEl}
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 -translate-x-1/2 text-xs whitespace-nowrap text-foreground/80 tabular-nums opacity-0 transition-opacity duration-300"
          />
          {gulf.title && (
            <div
              ref={titleEl}
              className="pointer-events-none absolute top-0 left-0 w-max max-w-[min(24rem,calc(100%-2rem))] text-center opacity-0 transition-opacity duration-300 [text-shadow:0_1px_4px_rgb(0_0_0/0.9)]"
            >
              <div
                ref={titleText}
                className="translate-y-1.5 text-xl leading-tight font-semibold text-foreground opacity-0 transition-[opacity,translate] duration-700"
              >
                {gulf.title}
              </div>
            </div>
          )}
          <div
            ref={factsEl}
            className="pointer-events-none absolute top-0 left-0 flex w-max max-w-[min(24rem,calc(100%-2rem))] flex-col items-center gap-3 text-center opacity-0 transition-opacity duration-300"
          >
            {[...gulf.facts, ...gulf.light].map((fact, i) => (
              <div
                key={fact.figure}
                ref={(el) => {
                  factEls.current[i] = el;
                }}
                className="flex translate-y-1.5 flex-col gap-0.5 opacity-0 transition-[opacity,translate] duration-700"
              >
                <span className="text-xl leading-tight font-semibold text-foreground tabular-nums">
                  {fact.figure}
                </span>
                <span className="text-sm leading-snug text-foreground/75">{fact.words}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <div
        ref={wordsEl}
        className="pointer-events-none absolute top-0 left-0 flex w-max max-w-[min(14rem,calc(100%-2rem))] flex-col items-center gap-3 text-center opacity-0 transition-opacity [text-shadow:0_1px_4px_rgb(0_0_0/0.9)]"
      >
        {said.map((fact, i) => (
          <div
            key={fact.figure}
            ref={(el) => {
              wordEls.current[i] = el;
            }}
            className="flex translate-y-1.5 flex-col gap-0.5 opacity-0 transition-[opacity,translate] duration-700"
          >
            <span className="text-xl leading-tight font-semibold text-foreground tabular-nums">
              {fact.figure}
            </span>
            <span className="text-sm leading-snug text-foreground/80">{fact.words}</span>
          </div>
        ))}
      </div>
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
            data-note={written[i] != null}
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
const NO_FAR: readonly Far[] = [];
const NO_WORDS = () => null;

/** What the drawing shows, for a screen reader: its bodies, as the scene has them. */
function labelOf(
  scene: Scene | undefined,
  bodies: ChainBody[],
  orbits: readonly Orbit[],
  gulf: GulfFacts | null,
) {
  const named = (i: number) => `${bodies[i].name} (radius ${bodies[i].radius})`;
  const orbitNames = orbits.map((o) => o.name).join(", ");
  if (scene?.kind === "gulf" && bodies[scene.sun] && bodies[scene.star]) {
    const apart = gulf ? `, ${gulf.distance} km apart` : "";
    return `${bodies[scene.sun].name} and ${bodies[scene.star].name}${apart}, drawn at the same scale with nothing else`;
  }
  if (scene?.kind === "orbits" && bodies[scene.body]) {
    const marked = scene.mark ? `, a ruler out to ${scene.mark}'s orbit` : "";
    return scene.body === scene.sun
      ? `${named(scene.body)}, the orbits of ${orbitNames} drawn around it at the same scale${marked}`
      : `${named(scene.body)} in the Sun's place, the orbits of ${orbitNames} drawn around it at the same scale${marked}`;
  }
  return `${bodies.map((_, i) => named(i)).join(", ")}, drawn in a row at their true relative size`;
}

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
