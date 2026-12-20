import { describe, expect, it } from "vite-plus/test";
import { isProperName } from "./names";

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
});
