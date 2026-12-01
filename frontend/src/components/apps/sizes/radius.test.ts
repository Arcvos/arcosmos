import { describe, expect, it } from "vite-plus/test";
import type { DerivedValue, Measurement } from "api/rpc";
import {
  missingRadiusReason,
  radiusEvidence,
  radiusMethodLabel,
  radiusText,
  ratioText,
  starRadius,
} from "./radius";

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

  it("ranks a measured diameter's radius over a published one, and a published one over an estimate's", () => {
    const estimated: DerivedValue = {
      ...derived,
      value: 1202.75,
      method: "estimated_angular_diameter_and_parallax",
    };
    expect(radiusEvidence(estimated)).toBe("estimated");
    expect(radiusEvidence(derived)).toBe("measured");
    expect(radiusEvidence({ method: "angular_diameter_and_distance" })).toBe("measured");
    expect(radiusEvidence({ method: "estimated_angular_diameter_and_distance" })).toBe("estimated");
    expect(radiusEvidence({ method: "luminosity_and_temperature" })).toBe("inferred");
    expect(radiusMethodLabel({ method: "angular_diameter_and_distance" })).toBe(
      "from angular diameter and distance",
    );
    expect(starRadius({ derived: [estimated], measurements: [published] }, false)).toMatchObject({
      kind: "published",
      value: 45.1,
    });
    expect(starRadius({ derived: [estimated], measurements: [planetRadius] }, false)).toMatchObject(
      { kind: "derived", value: 1202.75 },
    );
    expect(starRadius({ derived: [estimated], measurements: [] }, false)).toMatchObject({
      kind: "derived",
      derived: estimated,
    });
    // An inferred radius ranks as an estimate does, and without errors prints approximately.
    const inferred: DerivedValue = {
      ...derived,
      value: 2158.379,
      uncertainty: null,
      method: "luminosity_and_temperature",
    };
    expect(starRadius({ derived: [inferred], measurements: [published] }, false)?.kind).toBe(
      "published",
    );
    expect(radiusText(starRadius({ derived: [inferred], measurements: [] }, false)!)).toEqual({
      value: "≈ 2160 R☉",
      uncertainty: null,
    });
  });

  it("says which piece is missing when there's no radius", () => {
    const plx = (value: number, error: number): Measurement => ({
      quantity: "parallax",
      value,
      unit: "mas",
      uncertainty: { kind: "symmetric", value: error },
      source,
    });
    const diameter: Measurement = {
      quantity: "angular_diameter_limb_darkened_estimated",
      value: 14.302048,
      unit: "mas",
      uncertainty: { kind: "symmetric", value: 1.000375 },
      source: { catalog: "jsdc", release: "2026-12-01", record: "* mu. Cep" },
    };
    expect(missingRadiusReason({ measurements: [plx(10, 0.1)] })).toMatch(
      /measured or estimated its angular diameter/,
    );
    expect(missingRadiusReason({ measurements: [diameter, plx(0.119, 0.2637)] })).toBe(
      "Its angular diameter is known, but no parallax measures its distance precisely enough (5 sigma) to turn it into a radius. The best is 0.119 ± 0.2637 mas.",
    );
    expect(missingRadiusReason({ measurements: [diameter] })).toMatch(
      /precisely enough \(5 sigma\)/,
    );
    expect(missingRadiusReason({ measurements: [diameter, plx(10, 0.1)] })).toMatch(
      /none passes the checks/,
    );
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
