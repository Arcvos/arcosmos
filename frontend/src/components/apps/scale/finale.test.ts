import { describe, expect, it } from "vite-plus/test";
import { FLAG_HIDDEN, FLAG_NO_G, RECORD_BYTES } from "#/components/apps/gaia/field/octree";
import { projector } from "#/components/apps/gaia/map";
import { heliocentric } from "#/components/apps/gaia/stars";
import type { NearbyBody, NearbyStar } from "#/components/apps/gaia/types";
import { GULF_SPAN } from "./chain";
import {
  acrossEnds,
  CENTER_AT,
  DISK_RADIUS,
  END,
  finaleStars,
  finaleWords,
  galaxyEnd,
  HELD,
  measureWords,
  openingCamera,
  pullBack,
  SEQUENCE,
  splitNear,
  stageAt,
  sunMarkAt,
  TURN,
  turnAfter,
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

describe("the pull-back", () => {
  it("ends on the whole Galaxy, turned as it began", () => {
    const opening = openingCamera(
      [-0.47, -0.36, 0],
      { width: 1600, height: 900 },
      {
        x: 0,
        y: 0,
        width: 1600,
        height: 900,
      },
    );
    const end = pullBack(opening).at(1);
    const galaxy = galaxyEnd(opening);
    expect(end.distance).toBeCloseTo(galaxy.distance, 3);
    expect(end.pitch).toBeCloseTo(galaxy.pitch, 6);
    expect(end.yaw).toBeCloseTo(opening.yaw, 6);
    end.focus.forEach((v, i) => expect(v).toBeCloseTo(galaxy.focus[i], 3));
    const start = pullBack(opening).at(0);
    expect(start.distance).toBeCloseTo(opening.distance, 9);
  });
});

describe("stageAt", () => {
  it("opens on the two stars and the line alone", () => {
    const first = stageAt(0);
    expect(first.backdrop).toBe(0);
    expect(first.near).toBe(0);
    expect(first.line).toBe(1);
    expect(first.pull).toBe(0);
    expect(first.words.every((w) => w === 0)).toBe(true);
  });

  it("holds the first scene on the two, the line between them and the sky behind", () => {
    expect(SEQUENCE.backdrop[1]).toBeLessThanOrEqual(SEQUENCE.hold);
    expect(HELD).toEqual({
      enter: 1,
      backdrop: 1,
      near: 0,
      line: 1,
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
      pull: 1,
      toCenter: 1,
      across: 1,
      measured: 1,
      words: [1, 1, 1],
    });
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
    const project = projector(galaxyEnd(opening), view);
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
