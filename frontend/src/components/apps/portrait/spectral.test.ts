import { describe, expect, it } from "vite-plus/test";
import {
  blackbodyColor,
  CLASS_COLORS,
  deeperShade,
  laneColor,
  molecularClass,
  parseSpectralType,
  photometricColor,
  typicalTemperature,
} from "./spectral";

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

describe("stars colored by their molecular bands", () => {
  it("tells carbon stars from S stars, and both from late M stars", () => {
    for (const text of ["C7,6e", "C-N5", "C-N:6", "N3", "C5,4"]) {
      expect(molecularClass(parseSpectralType(text)[0])).toBe("carbon");
    }
    for (const text of ["C-R2", "R5", "C2,1", "C-J4.5", "C-H3", "C"]) {
      expect(molecularClass(parseSpectralType(text)[0])).toBe("warm_carbon");
    }
    for (const text of ["S4,7e", "S", "SC", "MS3"]) {
      expect(parseSpectralType(text)[0]).toMatchObject({ letter: "S", size: "giant" });
      expect(molecularClass(parseSpectralType(text)[0])).toBe("S");
    }
    expect(molecularClass(parseSpectralType("M8III:e")[0])).toBe("late_M");
    expect(molecularClass(parseSpectralType("M6III")[0])).toBeNull();
    expect(molecularClass(parseSpectralType("M1-M2Ia-Iab")[0])).toBeNull();
    expect(molecularClass(null)).toBeNull();
  });

  it("gives a blackbody's own colors the blackbody's color", () => {
    // A blackbody's B-V and V-I at the bands' wavelengths, with Bessell et al.'s zero points.
    const planck = (nm: number, kelvin: number) => nm ** -5 / Math.expm1(1.4388e7 / (nm * kelvin));
    for (const kelvin of [2500, 3000, 3600, 4500, 5772, 7500, 10000]) {
      const bv = -2.5 * Math.log10((planck(438, kelvin) / planck(545, kelvin)) * (363.1 / 632));
      const vi = -2.5 * Math.log10((planck(545, kelvin) / planck(798, kelvin)) * (112.6 / 363.1));
      const expected = blackbodyColor(kelvin);
      photometricColor(bv, vi).forEach((channel, i) => {
        expect(Math.abs(channel - expected[i]), `${kelvin} K`).toBeLessThan(0.07);
      });
    }
    // The Sun's colors from its temperature: B-V 0.64, measured 0.65.
    const sun = -2.5 * Math.log10((planck(438, 5772) / planck(545, 5772)) * (363.1 / 632));
    expect(sun).toBeCloseTo(0.64, 2);
  });

  it("draws a carbon star far redder than a blackbody of its temperature", () => {
    const rLep = photometricColor(2.7, 2.7); // Hipparcos
    const blackbody = blackbodyColor(typicalTemperature(parseSpectralType("C7,6e")[0]));
    expect(rLep[0]).toBe(1);
    expect(rLep[1]).toBeLessThan(blackbody[1]);
    expect(rLep[2]).toBeLessThan(blackbody[2] / 2);
    expect(deeperShade(rLep)[1]).toBeLessThan(rLep[1]);
    // A cool carbon star or a late M star without measured colors is still far redder; a
    // warm carbon star, as orange as a K giant, is not.
    for (const c of [CLASS_COLORS.carbon, CLASS_COLORS.late_M]) {
      expect(photometricColor(c.bv, c.vi)[1]).toBeLessThan(blackbody[1]);
    }
    expect(photometricColor(CLASS_COLORS.carbon.bv, CLASS_COLORS.carbon.vi)[2]).toBeLessThan(
      blackbody[2] / 2,
    );
    expect(
      photometricColor(CLASS_COLORS.warm_carbon.bv, CLASS_COLORS.warm_carbon.vi)[1],
    ).toBeGreaterThan(blackbody[1]);
  });
});
