import { describe, expect, it } from "vite-plus/test";
import { GIANT_MIN, planetSpec, ROCKY_MAX, worldOf } from "./planet";

describe("what a planet is drawn as", () => {
  it("goes by radius: rock, then a Neptune-like world, then a gas giant", () => {
    expect(worldOf(0.31)).toBe("rocky"); // Kepler-37 b
    expect(worldOf(1)).toBe("rocky");
    expect(worldOf(ROCKY_MAX)).toBe("neptune");
    expect(worldOf(2.73)).toBe("neptune"); // GJ 1214 b
    expect(worldOf(3.88)).toBe("neptune"); // Neptune
    expect(worldOf(GIANT_MIN)).toBe("giant");
    expect(worldOf(11.2)).toBe("giant"); // Jupiter
  });

  it("gives every world two colors, linear and within range", () => {
    for (const r of [1, 3, 12]) {
      const spec = planetSpec(r);
      for (const c of [...spec.color, ...spec.band]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }
  });
});
