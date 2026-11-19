import { describe, expect, it } from "vite-plus/test";
import { blackbodyColor, laneColor, parseSpectralType, typicalTemperature } from "./spectral";

/** The first component's class, size and typical temperature, rounded to 100 K. */
function read(text: string) {
  const [c] = parseSpectralType(text);
  if (!c) return null;
  return { letter: c.letter, size: c.size, kelvin: Math.round(typicalTemperature(c) / 100) * 100 };
}

describe("parseSpectralType", () => {
  it("reads class, subclass, luminosity class and emission", () => {
    expect(parseSpectralType("M5.5Ve")[0]).toMatchObject({
      letter: "M",
      subclass: 5.5,
      size: "dwarf",
      emission: true,
    });
    expect(read("M5.5 V")).toMatchObject({ letter: "M", size: "dwarf" });
    expect(read("B8Ia")).toMatchObject({ letter: "B", size: "supergiant" });
    expect(read("B1Ia+")).toMatchObject({ letter: "B", size: "hypergiant" });
    expect(read("K0IIIb")).toMatchObject({ letter: "K", size: "giant" });
    expect(read("F8Ib")).toMatchObject({ letter: "F", size: "supergiant" });
  });

  it("reads ranges, alternatives, prefixes and Am notation", () => {
    expect(read("M1-M2Ia-Iab")).toMatchObject({ letter: "M", size: "supergiant" });
    expect(read("G8/K0V")).toMatchObject({ letter: "G", size: "dwarf" });
    expect(read("A0mA1Va")).toMatchObject({ letter: "A", size: "dwarf" });
    expect(read("kA6hA5mF0")).toMatchObject({ letter: "A" });
    expect(read("sdF7")).toMatchObject({ letter: "F", size: "subdwarf" });
  });

  it("reads white dwarfs from their temperature index", () => {
    expect(read("DA1.9")).toEqual({ letter: "D", size: "white_dwarf", kelvin: 26500 });
    expect(read("DA")).toMatchObject({ size: "white_dwarf" });
  });

  it("reads two components of a composite type, but not a trailing +", () => {
    expect(parseSpectralType("G2V+K1V").map((c) => c.letter)).toEqual(["G", "K"]);
    expect(parseSpectralType("L7.5+T0.5").map((c) => c.size)).toEqual([
      "brown_dwarf",
      "brown_dwarf",
    ]);
    expect(parseSpectralType("DA+dM").map((c) => c.letter)).toEqual(["D", "M"]);
    expect(parseSpectralType("M3+")).toHaveLength(1);
  });

  it("reads brown dwarf classes with or without a number", () => {
    for (const text of ["L", "T:", "L/T", "Lpec", "L7.5", "T0.5"]) {
      expect(read(text)?.size).toBe("brown_dwarf");
    }
  });

  // SIMBAD uses these labels in place of an MK type. Each was once misread as a class.
  it("reads labels, not as the class they start with", () => {
    // A luminous blue variable (the Pistol Star, eta Car), not an L dwarf.
    for (const text of ["LBV", "LBV:", "LBVe", "B[e]/LBV", "WNL/LBV"]) {
      const lbv = read(text);
      expect(lbv).toMatchObject({ letter: "LBV", size: "hypergiant" });
      expect(lbv!.kelvin).toBeGreaterThan(10000);
    }
    // An oxygen-rich cool giant, not an O star.
    expect(read("O-rich")).toMatchObject({ letter: "M", size: "giant" });
    expect(read("O-rich")!.kelvin).toBeLessThan(4000);
    // Transients have no star to draw.
    for (const text of ["SNIa", "SNIIP", "SLSN-I", "TDE", "LRN"]) {
      expect(parseSpectralType(text)).toEqual([]);
    }
  });
});

describe("blackbodyColor", () => {
  it("runs from red through white to blue", () => {
    const [r3, , b3] = blackbodyColor(3000);
    const [r10, , b10] = blackbodyColor(10000);
    expect(r3).toBe(1);
    expect(b3).toBeLessThan(0.3);
    expect(b10).toBe(1);
    expect(r10).toBeLessThan(0.8);
  });
});

describe("laneColor", () => {
  it("is redder than a cool star's own color, and a deeper blue than a hot star's", () => {
    for (const kelvin of [3000, 4500, 5772]) {
      const [, g, b] = blackbodyColor(kelvin);
      const [, laneG, laneB] = laneColor(kelvin);
      expect(laneG).toBeLessThan(g);
      expect(laneB).toBeLessThan(b);
    }
    for (const kelvin of [10000, 30000]) {
      const [r, g, b] = blackbodyColor(kelvin);
      const [laneR, laneG, laneB] = laneColor(kelvin);
      expect(laneB).toBe(b);
      expect(laneR).toBeLessThan(r);
      expect(laneG).toBeLessThan(g);
    }
  });
});
