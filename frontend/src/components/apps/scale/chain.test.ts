import { describe, expect, it } from "vite-plus/test";
import { FIT_HEIGHT, layoutAt } from "#/components/apps/sizes/layout";
import {
  ROW_GAP,
  MAX_NOTES,
  MIN_RING,
  NOTE_GAP,
  NOTE_MARGIN,
  RING,
  SOLO,
  TINY,
  anchorOf,
  bodiesOf,
  cameraAt,
  clampCamera,
  flightOf,
  notePlaces,
  panBy,
  rowOf,
  sceneCamera,
  viewOf,
  zoomAbout,
  type NotePlace,
  type Scene,
} from "./chain";
import type { Box } from "#/components/apps/viewport/insets";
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
    const row = rowOf(PROTOTYPE_RADII);
    const view = viewOf(
      sceneCamera(PROTOTYPE_SCENES[3].scene, PROTOTYPE_RADII, row, aspect),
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
    const row = rowOf(PROTOTYPE_RADII);
    for (const a of AREAS.slice(1)) {
      const aspect = a.width / a.height;
      PROTOTYPE_SCENES.forEach(({ scene }, s) => {
        const view = viewOf(
          sceneCamera(scene, PROTOTYPE_RADII, row, aspect),
          PROTOTYPE_RADII,
          row,
          aspect,
        );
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
    const row = rowOf(PROTOTYPE_RADII);
    for (const a of AREAS) {
      const aspect = a.width / a.height;
      PROTOTYPE_SCENES.forEach(({ scene, title }) => {
        const places = notePlaces(
          viewOf(sceneCamera(scene, PROTOTYPE_RADII, row, aspect), PROTOTYPE_RADII, row, aspect),
          a,
          sizes(PROTOTYPE_RADII.length),
        );
        const noted = places.flatMap((place, i) => (place.shown ? [i] : []));
        const own = scene.kind === "solo" ? [scene.body] : [...scene.bodies];
        expect(noted, `${title}, ${a.width} px`).toEqual(own);
        expect(noted.length).toBeLessThanOrEqual(MAX_NOTES);
      });
    }
  });

  it("notes the two largest of more bodies on the frame, and no more", () => {
    // The Sun beside Jupiter, with Earth beside Jupiter too: it had a ring and a note of its own.
    const row = rowOf(PROTOTYPE_RADII);
    const camera = sceneCamera(PROTOTYPE_SCENES[2].scene, PROTOTYPE_RADII, row, aspect);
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
