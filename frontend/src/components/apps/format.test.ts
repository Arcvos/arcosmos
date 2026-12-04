import { describe, expect, it } from "vite-plus/test";
import { formatDec, formatRa, oneSigma, quantityInfo, quantityRank } from "./format";

// roundToUncertainty and roundToSignificant are @arcosmos/astronomy's, tested there.

describe("positions", () => {
  // Proxima Centauri's Gaia DR3 position; the strings are Astropy's to_string.
  it("writes right ascension and declination as Astropy does", () => {
    expect(formatRa(217.39232147200883)).toBe("14h 29m 34.16s");
    expect(formatDec(-62.67607511676666)).toBe("-62° 40′ 33.9″");
    expect(formatDec(38.78368896)).toBe("+38° 47′ 01.3″");
    expect(formatDec(-0.01)).toBe("-00° 00′ 36.0″");
  });

  it("keeps right ascension from 0h up to 24h", () => {
    expect(formatRa(359.99999958333336)).toBe("00h 00m 00.00s");
    expect(formatRa(-15)).toBe("23h 00m 00.00s");
    expect(formatRa(0)).toBe("00h 00m 00.00s");
  });
});

describe("oneSigma", () => {
  const m = (uncertainty: Parameters<typeof oneSigma>[0]["uncertainty"], value: number | string = 10) => ({
    value,
    unit: "R_sun",
    uncertainty,
  });

  it("reads an error as the API does: the larger side of an asymmetric one or of percentiles", () => {
    expect(oneSigma(m({ kind: "symmetric", value: 0.4 }))).toBe(0.4);
    expect(oneSigma(m({ kind: "asymmetric", plus: 0.3, minus: -0.5 }))).toBe(0.5);
    expect(oneSigma(m({ kind: "percentiles", p16: 9.2, p84: 10.5 }))).toBeCloseTo(0.8, 12);
  });

  it("gives none for a missing side, a zero error, an ellipse or a label", () => {
    expect(oneSigma(m(null))).toBeNull();
    expect(oneSigma(m({ kind: "asymmetric", plus: 0.3, minus: null }))).toBeNull();
    expect(oneSigma(m({ kind: "symmetric", value: 0 }))).toBeNull();
    expect(
      oneSigma(m({ kind: "error_ellipse", major: 0.1, minor: 0.05, angle_deg: 90, unit: "mas/yr" })),
    ).toBeNull();
    expect(oneSigma(m({ kind: "symmetric", value: 1 }, "M2 Iab"))).toBeNull();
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
