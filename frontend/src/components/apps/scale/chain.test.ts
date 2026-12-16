import { describe, expect, it } from "vite-plus/test";
import { PLANET_ORBITS, SOLAR_RADII_PER_AU } from "#/components/apps/sizes/article";
import { FIT_HEIGHT, layoutAt } from "#/components/apps/sizes/layout";
import {
  GULF_SECONDS,
  GULF_SPAN,
  ROW_GAP,
  MAX_NOTES,
  MIN_RING,
  NOTE_GAP,
  NOTE_MARGIN,
  ORBIT_FIT,
  RING,
  SOLO,
  TINY,
  TURN_SECONDS,
  WORDS_GAP,
  anchorOf,
  bodiesOf,
  cameraAt,
  clampCamera,
  flightOf,
  leastSeconds,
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
  liftedClear,
  zoomAbout,
  type Far,
  type NotePlace,
  type Orbit,
  type Scene,
} from "./chain";
import type { Box } from "#/components/apps/viewport/insets";
import { inAu } from "./gulf";
import { PROTOTYPE_BODIES, PROTOTYPE_CHAIN_SCENES } from "./prototype";

/** Earth, Jupiter, the Sun and Betelgeuse, in solar radii. */
const RADII = [0.009168, 0.10276, 1, 788];
const ROW = rowOf(RADII);
const SCENES: Scene[] = [
  { kind: "solo", body: 0 },
  { kind: "pair", bodies: [0, 1] },
  { kind: "pair", bodies: [1, 2] },
  { kind: "pair", bodies: [2, 3] },
];
const ASPECTS = [0.6, 1, 1.8, 2.4];

/**
 * The prototype's chain, with the radii the API gave on 2026-12-13 (Arcturus 25.36 R☉), and
 * Proxima Centauri's (0.1542 R☉) off the row, at its distance from Gaia DR3's parallax.
 */
const PROTOTYPE_RADII = [0.009168, 0.10276, 1, 25.36, 788, 0.1542];
const PROXIMA_DISTANCE = 268_550.6 * SOLAR_RADII_PER_AU;
const PROTOTYPE_FAR: Far[] = [{ body: 5, from: 2, distance: PROXIMA_DISTANCE }];
const PROTOTYPE_ROW = rowOf(PROTOTYPE_RADII, PROTOTYPE_FAR);
/**
 * The Sun's planets' orbits, in solar radii: JPL's semi-major axes, which the API's Solar
 * System compilation gives too.
 */
const PROTOTYPE_ORBITS: Orbit[] = PLANET_ORBITS.map((o) => ({
  name: o.name,
  radius: o.au * SOLAR_RADII_PER_AU,
}));
/** A prototype scene as the page draws it at rest: with the Sun's orbits, turned to its place. */
const prototypeView = (scene: Scene, row: number[], aspect: number) =>
  viewOf(
    sceneCamera(scene, PROTOTYPE_RADII, row, aspect, PROTOTYPE_ORBITS),
    PROTOTYPE_RADII,
    row,
    aspect,
    placeOf(scene, row, PROTOTYPE_ORBITS),
  );
/** Each chain the scene geometry is held on: the one above, and the prototype's. */
const CHAINS: { name: string; radii: number[]; far: Far[]; scenes: Scene[] }[] = [
  { name: "Earth to Betelgeuse", radii: RADII, far: [], scenes: SCENES },
  {
    name: "the prototype",
    radii: PROTOTYPE_RADII,
    far: PROTOTYPE_FAR,
    scenes: PROTOTYPE_CHAIN_SCENES.map((s) => s.scene),
  },
];

describe("rowOf", () => {
  it("puts each pair ROW_GAP apart at the scale that fits the larger", () => {
    expect(ROW[0]).toBe(0);
    for (let i = 1; i < RADII.length; i++) {
      const edges = ROW[i] - RADII[i] - (ROW[i - 1] + RADII[i - 1]);
      const larger = Math.max(RADII[i], RADII[i - 1]);
      expect(edges * (FIT_HEIGHT / (2 * larger))).toBeCloseTo(ROW_GAP, 12);
    }
  });
});

describe("sceneCamera", () => {
  it("draws a body alone at SOLO frame heights, centered", () => {
    for (const aspect of ASPECTS) {
      const camera = sceneCamera(SCENES[0], RADII, ROW, aspect);
      const view = viewOf(camera, RADII, ROW, aspect);
      expect(view.centers[0][0]).toBeCloseTo(0, 12);
      expect(view.radii[0]).toBeCloseTo(SOLO * Math.min(1, aspect), 12);
    }
  });

  it("draws a pair as the size comparison's widest view does, centered", () => {
    for (const { radii, far, scenes } of CHAINS) {
      const row = rowOf(radii, far);
      for (const aspect of ASPECTS) {
        for (const scene of scenes) {
          if (scene.kind !== "pair") continue;
          const [i, j] = scene.bodies;
          const view = viewOf(sceneCamera(scene, radii, row, aspect), radii, row, aspect);
          const widest = layoutAt([radii[i], radii[j]], aspect, 0);
          expect(view.radii[i]).toBeCloseTo(widest.radii[0], 12);
          expect(view.radii[j]).toBeCloseTo(widest.radii[1], 12);
          const left = view.centers[i][0] - view.radii[i];
          const right = view.centers[j][0] + view.radii[j];
          expect(left + right).toBeCloseTo(0, 12);
        }
      }
    }
  });

  it("keeps the next body's disk off the frame", () => {
    for (const { name, radii, far, scenes } of CHAINS) {
      const row = rowOf(radii, far);
      for (const aspect of ASPECTS) {
        scenes.forEach((scene, s) => {
          // The row fades from the Sun's place and the gulf: nothing comes next there.
          if (scene.kind !== "solo" && scene.kind !== "pair") return;
          const last = Math.max(...bodiesOf(scene));
          const next = last + 1;
          if (next >= radii.length) return;
          const view = viewOf(sceneCamera(scene, radii, row, aspect), radii, row, aspect);
          const nearEdge = view.centers[next][0] - view.radii[next];
          expect(nearEdge, `${name}, scene ${s + 1} at ${aspect}`).toBeGreaterThan(aspect / 2);
        });
      }
    }
  });

  it("covers every body of the prototype, each pair beside the next", () => {
    expect(PROTOTYPE_FAR.map((f) => f.body)).toEqual([PROTOTYPE_BODIES.length - 1]);
    expect(PROTOTYPE_RADII).toHaveLength(PROTOTYPE_BODIES.length);
    const framed = new Set(PROTOTYPE_CHAIN_SCENES.flatMap((s) => bodiesOf(s.scene)));
    expect([...framed].sort((a, b) => a - b)).toEqual(PROTOTYPE_BODIES.map((_, i) => i));
    for (const { scene } of PROTOTYPE_CHAIN_SCENES) {
      if (scene.kind === "pair") expect(scene.bodies[1]).toBe(scene.bodies[0] + 1);
    }
  });
});

describe("anchorOf", () => {
  it("follows the body both scenes frame", () => {
    expect(anchorOf(SCENES[0], SCENES[1], RADII)).toBe(0);
    expect(anchorOf(SCENES[1], SCENES[2], RADII)).toBe(1);
    expect(anchorOf(SCENES[3], SCENES[2], RADII)).toBe(2);
  });

  it("else the smaller body of the scene flown to", () => {
    expect(anchorOf(SCENES[0], SCENES[3], RADII)).toBe(2);
    expect(anchorOf(null, SCENES[2], RADII)).toBe(1);
  });
});

describe("cameraAt", () => {
  const aspect = 1.8;
  const cameras = SCENES.map((s) => sceneCamera(s, RADII, ROW, aspect));

  it("starts and ends on the two scenes' cameras", () => {
    for (let s = 1; s < SCENES.length; s++) {
      const flight = flightOf(
        cameras[s - 1],
        cameras[s],
        ROW[anchorOf(SCENES[s - 1], SCENES[s], RADII)],
      );
      for (const [t, camera] of [
        [0, cameras[s - 1]],
        [1, cameras[s]],
      ] as const) {
        const at = cameraAt(flight, t);
        expect(at.scale / camera.scale).toBeCloseTo(1, 12);
        expect((at.x - camera.x) * camera.scale).toBeCloseTo(0, 9);
      }
    }
  });

  it("moves the scale one way on a log scale, and the anchor one way across the screen", () => {
    for (let s = 1; s < SCENES.length; s++) {
      const anchor = ROW[anchorOf(SCENES[s - 1], SCENES[s], RADII)];
      const flight = flightOf(cameras[s - 1], cameras[s], anchor);
      const steps = Array.from({ length: 41 }, (_, k) => cameraAt(flight, k / 40));
      const logs = steps.map((c) => Math.log(c.scale));
      const places = steps.map((c) => (anchor - c.x) * c.scale);
      for (const series of [logs, places]) {
        const sign = Math.sign(series[series.length - 1] - series[0]);
        for (let k = 1; k < series.length; k++) {
          expect(sign * (series[k] - series[k - 1])).toBeGreaterThanOrEqual(-1e-12);
        }
      }
    }
  });

  it("takes longer the more the scale changes", () => {
    const short = flightOf(cameras[0], cameras[1], ROW[0]).duration;
    const long = flightOf(cameras[2], cameras[3], ROW[2]).duration;
    expect(long).toBeGreaterThan(short);
    expect(long).toBeLessThanOrEqual(4.5);
  });
});

describe("the free camera", () => {
  const camera = { scale: 3, x: 1.5 };

  it("zooms about the point under the pointer", () => {
    const at = 0.4;
    const zoomed = zoomAbout(camera, 2.5, at);
    expect(zoomed.scale).toBeCloseTo(7.5, 12);
    expect(zoomed.x + at / zoomed.scale).toBeCloseTo(camera.x + at / camera.scale, 12);
  });

  it("pans with the drag", () => {
    const panned = panBy(camera, 0.3);
    expect((camera.x - panned.x) * camera.scale).toBeCloseTo(0.3, 12);
  });

  it("stays within the scenes' scales and the row", () => {
    const cameras = SCENES.map((s) => sceneCamera(s, RADII, ROW, 1.8));
    const scales = cameras.map((c) => c.scale);
    const far = clampCamera({ scale: 1e-9, x: -1e9 }, cameras, RADII, ROW);
    expect(far.scale).toBeCloseTo(0.5 * Math.min(...scales), 12);
    expect(far.x).toBeCloseTo(-RADII[0], 12);
    const near = clampCamera({ scale: 1e12, x: 1e12 }, cameras, RADII, ROW);
    expect(near.scale).toBeCloseTo(2 * Math.max(...scales), 6);
    expect(near.x).toBeCloseTo(ROW[3] + RADII[3], 6);
  });
});

describe("notePlaces", () => {
  const area = { x: 0, y: 0, width: 1440, height: 828 };
  const aspect = area.width / area.height;
  /** Each note drawn this size, about a note card's on a desktop. */
  const NOTE = { width: 220, height: 90 };
  const sizes = (n: number) => Array.from({ length: n }, () => NOTE);
  const at = (scene: Scene, a = area, avoid: Box[] = []) => {
    const ratio = a.width / a.height;
    const view = viewOf(sceneCamera(scene, RADII, ROW, ratio), RADII, ROW, ratio);
    return { view, places: notePlaces(view, a, sizes(RADII.length), avoid) };
  };
  const boxOf = (p: NotePlace): Box => ({
    left: p.x,
    top: p.y,
    right: p.x + NOTE.width,
    bottom: p.y + NOTE.height,
  });
  const overlap = (a: Box, b: Box) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it("rings a body too small to see and notes it clear of its ring", () => {
    const { view, places } = at(SCENES[3]);
    const sun = places[2];
    expect(view.radii[2] * area.height).toBeLessThan(TINY);
    expect(sun.shown).toBe(true);
    expect(sun.ring).not.toBeNull();
    const { x, y, r } = sun.ring!;
    const box = boxOf(sun);
    const nearest = Math.hypot(
      x - Math.max(box.left, Math.min(box.right, x)),
      y - Math.max(box.top, Math.min(box.bottom, y)),
    );
    expect(nearest).toBeGreaterThanOrEqual(r + NOTE_GAP - 0.5);
    expect(places[3].shown).toBe(true);
    expect(places[3].ring).toBeNull();
  });

  it("leaves bodies beside a noted point of light to it", () => {
    const { places } = at(SCENES[3]);
    expect(places[0].shown).toBe(false);
    expect(places[1].shown).toBe(false);
  });

  it("notes a body beside it where its disk leaves no room below", () => {
    const { view, places } = at(SCENES[3]);
    const x = area.width / 2 + view.centers[3][0] * area.height;
    const r = view.radii[3] * area.height;
    const big = places[3];
    expect(["right", "left"]).toContain(big.side);
    if (big.side === "right") expect(big.x).toBeGreaterThanOrEqual(x + r + NOTE_GAP - 0.5);
    else expect(big.x + NOTE.width).toBeLessThanOrEqual(x - r - NOTE_GAP + 0.5);
  });

  it("notes a body whose center is off the frame at that edge, pointing to it", () => {
    // The Sun a frame's width in radius, its left edge a quarter of the way into the right half.
    const scale = aspect / RADII[2];
    const camera = { scale, x: ROW[2] - RADII[2] - aspect / 4 / scale };
    const view = viewOf(camera, RADII, ROW, aspect);
    const right = area.x + area.width;
    expect(area.x + area.width / 2 + view.centers[2][0] * area.height).toBeGreaterThan(right);
    expect(notePlaces(view, area, sizes(RADII.length))[2]).toMatchObject({
      shown: true,
      side: "edge-right",
      x: right - NOTE_MARGIN - NOTE.width,
      leader: null,
    });
  });

  it("hides a body that doesn't reach the frame", () => {
    const { places } = at(SCENES[0]);
    expect(places[0].shown).toBe(true);
    expect(places[2].shown).toBe(false);
    expect(places[3].shown).toBe(false);
  });

  it("keeps a note clear of what it's told to avoid", () => {
    const free = at(SCENES[0]).places[0];
    expect(free.side).toBe("below");
    // A card where Earth's note would go.
    const card: Box = { left: 0, top: free.y - 4, right: area.width, bottom: area.height };
    const moved = at(SCENES[0], area, [card]).places[0];
    expect(moved.side).not.toBe("below");
    expect(overlap(boxOf(moved), card)).toBe(false);
  });

  it("slides a note along its side past a card in the way, still spanning its body", () => {
    const free = at(SCENES[0]).places[0];
    // A card over the left quarter of where Earth's note would go, as the step's card can be.
    const card: Box = {
      left: 0,
      top: free.y - 4,
      right: free.x + NOTE.width / 4,
      bottom: area.height,
    };
    const { view, places } = at(SCENES[0], area, [card]);
    const moved = places[0];
    const x = area.width / 2 + view.centers[0][0] * area.height;
    expect(moved.side).toBe("below");
    expect(moved.x).toBeGreaterThan(free.x);
    expect(overlap(boxOf(moved), card)).toBe(false);
    expect(moved.x + moved.leader!).toBeCloseTo(x, 6);
    expect(moved.leader!).toBeGreaterThan(0);
    expect(moved.leader!).toBeLessThan(NOTE.width);
  });

  it("points a note's leader at its body", () => {
    const { view, places } = at(SCENES[3]);
    const sun = places[2];
    const x = area.width / 2 + view.centers[2][0] * area.height;
    const y = area.height / 2 - view.centers[2][1] * area.height;
    // Across the top or bottom of a note above or below its body; down the side of one beside.
    if (sun.side === "above" || sun.side === "below") expect(sun.x + sun.leader!).toBeCloseTo(x, 6);
    else expect(sun.y + sun.leader!).toBeCloseTo(y, 6);
  });

  /** Frames from a phone's to a tall monitor's: the lab's whole window. */
  const AREAS = [
    { x: 0, y: 64, width: 390, height: 420 },
    { x: 0, y: 0, width: 1366, height: 620 },
    { x: 0, y: 0, width: 1440, height: 828 },
    { x: 0, y: 0, width: 2560, height: 1300 },
  ];

  it("never covers a body it could hide where there's another place", () => {
    // Arcturus beside the Sun on a small laptop, the step's card at the bottom left: the
    // lead note fits only to Arcturus's left, where the Sun is, or inside Arcturus's disk.
    const a = { x: 0, y: 0, width: 1024, height: 700 };
    const aspect = a.width / a.height;
    const row = PROTOTYPE_ROW;
    const view = viewOf(
      sceneCamera(PROTOTYPE_CHAIN_SCENES[3].scene, PROTOTYPE_RADII, row, aspect),
      PROTOTYPE_RADII,
      row,
      aspect,
    );
    const lead = { width: 256, height: 190 };
    const card: Box = { left: 24, top: 592, right: 424, bottom: 676 };
    const noteSizes = PROTOTYPE_RADII.map((_, i) => (i === 3 ? lead : NOTE));
    const arcturus = notePlaces(view, a, noteSizes, [card])[3];
    const sun = {
      x: a.width / 2 + view.centers[2][0] * a.height,
      y: a.height / 2 - view.centers[2][1] * a.height,
    };
    // Small enough for the note to hide whole.
    expect(view.radii[2] * a.height).toBeLessThan(lead.height / 2);
    expect(arcturus.shown).toBe(true);
    const box = {
      left: arcturus.x,
      top: arcturus.y,
      right: arcturus.x + lead.width,
      bottom: arcturus.y + lead.height,
    };
    expect(overlap(box, card)).toBe(false);
    const nearest = Math.hypot(
      sun.x - Math.max(box.left, Math.min(box.right, sun.x)),
      sun.y - Math.max(box.top, Math.min(box.bottom, sun.y)),
    );
    expect(nearest).toBeGreaterThanOrEqual(RING);
  });

  it("never draws a ring across another body's disk or ring", () => {
    const row = PROTOTYPE_ROW;
    for (const a of AREAS) {
      const aspect = a.width / a.height;
      PROTOTYPE_CHAIN_SCENES.forEach(({ scene }, s) => {
        const view = prototypeView(scene, row, aspect);
        const places = notePlaces(view, a, sizes(PROTOTYPE_RADII.length));
        const marks = places.flatMap((place, i) => {
          if (!place.shown || place.side.startsWith("edge")) return [];
          const x = a.x + a.width / 2 + view.centers[i][0] * a.height;
          const r = place.ring ? place.ring.r : view.radii[i] * a.height;
          return [{ i, x, r, ring: place.ring !== null }];
        });
        for (const m of marks.filter((m) => m.ring)) {
          expect(m.r).toBeGreaterThanOrEqual(MIN_RING);
          expect(m.r).toBeLessThanOrEqual(RING);
          for (const o of marks) {
            if (o.i === m.i) continue;
            expect(Math.abs(o.x - m.x), `scene ${s + 1}, ${a.height} px`).toBeGreaterThanOrEqual(
              m.r + o.r,
            );
          }
        }
      });
    }
  });

  it("keeps notes apart, and in the frame, on a laptop or larger", () => {
    const row = PROTOTYPE_ROW;
    for (const a of AREAS.slice(1)) {
      const aspect = a.width / a.height;
      PROTOTYPE_CHAIN_SCENES.forEach(({ scene }, s) => {
        const view = prototypeView(scene, row, aspect);
        const shown = notePlaces(view, a, sizes(PROTOTYPE_RADII.length)).filter((p) => p.shown);
        for (const p of shown) {
          expect(p.x, `scene ${s + 1}, ${a.width} px`).toBeGreaterThanOrEqual(a.x);
          expect(p.x + NOTE.width).toBeLessThanOrEqual(a.x + a.width);
          expect(p.y).toBeGreaterThanOrEqual(a.y);
          expect(p.y + NOTE.height).toBeLessThanOrEqual(a.y + a.height);
        }
        shown.forEach((p, i) =>
          shown
            .slice(i + 1)
            .forEach((q) =>
              expect(overlap(boxOf(p), boxOf(q)), `scene ${s + 1}, ${a.width} px`).toBe(false),
            ),
        );
      });
    }
  });

  it("keeps a small body's note off a larger body's disk where the sky has room", () => {
    // The Sun beside Arcturus: under or above the Sun, a note would reach Arcturus's disk.
    const { view, places } = at(SCENES[3]);
    const disk = {
      x: area.width / 2 + view.centers[3][0] * area.height,
      y: area.height / 2 - view.centers[3][1] * area.height,
      r: view.radii[3] * area.height,
    };
    const box = boxOf(places[2]);
    const nearest = {
      x: Math.max(box.left, Math.min(box.right, disk.x)),
      y: Math.max(box.top, Math.min(box.bottom, disk.y)),
    };
    expect(places[2].shown).toBe(true);
    expect(Math.hypot(disk.x - nearest.x, disk.y - nearest.y)).toBeGreaterThanOrEqual(disk.r);
  });

  it("notes only a scene's own bodies, at most two, the largest on the frame", () => {
    const row = PROTOTYPE_ROW;
    for (const a of AREAS) {
      const aspect = a.width / a.height;
      PROTOTYPE_CHAIN_SCENES.forEach(({ scene, title }) => {
        const places = notePlaces(
          prototypeView(scene, row, aspect),
          a,
          sizes(PROTOTYPE_RADII.length),
        );
        const noted = places.flatMap((place, i) => (place.shown ? [i] : []));
        const own = bodiesOf(scene);
        expect(noted, `${title}, ${a.width} px`).toEqual(own);
        expect(noted.length).toBeLessThanOrEqual(MAX_NOTES);
      });
    }
  });

  it("notes the two largest of more bodies on the frame, and no more", () => {
    // The Sun beside Jupiter, with Earth beside Jupiter too: it had a ring and a note of its own.
    const row = PROTOTYPE_ROW;
    const camera = sceneCamera(PROTOTYPE_CHAIN_SCENES[2].scene, PROTOTYPE_RADII, row, aspect);
    const view = viewOf(camera, PROTOTYPE_RADII, row, aspect);
    const places = notePlaces(view, area, sizes(PROTOTYPE_RADII.length));
    const onFrame = PROTOTYPE_RADII.flatMap((_, i) => {
      const x = area.width / 2 + view.centers[i][0] * area.height;
      const r = view.radii[i] * area.height;
      return x + r > 0 && x - r < area.width ? [i] : [];
    });
    expect(onFrame.length).toBeGreaterThan(MAX_NOTES);
    const noted = places.flatMap((place, i) => (place.shown ? [i] : []));
    expect(noted).toHaveLength(MAX_NOTES);
    expect(noted).toEqual(
      [...onFrame]
        .sort((p, q) => PROTOTYPE_RADII[q] - PROTOTYPE_RADII[p])
        .slice(0, MAX_NOTES)
        .sort((p, q) => p - q),
    );
  });
});

describe("a body in the Sun's place", () => {
  const row = PROTOTYPE_ROW;
  const SUN = 2;
  const BETELGEUSE = 4;
  const scene: Scene = { kind: "orbits", body: BETELGEUSE, sun: SUN, reach: "Jupiter" };
  const turned = placeOf(scene, row, PROTOTYPE_ORBITS)!;
  const jupiter = PROTOTYPE_ORBITS.find((o) => o.name === "Jupiter")!;
  const cameraFor = (aspect: number) =>
    sceneCamera(scene, PROTOTYPE_RADII, row, aspect, PROTOTYPE_ORBITS);

  it("follows Betelgeuse beside Arcturus, flown to about the Sun's place", () => {
    const [before, after] = PROTOTYPE_CHAIN_SCENES.slice(4, 6).map((s) => s.scene);
    expect(after).toEqual(scene);
    expect(anchorOf(before, after, PROTOTYPE_RADII)).toBe(SUN);
  });

  it("draws its body where the Sun is, centered, the orbit it reaches to at ORBIT_FIT", () => {
    for (const aspect of ASPECTS) {
      const camera = cameraFor(aspect);
      const view = viewOf(camera, PROTOTYPE_RADII, row, aspect, turned);
      expect(view.centers[BETELGEUSE][0]).toBeCloseTo(0, 12);
      expect(view.place!.center[0]).toBeCloseTo(0, 12);
      expect(jupiter.radius * camera.scale).toBeCloseTo(ORBIT_FIT * Math.min(1, aspect), 12);
    }
  });

  it("frames its body as alone without the orbit it names", () => {
    for (const aspect of ASPECTS) {
      const camera = sceneCamera(scene, PROTOTYPE_RADII, row, aspect);
      expect(PROTOTYPE_RADII[BETELGEUSE] * camera.scale).toBeCloseTo(
        SOLO * Math.min(1, aspect),
        12,
      );
    }
  });

  it("shows its body alone once turned to, the row fading as it slides there", () => {
    const camera = cameraFor(1.8);
    const at = (t: number) => viewOf(camera, PROTOTYPE_RADII, row, 1.8, placeAt(null, turned, t));
    // Arcturus would sit inside Jupiter's orbit, among the planets: it's gone, as are the rest.
    expect(at(1).shown).toEqual([false, false, false, false, true, false]);
    expect(at(1).alpha).toEqual([0, 0, 0, 0, 1, 0]);
    const fading = [0, 0.1, 0.25, 0.4].map((t) => at(t).alpha[3]);
    fading.slice(1).forEach((a, k) => expect(a).toBeLessThan(fading[k]));
    expect(at(0.5).alpha[3]).toBe(0);
    const sliding = [0, 0.25, 0.5, 0.75, 1].map((t) => at(t).centers[BETELGEUSE][0]);
    sliding.slice(1).forEach((x, k) => expect(x).toBeLessThan(sliding[k]));
    expect(sliding[4]).toBeCloseTo(0, 12);
    const row0 = viewOf(camera, PROTOTYPE_RADII, row, 1.8);
    expect(row0.alpha).toEqual([1, 1, 1, 1, 1, 1]);
    expect(row0.place).toBeNull();
    expect(row0.sky).toBe(1);
    expect(at(1).sky).toBe(1);
  });

  it("turns there and back with the flight, eased", () => {
    expect(placeAt(null, turned, 0)).toBeNull();
    expect(placeAt(null, turned, 1)).toEqual(turned);
    expect(placeAt(turned, null, 1)).toBeNull();
    expect(placeAt(null, null, 0.5)).toBeNull();
    expect(placeAt(turned, turned, 0.5)).toEqual(turned);
    const there = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => placeAt(null, turned, t)!.rings);
    there.slice(1).forEach((s, k) => expect(s).toBeGreaterThan(there[k]));
    for (const t of [0.2, 0.5, 0.8]) {
      expect(placeAt(turned, null, t)!.rings).toBeCloseTo(placeAt(null, turned, 1 - t)!.rings, 12);
    }
  });

  it("takes at least TURN_SECONDS to fly there", () => {
    const before = PROTOTYPE_CHAIN_SCENES[4].scene;
    const from = sceneCamera(before, PROTOTYPE_RADII, row, 1.8);
    const to = cameraFor(1.8);
    expect(leastSeconds(placeOf(before, row), turned)).toBe(TURN_SECONDS);
    expect(leastSeconds(turned, turned)).toBe(0);
    expect(flightOf(from, to, row[SUN]).duration).toBeLessThan(TURN_SECONDS);
    expect(flightOf(from, to, row[SUN], TURN_SECONDS).duration).toBe(TURN_SECONDS);
  });

  const area = { x: 0, y: 0, width: 1440, height: 828 };
  const rings = (shown: number, a = area) => {
    const aspect = a.width / a.height;
    const view = viewOf(cameraFor(aspect), PROTOTYPE_RADII, row, aspect, {
      ...turned,
      rings: shown,
    });
    return orbitRings(view, a, PROTOTYPE_ORBITS);
  };

  it("draws Betelgeuse's surface past Mars's orbit and short of Jupiter's", () => {
    const marks = rings(1);
    expect(marks.map((m) => m.inside)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    for (const m of marks) {
      expect(m.x).toBeCloseTo(area.width / 2, 9);
      expect(m.y).toBeCloseTo(area.height / 2, 9);
      expect(m.opacity).toBe(1);
      expect(m.marked).toBe(0);
    }
    expect(marks[4].r).toBeCloseTo(ORBIT_FIT * area.height, 9);
    // Saturn's orbit shows as arcs at a wide frame's sides, past its top and bottom.
    expect(marks[5].r).toBeLessThan(area.width / 2);
    expect(marks[5].r).toBeGreaterThan(area.height / 2);
  });

  it("draws the orbits in one after another, innermost first, all by the turn's end", () => {
    expect(rings(0.3).every((m) => m.drawn === 0)).toBe(true);
    for (const shown of [0.4, 0.55, 0.7, 0.85]) {
      const drawn = rings(shown).map((m) => m.drawn);
      expect(drawn[0]).toBeGreaterThan(0);
      drawn.slice(1).forEach((d, k) => expect(d).toBeLessThanOrEqual(drawn[k]));
    }
    expect(rings(1).every((m) => m.drawn === 1)).toBe(true);
    const unturned = viewOf(cameraFor(1.8), PROTOTYPE_RADII, row, 1.8);
    expect(orbitRings(unturned, area, PROTOTYPE_ORBITS)).toEqual([]);
  });

  /** A name as drawn: "Mercury" in an 11 px pill. */
  const LABEL = { width: 58, height: 18 };
  const labelBox = (l: { x: number; y: number }): Box => ({
    left: l.x,
    top: l.y,
    right: l.x + LABEL.width,
    bottom: l.y + LABEL.height,
  });
  const overlap = (a: Box, b: Box) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it("names each orbit on its ring, apart, in the frame and clear of the cards", () => {
    const AREAS = [
      { x: 0, y: 64, width: 390, height: 420 },
      { x: 0, y: 0, width: 1366, height: 620 },
      { x: 0, y: 0, width: 1440, height: 828 },
      { x: 0, y: 0, width: 2560, height: 1300 },
    ];
    for (const a of AREAS) {
      const marks = rings(1, a);
      // The step's card at the bottom left, the steps at the top middle.
      const cards: Box[] = [
        {
          left: a.x + 16,
          top: a.y + a.height - 150,
          right: a.x + 400,
          bottom: a.y + a.height - 16,
        },
        {
          left: a.x + a.width / 2 - 220,
          top: a.y + 12,
          right: a.x + a.width / 2 + 220,
          bottom: a.y + 64,
        },
      ];
      const labels = orbitLabels(
        marks,
        a,
        marks.map(() => LABEL),
        cards,
      );
      const shown = labels.flatMap((l, i) => (l.shown ? [{ ...l, i }] : []));
      for (const l of shown) {
        const box = labelBox(l);
        const where = `${PROTOTYPE_ORBITS[l.i].name}, ${a.width} px`;
        expect(box.left, where).toBeGreaterThanOrEqual(a.x);
        expect(box.top, where).toBeGreaterThanOrEqual(a.y);
        expect(box.right, where).toBeLessThanOrEqual(a.x + a.width);
        expect(box.bottom, where).toBeLessThanOrEqual(a.y + a.height);
        for (const card of cards) expect(overlap(box, card), where).toBe(false);
        const m = marks[l.i];
        const center = { x: l.x + LABEL.width / 2, y: l.y + LABEL.height / 2 };
        expect(Math.hypot(center.x - m.x, center.y - m.y), where).toBeCloseTo(m.r, 6);
        expect(l.opacity).toBe(1);
      }
      shown.forEach((l, k) =>
        shown
          .slice(k + 1)
          .forEach((o) => expect(overlap(labelBox(l), labelBox(o)), `${a.width} px`).toBe(false)),
      );
      // The two the scene is about: the last orbit inside the surface, the first outside.
      if (a.width >= 1366) {
        const named = shown.map((l) => PROTOTYPE_ORBITS[l.i].name);
        expect(named, `${a.width} px`).toEqual(expect.arrayContaining(["Mars", "Jupiter"]));
      }
    }
  });

  it("shows no orbit's name before its ring has drawn in", () => {
    const marks = rings(0.5);
    const labels = orbitLabels(
      marks,
      area,
      marks.map(() => LABEL),
    );
    labels.forEach((l, i) => {
      if (marks[i].drawn < 0.85) expect(l.shown).toBe(false);
    });
  });
});

describe("the Sun's place, then the gulf to a star", () => {
  const row = PROTOTYPE_ROW;
  const SUN = 2;
  const BETELGEUSE = 4;
  const PROXIMA = 5;
  const [betelgeuse, earthSun, gulf] = PROTOTYPE_CHAIN_SCENES.slice(-3).map((s) => s.scene);
  const placeFor = (s: Scene) => placeOf(s, row, PROTOTYPE_ORBITS)!;
  const earth = PROTOTYPE_ORBITS.find((o) => o.name === "Earth")!;
  const cameraOf = (s: Scene, aspect: number) =>
    sceneCamera(s, PROTOTYPE_RADII, row, aspect, PROTOTYPE_ORBITS);
  const areaOf = (aspect: number) => ({ x: 0, y: 0, width: 800 * aspect, height: 800 });

  it("places the star off the row, at its distance from the Sun", () => {
    expect(row[PROXIMA] - row[SUN]).toBeCloseTo(PROXIMA_DISTANCE, 3);
    expect(row.slice(0, PROXIMA)).toEqual(rowOf(PROTOTYPE_RADII.slice(0, PROXIMA)));
    expect(bodiesOf(gulf)).toEqual([SUN, PROXIMA]);
  });

  it("cross-fades Betelgeuse to the Sun in its place, and the orbits to Earth's alone", () => {
    const from = placeFor(betelgeuse);
    const to = placeFor(earthSun);
    expect(anchorOf(betelgeuse, earthSun, PROTOTYPE_RADII)).toBe(SUN);
    expect(leastSeconds(from, to)).toBe(TURN_SECONDS);
    const steps = Array.from({ length: 21 }, (_, k) => placeAt(from, to, k / 20)!);
    for (const p of steps) {
      expect(p.rings).toBe(1);
      // It fades where it is, in the Sun's place, never sliding back while it shows.
      if (p.alpha[BETELGEUSE] > 0) expect(p.slide[BETELGEUSE]).toBe(1);
      p.alpha.forEach((a, i) => {
        if (i !== SUN && i !== BETELGEUSE) expect(a).toBe(0);
      });
    }
    const leaving = steps.map((p) => p.alpha[BETELGEUSE]);
    const coming = steps.map((p) => p.alpha[SUN]);
    leaving.slice(1).forEach((a, k) => expect(a).toBeLessThanOrEqual(leaving[k]));
    coming.slice(1).forEach((a, k) => expect(a).toBeGreaterThanOrEqual(coming[k]));
    expect([leaving[0], leaving[20], coming[0], coming[20]]).toEqual([1, 0, 0, 1]);
    // The orbits are measured against whichever shows more.
    expect(steps[0].holder).toBe(BETELGEUSE);
    expect(steps[20].holder).toBe(SUN);
    expect(steps[20].reach).toBe(earth.radius);
    // The other orbits fade out over the flight's first half, as Betelgeuse does; Earth's stays.
    const others = steps.map((p) => p.others);
    others.slice(1).forEach((o, k) => expect(o).toBeLessThanOrEqual(others[k]));
    expect([others[0], others[10], others[20]]).toEqual([1, 0, 0]);
    expect(steps.slice(1).every((p) => p.mark === "Earth")).toBe(true);
  });

  it("draws Earth's orbit alone once it's marked, its name too", () => {
    const aspect = 16 / 10;
    const area = areaOf(aspect);
    const earthAt = PROTOTYPE_ORBITS.indexOf(earth);
    const ringsAt = (s: Scene) =>
      orbitRings(
        viewOf(cameraOf(s, aspect), PROTOTYPE_RADII, row, aspect, placeFor(s)),
        area,
        PROTOTYPE_ORBITS,
      );
    expect(ringsAt(betelgeuse).every((m) => m.kept === 1)).toBe(true);
    const marks = ringsAt(earthSun);
    marks.forEach((m, i) => {
      expect(m.kept).toBe(i === earthAt ? 1 : 0);
      if (i !== earthAt) expect(m.opacity).toBe(0);
    });
    expect(marks[earthAt].opacity).toBe(1);
    const sizes = marks.map(() => ({ width: 40, height: 16 }));
    const labels = orbitLabels(marks, area, sizes);
    expect(labels.map((l) => l.shown)).toEqual(marks.map((_, i) => i === earthAt));
  });

  it("notes only bodies with a note to show", () => {
    const aspect = 16 / 10;
    const view = viewOf(
      cameraOf(earthSun, aspect),
      PROTOTYPE_RADII,
      row,
      aspect,
      placeFor(earthSun),
    );
    const sized = PROTOTYPE_RADII.map(() => ({ width: 120, height: 60 }));
    expect(notePlaces(view, areaOf(aspect), sized)[SUN].shown).toBe(true);
    const none = notePlaces(
      view,
      areaOf(aspect),
      sized.map(() => undefined),
    )[SUN];
    expect(none.shown).toBe(false);
    expect(none.ring).toBeNull();
  });

  it("marks Earth's orbit, with the ruler out to it: 1 au", () => {
    for (const aspect of ASPECTS) {
      const area = areaOf(aspect);
      const view = viewOf(
        cameraOf(earthSun, aspect),
        PROTOTYPE_RADII,
        row,
        aspect,
        placeFor(earthSun),
      );
      expect(view.centers[SUN][0]).toBeCloseTo(0, 12);
      expect(view.shown).toEqual([false, false, true, false, false, false]);
      const marks = orbitRings(view, area, PROTOTYPE_ORBITS);
      const ruler = rulerOf(view, area)!;
      const ring = marks[PROTOTYPE_ORBITS.indexOf(earth)];
      expect(ring.marked).toBe(1);
      expect(marks.filter((m) => m.marked > 0)).toHaveLength(1);
      expect(ruler.x0).toBeCloseTo(area.width / 2, 9);
      expect(ruler.x1 - ruler.x0).toBeCloseTo(ring.r, 9);
      expect(inAu(ruler.length)).toBeCloseTo(1.00000261, 8);
      // Earth's orbit is the frame's, the Sun a point at its middle.
      expect(ring.r).toBeCloseTo(ORBIT_FIT * Math.min(1, aspect) * area.height, 9);
    }
  });

  // As the words measure in the browser: 14rem wide, a figure and two lines.
  const words = { width: 224, height: 66 };

  it("puts its words under the ruler, inside Earth's orbit, on a laptop or larger", () => {
    const size = words;
    for (const [width, height] of [
      [1366, 680],
      [1440, 900],
      [2560, 1300],
    ]) {
      const aspect = width / height;
      const area = { x: 0, y: 0, width, height };
      const view = viewOf(
        cameraOf(earthSun, aspect),
        PROTOTYPE_RADII,
        row,
        aspect,
        placeFor(earthSun),
      );
      const ring = orbitRings(view, area, PROTOTYPE_ORBITS)[PROTOTYPE_ORBITS.indexOf(earth)];
      const ruler = rulerOf(view, area)!;
      const box = wordsPlace(ring, true, area, size);
      expect(box.top).toBeCloseTo(ruler.y + WORDS_GAP, 9);
      expect(box.right - box.left).toBeCloseTo(size.width, 9);
      // Inside the ring, clear of it and of the Sun's spikes, and under the ruler.
      for (const [x, y] of [
        [box.left, box.top],
        [box.right, box.top],
        [box.left, box.bottom],
        [box.right, box.bottom],
      ]) {
        expect(Math.hypot(x - ring.x, y - ring.y)).toBeLessThanOrEqual(ring.r - NOTE_GAP + 1e-9);
      }
      expect(box.left).toBeGreaterThanOrEqual(ring.x + NOTE_MARGIN);
      expect(box.right).toBeLessThanOrEqual(ruler.x1);
      // At the ruler's middle where there's room.
      if (height >= 900)
        expect((box.left + box.right) / 2).toBeCloseTo((ruler.x0 + ruler.x1) / 2, 9);
    }
  });

  it("puts its words beside the ring, at the ruler's height, in a window too short for them inside", () => {
    const [width, height] = [1280, 600];
    const aspect = width / height;
    const area = { x: 0, y: 0, width, height };
    const view = viewOf(
      cameraOf(earthSun, aspect),
      PROTOTYPE_RADII,
      row,
      aspect,
      placeFor(earthSun),
    );
    const ring = orbitRings(view, area, PROTOTYPE_ORBITS)[PROTOTYPE_ORBITS.indexOf(earth)];
    const box = wordsPlace(ring, true, area, words);
    expect(box.left).toBeGreaterThanOrEqual(ring.x + ring.r + WORDS_GAP);
    expect(box.right).toBeLessThanOrEqual(width - NOTE_MARGIN);
    expect((box.top + box.bottom) / 2).toBeCloseTo(rulerOf(view, area)!.y, 9);
  });

  it("lifts the gulf's title over a note in its way, unless that takes it off the frame", () => {
    const area = { x: 0, y: 80, width: 390, height: 760 };
    const title = { left: 55, top: 380, right: 335, bottom: 405 };
    // Nothing in the way: where it was.
    expect(liftedClear(title, [{ left: 0, top: 500, right: 390, bottom: 600 }], area)).toBe(title);
    // The Sun's chip over its point, then another note over that: lifted over both.
    const sun = { left: 38, top: 360, right: 118, bottom: 412 };
    const higher = { left: 100, top: 300, right: 200, bottom: 365 };
    const lifted = liftedClear(title, [sun, higher], area)!;
    expect(lifted.bottom).toBe(higher.top);
    expect(lifted.bottom - lifted.top).toBe(title.bottom - title.top);
    expect([lifted.left, lifted.right]).toEqual([title.left, title.right]);
    // A note reaching up to the frame's top: no room over it.
    expect(liftedClear(title, [{ ...sun, top: 90 }], area)).toBeNull();
  });

  it("puts its words below the ring on a phone, where there's no room inside", () => {
    const area = { x: 0, y: 80, width: 390, height: 760 };
    const ring = { x: 195, y: 460, r: 0.42 * (390 / 760) * 760 };
    const size = { width: 220, height: 70 };
    const box = wordsPlace(ring, true, area, size);
    expect(box.top).toBeCloseTo(ring.y + ring.r + WORDS_GAP, 9);
    expect((box.left + box.right) / 2).toBeCloseTo(ring.x, 9);
    expect(box.bottom).toBeLessThanOrEqual(area.y + area.height - NOTE_MARGIN);
  });

  it("puts a body's words beside its orbits, clear of the cards, else in the area", () => {
    const area = { x: 0, y: 0, width: 1440, height: 900 };
    const ring = { x: 720, y: 450, r: 378 };
    const size = { width: 256, height: 150 };
    const right = wordsPlace(ring, false, area, size);
    expect(right.left).toBeGreaterThanOrEqual(ring.x + ring.r + WORDS_GAP);
    expect(right.right).toBeLessThanOrEqual(area.width - NOTE_MARGIN);
    expect((right.top + right.bottom) / 2).toBeCloseTo(ring.y, 9);
    const card: Box = { left: 1100, top: 300, right: 1440, bottom: 600 };
    const left = wordsPlace(ring, false, area, size, [card]);
    expect(left.right).toBeLessThanOrEqual(ring.x - ring.r - WORDS_GAP);
    expect(left.left).toBeGreaterThanOrEqual(NOTE_MARGIN);
    // A square frame filled by the ring: no clear place, so the ring's right, in the area.
    const square = { x: 0, y: 0, width: 900, height: 900 };
    const kept = wordsPlace({ x: 450, y: 450, r: 430 }, false, square, size);
    expect(kept.right).toBeLessThanOrEqual(square.width - NOTE_MARGIN + 1e-9);
    expect(kept.top).toBeGreaterThanOrEqual(NOTE_MARGIN);
  });

  it("frames the Sun and the star alone, GULF_SPAN of the width apart, on black", () => {
    for (const aspect of ASPECTS) {
      const area = areaOf(aspect);
      const view = viewOf(cameraOf(gulf, aspect), PROTOTYPE_RADII, row, aspect, placeFor(gulf));
      const [sun, star] = [view.centers[SUN][0], view.centers[PROXIMA][0]];
      expect(star - sun).toBeCloseTo(GULF_SPAN * aspect, 9);
      expect(star + sun).toBeCloseTo(0, 9);
      expect(view.shown).toEqual([false, false, true, false, false, true]);
      expect(view.sky).toBe(0);
      const ruler = rulerOf(view, area)!;
      expect(ruler.x1 - ruler.x0).toBeCloseTo(GULF_SPAN * area.width, 6);
      expect(ruler.length).toBe(row[PROXIMA] - row[SUN]);
      // The planets' orbits are far too small to see there.
      expect(orbitRings(view, area, PROTOTYPE_ORBITS).every((m) => m.opacity === 0)).toBe(true);
    }
  });

  it("counts the ruler out to the star as the view pulls back, the sky fading", () => {
    const aspect = 1.8;
    const area = areaOf(aspect);
    const from = placeFor(earthSun);
    const to = placeFor(gulf);
    expect(anchorOf(earthSun, gulf, PROTOTYPE_RADII)).toBe(SUN);
    expect(leastSeconds(from, to)).toBe(GULF_SECONDS);
    expect(leastSeconds(to, from)).toBe(GULF_SECONDS);
    const flight = flightOf(
      cameraOf(earthSun, aspect),
      cameraOf(gulf, aspect),
      row[SUN],
      GULF_SECONDS,
    );
    expect(flight.duration).toBe(GULF_SECONDS);
    const frames = Array.from({ length: 81 }, (_, k) => {
      const t = k / 80;
      const view = viewOf(cameraAt(flight, t), PROTOTYPE_RADII, row, aspect, placeAt(from, to, t));
      return { view, ruler: rulerOf(view, area)! };
    });
    const lengths = frames.map((f) => f.ruler.length);
    const drawn = frames.map((f) => f.ruler.x1 - f.ruler.x0);
    const skies = frames.map((f) => f.view.sky);
    for (let k = 1; k < frames.length; k++) {
      expect(lengths[k]).toBeGreaterThanOrEqual(lengths[k - 1]);
      expect(drawn[k]).toBeGreaterThanOrEqual(drawn[k - 1] - 1e-9);
      expect(skies[k]).toBeLessThanOrEqual(skies[k - 1]);
      // Never more than a fortieth of the flight's growth on screen in a step: no jumps.
      expect(drawn[k] - drawn[k - 1]).toBeLessThan((drawn[80] - drawn[0]) / 20);
      // The row stays gone.
      for (const i of [0, 1, 3, 4]) expect(frames[k].view.alpha[i]).toBe(0);
    }
    expect(lengths[0]).toBe(earth.radius);
    expect(lengths[80]).toBe(row[PROXIMA] - row[SUN]);
    // At the end the ruler reaches the star.
    const last = frames[80];
    const starX = area.width / 2 + last.view.centers[PROXIMA][0] * area.height;
    expect(last.ruler.x1).toBeCloseTo(starX, 6);
  });
});
