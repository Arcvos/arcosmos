import { describe, expect, it } from "vite-plus/test";
import { quantityInfo, quantityRank, roundToUncertainty } from "./format";

describe("roundToUncertainty", () => {
  it("rounds the error to two significant digits and the value to the same place", () => {
    expect(roundToUncertainty(46.3523033560777, 0.8641368746830882)).toEqual({
      value: "46.35",
      error: "0.86",
    });
    expect(roundToUncertainty(694.0121787595996, 88.20066442590185)).toEqual({
      value: "694",
      error: "88",
    });
    expect(roundToUncertainty(74.12351821130252, 6.672107401951551)).toEqual({
      value: "74.1",
      error: "6.7",
    });
    expect(roundToUncertainty(1.6991742160459797, 0.03142863847052531)).toEqual({
      value: "1.699",
      error: "0.031",
    });
  });

  it("rounds to tens and beyond when the error is 100 or more", () => {
    expect(roundToUncertainty(1234.5, 156)).toEqual({ value: "1230", error: "160" });
    expect(roundToUncertainty(18600, 4300)).toEqual({ value: "18600", error: "4300" });
  });

  it("keeps trailing zeros, which say how precise the value is", () => {
    expect(roundToUncertainty(2, 0.1)).toEqual({ value: "2.00", error: "0.10" });
  });

  it("gives nothing for an error it can't round to", () => {
    expect(roundToUncertainty(1, 0)).toBeNull();
    expect(roundToUncertainty(1, -0.1)).toBeNull();
    expect(roundToUncertainty(1, Number.NaN)).toBeNull();
    expect(roundToUncertainty(Number.POSITIVE_INFINITY, 0.1)).toBeNull();
  });
});

describe("quantityInfo", () => {
  it("labels SIMBAD's magnitudes by band, under Photometry, U to K before the colors", () => {
    expect(quantityInfo("magnitude_v")).toMatchObject({
      label: "V magnitude",
      group: "Photometry",
    });
    expect(quantityInfo("magnitude_k").hint).toMatch(/2\.2 µm/);
    const bands = ["u", "b", "v", "r", "i", "j", "h", "k"].map((b) => `magnitude_${b}`);
    const ranks = bands.map(quantityRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(ranks.at(-1)).toBeLessThan(quantityRank("color_johnson_b_v"));
    // A magnitude in a named system still reads as the system and band.
    expect(quantityInfo("magnitude_gaia_g")).toMatchObject({
      label: "Gaia G",
      group: "Photometry",
    });
  });
});
