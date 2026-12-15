import { describe, expect, it } from "vite-plus/test";
import {
  blackbodyColor,
  carbonColor,
  CLASS_COLORS,
  colorTemperature,
  deeperShade,
  laneColor,
  molecularClass,
  parseSpectralType,
  photometricColor,
  starColor,
  typicalTemperature,
} from "./spectral";
import { MODEL_COLORS } from "./model-colors";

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

  // Arcturus is K1.5IIIFe-0.5: the e of its metal index once read as emission lines.
  it("reads emission from the e flag alone, not from Fe, He or pec", () => {
    for (const text of ["K1.5IIIFe-0.5", "K0VFe-1", "G8IIIFe+0.5", "A0Vpec", "B3VHe-wk"]) {
      expect(parseSpectralType(text)[0].emission, text).toBe(false);
    }
    expect(parseSpectralType("K1.5IIIFe-0.5")[0]).toMatchObject({ subclass: 1.5, size: "giant" });
    for (const text of ["M5.5Ve", "B2IVne", "B2pe", "M4.5Ve+M5Ve"]) {
      expect(parseSpectralType(text)[0].emission, text).toBe(true);
    }
  });
});

describe("typicalTemperature", () => {
  const kelvin = (text: string) => typicalTemperature(parseSpectralType(text)[0]);

  // van Belle et al. 2021, Table 7: the fits' value (TFIT) at each type of their giants.
  it("gives giants van Belle et al.'s temperatures", () => {
    const table7: [string, number][] = [
      ["G1III", 5166],
      ["G3III", 5061],
      ["G4III", 5008],
      ["G5III", 4955],
      ["G8III", 4797],
      ["K0III", 4692],
      ["K1III", 4639],
      ["K1.25III", 4537],
      ["K1.5III", 4487],
      ["K2III", 4387],
      ["K3III", 4188],
      ["K3.25III", 4138],
      ["K3.5III", 4088],
      ["K4III", 3988],
      ["K5III", 3902],
      ["M0III", 3816],
      ["M1III", 3730],
      ["M2III", 3644],
      ["M3III", 3558],
      ["M4III", 3472],
      ["M5III", 3386],
      ["M5.5III", 3343],
      ["M6III", 3134],
      ["M7III", 3134],
      ["M7.5III", 3134],
      ["M7.75III", 3134],
    ];
    for (const [text, expected] of table7) expect(Math.round(kelvin(text)), text).toBe(expected);
    // Arcturus: an orange giant, not the 5,000 K of a K1.5 dwarf.
    expect(Math.round(kelvin("K1.5IIIFe-0.5"))).toBe(4487);
    expect(kelvin("K1.5V")).toBeGreaterThan(5000);
    // Bright giants take the giants' scale.
    expect(kelvin("K2II")).toBe(kelvin("K2III"));
  });

  // Levesque et al. 2005, Table 5, a row's types each given its value.
  it("gives red supergiants Levesque et al.'s temperatures", () => {
    const table5: [string, number][] = [
      ["K1Ib", 4100],
      ["K1.5Iab", 4100],
      ["K2Ib", 4015],
      ["K3Iab", 4015],
      ["K5Ib", 3840],
      ["M0Iab", 3790],
      ["M1Iab", 3745],
      ["M1.5Ib", 3710],
      ["M2Iab", 3660],
      ["M2.5Ia", 3615],
      ["M3Iab", 3605],
      ["M3.5Ib", 3550],
      ["M4Ia", 3535],
      ["M4.5Iab", 3535],
      ["M5Ib", 3450],
    ];
    for (const [text, expected] of table5) expect(Math.round(kelvin(text)), text).toBe(expected);
    // Betelgeuse's type reads as M1, a hypergiant's as a supergiant's.
    expect(kelvin("M1-M2Ia-Iab")).toBe(3745);
    expect(kelvin("M3Ia+")).toBe(3605);
    // A K supergiant is cooler than a K giant, and before K1 takes the giants' scale.
    expect(kelvin("K2Ib")).toBeLessThan(kelvin("K2III"));
    expect(Math.round(kelvin("G8Ib"))).toBe(Math.round(kelvin("G8III")));
  });

  it("takes main-sequence values before an evolved star's scale begins, and its end past it", () => {
    expect(kelvin("B8Ia")).toBe(kelvin("B8V"));
    expect(kelvin("F7Ib")).toBe(kelvin("F7V"));
    expect(kelvin("G0III")).toBe(kelvin("G0V"));
    expect(Math.round(kelvin("M9III"))).toBe(3134);
    expect(Math.round(kelvin("M7Iab"))).toBe(3450);
    // Subgiants and stars with no luminosity class stay on the main sequence.
    expect(kelvin("K1.5IV")).toBe(kelvin("K1.5V"));
    expect(kelvin("K1.5")).toBe(kelvin("K1.5V"));
  });

  it("uses the size it is given, for a type with no luminosity class", () => {
    const [k2] = parseSpectralType("K2");
    expect(typicalTemperature(k2, "giant")).toBe(kelvin("K2III"));
    expect(typicalTemperature(k2, "supergiant")).toBe(kelvin("K2Ib"));
    expect(typicalTemperature(k2)).toBe(kelvin("K2V"));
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

/** The temperature of a kind's reddest model: where its B-V curve turns back. */
function turnOf(kind: "giant" | "supergiant") {
  const bv = MODEL_COLORS.bv[kind];
  let i = bv.length - 1;
  while (i > 0 && bv[i - 1] > bv[i]) i--;
  return MODEL_COLORS.temperatures[i];
}

describe("starColor", () => {
  it("gives the model spectra's colors at the table's temperatures", () => {
    MODEL_COLORS.temperatures.forEach((kelvin, i) => {
      expect(starColor(kelvin, "dwarf")).toEqual(MODEL_COLORS.dwarf[i]);
      // Giants and supergiants down to their reddest model.
      if (kelvin >= turnOf("giant")) {
        expect(starColor(kelvin, "bright_giant")).toEqual(MODEL_COLORS.giant[i]);
      }
      if (kelvin >= turnOf("supergiant")) {
        expect(starColor(kelvin, "hypergiant")).toEqual(MODEL_COLORS.supergiant[i]);
      }
    });
    // A size the table has no kind for takes the dwarfs'.
    expect(starColor(5000, "subgiant")).toEqual(starColor(5000, "dwarf"));
    expect(starColor(5000, null)).toEqual(starColor(5000, "dwarf"));
  });

  it("joins the blackbody past both ends of the table", () => {
    const [coolest] = MODEL_COLORS.temperatures;
    const hottest = MODEL_COLORS.temperatures[MODEL_COLORS.temperatures.length - 1];
    for (const size of ["dwarf", "giant", "supergiant"] as const) {
      starColor(coolest - 0.01, size).forEach((c, i) =>
        expect(c).toBeCloseTo(starColor(coolest, size)[i], 4),
      );
      starColor(hottest + 0.01, size).forEach((c, i) =>
        expect(c).toBeCloseTo(starColor(hottest, size)[i], 4),
      );
      expect(starColor(1667, size)).toEqual(blackbodyColor(1667));
      expect(starColor(1200, size)).toEqual(blackbodyColor(1200));
    }
    const [r, , b] = starColor(30000, "dwarf");
    expect(b).toBe(1);
    expect(r).toBeLessThan(0.8);
  });

  it("draws a K or early M star less blue than a blackbody, and less the lower its gravity", () => {
    // Betelgeuse's temperature among them: a red supergiant's model is the deepest orange.
    for (const kelvin of [3690, 3800, 4400]) {
      const blackbody = blackbodyColor(kelvin);
      const dwarf = starColor(kelvin, "dwarf");
      const giant = starColor(kelvin, "giant");
      const supergiant = starColor(kelvin, "supergiant");
      expect(dwarf[2]).toBeLessThan(blackbody[2]);
      expect(giant[2]).toBeLessThan(dwarf[2]);
      expect(supergiant[2]).toBeLessThan(giant[2]);
    }
    // Hot stars barely differ by gravity.
    starColor(10000, "supergiant").forEach((c, i) =>
      expect(Math.abs(c - starColor(10000, "dwarf")[i])).toBeLessThan(0.05),
    );
  });

  it("keeps reddening a giant or supergiant as it cools past its reddest model", () => {
    for (const kind of ["giant", "supergiant"] as const) {
      const turn = turnOf(kind);
      // The models turn back toward yellow there: a giant's at 3,300 K is far paler.
      expect(MODEL_COLORS[kind][MODEL_COLORS.temperatures.indexOf(3300)][1]).toBeGreaterThan(
        starColor(turn, kind)[1] + 0.1,
      );
      // Real giants don't: from the turn down, green and blue never rise.
      let last = starColor(turn, kind);
      for (let kelvin = turn - 10; kelvin >= 2300; kelvin -= 10) {
        const color = starColor(kelvin, kind);
        expect(color[0]).toBe(1);
        expect(color[1], `${kind} ${kelvin} K`).toBeLessThanOrEqual(last[1] + 1e-12);
        expect(color[2], `${kind} ${kelvin} K`).toBeLessThanOrEqual(last[2] + 1e-12);
        last = color;
      }
      // An M6 giant (3,134 K) is as much deeper than the turn as real M6 giants are than the
      // M giants there.
      expect(starColor(3134, kind)[1] / starColor(turn, kind)[1]).toBeCloseTo(0.79, 1);
    }
    // Stephenson 2-18 (3,200 K) is drawn redder than Betelgeuse (3,690 K), and far redder than
    // Arcturus (4,286 K), which it matched before.
    const stephenson = starColor(3200, "supergiant");
    const betelgeuse = starColor(3690, "supergiant");
    expect(stephenson[1]).toBeLessThan(betelgeuse[1] - 0.05);
    expect(stephenson[2]).toBeLessThan(betelgeuse[2]);
    expect(stephenson[1]).toBeLessThan(starColor(4286, "giant")[1] - 0.2);
    // Dwarfs keep their models: an M dwarf's color hardly changes with temperature.
    expect(starColor(3200, "dwarf")).toEqual(
      MODEL_COLORS.dwarf[MODEL_COLORS.temperatures.indexOf(3200)],
    );
  });
});

describe("colorTemperature", () => {
  it("finds the temperature whose model has the B-V, on the hot side of the curve", () => {
    const { temperatures, bv } = MODEL_COLORS;
    for (const kelvin of [4000, 5000, 6000, 8200, 12000]) {
      const i = temperatures.indexOf(kelvin as (typeof temperatures)[number]);
      expect(colorTemperature(bv.dwarf[i], "dwarf")).toBeCloseTo(kelvin, 6);
      expect(colorTemperature(bv.giant[i], "giant")).toBeCloseTo(kelvin, 6);
      expect(colorTemperature(bv.supergiant[i], "supergiant")).toBeCloseTo(kelvin, 6);
    }
    // Arcturus's B-V, 1.239, on the giants' models: near its measured 4,286 K.
    expect(colorTemperature(1.239, "giant")).toBeCloseTo(4307, -1);
  });

  it("says nothing past the curve's hot side", () => {
    // Bluer than the hottest model.
    expect(colorTemperature(-0.3, "dwarf")).toBeNull();
    // Redder than a dwarf's models get (1.33 near 3,700 K) before molecular bands turn B-V
    // back.
    expect(colorTemperature(1.5, "dwarf")).toBeNull();
    // A star whose type puts it beyond the turn belongs on the other side.
    expect(colorTemperature(1.3, "dwarf")).not.toBeNull();
    expect(colorTemperature(1.3, "dwarf", 3000)).toBeNull();
  });
});

describe("laneColor", () => {
  it("is redder than a cool star's own color, and a deeper blue than a hot star's", () => {
    for (const kelvin of [3000, 4500, 5772]) {
      const [, g, b] = starColor(kelvin, "dwarf");
      const [, laneG, laneB] = laneColor(kelvin, "dwarf");
      expect(laneG).toBeLessThan(g);
      expect(laneB).toBeLessThan(b);
    }
    for (const kelvin of [10000, 30000]) {
      const [r, g, b] = starColor(kelvin, "dwarf");
      const [laneR, laneG, laneB] = laneColor(kelvin, "dwarf");
      expect(laneB).toBe(b);
      expect(laneR).toBeLessThan(r);
      expect(laneG).toBeLessThan(g);
    }
  });

  it("is never paler than a cool star of any size, below the models' reddest color too", () => {
    // Two thirds of a red supergiant's temperature lies past where the models' colors turn
    // back toward blue: taken as it was, Betelgeuse's lanes were paler than its surface.
    for (const size of ["dwarf", "giant", "supergiant", "hypergiant"] as const) {
      for (let kelvin = 2400; kelvin <= 6000; kelvin += 100) {
        const [, g, b] = starColor(kelvin, size);
        const [, laneG, laneB] = laneColor(kelvin, size);
        expect(laneG, `${size} at ${kelvin} K`).toBeLessThan(g);
        expect(laneB, `${size} at ${kelvin} K`).toBeLessThanOrEqual(b);
      }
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
    const rLep = carbonColor(3.31); // Gaia DR4's BP - RP
    const blackbody = blackbodyColor(typicalTemperature(parseSpectralType("C7,6e")[0]));
    expect(rLep[0]).toBe(1);
    expect(rLep[1]).toBeCloseTo(0.2, 2);
    expect(rLep[2]).toBe(0);
    expect(deeperShade(rLep)[1]).toBeLessThan(rLep[1]);
    // Far redder than Hipparcos's placeholder colors for it drew it.
    expect(rLep[1]).toBeLessThan(photometricColor(2.7, 2.7)[1] / 2);
    // A cool carbon star or a late M star without measured colors is still far redder than
    // the blackbody; a warm carbon star, about as red as an M giant, is not.
    for (const c of [CLASS_COLORS.carbon, CLASS_COLORS.late_M]) {
      expect(c.color[1]).toBeLessThan(blackbody[1]);
    }
    expect(CLASS_COLORS.carbon.color[2]).toBeLessThan(blackbody[2] / 2);
    expect(CLASS_COLORS.warm_carbon.color[1]).toBeGreaterThan(blackbody[1]);
  });

  it("reddens a carbon star as its BP - RP grows, held past the measured range", () => {
    let last = carbonColor(0.5);
    for (let bpRp = 0.55; bpRp <= 4.5; bpRp += 0.05) {
      const color = carbonColor(bpRp);
      expect(color[1]).toBeLessThanOrEqual(last[1]);
      expect(color[2]).toBeLessThanOrEqual(last[2]);
      last = color;
    }
    expect(carbonColor(0.5)).toEqual(carbonColor(1.125));
    expect(carbonColor(4.5)).toEqual(carbonColor(3.875));
  });
});
