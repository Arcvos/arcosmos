import { useEffect, useRef, useState, type RefObject } from "react";
import {
  ClapperboardIcon,
  EyeOffIcon,
  GalaxyIcon,
  LocateFixedIcon,
  MinusIcon,
  PlusIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useViewport, ViewportButton, ViewportControls } from "#/components/apps/viewport/Viewport";
import { focusVisual, wheelPixels } from "#/components/apps/viewport/wheel";
import { fitCanvas } from "#/lib/canvas";
import {
  MAX_PITCH,
  dragPlane,
  flight as flightPath,
  frameOf,
  galaxyCamera,
  initialCamera,
  liftBy,
  moveBy,
  pivotAt,
  showsGalaxy,
  starCamera,
  twistAbout,
  zoomAt,
  zoomOnPlane,
  zoomLimits,
  type Camera,
  type Flight,
  type View,
} from "./camera";
import { BudgetGovernor, deviceBudgetPlan, FramePace, type BudgetPlan } from "./field/budget";
import type { Galaxy } from "./galaxy/renderer";
import { labelState } from "./labels";
import { FieldLoader, type FieldHidden, type FieldSpec, type FieldStatus } from "./field/loader";
import type { FieldSample } from "./field/octree";
import {
  fieldKey,
  fieldMapStar,
  isFieldKey,
  ownRecords,
  readRecord,
  type FieldPick,
  type FieldStar,
} from "./field/pick";
import {
  drawMap,
  fieldEye,
  fieldShown,
  fieldView,
  findStar,
  galaxyView,
  pick,
  scales,
  type Scene,
} from "./map";
import { movie as playMovie, movieSetOf } from "./movie";
import { PerfReadout, usePerfStore } from "./PerfReadout";
import { OWN_NODE, startStarLayer, type FieldPass, type StarLayer } from "./starlayer/renderer";
import type { MapStar } from "./stars";
import type { Vec3 } from "#/components/apps/nearby/space";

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
/** Two fingers down and one lifted within this long (ms), neither having moved, are a tap. */
const TWO_TAP_MS = 300;
/** How far a finger of two moves, CSS pixels, before the map decides they tilt it or move it. */
const TWO_FINGER_DECIDE = 10;
/**
 * How far two fingers twist, radians, before the map turns with them (about 10°): fingers
 * pinching or sliding never quite keep their angle.
 */
const TWIST_START = 0.17;
/** A flick's speed is measured over the drag's last this many ms. */
const FLICK_WINDOW_MS = 80;
/** A finger still for this long (ms) before it lifted wasn't flicked. */
const FLICK_STILL_MS = 50;
/** The speed a finger lifts at, CSS pixels per ms, past which the map glides on (coast). */
const FLICK_SPEED = 0.3;
/**
 * The fastest a glide starts, CSS pixels per ms of the finger: a hard flick glides about
 * COAST_MAX_SPEED × COAST_MS (390 px) of drag, not screens of it.
 */
const COAST_MAX_SPEED = 1.2;
/** How quickly a glide dies away: its speed falls by a factor e every this many ms. */
const COAST_MS = 325;
/** The speed a glide stops at, CSS pixels per ms at the focus's depth. */
const COAST_STOP = 0.02;

/** A point in CSS pixels. */
interface Point {
  x: number;
  y: number;
}

/**
 * Two fingers on the map. Once one has moved TWO_FINGER_DECIDE, they're taken for a tilt
 * (sliding up or down together, side by side) or a move, for the rest of the press: their
 * middle drags the plane, their spread zooms about it, and their twist turns the camera
 * about it once past TWIST_START.
 */
interface TwoFingers {
  /** The pointers, in the order `angle` is measured from one to the other. */
  ids: [number, number];
  /** Where they came down, client CSS pixels, and when (performance.now()). */
  start: { a: Point; b: Point; time: number };
  kind: "undecided" | "tilt" | "map";
  /** At their last move: their middle on the canvas, how far apart they are, their angle. */
  middle: Point;
  spread: number;
  angle: number;
  /** How far they've twisted, radians, before they turn the camera. */
  twist: number;
  twisting: boolean;
  /** Whether lifting them now would be a two-finger tap. */
  tap: boolean;
}
/** How fast the keys move the focus, in camera distances per second, and with Shift held. */
const KEY_SPEED = 0.8;
const KEY_SPEED_FAST = 2.4;
/** How long the cursor shows, ms, after it last moved during the movie. */
const MOVIE_CURSOR_MS = 1500;
/**
 * The cutoff before the Gaia field has one (or without the field): none, so the map's own
 * stars show by their light alone.
 */
const NO_CUT = 99;
/** Field stars found under the cursor kept at once, for their rings and names. */
const FIELD_STARS_KEPT = 64;
/** How long the cursor rests on a field star, ms, before its name is fetched. */
const NAME_DWELL_MS = 250;
/** Keys that don't stop the movie: full screen, and keys pressed only with others. */
const MOVIE_KEEPS = new Set(["f", "shift", "control", "alt", "meta"]);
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
 * Finds stars in the Gaia field for a search (GaiaView, find), once the map has started its
 * field. Each waits for the field's index; where there's no field to draw (none served, or no
 * WebGL2), `sample` gives null and `find` nothing.
 */
export interface FieldLocator {
  /** Which stars the field's octree holds: its release, reach and cut. */
  sample: () => Promise<FieldSample | null>;
  /**
   * A star by its source_id (the octree's release), near where the octree placed it
   * (field/place.ts), as a pick: null when the field doesn't hold it there.
   */
  find: (sourceId: bigint, near: Vec3, absG: number | null) => Promise<FieldPick | null>;
}

/**
 * The 3D map, filling its Viewport and centered in it, the panels floating over it. Its
 * camera orbits a focus point (camera.ts) the reader moves anywhere:
 * - with a mouse, drag to turn; right-drag up and down to raise and lower the focus (as E and
 *   Q); Shift-drag to drag the galactic plane, as a finger does;
 * - on a touch screen, as a phone's map: one finger drags the plane, the point touched
 *   staying under it, and a flick glides on; two pinch to zoom about them, twist to turn
 *   and slide up or down together to tilt; a two-finger tap zooms out;
 * - scrolling, the buttons or + and − to zoom about the middle of the view;
 * - W A S D move along the galactic plane, Q and E down and up, Shift faster; the arrow keys
 *   turn;
 * - click a star to pick it; double-click (double-tap) it, or press Enter with it picked, to
 *   fly there; double-click (double-tap) empty space to zoom in on it;
 * - the Milky Way button flies out to the whole Galaxy, and back;
 * - H, or its button, hides the interface: the map draws the stars and the sky alone. A
 *   tap or click, Escape or H again brings it back; dragging and the keys still move;
 * - M, or its button, plays the movie (movie.ts): the camera tours the Gaia field on its own,
 *   kiloparsecs around the Sun, the interface hidden and the cursor too once still. Any key
 *   but F, a press or a scroll stops it where it is.
 * It turns slowly on its own until touched, unless the reader prefers reduced motion. A new
 * `resetKey` (a new center or radius) starts the camera over.
 *
 * Three canvases share the camera, back to front:
 * - the Milky Way (galaxy/): the real sky around the neighborhood, the model Galaxy beyond;
 * - the stars, on the GPU (starlayer/), every one in a few calls, picked on the GPU too;
 * - the rings, names and measurement, on a 2D canvas (map.ts, drawMap), which takes the input.
 *   Where WebGL2 can't draw the stars, it draws them too.
 */
export function StarMap({
  scene,
  resetKey,
  onPick,
  onSettle,
  goTo,
  movie = false,
  onMovie,
  label,
  field,
  onFieldStatus,
  locator,
  perf = false,
  credit = true,
}: {
  scene: Scene;
  resetKey: string;
  /** A star's key, or null for empty space; for a Gaia field star, the star (field/pick.ts). */
  onPick: (key: string | null, field: FieldPick | null) => void;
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
  /** The movie plays (movie.ts): the camera tours the stars on its own, the interface hidden. */
  movie?: boolean;
  /** Asks for the movie to play or stop: its button, M, or any input while it plays. */
  onMovie?: (on: boolean) => void;
  /** What the map shows, for screen readers. */
  label: string;
  /** The Gaia field to draw around the map's own stars (field/), or none. */
  field?: FieldSpec | null;
  /** How the field is doing, every half second or so while it changes. */
  onFieldStatus?: (status: FieldStatus) => void;
  /** Set to find stars in the field for a search, while the map is up. */
  locator?: RefObject<FieldLocator | null>;
  /** Show what drawing costs over the map: frame times and the field's budget (PerfReadout). */
  perf?: boolean;
  /** Credit the sky behind in the corner: false where the interface over the map does. */
  credit?: boolean;
}) {
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  const fieldRef = useRef(field);
  fieldRef.current = field;
  const onFieldStatusRef = useRef(onFieldStatus);
  onFieldStatusRef.current = onFieldStatus;
  const onMovieRef = useRef(onMovie);
  onMovieRef.current = onMovie;
  const perfRef = useRef(perf);
  perfRef.current = perf;
  const perfReadings = usePerfStore();
  const viewport = useViewport();
  /** The interface is hidden (Viewport's `bare`): the map draws the stars and sky alone. */
  const bareRef = useRef(viewport.bare);
  bareRef.current = viewport.bare;
  const setBareRef = useRef(viewport.setBare);
  setBareRef.current = viewport.setBare;
  /** What the inspector leaves free, where the landmarks are named (map.ts). */
  const insetsRef = useRef(viewport.insets);
  insetsRef.current = viewport.insets;
  /** The movie under way, and how far into it, seconds: it advances only while drawn. */
  const playing = useRef<{ movie: ReturnType<typeof playMovie>; time: number } | null>(null);
  /** Whether the interface was hidden before the movie, to leave it so after. */
  const bareBeforeMovie = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const galaxyRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);
  /** The key of the star under a point on the map, CSS pixels from its top left, if any. */
  const pickAt = useRef<(x: number, y: number) => string | null>(() => null);
  const view = useRef<View>({ width: 0, height: 0 });
  const camera = useRef<Camera>(initialCamera(scene.radiusPc));
  /** A flight under way, and when it started (performance.now()). */
  const flight = useRef<{ path: Flight; start: number } | null>(null);
  /**
   * A flicked finger's glide: the focus's speed along the plane (parsecs per ms), slowing by
   * COAST_MS, when last moved (performance.now()), and the speed it stops at.
   */
  const coast = useRef<{ velocity: [number, number]; at: number; stop: number } | null>(null);
  /** The keys held that move the focus, and whether Shift is held with them. */
  const held = useRef(new Set<string>());
  const fast = useRef(false);
  const sceneRef = useRef(scene);
  /** What the names remember between frames, to fade in and out (labels.ts). */
  const labels = useRef(labelState());
  const hovered = useRef<string | null>(null);
  /** The Gaia field's loader, once the field has started. */
  const loaderRef = useRef<FieldLoader | null>(null);
  /** Searches waiting for the field to start: given its loader, or null where there's none. */
  const loaderWaiters = useRef<((loader: FieldLoader | null) => void)[]>([]);
  /**
   * Field stars found under the cursor lately (field/pick.ts), for the hovered one's ring and
   * name, and a flight to one. `named` once its Gaia DR3 id has been asked for.
   */
  const fieldStars = useRef(
    new Map<string, { star: FieldStar; mapStar: MapStar; named: boolean }>(),
  );
  const nameTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(nameTimer.current), []);
  const redraw = useRef<() => void>(() => {});
  const stopTurning = useRef<() => void>(() => {});
  /** Whether the camera is out at the Galaxy, which turns the Milky Way button around. */
  const [atGalaxy, setAtGalaxy] = useState(false);
  const atGalaxyRef = useRef(false);

  sceneRef.current = scene;
  // A new pick, measurement or set of stars: draw it.
  useEffect(() => redraw.current(), [scene]);

  // The interface hidden or shown: draw the map with or without its own (no hover ring left).
  useEffect(() => {
    if (viewport.bare) hovered.current = null;
    redraw.current();
  }, [viewport.bare]);

  // The inspector slid away or back: name the landmarks it uncovers, or no longer.
  useEffect(() => redraw.current(), [viewport.insets]);

  // The movie: start it from wherever the camera is, with the interface hidden and the map
  // focused (so a key stops it); stop it where it is, the interface as it was before.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (movie) {
      bareBeforeMovie.current = bareRef.current;
      flight.current = null;
      stopTurning.current();
      held.current.clear();
      hovered.current = null;
      const seed = Math.floor(Math.random() * 2 ** 31);
      coast.current = null;
      // What it tours is asked again for each shot: the field's places come with its index,
      // and some landmarks once the field has found them.
      const setOf = () => movieSetOf(sceneRef.current, loaderRef.current?.populated() ?? null);
      playing.current = { movie: playMovie(setOf, camera.current, seed), time: 0 };
      setBareRef.current(true);
      if (canvas) {
        canvas.focus({ preventScroll: true });
        canvas.style.cursor = "none";
      }
      redraw.current();
    } else if (playing.current) {
      playing.current = null;
      setBareRef.current(bareBeforeMovie.current);
      if (canvas) canvas.style.cursor = "";
      redraw.current();
    }
  }, [movie]);

  // While it plays, any key but F (and modifiers pressed alone) stops it, wherever focus is.
  // Not the M that started it: React can add this listener while that key is still on its
  // way to the window.
  useEffect(() => {
    if (!movie) return;
    const started = performance.now();
    const onKey = (event: KeyboardEvent) => {
      if (event.timeStamp <= started) return;
      if (!MOVIE_KEEPS.has(event.key.toLowerCase())) onMovieRef.current?.(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [movie]);

  /** During the movie the cursor shows while it moves, and hides once still. */
  const cursorTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(cursorTimer.current), []);
  function showCursorAWhile(canvas: HTMLCanvasElement) {
    canvas.style.cursor = "default";
    window.clearTimeout(cursorTimer.current);
    cursorTimer.current = window.setTimeout(() => {
      if (playing.current) canvas.style.cursor = "none";
    }, MOVIE_CURSOR_MS);
  }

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
    coast.current = null;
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
          field?.stop();
          field = null;
          loaderRef.current = null;
          request();
        })
      : null;

    // The Gaia field (field/loader.ts), on the star layer's GPU, once a field is asked for.
    // Without WebGL2 there's no field: the 2D canvas draws the map's own stars only.
    let field: FieldLoader | null = null;
    let fieldHidden: FieldHidden | null | undefined;
    let statusAt = 0;
    let statusSent = "";
    // How fast frames come (field/budget.ts): the gap before this frame, when a fair measure,
    // and whether a frame is being drawn (a frame asked for from within one comes straight
    // after it). The governor moves the field's budget by them, on a touch screen.
    const pace = new FramePace();
    let inFrame = false;
    let frameGap: number | null = null;
    let plan: BudgetPlan | null = null;
    let governor: BudgetGovernor | null = null;
    let perfAt = 0;
    /** Answers the searches waiting for the field (locator). */
    const answerWaiters = (loader: FieldLoader | null) => {
      for (const resolve of loaderWaiters.current.splice(0)) resolve(loader);
    };
    const fieldFrame = (now: number) => {
      const spec = fieldRef.current;
      const layer = stars;
      if (!spec || !layer) {
        answerWaiters(null);
        return null;
      }
      if (!field) {
        plan ??= deviceBudgetPlan(spec.budget ?? null);
        governor ??= new BudgetGovernor(plan.ladder);
        field = new FieldLoader({
          base: spec.base,
          gpu: { upload: layer.uploadField, free: layer.freeField },
          onChange: () => request(),
          log: spec.log,
          budget: governor.budget,
        });
        loaderRef.current = field;
        void field.start();
      }
      answerWaiters(field);
      if (spec.hidden !== fieldHidden) {
        fieldHidden = spec.hidden;
        field.setHidden(spec.hidden);
      }
      const frame = field.frame(
        fieldEye(camera.current, view.current, sceneRef.current),
        camera.current.distance,
        now,
      );
      const gap = frameGap;
      frameGap = null;
      const budget = governor?.observe({
        now,
        gap,
        drawn: frame.stars,
        uploaded: frame.uploaded,
        target: pace.target,
      });
      if (budget) {
        field.setBudget(budget);
        request();
      }
      if (perfRef.current && plan && now - perfAt > 500) {
        perfAt = now;
        const screen = window.devicePixelRatio || 1;
        perfReadings.set({
          now,
          gaps: pace.recentGaps,
          target: pace.target,
          interval: pace.interval,
          budget: field.budget,
          plan,
          last: governor?.last ?? null,
          drawn: frame.stars,
          cut: frame.cut,
          held: field.held,
          ratio: { screen, drawn: Math.min(screen, 2) },
        });
      }
      const status = field.status();
      const said = `${status.state}:${status.drawn}:${status.nodes}:${status.inFlight}`;
      if (said !== statusSent && (now - statusAt > 500 || status.state !== "ready")) {
        statusSent = said;
        statusAt = now;
        onFieldStatusRef.current?.(status);
      }
      return frame;
    };
    // The scene's own stars, as one more node of field records (OWN_NODE), so they're drawn
    // and picked as every other star is. `ownIndex` gives each record's star in the scene.
    let uploaded: readonly MapStar[] | null = null;
    let ownIndex: number[] = [];
    const upload = () => {
      const own = sceneRef.current.stars;
      if (!stars || uploaded === own) return;
      uploaded = own;
      const records = ownRecords(own);
      ownIndex = records.index;
      if (records.count) stars.uploadField(OWN_NODE, records.bytes, records.count);
      else stars.freeField(OWN_NODE);
    };
    // The stars as last drawn, for picking what's on screen.
    let fieldPass: FieldPass | null = null;
    pickAt.current = (x, y) => {
      const scene = sceneRef.current;
      if (!stars) return pick(camera.current, view.current, scene, x, y);
      const hit = stars.pick(view.current, x, y, fieldPass);
      if (!hit) return null;
      if (hit.node === OWN_NODE) return scene.stars[ownIndex[hit.index]]?.key ?? null;
      const nodeKey = field?.nodeKey(hit.node);
      if (!nodeKey) return null;
      const key = fieldKey(nodeKey, hit.index);
      if (!fieldStars.current.has(key)) {
        const star: FieldStar = {
          key,
          node: hit.node,
          index: hit.index,
          record: readRecord(hit.record),
        };
        fieldStars.current.set(key, { star, mapStar: fieldMapStar(star, ""), named: false });
        // Only the last few hovered: they're kept for their rings and names.
        if (fieldStars.current.size > FIELD_STARS_KEPT) {
          fieldStars.current.delete(fieldStars.current.keys().next().value!);
        }
      }
      return key;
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
        if (flight.current || playing.current) return;
        if (scales(now, sceneRef.current).stars < 0.5) return;
        onSettleRef.current?.([...now.focus], now.distance);
      }, SETTLE_MS);
    };

    const draw = () => {
      watchSettle();
      const current = withFieldStars({
        ...sceneRef.current,
        hovered: hovered.current,
        bare: bareRef.current,
      });
      // How much of the field shows, for the zoom: the Milky Way behind stays as quiet.
      const shown = fieldShown(camera.current, current, loaderRef.current?.reach ?? null);
      const withField = !!fieldRef.current && (loaderRef.current?.available ?? true);
      galaxy?.draw(galaxyView(camera.current, view.current, current, withField ? shown : null));
      const gaia = fieldFrame(performance.now());
      if (stars) {
        upload();
        // The field's nodes and the map's own, fading out at the field's cutoff once it has
        // one, so a star of either is drawn the same.
        const draws = [
          ...(gaia?.draws ?? []),
          ...(ownIndex.length ? [{ id: OWN_NODE, count: ownIndex.length, alpha: 1 }] : []),
        ];
        const cut = gaia && Number.isFinite(gaia.cut) ? gaia.cut : NO_CUT;
        fieldPass = draws.length
          ? { view: fieldView(camera.current, view.current, current, cut, shown), draws }
          : null;
        stars.draw(view.current, fieldPass);
      }
      // Until the field's stars have faded in and its cutoff has settled, draw again.
      if (gaia?.busy) request();
      const animating = drawMap(ctx, view.current, camera.current, current, {
        gpuStars: stars !== null,
        labels: labels.current,
        now: performance.now(),
        points: shown,
        free: insetsRef.current,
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
      inFrame = true;
      frameGap = pace.frame(now);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      let again = false;
      const f = flight.current;
      const show = playing.current;
      if (show && visible) {
        // The movie, which time moves only while it's drawn, so it waits off screen.
        show.time += dt;
        camera.current = show.movie.at(show.time);
        again = true;
      } else if (f && visible) {
        const t = Math.min(1, Math.max(0, (now - f.start) / f.path.duration));
        camera.current = f.path.at(t);
        if (t < 1) again = true;
        else flight.current = null;
      } else if (visible) {
        const glide = coast.current;
        if (glide) {
          const ms = Math.min(100, Math.max(0, now - glide.at));
          glide.at = now;
          // The distance the slowing speed covers in that time, exactly.
          const decay = Math.exp(-ms / COAST_MS);
          const covered = COAST_MS * (1 - decay);
          const [vx, vy] = glide.velocity;
          const f = camera.current.focus;
          camera.current = {
            ...camera.current,
            focus: [f[0] + vx * covered, f[1] + vy * covered, f[2]],
          };
          glide.velocity = [vx * decay, vy * decay];
          if (Math.hypot(vx, vy) * decay < glide.stop) coast.current = null;
          else again = true;
        }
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
      if (again) request();
      else last = 0;
      // A name still fading wants frames of its own, though nothing else moves.
      if (draw()) request();
      inFrame = false;
    };
    const request = () => {
      if (raf) return;
      pace.requested(performance.now(), inFrame);
      raf = requestAnimationFrame(frame);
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
      field?.stop();
      loaderRef.current = null;
      answerWaiters(null);
      stars?.stop();
      pickAt.current = () => null;
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      redraw.current = () => {};
    };
  }, []);

  // --- Field stars ------------------------------------------------------------------------

  /** The scene with the hovered field star in it, which the map rings and names (map.ts). */
  function withFieldStars(scene: Scene): Scene {
    const key = scene.hovered;
    const entry = isFieldKey(key) ? fieldStars.current.get(key) : undefined;
    if (!entry || scene.extra?.some((s) => s.key === key)) return scene;
    return { ...scene, extra: [...(scene.extra ?? []), entry.mapStar] };
  }

  /** A star of the scene, or a field star found under the cursor, by key. */
  function starOf(key: string | null) {
    if (!key) return undefined;
    return findStar(sceneRef.current, key) ?? fieldStars.current.get(key)?.mapStar;
  }

  /**
   * Names a hovered field star by its Gaia id, once the cursor has rested on it: its
   * node's ids are a fetch (field/loader.ts, sourceId), not worth making for every star the
   * cursor passes over.
   */
  function nameSoon(key: string | null) {
    window.clearTimeout(nameTimer.current);
    const entry = isFieldKey(key) ? fieldStars.current.get(key) : undefined;
    if (!entry || entry.named) return;
    nameTimer.current = window.setTimeout(() => {
      const loader = loaderRef.current;
      if (hovered.current !== key || !loader || entry.named) return;
      entry.named = true;
      loader
        .sourceId(entry.star.node, entry.star.index)
        .then((id) => {
          entry.mapStar = fieldMapStar(entry.star, `${loader.release ?? "Gaia DR3"} ${id}`);
          redraw.current();
        })
        .catch((error: unknown) => {
          entry.named = false;
          console.warn("A Gaia field star's id didn't load:", error);
        });
    }, NAME_DWELL_MS);
  }

  /** A field star clicked: the star, and its Gaia id to come. */
  function fieldPickOf(key: string | null): FieldPick | null {
    const entry = isFieldKey(key) ? fieldStars.current.get(key) : undefined;
    const loader = loaderRef.current;
    if (!entry || !loader) return null;
    // A field star is only drawn, so only picked, once the index has loaded.
    const release = loader.release ?? "Gaia DR3";
    const sourceId = loader.sourceId(entry.star.node, entry.star.index);
    // The map names it too, as its hover would.
    if (!entry.named) {
      entry.named = true;
      sourceId
        .then((id) => {
          entry.mapStar = fieldMapStar(entry.star, `${release} ${id}`);
          redraw.current();
        })
        .catch(() => {
          entry.named = false;
        });
    }
    return { star: entry.star, release, sourceId };
  }

  // Searches find stars in the field through the loader, once the map has started it.
  useEffect(() => {
    if (!locator) return;
    const loaderSoon = () =>
      loaderRef.current
        ? Promise.resolve(loaderRef.current)
        : new Promise<FieldLoader | null>((resolve) => {
            loaderWaiters.current.push(resolve);
            redraw.current();
          });
    locator.current = {
      sample: async () => (await loaderSoon())?.sample() ?? null,
      find: async (sourceId, near, absG) => {
        const loader = await loaderSoon();
        const found = await loader?.find(sourceId, near, absG);
        const key = found && loader?.nodeKey(found.node);
        if (!loader || !found || !key) return null;
        const release = loader.release ?? "Gaia DR3";
        const star: FieldStar = { key: fieldKey(key, found.index), ...found };
        return { star, release, sourceId: Promise.resolve(sourceId) };
      },
    };
    return () => {
      locator.current = null;
    };
  }, [locator]);

  // --- Camera -----------------------------------------------------------------------------

  /** Takes the camera from here: ends a flight and the slow turn, and draws. */
  function steer(next: Camera) {
    flight.current = null;
    coast.current = null;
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
    coast.current = null;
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
    const star = starOf(key);
    if (star) flyTo(starCamera(camera.current, star.position, sceneRef.current.radiusPc));
  }

  /** A double tap or click: flies to the star there, or zooms in twice on empty space. */
  function flyToOrZoom(key: string | null, x: number, y: number) {
    if (starOf(key)) flyToStar(key);
    else
      flyTo(
        zoomOnPlane(camera.current, view.current, x, y, 0.5, zoomLimits(sceneRef.current.radiusPc)),
      );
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
  //
  // A mouse turns the camera as a 3D viewer's does. A finger moves it as a phone's map does:
  // one drags the galactic plane, two pinch to zoom, twist to turn and slide up or down
  // together to tilt (TwoFingers). A flick glides on (coast).

  /** Where each pointer pressing on the map is, client CSS pixels. */
  const pointers = useRef(new Map<number, Point>());
  /**
   * A press under way: how far it has moved; whether it turns the camera (a mouse drag), pans
   * it (a finger, or Shift-drag) or lifts and lowers its focus (right-drag); and two fingers.
   */
  const gesture = useRef({
    travel: 0,
    mode: "turn" as "turn" | "pan" | "lift",
    /** Where a pan drags the plane on from, canvas CSS pixels: the press, then each move. */
    from: { x: 0, y: 0 } as Point,
    /** A pan's latest moves, for the speed of a flick (FLICK_WINDOW_MS). */
    trail: [] as { time: number; at: Point; focus: Vec3 }[],
    two: null as TwoFingers | null,
    /**
     * What a click ends in, rather than a pick: stopping the movie (done on the press), or
     * bringing back the hidden interface.
     */
    instead: null as "stopped" | "interface" | null,
  });
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  /** The last press's pointer type: a double tap fires the mouse's dblclick too, in places. */
  const lastPointer = useRef("mouse");

  function local(point: Point) {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: point.x - box.left, y: point.y - box.top };
  }

  /** Two fingers' middle (canvas CSS pixels), how far apart they are, and their angle. */
  function fingersOf(a: Point, b: Point) {
    return {
      middle: local({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      spread: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    // A third finger changes nothing.
    if (pointers.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, at);
    lastPointer.current = event.pointerType;
    flight.current = null;
    coast.current = null;
    stopTurning.current();
    const g = gesture.current;
    if (pointers.current.size === 1) {
      g.travel = 0;
      g.from = local(at);
      g.trail = [];
      g.two = null;
      g.instead = playing.current ? "stopped" : bareRef.current ? "interface" : null;
      if (playing.current) onMovieRef.current?.(false);
      g.mode =
        event.pointerType !== "mouse"
          ? "pan"
          : event.button === 2
            ? "lift"
            : event.shiftKey
              ? "pan"
              : "turn";
      if (event.button === 2) event.currentTarget.style.cursor = "ns-resize";
    }
    if (pointers.current.size === 2) {
      const ids = [...pointers.current.keys()] as [number, number];
      const [a, b] = ids.map((id) => ({ ...pointers.current.get(id)! }));
      g.two = {
        ids,
        start: { a, b, time: performance.now() },
        kind: "undecided",
        ...fingersOf(a, b),
        twist: 0,
        twisting: false,
        // Two fingers tapping together zoom out, unless the first had already dragged.
        tap: g.travel <= CLICK_SLOP,
      };
      g.travel = Infinity; // two fingers never end in a click
    }
  }

  /**
   * Whether two fingers slide up or down together, side by side, from where they started:
   * a tilt, rather than a pinch, twist or pan.
   */
  function tilts(start: { a: Point; b: Point }, a: Point, b: Point) {
    const da = { x: a.x - start.a.x, y: a.y - start.a.y };
    const db = { x: b.x - start.b.x, y: b.y - start.b.y };
    const upright = (d: Point) =>
      Math.abs(d.y) >= TWO_FINGER_DECIDE / 2 && Math.abs(d.y) > 2 * Math.abs(d.x);
    const sideBySide = Math.abs(start.b.y - start.a.y) < Math.abs(start.b.x - start.a.x);
    return upright(da) && upright(db) && Math.sign(da.y) === Math.sign(db.y) && sideBySide;
  }

  /** Two fingers moved: tilt the camera, or move, zoom and turn it with them. */
  function moveTwo(two: TwoFingers) {
    const a = pointers.current.get(two.ids[0]);
    const b = pointers.current.get(two.ids[1]);
    if (!a || !b) return;
    const moved = Math.max(
      Math.hypot(a.x - two.start.a.x, a.y - two.start.a.y),
      Math.hypot(b.x - two.start.b.x, b.y - two.start.b.y),
    );
    if (moved > CLICK_SLOP) two.tap = false;
    if (two.kind === "undecided") {
      if (moved < TWO_FINGER_DECIDE) return;
      two.kind = tilts(two.start, a, b) ? "tilt" : "map";
      // Take the motion from where the fingers came down, so they keep what they touched.
      Object.assign(two, fingersOf(two.start.a, two.start.b));
    }
    const now = fingersOf(a, b);
    if (two.kind === "tilt") {
      turn(0, now.middle.y - two.middle.y);
    } else {
      const limits = zoomLimits(sceneRef.current.radiusPc);
      let next = dragPlane(camera.current, view.current, two.middle, now.middle);
      if (two.spread > 0 && now.spread > 0) {
        next = zoomOnPlane(
          next,
          view.current,
          now.middle.x,
          now.middle.y,
          two.spread / now.spread,
          limits,
        );
      }
      // The turn since the last move, the short way round.
      const delta = ((now.angle - two.angle + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      if (two.twisting) {
        // Seen from below the plane, turning it clockwise on screen is the other way round.
        const angle = next.pitch < 0 ? -delta : delta;
        next = twistAbout(next, pivotAt(next, view.current, now.middle.x, now.middle.y), angle);
      } else {
        two.twist += delta;
        two.twisting = Math.abs(two.twist) > TWIST_START;
      }
      steer(next);
    }
    Object.assign(two, now);
  }

  /** A finger lifted while dragging the plane: glide on if it was flicked (coast). */
  function flick() {
    const now = performance.now();
    const trail = gesture.current.trail.filter((s) => now - s.time <= FLICK_WINDOW_MS);
    if (trail.length < 2) return;
    const first = trail[0];
    const last = trail[trail.length - 1];
    const ms = last.time - first.time;
    // A finger that stopped before lifting doesn't throw the map.
    if (ms <= 0 || now - last.time > FLICK_STILL_MS) return;
    const speed = Math.hypot(last.at.x - first.at.x, last.at.y - first.at.y) / ms;
    if (speed < FLICK_SPEED) return;
    const focal = frameOf(camera.current, view.current).focal;
    const k = Math.min(1, COAST_MAX_SPEED / speed) / ms;
    coast.current = {
      velocity: [(last.focus[0] - first.focus[0]) * k, (last.focus[1] - first.focus[1]) * k],
      at: now,
      stop: (COAST_STOP * camera.current.distance) / focal,
    };
    redraw.current();
  }

  /** Where the mouse hovers, picked once per frame however often it moves (a pick draws every star). */
  const hoverAt = useRef<{ x: number; y: number } | null>(null);
  const hoverFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(hoverFrame.current), []);

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) {
      // Hovering with a mouse: ring the star under it; with the interface hidden, nothing,
      // and during the movie, show the cursor a while.
      if (event.pointerType !== "mouse") return;
      if (playing.current) showCursorAWhile(event.currentTarget);
      if (bareRef.current) return;
      hoverAt.current = local({ x: event.clientX, y: event.clientY });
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
            nameSoon(key);
            redraw.current();
          }
        });
      }
      return;
    }
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    const at = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, at);
    const g = gesture.current;
    if (g.two) {
      moveTwo(g.two);
      return;
    }
    g.travel += Math.hypot(dx, dy);
    if (g.travel <= CLICK_SLOP) return;
    // Lifting takes only the drag's up and down: up raises the focus, as E; down, as Q.
    if (g.mode === "lift") steer(liftBy(camera.current, view.current, dy));
    else if (g.mode === "pan") {
      // From where the press began, so the point first touched stays under the finger.
      const to = local(at);
      steer(dragPlane(camera.current, view.current, g.from, to));
      g.from = to;
      const time = performance.now();
      g.trail.push({ time, at: to, focus: [...camera.current.focus] });
      while (g.trail.length > 2 && time - g.trail[0].time > FLICK_WINDOW_MS) g.trail.shift();
    } else turn(dx, dy);
  }

  /** One of two fingers lifted, or lost: the other drags on from where it is, if still down. */
  function dropSecond() {
    const g = gesture.current;
    g.two = null;
    g.trail = [];
    const [rest] = pointers.current.values();
    if (rest) g.from = local(rest);
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    const was = pointers.current.size;
    pointers.current.delete(event.pointerId);
    if (event.button === 2) event.currentTarget.style.cursor = hovered.current ? "pointer" : "grab";
    const g = gesture.current;
    if (was === 2) {
      const two = g.two;
      dropSecond();
      // Two fingers tapped together: zoom out about them.
      if (two?.tap && g.instead !== "stopped" && performance.now() - two.start.time < TWO_TAP_MS) {
        const limits = zoomLimits(sceneRef.current.radiusPc);
        flyTo(zoomOnPlane(camera.current, view.current, two.middle.x, two.middle.y, 2, limits));
      }
      return;
    }
    if (was !== 1 || event.button === 2) return;
    if (g.travel > CLICK_SLOP) {
      if (g.mode === "pan" && event.pointerType !== "mouse") flick();
      return;
    }
    // A click that stopped the movie does only that; one with the interface hidden brings
    // it back, as a tap on a video shows its controls.
    if (g.instead === "stopped") return;
    if (g.instead === "interface") {
      setBareRef.current(false);
      return;
    }
    const { x, y } = local({ x: event.clientX, y: event.clientY });
    const key = pickAt.current(x, y);
    // A second tap soon after the first, near it, flies to the star, or zooms in on empty
    // space (a mouse double-clicks).
    if (event.pointerType !== "mouse") {
      const now = performance.now();
      const tap = lastTap.current;
      if (
        tap &&
        now - tap.time < DOUBLE_TAP_MS &&
        Math.hypot(x - tap.x, y - tap.y) < DOUBLE_TAP_SLOP
      ) {
        lastTap.current = null;
        flyToOrZoom(key, x, y);
      } else {
        lastTap.current = { time: now, x, y };
      }
    }
    onPick(key, fieldPickOf(key));
  }

  function onPointerCancel(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    // What's left of the press never ends in a tap, nor glides on.
    gesture.current.travel = Infinity;
    dropSecond();
  }

  function onPointerLeave() {
    hoverAt.current = null;
    if (hovered.current) {
      hovered.current = null;
      redraw.current();
    }
  }

  function onDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    // A double tap is handled on its own taps (onPointerUp), and some browsers send it here
    // too: it would zoom twice.
    if (lastPointer.current !== "mouse") return;
    const { x, y } = local({ x: event.clientX, y: event.clientY });
    flyToOrZoom(pickAt.current(x, y), x, y);
  }

  // A scroll over the map zooms it at once, and never moves the page: the pointer is in the
  // app. It zooms about the middle of the view, the focus, wherever the cursor is: steadier
  // than toward the cursor. It also takes the focus, so the keys fly from then on.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      focusVisual(canvas);
      // A scroll stops the movie, and zooms from where it stopped.
      if (playing.current) onMovieRef.current?.(false);
      zoom(Math.exp(wheelPixels(event, canvas.clientHeight) * 0.002));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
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
      case "m":
      case "M":
        // Plays the movie; while it plays, any key stops it (the effect above), M too.
        if (!playing.current) onMovie?.(true);
        break;
      case "Escape":
        // A hidden interface comes back first. Browsers usually leave native fullscreen on
        // Escape before the page sees it; if one passes it on, leave it here. Only outside
        // fullscreen does Escape clear a pick.
        if (bareRef.current) setBareRef.current(false);
        else if (!viewport.exitFullscreen()) onPick(null, null);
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
        // No focus ring: the map is the page's one visual, so a ring around the whole frame
        // only distracts (the user's call, 2026-12-07).
        className="absolute inset-0 block size-full cursor-grab touch-none outline-none active:cursor-grabbing"
      />
      <ViewportControls>
        {/* Each button names itself (data-control) and carries its word (data-label), hidden
            unless the interface that holds the row shows it (GaiaInterface's dock). */}
        <ViewportButton data-control="zoom" aria-label="Zoom out" onClick={() => zoom(1.3)}>
          <MinusIcon />
        </ViewportButton>
        <ViewportButton data-control="zoom" aria-label="Zoom in" onClick={() => zoom(1 / 1.3)}>
          <PlusIcon />
        </ViewportButton>
        <span data-control="divider" aria-hidden="true" className="hidden" />
        <ViewportButton
          data-control="galaxy"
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
          <span data-label className="hidden">
            {atGalaxy ? "Neighborhood" : "Milky Way"}
          </span>
        </ViewportButton>
        {onMovie && (
          <ViewportButton
            data-control="tour"
            aria-label="Tour the Galaxy's stars"
            title="Tour (M): the camera flies among the Galaxy's stars on its own. Any key or click stops it."
            aria-pressed={movie}
            onClick={() => onMovie(!movie)}
          >
            <ClapperboardIcon />
            <span data-label className="hidden">
              Tour
            </span>
          </ViewportButton>
        )}
        <ViewportButton data-control="reset" aria-label="Reset the view" onClick={reset}>
          <RotateCcwIcon />
          <span data-label className="hidden">
            Reset
          </span>
        </ViewportButton>
        <ViewportButton
          data-control="hide"
          aria-label="Hide the interface"
          title="Hide the interface (H): tap, H or Esc to bring it back"
          onClick={() => {
            viewport.setBare(true);
            // The button goes with the interface: keep the keys working on the map.
            canvasRef.current?.focus({ preventScroll: true });
          }}
        >
          <EyeOffIcon />
          <span data-label className="hidden">
            Hide
          </span>
        </ViewportButton>
      </ViewportControls>
      {perf && <PerfReadout store={perfReadings} />}
      {/* The sky's credit stays on the frame: here, or in the interface (`credit`). */}
      {credit && !viewport.bare && (
        <p className="pointer-events-none absolute right-4 bottom-3 hidden text-right text-2xs text-muted-foreground sm:block">
          Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO · The Galaxy from outside is a model
        </p>
      )}
    </>
  );
}
