import { describe, expect, it } from "vite-plus/test";
import { FLAG_HIDDEN, FLAG_NO_G, RECORD_BYTES } from "#/components/apps/gaia/field/octree";
import { projector } from "#/components/apps/gaia/map";
import { heliocentric } from "#/components/apps/nearby/space";
import type { NearbyBody, NearbyStar } from "#/components/apps/nearby/types";
import { GULF_SPAN } from "./chain";
import {
  acrossEnds,
  CENTER_AT,
  DISK_RADIUS,
  driftCoast,
  END,
  finaleStars,
  finaleWords,
  galaxyEnd,
  HELD,
  measureWords,
  openingCamera,
  pullBack,
  ringLabelAt,
  ringPoints,
  RINGS_LY,
  SEQUENCE,
  spaceCamera,
  spaceDrift,
  spaceDriftRate,
  spaceLook,
  splitNear,
  stageAt,
  sunMarkAt,
  swingAt,
  TURN,
  turnAfter,
  turnTo,
} from "./finale";

/** A node of the Gaia field's records (field/octree.ts): a position and flags each. */
function node(stars: { at: [number, number, number]; flags?: number }[]) {
  const bytes = new ArrayBuffer(stars.length * RECORD_BYTES);
  const floats = new Float32Array(bytes);
  const view = new DataView(bytes);
  stars.forEach((s, i) => {
    floats.set(s.at, (i * RECORD_BYTES) / 4);
    view.setFloat32(i * RECORD_BYTES + 12, 5, true);
    view.setInt16(i * RECORD_BYTES + 16, 800, true);
    view.setUint8(i * RECORD_BYTES + 18, s.flags ?? 0);
  });
  return bytes;
}

const flagsOf = (bytes: ArrayBuffer) =>
  Array.from({ length: bytes.byteLength / RECORD_BYTES }, (_, i) =>
    new DataView(bytes).getUint8(i * RECORD_BYTES + 18),
  );
const positionsOf = (bytes: ArrayBuffer) =>
  Array.from({ length: bytes.byteLength / RECORD_BYTES }, (_, i) =>
    Array.from(new Float32Array(bytes, i * RECORD_BYTES, 3)),
  );

describe("splitNear", () => {
  it("hides the stars within the distance and gives them a node of their own", () => {
    const bytes = node([
      { at: [1.2, -0.9, -0.04] },
      { at: [400, 20, 3] },
      { at: [0, 9.5, 0] },
      { at: [0, 0, 10.5] },
    ]);
    const split = splitNear(bytes);
    expect(split.nearCount).toBe(2);
    expect(flagsOf(split.far)).toEqual([FLAG_HIDDEN, 0, FLAG_HIDDEN, 0]);
    expect(positionsOf(split.near!)).toEqual(
      positionsOf(node([{ at: [1.2, -0.9, -0.04] }, { at: [0, 9.5, 0] }])),
    );
    expect(flagsOf(split.near!)).toEqual([0, 0]);
  });

  it("leaves the node as it was", () => {
    const bytes = node([{ at: [1, 1, 1] }, { at: [50, 0, 0] }]);
    splitNear(bytes);
    expect(flagsOf(bytes)).toEqual([0, 0]);
  });

  it("gives the node itself back when none are near", () => {
    const bytes = node([{ at: [50, 0, 0] }, { at: [0, -30, 2] }]);
    const split = splitNear(bytes);
    expect(split.far).toBe(bytes);
    expect(split.near).toBeNull();
    expect(split.nearCount).toBe(0);
  });

  it("leaves alone what the shaders skip anyway", () => {
    const bytes = node([
      { at: [1, 0, 0], flags: FLAG_NO_G },
      { at: [2, 0, 0], flags: FLAG_HIDDEN },
      { at: [3, 0, 0] },
    ]);
    const split = splitNear(bytes);
    expect(split.nearCount).toBe(1);
    expect(flagsOf(split.far)).toEqual([FLAG_NO_G, FLAG_HIDDEN, FLAG_HIDDEN]);
    expect(positionsOf(split.near!)).toEqual([[3, 0, 0]]);
  });
});

describe("openingCamera", () => {
  // The free area as a desktop's frame leaves it, the card on the right.
  const view = { width: 1600, height: 900 };
  const area = { x: 0, y: 120, width: 1200, height: 780 };
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };

  it("frames the two as the gulf scene does: the Sun left, the star right, about the middle", () => {
    const star: [number, number, number] = [-0.47, -0.36, 0];
    const camera = openingCamera(star, view, area);
    const project = projector(camera, view);
    const sun = project([0, 0, 0])!;
    const far = project(star)!;
    const half = (GULF_SPAN * area.width) / 2;
    expect(sun.x).toBeCloseTo(middle.x - half, 6);
    expect(far.x).toBeCloseTo(middle.x + half, 6);
    expect(sun.y).toBeCloseTo(middle.y, 6);
    expect(far.y).toBeCloseTo(middle.y, 6);
  });

  it("does so for Proxima Centauri, tilted by its galactic latitude", () => {
    // The camera keeps the galactic pole up (camera.ts), so a star off the plane can't be
    // level with the Sun: the line tilts by the star's latitude, about 1.9° for Proxima.
    const proxima = heliocentric({ ra: 217.39232147200883, dec: -62.67607511676666 }, 1.30197);
    const camera = openingCamera(proxima, view, area);
    const project = projector(camera, view);
    const sun = project([0, 0, 0])!;
    const far = project(proxima)!;
    expect((sun.x + far.x) / 2).toBeCloseTo(middle.x, 0);
    expect((sun.y + far.y) / 2).toBeCloseTo(middle.y, 0);
    expect(far.x - sun.x).toBeCloseTo(GULF_SPAN * area.width, -1);
    const latitude = Math.asin(proxima[2] / Math.hypot(...proxima));
    const tilt = Math.atan2(sun.y - far.y, far.x - sun.x);
    expect(tilt).toBeCloseTo(latitude, 2);
  });

  it("looks a little down on the plane", () => {
    const camera = openingCamera([1, 1, 0], view, area);
    expect(camera.pitch).toBeGreaterThan(0);
    expect(camera.pitch).toBeLessThan(0.3);
  });
});

describe("the first scene's turn", () => {
  // The free area as a desktop's frame leaves it, the card on the right; and a phone's.
  const frames = [
    { view: { width: 1600, height: 900 }, area: { x: 0, y: 120, width: 1200, height: 780 } },
    { view: { width: 390, height: 844 }, area: { x: 0, y: 64, width: 390, height: 520 } },
  ];
  const proxima = heliocentric({ ra: 217.39232147200883, dec: -62.67607511676666 }, 1.30197);

  it("looks down more, and gives the rings more of the width, in a tall area", () => {
    const [wide, tall] = frames.map(({ area }) => spaceLook(area));
    expect(tall.pitch).toBeGreaterThan(wide.pitch);
    expect(tall.width).toBeGreaterThan(wide.width);
  });

  it("fits the outermost ring in the free area, above the words", () => {
    for (const { view, area } of frames) {
      const project = projector(spaceCamera(proxima, view, area), view);
      const ring = ringPoints(RINGS_LY.at(-1)!).map((p) => project(p)!);
      const xs = ring.map((p) => p.x);
      const ys = ring.map((p) => p.y);
      const width = Math.max(...xs) - Math.min(...xs);
      const share = spaceLook(area).width;
      expect(width).toBeLessThanOrEqual(share * area.width + 0.5);
      expect(width).toBeGreaterThan((share - 0.1) * area.width);
      expect(Math.min(...xs)).toBeGreaterThan(area.x);
      expect(Math.max(...xs)).toBeLessThan(area.x + area.width);
      expect(Math.min(...ys)).toBeGreaterThan(area.y);
      expect(Math.max(...ys)).toBeLessThan(area.y + 0.8 * area.height);
      // An ellipse: the camera looks down on the plane.
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(width * 0.85);
    }
  });

  it("puts the Sun in the middle of the free area, where the ring clears the words", () => {
    const [desktop, phone] = frames;
    const sunOf = ({ view, area }: (typeof frames)[number]) =>
      projector(spaceCamera(proxima, view, area), view)([0, 0, 0])!;
    const sun = sunOf(desktop);
    expect(sun.x).toBeCloseTo(desktop.area.x + desktop.area.width / 2, 6);
    expect(sun.y).toBeCloseTo(desktop.area.y + desktop.area.height / 2, 6);
    // In a tall area the ring may lift it a little, never far.
    const lifted = sunOf(phone);
    expect(lifted.x).toBeCloseTo(phone.area.x + phone.area.width / 2, 6);
    expect(Math.abs(lifted.y - (phone.area.y + phone.area.height / 2))).toBeLessThan(
      phone.area.height * 0.15,
    );
  });

  it("orbits the Sun, which stays put on the screen as the camera drifts", () => {
    const { view, area } = frames[0];
    const at = (drift: number) =>
      projector(spaceCamera(proxima, view, area, drift), view)([0, 0, 0])!;
    const still = at(0);
    for (const drift of [-0.5, -0.1, 0.3]) {
      expect(at(drift).x).toBeCloseTo(still.x, 6);
      expect(at(drift).y).toBeCloseTo(still.y, 6);
    }
  });

  it("turns so the star runs back into the picture, beyond the outermost ring", () => {
    const { view, area } = frames[0];
    const camera = spaceCamera(proxima, view, area);
    const project = projector(camera, view);
    const sun = project([0, 0, 0])!;
    const star = project(proxima)!;
    expect(star.depth).toBeGreaterThan(sun.depth);
    // Proxima is 4.25 light-years out: just beyond the 4 light-year ring.
    expect(Math.hypot(proxima[0], proxima[1]) * 3.2615637771674333).toBeGreaterThan(
      RINGS_LY.at(-1)!,
    );
    // The line between them leaves the Sun upward on the screen.
    expect(star.y).toBeLessThan(sun.y);
  });

  it("puts each ring's label on the side of the Sun away from the star", () => {
    for (const ly of RINGS_LY) {
      const at = ringLabelAt(ly, proxima);
      expect(Math.hypot(at[0], at[1]) * 3.2615637771674333).toBeCloseTo(ly, 9);
      expect(at[0] * proxima[0] + at[1] * proxima[1]).toBeLessThan(0);
      expect(at[2]).toBe(0);
    }
  });

  it("swings from the opening camera to the turned one", () => {
    const { view, area } = frames[0];
    const from = openingCamera(proxima, view, area);
    const to = spaceCamera(proxima, view, area);
    const start = turnTo(from, to, 0);
    const end = turnTo(from, to, 1);
    expect(start.distance).toBeCloseTo(from.distance, 9);
    expect(end.distance).toBeCloseTo(to.distance, 9);
    expect(end.yaw).toBeCloseTo(to.yaw, 9);
    expect(end.pitch).toBeCloseTo(to.pitch, 9);
    end.focus.forEach((v, i) => expect(v).toBeCloseTo(to.focus[i], 9));
  });

  it("sways on the way it swung, from standing still, and back", () => {
    const { view, area } = frames[0];
    const swung = Math.sign(
      spaceCamera(proxima, view, area).yaw - openingCamera(proxima, view, area).yaw,
    );
    expect(spaceDrift(0)).toBe(0);
    expect(Math.sign(spaceDrift(5))).toBe(swung);
    const rate = (f: (s: number) => number, s: number) => (f(s + 0.001) - f(s)) / 0.001;
    expect(Math.abs(rate(spaceDrift, 0))).toBeLessThan(0.001);
    // Bounded, and back where it began a sway later.
    let most = 0;
    for (let t = 0; t < 200; t += 0.5) most = Math.max(most, Math.abs(spaceDrift(t)));
    expect(most).toBeLessThan(0.5);
    expect(most).toBeGreaterThan(0.2);
    const back = [...Array(100).keys()].find((t) => t > 0 && Math.abs(spaceDrift(t)) < 1e-9);
    expect(back).toBeDefined();
    for (const t of [3, 17, 31, 44]) expect(spaceDriftRate(t)).toBeCloseTo(rate(spaceDrift, t), 3);
  });

  it("slows the sway to a stop as the camera pulls back", () => {
    const rate = (f: (s: number) => number, s: number) => (f(s + 0.001) - f(s)) / 0.001;
    const coast = (s: number) => driftCoast(s, -0.02);
    expect(coast(0)).toBe(0);
    expect(rate(coast, 0)).toBeCloseTo(-0.02, 4);
    expect(Math.abs(rate(coast, 20))).toBeLessThan(1e-5);
  });
});

describe("the pull-back", () => {
  it("ends on the whole Galaxy, turned as it began", () => {
    const view = { width: 1600, height: 900 };
    const area = { x: 0, y: 0, width: 1600, height: 900 };
    const opening = openingCamera([-0.47, -0.36, 0], view, area);
    const end = pullBack(opening, view, area).at(1);
    const galaxy = galaxyEnd(opening, view, area);
    expect(end.distance).toBeCloseTo(galaxy.distance, 3);
    expect(end.pitch).toBeCloseTo(galaxy.pitch, 6);
    expect(end.yaw).toBeCloseTo(opening.yaw, 6);
    end.focus.forEach((v, i) => expect(v).toBeCloseTo(galaxy.focus[i], 3));
    const start = pullBack(opening, view, area).at(0);
    expect(start.distance).toBeCloseTo(opening.distance, 9);
  });
});

describe("stageAt", () => {
  it("opens on the two stars and the line alone", () => {
    const first = stageAt(0);
    expect(first.backdrop).toBe(0);
    expect(first.near).toBe(0);
    expect(first.line).toBe(1);
    expect(first.rings).toBe(0);
    expect(first.space).toBe(0);
    expect(first.pull).toBe(0);
    expect(first.words.every((w) => w === 0)).toBe(true);
  });

  it("holds the first scene on the two, the line between them, the sky, the rings and its words", () => {
    expect(SEQUENCE.backdrop[1]).toBeLessThanOrEqual(SEQUENCE.hold);
    expect(SEQUENCE.rings[1]).toBeLessThanOrEqual(SEQUENCE.hold);
    expect(SEQUENCE.swing[1]).toBeLessThanOrEqual(SEQUENCE.hold);
    expect(HELD).toEqual({
      enter: 1,
      backdrop: 1,
      near: 0,
      line: 1,
      rings: 1,
      space: 1,
      pull: 0,
      toCenter: 0,
      across: 0,
      measured: 1,
      words: [0, 0, 0],
    });
  });

  it("starts the second scene's words, then pulls back, then measures, then turns", () => {
    expect(SEQUENCE.hold).toBeLessThan(SEQUENCE.words[0]);
    expect(SEQUENCE.words[0]).toBeLessThanOrEqual(SEQUENCE.line[0]);
    expect(SEQUENCE.words[1]).toBeLessThanOrEqual(SEQUENCE.pull[0]);
    expect(SEQUENCE.pull[1]).toBeLessThanOrEqual(SEQUENCE.toCenter[0]);
    expect(SEQUENCE.words[2]).toBe(SEQUENCE.toCenter[0]);
    expect(SEQUENCE.toCenter[1]).toBeLessThanOrEqual(SEQUENCE.across[0]);
    expect(SEQUENCE.across[1]).toBeLessThan(SEQUENCE.turn);
    const arrived = stageAt(SEQUENCE.pull[1]);
    expect(arrived.pull).toBe(1);
    expect(arrived.toCenter).toBe(0);
    expect(stageAt(SEQUENCE.across[0]).toCenter).toBe(1);
    expect(stageAt(SEQUENCE.across[0]).across).toBe(0);
    const settled = stageAt(SEQUENCE.near[1]);
    expect(settled.backdrop).toBe(1);
    expect(settled.near).toBe(1);
    expect(settled.line).toBe(0);
    expect(stageAt(SEQUENCE.pull[0]).line).toBe(0);
  });

  it("says its words as the camera starts to swing, and the rings come in as it rises", () => {
    expect(SEQUENCE.backdrop[0]).toBeLessThan(SEQUENCE.space);
    expect(SEQUENCE.space).toBeLessThan(SEQUENCE.swing[0]);
    expect(SEQUENCE.swing[0]).toBeLessThan(SEQUENCE.rings[0]);
    expect(swingAt(SEQUENCE.swing[0])).toBe(0);
    expect(swingAt(SEQUENCE.hold)).toBe(1);
  });

  it("hands the first scene's words and rings over to the second's", () => {
    // Its words go as the second's first line comes in, in their place.
    expect(SEQUENCE.words[0]).toBeLessThan(SEQUENCE.hold + 0.5);
    expect(stageAt(SEQUENCE.words[0] + 1).space).toBe(0);
    // The rings go with the line between the two, as the neighbors come in.
    expect(stageAt(SEQUENCE.line[1]).rings).toBe(0);
    expect(stageAt(SEQUENCE.line[0]).rings).toBe(1);
    // Up to the hold, neither steps back; past it, neither comes back.
    let last = stageAt(0);
    for (let t = 0.1; t < 35; t += 0.1) {
      const now = stageAt(t);
      if (t <= SEQUENCE.hold) {
        expect(now.rings).toBeGreaterThanOrEqual(last.rings);
        expect(now.space).toBeGreaterThanOrEqual(last.space);
      } else if (t > SEQUENCE.hold + 0.1) {
        expect(now.rings).toBeLessThanOrEqual(last.rings);
        expect(now.space).toBeLessThanOrEqual(last.space);
      }
      last = now;
    }
  });

  it("never steps back as time goes on", () => {
    let last = stageAt(0);
    for (let t = 0.1; t < 35; t += 0.1) {
      const now = stageAt(t);
      expect(now.backdrop).toBeGreaterThanOrEqual(last.backdrop);
      expect(now.near).toBeGreaterThanOrEqual(last.near);
      expect(now.pull).toBeGreaterThanOrEqual(last.pull);
      expect(now.toCenter).toBeGreaterThanOrEqual(last.toCenter);
      expect(now.across).toBeGreaterThanOrEqual(last.across);
      expect(now.line).toBeLessThanOrEqual(last.line);
      now.words.forEach((w, i) => expect(w).toBeGreaterThanOrEqual(last.words[i]));
      last = now;
    }
  });

  it("ends with everything in", () => {
    expect(END).toEqual({
      enter: 1,
      backdrop: 1,
      near: 1,
      line: 0,
      rings: 0,
      space: 0,
      pull: 1,
      toCenter: 1,
      across: 1,
      measured: 1,
      words: [1, 1, 1],
    });
  });
});

describe("the whole Galaxy's view", () => {
  const frames = [
    { width: 2560, height: 1440 },
    { width: 1440, height: 900 },
    { width: 1366, height: 680 },
    { width: 390, height: 844 },
  ];
  const opening = openingCamera([-0.47, -0.36, 0], frames[0], { x: 0, y: 0, ...frames[0] });
  const diskBox = (view: { width: number; height: number }, yaw = 0) => {
    const area = { x: 0, y: 0, ...view };
    const camera = galaxyEnd({ ...opening, yaw: opening.yaw + yaw }, view, area);
    const project = projector(camera, view);
    const edge = Array.from({ length: 96 }, (_, i) => {
      const a = (2 * Math.PI * i) / 96;
      const r = DISK_RADIUS * 1000;
      return project([
        CENTER_AT[0] + r * Math.cos(a),
        CENTER_AT[1] + r * Math.sin(a),
        CENTER_AT[2],
      ])!;
    });
    const xs = edge.map((p) => p.x);
    const ys = edge.map((p) => p.y);
    return {
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
      center: project(CENTER_AT)!,
    };
  };

  it("puts the disk, not its center, in the middle of the frame, and fits it", () => {
    for (const view of frames) {
      const { x0, x1, y0, y1, center } = diskBox(view);
      expect((y0 + y1) / 2).toBeCloseTo(view.height / 2, 0);
      expect(y1 - y0).toBeLessThanOrEqual(0.92 * view.height + 1);
      // The line across it ends inside the frame, on a phone too.
      expect(x0).toBeGreaterThan(0);
      expect(x1).toBeLessThan(view.width);
      expect(center.x).toBeCloseTo(view.width / 2, 6);
      // The near side is drawn larger, so the center sits above the middle.
      expect(center.y).toBeLessThan(view.height / 2);
    }
  });

  it("keeps the center still on the screen as the camera turns", () => {
    const view = frames[1];
    const still = diskBox(view).center;
    for (const yaw of [0.4, 1.7, -2.5]) {
      const turned = diskBox(view, yaw).center;
      expect(turned.x).toBeCloseTo(still.x, 6);
      expect(turned.y).toBeCloseTo(still.y, 6);
    }
  });
});

describe("the lines over the whole Galaxy", () => {
  const view = { width: 1440, height: 900 };
  const opening = openingCamera([-0.47, -0.36, 0], view, { x: 0, y: 0, ...view });

  it("measures from the Sun to the center the Galaxy is drawn with", () => {
    // The model's center is R0 = 8.15 kpc toward l = 0, 20.8 pc below the Sun.
    expect(CENTER_AT[0]).toBeCloseTo(8150, 6);
    expect(CENTER_AT[1]).toBeCloseTo(0, 6);
    expect(CENTER_AT[2]).toBeCloseTo(-20.8, 6);
    expect(measureWords().toCenter).toBe("27,000 light-years");
  });

  it("crosses the disk through its center, level in the whole Galaxy's view", () => {
    const [left, right] = acrossEnds(opening.yaw);
    left.forEach((v, i) => expect((v + right[i]) / 2).toBeCloseTo(CENTER_AT[i], 6));
    expect(Math.hypot(right[0] - left[0], right[1] - left[1])).toBeCloseTo(
      2 * DISK_RADIUS * 1000,
      6,
    );
    expect(left[2]).toBeCloseTo(CENTER_AT[2], 9);
    const project = projector(galaxyEnd(opening, view, { x: 0, y: 0, ...view }), view);
    const a = project(left)!;
    const b = project(right)!;
    const center = project(CENTER_AT)!;
    expect(a.x).toBeLessThan(b.x);
    expect(a.y).toBeCloseTo(b.y, 6);
    expect(center.y).toBeCloseTo(a.y, 6);
    expect((a.x + b.x) / 2).toBeCloseTo(center.x, 6);
    // On screen, inside the frame.
    expect(a.x).toBeGreaterThan(0);
    expect(b.x).toBeLessThan(view.width);
    expect(measureWords().across).toBe("About 100,000 light-years across");
  });
});

describe("turnAfter", () => {
  it("starts from standing still and comes up to the viewer's turn", () => {
    expect(turnAfter(0)).toBe(0);
    expect(turnAfter(-1)).toBe(0);
    const rate = (s: number) => (turnAfter(s + 0.001) - turnAfter(s)) / 0.001;
    expect(rate(0)).toBeLessThan(TURN * 0.01);
    expect(rate(20)).toBeCloseTo(TURN, 4);
    expect(turnAfter(10, false)).toBeCloseTo(TURN * 10, 12);
  });
});

describe("sunMarkAt", () => {
  it("shows the Sun's marker only once it's a point among the stars", () => {
    expect(sunMarkAt(2)).toBe(0);
    expect(sunMarkAt(300)).toBe(0);
    expect(sunMarkAt(3000)).toBe(1);
    expect(sunMarkAt(44_000)).toBe(1);
    expect(sunMarkAt(1000)).toBeGreaterThan(0);
    expect(sunMarkAt(1000)).toBeLessThan(1);
  });
});

describe("finaleWords", () => {
  it("gives the Sun's distance from the center the Galaxy is drawn with", () => {
    const words = finaleWords();
    expect(words).toHaveLength(SEQUENCE.words.length);
    expect(words[2]).toContain("27,000 light-years");
  });
});

/** A nearby star with only what these tests need; the rest empty. */
function row(fields: {
  record: string;
  name?: string;
  ra?: number;
  dec?: number;
  fromSun: number;
  gaia?: string;
}): NearbyStar {
  return {
    object: fields.name
      ? {
          id: `id-${fields.name}`,
          canonical_name: fields.name,
          object_type: "star",
          matched_by: "catalog_record",
        }
      : null,
    designations: {
      cns5: Number(fields.record),
      gj: null,
      component: null,
      hip: null,
      gaia_dr3: fields.gaia ?? null,
    },
    position:
      fields.ra === undefined
        ? null
        : { ra: fields.ra, dec: fields.dec!, unit: "deg", frame: "ICRS", epoch: 2016 },
    parallax: null,
    distance: { value: fields.fromSun, unit: "pc", uncertainty: null },
    distance_from_sun: { value: fields.fromSun, unit: "pc", uncertainty: null },
    planet_count: 0,
    photometry: {
      g_mag: null,
      bp_mag: null,
      rp_mag: null,
      bp_rp: { value: 1.5, unit: "mag", uncertainty: null },
      absolute_g_mag: { value: 10, unit: "mag", uncertainty: null, parallax_uncertainty: null },
      g_mag_from_hip: null,
      g_rp_from_hip: null,
      absolute_g_mag_from_hip: null,
    },
    source: { catalog: "cns5", release: "2023", record: fields.record },
  } as NearbyStar;
}

describe("finaleStars", () => {
  const body = {
    data: [
      row({ record: "0", name: "Sun", fromSun: 0 }),
      row({
        record: "3591",
        name: "Proxima Centauri",
        ra: 217.39232147200883,
        dec: -62.67607511676666,
        fromSun: 1.3019705311704333,
        gaia: "5853498713190525696",
      }),
      row({
        record: "3627",
        name: "alf Cen",
        ra: 219.9204081301028,
        dec: -60.83514521897498,
        fromSun: 1.3248367181601524,
      }),
      row({ record: "9000", ra: 10, dec: 20, fromSun: 12, gaia: "1234" }),
    ],
    metadata: {
      center: {
        object: { id: "id-Sun", canonical_name: "Sun", object_type: "star" },
        via: "target",
        position: null,
        distance_from_sun: { value: 0, unit: "pc", uncertainty: null },
        source: { catalog: "cns5", release: "2023", record: "0" },
      },
      query: { radius: { value: 20, unit: "ly", pc: 6.1319 } },
    },
  } as unknown as NearbyBody;

  it("sets the star across the gulf apart from the rest, by distance", () => {
    const stars = finaleStars(body, null, "id-Proxima Centauri")!;
    expect(stars.star.label).toBe("Proxima Centauri");
    expect(stars.sun.position).toEqual([0, 0, 0]);
    expect(stars.near.map((s) => s.label)).toEqual(["alf Cen"]);
    expect(stars.far.map((s) => s.key)).toEqual(["cns5:9000"]);
  });

  it("gives the Gaia viewer every star once, the Sun drawn as it draws it", () => {
    const stars = finaleStars(body, null, "id-Proxima Centauri")!;
    expect(stars.all.map((s) => s.key).sort()).toEqual(
      ["cns5:0", "cns5:3591", "cns5:3627", "cns5:9000"].sort(),
    );
    expect(stars.all.filter((s) => s.key === "cns5:0")).toEqual([stars.sun]);
    expect(stars.radiusPc).toBe(6.1319);
  });

  it("hides the catalogs' own stars from the field, by sphere and Gaia id", () => {
    const stars = finaleStars(body, null, "id-Proxima Centauri")!;
    expect(stars.hidden.spheres).toEqual([{ center: [0, 0, 0], radius: 6.1319 }]);
    expect(stars.hidden.ids).toEqual(new Set([1234n, 5853498713190525696n]));
  });

  it("is null when the catalogs' stars don't include the star", () => {
    expect(finaleStars(body, null, "id-Barnard's star")).toBeNull();
  });
});
