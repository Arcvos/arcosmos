import { describe, expect, it } from "vite-plus/test";
import type { CatalogInfo, Measurement } from "api/rpc";
import type { ObjectData } from "#/components/apps/lookup/types";
import { SOLAR_RADII_PER_AU } from "#/components/apps/sizes/article";
import { auInKm, gulfOf, inAu, kmCount, largeInWords, lightTimeText } from "./gulf";

const CATALOGS = [{ id: "simbad", name: "SIMBAD" }] as CatalogInfo[];

/** Proxima Centauri's parallax as SIMBAD gives it: Gaia DR3's. */
const PARALLAX = {
  quantity: "parallax",
  value: 768.0665,
  unit: "mas",
  uncertainty: { kind: "symmetric", value: 0.0499 },
  limit: null,
  source: { catalog: "simbad", release: null },
} as unknown as Measurement;

/** Proxima Centauri as the API gives it: its distance derived from SIMBAD's parallax. */
const PROXIMA = {
  id: "0b9a2c1e-6f1d-4a5b-9c3d-2e1f0a9b8c7d",
  canonical_name: "Proxima Centauri",
  object_type: "star",
  measurements: [PARALLAX],
  derived: [{ quantity: "distance", method: "parallax", inputs: [PARALLAX] }],
  relations: [],
  sources: [],
} as unknown as ObjectData;

describe("the gulf to a star", () => {
  const gulf = gulfOf(PROXIMA, CATALOGS)!;

  it("is the star's distance from its parallax, in kilometers, rounded to its uncertainty", () => {
    expect(gulf.km).toBe("40,174,600,000,000");
    expect(gulf.kmWords).toBe("about 40 trillion");
    expect(inAu(gulf.radii)).toBeCloseTo(268_550.71, 2);
    expect(gulf.radii / SOLAR_RADII_PER_AU).toBeCloseTo(inAu(gulf.radii), 9);
  });

  it("takes light as many years to cross as it is light-years across", () => {
    expect(gulf.years).toBeCloseTo(4.2465, 4);
    expect(gulf.lightYears).toBe(`${gulf.yearsText} ± 0.00028`);
    expect(gulf.yearsText).toBe("4.24646");
    expect(gulf.source).toBe("SIMBAD's parallax of 768.0665 ± 0.0499 mas");
  });

  it("is none for a star with no distance", () => {
    expect(
      gulfOf({ ...PROXIMA, measurements: [], derived: [] } as ObjectData, CATALOGS),
    ).toBeNull();
  });
});

describe("figures in words", () => {
  it("names large numbers", () => {
    expect(largeInWords(4.0174e13)).toBe("about 40 trillion");
    expect(largeInWords(149_598_261, 4)).toBe("about 149.6 million");
    expect(largeInWords(2.5e9)).toBe("about 2.5 billion");
  });

  it("says how long light takes", () => {
    // Sunlight to Earth, at JPL's semi-major axis.
    expect(lightTimeText(1.00000261)).toBe("8 minutes 19 seconds");
    expect(lightTimeText(30.06992276)).toBe("4 hours 10 minutes");
    expect(lightTimeText(0.01)).toBe("5 seconds");
  });

  it("counts kilometers as the ruler grows, four digits then zeros", () => {
    // Neptune's orbit, at JPL's semi-major axis, then Proxima Centauri.
    expect(kmCount(auInKm(30.06992276))).toBe("4,498,000,000");
    expect(kmCount(auInKm(268_550.6))).toBe("40,170,000,000,000");
    expect(kmCount(123_456)).toBe("123,500");
    expect(auInKm(1)).toBeCloseTo(149_597_870.7, 6);
  });
});
