import { describe, expect, it } from "vite-plus/test";
import {
  ARM_LABELS,
  ARM_PIECES,
  INNER_END,
  armRadius,
  mapToModel,
  MAX_PIECES,
  OUTER_END,
  modelToMap,
  pieceRadius,
  planePoint,
  R0,
  REID_ARMS,
  SUN,
  Z_SUN,
} from "./model";

const close = (a: number[], b: number[], digits = 9) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));

describe("the model's frame", () => {
  it("puts the Sun 8.15 kpc from the center, toward β = 0, 20.8 pc above the midplane", () => {
    expect(Math.hypot(SUN[0], SUN[1])).toBeCloseTo(R0, 12);
    close(planePoint(R0, 0), [SUN[0], SUN[1], 0]);
    expect(SUN[2]).toBe(Z_SUN);
  });

  it("measures azimuth from the Sun, growing toward l = 90°, the way the Galaxy turns", () => {
    // A quarter turn on, a point on the Sun's circle lies on the l = 90° side of the center.
    const p = planePoint(R0, 90);
    expect(p[0]).toBeCloseTo(0, 12);
    expect(p[1]).toBeCloseTo(R0, 12);
  });

  it("maps the Sun's place on the map to the Sun, and back", () => {
    const sun: [number, number, number] = [-3.2, 7.5, 1.1]; // parsecs from the map's center
    close(mapToModel(sun, sun), SUN);
    const p: [number, number, number] = [1.5, -2, 0.25];
    close(mapToModel(modelToMap(p, sun), sun), p);
  });

  it("puts the galactic center straight ahead of the Sun along the map's x axis", () => {
    // From the Sun, the center is at l = 0 (the map's +x), R0 away, a little below.
    const sun: [number, number, number] = [0, 0, 0];
    close(modelToMap([0, 0, 0], sun), [R0 * 1000, 0, -Z_SUN * 1000], 6);
  });
});

describe("the arms (Reid et al. 2019)", () => {
  const atSun = (key: keyof typeof REID_ARMS) => armRadius(REID_ARMS[key], 0);

  it("puts the Sun between the Sagittarius–Carina and Perseus arms", () => {
    expect(atSun("sagittariusCarina")).toBeLessThan(R0);
    expect(atSun("perseus")).toBeGreaterThan(R0);
    // About 1.3 and 1.9 kpc away, inward and outward.
    expect(R0 - atSun("sagittariusCarina")).toBeCloseTo(1.28, 1);
    expect(atSun("perseus") - R0).toBeCloseTo(1.92, 1);
  });

  it("puts the Sun at the inner edge of the Local arm, within its width", () => {
    const local = REID_ARMS.local;
    const offset = atSun("local") - R0;
    expect(offset).toBeGreaterThan(0);
    expect(offset * Math.cos((local.pitchBelow * Math.PI) / 180)).toBeLessThan(1.5 * local.width);
  });

  it("draws each arm's measured stretch exactly on its fit", () => {
    for (const [key, arm] of Object.entries(REID_ARMS)) {
      const measured = ARM_PIECES.filter((p) => p.arm === key && p.strength === 1);
      for (const piece of measured) {
        for (const beta of [piece.from, (piece.from + piece.to) / 2, piece.to]) {
          expect(pieceRadius(piece, beta)).toBeCloseTo(armRadius(arm, beta), 9);
        }
      }
    }
  });

  it("covers each arm's data with measured stretches, and nothing past it", () => {
    for (const [key, arm] of Object.entries(REID_ARMS)) {
      const measured = ARM_PIECES.filter((p) => p.arm === key && p.strength === 1);
      if (key === "threeKpc") continue; // drawn fainter throughout (strength below 1)
      expect(Math.min(...measured.map((p) => p.from))).toBe(arm.betaMin);
      expect(Math.max(...measured.map((p) => p.to))).toBe(arm.betaMax);
    }
  });

  it("continues each arm without a jump where one stretch meets the next", () => {
    for (const arm of new Set(ARM_PIECES.map((p) => p.arm))) {
      const sorted = ARM_PIECES.filter((p) => p.arm === arm).sort((a, b) => a.from - b.from);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].from !== sorted[i - 1].to) continue;
        const at = sorted[i].from;
        expect(pieceRadius(sorted[i], at)).toBeCloseTo(pieceRadius(sorted[i - 1], at), 9);
      }
    }
  });

  it("joins Norma to the Outer arm a turn later", () => {
    const bridge = ARM_PIECES.find((p) => p.arm === "norma" && p.to === REID_ARMS.norma.betaMin);
    expect(bridge).toBeDefined();
    const end = REID_ARMS.outer.betaMax;
    expect(bridge!.from).toBe(end - 360);
    expect(pieceRadius(bridge!, bridge!.from)).toBeCloseTo(armRadius(REID_ARMS.outer, end), 9);
    expect(bridge!.pitch).toBeGreaterThan(9);
    expect(bridge!.pitch).toBeLessThan(10.5);
  });

  /** The four arms, Norma joined to the Outer arm, without the Local spur or the 3-kpc arms. */
  const MAIN = [["norma", "outer"], ["scutumCentaurus"], ["sagittariusCarina"], ["perseus"]];

  it("runs each of the four arms from the bar to the disk's edge", () => {
    for (const keys of MAIN) {
      const pieces = ARM_PIECES.filter((p) => keys.includes(p.arm));
      const radii = pieces.flatMap((p) => [pieceRadius(p, p.from), pieceRadius(p, p.to)]);
      expect(Math.min(...radii)).toBeCloseTo(INNER_END, 6);
      expect(Math.max(...radii)).toBeCloseTo(OUTER_END, 6);
    }
  });

  it("winds as many arms round the far side as the near: four or more at every azimuth", () => {
    const main = ARM_PIECES.filter((p) => MAIN.flat().includes(p.arm));
    for (let beta = 0; beta < 360; beta += 5) {
      const crossings = main.filter((p) =>
        [-720, -360, 0, 360].some((turn) => {
          const b = beta + turn;
          if (b < p.from || b >= p.to) return false;
          const r = pieceRadius(p, b);
          return r >= INNER_END - 1e-9 && r <= OUTER_END + 1e-9;
        }),
      );
      expect(crossings.length, `β = ${beta}°`).toBeGreaterThanOrEqual(4);
    }
  });

  it("keeps every arm inside the disk", () => {
    for (const piece of ARM_PIECES) {
      for (let beta = piece.from; beta <= piece.to; beta += 1) {
        const r = pieceRadius(piece, beta);
        expect(r).toBeGreaterThan(2.9);
        expect(r).toBeLessThan(16);
      }
    }
  });

  it("fits in the shader, with every piece's range in order and within a turn and a half either way", () => {
    expect(ARM_PIECES.length).toBeLessThanOrEqual(MAX_PIECES);
    for (const piece of ARM_PIECES) {
      expect(piece.to).toBeGreaterThan(piece.from);
      // The shader tries the point's azimuth a turn either side, so -540° to 540°.
      expect(piece.from).toBeGreaterThanOrEqual(-540);
      expect(piece.to).toBeLessThanOrEqual(540);
    }
  });

  it("labels each arm on its own fit", () => {
    for (const { name, at } of ARM_LABELS) {
      const arm = Object.values(REID_ARMS).find((a) => a.name === name)!;
      const beta = (Math.atan2(at[1], -at[0]) * 180) / Math.PI;
      expect(Math.hypot(at[0], at[1])).toBeCloseTo(armRadius(arm, beta), 9);
      expect(beta).toBeGreaterThanOrEqual(arm.betaMin);
      expect(beta).toBeLessThanOrEqual(arm.betaMax);
    }
  });
});
