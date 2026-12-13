import { describe, expect, it } from "vite-plus/test";
import { FIT_HEIGHT, layoutAt } from "#/components/apps/sizes/layout";
import {
  ROW_GAP,
  MIN_RING,
  RING,
  SOLO,
  TINY,
  anchorOf,
  bodiesOf,
  cameraAt,
  clampCamera,
  flightOf,
  labelPlaces,
  panBy,
  rowOf,
  sceneCamera,
  viewOf,
  zoomAbout,
  type Scene,
} from "./chain";
import { PROTOTYPE_BODIES, PROTOTYPE_SCENES } from "./prototype";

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

/** The prototype's chain, with the radii the API gave on 2026-12-13 (Arcturus 25.36 R☉). */
const PROTOTYPE_RADII = [0.009168, 0.10276, 1, 25.36, 788];
/** Each chain the scene geometry is held on: the one above, and the prototype's. */
const CHAINS = [
  { name: "Earth to Betelgeuse", radii: RADII, scenes: SCENES },
  {
    name: "the prototype",
    radii: PROTOTYPE_RADII,
    scenes: PROTOTYPE_SCENES.map((s) => s.scene),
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
    for (const { radii, scenes } of CHAINS) {
      const row = rowOf(radii);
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
    for (const { name, radii, scenes } of CHAINS) {
      const row = rowOf(radii);
      for (const aspect of ASPECTS) {
        scenes.forEach((scene, s) => {
          const last = Math.max(...(scene.kind === "solo" ? [scene.body] : scene.bodies));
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
    expect(PROTOTYPE_RADII).toHaveLength(PROTOTYPE_BODIES.length);
    const framed = new Set(PROTOTYPE_SCENES.flatMap((s) => bodiesOf(s.scene)));
    expect([...framed].sort((a, b) => a - b)).toEqual(PROTOTYPE_BODIES.map((_, i) => i));
    for (const { scene } of PROTOTYPE_SCENES) {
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

describe("labelPlaces", () => {
  const area = { x: 380, y: 64, width: 1060, height: 760 };
  const aspect = area.width / area.height;

  it("rings a body too small to see and names it above", () => {
    const view = viewOf(sceneCamera(SCENES[3], RADII, ROW, aspect), RADII, ROW, aspect);
    const places = labelPlaces(view, area);
    const sun = places[2];
    expect(view.radii[2] * area.height).toBeLessThan(TINY);
    expect(sun.shown).toBe(true);
    expect(sun.ring).not.toBeNull();
    expect(sun.y).toBeLessThan(sun.ring!.y);
    expect(places[3].shown).toBe(true);
    expect(places[3].ring).toBeNull();
  });

  it("leaves bodies beside a named point of light to it", () => {
    const view = viewOf(sceneCamera(SCENES[3], RADII, ROW, aspect), RADII, ROW, aspect);
    const places = labelPlaces(view, area);
    expect(places[0].shown).toBe(false);
    expect(places[1].shown).toBe(false);
  });

  it("names a body whose center is off the frame at the top, pointing to it", () => {
    // The Sun a frame's width in radius, its left edge a quarter of the way into the right half.
    const scale = aspect / RADII[2];
    const camera = { scale, x: ROW[2] - RADII[2] - aspect / 4 / scale };
    const view = viewOf(camera, RADII, ROW, aspect);
    const right = area.x + area.width;
    expect(area.x + area.width / 2 + view.centers[2][0] * area.height).toBeGreaterThan(right);
    expect(labelPlaces(view, area)[2]).toMatchObject({
      shown: true,
      edge: "right",
      x: right - 12,
      y: area.y + 12,
    });
  });

  it("hides a body that doesn't reach the frame", () => {
    const view = viewOf(sceneCamera(SCENES[0], RADII, ROW, aspect), RADII, ROW, aspect);
    const places = labelPlaces(view, area);
    expect(places[0].shown).toBe(true);
    expect(places[2].shown).toBe(false);
    expect(places[3].shown).toBe(false);
  });

  /** Frames from a short laptop's to a tall monitor's, the inspector open on the left. */
  const AREAS = [
    { x: 380, y: 64, width: 900, height: 600 },
    { x: 380, y: 64, width: 1060, height: 760 },
    { x: 380, y: 64, width: 1700, height: 1000 },
  ];

  it("never draws a ring across another body's disk or ring", () => {
    const row = rowOf(PROTOTYPE_RADII);
    for (const a of AREAS) {
      const aspect = a.width / a.height;
      PROTOTYPE_SCENES.forEach(({ scene }, s) => {
        const view = viewOf(
          sceneCamera(scene, PROTOTYPE_RADII, row, aspect),
          PROTOTYPE_RADII,
          row,
          aspect,
        );
        const places = labelPlaces(view, a);
        const marks = places.flatMap((place, i) => {
          if (!place.shown || place.edge) return [];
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

  it("names only the Sun and Arcturus beside each other, and keeps Earth's ring beside Jupiter", () => {
    const row = rowOf(PROTOTYPE_RADII);
    for (const a of AREAS) {
      const aspect = a.width / a.height;
      const at = (s: number) =>
        labelPlaces(
          viewOf(
            sceneCamera(PROTOTYPE_SCENES[s].scene, PROTOTYPE_RADII, row, aspect),
            PROTOTYPE_RADII,
            row,
            aspect,
          ),
          a,
        );
      expect(at(3).map((place) => place.shown)).toEqual([false, false, true, true, false]);
      const sunBesideJupiter = at(2);
      expect(sunBesideJupiter[0].shown, `${a.height} px`).toBe(true);
      expect(sunBesideJupiter[0].ring).not.toBeNull();
    }
  });
});
