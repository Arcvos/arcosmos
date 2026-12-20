import { describe, expect, it } from "vite-plus/test";
import {
  colorTemperature,
  colorTemperatureFromGRp,
  designation,
  parallaxIsPoor,
  starColor,
  UNKNOWN_COLOR,
} from "./stars";
import { star } from "./testStar";

describe("colorTemperature", () => {
  it("interpolates the main sequence and holds at its ends", () => {
    expect(colorTemperature(0.82)).toBe(5770);
    expect(colorTemperature((0.82 + 0.98) / 2)).toBeCloseTo((5770 + 5280) / 2, 6);
    expect(colorTemperature(-2)).toBe(25000);
    expect(colorTemperature(9)).toBe(1900);
  });

  it("gets cooler as stars get redder", () => {
    for (let c = -0.3; c < 5.7; c += 0.1) {
      expect(colorTemperature(c + 0.1)).toBeLessThan(colorTemperature(c));
    }
  });
});

describe("starColor", () => {
  it("draws red dwarfs redder than the Sun, and a missing color neutral", () => {
    const [r1, , b1] = starColor(0.82);
    const [r2, , b2] = starColor(3.3);
    expect(r2 / b2).toBeGreaterThan(r1 / b1);
    expect(starColor(null)).toEqual(UNKNOWN_COLOR);
  });

  it("falls back to G - RP, the same temperature giving the same color", () => {
    // G2 V: BP - RP 0.823 (the table's 0.82) and G - RP 0.459, both 5770 K.
    expect(colorTemperatureFromGRp(0.459)).toBe(5770);
    expect(starColor(null, 0.459)).toEqual(starColor(0.82));
    // A0 V, Sirius's neighbor in type: blue-white, bluer than the Sun.
    const [r, , b] = starColor(null, -0.02);
    expect(b).toBeGreaterThan(r);
    // BP - RP wins where both are given.
    expect(starColor(0.82, 1.2)).toEqual(starColor(0.82));
  });

  it("gets cooler with G - RP, holding at the table's ends", () => {
    for (let c = -0.1; c < 1.7; c += 0.02) {
      expect(colorTemperatureFromGRp(c + 0.02)).toBeLessThanOrEqual(colorTemperatureFromGRp(c));
    }
    expect(colorTemperatureFromGRp(-1)).toBe(10700);
    expect(colorTemperatureFromGRp(3)).toBe(2380);
  });
});

describe("designation", () => {
  const d = star({ fromSun: 1 }).designations;
  it("prefers GJ with its component, then HIP, Gaia DR3 and CNS5", () => {
    expect(designation({ ...d, gj: "551", component: "C", hip: 70890 })).toBe("GJ 551 C");
    expect(designation({ ...d, hip: 70890, gaia_dr3: "5853498713190525696" })).toBe("HIP 70890");
    expect(designation({ ...d, gaia_dr3: "5853498713190525696" })).toBe(
      "Gaia DR3 5853498713190525696",
    );
    expect(designation({ ...d, cns5: 3591 })).toBe("CNS5 3591");
  });
});

describe("parallaxIsPoor", () => {
  it("flags a parallax error over 20%, and no other", () => {
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, 4.1] }))).toBe(true);
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, 4] }))).toBe(false);
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, null] }))).toBe(false);
    expect(parallaxIsPoor(star({ fromSun: 0, parallax: null }))).toBe(false);
  });
});
