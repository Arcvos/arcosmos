import { describe, expect, it } from "vite-plus/test";
import { isLabelName, isPopular, isProperName } from "./names";

describe("star names", () => {
  it("tells proper names from designations", () => {
    for (const name of [
      "Vega",
      "Barnard's star",
      "Alula Australis",
      "Sirius B",
      "Rigel Kentaurus",
      "Sun",
    ]) {
      expect(isProperName(name), name).toBe(true);
    }
    for (const name of [
      "eps Eri",
      "mu. Ara",
      "p Vel",
      "YZ Cet",
      "ups UMa",
      "alf Cen A",
      "GJ 411",
      "HD 66141",
      "LSPM J0553+1139",
    ]) {
      expect(isProperName(name), name).toBe(false);
    }
  });

  it("leaves bare Gaia designations out of the names shown unasked", () => {
    expect(isLabelName("Gaia DR3 2283814426695632896")).toBe(false);
    expect(isLabelName("Gaia EDR3 42")).toBe(false);
    expect(isLabelName("LSPM J0553+1139")).toBe(true);
    expect(isLabelName("GJ 411")).toBe(true);
  });

  it("calls a proper-named star popular when bright, without G, or within 15 pc", () => {
    expect(isPopular("Arcturus", null, 11.3)).toBe(true);
    expect(isPopular("Merak", 2.4, 24.4)).toBe(true);
    expect(isPopular("Teegarden's Star", 12.3, 3.8)).toBe(true);
    expect(isPopular("Ogma", 8.4, 76.2)).toBe(false);
    expect(isPopular("eps Eri", 3.5, 3.2)).toBe(false);
  });
});
