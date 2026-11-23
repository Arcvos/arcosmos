import { describe, expect, it } from "vite-plus/test";
import {
  colorTemperature,
  colorTemperatureFromGRp,
  designation,
  heliocentric,
  parallaxIsPoor,
  ringStep,
  starColor,
  MAX_SIZE,
  MIN_SIZE,
  starSize,
  toMapStars,
  UNKNOWN_COLOR,
  UNKNOWN_SIZE,
} from "./stars";
import type { NearbyCenter, NearbyStar } from "./types";

const length = (v: number[]) => Math.hypot(...v);

/** A nearby star with only what a test sets; the rest empty. */
function star(fields: {
  cns5?: number;
  name?: string;
  gj?: string | null;
  component?: string | null;
  ra?: number;
  dec?: number;
  distance?: number;
  fromSun: number;
  parallax?: [number, number | null] | null;
  bpRp?: number | null;
  absoluteG?: number | null;
  g?: number | null;
  /** CNS5's G, G - RP and absolute G from Hipparcos. */
  hip?: { g: number; gRp: number; absoluteG: number };
  planets?: number;
}): NearbyStar {
  const mag = (value: number | null | undefined) =>
    value === null || value === undefined
      ? null
      : { value, unit: "mag" as const, uncertainty: null };
  return {
    object: fields.name
      ? {
          id: `id-${fields.name}`,
          canonical_name: fields.name,
          object_type: "star",
          matched_by: "catalog_record",
        }
      : null,
    designations: {
      cns5: fields.cns5 ?? null,
      gj: fields.gj ?? null,
      component: fields.component ?? null,
      hip: null,
      gaia_dr3: null,
    },
    position:
      fields.ra === undefined
        ? null
        : { ra: fields.ra, dec: fields.dec!, unit: "deg", frame: "ICRS", epoch: 2016 },
    parallax:
      fields.parallax === null || fields.parallax === undefined
        ? null
        : {
            value: fields.parallax[0],
            unit: "mas",
            uncertainty:
              fields.parallax[1] === null ? null : { kind: "symmetric", value: fields.parallax[1] },
          },
    distance: { value: fields.distance ?? 0, unit: "pc", uncertainty: null },
    distance_from_sun: { value: fields.fromSun, unit: "pc", uncertainty: null },
    planet_count: fields.planets ?? 0,
    photometry: {
      g_mag: mag(fields.g === undefined ? 10 : fields.g),
      bp_mag: null,
      rp_mag: null,
      bp_rp: mag(fields.bpRp),
      absolute_g_mag:
        fields.absoluteG === null || fields.absoluteG === undefined
          ? null
          : {
              value: fields.absoluteG,
              unit: "mag",
              uncertainty: null,
              parallax_uncertainty: null,
            },
      g_mag_from_hip: mag(fields.hip?.g),
      g_rp_from_hip: mag(fields.hip?.gRp),
      absolute_g_mag_from_hip: fields.hip
        ? {
            value: fields.hip.absoluteG,
            unit: "mag",
            uncertainty: null,
            parallax_uncertainty: null,
          }
        : null,
    },
    source: { catalog: "cns5", release: "2023", record: String(fields.cns5 ?? 0) },
  };
}

// Proxima Centauri and alpha Centauri AB as CNS5 places them. The database puts them
// 0.055267438776783806 pc apart (nearby.stars position <-> position).
const PROXIMA = { ra: 217.39232147200883, dec: -62.67607511676666, fromSun: 1.3019705311704333 };
const ALF_CEN = { ra: 219.9204081301028, dec: -60.83514521897498, fromSun: 1.3248367181601524 };

describe("heliocentric", () => {
  it("keeps a star's distance from the Sun", () => {
    expect(length(heliocentric(PROXIMA, PROXIMA.fromSun))).toBeCloseTo(PROXIMA.fromSun, 12);
  });

  it("points x at the galactic center and z at the north galactic pole", () => {
    const center = heliocentric({ ra: 266.40499, dec: -28.93617 }, 1);
    expect(center[0]).toBeCloseTo(1, 6);
    expect(Math.abs(center[1])).toBeLessThan(1e-5);
    expect(Math.abs(center[2])).toBeLessThan(1e-5);
    const pole = heliocentric({ ra: 192.85948, dec: 27.12825 }, 1);
    expect(pole[2]).toBeCloseTo(1, 6);
  });

  it("puts the Sun, which has no position, at the origin", () => {
    expect(heliocentric(null, 0)).toEqual([0, 0, 0]);
  });
});

describe("toMapStars", () => {
  it("places stars relative to the center, at the distance the database computes", () => {
    const center: NearbyCenter = {
      object: { id: "proxima", canonical_name: "Proxima Centauri", object_type: "star" },
      via: "target",
      position: { ra: PROXIMA.ra, dec: PROXIMA.dec, unit: "deg", frame: "ICRS", epoch: 2016 },
      distance_from_sun: { value: PROXIMA.fromSun, unit: "pc", uncertainty: null },
      source: { catalog: "cns5", release: "2023", record: "3591" },
    };
    const [alfCen] = toMapStars([star({ cns5: 3627, ...ALF_CEN, name: "alf Cen" })], center);
    expect(length(alfCen.position)).toBeCloseTo(0.055267438776783806, 12);
  });

  it("draws a star Gaia has no G for by CNS5's G and G - RP from Hipparcos", () => {
    const center: NearbyCenter = {
      object: { id: "sun", canonical_name: "Sun", object_type: "star" },
      via: "target",
      position: null,
      distance_from_sun: { value: 0, unit: "pc", uncertainty: null },
      source: { catalog: "cns5", release: "2023", record: "0" },
    };
    const [sirius, dark] = toMapStars(
      [
        star({
          cns5: 1676,
          fromSun: 2.64,
          ra: 101.29,
          dec: -16.72,
          g: null,
          hip: { g: -1.0635, gRp: 0.0066, absoluteG: 1.83 },
        }),
        star({ cns5: 2194, fromSun: 2.28, ra: 133.79, dec: -7.24, g: null }),
      ],
      center,
    );
    expect(sirius.hollow).toBe(false);
    expect(sirius.size).toBe(starSize(1.83));
    expect(sirius.color).toEqual(starColor(null, 0.0066));
    expect(sirius.color).not.toEqual(UNKNOWN_COLOR);
    // A brown dwarf with neither stays an open circle.
    expect(dark.hollow).toBe(true);
    expect(dark.color).toEqual(UNKNOWN_COLOR);
  });
});

describe("colorTemperature", () => {
  it("interpolates the main sequence and holds at its ends", () => {
    expect(colorTemperature(0.82)).toBe(5770);
    expect(colorTemperature((0.82 + 0.98) / 2)).toBeCloseTo((5770 + 5280) / 2, 6);
    expect(colorTemperature(-2)).toBe(25000);
    expect(colorTemperature(9)).toBe(1900);
  });

  it("gets cooler as stars get redder", () => {
    for (let c = -0.3; c < 5.7; c += 0.1) {
      expect(colorTemperature(c + 0.1)).toBeLessThan(colorTemperature(c));
    }
  });
});

describe("starColor", () => {
  it("draws red dwarfs redder than the Sun, and a missing color neutral", () => {
    const [r1, , b1] = starColor(0.82);
    const [r2, , b2] = starColor(3.3);
    expect(r2 / b2).toBeGreaterThan(r1 / b1);
    expect(starColor(null)).toEqual(UNKNOWN_COLOR);
  });

  it("falls back to G - RP, the same temperature giving the same color", () => {
    // G2 V: BP - RP 0.823 (the table's 0.82) and G - RP 0.459, both 5770 K.
    expect(colorTemperatureFromGRp(0.459)).toBe(5770);
    expect(starColor(null, 0.459)).toEqual(starColor(0.82));
    // A0 V, Sirius's neighbor in type: blue-white, bluer than the Sun.
    const [r, , b] = starColor(null, -0.02);
    expect(b).toBeGreaterThan(r);
    // BP - RP wins where both are given.
    expect(starColor(0.82, 1.2)).toEqual(starColor(0.82));
  });

  it("gets cooler with G - RP, holding at the table's ends", () => {
    for (let c = -0.1; c < 1.7; c += 0.02) {
      expect(colorTemperatureFromGRp(c + 0.02)).toBeLessThanOrEqual(colorTemperatureFromGRp(c));
    }
    expect(colorTemperatureFromGRp(-1)).toBe(10700);
    expect(colorTemperatureFromGRp(3)).toBe(2380);
  });
});

describe("starSize", () => {
  it("draws luminous stars larger, within bounds", () => {
    expect(starSize(4.67)).toBeGreaterThan(starSize(12));
    expect(starSize(-5)).toBe(MAX_SIZE);
    expect(starSize(25)).toBe(MIN_SIZE);
    expect(starSize(null)).toBe(UNKNOWN_SIZE);
  });
});

describe("designation", () => {
  const d = star({ fromSun: 1 }).designations;
  it("prefers GJ with its component, then HIP, Gaia DR3 and CNS5", () => {
    expect(designation({ ...d, gj: "551", component: "C", hip: 70890 })).toBe("GJ 551 C");
    expect(designation({ ...d, hip: 70890, gaia_dr3: "5853498713190525696" })).toBe("HIP 70890");
    expect(designation({ ...d, gaia_dr3: "5853498713190525696" })).toBe(
      "Gaia DR3 5853498713190525696",
    );
    expect(designation({ ...d, cns5: 3591 })).toBe("CNS5 3591");
  });
});

describe("parallaxIsPoor", () => {
  it("flags a parallax error over 20%, and no other", () => {
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, 4.1] }))).toBe(true);
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, 4] }))).toBe(false);
    expect(parallaxIsPoor(star({ fromSun: 50, parallax: [20, null] }))).toBe(false);
    expect(parallaxIsPoor(star({ fromSun: 0, parallax: null }))).toBe(false);
  });
});

describe("popular stars", () => {
  it("are named with a proper name, and bright, too bright for Gaia, or near", () => {
    const center = { position: null, distance_from_sun: { value: 0 } } as unknown as NearbyCenter;
    const [vega, sirius, barnard, ogma, epsEri, gj, unnamed] = toMapStars(
      [
        star({ cns5: 1, name: "Vega", fromSun: 7.7, g: null }),
        star({ cns5: 2, name: "Sirius", fromSun: 2.6, g: null }),
        star({ cns5: 3, name: "Barnard's star", fromSun: 1.8, g: 8.2 }),
        star({ cns5: 4, name: "Ogma", fromSun: 76.2, g: 8.4 }),
        star({ cns5: 5, name: "eps Eri", fromSun: 3.2, g: 3.5 }),
        star({ cns5: 6, name: "GJ 411", fromSun: 2.5, g: 6.3 }),
        star({ cns5: 7, fromSun: 2, g: 1 }),
      ],
      center,
    );
    expect([vega, sirius, barnard].map((s) => s.popular)).toEqual([true, true, true]);
    expect([ogma, epsEri, gj, unnamed].map((s) => s.popular)).toEqual([false, false, false, false]);
    expect([gj.named, unnamed.named]).toEqual([true, false]);
  });
});

describe("ringStep", () => {
  it("puts two to five rings inside the radius", () => {
    for (const ly of [3, 10, 20, 50, 100, 326]) {
      const step = ringStep(ly / 3.261563777);
      expect(ly / step).toBeGreaterThanOrEqual(2);
      expect(ly / step).toBeLessThanOrEqual(5);
    }
  });
});
