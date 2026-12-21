import { describe, expect, it } from "vite-plus/test";
import {
  compositionOf,
  massRange,
  MODEL_IDS,
  MODELS,
  radiiAt,
  radiusOn,
  type ModelId,
} from "./models";

describe("the model curves", () => {
  it("are tables of growing mass, each planet no smaller than a lighter one", () => {
    for (const id of MODEL_IDS) {
      const { curve } = MODELS[id];
      expect(curve.length, id).toBeGreaterThan(10);
      for (let i = 1; i < curve.length; i++) {
        expect(curve[i][0], id).toBeGreaterThan(curve[i - 1][0]);
        expect(curve[i][1], id).toBeGreaterThanOrEqual(curve[i - 1][1]);
      }
    }
  });

  it("lie in order of density at every mass they share: iron, Earth-like, rock, water, hydrogen", () => {
    for (const mass of [0.1, 0.5, 1, 3, 10, 30]) {
      const radii = radiiAt(mass);
      const known = MODEL_IDS.filter((id) => radii[id] !== null);
      for (let i = 1; i < known.length; i++) {
        expect(radii[known[i]]!, `${known[i]} at ${mass}`).toBeGreaterThan(radii[known[i - 1]]!);
      }
    }
  });

  it("give back their own rows, and nothing outside them", () => {
    for (const id of MODEL_IDS) {
      const { curve } = MODELS[id];
      const [lightest, heaviest] = massRange(curve);
      const [mass, radius] = curve[Math.floor(curve.length / 2)];
      expect(radiusOn(curve, mass)).toBeCloseTo(radius, 10);
      expect(radiusOn(curve, lightest * 0.99)).toBeNull();
      expect(radiusOn(curve, heaviest * 1.01)).toBeNull();
    }
  });

  it("put Earth on the Earth-like curve, within 2%", () => {
    expect(radiusOn(MODELS.earthLike.curve, 1)).toBeCloseTo(1, 1);
    expect(Math.abs(radiusOn(MODELS.earthLike.curve, 1)! - 1)).toBeLessThan(0.02);
  });

  it("cite where each table comes from", () => {
    const zeng: ModelId[] = ["iron", "earthLike", "rock", "water"];
    for (const id of zeng) expect(MODELS[id].source).toContain("Zeng et al. 2019");
    expect(MODELS.hydrogen.source).toContain("Becker et al. 2014");
  });
});

describe("a planet's composition by the curves", () => {
  it("is rock on or under the rock curve, between up to the water curve, and gas above it", () => {
    const rock = radiusOn(MODELS.rock.curve, 5)!;
    const water = radiusOn(MODELS.water.curve, 5)!;
    expect(compositionOf(5, rock * 0.99)).toBe("rock");
    expect(compositionOf(5, rock)).toBe("rock");
    expect(compositionOf(5, (rock + water) / 2)).toBe("between");
    expect(compositionOf(5, water * 1.01)).toBe("gas");
  });

  it("is denser than iron under the iron curve, its last radius standing past its table", () => {
    const iron = radiusOn(MODELS.iron.curve, 5)!;
    expect(compositionOf(5, iron * 0.99)).toBe("dense");
    expect(compositionOf(5, iron)).toBe("rock");
    const [, heaviest] = massRange(MODELS.iron.curve);
    const last = MODELS.iron.curve[MODELS.iron.curve.length - 1][1];
    expect(compositionOf(heaviest * 2, last * 0.99)).toBe("dense");
    expect(compositionOf(heaviest * 2, last * 1.01)).toBe("rock");
  });

  it("takes water's last radius past its heaviest planet, and sorts nothing smaller past rock's", () => {
    const [, waterHeaviest] = massRange(MODELS.water.curve);
    const waterLast = MODELS.water.curve[MODELS.water.curve.length - 1][1];
    expect(compositionOf(waterHeaviest * 20, waterLast * 1.01)).toBe("gas");
    const [, rockHeaviest] = massRange(MODELS.rock.curve);
    // KOI-2513.01 as the archive gave it on 2026-12-20: 7,310 Earth masses in 2.8 Earth radii.
    expect(compositionOf(7310.053361, 2.80224517)).toBeNull();
    expect(compositionOf(rockHeaviest * 1.1, 3)).toBeNull();
    const [lightest] = massRange(MODELS.water.curve);
    expect(compositionOf(lightest / 2, 0.5)).toBeNull();
  });

  it("puts Earth and Jupiter where they belong", () => {
    expect(compositionOf(1, 1)).toBe("rock");
    expect(compositionOf(317.8, 11.2)).toBe("gas");
  });
});
