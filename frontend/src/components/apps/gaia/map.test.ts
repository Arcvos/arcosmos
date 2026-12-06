import { describe, expect, it } from "vite-plus/test";
import type { BulkStars } from "./allStars";
import { NO_INSETS } from "#/components/apps/viewport/insets";
import { initialCamera, type Camera } from "./camera";
import { modelToMap } from "./galaxy/model";
import {
  CROWD_DIM_PC,
  CROWD_GONE_PC,
  drawMap,
  fieldShown,
  type DrawOptions,
  galaxyView,
  projector,
  scales,
  sizeReference,
  type Scene,
} from "./map";
import type { MapStar, Vec3 } from "./stars";

/** A camera `distance` pc from the map's center, level with the plane. */
function at(distance: number): Camera {
  return { focus: [0, 0, 0], yaw: 0, pitch: 0, distance };
}

/** A scene of `own` stars of its own and `bulk` more, searched to `radiusPc`. */
function scene(radiusPc: number, own: number, bulk = 0, sun: Vec3 = [0, 0, 0]) {
  return {
    radiusPc,
    sun,
    stars: Array.from({ length: own }) as MapStar[],
    bulk: bulk ? ({ data: { count: bulk } } as unknown as BulkStars) : null,
  };
}

/** Every star in the nearby-stars table, around the Sun, as "All" draws it. */
const everything = scene(100, 1_000, 332_004);

/** Distances from 1 pc to 75 kpc, a few per factor of ten. */
const distances = Array.from({ length: 50 }, (_, i) => 10 ** (i / 10));

describe("scales", () => {
  it("fades a small sphere's stars once it shrinks to a speck", () => {
    const small = scene(3, 12);
    expect(scales(at(100), small).stars).toBe(1);
    expect(scales(at(300), small).stars).toBeGreaterThan(0);
    expect(scales(at(500), small).stars).toBe(0);
  });

  it("shows every star in the table in full from All's opening view", () => {
    expect(scales(initialCamera(100), everything).stars).toBeCloseTo(1, 2);
    // A center 100 pc from the Sun, the camera on the far side: nearly all of it.
    const offset = scene(100, 1_000, 332_004, [-100, 0, 0]);
    expect(scales(initialCamera(100), offset).stars).toBeGreaterThan(0.9);
  });

  it("hides every star in the table well before the Galaxy fills the view", () => {
    expect(scales(at(CROWD_GONE_PC), everything).stars).toBe(0);
    expect(scales(at(8_000), everything).stars).toBe(0);
    expect(scales(at(44_000), everything).stars).toBe(0);
  });

  it("never brightens the crowd's disc as the camera pulls back", () => {
    // The disc's area falls with the square of the distance, its light with `stars`.
    let last = Infinity;
    for (const d of distances.filter((d) => d >= CROWD_DIM_PC)) {
      const brightness = scales(at(d), everything).stars * d * d;
      expect(brightness).toBeLessThanOrEqual(last * (1 + 1e-9));
      last = brightness;
    }
  });

  it("measures a crowd from the Sun, so a long exploration keeps its stars", () => {
    // 30,000 stars explored around a 10 ly search, the camera 60 pc out: as without them.
    const explored = scene(3, 30_000);
    const plain = scene(3, 12);
    expect(scales(at(60), explored).stars).toBe(scales(at(60), plain).stars);
  });

  it("never shows the grid or the names without the stars", () => {
    for (const s of [scene(3, 12), scene(30, 10_000), everything]) {
      for (const d of distances) {
        const show = scales(at(d), s);
        expect(show.grid).toBeLessThanOrEqual(show.stars);
      }
    }
  });
});

describe("fieldShown", () => {
  const sun = scene(6, 12);
  const center = modelToMap([0, 0, 0], sun.sun);
  /** The camera orbiting `focus` from `distance` pc. */
  const around = (focus: Vec3, distance: number): Camera => ({ ...at(distance), focus });

  it("shows the field in full up close, around the Sun or the galactic center alike", () => {
    expect(fieldShown(at(20), sun, 20_000)).toBe(1);
    expect(fieldShown(around(center, 20), sun, 20_000)).toBe(1);
    expect(fieldShown(around(center, 1_000), sun, 20_000)).toBe(1);
  });

  it("gives way to the model as the camera pulls back to see the Galaxy whole", () => {
    let last = 1;
    for (const d of distances) {
      const shown = fieldShown(around(center, d), sun, 20_000);
      expect(shown).toBeLessThanOrEqual(last);
      last = shown;
    }
    expect(fieldShown(around(center, 8_000), sun, 20_000)).toBe(0);
    expect(fieldShown(around(center, 44_000), sun, 20_000)).toBe(0);
  });

  it("gives way where the focus leaves the octree's reach", () => {
    const far: Vec3 = [0, 30_000, 0];
    expect(fieldShown(around(far, 100), sun, 20_000)).toBe(0);
    expect(fieldShown(around(far, 100), sun, 40_000)).toBe(1);
    // Until the index says how far it reaches, only the zoom counts.
    expect(fieldShown(around(far, 100), sun, null)).toBe(1);
  });

  it("keeps the Milky Way behind as quiet as the field shows, giving the field its light", () => {
    const view = { width: 1440, height: 900 };
    const s = { ...sun, hovered: null, bare: false } as unknown as Scene;
    const close = galaxyView(
      around(center, 1_000),
      view,
      s,
      fieldShown(around(center, 1_000), s, 20_000),
    );
    expect(close.quiet).toBe(1);
    expect(close.field).toBe(1);
    const whole = galaxyView(
      around(center, 44_000),
      view,
      s,
      fieldShown(around(center, 44_000), s, 20_000),
    );
    expect(whole.quiet).toBe(0);
    expect(whole.field).toBe(0);
    // Without a field, the model's light is the map's backdrop, as in the neighborhood.
    expect(galaxyView(around(center, 1_000), view, s).field).toBe(0);
  });
});

/**
 * A 2D context that keeps what's drawn on it: each circle stroked (its middle, radius and
 * alpha) and each text filled.
 */
function recorder() {
  const rings: { x: number; y: number; r: number; alpha: number }[] = [];
  const texts: { text: string; alpha: number; x: number }[] = [];
  let arc: { x: number; y: number; r: number } | null = null;
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const methods: Record<string, (...args: never[]) => unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    beginPath: () => {
      arc = null;
    },
    arc: (x: number, y: number, r: number) => {
      arc = { x, y, r };
    },
    stroke: () => {
      if (!arc) return;
      const alpha = Number(/\/ ([\d.]+)\)/.exec(String(state.strokeStyle))?.[1] ?? 1);
      rings.push({ ...arc, alpha });
    },
    fillText: (text: string, x: number) => {
      texts.push({ text, alpha: Number(state.globalAlpha), x });
    },
  };
  const ctx = new Proxy(state, {
    get: (target, key: string) => methods[key] ?? (key in target ? target[key] : () => {}),
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, rings, texts };
}

/** A star of the map's own, drawn as a point of light. */
function point(key: string, label: string, position: Vec3): MapStar {
  return {
    key,
    position,
    color: [255, 240, 220],
    size: 3,
    hollow: false,
    host: false,
    uncertain: false,
    label,
    named: true,
    popular: false,
    point: { absG: 1, bpRp: 0.8 },
  };
}

describe("drawMap", () => {
  const view = { width: 1200, height: 800 };
  const camera = initialCamera(6);
  const sirius = point("cns5:1676", "Sirius", [1, 0.5, 0]);
  const vega = point("hip:91262", "Vega", [-2, 1, 1]);
  const base: Scene = {
    stars: [sirius, vega],
    radiusPc: 6,
    sun: [0, 0, 0],
    selected: null,
    hovered: null,
    measure: null,
  };
  const draw = (scene: Scene, options: DrawOptions = {}) => {
    const r = recorder();
    drawMap(r.ctx, view, camera, scene, { gpuStars: true, ...options });
    return r;
  };
  const onScreen = (star: MapStar) =>
    projector(camera, view, sizeReference(base.radiusPc))(star.position)!;

  it("rings and names the picked star, with nothing hovered", () => {
    const { rings, texts } = draw({ ...base, selected: sirius.key });
    const at = onScreen(sirius);
    expect(rings).toHaveLength(1);
    expect(rings[0].x).toBeCloseTo(at.x);
    expect(rings[0].y).toBeCloseTo(at.y);
    expect(rings[0].alpha).toBe(1);
    expect(texts.map((t) => t.text)).toEqual(["Sirius"]);
  });

  it("rings the hovered star fainter than the picked one, and the picked once when hovered", () => {
    const both = draw({ ...base, selected: sirius.key, hovered: vega.key });
    expect(both.rings.map((r) => r.alpha)).toEqual([1, 0.55]);
    expect(both.texts.map((t) => t.text).sort()).toEqual(["Sirius", "Vega"]);
    const same = draw({ ...base, selected: sirius.key, hovered: sirius.key });
    expect(same.rings.map((r) => r.alpha)).toEqual([1]);
  });

  it("names the landmarks with nothing picked, by the landmark's name", () => {
    const garnet: MapStar = { ...point("gaia:7-1/42", "", [3, -1, 2]), field: true };
    const { rings, texts } = draw({
      ...base,
      landmarks: [vega, { ...garnet, label: "Garnet Star" }],
      // The field's hovered star stands in the scene with its designation yet to load.
      hovered: garnet.key,
      extra: [garnet],
    });
    expect(texts.map((t) => t.text).sort()).toEqual(["Garnet Star", "Vega"]);
    expect(rings).toHaveLength(1);
  });

  it("fades rings and names with the points of light, not before", () => {
    const scene = { ...base, selected: sirius.key, landmarks: [vega] };
    // Far past where the map's own stars would fade, the GPU still draws them.
    const far = { ...camera, distance: 2_000 };
    const r = recorder();
    drawMap(r.ctx, view, far, scene, { gpuStars: true, points: 1 });
    expect(r.rings[0]?.alpha).toBe(1);
    const gone = draw(scene, { points: 0 });
    expect(gone.rings.map((x) => x.alpha)).toEqual([0]);
    expect(gone.texts).toEqual([]);
  });

  it("names no landmark the inspector hides, and puts no name under it that fits beside it", () => {
    const [hidden, shown] = onScreen(vega).x < onScreen(sirius).x ? [vega, sirius] : [sirius, vega];
    // The inspector's edge just past the hidden star.
    const free = { ...NO_INSETS, left: onScreen(hidden).x + 1 };
    const landmarks = draw({ ...base, landmarks: [vega, sirius] }, { free });
    expect(landmarks.texts.map((t) => t.text)).toEqual([shown.label]);
    // Picked, it's named all the same, beside the inspector.
    const picked = draw({ ...base, selected: hidden.key }, { free });
    expect(picked.texts.map((t) => t.text)).toEqual([hidden.label]);
    expect(picked.texts[0].x).toBeGreaterThan(free.left);
  });

  it("draws neither ring nor name with the interface hidden", () => {
    const { rings, texts } = draw({ ...base, selected: sirius.key, landmarks: [vega], bare: true });
    expect(rings).toEqual([]);
    expect(texts).toEqual([]);
  });
});
