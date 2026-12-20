import { describe, expect, it } from "vite-plus/test";
import { starColor, UNKNOWN_COLOR } from "#/components/apps/nearby/stars";
import { star } from "#/components/apps/nearby/testStar";
import type { NearbyCenter } from "#/components/apps/nearby/types";
import { MAX_SIZE, MIN_SIZE, starSize, toMapStars, UNKNOWN_SIZE } from "./stars";

const length = (v: number[]) => Math.hypot(...v);

// Proxima Centauri and alpha Centauri AB as CNS5 places them. The database puts them
// 0.055267438776783806 pc apart (nearby.stars position <-> position).
const PROXIMA = { ra: 217.39232147200883, dec: -62.67607511676666, fromSun: 1.3019705311704333 };
const ALF_CEN = { ra: 219.9204081301028, dec: -60.83514521897498, fromSun: 1.3248367181601524 };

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

describe("starSize", () => {
  it("draws luminous stars larger, within bounds", () => {
    expect(starSize(4.67)).toBeGreaterThan(starSize(12));
    expect(starSize(-5)).toBe(MAX_SIZE);
    expect(starSize(25)).toBe(MIN_SIZE);
    expect(starSize(null)).toBe(UNKNOWN_SIZE);
  });
});
