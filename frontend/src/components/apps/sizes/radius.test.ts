import { describe, expect, it } from "vite-plus/test";
import type { DerivedValue, Measurement } from "api/rpc";
import {
  EARTH_RADIUS_KM,
  SOLAR_RADIUS_KM,
  missingPlanetRadiusReason,
  missingRadiusReason,
  modelPipeline,
  planetRadius,
  radiusEvidence,
  radiusMethodLabel,
  radiusText,
  ratioAbout,
  ratioText,
  starRadius,
  usableModelRadii,
} from "./radius";

const STAR = { sun: false, whiteDwarf: false };
const SUN = { sun: true, whiteDwarf: false };
const WHITE_DWARF = { sun: false, whiteDwarf: true };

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

const earthRadius: Measurement = { ...published, value: 1.07, unit: "R_earth" };

describe("a star's radius for the size comparison", () => {
  it("is the unit for the Sun", () => {
    expect(starRadius({ derived: [], measurements: [] }, SUN)).toEqual({
      kind: "sun",
      value: 1,
      relativeError: 0,
    });
  });

  it("prefers a derived radius, else a published one in solar radii", () => {
    expect(starRadius({ derived: [derived], measurements: [published] }, STAR)).toMatchObject({
      kind: "derived",
      value: derived.value,
    });
    const r = starRadius({ derived: [], measurements: [earthRadius, published] }, STAR);
    expect(r).toMatchObject({ kind: "published", value: 45.1 });
    // The larger side of an asymmetric error.
    expect(r?.relativeError).toBeCloseTo(0.2 / 45.1, 12);
    expect(starRadius({ derived: [], measurements: [earthRadius] }, STAR)).toBeNull();
    const parallax: Measurement = { ...published, quantity: "parallax", unit: "mas", source };
    expect(starRadius({ derived: [], measurements: [parallax] }, STAR)).toBeNull();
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
    expect(starRadius({ derived: [estimated], measurements: [published] }, STAR)).toMatchObject({
      kind: "published",
      value: 45.1,
    });
    expect(starRadius({ derived: [estimated], measurements: [earthRadius] }, STAR)).toMatchObject({
      kind: "derived",
      value: 1202.75,
    });
    expect(starRadius({ derived: [estimated], measurements: [] }, STAR)).toMatchObject({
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
    expect(starRadius({ derived: [inferred], measurements: [published] }, STAR)?.kind).toBe(
      "published",
    );
    expect(radiusText(starRadius({ derived: [inferred], measurements: [] }, STAR)!)).toEqual({
      value: "≈ 2160 R☉",
      uncertainty: null,
    });
  });

  describe("Gaia DR4's model radius", () => {
    const dr4 = { catalog: "gaia-dr4", release: "v1", record: "5853498713190525696" };
    const model = (basis: string, value: number, p16: number, p84: number): Measurement => ({
      quantity: "radius_estimated",
      value,
      unit: "R_sun",
      uncertainty: { kind: "percentiles", p16, p84 },
      basis,
      note: "A model estimate.",
      source: dr4,
    });
    const gspPhot = model("GSP-Phot (MARCS library)", 0.162, 0.155, 0.171);
    const flame = model("FLAME", 0.1497, 0.1441, 0.1569);

    it("comes last: after a measured, published, estimated or inferred radius", () => {
      const estimated: DerivedValue = {
        ...derived,
        method: "estimated_angular_diameter_and_parallax",
      };
      const inferred: DerivedValue = { ...derived, method: "luminosity_and_temperature" };
      const models = [gspPhot, flame];
      expect(starRadius({ derived: [derived], measurements: models }, STAR)?.kind).toBe("derived");
      expect(starRadius({ derived: [], measurements: [...models, published] }, STAR)?.kind).toBe(
        "published",
      );
      expect(starRadius({ derived: [estimated], measurements: models }, STAR)?.kind).toBe(
        "derived",
      );
      expect(starRadius({ derived: [inferred], measurements: models }, STAR)?.kind).toBe("derived");
    });

    it("is FLAME's, else GSP-Phot's", () => {
      expect(starRadius({ derived: [], measurements: [gspPhot, flame] }, STAR)).toMatchObject({
        kind: "model",
        value: 0.1497,
        measurement: flame,
      });
      expect(usableModelRadii([gspPhot, flame], STAR)).toEqual([flame, gspPhot]);
      expect(modelPipeline(gspPhot)).toBe("GSP-Phot");
      expect(usableModelRadii([{ ...flame, unit: "km" }], STAR)).toEqual([]);
    });

    it("is never a white dwarf's, whose other radii still count", () => {
      const models = [gspPhot, flame];
      expect(usableModelRadii(models, WHITE_DWARF)).toEqual([]);
      expect(starRadius({ derived: [], measurements: models }, WHITE_DWARF)).toBeNull();
      expect(
        starRadius({ derived: [], measurements: [...models, published] }, WHITE_DWARF)?.kind,
      ).toBe("published");
      expect(starRadius({ derived: [derived], measurements: models }, WHITE_DWARF)?.kind).toBe(
        "derived",
      );
      expect(missingRadiusReason({ measurements: models }, WHITE_DWARF)).toMatch(
        /Gaia DR4 gives a model radius, which isn't used: its models have no white dwarfs/,
      );
      // With no model radius either, it says only that.
      expect(missingRadiusReason({ measurements: [] }, WHITE_DWARF)).toMatch(
        /gives no model radius/,
      );
    });

    it("takes the wider side of its percentiles as its error, and prints them as published", () => {
      const r = starRadius({ derived: [], measurements: [flame] }, STAR)!;
      expect(r.relativeError).toBeCloseTo((0.1569 - 0.1497) / 0.1497, 12);
      expect(radiusText(r)).toEqual({
        value: "0.1497 R☉",
        uncertainty: "16th–84th: 0.1441 to 0.1569",
      });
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
    expect(missingRadiusReason({ measurements: [plx(10, 0.1)] }, STAR)).toMatch(
      /measured or estimated its angular diameter/,
    );
    expect(missingRadiusReason({ measurements: [diameter, plx(0.119, 0.2637)] }, STAR)).toBe(
      "Its angular diameter is known, but no parallax measures its distance precisely enough (5 sigma) to turn it into a radius. The best is 0.119 ± 0.2637 mas.",
    );
    expect(missingRadiusReason({ measurements: [diameter] }, STAR)).toMatch(
      /precisely enough \(5 sigma\)/,
    );
    expect(missingRadiusReason({ measurements: [diameter, plx(10, 0.1)] }, STAR)).toMatch(
      /none passes the checks/,
    );
  });

  it("prints a derived radius rounded to its uncertainty, a published one as published", () => {
    expect(radiusText(starRadius({ derived: [derived], measurements: [] }, STAR)!)).toEqual({
      value: "694 R☉",
      uncertainty: "± 88",
    });
    expect(radiusText(starRadius({ derived: [], measurements: [published] }, STAR)!)).toEqual({
      value: "45.1 R☉",
      uncertainty: "+0.1 / -0.2",
    });
    expect(radiusText({ kind: "sun", value: 1, relativeError: 0 })).toEqual({
      value: "1 R☉",
      uncertainty: null,
    });
  });

  it("rounds the ratio to the radii's combined uncertainty, or to three digits without one", () => {
    const betelgeuse = starRadius({ derived: [derived], measurements: [] }, STAR)!;
    const sun = starRadius({ derived: [], measurements: [] }, SUN)!;
    expect(ratioText(betelgeuse, sun)).toEqual({
      value: "694",
      uncertainty: "88",
      rounding: "uncertainty",
    });
    const unknown = {
      kind: "derived" as const,
      value: derived.value,
      relativeError: null,
      derived,
    };
    expect(ratioText(unknown, sun)).toEqual({
      value: "694",
      uncertainty: null,
      rounding: "digits",
    });
    expect(ratioText({ ...unknown, value: 2.34567 }, sun)).toEqual({
      value: "2.35",
      uncertainty: null,
      rounding: "digits",
    });
  });

  it("gives a ratio to the Sun no more digits than its nominal radius has", () => {
    const sun = starRadius({ derived: [], measurements: [] }, SUN)!;
    // Earth's equatorial radius, 6378.1366 ± 0.0001 km: 109.0757448 by its own error.
    const earth = {
      kind: "published" as const,
      value: 6378.1366 / 695_700,
      relativeError: 0.0001 / 6378.1366,
      measurement: published,
    };
    expect(ratioText(sun, earth)).toEqual({ value: "109.1", uncertainty: null, rounding: "sun" });
    // A star's own error is coarser: it decides.
    const betelgeuse = starRadius({ derived: [derived], measurements: [] }, STAR)!;
    expect(ratioText(betelgeuse, sun).rounding).toBe("uncertainty");
  });

  it("says a ratio in a sentence to no more than three digits, nor more than its error allows", () => {
    const sun = starRadius({ derived: [], measurements: [] }, SUN)!;
    const earth = {
      kind: "published" as const,
      value: 6378.1366 / 695_700,
      relativeError: 0.0001 / 6378.1366,
      measurement: published,
    };
    // Jupiter's 71,492 ± 4 km: the panel's 11.2089 by the two errors.
    const jupiter = { ...earth, value: 71_492 / 695_700, relativeError: 4 / 71_492 };
    expect(ratioText(jupiter, earth).value.length).toBeGreaterThan(4);
    expect(ratioAbout(jupiter, earth)).toBe("11.2");
    expect(ratioAbout(sun, earth)).toBe("109");
    const betelgeuse = starRadius({ derived: [derived], measurements: [] }, STAR)!;
    expect(ratioAbout(betelgeuse, sun)).toBe("694");
  });
});

describe("a planet's radius for the size comparison", () => {
  const archive = {
    catalog: "nasa-exoplanet-archive",
    release: "2026-11-11",
    record: "TRAPPIST-1 e",
  };
  const transit: Measurement = {
    quantity: "radius",
    value: 0.92,
    unit: "R_earth",
    uncertainty: { kind: "asymmetric", plus: 0.013, minus: -0.012 },
    source: archive,
    reference: {
      label: "Agol et al. 2021",
      url: "https://ui.adsabs.harvard.edu/abs/2021PSJ.....2....1A/abstract",
    },
  };
  const calculated: Measurement = {
    ...transit,
    value: 1.02,
    uncertainty: null,
    reference: {
      label: "Calculated Value",
      url: "https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html",
    },
  };
  const minimumMass: Measurement = { ...transit, quantity: "minimum_mass", unit: "M_earth" };

  it("is a published radius, in solar radii for the drawing and printed in Earth radii", () => {
    const r = planetRadius({ measurements: [transit] })!;
    expect(r).toMatchObject({ kind: "published", measurement: transit });
    expect(r.value).toBeCloseTo((0.92 * EARTH_RADIUS_KM) / SOLAR_RADIUS_KM, 12);
    expect(r.relativeError).toBeCloseTo(0.013 / 0.92, 12);
    expect(radiusText(r)).toEqual({ value: "0.92 R⊕", uncertainty: "+0.013 / -0.012" });
    // A star's published radius in solar radii is no planet's.
    expect(planetRadius({ measurements: [published] })).toBeNull();
  });

  it("compares with a star on one scale: the Sun is about 109 Earths wide", () => {
    const earth = planetRadius({ measurements: [{ ...transit, value: 1, uncertainty: null }] })!;
    const sun = starRadius({ derived: [], measurements: [] }, SUN)!;
    expect(ratioText(sun, earth)).toEqual({ value: "109", uncertainty: null, rounding: "digits" });
  });

  it("isn't drawn from a radius the archive calculated from the mass, nor from a limit", () => {
    expect(planetRadius({ measurements: [calculated] })).toBeNull();
    expect(planetRadius({ measurements: [{ ...transit, limit: "upper" }] })).toBeNull();
    expect(missingPlanetRadiusReason({ measurements: [calculated] })).toMatch(
      /lists 1.02 R⊕, which it calculated from the planet's mass/,
    );
    expect(missingPlanetRadiusReason({ measurements: [calculated, minimumMass] })).toMatch(
      /only a minimum \(M sin i\)/,
    );
    expect(missingPlanetRadiusReason({ measurements: [{ ...transit, limit: "upper" }] })).toMatch(
      /Only a limit on its radius is published \(< 0\.92 R⊕\)/,
    );
    expect(missingPlanetRadiusReason({ measurements: [] })).toMatch(/No catalog Arcosmos hosts/);
  });
});

describe("a planet of the Sun's", () => {
  const source = { catalog: "solar-system", release: "2026-12-02-0d56c8ab", record: "Jupiter" };
  const km = (quantity: string, value: number, error: number): Measurement => ({
    quantity,
    value,
    unit: "km",
    uncertainty: { kind: "symmetric", value: error },
    source,
    reference: { bibcode: "2018CeMDA.130...22A" },
  });
  // The IAU's radii (Archinal et al. 2018, Table 4): mean, equatorial, polar.
  const jupiter = [
    km("radius", 69911, 6),
    km("equatorial_radius", 71492, 4),
    km("polar_radius", 66854, 10),
  ];

  it("is drawn at its equatorial radius, printed in km as published", () => {
    const r = planetRadius({ measurements: jupiter })!;
    expect(r.value).toBeCloseTo(71492 / SOLAR_RADIUS_KM, 12);
    expect(r.relativeError).toBeCloseTo(4 / 71492, 12);
    expect(radiusText(r)).toEqual({ value: "71492 km", uncertainty: "± 4" });
  });

  it("is 11.2 Earths wide, as the NASA Exoplanet Archive's Jupiter radius is", () => {
    const earth = planetRadius({
      measurements: [
        { ...km("equatorial_radius", 6378.1366, 0.0001), source: { ...source, record: "Earth" } },
      ],
    })!;
    const ratio = ratioText(planetRadius({ measurements: jupiter })!, earth);
    expect(Number(ratio.value)).toBeCloseTo(11.209, 2);
  });
});
