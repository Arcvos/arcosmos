import { describe, expect, it } from "vite-plus/test";
import { lightRows } from "./InWords";
import type { Measurement } from "api/rpc";
import { eclipticLatitude, fadeMs, lightAt, moonRate, mostPrecise, widthsByMethod } from "./moon";
import { ALDEBARAN_WIDTHS } from "./testSituation";

/** A measurement of a width, as the API gives one. */
const width = (
  quantity: string,
  value: number,
  basis: string,
  bibcode?: string,
  error: number | null = 0.3,
  note?: string,
) =>
  ({
    quantity,
    value,
    unit: "mas",
    uncertainty: error === null ? null : { kind: "symmetric", value: error },
    basis,
    note,
    reference: bibcode ? { bibcode } : undefined,
    source: { catalog: "jmdc", release: null },
  }) as unknown as Measurement;

const LD = "angular_diameter_limb_darkened";
const UD = "angular_diameter_uniform_disk";

describe("the Moon's edge", () => {
  it("moves 360° a sidereal month, about 0.55 arcseconds a second", () => {
    expect(moonRate()).toBeCloseTo(549.0, 1);
    expect(fadeMs(20.45)).toBeCloseTo(37.25, 2);
  });

  it("dims a star from all of its light to none, half when the edge is halfway", () => {
    expect(lightAt(-0.1)).toBe(1);
    expect(lightAt(0.5)).toBeCloseTo(0.5, 12);
    expect(lightAt(1.2)).toBe(0);
    for (let t = 0; t < 1; t += 0.05) expect(lightAt(t + 0.05)).toBeLessThan(lightAt(t));
    // The same curve either way through: the light lost by one side is kept by the other.
    expect(lightAt(0.2) + lightAt(0.8)).toBeCloseTo(1, 12);
  });
});

describe("eclipticLatitude", () => {
  it("puts Aldebaran 5.5° south of the ecliptic, and the ecliptic's pole at 90°", () => {
    expect(eclipticLatitude(68.98000194, 16.50976158)).toBeCloseTo(-5.47, 2);
    // The ecliptic's north pole, in ICRS: RA 18h, Dec 90° − 23.44°.
    expect(eclipticLatitude(270, 66.56071)).toBeCloseTo(90, 3);
  });
});

describe("widthsByMethod", () => {
  it("sorts a star's published widths by method, oldest first", () => {
    const found = widthsByMethod([
      width(LD, 21.099, "optical interferometry, 800nm", "2003AJ....126.2502M", 0.211),
      width(LD, 20.45, "lunar occultation, 550nm", "1984AJ.....89..424W"),
      width(LD, 19.9, "lunar occultation, various", "1980AJ.....85.1262E"),
    ]);
    expect(found.moon.map((m) => m.year)).toEqual([1980, 1984]);
    expect(found.telescopes).toEqual([
      {
        mas: 21.099,
        error: 0.211,
        year: 2003,
        basis: "optical interferometry, 800nm",
        bibcode: "2003AJ....126.2502M",
      },
    ]);
  });

  it("leaves out what the API's rules leave out", () => {
    const found = widthsByMethod([
      // No paper.
      width(LD, 20, "lunar occultation"),
      // No error.
      width(LD, 24, "optical interferometry", "1974ApJ...187..131C", null),
      // A row whose limb-darkened column isn't its uniform disk's 1 to 1.2 times.
      width(LD, 12.21, "optical interferometry, 800nm", "1991AJ....101.2207M"),
      width(UD, 19.689, "optical interferometry, 800nm", "1991AJ....101.2207M"),
      // One its catalog notes as revised.
      width(LD, 20, "optical interferometry", "2001AJ....122.2707N", 0.3, "updated in 2005"),
      // Neither method.
      width(LD, 20, "spectrophotometry", "1999A&A...999..999X"),
      // The uniform disk itself.
      width(UD, 20.79, "lunar occultation, H'", "1982AJ.....87.1044R", 0.15),
      // Both methods at once, as the literature compilation gives Richichi & Roccatagliata 2005's.
      width(
        LD,
        20.58,
        "Lunar occultations at 2.22 and 3.55 µm (TIRGO, 1998) and VLTI/VINCI interferometry in the K band (2002-2003), combined, limb-darkened by a model ratio",
        "2005A&A...433..305R",
        0.03,
      ),
    ]);
    expect(found).toEqual({ moon: [], telescopes: [] });
  });

  it("keeps a row whose limb darkening is in range", () => {
    const found = widthsByMethod([
      width(LD, 21.099, "optical interferometry, 800nm", "2003AJ....126.2502M", 0.211),
      width(UD, 19.626, "optical interferometry, 800nm", "2003AJ....126.2502M", 0.211),
    ]);
    expect(found.telescopes).toHaveLength(1);
  });
});

describe("mostPrecise", () => {
  it("takes the smallest error, the newer of two as small", () => {
    expect(mostPrecise(ALDEBARAN_WIDTHS.moon)).toMatchObject({ mas: 20.45, year: 1984 });
    expect(mostPrecise(ALDEBARAN_WIDTHS.telescopes)).toMatchObject({ mas: 21.099 });
    expect(mostPrecise([])).toBeNull();
  });
});

describe("the light curve in words", () => {
  it("reads as the curve does, from full light to none", () => {
    const rows = lightRows(40);
    const light = rows.map((r) => Number.parseInt(r[1], 10));
    expect(light[0]).toBe(100);
    expect(light.at(-1)).toBe(0);
    light.slice(1).forEach((v, i) => expect(v).toBeLessThanOrEqual(light[i]));
  });
});
