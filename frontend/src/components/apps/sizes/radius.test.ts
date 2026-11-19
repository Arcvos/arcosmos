import { describe, expect, it } from "vite-plus/test";
import type { DerivedValue, Measurement } from "api/rpc";
import { radiusText, ratioText, starRadius } from "./radius";

const source = { catalog: "simbad", release: "2026-10-14", record: "1" };

const derived: DerivedValue = {
  quantity: "radius",
  value: 694.0121787595996,
  unit: "R_sun",
  uncertainty: { kind: "symmetric", value: 88.20066442590185 },
  method: "angular_diameter_and_parallax",
  inputs: [],
};

const published: Measurement = {
  quantity: "radius",
  value: 45.1,
  unit: "R_sun",
  uncertainty: { kind: "asymmetric", plus: 0.1, minus: -0.2 },
  source: { catalog: "nasa-exoplanet-archive", release: "2026-11-11", record: "alf Tau" },
};

const planetRadius: Measurement = { ...published, value: 1.07, unit: "R_earth" };

describe("a star's radius for the size comparison", () => {
  it("is the unit for the Sun", () => {
    expect(starRadius({ derived: [], measurements: [] }, true)).toEqual({
      kind: "sun",
      value: 1,
      relativeError: 0,
    });
  });

  it("prefers a derived radius, else a published one in solar radii", () => {
    expect(starRadius({ derived: [derived], measurements: [published] }, false)).toMatchObject({
      kind: "derived",
      value: derived.value,
    });
    const r = starRadius({ derived: [], measurements: [planetRadius, published] }, false);
    expect(r).toMatchObject({ kind: "published", value: 45.1 });
    // The larger side of an asymmetric error.
    expect(r?.relativeError).toBeCloseTo(0.2 / 45.1, 12);
    expect(starRadius({ derived: [], measurements: [planetRadius] }, false)).toBeNull();
    const parallax: Measurement = { ...published, quantity: "parallax", unit: "mas", source };
    expect(starRadius({ derived: [], measurements: [parallax] }, false)).toBeNull();
  });

  it("prints a derived radius rounded to its uncertainty, a published one as published", () => {
    expect(radiusText(starRadius({ derived: [derived], measurements: [] }, false)!)).toEqual({
      value: "694 R☉",
      uncertainty: "± 88",
    });
    expect(radiusText(starRadius({ derived: [], measurements: [published] }, false)!)).toEqual({
      value: "45.1 R☉",
      uncertainty: "+0.1 / -0.2",
    });
    expect(radiusText({ kind: "sun", value: 1, relativeError: 0 })).toEqual({
      value: "1 R☉",
      uncertainty: null,
    });
  });

  it("rounds the ratio to the radii's combined uncertainty, or to three digits without one", () => {
    const betelgeuse = starRadius({ derived: [derived], measurements: [] }, false)!;
    const sun = starRadius({ derived: [], measurements: [] }, true)!;
    expect(ratioText(betelgeuse, sun)).toEqual({ value: "694", uncertainty: "88" });
    const unknown = {
      kind: "derived" as const,
      value: derived.value,
      relativeError: null,
      derived,
    };
    expect(ratioText(unknown, sun)).toEqual({ value: "694", uncertainty: null });
    expect(ratioText({ ...unknown, value: 2.34567 }, sun)).toEqual({
      value: "2.35",
      uncertainty: null,
    });
  });
});
