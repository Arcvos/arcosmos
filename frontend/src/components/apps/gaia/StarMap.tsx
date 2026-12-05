import { useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "cn";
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
import { OWN_NODE, startStarLayer, type FieldPass, type StarLayer } from "./starlayer/renderer";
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
 * - drag to turn; right-drag up and down to raise and lower the focus (as E and Q);
 *   Shift-drag to pan; on a touch screen, two fingers pan and
 *   pinch to zoom;
 * - Ctrl+scroll (scroll, full screen), the buttons or + and − to zoom about the middle of
 *   the view; a pinch zooms about the fingers;
 * - W A S D move along the galactic plane, Q and E down and up, Shift faster; the arrow keys
 *   turn;
 * - click a star to pick it; double-click (double-tap) it, or press Enter with it picked, to
 *   fly there;
 * - the Milky Way button flies out to the whole Galaxy, and back;
 * - H, or its button, hides the interface: the map draws the stars and the sky alone. A
 *   tap or click, Escape or H again brings it back; dragging and the keys still move;
 * - M, or its button, plays the movie (movie.ts): the camera tours the stars on its own,
 *   the interface hidden and the cursor too once still. Any key but F, a press or a scroll
 *   stops it where it is.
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
  movie = false,
  onMovie,
  label,
  field,
  onFieldStatus,
  locator,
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
}) {
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  const fieldRef = useRef(field);
  fieldRef.current = field;
  const onFieldStatusRef = useRef(onFieldStatus);
  onFieldStatusRef.current = onFieldStatus;
  const onMovieRef = useRef(onMovie);
  onMovieRef.current = onMovie;
  const viewport = useViewport();
  /** The interface is hidden (Viewport's `bare`): the map draws the stars and sky alone. */
  const bareRef = useRef(viewport.bare);
  bareRef.current = viewport.bare;
  const setBareRef = useRef(viewport.setBare);
  setBareRef.current = viewport.setBare;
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
  const fullscreenRef = useRef(viewport.fullscreen);
  fullscreenRef.current = viewport.fullscreen;
  const [hint, setHint] = useState(false);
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
      playing.current = {
        movie: playMovie(movieSetOf(sceneRef.current), camera.current, seed),
        time: 0,
      };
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
        field = new FieldLoader({
          base: spec.base,
          gpu: { upload: layer.uploadField, free: layer.freeField },
          onChange: () => request(),
          log: spec.log,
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
    const star = starOf(key);
    if (star) flyTo(starCamera(camera.current, star.position, sceneRef.current.radiusPc));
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
    /**
     * What a click ends in, rather than a pick: stopping the movie (done on the press), or
     * bringing back the hidden interface.
     */
    instead: null as "stopped" | "interface" | null,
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
      gesture.current.instead = playing.current ? "stopped" : bareRef.current ? "interface" : null;
      if (playing.current) onMovieRef.current?.(false);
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
      // Hovering with a mouse: ring the star under it; with the interface hidden, nothing,
      // and during the movie, show the cursor a while.
      if (event.pointerType !== "mouse") return;
      if (playing.current) showCursorAWhile(event.currentTarget);
      if (bareRef.current) return;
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
            nameSoon(key);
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
    // A click that stopped the movie does only that; one with the interface hidden brings
    // it back, as a tap on a video shows its controls.
    if (gesture.current.instead === "stopped") return;
    if (gesture.current.instead === "interface") {
      setBareRef.current(false);
      return;
    }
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
    onPick(key, fieldPickOf(key));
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
      // A scroll stops the movie, and zooms from where it stopped.
      if (playing.current) onMovieRef.current?.(false);
      if (!event.ctrlKey && !event.metaKey && !fullscreenRef.current) {
        if (bareRef.current) return;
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
        className={cn(
          "absolute inset-0 block size-full cursor-grab touch-none outline-none active:cursor-grabbing",
          // The focus ring is interface too: none while it's hidden.
          !viewport.bare &&
            "focus-visible:ring-2 focus-visible:ring-nebula/60 focus-visible:ring-inset",
        )}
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
        <ViewportButton aria-label="Reset the view" onClick={reset}>
          <RotateCcwIcon />
        </ViewportButton>
        <ViewportButton
          aria-label="Hide the interface"
          title="Hide the interface (H): tap, H or Esc to bring it back"
          onClick={() => {
            viewport.setBare(true);
            // The button goes with the interface: keep the keys working on the map.
            canvasRef.current?.focus({ preventScroll: true });
          }}
        >
          <EyeOffIcon />
        </ViewportButton>
        {onMovie && (
          <ViewportButton
            aria-label="Play the movie"
            title="Movie (M): the camera tours every star on its own. Any key or click stops it."
            aria-pressed={movie}
            onClick={() => onMovie(!movie)}
          >
            <ClapperboardIcon />
          </ViewportButton>
        )}
      </ViewportControls>
      {!viewport.bare && (
        <p className="pointer-events-none absolute right-4 bottom-3 hidden text-right text-[11px] text-muted-foreground/80 sm:block">
          Drag to turn · Shift-drag to pan · {viewport.fullscreen ? "Scroll" : "Ctrl + scroll"} to
          zoom
          <br />W A S D to move · Q E or right-drag for down and up · Double-click a star to fly to
          it
          <br />H hides the interface · M plays a movie of the stars
          <br />
          Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO · The Galaxy from outside is a model
        </p>
      )}
      {hint && !viewport.bare && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-background/80 px-3 py-1.5 text-sm text-foreground/90 backdrop-blur-sm">
          Hold Ctrl (or ⌘) and scroll to zoom
        </p>
      )}
    </>
  );
}
