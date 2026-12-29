// The scale prototype's finale on the screen (finale.ts). Its sequence is drawn by the Gaia
// viewer's own pieces, used as they are: the camera (camera.ts), the Milky Way
// (galaxy/renderer.ts), the field's loader (field/loader.ts) and the star layer
// (starlayer/renderer.ts), with map.ts's views of them. Only the order differs: no input moves
// the camera, and the stars come in in stages. Its last scene hands over to the Gaia viewer's
// map itself (StarMap), in place, to explore.
import { distanceModulusPc } from "@arcosmos/astronomy";
import { cn } from "cn";
import { useEffect, useMemo, useRef, useState } from "react";
import { flight, type Camera, type View } from "#/components/apps/gaia/camera";
import { FIELD_BASE, FieldLoader, type FieldDraw } from "#/components/apps/gaia/field/loader";
import { fieldMapStar, ownRecords } from "#/components/apps/gaia/field/pick";
import type { Galaxy } from "#/components/apps/gaia/galaxy/renderer";
import {
  FIELD_FULL,
  fieldEye,
  fieldShown,
  fieldView,
  galaxyView,
  projector,
  type Scene,
} from "#/components/apps/gaia/map";
import { StarMap } from "#/components/apps/gaia/StarMap";
import { fieldLight } from "#/components/apps/gaia/starlayer/psf";
import { OWN_NODE, startStarLayer } from "#/components/apps/gaia/starlayer/renderer";
import { LY_PER_PC, type Vec3 } from "#/components/apps/nearby/space";
import type { MapStar } from "#/components/apps/gaia/stars";
import { useViewport, ViewportScope } from "#/components/apps/viewport/Viewport";
import type { Insets } from "#/components/apps/viewport/insets";
import { useWide } from "#/components/labs/shell/LabFrame";
import type { Area } from "./chain";
import {
  acrossEnds,
  CENTER_AT,
  driftCoast,
  END,
  galaxyEnd,
  HELD,
  HOME_S,
  homeCamera,
  measureWords,
  openingCamera,
  OUT_S,
  pullBack,
  ramp,
  ringLabelAt,
  ringPoints,
  RINGS_LY,
  SEQUENCE,
  SPACE_WORDS,
  spaceCamera,
  spaceDrift,
  spaceDriftRate,
  splitNear,
  stageAt,
  SUN_AT,
  sunMarkAt,
  swingAt,
  turnAfter,
  turnTo,
  type FinaleStage,
  type FinaleStars,
  type Stage,
} from "./finale";

/** Node ids of the finale's own on the star layers, beside the octree's (about 100,000). */
const NEAR_NODE = 0x40000000;
const OWN_FAR = 0xfffffffe;
const OWN_NEAR = 0xfffffffd;
const FOCUS_STAR = 0xfffffffc;
/** No cutoff: the Sun and the star across the gulf are drawn however faint (StarMap.tsx, NO_CUT). */
const NO_CUT = 99;
/**
 * The least light the star across the gulf is drawn with at first, as a share of a star at
 * the field's exposure (psf.ts, fieldLight): as bright as a star 3 magnitudes brighter.
 * Proxima Centauri, a red dwarf, is a faint red speck at its own. It settles to its own light
 * as the stars around it come in.
 */
const FOCUS_LIGHT = 10 ** (0.4 * 3);

/** How long the Gaia viewer runs under the finale's own drawing before that fades, ms. */
const HANDOFF_MS = 1_500;
/** How long the finale's own drawing takes to fade over the Gaia viewer, and away, ms. */
const FADE_MS = 800;

/** Gaps between the line across the gulf and each star, CSS px: clear of the Sun's glow, and the ring. */
const SUN_GAP = 16;
const STAR_GAP = 13;
const STAR_RING = 9;
/** The Sun's marker's ring, and the gap between it and the line to the center, CSS px. */
const SUN_MARK_RING = 6;
const SUN_MARK_GAP = 9;
/** The center's ring, the ticks at the ends of the line across the disk, and a label's gap from its line, CSS px. */
const CENTER_RING = 5;
const TICK = 6;
const LABEL_GAP = 6;
/** Beyond this far from its focus, pc, a camera is out among the Galaxy: a flight in from there is a long one. */
const FAR_PC = 1_000;

/** What a star picked in the Gaia viewer is called, and how far it is from the Sun. */
export interface FinalePick {
  name: string;
  lightYears: number | null;
  /** Which of the map's own stars it is; none for one of the field's. */
  key?: string;
}

/** Where the camera rests in each: on the two, on the whole Galaxy, or where the Gaia viewer opens. */
type Stop = "near" | "galaxy" | "home";

const stopOf = (stage: FinaleStage): Stop => (stage === "explore" ? "home" : stage);

/**
 * Where the camera is going: the sequence (holding where the first scene ends, `hold`), a
 * flight from what showed as it began (`was`), or at rest. In the sequence, the first scene's
 * camera swings round from `swing` (ms, performance time; -Infinity when it's already round)
 * and drifts on from `drift`, whatever the sequence's own time: holding, it keeps turning.
 */
type Plan =
  | { kind: "sequence"; start: number; hold: boolean; swing: number; drift: number }
  | { kind: "fly"; from: Camera; was: Stage; to: Stop; start: number; seconds: number }
  | { kind: "rest"; at: Stop; camera: Camera; since: number };

/** At home everything is in, and nothing said or measured: the Gaia viewer takes over there. */
const HOME_STAGE: Stage = { ...END, words: END.words.map(() => 0), measured: 0 };

/** Points drawn on each ring around the Sun. */
const RING_POINTS = 120;
/** How long a ring's label takes to give way, or come back, ms; and the room it needs to come back, CSS px. */
const RING_LABEL_EASE_MS = 300;
const RING_LABEL_PAD = 6;

/** A label's box on the drawing, CSS px. */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Whether two boxes overlap, or come within `pad` px of each other. */
function overlaps(a: Box, b: Box, pad = 0) {
  return a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
}

/** What shows at rest at each stop. */
function stageOf(stop: Stop): Stage {
  return stop === "near" ? HELD : stop === "galaxy" ? END : HOME_STAGE;
}

/**
 * What shows `s` seconds into a flight to `to`, `p` of the way there, from what showed as it
 * began. What goes goes at once. Flying out to the whole Galaxy, its words and lines come in
 * as it arrives; flying in to the two, their neighbors fade as it nears them, the rings come
 * in, and the line between them and the first scene's words come back at the end.
 */
function flying(was: Stage, to: Stop, s: number, p: number): Stage {
  const end = stageOf(to);
  const toward = (from: number, target: number, k: number) => from + (target - from) * k;
  const now = ramp(s, 0, 0.6);
  const arrive = to === "galaxy" ? ramp(p, 0.75, 1) : now;
  return {
    enter: toward(was.enter, 1, now),
    backdrop: toward(was.backdrop, 1, now),
    near: toward(was.near, end.near, to === "near" ? ramp(p, 0.5, 0.9) : ramp(p, 0, 0.3)),
    line: toward(was.line, end.line, to === "near" ? ramp(p, 0.85, 1) : now),
    rings: toward(was.rings, end.rings, to === "near" ? ramp(p, 0.6, 1) : now),
    space: toward(was.space, end.space, to === "near" ? ramp(p, 0.85, 1) : now),
    pull: end.pull,
    toCenter: Math.max(was.toCenter, end.toCenter),
    across: Math.max(was.across, end.across),
    // A stop with no lines drawn shows none: they fade out drawn as far as they were.
    measured: toward(was.measured, end.toCenter > 0 ? end.measured : 0, arrive),
    words: was.words.map((w, i) => toward(w, end.words[i], arrive)),
  };
}

/** A star's apparent G from `eye` (heliocentric pc), as the field draws it; Infinity without a G. */
function apparent(star: MapStar, eye: readonly number[]) {
  if (!star.point) return Infinity;
  const d = Math.hypot(
    star.position[0] - eye[0],
    star.position[1] - eye[1],
    star.position[2] - eye[2],
  );
  return star.point.absG + distanceModulusPc(Math.max(d, 1e-6));
}

function areaOf(view: View, insets: Insets): Area {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, view.width - insets.left - insets.right),
    height: Math.max(1, view.height - insets.top - insets.bottom),
  };
}

/**
 * The finale: its sequence over the first two scenes (`stage` "near", then "galaxy"), or the
 * Gaia viewer to explore ("explore"). Arriving at the explore scene, the sequence's camera
 * flies home to where the Gaia viewer opens, and the viewer takes over under it, the
 * sequence's drawing fading away. Going back, the sequence's drawing returns and flies out to
 * the whole Galaxy again, its words and lines shown. `leaving` fades it all away, back to the
 * chain's scenes.
 *
 * In a `lab`, the step's card has the row for the Gaia viewer's buttons, and takes a column off
 * one side, or the lower half of a phone's screen. The viewer's camera looks at the middle of
 * what it's drawn on, so the finale reaches as far past the frame's other side, unseen, and
 * that middle is the middle of what the card leaves. On a phone the card says what the words
 * over the drawing would, where there's no room for both.
 */
export function GaiaFinale({
  stage,
  leaving,
  stars,
  distance,
  words,
  lab = false,
  controls,
  chosen,
  onStep,
  onPick,
}: {
  stage: FinaleStage;
  leaving: boolean;
  stars: FinaleStars;
  /** The distance between the Sun and the star across the gulf, as the line gives it. */
  distance: string;
  /** What the sequence says, a line at a time (finale.ts, finaleWords). */
  words: string[];
  lab?: boolean;
  /** The explore scene's row for the Gaia viewer's buttons (ViewportControls), but in a lab. */
  controls: HTMLElement | null;
  /** Steps through the scenes, from the drawing's keys. */
  onStep: (by: number) => void;
  /** The map's own star picked, by its key: one chosen by name is picked on the map too. */
  chosen: string | null;
  /** A star picked in the Gaia viewer, or none. */
  onPick: (picked: FinalePick | null) => void;
}) {
  const outer = useViewport();
  const wide = useWide();
  const { top, bottom, left, right } = outer.insets;
  const beyond = {
    left: lab ? Math.max(0, right - left) : 0,
    top: lab ? Math.max(0, bottom - top) : 0,
  };
  const insets = { top: top + beyond.top, bottom, left: left + beyond.left, right };
  // The Gaia viewer, once the sequence's camera is home (or at once, opening on it); the
  // sequence's own drawing, unless it has handed over; and whether it's fading over the viewer.
  const [map, setMap] = useState(stage === "explore");
  const [own, setOwn] = useState<{ revisit: boolean } | null>(
    stage !== "explore" ? { revisit: false } : null,
  );
  const [handing, setHanding] = useState(false);
  const ownRef = useRef(own);
  ownRef.current = own;

  useEffect(() => {
    if (stage !== "explore") {
      setMap(false);
      setHanding(false);
      if (!ownRef.current) setOwn({ revisit: true });
    } else if (!ownRef.current) setMap(true);
  }, [stage]);

  // Once the viewer is up under the sequence's drawing, the drawing fades away and stops.
  useEffect(() => {
    if (!map || !own) return;
    const fade = window.setTimeout(() => setHanding(true), HANDOFF_MS);
    const done = window.setTimeout(() => {
      setOwn(null);
      setHanding(false);
    }, HANDOFF_MS + FADE_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(done);
    };
  }, [map, own]);

  return (
    <div
      className={cn(
        "absolute inset-0 transition-opacity duration-700",
        leaving ? "opacity-0" : "opacity-100",
        (leaving || !map) && "pointer-events-none",
      )}
      style={{ left: -beyond.left, top: -beyond.top }}
    >
      <ViewportScope
        value={{
          fullscreen: outer.fullscreen,
          toggleFullscreen: outer.toggleFullscreen,
          exitFullscreen: outer.exitFullscreen,
          insets,
          controls: lab ? outer.controls : controls,
        }}
      >
        {map && <ExploreMap stars={stars} chosen={chosen} onPick={onPick} />}
        {own && (
          <SequenceDrawing
            stage={stage}
            revisit={own.revisit}
            stars={stars}
            distance={distance}
            words={words}
            quiet={lab && !wide}
            faded={handing}
            under={map}
            onHome={() => setMap(true)}
            onStep={onStep}
          />
        )}
      </ViewportScope>
    </div>
  );
}

const lightYears = (s: MapStar) => Math.hypot(...s.position) * LY_PER_PC;

/** One of the map's own stars, as picked. */
export function finalePick(star: MapStar): FinalePick {
  const away = lightYears(star);
  return { name: star.label, lightYears: away > 0 ? away : null, key: star.key };
}

/**
 * The Gaia viewer's map (StarMap), unchanged, around the Sun with the stars the Gaia app draws
 * as its own, to explore. A star picked is ringed and named on the card (FinalePick).
 */
function ExploreMap({
  stars,
  chosen,
  onPick,
}: {
  stars: FinaleStars;
  chosen: string | null;
  onPick: (picked: FinalePick | null) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [extra, setExtra] = useState<MapStar[]>([]);
  const [movie, setMovie] = useState(false);
  const [shown, setShown] = useState(false);
  // Fades in where it opens on its own, as the scene's first.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  // A star chosen by name, from the step's card, is picked as a click on it picks it.
  useEffect(() => {
    if (!chosen) return;
    setExtra([]);
    setSelected(chosen);
  }, [chosen]);
  const field = useMemo(() => ({ base: FIELD_BASE, hidden: stars.hidden }), [stars]);
  const scene = useMemo<Scene>(
    () => ({
      stars: stars.all,
      radiusPc: stars.radiusPc,
      sun: SUN_AT,
      selected,
      hovered: null,
      measure: null,
      extra,
      landmarks: stars.landmarks,
    }),
    [stars, selected, extra],
  );
  return (
    <div
      className={cn(
        "absolute inset-0 bg-black transition-opacity duration-700",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      <StarMap
        scene={scene}
        resetKey="sun"
        label="The stars around the Sun, from the Gaia catalog, to explore"
        onPick={(key, fieldPick) => {
          setSelected(key);
          if (fieldPick) {
            const star = fieldMapStar(fieldPick.star, "");
            setExtra([star]);
            onPick({ name: `A star ${fieldPick.release} measured`, lightYears: lightYears(star) });
            return;
          }
          setExtra([]);
          const own = key ? stars.all.find((s) => s.key === key) : undefined;
          if (!own) return onPick(null);
          onPick(finalePick(own));
        }}
        movie={movie}
        onMovie={setMovie}
        field={field}
      />
    </div>
  );
}

/**
 * The sequence's own drawing: the Milky Way, the Gaia field and the finale's stars on two star
 * layers (the Sun and the star across the gulf on one with no cutoff, so they show however
 * faint), the line between the two, the Sun's marker once it's a point among the Galaxy's
 * stars, and the words. `faded` fades it away over the Gaia viewer (`under`), which takes the
 * input.
 */
function SequenceDrawing({
  stage,
  revisit,
  stars,
  distance,
  words,
  quiet,
  faded,
  under,
  onHome,
  onStep,
}: {
  stage: FinaleStage;
  /** Come back from the explore scene: fly to the scene's stop again, its words shown. */
  revisit: boolean;
  stars: FinaleStars;
  distance: string;
  words: string[];
  /** Leave the words out: a lab's card says them. */
  quiet: boolean;
  faded: boolean;
  under: boolean;
  onHome: () => void;
  onStep: (by: number) => void;
}) {
  const { insets } = useViewport();
  const boxRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLDivElement>(null);
  const galaxyRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLCanvasElement>(null);
  const focusRef = useRef<HTMLCanvasElement>(null);
  const lineRef = useRef<SVGGElement>(null);
  const lineUnder = useRef<SVGPathElement>(null);
  const lineOver = useRef<SVGPathElement>(null);
  const starRing = useRef<SVGCircleElement>(null);
  const sunRing = useRef<SVGCircleElement>(null);
  const distanceEl = useRef<HTMLDivElement>(null);
  const sunName = useRef<HTMLDivElement>(null);
  const starName = useRef<HTMLDivElement>(null);
  const sunMark = useRef<HTMLDivElement>(null);
  const wordEls = useRef<(HTMLParagraphElement | null)[]>([]);
  const spaceEl = useRef<HTMLParagraphElement>(null);
  // The rings around the Sun, on a canvas of their own under the stars, and their labels.
  const ringsRef = useRef<HTMLCanvasElement>(null);
  const ringLabels = useRef<(HTMLDivElement | null)[]>([]);
  // The lines over the whole Galaxy: from the Sun to the center, and across the disk.
  const toCenterEl = useRef<SVGGElement>(null);
  const toCenterUnder = useRef<SVGPathElement>(null);
  const toCenterOver = useRef<SVGPathElement>(null);
  const centerRing = useRef<SVGCircleElement>(null);
  const acrossEl = useRef<SVGGElement>(null);
  const acrossUnder = useRef<SVGPathElement>(null);
  const acrossOver = useRef<SVGPathElement>(null);
  const toCenterLabel = useRef<HTMLDivElement>(null);
  const acrossLabel = useRef<HTMLDivElement>(null);
  const measures = useMemo(() => measureWords(), []);

  // Read by the frame loop, which is set up once.
  const latest = useRef({ stage, insets, onHome });
  latest.current = { stage, insets, onHome };

  // The drawing's keys step through the scenes, as the chain's do: it takes the focus from it.
  useEffect(() => {
    if (document.activeElement instanceof HTMLCanvasElement) {
      boxRef.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    const box = boxRef.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let view: View = { width: 1, height: 1 };
    const rings = ringsRef.current;
    const ringsContext = rings?.getContext("2d") ?? null;
    let ringsScale = 1;
    const measure = () => {
      const rect = box.getBoundingClientRect();
      view = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      if (rings) {
        ringsScale = Math.min(window.devicePixelRatio || 1, 2);
        rings.width = Math.round(view.width * ringsScale);
        rings.height = Math.round(view.height * ringsScale);
      }
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);

    // The map's scene, as map.ts's views of the camera read it: the Sun at the origin.
    const scene: Scene = {
      stars: [],
      radiusPc: stars.radiusPc,
      sun: SUN_AT,
      selected: null,
      hovered: null,
      measure: null,
    };

    let stopped = false;
    let galaxy: Galaxy | null = null;
    import("#/components/apps/gaia/galaxy/renderer")
      .then(({ startGalaxy }) => {
        if (!stopped && galaxyRef.current) galaxy = startGalaxy(galaxyRef.current, () => {});
      })
      .catch((error: unknown) => console.error("Milky Way disabled:", error));

    // The Sun and the star across the gulf on a layer of their own, with no cutoff; every
    // other star on the field's, the neighbors (within NEAR_PC) apart from the rest.
    let fieldLayer = fieldRef.current ? startStarLayer(fieldRef.current, () => lose()) : null;
    let focusLayer = focusRef.current ? startStarLayer(focusRef.current, () => lose()) : null;
    const focus = ownRecords([stars.sun]);
    const across = ownRecords([stars.star]);
    const far = ownRecords(stars.far);
    const near = ownRecords(stars.near);
    focusLayer?.uploadField(OWN_NODE, focus.bytes, focus.count);
    focusLayer?.uploadField(FOCUS_STAR, across.bytes, across.count);
    fieldLayer?.uploadField(OWN_FAR, far.bytes, far.count);
    fieldLayer?.uploadField(OWN_NEAR, near.bytes, near.count);

    // The Gaia field, each node split as it's uploaded: its neighbors in a node of their own.
    const nearCounts = new Map<number, number>();
    let loader: FieldLoader | null = fieldLayer
      ? new FieldLoader({
          base: FIELD_BASE,
          gpu: {
            upload: (id, bytes, count) => {
              const split = splitNear(bytes);
              fieldLayer?.uploadField(id, split.far, count);
              if (split.near) {
                fieldLayer?.uploadField(id + NEAR_NODE, split.near, split.nearCount);
                nearCounts.set(id, split.nearCount);
              } else if (nearCounts.delete(id)) fieldLayer?.freeField(id + NEAR_NODE);
            },
            free: (id) => {
              fieldLayer?.freeField(id);
              if (nearCounts.delete(id)) fieldLayer?.freeField(id + NEAR_NODE);
            },
          },
          onChange: () => {},
        })
      : null;
    loader?.setHidden(stars.hidden);
    void loader?.start();

    function lose() {
      loader?.stop();
      loader = null;
      fieldLayer = null;
      focusLayer = null;
    }

    const opening = () =>
      openingCamera(stars.star.position, view, areaOf(view, latest.current.insets));
    const whole = (from: Camera) => galaxyEnd(from, view, areaOf(view, latest.current.insets));
    const space = (drift: number) =>
      spaceCamera(stars.star.position, view, areaOf(view, latest.current.insets), drift);
    const home = homeCamera(stars.radiusPc);
    const cameraAt = (stop: Stop) =>
      stop === "home" ? home : stop === "galaxy" ? whole(opening()) : space(0);
    /** The first scene's camera at `at` (ms): swinging round from the opening, then drifting on. */
    const nearAt = (p: { swing: number; drift: number }, at: number) => {
      const k = swingAt(SEQUENCE.swing[0] + (at - p.swing) / 1000);
      if (k <= 0) return opening();
      const turned = space(spaceDrift((at - p.drift) / 1000));
      return k >= 1 ? turned : turnTo(opening(), turned, k);
    };
    const flyTo = (to: Stop, from: Camera, was: Stage, now: number): Plan => ({
      kind: "fly",
      from,
      was,
      to,
      start: now,
      seconds: reduced ? 0 : to === "galaxy" || from.distance > FAR_PC ? OUT_S : HOME_S,
    });
    const rest = (at: Stop, now: number): Plan => ({
      kind: "rest",
      at,
      camera: cameraAt(at),
      since: now,
    });
    const start = performance.now();
    const swing = start + SEQUENCE.swing[0] * 1000;
    let planned = latest.current.stage;
    let plan: Plan =
      planned === "explore"
        ? rest("home", start)
        : revisit
          ? flyTo(stopOf(planned), home, HOME_STAGE, start)
          : reduced
            ? rest(stopOf(planned), start)
            : { kind: "sequence", start, hold: planned === "near", swing, drift: swing };
    let camera: Camera = plan.kind === "rest" ? plan.camera : revisit ? home : opening();
    let showing: Stage = plan.kind === "rest" ? stageOf(plan.at) : stageAt(0);

    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { stage: wanted } = latest.current;
      if (wanted !== planned) {
        planned = wanted;
        const t = plan.kind === "sequence" ? (now - plan.start) / 1000 : 0;
        if (wanted === "galaxy" && plan.kind === "sequence" && !reduced) {
          // The second scene carries on from where the first holds (or hasn't got to yet), its
          // camera turning on as it was.
          const begun = t < SEQUENCE.hold ? plan.start : null;
          plan = { ...plan, start: begun ?? now - SEQUENCE.hold * 1000, hold: false };
        } else if (wanted === "galaxy" && plan.kind === "rest" && plan.at === "near" && !reduced) {
          // Or from the first scene's camera at rest, already round and drifting.
          plan = {
            kind: "sequence",
            start: now - SEQUENCE.hold * 1000,
            hold: false,
            swing: -Infinity,
            drift: plan.since,
          };
        } else if (wanted === "near" && plan.kind === "sequence" && t <= SEQUENCE.hold) {
          plan = { ...plan, hold: true };
        } else plan = flyTo(stopOf(wanted), camera, showing, now);
      }

      // Where the camera is, and what shows.
      let shows: Stage;
      if (plan.kind === "sequence") {
        const t = (now - plan.start) / 1000;
        shows = stageAt(plan.hold ? Math.min(t, SEQUENCE.hold) : t);
        if (shows.pull <= 0) camera = nearAt(plan, now);
        else {
          // The pull-back starts wherever the first scene's camera had turned to, its sway
          // dying away as it goes.
          const pulling = plan.start + SEQUENCE.pull[0] * 1000;
          const from = nearAt(plan, pulling);
          const pulled =
            shows.pull < 1
              ? pullBack(from, view, areaOf(view, latest.current.insets)).at(shows.pull)
              : whole(from);
          const rate = spaceDriftRate((pulling - plan.drift) / 1000);
          camera = { ...pulled, yaw: pulled.yaw + driftCoast(t - SEQUENCE.pull[0], rate) };
        }
        // The camera turns once both lines are drawn.
        if (t >= SEQUENCE.turn && !plan.hold)
          plan = { kind: "rest", at: "galaxy", camera, since: now };
      } else if (plan.kind === "fly") {
        const s = (now - plan.start) / 1000;
        const p = plan.seconds > 0 ? Math.min(1, s / plan.seconds) : 1;
        camera = flight(plan.from, cameraAt(plan.to)).at(p);
        shows = flying(plan.was, plan.to, s, p);
        if (p >= 1) {
          const at = plan.to;
          plan = { kind: "rest", at, camera, since: now };
          if (at === "home") latest.current.onHome();
        }
      } else {
        const s = reduced ? 0 : (now - plan.since) / 1000;
        // Near the two the camera sways round the Sun; elsewhere it turns slowly, as the
        // viewer does.
        camera =
          plan.at === "near"
            ? space(spaceDrift(s))
            : { ...plan.camera, yaw: plan.camera.yaw + turnAfter(s, plan.at === "galaxy") };
        shows = stageOf(plan.at);
      }
      showing = shows;

      if (enterRef.current) enterRef.current.style.opacity = String(shows.enter);
      if (galaxyRef.current) galaxyRef.current.style.opacity = String(shows.backdrop);

      // The Milky Way, then the field and the finale's stars, as StarMap draws them.
      const shown = fieldShown(camera, scene, loader?.reach ?? null);
      galaxy?.draw(galaxyView(camera, view, scene, loader?.available ? shown : null));
      const gaia = loader?.frame(fieldEye(camera, view, scene), camera.distance, now);
      const cut = gaia && Number.isFinite(gaia.cut) ? gaia.cut : NO_CUT;
      if (fieldLayer) {
        const draws: FieldDraw[] = [];
        for (const d of gaia?.draws ?? []) {
          draws.push(d);
          const count = nearCounts.get(d.id);
          if (count) draws.push({ id: d.id + NEAR_NODE, count, alpha: d.alpha * shows.near });
        }
        draws.push({ id: OWN_FAR, count: far.count, alpha: 1 });
        draws.push({ id: OWN_NEAR, count: near.count, alpha: shows.near });
        const look = fieldView(camera, view, scene, cut, shown);
        fieldLayer.draw(view, { view: { ...look, alpha: shown * shows.backdrop }, draws });
      }
      if (focusLayer) {
        // A draw's alpha scales its light (starlayer/shaders.ts): the star across the gulf
        // is lifted to FOCUS_LIGHT, eased back on a log scale as its neighbors come in.
        const look = fieldView(camera, view, scene, NO_CUT, shown);
        const own = fieldLight(apparent(stars.star, look.eye), FIELD_FULL);
        const lift = own > 0 ? Math.max(1, FOCUS_LIGHT / own) : 1;
        focusLayer.draw(view, {
          view: look,
          draws: [
            { id: OWN_NODE, count: focus.count, alpha: 1 },
            { id: FOCUS_STAR, count: across.count, alpha: lift ** (1 - shows.near) },
          ],
        });
      }

      place(camera, view, shows, plan.kind === "sequence");
    };

    /** The line across the gulf, the stars' names, the Sun's marker and the words, on the drawing. */
    const place = (cam: Camera, size: View, shows: Stage, opening: boolean) => {
      const project = projector(cam, size);
      const sun = project(SUN_AT);
      const star = project(stars.star.position);
      // The camera keeps the galactic pole up, so the line tilts by the star's latitude (1.9°
      // for Proxima). The drawing opens turned level with the gulf scene's line, and turns to
      // the sky's own as the sky comes in.
      const enter = enterRef.current;
      if (enter) {
        const roll =
          opening && sun && star && shows.backdrop < 1
            ? -Math.atan2(star.y - sun.y, star.x - sun.x) * (1 - shows.backdrop)
            : 0;
        enter.style.transformOrigin =
          sun && star ? `${(sun.x + star.x) / 2}px ${(sun.y + star.y) / 2}px` : "";
        enter.style.transform = roll ? `rotate(${roll}rad)` : "";
      }
      const line = lineRef.current;
      const labels = [distanceEl.current, sunName.current, starName.current];
      const taken: Box[] = [];
      if (sun && star && shows.line > 0.001) {
        const dx = star.x - sun.x;
        const dy = star.y - sun.y;
        const length = Math.hypot(dx, dy);
        const ux = dx / Math.max(length, 1e-6);
        const uy = dy / Math.max(length, 1e-6);
        const path =
          length > SUN_GAP + STAR_GAP
            ? `M${sun.x + ux * SUN_GAP} ${sun.y + uy * SUN_GAP}L${star.x - ux * STAR_GAP} ${star.y - uy * STAR_GAP}`
            : "";
        lineUnder.current?.setAttribute("d", path);
        lineOver.current?.setAttribute("d", path);
        starRing.current?.setAttribute("cx", String(star.x));
        starRing.current?.setAttribute("cy", String(star.y));
        if (line) line.style.opacity = String(shows.line);
        // The length on the side of the line toward the upper left, above it while it's level,
        // and the names on the other, below the stars while it's level: however the camera
        // turns, the three keep clear of the line and of each other.
        let nx = -uy;
        let ny = ux;
        if (nx + ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const middle = { x: (sun.x + star.x) / 2, y: (sun.y + star.y) / 2 };
        for (const box of [
          label(distanceEl.current, middle, { x: nx, y: ny }, shows.line, 10),
          label(sunName.current, sun, { x: -nx, y: -ny }, shows.line, 20),
          label(starName.current, star, { x: -nx, y: -ny }, shows.line, 18),
        ])
          if (box) taken.push(box);
      } else {
        if (line) line.style.opacity = "0";
        for (const el of labels) if (el) el.style.opacity = "0";
      }
      // The two stars themselves, for the rings' labels to keep clear of.
      for (const p of [sun, star])
        if (p) taken.push({ x0: p.x - 8, y0: p.y - 8, x1: p.x + 8, y1: p.y + 8 });
      const marked = sun ? sunMarkAt(cam.distance) : 0;
      if (sun && marked > 0.001) {
        sunRing.current?.setAttribute("cx", String(sun.x));
        sunRing.current?.setAttribute("cy", String(sun.y));
        sunRing.current?.style.setProperty("opacity", String(marked));
        // Its name on its far side from the center, clear of the line to the center, moving
        // round it smoothly as the Galaxy turns; to its right while the center isn't in view.
        const center = project(CENTER_AT);
        const dx = center ? sun.x - center.x : 1;
        const dy = center ? sun.y - center.y : 0;
        const away = Math.hypot(dx, dy) || 1;
        label(sunMark.current, sun, { x: dx / away, y: dy / away }, marked, SUN_MARK_RING + 4);
      } else {
        sunRing.current?.style.setProperty("opacity", "0");
        if (sunMark.current) sunMark.current.style.opacity = "0";
      }
      drawMeasures(project, cam.yaw, sun, shows);
      drawRings(project, sun, size, shows.rings, taken);
      const words = (el: HTMLElement | null, a: number) => {
        if (!el) return;
        el.style.opacity = String(a);
        el.style.transform = `translateY(${(1 - a) * 6}px)`;
      };
      wordEls.current.forEach((el, i) => words(el, shows.words[i] ?? 0));
      words(spaceEl.current, shows.space);
    };

    // The rings' points, a light-year apart around the Sun, and where each one's label goes.
    const ringSets = RINGS_LY.map((ly) => ({
      points: ringPoints(ly, RING_POINTS),
      label: ringLabelAt(ly, stars.star.position),
    }));
    let ringsDrawn = false;
    // How much each ring's label shows, easing toward whether it has room, and when last eased.
    const ringRoom = RINGS_LY.map(() => 1);
    let ringEased = 0;
    // The labels in the order they claim room: the outermost and innermost first.
    const ringOrder = RINGS_LY.map((_, i) => i).sort(
      (a, b) => Number(b === RINGS_LY.length - 1) - Number(a === RINGS_LY.length - 1) || a - b,
    );
    /**
     * The rings around the Sun, level with the galactic plane, nearer parts brighter and
     * thicker than farther ones, so they read as lying in depth; each labelled on the side of
     * the Sun away from the star across the gulf, where there's room (not over the stars, their
     * names, the length between them or another ring's label: on a phone the middle ones may
     * give way).
     */
    const drawRings = (
      project: ReturnType<typeof projector>,
      sun: { depth: number } | null,
      size: View,
      shown: number,
      taken: Box[],
    ) => {
      const visible = shown > 0.001 && sun !== null;
      if (ringsContext && (visible || ringsDrawn)) {
        ringsContext.setTransform(ringsScale, 0, 0, ringsScale, 0, 0);
        ringsContext.clearRect(0, 0, size.width, size.height);
        ringsDrawn = false;
      }
      const now = performance.now();
      const step = ringEased ? Math.min(1, (now - ringEased) / RING_LABEL_EASE_MS) : 1;
      ringEased = now;
      for (const i of ringOrder) {
        const el = ringLabels.current[i];
        if (!el) continue;
        const q = visible ? project(ringSets[i].label) : null;
        if (!q) {
          el.style.opacity = "0";
          continue;
        }
        const { w, h } = sizeOf(el);
        const box = { x0: q.x - w / 2, y0: q.y - h / 2, x1: q.x + w / 2, y1: q.y + h / 2 };
        // A label that has given way needs a little more room to come back, so it doesn't flicker.
        const pad = ringRoom[i] > 0.5 ? 0 : RING_LABEL_PAD;
        const room = !taken.some((t) => overlaps(box, t, pad));
        ringRoom[i] += ((room ? 1 : 0) - ringRoom[i]) * step;
        if (room) taken.push(box);
        el.style.transform = `translate(${q.x}px, ${q.y}px)`;
        el.style.opacity = String(shown * ringRoom[i]);
      }
      if (!ringsContext || !visible) return;
      ringsDrawn = true;
      ringsContext.lineCap = "round";
      for (const { points } of ringSets) {
        const drawn = points.map((p) => project(p));
        for (let i = 0; i < drawn.length; i++) {
          const a = drawn[i];
          const b = drawn[(i + 1) % drawn.length];
          if (!a || !b) continue;
          // How much nearer than the Sun this stretch is: above 1 in front of it.
          const near = sun.depth / Math.max(1e-6, (a.depth + b.depth) / 2);
          const alpha = Math.min(0.7, Math.max(0.12, 0.4 * near ** 1.5)) * shown;
          ringsContext.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ringsContext.lineWidth = Math.min(2.2, Math.max(0.6, 1.2 * near));
          ringsContext.beginPath();
          ringsContext.moveTo(a.x, a.y);
          ringsContext.lineTo(b.x, b.y);
          ringsContext.stroke();
        }
      }
    };

    // Each label's size, read once it's laid out: their words don't change.
    const sizes = new Map<HTMLElement, { w: number; h: number }>();
    const sizeOf = (el: HTMLElement) => {
      let size = sizes.get(el);
      if (!size) {
        const box = el.firstElementChild as HTMLElement | null;
        size = { w: box?.offsetWidth ?? 0, h: box?.offsetHeight ?? 0 };
        if (size.w > 0) sizes.set(el, size);
      }
      return size;
    };
    /**
     * Centers a label off a point along `n` (a unit vector on screen), its nearest edge `gap`
     * px from it: beside a line, off its normal, or beside a star, away from what's near it.
     * Gives the box it takes, or null when it doesn't show.
     */
    const label = (
      el: HTMLDivElement | null,
      at: { x: number; y: number },
      n: { x: number; y: number },
      alpha: number,
      gap = LABEL_GAP,
    ): Box | null => {
      if (!el) return null;
      if (alpha <= 0.001) {
        el.style.opacity = "0";
        return null;
      }
      const { w, h } = sizeOf(el);
      const reach = (Math.abs(n.x) * w) / 2 + (Math.abs(n.y) * h) / 2 + gap;
      const x = at.x + n.x * reach;
      const y = at.y + n.y * reach;
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.opacity = String(alpha);
      return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
    };

    /**
     * The lines over the whole Galaxy, each drawn out as far as the stage says: from the Sun's
     * marker to the center, ringed there once it arrives, and across the disk through the
     * center, ticked at its ends, kept level as the camera turns (acrossEnds). Each label sits
     * beside its line, on the side away from the other: the first beyond its middle, toward the
     * center, clear of the Sun's name.
     */
    const drawMeasures = (
      project: ReturnType<typeof projector>,
      yaw: number,
      sun: { x: number; y: number } | null,
      shows: Stage,
    ) => {
      const [left, right] = acrossEnds(yaw);
      const center = project(CENTER_AT);
      const a = project(left);
      const b = project(right);
      const shown = shows.measured;
      const hide = () => {
        for (const g of [toCenterEl.current, acrossEl.current])
          g?.style.setProperty("opacity", "0");
        centerRing.current?.style.setProperty("opacity", "0");
        for (const el of [toCenterLabel.current, acrossLabel.current])
          if (el) el.style.opacity = "0";
      };
      if (!sun || !center || !a || !b || shown <= 0.001 || shows.toCenter <= 0) return hide();

      // Across the disk, and its normal pointing to the Sun's side of it.
      const ax = b.x - a.x;
      const ay = b.y - a.y;
      const across = Math.hypot(ax, ay) || 1;
      let nx = -ay / across;
      let ny = ax / across;
      if (nx * (sun.x - center.x) + ny * (sun.y - center.y) < 0) {
        nx = -nx;
        ny = -ny;
      }

      // From the Sun to the center, drawn out in space, so its far end stays on the plane.
      const along = (t: number): Vec3 => [
        SUN_AT[0] + (CENTER_AT[0] - SUN_AT[0]) * t,
        SUN_AT[1] + (CENTER_AT[1] - SUN_AT[1]) * t,
        SUN_AT[2] + (CENTER_AT[2] - SUN_AT[2]) * t,
      ];
      const reached = project(along(shows.toCenter)) ?? center;
      const dx = center.x - sun.x;
      const dy = center.y - sun.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const drawn = Math.hypot(reached.x - sun.x, reached.y - sun.y);
      const toCenterPath =
        drawn > SUN_MARK_GAP
          ? `M${sun.x + ux * SUN_MARK_GAP} ${sun.y + uy * SUN_MARK_GAP}L${reached.x} ${reached.y}`
          : "";
      toCenterUnder.current?.setAttribute("d", toCenterPath);
      toCenterOver.current?.setAttribute("d", toCenterPath);
      toCenterEl.current?.style.setProperty("opacity", String(shown));
      centerRing.current?.setAttribute("cx", String(center.x));
      centerRing.current?.setAttribute("cy", String(center.y));
      centerRing.current?.style.setProperty(
        "opacity",
        String(shown * ramp(shows.toCenter, 0.9, 1)),
      );
      // Its label off the line toward the Sun's side of the line across.
      let mx = -uy;
      let my = ux;
      if (mx * nx + my * ny < 0) {
        mx = -mx;
        my = -my;
      }
      const at = { x: sun.x + dx * 0.6, y: sun.y + dy * 0.6 };
      label(toCenterLabel.current, at, { x: mx, y: my }, shown * ramp(shows.toCenter, 0.85, 1));

      // Across the disk, drawn from its left end.
      const far = project([
        left[0] + (right[0] - left[0]) * shows.across,
        left[1] + (right[1] - left[1]) * shows.across,
        left[2] + (right[2] - left[2]) * shows.across,
      ]);
      if (shows.across > 0 && far) {
        const tick = (p: { x: number; y: number }) =>
          `M${p.x - nx * TICK} ${p.y - ny * TICK}L${p.x + nx * TICK} ${p.y + ny * TICK}`;
        const path = `${tick(a)}M${a.x} ${a.y}L${far.x} ${far.y}${shows.across >= 0.999 ? tick(b) : ""}`;
        acrossUnder.current?.setAttribute("d", path);
        acrossOver.current?.setAttribute("d", path);
        acrossEl.current?.style.setProperty("opacity", String(shown));
      } else acrossEl.current?.style.setProperty("opacity", "0");
      label(acrossLabel.current, center, { x: -nx, y: -ny }, shown * ramp(shows.across, 0.85, 1));
    };

    raf = requestAnimationFrame(frame);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      resize.disconnect();
      loader?.stop();
      galaxy?.stop();
      fieldLayer?.stop();
      focusLayer?.stop();
    };
    // Set up once: the stage, the insets and onHome are read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight") onStep(1);
    else if (event.key === "ArrowLeft") onStep(-1);
    else return;
    event.preventDefault();
  }

  return (
    <div
      className={cn(
        "absolute inset-0 transition-opacity",
        faded ? "opacity-0" : "opacity-100",
        under && "pointer-events-none",
      )}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <div ref={enterRef} className="absolute inset-0 bg-black" style={{ opacity: 0 }}>
        <canvas
          ref={galaxyRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block size-full"
          style={{ opacity: 0 }}
        />
        <canvas
          ref={ringsRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block size-full"
        />
        <canvas
          ref={fieldRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block size-full"
        />
        <canvas
          ref={focusRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block size-full"
        />
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full fill-none">
          <g ref={lineRef} style={{ opacity: 0 }}>
            <path ref={lineUnder} className="stroke-black/45" strokeWidth={3} />
            <path ref={lineOver} className="stroke-nebula-soft" strokeWidth={1.5} />
            <circle
              ref={starRing}
              r={STAR_RING}
              className="stroke-nebula-soft"
              strokeWidth={1.25}
            />
          </g>
          <g ref={toCenterEl} style={{ opacity: 0 }}>
            <path ref={toCenterUnder} className="stroke-black/45" strokeWidth={3} />
            <path ref={toCenterOver} className="stroke-nebula-soft" strokeWidth={1.5} />
          </g>
          <circle
            ref={centerRing}
            r={CENTER_RING}
            className="stroke-nebula-soft"
            strokeWidth={1.25}
            style={{ opacity: 0 }}
          />
          <g ref={acrossEl} style={{ opacity: 0 }}>
            <path ref={acrossUnder} className="stroke-black/45" strokeWidth={3} />
            <path ref={acrossOver} className="stroke-nebula-soft" strokeWidth={1.5} />
          </g>
          <circle
            ref={sunRing}
            r={SUN_MARK_RING}
            className="stroke-foreground/85"
            strokeWidth={1.25}
            style={{ opacity: 0 }}
          />
        </svg>
        <div
          ref={distanceEl}
          className="pointer-events-none absolute top-0 left-0 opacity-0"
          aria-hidden
        >
          <div className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(9_8_22/0.72)] px-2.5 py-0.5 text-base font-semibold whitespace-nowrap text-nebula-soft tabular-nums">
            {distance}
          </div>
        </div>
        {[
          { ref: sunName, name: stars.sun.label },
          { ref: starName, name: stars.star.label },
        ].map(({ ref, name }) => (
          <div
            key={name}
            ref={ref}
            className="pointer-events-none absolute top-0 left-0 opacity-0"
            aria-hidden
          >
            <div className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(9_8_22/0.72)] px-1.5 py-px text-xs leading-4 font-semibold whitespace-nowrap text-foreground/85">
              {name}
            </div>
          </div>
        ))}
        {[
          { ref: toCenterLabel, text: measures.toCenter },
          { ref: acrossLabel, text: measures.across },
        ].map(({ ref, text }) => (
          <div
            key={text}
            ref={ref}
            className="pointer-events-none absolute top-0 left-0 opacity-0"
            aria-hidden
          >
            <div className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(9_8_22/0.72)] px-2.5 py-0.5 text-base font-semibold whitespace-nowrap text-nebula-soft tabular-nums">
              {text}
            </div>
          </div>
        ))}
        {RINGS_LY.map((ly, i) => (
          <div
            key={ly}
            ref={(el) => {
              ringLabels.current[i] = el;
            }}
            className="pointer-events-none absolute top-0 left-0 opacity-0"
            aria-hidden
          >
            <div className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(9_8_22/0.72)] px-1.5 py-px text-xs leading-4 whitespace-nowrap text-foreground/85 tabular-nums">
              {ly === 1 ? "1 light-year" : `${ly} light-years`}
            </div>
          </div>
        ))}
        <div
          ref={sunMark}
          className="pointer-events-none absolute top-0 left-0 opacity-0"
          aria-hidden
        >
          <div className="-translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgb(9_8_22/0.72)] px-1.5 py-px text-xs leading-4 font-semibold whitespace-nowrap text-foreground/85">
            {stars.sun.label}
          </div>
        </div>
        <div
          className="pointer-events-none absolute flex w-max max-w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 flex-col items-center gap-2 text-center text-balance [text-shadow:0_1px_4px_rgb(0_0_0/0.9)]"
          hidden={quiet}
          style={{
            left: `calc((100% + ${insets.left - insets.right}px) / 2)`,
            bottom: `calc(${insets.bottom}px + 9%)`,
          }}
        >
          {/* The first scene's words, then the second's first line in their place. */}
          <div className="grid justify-items-center">
            <p
              ref={spaceEl}
              className="text-2xl leading-tight font-semibold text-foreground opacity-0 [grid-area:1/1]"
            >
              {SPACE_WORDS}
            </p>
            {words.slice(0, 1).map((line) => (
              <p
                key={line}
                ref={(el) => {
                  wordEls.current[0] = el;
                }}
                className="text-2xl leading-tight font-semibold text-foreground opacity-0 [grid-area:1/1]"
              >
                {line}
              </p>
            ))}
          </div>
          {words.slice(1).map((line, i) => (
            <p
              key={line}
              ref={(el) => {
                wordEls.current[i + 1] = el;
              }}
              className="text-xl leading-tight font-semibold text-foreground opacity-0"
            >
              {line}
            </p>
          ))}
        </div>
      </div>
      {/* The Gaia viewer's credit for the sky behind, where it puts it (StarMap.tsx). */}
      <p className="pointer-events-none absolute right-4 bottom-3 hidden text-right text-2xs text-muted-foreground sm:block">
        Sky: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO · The Galaxy from outside is a model
      </p>
      <div
        ref={boxRef}
        role="img"
        aria-label={
          stage === "near"
            ? `The Sun and ${stars.star.label}, ${distance} apart, among the Milky Way's stars, seen from above the plane of the Galaxy, with rings 1 to 4 light-years around the Sun. ${SPACE_WORDS}`
            : `The Sun and ${stars.star.label} among the stars around them, then the whole Galaxy: a line from the Sun to its center, ${measures.toCenter}, and one across its disk, ${measures.across.toLowerCase()}. ${words.join(" ")}`
        }
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="absolute inset-0 outline-none"
      />
    </div>
  );
}
